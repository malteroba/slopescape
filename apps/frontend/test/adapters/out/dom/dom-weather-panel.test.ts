// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomWeatherPanel, FORECAST_FAILED, NO_STATION } from '@/adapters/out/dom/dom-weather-panel';
import type { AirTemperature, SnowMeasurement, WeatherForecast } from '@/domain/ski-areas/weather';

const NOW = new Date(2026, 11, 24, 15, 0);
const frostAbove = (elevationM: number): AirTemperature[] => [
    { elevationM: elevationM - 500, celsius: 3 },
    { elevationM: elevationM + 500, celsius: -3 },
];
const FORECAST: WeatherForecast = {
    elevationsM: [2021, 689],
    days: [
        { date: '2026-12-24', snowfallCm: [0, 0], rainMm: [0, 0], cloudCoverPercent: 10, temperatures: frostAbove(2712) },
        { date: '2026-12-25', snowfallCm: [18, 6], rainMm: [0, 0], cloudCoverPercent: 100, temperatures: frostAbove(1080) },
        { date: '2026-12-26', snowfallCm: [0.3, 0], rainMm: [2, 12], cloudCoverPercent: 90 },
    ],
    updatedAt: NOW,
    provider: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
};
const station = (name: string, extra: Partial<SnowMeasurement> = {}): SnowMeasurement => ({
    station: name,
    elevationM: 1790,
    distanceKm: 7.6,
    depthCm: 76,
    measuredAt: new Date(2026, 11, 24, 12, 0),
    provider: { name: 'SLF', url: 'https://www.slf.ch/' },
    ...extra,
});

describe('DomWeatherPanel (FR-WEATHER-003)', () => {
    let appear: () => void;
    let loadForecast: (id: string) => Promise<WeatherForecast>;
    let loadSnowDepth: (id: string) => Promise<SnowMeasurement[]>;
    let stopped: number;

    const setup = (): DomWeatherPanel =>
        new DomWeatherPanel(document, {
            loadForecast: (id) => loadForecast(id),
            loadSnowDepth: (id) => loadSnowDepth(id),
            whenVisible: (_element, callback) => {
                appear = callback;
                return () => void stopped++;
            },
            now: () => NOW,
        });
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
    const sections = (panel: DomWeatherPanel): HTMLElement[] => [...panel.element.querySelectorAll('section')];
    const texts = (panel: DomWeatherPanel, selector: string): string[] =>
        [...panel.element.querySelectorAll(selector)].map((element) => element.textContent);

    beforeEach(() => {
        stopped = 0;
        loadForecast = vi.fn(async () => FORECAST);
        loadSnowDepth = vi.fn(async () => [station('Freschenhaus'), station('Damüls', { depthCm: 85, elevationM: 1573, distanceKm: 0.4 })]);
    });

    it('loads only once it can be seen, with placeholders until then', async () => {
        const panel = setup();
        expect(panel.element.hidden).toBe(true);
        panel.showSkiArea('a');

        expect(panel.element.hidden).toBe(false);
        expect(texts(panel, 'h3')).toEqual(['Snow depth', 'Forecast']);
        expect(sections(panel).map((section) => section.getAttribute('aria-busy'))).toEqual(['true', 'true']);
        expect(loadForecast).not.toHaveBeenCalled();

        appear();
        await settle();
        expect(loadForecast).toHaveBeenCalledExactlyOnceWith('a');
        expect(loadSnowDepth).toHaveBeenCalledExactlyOnceWith('a');
        expect(panel.element.querySelector('.weather-skeleton')).toBeNull();
    });

    it('shows the stations with their source', async () => {
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        await settle();

        expect(texts(panel, '.snow-depths li')).toEqual(['76 cmat 1,790 mFreschenhaus, 8 km', '85 cmat 1,573 mDamüls, 1 km']);
        const note = sections(panel)[0]!.querySelector('p')!;
        expect(note.textContent).toBe('Measured today, 12:00 · SLF');
        expect(note.querySelector('a')!.href).toBe('https://www.slf.ch/');
    });

    it('shows the forecast with bars for both elevations', async () => {
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        await settle();

        expect(texts(panel, '.weather-heading span')).toEqual(['18 cm new snow']);
        expect(texts(panel, '.snow-legend-entry')).toEqual(['2,021 m', '689 m']);
        expect(texts(panel, '.forecast-day')).toEqual(['Today', 'Fri', 'Sat']);
        expect(texts(panel, '.snow-bars')).toEqual(['–', '186', '<1']);
        expect(texts(panel, '.freezing-level')).toEqual(['2,700', '1,100', '']);
        expect([...panel.element.querySelectorAll('svg.weather-icon')].map((icon) => icon.getAttribute('aria-label'))).toEqual([
            'sunny',
            'snow',
            'rain',
        ]);
        expect(panel.element.querySelectorAll('.snow-bars')[1]!.getAttribute('aria-label')).toBe('18 cm at 2,021 m, 6 cm at 689 m');
        expect(sections(panel)[1]!.querySelector('a')!.href).toBe('https://open-meteo.com/');
    });

    it('shows imperial units', async () => {
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        await settle();
        panel.setUnits('imperial');

        expect(texts(panel, '.snow-depths li')[0]).toBe('30 inat 5,873 ftFreschenhaus, 4.7 mi');
        expect(texts(panel, '.freezing-level')).toEqual(['8,900', '3,500', '']);
        expect(loadForecast).toHaveBeenCalledTimes(1);
    });

    it('says so when there is no station', async () => {
        loadSnowDepth = async () => [];
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        await settle();
        expect(texts(panel, '.no-station')).toEqual([NO_STATION]);
    });

    it('keeps the snow depth when the forecast fails, and tries again', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        loadForecast = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(FORECAST);
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        await settle();

        expect(texts(panel, '.weather-failure span')).toEqual([FORECAST_FAILED]);
        expect(texts(panel, '.snow-depths li')).toHaveLength(2);
        panel.element.querySelector<HTMLButtonElement>('.weather-failure button')!.click();
        await settle();
        expect(texts(panel, '.forecast-day')).toHaveLength(3);
        expect(loadSnowDepth).toHaveBeenCalledTimes(1);
    });

    it('drops the answer for a ski area that is no longer shown', async () => {
        const answers = new Map<string, (value: SnowMeasurement[]) => void>();
        loadSnowDepth = (id) => new Promise((resolve) => answers.set(id, resolve));
        const panel = setup();
        panel.showSkiArea('a');
        appear();
        panel.showSkiArea('b');
        appear();
        answers.get('b')!([station('B')]);
        answers.get('a')!([station('A')]);
        await settle();

        expect(texts(panel, '.snow-depths li')).toEqual(['76 cmat 1,790 mB, 8 km']);
        panel.showSkiArea(undefined);
        expect(panel.element.hidden).toBe(true);
        expect(stopped).toBe(2);
    });
});
