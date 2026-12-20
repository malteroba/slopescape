import { describe, expect, it } from 'vitest';
import { SkiConnections, type TrackPoint, connectedGroups } from '@/domain/ski-connections';

/** 0.001° of latitude are 111 m. */
const at = (lat: number, elevationM?: number, lon = 10): TrackPoint => ({ lon, lat, ...(elevationM !== undefined && { elevationM }) });

const pairs = (connections: SkiConnections): string[] =>
    [...connections.find()].flatMap(([a, others]) => [...others].filter((b) => a < b).map((b) => `${a}-${b}`)).sort();

describe('SkiConnections (ADR-0035)', () => {
    it('connects ski areas whose runs meet at the same height', () => {
        const connections = new SkiConnections();
        connections.add(['a'], false, [[at(47, 2000), at(47.01, 1500)]]);
        connections.add(['b'], false, [[at(47.0107, 1505), at(47.02, 1000)]]);

        expect(pairs(connections)).toEqual(['a-b']);
    });

    it('joins runs between their mapped points', () => {
        const connections = new SkiConnections();
        connections.add(['a'], false, [[at(47, 2000), at(47.02, 1000)]]);
        connections.add(['b'], false, [[at(47.01, 1500, 10.0005), at(47.01, 1495, 10.02)]]);

        expect(pairs(connections)).toEqual(['a-b']);
    });

    it('does not connect runs further apart than 100 m', () => {
        const connections = new SkiConnections();
        connections.add(['a'], false, [[at(47, 2000), at(47.01, 1500)]]);
        connections.add(['b'], false, [[at(47.011, 1500), at(47.02, 1000)]]);

        expect(pairs(connections)).toEqual([]);
    });

    it('does not connect areas with a way in one direction only', () => {
        const connections = new SkiConnections();
        connections.add(['upper'], false, [[at(47, 2000), at(47.01, 1800)]]);
        connections.add(['lower'], false, [[at(47.0105, 1700), at(47.02, 1000)]]);

        expect(pairs(connections)).toEqual([]);
    });

    it('leaves a lift at its top and enters it at its bottom, whatever its direction on the map', () => {
        const lifts = [at(47.01, 1000), at(47, 2000)];
        const run = [at(47, 2000, 10.0005), at(47.01, 1000, 10.0005)];
        const connections = new SkiConnections();
        connections.add(['lift'], true, [lifts]);
        connections.add(['run'], false, [run]);
        expect(pairs(connections)).toEqual(['lift-run']);

        const halfway = new SkiConnections();
        halfway.add(['lift'], true, [[...lifts].reverse()]);
        halfway.add(['run'], false, [[at(47.005, 1500, 10.0005), at(47.005, 1490, 10.01)]]);
        expect(pairs(halfway)).toEqual([]);
    });

    it('connects ski areas sharing a lift or run, also without elevations', () => {
        const connections = new SkiConnections();
        connections.add(['a', 'b'], false, [[at(47), at(47.01)]]);
        connections.add(['c'], false, [[at(47), at(47.01)]]);

        expect(pairs(connections)).toEqual(['a-b']);
    });
});

describe('connectedGroups', () => {
    it('groups areas connected through others', () => {
        const groups = connectedGroups(
            new Map([
                ['a', new Set(['b'])],
                ['b', new Set(['a', 'c'])],
                ['c', new Set(['b'])],
                ['x', new Set(['y'])],
                ['y', new Set(['x'])],
            ])
        );

        expect(groups.get('a')).toBe(groups.get('c'));
        expect(groups.get('x')).toBe(groups.get('y'));
        expect(groups.get('a')).not.toBe(groups.get('x'));
    });
});
