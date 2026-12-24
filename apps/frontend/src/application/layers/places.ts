import type { RegionData } from '@/application/services/region-data';
import type { Building } from '@/domain/map-data/building';
import type { LabelCategory } from '@/domain/map-data/label-category';
import type { Poi } from '@/domain/map-data/poi';

/** Points of interest of one label category, as their layer builds them. */
export interface Places {
    attribution: string;
    /** Empty while the category is hidden: hidden places are not hovered either. */
    pois: Poi[];
    /** To put the places on their houses; none if they failed to load. */
    buildings: Building[];
    pins: boolean;
}

/** Loads the points of interest that `belongs` accepts, shown only while their label category is. */
export async function loadPlaces(
    data: RegionData,
    category: LabelCategory,
    belongs: (poi: Poi) => boolean,
    shownLabels: () => ReadonlySet<LabelCategory>
): Promise<Places> {
    const [{ pois, attribution }, buildings] = await Promise.all([data.pois(), data.buildingsIfLoaded()]);
    const pins = shownLabels().has(category);
    return { attribution, pois: pins ? pois.filter(belongs) : [], buildings, pins };
}
