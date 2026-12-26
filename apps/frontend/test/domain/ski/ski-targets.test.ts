import { describe, expect, it } from 'vitest';
import type { FeatureTarget } from '@/domain/feature-info/feature-info';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SkiLift, SkiRun } from '@/domain/map-data/ski-feature';
import type { LiftStationOutline } from '@/domain/map-features/building-blocks';
import type { GeoPoint } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { formatLength } from '@/domain/shared/units';
import { runColor } from '@/domain/ski/ski-feature-style';
import {
    buildLiftTargets,
    buildRunTargets,
    formatDuration,
    groupRuns,
    liftTypeName,
    stationEdgesOf,
    stationTitle,
} from '@/domain/ski/ski-targets';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const { lifts: liftStyle, runs: runStyle } = DEFAULT_RENDERING_STYLE;

/** Geographic point of local x/z metres (inverse of `LocalProjection`). */
function geo(x: number, z: number): GeoPoint {
    const metresPerDegLat = (6_371_008.8 * Math.PI) / 180;
    const metresPerDegLon = metresPerDegLat * Math.cos((model.origin.lat * Math.PI) / 180);
    return { lon: model.origin.lon + x / metresPerDegLon, lat: model.origin.lat - z / metresPerDegLat };
}

const line = (...points: [number, number][]): Point2[] => points.map(([x, z]) => ({ x, z }));

const run = (extra: Partial<SkiRun> = {}): SkiRun => ({ kind: 'run', uses: ['downhill'], isArea: false, lines: [], ...extra });

