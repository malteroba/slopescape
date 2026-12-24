import type { UnitSystem } from '@/domain/shared/units';

/** Records what a card tells its weather (`SkiAreaWeather`). */
export class FakeWeatherPanel {
    readonly element = document.createElement('div');
    readonly shown: (string | undefined)[] = [];
    units: UnitSystem | undefined;

    showSkiArea(id: string | undefined): void {
        this.shown.push(id);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
    }
}
