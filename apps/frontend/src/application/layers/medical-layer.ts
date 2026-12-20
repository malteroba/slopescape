import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { isMedical } from '@/domain/medical';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/units';

/**
 * Doctors, pharmacies, defibrillators, first-aid and mountain-rescue posts to hover and select (FR-FEAT-008), like the
 * restaurants: targets around their location and on their house, and a pin each, only while the label category `medical` is shown. Without buildings
 * (failed to load) they are hit by the circle and the pin alone.
 */
export class MedicalLayer implements MapLayer {
    readonly id = 'medical';
    readonly title = 'Medical';

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'medical' | 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const [{ pois, attribution }, buildings] = await Promise.all([
            data.pois(),
            data.buildings().then(
                (result) => result.buildings,
                () => []
            ),
        ]);
        const shown = this.shownLabels().has('medical');
        return {
            attribution,
            build: {
                kind: 'medical',
                // hidden medical places are not hovered either
                pois: shown ? pois.filter(isMedical) : [],
                buildings,
                pins: shown,
                units: this.units(),
                style: { buildings: this.style.buildings, lifts: this.style.lifts, medical: this.style.medical, labels: this.style.labels },
            },
        };
    }
}
