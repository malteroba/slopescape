import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Logger } from '@/application/ports/logger';
import type { OsmExtract, OsmExtractSource } from '@/application/ports/osm-extract-source';
import { GeoPolygon } from '@/domain/geo-polygon';
import type { LonLat, OsmElement, OsmSelector } from '@/domain/osm-element';
import { loggingFetch } from '../http/logging-fetch';
import type { FetchFn } from '../http/retrying-fetch';

export interface OsmiumExtractSourceOptions {
    /** Downloaded extracts, boundaries and intermediate files. */
    extractDir: string;
    userAgent: string;
    log: Logger;
    /** Base URL for region names such as `europe/austria`. */
    geofabrikBaseUrl?: string;
    fetchFn?: FetchFn;
    /** `osmium` executable. */
    osmiumPath?: string;
}

const LOG_SOURCE = 'geofabrik';
const RECORD_SEPARATOR = String.fromCharCode(0x1e);
const DEFAULT_GEOFABRIK_BASE_URL = 'https://download.geofabrik.de';
const TYPE_LETTERS = { node: 'n', way: 'w', relation: 'r' } as const;
/**
 * Ways stay lines (closed ones as closed lines, like Overpass `out geom`); multipolygon relations become
 * areas. No metadata attributes, only tags.
 */
const EXPORT_CONFIG = { attributes: { type: false, id: false }, linear_tags: true, area_tags: false };

/**
 * OSM extracts read with osmium-tool (`tags-filter`, then `export` to GeoJSON text sequence). The input is
 * a local `.osm.pbf` with a `.poly` boundary next to it, a Geofabrik URL, or a Geofabrik region name
 * (`europe/austria`); downloads are kept in `extractDir` and reused (ADR-0020).
 */
export class OsmiumExtractSource implements OsmExtractSource {
    private readonly fetchFn: FetchFn;

