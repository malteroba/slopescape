import { describe, expect, it } from 'vitest';
import { SlfSnowDepthArchive } from '@/adapters/out/snow-depth/slf-snow-depth-archive';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const BASE = 'https://measurement-data.slf.ch';
const AREA = BoundingBox.create(9, 46, 10, 47);
const STATIONS = 'network,station_code,label,active,lon,lat,elevation,station_type';
const DAV2 = 'IMIS,DAV2,Bärentälli,True,9.819411,46.698888,2558,SNOW_FLAT';
const PLOT = 'BEOB,5WJ0,Weissfluhjoch,True,9.809,46.83,2536,';

async function read(files: {
    imisStations?: string[];
    imis?: string[];
    plotStations?: string[];
    plots?: string[];
}): Promise<{ values: SnowMeasurement[]; urls: string[] }> {
    const csv = (header: string, rows: string[] = []): Response => new Response([header, ...rows, ''].join('\n'));
    const { urls, options } = fakeJsonApi({
        [`${BASE}/imis/stations.csv`]: csv(STATIONS, files.imisStations),
        [`${BASE}/imis/data/daily_snow_values/daily_snow.csv`]: csv('station_code,measure_date,hyear,HS,HN_1D', files.imis),
        [`${BASE}/study-plot/stations.csv`]: csv(STATIONS, files.plotStations),
        [`${BASE}/study-plot/data/all-stations.csv`]: csv('station_code,measure_date,hyear,HS,HN_1D,HNW_1D', files.plots),
    });
    const values: SnowMeasurement[] = [];
    for await (const part of new SlfSnowDepthArchive(options).read(AREA, new Date('2016-08-01'))) values.push(...part);
    return { values, urls };
}

describe('SlfSnowDepthArchive (ADR-0055)', () => {
    it('gives the days of automatic stations and study plots under the ids of their current values', async () => {
        const { values } = await read({
            imisStations: [DAV2],
            imis: ['DAV2,2017-01-02 00:00:00+00:00,2017,81.5,3'],
            plotStations: [PLOT],
            plots: ['5WJ0,2017-01-02 06:00:00+00:00,2017,90,,'],
        });
        const provider = { name: 'SLF', url: 'https://www.slf.ch/' };
        expect(values).toEqual([
            {
                stationId: 'DAV2',
                station: 'Bärentälli',
                location: { lon: 9.819411, lat: 46.698888 },
                elevationM: 2558,
                provider,
                depthCm: 81.5,
                measuredAt: new Date('2017-01-02T00:00:00Z'),
            },
            {
                stationId: '5WJ0',
                station: 'Weissfluhjoch',
                location: { lon: 9.809, lat: 46.83 },
                elevationM: 2536,
                provider,
                depthCm: 90,
                measuredAt: new Date('2017-01-02T06:00:00Z'),
            },
        ]);
    });

    it('leaves out earlier days, days without a value and sensor failures, and takes small negative values as no snow', async () => {
        const { values } = await read({
            imisStations: [DAV2],
            imis: [
                'DAV2,2016-07-31 00:00:00+00:00,2016,1,',
                'DAV2,2016-08-01 00:00:00+00:00,2016,-3.2,',
                'DAV2,2016-08-02 00:00:00+00:00,2016,,',
                'DAV2,2016-08-03 00:00:00+00:00,2016,-40,',
                'DAV2,2016-08-04 00:00:00+00:00,2016,0,',
            ],
        });
        expect(values.map(({ depthCm, measuredAt }) => [measuredAt.toISOString().slice(0, 10), depthCm])).toEqual([
            ['2016-08-01', 0],
            ['2016-08-04', 0],
        ]);
    });

    it('reads no values where no station of the area measures snow', async () => {
        const { values, urls } = await read({
            imisStations: ['IMIS,ERN1,"Ernergalen, Windstation",False,9.5,46.5,2600,WIND', 'IMIS,FAR2,Far,True,7,46.5,2000,SNOW_FLAT'],
        });
        expect(values).toEqual([]);
        expect(urls).toEqual([`${BASE}/imis/stations.csv`, `${BASE}/study-plot/stations.csv`]);
    });

    it('reads names with a comma', async () => {
        const { values } = await read({
            imisStations: ['IMIS,KLT3,"Ruoggis, Unter Stafel",True,9.1,46.9,1258,SNOW_FLAT'],
            imis: ['KLT3,2017-01-02 00:00:00+00:00,2017,20,'],
        });
        expect(values.map(({ station, elevationM }) => [station, elevationM])).toEqual([['Ruoggis, Unter Stafel', 1258]]);
    });

    it('fails when a column is missing', async () => {
        const { options } = fakeJsonApi({ [`${BASE}/imis/stations.csv`]: new Response('code,label\nDAV2,Bärentälli\n') });
        const parts = new SlfSnowDepthArchive(options).read(AREA, new Date('2016-08-01'));
        await expect(parts.next()).rejects.toThrow('Unexpected columns');
    });
});