describe('groupRuns (FR-FEAT-008)', () => {
    it('joins pieces with the same number across a gap, whatever their names and difficulties', () => {
        const runs = [
            run({ ref: '10c', name: 'Panorama', difficulty: 'easy' }),
            run({ ref: '10C', name: 'Panorma', difficulty: 'intermediate' }),
        ];
        const lines = [[line([0, 0], [500, 0])], [line([563, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1]]);
    });

    it('keeps pieces with the same number apart when they are far from each other', () => {
        const runs = [run({ ref: '1' }), run({ ref: '1' })];
        const lines = [[line([0, 0], [500, 0])], [line([700, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0], [1]]);
    });

    it('prefers the number to the name, so runs sharing a name stay apart', () => {
        const runs = [run({ ref: '10a', name: 'Panorama' }), run({ ref: '10b', name: 'Panorama' })];
        const lines = [[line([0, 0], [500, 0])], [line([500, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0], [1]]);
    });

    it('joins pieces by name when they have no number', () => {
        const runs = [run({ name: 'Streif', difficulty: 'expert' }), run({ name: 'streif', difficulty: 'easy' })];
        const lines = [[line([0, 0], [500, 0])], [line([600, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1]]);
    });

    it('joins unnamed pieces only where they touch and have the same difficulty', () => {
        const runs = [
            run({ difficulty: 'easy' }),
            run({ difficulty: 'easy' }),
            run({ difficulty: 'easy' }),
            run({ difficulty: 'advanced' }),
        ];
        const lines = [[line([0, 0], [500, 0])], [line([520, 0], [900, 0])], [line([960, 0], [1200, 0])], [line([500, 10], [500, 400])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1], [2], [3]]);
    });
});

describe('buildRunTargets (FR-FEAT-008)', () => {
    const north = [geo(-500, -2000), geo(0, -1500)];
    const middle = [geo(0, -1500), geo(0, 0)];
    const south = [geo(0, 0), geo(300, 1500)];

    it('makes one target per run with its pieces in their own colours, the colour of the highest first', () => {
        const pieces = [
            run({ ref: '4', name: 'Kälberloch', difficulty: 'easy', lines: [north] }),
            run({ ref: '4', difficulty: 'intermediate', lines: [middle] }),
            run({ ref: '4', difficulty: 'advanced', lines: [south] }),
        ];

        const [target, ...others] = buildRunTargets(pieces, model, runStyle);

        expect(others).toEqual([]);
        expect(target!.info.title).toBe('Kälberloch');
        expect(target!.info.category).toBe('Run · Easy / Intermediate / Advanced');
        const top = (piece: SkiRun): number => Math.max(...piece.lines[0]!.map((p) => terrainHeightAt(model, ...xz(p))));
        const byHeight = [...pieces].sort((a, b) => top(b) - top(a)).map((piece) => runColor(piece, runStyle.colors));
        // in the order they are ridden
        expect(target!.lineColors).toEqual(byHeight);
        expect(target!.info.colors).toEqual(byHeight);
        expect(target!.pickHalfWidthM).toBe(runStyle.estimatedWidth / 2);
    });

    it('colours the run in the convention of the ski area (FR-FEAT-003)', () => {
        const easy = run({ difficulty: 'easy', lines: [middle] });

        const [target] = buildRunTargets([easy], model, runStyle, undefined, 'north_america');

        expect(target!.info.colors).toEqual([runStyle.colors.difficulty.green]);
        expect(target!.lineColors).toEqual([runStyle.colors.difficulty.green]);
    });

    it('has its longest descent on the map, as long as its elevation profile and on its lines (FR-FEAT-021)', () => {
        const [target] = buildRunTargets([run({ lines: [middle] })], model, runStyle);

        const track = target!.track!;
        expect(track.at(-1)!.distanceM).toBeCloseTo(target!.info.elevationProfile!.points.at(-1)!.distanceM);
        const ends = [target!.lines[0]!.at(0)!, target!.lines[0]!.at(-1)!].sort((a, b) => b.y - a.y);
        [track[0]!, track.at(-1)!].forEach(({ position }, i) => {
            expect(position.x).toBeCloseTo(ends[i]!.x);
            expect(position.y).toBeCloseTo(ends[i]!.y);
            expect(position.z).toBeCloseTo(ends[i]!.z);
        });
    });

    it('makes one target per way through a forked run, each hit on the parts it is the longest way through', () => {
        const short = [geo(0, 0), geo(-300, 900)];
        const pieces = [
            run({ ref: '4', name: 'Kälberloch', difficulty: 'easy', lines: [middle] }),
            run({ ref: '4', difficulty: 'intermediate', lines: [south] }),
            run({ ref: '4', difficulty: 'advanced', lit: true, lines: [short] }),
        ];

        const targets = buildRunTargets(pieces, model, runStyle);

        expect(targets).toHaveLength(2);
        const [longest, branch] = targets;
        expect(longest!.info.category).toBe('Run · Easy / Intermediate');
        expect(branch!.info.category).toBe('Run · Easy / Advanced');
        expect(branch!.info.title).toBe('Kälberloch');
        // facts of the way alone
        expect(longest!.info.tags).toBeUndefined();
        expect(branch!.info.tags).toEqual([{ icon: 'floodlit', label: 'Floodlit' }]);
        // the trunk is highlighted with both, but hit only once
        expect(targets.map(({ lines }) => lines.length)).toEqual([2, 2]);
        expect(targets.map(({ pickLines }) => pickLines.length)).toEqual([2, 1]);
        expect(branch!.runId).toBe(longest!.runId);
        expect(branch!.id).not.toBe(longest!.id);
    });

    it('shows at most three colours', () => {
        const difficulties = ['novice', 'easy', 'intermediate', 'advanced'];
        const pieces = difficulties.map((difficulty, i) =>
            run({ ref: '7', difficulty, lines: [[geo(i * 100, 0), geo(i * 100 + 100, 0)]] })
        );

        expect(buildRunTargets(pieces, model, runStyle)[0]!.info.colors).toHaveLength(3);
    });

    it('lists the facts by priority, grooming and lights as tags, the lights only when present', () => {
        const pieces = [
            run({ ref: '4', name: 'Kälberloch', difficulty: 'easy', grooming: 'classic', lit: false, lines: [north] }),
            run({ ref: '4', difficulty: 'easy', lit: true, lines: [middle] }),
        ];

        const { facts, keyFigures, ref, tags } = buildRunTargets(pieces, model, runStyle)[0]!.info;

        expect(facts.map((fact) => fact.label)).toEqual([]);
        expect(ref).toBe('4');
        expect(keyFigures!.map((figure) => figure.label)).toEqual(['Length', 'Vertical', 'Ø / max gradient']);
        expect(keyFigures![2]!.value).toMatch(/^\d+ \/ \d+ %$/);
        expect(tags).toEqual([
            { icon: 'grooming', label: 'Groomed' },
            { icon: 'floodlit', label: 'Floodlit' },
        ]);
        expect(buildRunTargets([run({ lit: false, lines: [north] })], model, runStyle)[0]!.info.tags).toBeUndefined();
    });

    it('marks a difficulty that no piece has from OSM as estimated (Q11)', () => {
        const pieces = [
            run({ ref: '4', difficulty: 'easy', lines: [north] }),
            run({ ref: '4', difficulty: 'intermediate', difficultyEstimate: 'gradient', lines: [middle] }),
            run({ ref: '4', difficulty: 'easy', difficultyEstimate: 'run', lines: [south] }),
        ];

        const { info } = buildRunTargets(pieces, model, runStyle)[0]!;

        expect(info.category).toBe('Run · Easy / Intermediate (estimated)');
        expect(info.facts.find((fact) => fact.label === 'Difficulty')).toEqual({
            icon: 'estimate',
            label: 'Difficulty',
            value: 'Estimated from the gradient, other parts of the run',
        });
        const unnamed = buildRunTargets([run({ difficulty: 'easy', difficultyEstimate: 'gradient', lines: [north] })], model, runStyle);
        expect(unnamed[0]!.info.title).toBe('Easy run');
        expect(unnamed[0]!.info.subtitle).toMatch(/^Easy \(estimated\) · /);
    });

    it('measures the length along the slope', () => {
        const [target] = buildRunTargets([run({ difficulty: 'easy', lines: [middle] })], model, runStyle);
        const ground = middle.map((p) => terrainHeightAt(model, ...xz(p)));
        const length = target!.info.keyFigures!.find((figure) => figure.label === 'Length')!.value;

        expect(length).toBe(formatLength(Math.hypot(1500, ground[1]! - ground[0]!)));
    });

    it('carries the elevation profile of the longest descent, as long as the length (FR-FEAT-021)', () => {
        const { info } = buildRunTargets([run({ lines: [middle] })], model, runStyle, 'imperial')[0]!;
        const { points, units } = info.elevationProfile!;

        expect(units).toBe('imperial');
        expect(formatLength(points.at(-1)!.distanceM, units)).toBe(info.keyFigures!.find((figure) => figure.label === 'Length')!.value);
        expect(points[0]!.elevationM).toBeGreaterThan(points.at(-1)!.elevationM);
    });

    it('leaves out areas and tunnels', () => {
        const pieces = [run({ isArea: true, lines: [north] }), run({ tunnel: true, lines: [middle] })];

        expect(buildRunTargets(pieces, model, runStyle)).toEqual([]);
    });
});

describe('run title and number (FR-FEAT-008)', () => {
    const titleOf = (...pieces: Partial<SkiRun>[]): { title: string; ref: string | undefined } => {
        const runs = pieces.map((piece, i) => run({ ...piece, lines: [[geo(i * 100, 0), geo(i * 100 + 100, 0)]] }));
        const { title, ref } = buildRunTargets(runs, model, runStyle)[0]!.info;
        return { title, ref };
    };

    it('shows the number beside a name without it', () => {
        expect(titleOf({ ref: '4', name: 'Kälberloch' })).toEqual({ title: 'Kälberloch', ref: '4' });
        expect(titleOf({ ref: '1', name: 'Mittelstation A1' })).toEqual({ title: 'Mittelstation A1', ref: '1' });
    });

    it('treats a name that is only the number like no name', () => {
        expect(titleOf({ ref: '10', name: '10' })).toEqual({ title: 'Run 10', ref: undefined });
        expect(titleOf({ ref: '1a', name: ' 1A ' })).toEqual({ title: 'Run 1a', ref: undefined });
    });

    it('prefers the real name of another piece to a name that is only the number', () => {
        expect(titleOf({ ref: '4', name: '4' }, { ref: '4', name: 'Kälberloch' })).toEqual({ title: 'Kälberloch', ref: '4' });
    });

    it.each([
        ['5', '5 Familienabfahrt'],
        ['14b', '14b-Talabfahrt Bramberg'],
        ['10', 'Talabfahrt (10)'],
        ['R4', 'r4 Wang'],
    ])('does not repeat number %s that the name "%s" already has', (ref, name) => {
        expect(titleOf({ ref, name })).toEqual({ title: name, ref: undefined });
    });

    it('takes special characters in a number literally', () => {
        expect(titleOf({ ref: '1.5', name: 'Hang 1x5' })).toEqual({ title: 'Hang 1x5', ref: '1.5' });
        expect(titleOf({ ref: '7+', name: '7+ Osthang' })).toEqual({ title: '7+ Osthang', ref: undefined });
    });
});

describe('buildLiftTargets (FR-FEAT-008)', () => {
    const chair: SkiLift = {
        kind: 'lift',
        name: 'Uga',
        ref: 'U1',
        liftType: 'chair_lift',
        occupancy: 6,
        durationS: 270,
        capacity: 2400,
        heating: false,
        detachable: true,
        lines: [[geo(0, 0), geo(400, -300), geo(800, -600)]],
    };

    it.each([
        ['U1', 'Uga', 'Uga', 'U1'],
        ['5', '5', 'Chair lift 5', undefined],
        ['I', 'Wildkogelbahn I', 'Wildkogelbahn I', undefined],
        ['I', 'Isskogel', 'Isskogel', 'I'],
    ])('does not repeat number %s of the lift "%s"', (ref, name, title, shownRef) => {
        const { info } = buildLiftTargets([{ ...chair, ref, name }], model, liftStyle)[0]!;

        expect(info.title).toBe(title);
        expect(info.ref).toBe(shownRef);
    });

    it('highlights both cables and the pylons and picks the line between the cables', () => {
        const [target] = buildLiftTargets([chair], model, liftStyle);

        // two cables, then mast and crossbar of the one pylon
        expect(target!.lines).toHaveLength(4);
        expect(target!.pickLines).toHaveLength(1);
        expect(target!.pickHalfWidthM).toBe(liftStyle.cableSpacing / 2);
        const [left, right] = target!.lines;
        const middle = target!.pickLines[0]![0]!;
        expect(middle.x).toBeCloseTo((left![0]!.x + right![0]!.x) / 2);
        expect(middle.z).toBeCloseTo((left![0]!.z + right![0]!.z) / 2);
        expect(Math.hypot(left![0]!.x - right![0]!.x, left![0]!.z - right![0]!.z)).toBeCloseTo(liftStyle.cableSpacing);
    });

    it('gives chair lifts, surface lifts and railways their own pin icon, other lifts the cable car', () => {
        const types = [
            'chair_lift',
            'mixed_lift',
            'drag_lift',
            'magic_carpet',
            't-bar',
            'j-bar',
            'platter',
            'funicular',
            'railway',
            'gondola',
        ];
        const targets = buildLiftTargets(
            types.map((liftType, i) => ({ ...chair, id: `l${i}`, liftType })),
            model,
            liftStyle
        );

        expect(targets.map((target) => target.info.icon)).toEqual([
            'chair-lift',
            'chair-lift',
            'drag-lift',
            'drag-lift',
            't-bar-lift',
            'j-bar-lift',
            'platter-lift',
            'train',
            'train',
            'lift',
        ]);
    });

    it('picks surface lifts by their line on the ground', () => {
        const [target] = buildLiftTargets([{ kind: 'lift', liftType: 't-bar', lines: chair.lines }], model, liftStyle);

        expect(target!.lines).toEqual(target!.pickLines);
        expect(target!.pickHalfWidthM).toBe(0);
        expect(target!.info.title).toBe('T-bar');
    });

    it('describes the lift with its facts by priority, equipment only when present', () => {
        const { info } = buildLiftTargets([chair], model, liftStyle)[0]!;

        expect(info.title).toBe('Uga');
        expect(info.subtitle).toBe('Chair lift · 6 seats · 4:30 min');
        expect(info.facts.map((fact) => fact.label)).toEqual(['Length', 'Stations', 'Capacity', 'Speed']);
        expect(info.ref).toBe(chair.ref);
        expect(info.tags).toEqual([{ icon: 'detachable', label: 'Detachable' }]);
        expect(info.keyFigures!.map((figure) => figure.label)).toEqual(['Seats', 'Ride time', 'Vertical']);
        expect(info.keyFigures!.slice(0, 2).map((figure) => figure.value)).toEqual(['6', '4:30 min']);
        expect(info.facts.find((fact) => fact.label === 'Capacity')!.value).toBe('2,400 persons/h');
    });

    it.each([
        ['gondola', 'Persons per cabin'],
        ['t-bar', 'Persons'],
    ])('names the occupancy of a %s %s', (liftType, label) => {
        expect(buildLiftTargets([{ ...chair, liftType }], model, liftStyle)[0]!.info.keyFigures![0]).toEqual({ label, value: '6' });
    });

    it('has the number of an unnamed lift only in its title', () => {
        const unnamed = { ...chair };
        delete unnamed.name;
        const { info } = buildLiftTargets([unnamed], model, liftStyle)[0]!;

        expect(info.title).toBe(`Chair lift ${chair.ref}`);
        expect(info.ref).toBeUndefined();
    });
});

describe('stationEdgesOf (FR-FEAT-008)', () => {
    const lift = (id: string, from: [number, number], to: [number, number]): FeatureTarget => {
        const pickLine = [
            { x: from[0], y: 0, z: from[1] },
            { x: to[0], y: 0, z: to[1] },
        ];
        return {
            id,
            info: { kind: 'lift', icon: 'lift', title: id, subtitle: '', category: '', colors: [], facts: [] },
            lines: [pickLine],
            lineColors: [0],
            pickLines: [pickLine],
            pickHalfWidthM: 0,
        };
    };
    /** A 20 m × 10 m station around x/z, its single edge tagged with x for the test. */
    const station = (x: number, z: number): LiftStationOutline => ({
        center: { x, z },
        footprint: line([x - 10, z - 5], [x + 10, z - 5], [x + 10, z + 5], [x - 10, z + 5]),
        edges: [[{ x, y: 0, z }]],
    });
    const ids = (edges: { x: number }[][]): number[] => edges.map((edge) => edge[0]!.x);

    it('gives neighbouring stations each to the lift starting in it', () => {
        const a = lift('a', [0, 0], [0, -1000]);
        const b = lift('b', [30, 0], [500, -1000]);
        const stations = [station(0, 0), station(30, 0)];

        expect(ids(stationEdgesOf(a, [a, b], stations))).toEqual([0]);
        expect(ids(stationEdgesOf(b, [a, b], stations))).toEqual([30]);
    });

    it('shares a station between lifts that start in it', () => {
        const a = lift('a', [-5, 0], [0, -1000]);
        const b = lift('b', [5, 0], [500, -1000]);

        expect(ids(stationEdgesOf(b, [a, b], [station(0, 0)]))).toEqual([0]);
    });

    it('leaves out stations far from the lift ends and has none for runs', () => {
        const a = lift('a', [0, 0], [0, -1000]);
        const runTarget = { ...a, info: { ...a.info, kind: 'run' as const } };

        expect(stationEdgesOf(a, [a], [station(100, 0), station(0, -500)])).toEqual([]);
        expect(stationEdgesOf(runTarget, [runTarget], [station(0, 0)])).toEqual([]);
    });
});

describe('stationTitle (FR-FEAT-008)', () => {
    it('takes the OSM name of the station', () => {
        expect(stationTitle('Uga-Express', 'bottom', ' Talstation Uga-Express ')).toBe('Talstation Uga-Express');
        expect(stationTitle('Uga-Express', 'top', 'Mittelstation')).toBe('Mittelstation');
    });

    it('names the end of the lift when OSM names none or only repeats the lift', () => {
        expect(stationTitle('Uga-Express', 'bottom', undefined)).toBe('Uga-Express – Bottom station');
        expect(stationTitle('Uga-Express', 'top', '')).toBe('Uga-Express – Top station');
        expect(stationTitle('Uga-Express', 'top', 'uga-express')).toBe('Uga-Express – Top station');
        expect(stationTitle('Weibermahdbahn', 'bottom', 'Auenfeldjet;Weibermahdbahn')).toBe('Weibermahdbahn – Bottom station');
    });
});

describe('formatting', () => {
    it('formats durations and lift types', () => {
        expect(formatDuration(270)).toBe('4:30 min');
        expect(liftTypeName('gondola')).toBe('Gondola');
        expect(liftTypeName('high_speed_thing')).toBe('High speed thing');
        expect(liftTypeName(undefined)).toBe('Lift');
    });
});

function xz(point: GeoPoint): [number, number] {
    const { x, z } = new LocalProjection(model.origin).toLocal(point, 0);
    return [x, z];
}
