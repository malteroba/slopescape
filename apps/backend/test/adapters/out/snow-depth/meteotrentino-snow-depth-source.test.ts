import { describe, expect, it } from 'vitest';
import { MeteotrentinoSnowDepthSource } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://dati.meteotrentino.it/service.asmx';
const survey = (code: string, date: string, time: string, depth: string): string =>
    `<rilievo_neve>\n<dataMis>${date} 00:00:00</dataMis><codStaz>${code}</codStaz><oraDB>${time}</oraDB><hs>${depth}</hs></rilievo_neve>`;
const xml = (name: string, ...records: string[]): Response =>
    new Response(`<?xml version="1.0"?><ArrayOf${name}>${records.join('\n')}</ArrayOf${name}>`);

describe('MeteotrentinoSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the latest survey of each station with its place', async () => {
        const { options } = fakeJsonApi({
            [`${API}/listaCampiNeve`]: xml(
                'Anagrafica_neve',
                '<anagrafica_neve><codice>11AN</codice><nome>ANDALO PAESE</nome><quota>1047</quota><utmlat>654463</utmlat><utmlon>5115044</utmlon></anagrafica_neve>'
            ),
            [`${API}/tuttiUltimiRilieviNeve`]: xml(
                'Rilievo_neve',
                survey('11AN', '24/12/2026', '940', '///'),
                survey('11AN', '23/12/2026', '830', '025'),
                survey('11AN', '22/12/2026', '800', '030'),
                survey('XX', '24/12/2026', '800', '099')
            ),
        });

        const measurements = await new MeteotrentinoSnowDepthSource(options).readLatest(BoundingBox.create(10.9, 46.1, 11.1, 46.3));

        expect(measurements).toHaveLength(1);
        expect(measurements[0]).toMatchObject({
            stationId: '11AN',
            station: 'Andalo Paese',
            elevationM: 1047,
            depthCm: 25,
            measuredAt: new Date('2026-12-23T07:30:00Z'),
            provider: { name: 'Meteotrentino' },
        });
    });

    it('fails on an answer that is not the list', async () => {
        const { options } = fakeJsonApi({ [API]: new Response('<html>maintenance</html>') });
        await expect(new MeteotrentinoSnowDepthSource(options).readLatest(BoundingBox.create(10, 46, 11, 47))).rejects.toThrow();
    });
});