    constructor(private readonly options: OsmiumExtractSourceOptions) {
        const fetchFn = options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init));
        this.fetchFn = loggingFetch(
            (input, init) => fetchFn(input, { ...init, headers: { 'User-Agent': options.userAgent } }),
            options.log,
            LOG_SOURCE
        );
    }

    async open(input: string): Promise<OsmExtract> {
        const { pbfPath, polyPath } = await this.resolveFiles(input);
        const boundary = parsePoly(await readFile(polyPath, 'utf8'));
        return {
            name: basename(pbfPath),
            boundary,
            elements: (selectors) => this.elements(pbfPath, selectors),
        };
    }

    private async resolveFiles(input: string): Promise<{ pbfPath: string; polyPath: string }> {
        if (existsSync(input)) {
            const pbfPath = resolve(input);
            const polyPath = pbfPath.replace(/(-latest)?\.osm\.pbf$/, '.poly');
            if (polyPath === pbfPath || !existsSync(polyPath)) {
                throw new Error(`No boundary ${polyPath} next to ${pbfPath}; it must be a .osm.pbf with a matching .poly file.`);
            }
            return { pbfPath, polyPath };
        }
        const pbfUrl = /^https?:\/\//.test(input)
            ? input
            : `${this.options.geofabrikBaseUrl ?? DEFAULT_GEOFABRIK_BASE_URL}/${input}-latest.osm.pbf`;
        if (!pbfUrl.endsWith('-latest.osm.pbf')) throw new Error(`Expected a Geofabrik URL ending in -latest.osm.pbf, got ${pbfUrl}.`);
        const polyUrl = pbfUrl.replace(/-latest\.osm\.pbf$/, '.poly');
        return { pbfPath: await this.download(pbfUrl), polyPath: await this.download(polyUrl) };
    }

    /** Downloads into `extractDir` unless the file is there already (delete it to download again). */
    private async download(url: string): Promise<string> {
        await mkdir(this.options.extractDir, { recursive: true });
        const path = resolve(this.options.extractDir, basename(new URL(url).pathname));
        if (existsSync(path)) {
            this.options.log.info(`[${LOG_SOURCE}] using downloaded ${path} (delete it to download again)`, { path });
            return path;
        }
        const response = await this.fetchFn(url);
        if (!response.ok || !response.body) throw new Error(`Download of ${url} failed: HTTP ${response.status}`);
        const tempPath = `${path}.download`;
        try {
            const total = Number(response.headers.get('content-length')) || undefined;
            this.options.log.info(`[${LOG_SOURCE}] downloading ${url}${total ? ` (${megabytes(total)} MB)` : ''}`, { url, total });
            await pipeline(
                Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
                downloadProgress(basename(path), total, this.options.log),
                createWriteStream(tempPath)
            );
            await rename(tempPath, path);
        } catch (error) {
            await rm(tempPath, { force: true });
            throw error;
        }
        return path;
    }

    private async *elements(pbfPath: string, selectors: readonly OsmSelector[]): AsyncIterable<OsmElement> {
        const dir = this.options.extractDir;
        const filteredPath = join(dir, `${basename(pbfPath, '.osm.pbf')}.filtered.osm.pbf`);
        const configPath = join(dir, 'osmium-export.json');
        await writeFile(configPath, JSON.stringify(EXPORT_CONFIG));
        try {
            this.options.log.info(`Filtering ${basename(pbfPath)} with osmium`, { pbfPath });
            await this.run(['tags-filter', pbfPath, ...tagsFilterExpressions(selectors), '--overwrite', '-o', filteredPath]);
            this.options.log.info(`Filtered ${basename(pbfPath)}`, { pbfPath });
            this.options.log.info(`Exporting ${basename(filteredPath)} with osmium`, { filteredPath });
            const osmium = spawn(this.options.osmiumPath ?? 'osmium', [
                'export',
                filteredPath,
                '-c',
                configPath,
                '-f',
                'geojsonseq',
                '--add-unique-id=type_id',
                '-o',
                '-',
            ]);
            const exited = exitOf(osmium);
            for await (const record of geoJsonSeqRecords(osmium.stdout)) {
                const element = toOsmElement(record);
                if (element) yield element;
            }
            await exited;
        } finally {
            await rm(filteredPath, { force: true });
        }
    }

    private run(args: readonly string[]): Promise<void> {
        return exitOf(spawn(this.options.osmiumPath ?? 'osmium', args));
    }
}

/** Resolves when the process exits with 0; rejects with its stderr otherwise (or if it cannot start). */
function exitOf(process: ReturnType<typeof spawn>): Promise<void> {
    let stderr = '';
    process.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    return new Promise((resolvePromise, reject) => {
        process.on('error', (error) => reject(new Error(`osmium could not be started (is osmium-tool installed?): ${error.message}`)));
        process.on('close', (code) =>
            code === 0 ? resolvePromise() : reject(new Error(`osmium exited with code ${code}: ${stderr.trim()}`))
        );
    });
}

/**
 * Records of a GeoJSON text sequence (RFC 8142), split at the record separator. Not split at line ends:
 * tag values may contain U+2028, which line readers treat as a line break.
 */
export async function* geoJsonSeqRecords(input: AsyncIterable<Buffer | string> | Iterable<Buffer | string>): AsyncIterable<string> {
    const decoder = new TextDecoder();
    let rest = '';
    for await (const chunk of input) {
        const records = (rest + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).split(RECORD_SEPARATOR);
        rest = records.pop() ?? '';
        for (const record of records) if (record.trim().length > 0) yield record;
    }
    rest += decoder.decode();
    if (rest.trim().length > 0) yield rest;
}

const MEGABYTE = 1024 * 1024;
const megabytes = (bytes: number): number => Math.round(bytes / MEGABYTE);
/** Download progress is logged every 10 % of a known size, else every 200 MB. */
const UNKNOWN_SIZE_STEP_BYTES = 200 * MEGABYTE;

