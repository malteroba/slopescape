import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TemperatureLegend } from '@/application/ports/temperature-view';
import { TemperatureLayer } from '@/application/services/temperature-layer';
import { ViewerState } from '@/application/services/viewer-state';
import type { ForecastDay, WeatherForecast } from '@/domain/ski-areas/weather';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeAttributionView, FakeSceneRenderer, fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());

const day = (date: string, celsius: number): ForecastDay => ({
    date,
    snowfallCm: [0],
    rainMm: [0],
    temperatures: [
        { elevationM: 1000, celsius },
        { elevationM: 2000, celsius: celsius - 6 },
    ],
});
const forecast = (...days: ForecastDay[]): WeatherForecast => ({
    elevationsM: [2000],
    days,
    updatedAt: new Date(0),
    provider: { name: 'Fake', url: 'https://weather.example/' },
});
const monday = day('2027-01-04', 3);
const tuesday = day('2027-01-05', -2);

describe('TemperatureLayer (FR-TEX-008)', () => {
    let state: ViewerState;
    let renderer: FakeSceneRenderer;
    let legends: (TemperatureLegend | undefined)[];
    let asked: string[];
    let answer: () => Promise<WeatherForecast>;
    let layer: TemperatureLayer;
    let attributions: FakeAttributionView;

    const open = (skiAreaId?: string): void =>
        state.setTerrain({ bbox, data: fakeRegionData({ bbox, ...(skiAreaId !== undefined && { skiAreaId }) }), model, attribution: '' });

    beforeEach(() => {
        state = new ViewerState('temperature');
        renderer = new FakeSceneRenderer();
        legends = [];
        asked = [];
        answer = async () => forecast(monday, tuesday);
        attributions = new FakeAttributionView();
        layer = new TemperatureLayer({
            state,
            renderer,
            forecasts: {
                forecast: (id) => {
                    asked.push(id);
                    return answer();
                },
            },
            attributions,
            view: { show: (legend) => void legends.push(legend), hide: () => void legends.push(undefined) },
        });
    });

    it('shows today and then the chosen day, asking once', async () => {
        open('a');
        await layer.update();
        await layer.showDay(tuesday.date);

        expect(asked).toEqual(['a']);
        expect(renderer.temperatures).toEqual([monday.temperatures, tuesday.temperatures]);
        expect(legends).toMatchObject([
            { state: 'loading' },
            { state: 'ready', day: monday, today: monday.date },
            { state: 'ready', day: tuesday, today: monday.date, minElevationM: model.bounds.min.y, maxElevationM: model.bounds.max.y },
        ]);
        expect(attributions.shown.at(-1)!.onMap).toEqual(['Fake']);

        state.textureMode = 'slope';
        await layer.update();
        expect(attributions.shown.at(-1)!.onMap).toEqual([]);
    });

    it('asks for nothing in another mode and removes what was shown', async () => {
        state.textureMode = 'landcover';
        open('a');
        await layer.update();

        expect(asked).toEqual([]);
        expect(renderer.temperatures).toEqual([undefined]);
        expect(legends).toEqual([undefined]);
    });

    it('starts with today again in another ski area', async () => {
        open('a');
        await layer.update();
        await layer.showDay(tuesday.date);
        open('b');
        await layer.update();

        expect(asked).toEqual(['a', 'b']);
        expect(legends.at(-1)).toMatchObject({ day: monday });
    });

    it('drops an answer that comes after the mode has changed', async () => {
        let resolve!: (value: WeatherForecast) => void;
        answer = () => new Promise((done) => (resolve = done));
        open('a');
        const update = layer.update();
        state.textureMode = 'slope';
        await layer.update();
        resolve(forecast(monday));
        await update;

        expect(renderer.temperatures).toEqual([undefined]);
        expect(legends.at(-1)).toBeUndefined();
    });

    it('says when it failed and asks again with the next update', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        answer = async () => Promise.reject(new Error('HTTP 503'));
        open('a');
        await layer.update();
        expect(legends.at(-1)).toEqual({ state: 'failed' });

        answer = async () => forecast(monday);
        await layer.update();
        expect(legends.at(-1)).toMatchObject({ state: 'ready' });
    });

    it('asks again after a failure that came while another mode was shown', async () => {
        let reject!: (error: Error) => void;
        answer = () => new Promise((_, fail) => (reject = fail));
        open('a');
        const update = layer.update();
        state.textureMode = 'slope';
        await layer.update();
        reject(new Error('HTTP 503'));
        await update;

        state.textureMode = 'temperature';
        answer = async () => forecast(monday);
        await layer.update();
        expect(legends.at(-1)).toMatchObject({ state: 'ready' });
    });

    it('says so without a ski area or temperatures', async () => {
        open();
        await layer.update();
        answer = async () => forecast({ date: '2027-01-04', snowfallCm: [0], rainMm: [0] });
        open('a');
        await layer.update();

        expect(legends).toEqual([{ state: 'empty' }, { state: 'loading' }, { state: 'empty' }]);
        expect(renderer.temperatures).toEqual([undefined]);
    });
});
