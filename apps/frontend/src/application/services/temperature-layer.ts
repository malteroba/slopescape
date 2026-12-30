import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { TemperatureView } from '@/application/ports/temperature-view';
import type { WeatherRepository } from '@/application/ports/weather-repository';
import type { ViewerState } from '@/application/services/viewer-state';
import type { WeatherForecast } from '@/domain/ski-areas/weather';

export interface TemperatureLayerDependencies {
    state: ViewerState;
    forecasts: Pick<WeatherRepository, 'forecast'>;
    renderer: Pick<SceneRenderer, 'setTemperatures'>;
    view: TemperatureView;
}

/**
 * The air temperature by height on the terrain (FR-TEX-008): loads the forecast of the shown ski area once the texture
 * mode asks for it and shows one of its days, today first.
 */
export class TemperatureLayer {
    private loading: { skiAreaId: string; forecast: Promise<WeatherForecast> } | undefined;
    /** The chosen day of that ski area. */
    private date: string | undefined;

    constructor(private readonly deps: TemperatureLayerDependencies) {}

    /** Shows what fits the state; called whenever the terrain, the texture mode or the units change. */
    async update(): Promise<void> {
        const { state, forecasts, renderer, view } = this.deps;
        const { terrain } = state;
        if (!terrain || state.textureMode !== 'temperature') {
            renderer.setTemperatures(undefined);
            view.hide();
            return;
        }
        const { skiAreaId } = terrain.data.request;
        if (skiAreaId === undefined) {
            view.show({ state: 'empty' });
            return;
        }
        if (this.loading?.skiAreaId !== skiAreaId) {
            this.loading = { skiAreaId, forecast: forecasts.forecast(skiAreaId) };
            this.date = undefined;
            view.show({ state: 'loading' });
        }
        const { loading } = this;
        const isCurrent = (): boolean => state.terrain === terrain && state.textureMode === 'temperature' && this.loading === loading;
        try {
            const { days: allDays, provider } = await loading.forecast;
            if (!isCurrent()) return;
            const days = allDays.filter(({ temperatures }) => temperatures !== undefined);
            const day = days.find(({ date }) => date === this.date) ?? days[0];
            renderer.setTemperatures(day?.temperatures);
            view.show(
                day ? { state: 'ready', days, day, today: allDays[0]!.date, provider, units: state.settings.units } : { state: 'empty' }
            );
        } catch (error) {
            const wasCurrent = isCurrent();
            // the next update asks again
            if (this.loading === loading) this.loading = undefined;
            if (!wasCurrent) return;
            console.warn(error);
            view.show({ state: 'failed' });
        }
    }

    async showDay(date: string): Promise<void> {
        this.date = date;
        await this.update();
    }
}
