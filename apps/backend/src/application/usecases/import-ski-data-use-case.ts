import type { SkiAreaCatalog, SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import type {
    SkiDataBuild,
    SkiDataSource,
    UpstreamLift,
    UpstreamPlace,
    UpstreamRun,
    UpstreamSkiArea,
} from '@/application/ports/ski-data-source';
import type { SkiFeatureStore } from '@/application/ports/ski-feature-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { BoundingBox, GeoPoint } from '@/domain/bounding-box';
import { ExtentBuilder, type GeoExtent, containsExtent, extentAround, extentCenter } from '@/domain/geo-extent';
import { isIndoorSkiHall } from '@/domain/indoor-ski-halls';
import { deriveRegionBox, withConnectedRegions } from '@/domain/region-box';
import { RegionLimits } from '@/domain/region-limits';
import { RunHeights } from '@/domain/run-heights';
import { type SkiArea, isRunConvention, isSkiAreaActivity } from '@/domain/ski-area';
import { deriveSkiAreaId } from '@/domain/ski-area-id';
import { RegionCountries } from '@/domain/ski-area-places';
import { SkiConnections, connectedGroups } from '@/domain/ski-connections';
import { type NeighbourKind, type SkiLift, type SkiRun, toPolyline } from '@/domain/ski-feature';
import { RUN_SHARE } from '@/domain/snow-reliability';

export interface ImportSkiDataOptions {
    /** ISO 3166-1 alpha-2 codes of the countries to keep; empty keeps all (FR-SEARCH-002). */
    countries: readonly string[];
    /** Margin around the lift/run extent in metres. */
    regionMarginM?: number;
    now?: () => Date;
}

export type ImportSkiDataResult =
    | { status: 'up-to-date'; version: string }
    | { status: 'imported'; version: string; skiAreas: number; skippedWithoutId: number; duplicateIds: number };

/** Bump when the derivation changes, so an unchanged upstream build is imported again. */
const IMPORT_REVISION = 15;

/** Catalog version: upstream build plus import revision. */
export const catalogVersion = (build: SkiDataBuild): string => `${build.version}+r${IMPORT_REVISION}`;

/** A region grows by connected ski areas up to this size (ADR-0035). */
const MAX_CONNECTED_AREA_KM2 = 100;
/** Fallback extent size for ski areas known only by a point. */
const POINT_EXTENT_M = 4000;
/** Cell size of the grid that finds the regions a lift or run touches. */
const GRID_CELL_DEG = 0.1;
/** Lifts on rails are often mapped in many pieces (bridges, tunnels), so they count by their name. */
const RAIL_LIFT_TYPES = new Set(['funicular', 'railway']);

interface Candidate {
    readonly upstream: UpstreamSkiArea;
    readonly id: string;
    readonly liftExtent: ExtentBuilder;
    /** Lifts and downhill runs. */
    readonly downhillExtent: ExtentBuilder;
    readonly extent: ExtentBuilder;
    readonly runHeights: RunHeights;
    /** Names of the lifts on rails counted so far. */
    readonly railLifts: Set<string>;
    liftCount: number;
}

interface FeatureTarget {
    readonly region: BoundingBox;
    readonly lifts: SkiLift[];
    readonly runs: SkiRun[];
    /** What a lift or run of these upstream ski areas is here; undefined for an own one and one without a ski area. */
    readonly neighbourKind: (upstreamIds: readonly string[]) => NeighbourKind | undefined;
}

interface ImportedArea {
    readonly area: SkiArea;
    readonly candidate: Candidate;
}

/**
 * Imports the ski-area catalog (ADR-0008): restores the stored catalog on first use, skips builds that are
 * already imported, derives regions and stable IDs from the lifts and runs linked to each ski area, grows the
 * regions by connected ski areas (ADR-0035), stores every operating lift and run touching a region – linked or
 * not, so neighbouring areas show up as well – and replaces the stored and in-memory catalog only after a
 * complete import – a failing import keeps the previous catalog (FR-SEARCH-008).
 */
export class ImportSkiDataUseCase {
    private restored = false;
    private readonly countries: ReadonlySet<string>;
    private readonly regionMarginM: number;
    private readonly now: () => Date;

    constructor(
        private readonly deps: {
            source: SkiDataSource;
            catalog: SkiAreaCatalog;
            features: SkiFeatureStore;
            index: Pick<SkiAreaIndex, 'version' | 'replace'>;
        },
        private readonly limits: RegionLimits,
        options: ImportSkiDataOptions
    ) {
        this.countries = new Set(options.countries);
        this.regionMarginM = options.regionMarginM ?? 1000;
        this.now = options.now ?? ((): Date => new Date());
    }

    async execute(): Promise<ImportSkiDataResult> {
        await this.restore();
        const build = await this.deps.source.latestBuild();
        const version = catalogVersion(build);
        if (this.deps.index.version === version) {
            return { status: 'up-to-date', version };
        }
        const { candidates, regionCountries, skippedWithoutId } = await this.collectSkiAreas(build);
        const connections = new SkiConnections();
        await this.addExtents(this.deps.source.lifts(build), candidates, connections, true);
        await this.addExtents(this.deps.source.runs(build), candidates, connections, false);
        const { areas: ownAreas, duplicateIds } = this.toSkiAreas(candidates.values(), regionCountries);
        if (ownAreas.length === 0) {
            throw new Error(`Ski data build ${build.version} contains no matching ski areas.`);
        }
        const { areas, targets } = this.connectAreas(ownAreas, connections.find());
        const grid = new RegionGrid(targets);
        await this.addLifts(this.deps.source.lifts(build), grid);
        await this.addRuns(this.deps.source.runs(build), grid);
        for (const [i, area] of areas.entries()) {
            await this.deps.features.save(area.id, { lifts: targets[i]!.lifts, runs: targets[i]!.runs });
        }
        const snapshot: SkiAreaCatalogSnapshot = { version, importedAt: this.now(), areas };
        await this.deps.catalog.save(snapshot);
        this.deps.index.replace(snapshot);
        return { status: 'imported', version, skiAreas: areas.length, skippedWithoutId, duplicateIds };
    }

    private async restore(): Promise<void> {
        if (this.restored) return;
        const snapshot = await this.deps.catalog.load();
        if (snapshot) this.deps.index.replace(snapshot);
        this.restored = true;
    }

    private async collectSkiAreas(
        build: SkiDataBuild
    ): Promise<{ candidates: Map<string, Candidate>; regionCountries: RegionCountries; skippedWithoutId: number }> {
        const regionCountries = new RegionCountries();
        const candidates = new Map<string, Candidate>();
        let skippedWithoutId = 0;
        for await (const upstream of this.deps.source.skiAreas(build)) {
            regionCountries.add(upstream.places);
            if (!upstream.name?.trim() || upstream.status !== 'operating' || !upstream.places.some(this.isIncluded)) continue;
            if (isIndoorSkiHall(upstream.sources)) continue;
            const id = deriveSkiAreaId(upstream.sources);
            if (!id) {
                skippedWithoutId++;
                continue;
            }
            candidates.set(upstream.upstreamId, {
                upstream,
                id,
                liftExtent: new ExtentBuilder(),
                downhillExtent: new ExtentBuilder(),
                extent: new ExtentBuilder(),
                runHeights: new RunHeights(),
                railLifts: new Set(),
                liftCount: 0,
            });
        }
        return { candidates, regionCountries, skippedWithoutId };
    }

    private readonly isIncluded = ({ countryCode }: UpstreamPlace): boolean => this.countries.size === 0 || this.countries.has(countryCode);

    /** First pass: the linked lifts and runs define the extent of each ski area and the connections between them. */
    private async addExtents(
        features: AsyncIterable<UpstreamLift | UpstreamRun>,
        candidates: Map<string, Candidate>,
        connections: SkiConnections,
        areLifts: boolean
    ): Promise<void> {
        for await (const upstream of features) {
            if (upstream.status !== 'operating' || upstream.lines.length === 0) continue;
            const owners = upstream.skiAreaIds.flatMap((id) => candidates.get(id) ?? []);
            const isDownhill = areLifts || ('uses' in upstream && upstream.uses.includes('downhill'));
            if (isDownhill) {
                connections.add(
                    owners.map((owner) => owner.upstream.upstreamId),
                    areLifts,
                    upstream.lines
                );
            }
            for (const owner of owners) {
                addExtent(owner.extent, upstream.lines);
                if (isDownhill) addExtent(owner.downhillExtent, upstream.lines);
                if (areLifts) {
                    addExtent(owner.liftExtent, upstream.lines);
                    if (isNewLift(owner, upstream)) owner.liftCount++;
                } else if (isRatedRun(upstream)) owner.runHeights.add(upstream.lines);
            }
        }
    }

    /** Grows the regions by directly connected ski areas and prepares them for the second pass (ADR-0035). */
    private connectAreas(
        own: readonly ImportedArea[],
        connections: ReadonlyMap<string, ReadonlySet<string>>
    ): { areas: SkiArea[]; targets: FeatureTarget[] } {
        const byUpstreamId = new Map(own.map((entry) => [entry.candidate.upstream.upstreamId, entry]));
        const groups = connectedGroups(connections);
        const limits = new RegionLimits(Math.min(MAX_CONNECTED_AREA_KM2, this.limits.maxAreaKm2));
        const areas = own.map(({ area, candidate }): SkiArea => {
            const connected = [...(connections.get(candidate.upstream.upstreamId) ?? [])]
                .flatMap((id) => byUpstreamId.get(id)?.area ?? [])
                .filter((other) => !other.isExcerpt);
            if (area.isExcerpt || connected.length === 0) return area;
            const regions = connected.map((other) => other.region);
            return { ...area, region: withConnectedRegions(area.region, regions, limits) };
        });
        const targets = own.map(({ candidate }, i): FeatureTarget => {
            const { region } = areas[i]!;
            const ownId = candidate.upstream.upstreamId;
            const group = groups.get(ownId);
            const isCut = (other: Candidate): boolean => {
                if (group !== undefined && groups.get(other.upstream.upstreamId) === group) return false;
                const extent = other.extent.extent();
                return extent !== undefined && !containsExtent(region, extent);
            };
            const neighbourKind = (upstreamIds: readonly string[]): NeighbourKind | undefined => {
                if (upstreamIds.includes(ownId)) return undefined;
                const owners = upstreamIds.flatMap((id) => byUpstreamId.get(id)?.candidate ?? []);
                if (owners.length === 0) return undefined;
                return owners.every(isCut) ? 'cut' : 'shown';
            };
            return { region, lifts: [], runs: [], neighbourKind };
        });
        return { areas, targets };
    }

    /** Second pass: every operating lift goes to all regions it touches. */
    private async addLifts(lifts: AsyncIterable<UpstreamLift>, grid: RegionGrid): Promise<void> {
        for await (const upstream of lifts) {
            if (upstream.status !== 'operating') continue;
            const targets = grid.touchedBy(upstream.lines);
            if (targets.length === 0) continue;
            const lift: SkiLift = {
                ...(upstream.name && { name: upstream.name }),
                ...(upstream.ref && { ref: upstream.ref }),
                ...(upstream.liftType && { liftType: upstream.liftType }),
                ...(upstream.tunnel && { tunnel: upstream.tunnel }),
                ...(upstream.details && { details: upstream.details }),
                lines: upstream.lines.map(toPolyline),
            };
            for (const target of targets) target.lifts.push(withNeighbourKind(lift, target.neighbourKind(upstream.skiAreaIds)));
        }
    }

    private async addRuns(runs: AsyncIterable<UpstreamRun>, grid: RegionGrid): Promise<void> {
        for await (const upstream of runs) {
            if (upstream.status !== 'operating') continue;
            const targets = grid.touchedBy(upstream.lines);
            if (targets.length === 0) continue;
            const run: SkiRun = {
                ...(upstream.name && { name: upstream.name }),
                ...(upstream.ref && { ref: upstream.ref }),
                uses: upstream.uses,
                ...(upstream.difficulty && { difficulty: upstream.difficulty }),
                ...(upstream.tunnel && { tunnel: upstream.tunnel }),
                ...(upstream.details && { details: upstream.details }),
                isArea: upstream.isArea,
                lines: upstream.lines.map(toPolyline),
            };
            for (const target of targets) target.runs.push(withNeighbourKind(run, target.neighbourKind(upstream.skiAreaIds)));
        }
    }

    private toSkiAreas(candidates: Iterable<Candidate>, regionCountries: RegionCountries): { areas: ImportedArea[]; duplicateIds: number } {
        const byId = new Map<string, ImportedArea>();
        let duplicateIds = 0;
        for (const candidate of candidates) {
            const area = this.toSkiArea(candidate, regionCountries);
            if (!area) continue;
            const existing = byId.get(area.id);
            if (existing) {
                duplicateIds++;
                if (existing.area.liftCount >= area.liftCount) continue;
            }
            byId.set(area.id, { area, candidate });
        }
        return { areas: [...byId.values()], duplicateIds };
    }

    private toSkiArea(
        { upstream, id, liftExtent, downhillExtent, extent: featureExtent, runHeights, liftCount }: Candidate,
        regionCountries: RegionCountries
    ): SkiArea | undefined {
        const places = regionCountries.distinct(upstream.places);
        const place = places.find(this.isIncluded);
        if (!place) return undefined;
        const otherPlaces = places.filter((other) => other !== place);
        const extent = featureExtent.extent() ?? fallbackExtent(upstream);
        if (!extent) return undefined;
        const anchor = liftExtent.centroid() ?? extentCenter(extent);
        const core = liftExtent.extent();
        const runElevationM = runHeights.elevationExceededBy(RUN_SHARE);
        const downhill = downhillExtent.extent();
        const extents = { extent, ...(core && { core }), ...(downhill && { downhill }) };
        const { bbox, isExcerpt } = deriveRegionBox(extents, anchor, this.limits, this.regionMarginM);
        return {
            id,
            name: upstream.name!.trim(),
            countryCode: place.countryCode,
            countryName: place.countryName,
            ...(place.region && { regionName: place.region }),
            ...(place.locality && { locality: place.locality }),
            ...(otherPlaces.length > 0 && {
                otherPlaces: otherPlaces.map(({ countryCode, countryName, region }) => ({
                    countryCode,
                    countryName,
                    ...(region && { regionName: region }),
                })),
            }),
            activities: upstream.activities.filter(isSkiAreaActivity),
            ...(isRunConvention(upstream.runConvention) && { runConvention: upstream.runConvention }),
            region: bbox,
            isExcerpt,
            anchor,
            liftCount,
            ...(upstream.statistics && { statistics: upstream.statistics }),
            ...(runElevationM !== undefined && { runElevationM }),
            ...(upstream.website && { website: upstream.website }),
        };
    }
}

const withNeighbourKind = <T extends SkiLift | SkiRun>(feature: T, neighbour: NeighbourKind | undefined): T =>
    neighbour ? { ...feature, neighbour } : feature;

/** Whether a run counts for the height of the runs (ADR-0054). The outline of a run mapped as an area is not its length. */
const isRatedRun = (upstream: UpstreamLift | UpstreamRun): boolean =>
    'uses' in upstream && upstream.uses.includes('downhill') && upstream.difficulty !== 'freeride' && !upstream.isArea;

/** False for a further piece of a lift on rails already counted for this ski area. */
function isNewLift({ railLifts }: Candidate, upstream: UpstreamLift | UpstreamRun): boolean {
    const liftType = 'liftType' in upstream ? upstream.liftType : undefined;
    if (liftType === undefined || !RAIL_LIFT_TYPES.has(liftType)) return true;
    const name = upstream.name ?? upstream.ref ?? '';
    if (railLifts.has(name)) return false;
    railLifts.add(name);
    return true;
}

/** Finds the regions whose box intersects the box of a lift or run. */
class RegionGrid {
    private readonly cells = new Map<string, FeatureTarget[]>();

    constructor(targets: readonly FeatureTarget[]) {
        for (const target of targets) {
            const { minLon, minLat, maxLon, maxLat } = target.region;
            for (const key of cellKeys(minLon, minLat, maxLon, maxLat)) {
                const cell = this.cells.get(key);
                if (cell) cell.push(target);
                else this.cells.set(key, [target]);
            }
        }
    }

    touchedBy(lines: readonly (readonly GeoPoint[])[]): FeatureTarget[] {
        const builder = new ExtentBuilder();
        addExtent(builder, lines);
        const extent = builder.extent();
        if (!extent) return [];
        const found = new Set<FeatureTarget>();
        for (const key of cellKeys(extent.minLon, extent.minLat, extent.maxLon, extent.maxLat)) {
            for (const target of this.cells.get(key) ?? []) {
                const r = target.region;
                if (r.minLon <= extent.maxLon && r.maxLon >= extent.minLon && r.minLat <= extent.maxLat && r.maxLat >= extent.minLat) {
                    found.add(target);
                }
            }
        }
        return [...found];
    }
}

function* cellKeys(minLon: number, minLat: number, maxLon: number, maxLat: number): Iterable<string> {
    for (let x = Math.floor(minLon / GRID_CELL_DEG); x <= Math.floor(maxLon / GRID_CELL_DEG); x++) {
        for (let y = Math.floor(minLat / GRID_CELL_DEG); y <= Math.floor(maxLat / GRID_CELL_DEG); y++) yield `${x}:${y}`;
    }
}

function addExtent(extent: ExtentBuilder, lines: readonly (readonly GeoPoint[])[]): void {
    for (const line of lines) for (const point of line) extent.add(point);
}

function fallbackExtent(upstream: UpstreamSkiArea): GeoExtent | undefined {
    const hint = upstream.viewportHint;
    if (hint) return extentAround(hint.center, hint.widthM, hint.heightM, hint.bearingDeg);
    const geometry = upstream.geometryExtent;
    if (!geometry) return undefined;
    const isPoint = geometry.minLon === geometry.maxLon && geometry.minLat === geometry.maxLat;
    return isPoint ? extentAround(extentCenter(geometry), POINT_EXTENT_M, POINT_EXTENT_M) : geometry;
}
