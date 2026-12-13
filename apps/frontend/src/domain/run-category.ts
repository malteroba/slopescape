import type { SkiAreaFeatures, SkiRun } from './ski-feature';

/** Kinds of runs that can be shown or hidden one by one (FR-FEAT-013). */
export const RUN_CATEGORIES = ['pistes', 'freeride', 'snow_park', 'nordic', 'skitour', 'sled', 'hike', 'other'] as const;
export type RunCategory = (typeof RUN_CATEGORIES)[number];

/** Shown until the user chooses: the downhill pistes and snow parks. */
export const DEFAULT_RUN_CATEGORIES: readonly RunCategory[] = ['pistes', 'snow_park'];

/** OSM `piste:type` values by category; values not listed here (e.g. `fatbike`, `ice_skate`) are `other`. */
const CATEGORY_BY_USE: Readonly<Record<string, RunCategory>> = {
    downhill: 'pistes',
    connection: 'pistes',
    playground: 'pistes',
    snow_park: 'snow_park',
    nordic: 'nordic',
    skitour: 'skitour',
    sled: 'sled',
    hike: 'hike',
};

/** `piste:difficulty` values of unsecured routes: such downhill runs are `freeride`, not `pistes`. */
const FREERIDE_DIFFICULTIES: ReadonlySet<string> = new Set(['freeride', 'extreme']);

/** The categories of a run, one per use; a run without uses is `other`. */
export function runCategories(run: Pick<SkiRun, 'uses' | 'difficulty'>): RunCategory[] {
    const freeride = run.difficulty !== undefined && FREERIDE_DIFFICULTIES.has(run.difficulty);
    const categories = run.uses.map((use) => (use === 'downhill' && freeride ? 'freeride' : (CATEGORY_BY_USE[use] ?? 'other')));
    return categories.length > 0 ? [...new Set(categories)] : ['other'];
}

/** The features with only the runs of a shown category (any of its uses); lifts are kept. */
export function withRunCategories(features: SkiAreaFeatures, shown: ReadonlySet<RunCategory>): SkiAreaFeatures {
    return {
        ...features,
        features: features.features.filter(
            (feature) => feature.kind !== 'run' || runCategories(feature).some((category) => shown.has(category))
        ),
    };
}

/** The categories in the order of `RUN_CATEGORIES`, without duplicates. */
export function orderedRunCategories(categories: Iterable<RunCategory>): RunCategory[] {
    const set = new Set(categories);
    return RUN_CATEGORIES.filter((category) => set.has(category));
}
