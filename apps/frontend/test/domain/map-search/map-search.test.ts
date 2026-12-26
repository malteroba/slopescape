import { describe, expect, it } from 'vitest';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { Label } from '@/domain/feature-info/labels';
import { mapSearchEntries, searchMap } from '@/domain/map-search/map-search';

const at = (x: number): { x: number; y: number; z: number } => ({ x, y: 1000, z: 0 });
const target = (id: string, info: Partial<FeatureInfo>, more: Partial<FeatureTarget> = {}): FeatureTarget => ({
    id,
    info: { kind: 'lift', icon: 'lift', title: id, subtitle: '', category: '', colors: [0x112233], facts: [], ...info },
    lines: [],
    lineColors: [],
    pickLines: [[at(0), at(100)]],
    pickHalfWidthM: 0,
    ...more,
});
const run = (id: string, runId: string, info: Partial<FeatureInfo>): FeatureTarget =>
    target(
        id,
        { kind: 'run', icon: 'run', category: 'Run · Easy', ...info },
        {
            runId,
            track: [
                { position: at(0), distanceM: 0 },
                { position: at(400), distanceM: 400 },
            ],
        }
    );
const restaurant = (title: string, category = 'Restaurant'): FeatureTarget =>
    target(title, { kind: 'restaurant', icon: 'restaurant', title, subtitle: category, category }, { flagAnchor: at(7) });
const label = (kind: Label['kind'], title: string, icon: Label['icon'] = 'peak'): Label => ({
    id: title,
    kind,
    icon,
    title,
    subtitle: '2,809 m',
    position: at(1),
    priority: 0,
});

const titles = (query: string, targets: FeatureTarget[], labels: Label[] = [], limit = 20): string[] =>
    searchMap(query, mapSearchEntries({ targets, labels }), limit).map(({ title }) => title);

describe('mapSearchEntries (FR-SEARCH-021)', () => {
    it('puts the number before the name, and the flag in the middle of a run or lift', () => {
        const entries = mapSearchEntries({
            targets: [run('a', 'run-0', { title: 'Familienabfahrt', ref: '5', subtitle: 'Easy · 1.2 km' }), target('Uga-Express', {})],
            labels: [],
        });

        expect(entries[0]).toMatchObject({
            title: '5 Familienabfahrt',
            subtitle: 'Easy · 1.2 km',
            icon: 'run',
            color: 0x112233,
            found: { kind: 'feature', point: at(200), distanceM: 200 },
        });
        expect(entries[1]).toMatchObject({ title: 'Uga-Express', found: { point: at(50) } });
    });

    it('lists a run that forks once, and none without name and number', () => {
        const targets = [
            run('a', 'run-0', { title: 'Run 1' }),
            run('b', 'run-0', { title: 'Run 1' }),
            run('c', 'run-1', { title: 'Easy run', unnamed: true }),
        ];
        expect(mapSearchEntries({ targets, labels: [] }).map(({ found }) => found.kind === 'feature' && found.target.id)).toEqual(['a']);
    });

    it('leaves out what is named by its kind only, e.g. parking lots', () => {
        const parking = (title: string): FeatureTarget =>
            target(title, { kind: 'transport', icon: 'parking', title, category: 'Parking' }, { flagAnchor: at(0) });
        const targets = [parking('Parking'), parking('Parkplatz Uga'), target('lift', { title: 'Drag lift', category: 'Drag lift' })];

        expect(titles('par', targets)).toEqual(['Parkplatz Uga']);
        expect(titles('drag', targets)).toEqual([]);
    });

    it('lists lift stations only by a name of their own', () => {
        const lift = target(
            'Uga-Express',
            {},
            {
                pickPins: [
                    { position: at(0), title: 'Talstation Uga' },
                    { position: at(100), title: 'Uga-Express – Top station' },
                ],
            }
        );
        const entries = mapSearchEntries({ targets: [lift], labels: [] });

        expect(entries.map(({ title }) => title)).toEqual(['Uga-Express', 'Talstation Uga']);
        expect(entries[1]!.found).toMatchObject({ point: at(0), title: 'Talstation Uga' });
    });

    it('lists peaks and places, but no pins', () => {
        const labels = [label('peak', 'Valluga'), label('place', 'Lech', 'village'), label('pin', 'Hut', 'hut')];

        expect(mapSearchEntries({ targets: [], labels }).map(({ title, subtitle }) => `${title}: ${subtitle}`)).toEqual([
            'Valluga: Peak · 2,809 m',
            'Lech: Village · 2,809 m',
        ]);
    });
});

describe('searchMap (FR-SEARCH-021)', () => {
    it('ignores case, accents and punctuation', () => {
        expect(titles('damulser hutte', [restaurant('Damülser-Hütte')])).toEqual(['Damülser-Hütte']);
    });

    it('finds whole words before beginnings before parts of words', () => {
        const runs = ['50', '5', '15'].map((ref) => run(ref, `run-${ref}`, { title: 'Abfahrt', ref }));

        expect(titles('5', runs)).toEqual(['5 Abfahrt', '50 Abfahrt']);
        expect(titles('a', runs)).toEqual([]);
        expect(titles('uga', [restaurant('Beluga'), restaurant('Ugastube'), restaurant('Alpe Uga')])).toEqual([
            'Alpe Uga',
            'Ugastube',
            'Beluga',
        ]);
    });

    it('lists a category, names first, also together with a name', () => {
        const all = [restaurant('Walisgaden'), restaurant('Elsenalpstube', 'Mountain hut'), restaurant('Restaurant Uga')];

        expect(titles('restaurant', all)).toEqual(['Restaurant Uga', 'Walisgaden']);
        expect(titles('restaurant wali', all)).toEqual(['Walisgaden']);
        expect(titles('mountain hut', all)).toEqual(['Elsenalpstube']);
    });

    it('forgives typos, after everything else', () => {
        expect(titles('valuga', [], [label('peak', 'Valluga')])).toEqual(['Valluga']);
        expect(titles('vallgua', [], [label('peak', 'Valluga')])).toEqual(['Valluga']);
        expect(titles('lehc', [], [label('place', 'Lech')])).toEqual(['Lech']);
        expect(titles('xyz', [], [label('peak', 'Valluga')])).toEqual([]);
    });

    it('lists a run once, by the name of the way that matches best', () => {
        const ways = [run('a', 'run-0', { title: 'Seekarspitz', ref: '5a' }), run('b', 'run-0', { title: 'Tauernrunde', ref: '5a' })];

        expect(titles('5a', ways)).toEqual(['5a Seekarspitz']);
        expect(titles('tauernrunde', ways)).toEqual(['5a Tauernrunde']);
    });

    it('sorts equal matches by kind, then naturally by name, up to the limit', () => {
        const all = [restaurant('Uga 1'), run('a', 'a', { title: 'Uga 10' }), run('b', 'b', { title: 'Uga 2' }), target('Uga', {})];

        expect(titles('ug', all)).toEqual(['Uga', 'Uga 2', 'Uga 10', 'Uga 1']);
        expect(titles('ug', all, [], 2)).toHaveLength(2);
        expect(titles('  ', all)).toEqual([]);
    });
});
