import type { UnitSystem } from '@/domain/shared/units';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

/** Records what a card tells its snow reliability (`SkiAreaSnow`). */
export class FakeSnowPanel {
    readonly element = document.createElement('section');
    readonly shown: (string | undefined)[] = [];
    units: UnitSystem | undefined;

    showSkiArea(area: Pick<SkiArea, 'id'> | undefined): void {
        this.shown.push(area?.id);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
    }
}
