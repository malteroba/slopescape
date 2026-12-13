import { describe, expect, it } from 'vitest';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
    downloadProgress,
    geoJsonSeqRecords,
    parsePoly,
    tagsFilterExpressions,
    toOsmElement,
} from '@/adapters/out/osmium/osmium-extract-source';
import { FakeLogger } from '~/fakes/fake-logger';

const RS = String.fromCharCode(0x1e);

describe('tagsFilterExpressions', () => {
    it('writes one expression per selector with its element types', () => {
        expect(
            tagsFilterExpressions([
                { types: ['node', 'way'], key: 'aerialway', value: 'station' },
                { types: ['way', 'relation'], key: 'building' },
            ])
        ).toEqual(['nw/aerialway=station', 'wr/building']);
    });
});

describe('parsePoly', () => {
    it('reads outer rings and holes of the Osmosis polygon format', () => {
        const polygon = parsePoly(
            [
                'austria',
                '1',
                '   0.0E+00   0.0E+00',
                '   1.0E+01   0.0E+00',
                '   1.0E+01   1.0E+01',
                'END',
                '!2',
                '4 4',
                '6 4',
                '6 6',
                'END',
                'END',
            ].join('\n')
        );

        expect(polygon.rings).toEqual([
            [
                [0, 0],
                [10, 0],
                [10, 10],
            ],
            [
                [4, 4],
                [6, 4],
                [6, 6],
            ],
        ]);
    });

    it('rejects broken coordinate lines', () => {
        expect(() => parsePoly('x\n1\nfoo bar\nEND\nEND')).toThrow('Invalid polygon coordinate line');
    });
});

describe('toOsmElement', () => {
    it('maps nodes', () => {
        const line = `${RS}{"type":"Feature","id":"n12","geometry":{"type":"Point","coordinates":[9.9,47.2]},"properties":{"natural":"tree"}}`;

        expect(toOsmElement(line)).toEqual({ type: 'node', id: 12, tags: { natural: 'tree' }, position: [9.9, 47.2] });
    });

    it('maps ways, closed ones included, to their line', () => {
        const line = `${RS}{"type":"Feature","id":"w7","geometry":{"type":"LineString","coordinates":[[1,1],[2,1],[2,2],[1,1]]},"properties":{"building":"yes"}}`;

        expect(toOsmElement(line)).toEqual({
            type: 'way',
            id: 7,
            tags: { building: 'yes' },
            geometry: [
                [1, 1],
                [2, 1],
                [2, 2],
                [1, 1],
            ],
        });
    });

    it('maps relation areas (odd area ids) to outer and inner members and restores type=multipolygon', () => {
        const ring = (d: number): number[][] => [
            [d, d],
            [d + 1, d],
            [d, d + 1],
            [d, d],
        ];
        const geometry = { type: 'MultiPolygon', coordinates: [[ring(0), ring(10)], [ring(20)]] };
        const line = `${RS}${JSON.stringify({ type: 'Feature', id: 'a9', geometry, properties: { landuse: 'forest' } })}`;

        expect(toOsmElement(line)).toEqual({
            type: 'relation',
            id: 4,
            tags: { landuse: 'forest', type: 'multipolygon' },
            members: [
                { role: 'outer', geometry: ring(0) },
                { role: 'inner', geometry: ring(10) },
                { role: 'outer', geometry: ring(20) },
            ],
        });
    });

    it('skips areas built from ways and empty lines', () => {
        const line = `${RS}{"type":"Feature","id":"a8","geometry":{"type":"MultiPolygon","coordinates":[]},"properties":{}}`;

        expect(toOsmElement(line)).toBeUndefined();
        expect(toOsmElement(RS)).toBeUndefined();
    });

    it('keeps only string tags', () => {
        const line = `{"type":"Feature","id":"n1","geometry":{"type":"Point","coordinates":[0,0]},"properties":{"name":"x","layer":1}}`;

        expect(toOsmElement(line)).toMatchObject({ tags: { name: 'x' } });
    });
});

describe('geoJsonSeqRecords', () => {
    it('splits at record separators, not at line breaks inside values, across chunks', async () => {
        const text = `${RS}{"a":"x\u2028y"}\n${RS}{"b":1}\n`;
        const bytes = new TextEncoder().encode(text);
        const chunks = [Buffer.from(bytes.slice(0, 5)), Buffer.from(bytes.slice(5))];

        const records: string[] = [];
        for await (const record of geoJsonSeqRecords(chunks)) records.push(record);

        expect(records.map((r) => JSON.parse(r) as unknown)).toEqual([{ a: 'x\u2028y' }, { b: 1 }]);
    });
});

describe('downloadProgress', () => {
    const MB = 1024 * 1024;
    const run = async (
        chunks: number[],
        total: number | undefined,
        unknownStep?: number
    ): Promise<{ bytes: number; messages: string[] }> => {
        const log = new FakeLogger();
        let bytes = 0;
        await pipeline(
            Readable.from(chunks.map((size) => Buffer.alloc(size))),
            downloadProgress('austria-latest.osm.pbf', total, log, unknownStep),
            new Writable({
                write(chunk: Buffer, _encoding, callback): void {
                    bytes += chunk.length;
                    callback();
                },
            })
        );
        return { bytes, messages: log.messages('info') };
    };

    it('logs every 10 % of a known size and passes all bytes through', async () => {
        const { bytes, messages } = await run([MB, MB, 3 * MB, 5 * MB], 10 * MB);

        expect(bytes).toBe(10 * MB);
        expect(messages).toEqual([
            '[geofabrik] austria-latest.osm.pbf: 1 MB downloaded (10 %)',
            '[geofabrik] austria-latest.osm.pbf: 2 MB downloaded (20 %)',
            '[geofabrik] austria-latest.osm.pbf: 5 MB downloaded (50 %)',
            '[geofabrik] austria-latest.osm.pbf: 10 MB downloaded (100 %)',
        ]);
    });

    it('logs in fixed steps without a known size', async () => {
        const { messages } = await run([3 * MB, 2 * MB, MB], undefined, 4 * MB);

        expect(messages).toEqual(['[geofabrik] austria-latest.osm.pbf: 5 MB downloaded']);
    });
});
