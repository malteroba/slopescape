import { describe, expect, it } from 'vitest';
import { MeteoHubSnowDepthSource } from '@/adapters/out/snow-depth/meteohub-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://meteohub.agenziaitaliameteo.it/api/observations?q=';
const BOX = BoundingBox.create(6.6, 44, 13, 46.7);
const NOW = Date.parse('2026-12-29T15:08:30Z');

const value = (val: number, time = '14:30', rel = 1): unknown => ({ val, ref: `2026-12-29T${time}:00`, rel });
const station = (name: string, val: unknown[], stat: { net?: string; lat?: number; lon?: number } = {}): unknown => ({
    stat: { net: 'dpcn-piemonte', lat: 45.19167, lon: 6.985, details: [{ var: 'B01019', val: name }], ...stat },
    prod: [{ var: 'B13013', lev: '1,0,0,0', trange: '254,0,0', val }],
});
const elevation = (elevationM: number): unknown => ({
    data: [{ stat: { net: 'n', lat: 45, lon: 7, details: [{ var: 'B07030', val: elevationM }] }, prod: [] }],
});

/** Requests for one station carry its latitude, the one for all of them does not. */
function createSource(stations: unknown[], elevations: Record<string, unknown> = {}): { source: MeteoHubSnowDepthSource; urls: string[] } {
    const { urls, options } = fakeJsonApi({ [API]: { data: stations } });
    const fetchFn = async (url: string): Promise<Response> => {
        const lat = new URL(url).searchParams.get('lat');
        if (lat === null) return options.fetchFn(url);
        urls.push(url);
        return lat in elevations ? Response.json(elevations[lat]) : new Response('', { status: 404 });
    };
    return { source: new MeteoHubSnowDepthSource({ ...options, fetchFn, now: () => NOW }), urls };
}

const depths = (values: SnowMeasurement[]): [string, number][] => values.map(({ station: name, depthCm }) => [name, depthCm]);

describe('MeteoHubSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the newest snow depth of the stations in the box', async () => {
        const { source, urls } = createSource(
            [
                station('Barcenisio', [value(0.4, '13:30'), value(0.46), value(0.9, '15:00', 0)]),
                station('Elsewhere', [value(0.4)], { lat: 41, lon: 14 }),
                station('Of another service', [value(0.4)], { net: 'dpcn-bolzanoboze' }),
            ],
            { '45.19167': elevation(1530) }
        );

        const expected = {
            stationId: 'dpcn-piemonte/45.19167,6.985',
            station: 'Barcenisio',
            location: { lon: 6.985, lat: 45.19167 },
            elevationM: 1530,
            depthCm: 46,
            measuredAt: new Date('2026-12-29T14:30:00Z'),
            provider: { name: 'Arpa Piemonte', url: 'https://www.arpa.piemonte.it/' },
        };
        expect(await source.readLatest(BOX)).toEqual([expected]);
        expect(new URL(urls[0] ?? '').searchParams.get('q')).toBe(
            'reftime:>=2026-12-29 09:08,<=2026-12-29 15:08;product:B13013;license:CCBY_COMPLIANT'
        );

        // the elevation is not asked for again
        expect(await source.readLatest(BOX)).toEqual([expected]);
        expect(urls).toHaveLength(3);
    });

    it('takes a little less than nothing as bare ground and leaves out what is far below', async () => {
        const stations = [station('Bare', [value(-0.02)]), station('Broken', [value(-3)], { lat: 45.5 })];
        const { source } = createSource(stations, { '45.19167': elevation(1530), '45.5': elevation(1000) });
        expect(depths(await source.readLatest(BOX))).toEqual([['Bare', 0]]);
    });

    it('knows the elevation of stations that have none and leaves out others without', async () => {
        const stations = [
            station('MONTE CHERZ', [value(0.7)], { net: 'dpcn-veneto', lat: 46.51583, lon: 11.87944 }),
            station('New', [value(0.7)], { lat: 45.5 }),
        ];
        const { source } = createSource(stations, { '45.5': elevation(0) });
        expect((await source.readLatest(BOX)).map(({ station: name, elevationM }) => [name, elevationM])).toEqual([['Monte Cherz', 2011]]);
    });
});