/** Passes the download through and logs its progress. */
export function downloadProgress(
    name: string,
    totalBytes: number | undefined,
    log: Logger,
    unknownSizeStepBytes = UNKNOWN_SIZE_STEP_BYTES
): Transform {
    const step = totalBytes ? totalBytes / 10 : unknownSizeStepBytes;
    let received = 0;
    let nextLog = step;
    return new Transform({
        transform(chunk: Buffer, _encoding, callback): void {
            received += chunk.length;
            if (received >= nextLog) {
                const percent = totalBytes ? ` (${Math.floor((received / totalBytes) * 100)} %)` : '';
                log.info(`[${LOG_SOURCE}] ${name}: ${megabytes(received)} MB downloaded${percent}`, { received, totalBytes });
                while (nextLog <= received) nextLog += step;
            }
            callback(null, chunk);
        },
    });
}

/** `osmium tags-filter` expressions for the selectors, e.g. `nw/aerialway=station`. */
export function tagsFilterExpressions(selectors: readonly OsmSelector[]): string[] {
    return selectors.map(
        ({ types, key, value }) => `${types.map((type) => TYPE_LETTERS[type]).join('')}/${key}${value === undefined ? '' : `=${value}`}`
    );
}

/**
 * Boundary in the Osmosis polygon format: a name line, then sections of `lon lat` lines ended by `END`
 * (a section name starting with `!` is a hole), then a final `END`. Holes are rings inside rings, so the
 * even-odd rule of `GeoPolygon` handles them.
 */
export function parsePoly(text: string): GeoPolygon {
    const lines = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    const rings: LonLat[][] = [];
    let ring: LonLat[] | undefined;
    for (const line of lines.slice(1)) {
        if (line === 'END') {
            if (ring) rings.push(ring);
            ring = undefined;
        } else if (ring) {
            const [lon, lat] = line.split(/\s+/).map(Number);
            if (lon === undefined || lat === undefined || !Number.isFinite(lon) || !Number.isFinite(lat)) {
                throw new Error(`Invalid polygon coordinate line: ${line}`);
            }
            ring.push([lon, lat]);
        } else {
            ring = [];
        }
    }
    return GeoPolygon.create(rings);
}

type Position = [number, number];

interface ExportFeature {
    id: string;
    properties: Record<string, unknown> | null;
    geometry:
        | { type: 'Point'; coordinates: Position }
        | { type: 'LineString'; coordinates: Position[] }
        | { type: 'MultiPolygon'; coordinates: Position[][][] };
}

const toLonLat = ([lon, lat]: Position): LonLat => [lon, lat];

/**
 * One line of `osmium export -f geojsonseq --add-unique-id=type_id` as an Overpass-like element: nodes
 * and ways keep their geometry; an area id `a<2n+1>` is multipolygon relation `n` with its rings as
 * outer/inner members and its `type=multipolygon` tag restored. Areas from ways (even ids) and other geometries are skipped.
 */
export function toOsmElement(line: string): OsmElement | undefined {
    // GeoJSON text sequences (RFC 8142) start every record with a record separator
    const json = (line.startsWith(RECORD_SEPARATOR) ? line.slice(1) : line).trim();
    if (json.length === 0) return undefined;
    const feature = JSON.parse(json) as ExportFeature;
    const kind = feature.id.charAt(0);
    const id = Number(feature.id.slice(1));
    const tags = Object.fromEntries(
        Object.entries(feature.properties ?? {}).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : []))
    );
    const { geometry } = feature;
    if (kind === 'n' && geometry.type === 'Point') return { type: 'node', id, tags, position: toLonLat(geometry.coordinates) };
    if (kind === 'w' && geometry.type === 'LineString') return { type: 'way', id, tags, geometry: geometry.coordinates.map(toLonLat) };
    if (kind === 'a' && id % 2 === 1 && geometry.type === 'MultiPolygon') {
        const members = geometry.coordinates.flatMap((polygon) =>
            polygon.map((ring, i) => ({ role: i === 0 ? 'outer' : 'inner', geometry: ring.map(toLonLat) }))
        );
        // osmium builds areas only from multipolygon relations and drops their `type` tag; Overpass keeps it
        return { type: 'relation', id: (id - 1) / 2, tags: { type: 'multipolygon', ...tags }, members };
    }
    return undefined;
}
