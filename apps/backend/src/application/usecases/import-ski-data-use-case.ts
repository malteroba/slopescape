import type { SkiAreaCatalog, SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import type { SkiDataBuild, SkiDataSource, UpstreamPlace, UpstreamSkiArea, UpstreamSkiFeature } from '@/application/ports/ski-data-source';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ExtentBuilder, type GeoExtent, extentAround, extentCenter } from '@/domain/geo-extent';
import { deriveRegionBox } from '@/domain/region-box';
import type { RegionLimits } from '@/domain/region-limits';
import { type SkiArea, isSkiAreaActivity } from '@/domain/ski-area';
import { deriveSkiAreaId } from '@/domain/ski-area-id';

export interface ImportSkiDataOptions {
    /** ISO 3166-1 alpha-2 codes of the countries to keep (FR-SEARCH-002). */
    countries: readonly string[];
    /** Margin around the lift/run extent in metres. */
    regionMarginM?: number;
    now?: () => Date;
}

export type ImportSkiDataResult =
    | { status: 'up-to-date'; version: string }
    | { status: 'imported'; version: string; skiAreas: number; skippedWithoutId: number; duplicateIds: number };

/** Bump when the derivation changes, so an unchanged upstream build is imported again. */
export const IMPORT_REVISION = 1;

/** Catalog version: upstream build plus import revision. */
export const catalogVersion = (build: SkiDataBuild): string => `${build.version}+r${IMPORT_REVISION}`;

/** Fallback extent size for ski areas known only by a point. */
const POINT_EXTENT_M = 4000;

interface Candidate {
    readonly upstream: UpstreamSkiArea;
    readonly place: UpstreamPlace;
    readonly id: string;
    readonly lifts: ExtentBuilder;
    readonly all: ExtentBuilder;
    liftCount: number;
}

/**
 * Imports the ski-area catalog (ADR-0008): restores the stored catalog on first use, skips builds that are
 * already imported, derives regions and stable IDs, and replaces the stored and in-memory catalog only
 * after a complete import – a failing import keeps the previous catalog (FR-SEARCH-008).
 */
export class ImportSkiDataUseCase {
    private restored = false;
    private readonly countries: ReadonlySet<string>;
    private readonly regionMarginM: number;
    private readonly now: () => Date;

    constructor(
        private readonly deps: { source: SkiDataSource; catalog: SkiAreaCatalog; index: Pick<SkiAreaIndex, 'version' | 'replace'> },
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
        const { candidates, skippedWithoutId } = await this.collectSkiAreas(build);
        await this.addFeatures(this.deps.source.lifts(build), candidates, true);
        await this.addFeatures(this.deps.source.runs(build), candidates, false);
        const { areas, duplicateIds } = this.toSkiAreas(candidates.values());
        if (areas.length === 0) {
            throw new Error(`Ski data build ${build.version} contains no matching ski areas.`);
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

    private async collectSkiAreas(build: SkiDataBuild): Promise<{ candidates: Map<string, Candidate>; skippedWithoutId: number }> {
        const candidates = new Map<string, Candidate>();
        let skippedWithoutId = 0;
        for await (const upstream of this.deps.source.skiAreas(build)) {
            const place = upstream.places.find((p) => this.countries.has(p.countryCode));
            if (!upstream.name?.trim() || upstream.status !== 'operating' || !place) continue;
            const id = deriveSkiAreaId(upstream.sources);
            if (!id) {
                skippedWithoutId++;
                continue;
            }
            candidates.set(upstream.upstreamId, {
                upstream,
                place,
                id,
                lifts: new ExtentBuilder(),
                all: new ExtentBuilder(),
                liftCount: 0,
            });
        }
        return { candidates, skippedWithoutId };
    }

    private async addFeatures(
        features: AsyncIterable<UpstreamSkiFeature>,
        candidates: Map<string, Candidate>,
        isLift: boolean
    ): Promise<void> {
        for await (const feature of features) {
            if (feature.status !== 'operating') continue;
            for (const skiAreaId of feature.skiAreaIds) {
                const candidate = candidates.get(skiAreaId);
                if (!candidate) continue;
                for (const point of feature.points) {
                    candidate.all.add(point);
                    if (isLift) candidate.lifts.add(point);
                }
                if (isLift) candidate.liftCount++;
            }
        }
    }

    private toSkiAreas(candidates: Iterable<Candidate>): { areas: SkiArea[]; duplicateIds: number } {
        const byId = new Map<string, SkiArea>();
        let duplicateIds = 0;
        for (const candidate of candidates) {
            const area = this.toSkiArea(candidate);
            if (!area) continue;
            const existing = byId.get(area.id);
            if (existing) {
                duplicateIds++;
                if (existing.liftCount >= area.liftCount) continue;
            }
            byId.set(area.id, area);
        }
        return { areas: [...byId.values()], duplicateIds };
    }

    private toSkiArea({ upstream, place, id, lifts, all, liftCount }: Candidate): SkiArea | undefined {
        const extent = all.extent() ?? fallbackExtent(upstream);
        if (!extent) return undefined;
        const anchor = lifts.centroid() ?? extentCenter(extent);
        const core = lifts.extent();
        const { bbox, isExcerpt } = deriveRegionBox({ extent, ...(core && { core }) }, anchor, this.limits, this.regionMarginM);
        return {
            id,
            name: upstream.name!.trim(),
            countryCode: place.countryCode,
            countryName: place.countryName,
            ...(place.region && { regionName: place.region }),
            ...(place.locality && { locality: place.locality }),
            activities: upstream.activities.filter(isSkiAreaActivity),
            region: bbox,
            isExcerpt,
            anchor,
            liftCount,
        };
    }
}

function fallbackExtent(upstream: UpstreamSkiArea): GeoExtent | undefined {
    const hint = upstream.viewportHint;
    if (hint) return extentAround(hint.center, hint.widthM, hint.heightM, hint.bearingDeg);
    const geometry = upstream.geometryExtent;
    if (!geometry) return undefined;
    const isPoint = geometry.minLon === geometry.maxLon && geometry.minLat === geometry.maxLat;
    return isPoint ? extentAround(extentCenter(geometry), POINT_EXTENT_M, POINT_EXTENT_M) : geometry;
}
