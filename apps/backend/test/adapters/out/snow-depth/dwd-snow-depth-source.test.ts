import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { DwdSnowDepthSource } from '@/adapters/out/snow-depth/dwd-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import { fakeJsonApi } from '~/fakes/fake-json-api';

const API = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip/recent';
const BOX = BoundingBox.create(10, 47.3, 10.5, 47.6);

const STATIONS = [
    'Stations_id von_datum bis_datum Stationshoehe geoBreite geoLaenge Stationsname Bundesland Abgabe',
    '----------- --------- --------- ------------- --------- --------- ------------ ---------- ------',
    '00275 19510101 20261223           1039   47.4650     10.1043 Balderschwang                            Bayern    Frei',
    '03730 19100101 20261223            806   47.3984     10.2759 Oberstdorf im Allgäu                     Bayern    Frei',
    '00001 19510101 19990101           1000   47.4000     10.2000 Geschlossen                              Bayern    Frei',
    '05792 19010101 20261223           2956   47.4210     10.9848 Zugspitze                                Bayern    Frei',
].join('\r\n');
const TABLE = [
    'STATIONS_ID;MESS_DATUM;QN_6;  RS; RSF;SH_TAG;NSH_TAG;eor',
    '        275;20261221;    1;   2.3;   4;  10;   1;eor',
    '        275;20261222;    1;   1.0;   4;  11;   2;eor',
    '        275;20261223;    1;   8.4;   4;-999;-999;eor',
    '',
].join('\r\n');

/** A ZIP archive of deflated files. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
    const local: Buffer[] = [];
    const directory: Buffer[] = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) {
        const content = deflateRawSync(text);
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(name.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(8, 10);
        entry.writeUInt32LE(content.length, 20);
        entry.writeUInt16LE(name.length, 28);
        entry.writeUInt32LE(offset, 42);
        local.push(header, Buffer.from(name), content);
        directory.push(entry, Buffer.from(name));
        offset += header.length + name.length + content.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(files).length, 10);
    end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...local, ...directory, end]));
}

describe('DwdSnowDepthSource (FR-WEATHER-002)', () => {
    it('reads the last snow depth of the open stations in the box', async () => {
        const { urls, options } = fakeJsonApi({
            [`${API}/RR_Tageswerte_Beschreibung_Stationen.txt`]: new Response(new Uint8Array(Buffer.from(STATIONS, 'latin1'))),
            [`${API}/tageswerte_RR_00275_akt.zip`]: new Response(zip({ 'Metadaten.txt': 'x', 'produkt_nieder_tag.txt': TABLE })),
            // Oberstdorf answers 404
        });
        const source = new DwdSnowDepthSource({ ...options, now: () => Date.parse('2026-12-24T12:00:00Z') });

        expect(await source.readLatest(BOX)).toEqual([
            {
                stationId: '00275',
                station: 'Balderschwang',
                location: { lon: 10.1043, lat: 47.465 },
                elevationM: 1039,
                depthCm: 11,
                measuredAt: new Date('2026-12-22T06:00:00Z'),
                provider: { name: 'Deutscher Wetterdienst', url: 'https://www.dwd.de/' },
            },
        ]);
        expect(urls).toHaveLength(3);
        await source.readLatest(BOX);
        expect(urls).toHaveLength(3);
    });
});
