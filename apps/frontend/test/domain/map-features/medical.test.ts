import { describe, expect, it } from 'vitest';
import type { Poi } from '@/domain/map-data/poi';
import { buildMedical, isMedical, medicalFacts } from '@/domain/map-features/medical';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';

const model = buildTerrainModel(
    {
        bbox: { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 },
        width: 3,
        height: 3,
        values: new Float32Array(9).fill(1500),
        minElevation: 1500,
        maxElevation: 1500,
    },
    new HypsometricPalette()
);
const { buildings, lifts, medical } = DEFAULT_RENDERING_STYLE;

const poi = (overrides: Partial<Poi> = {}): Poi => ({
    id: 'node/1',
    category: 'safety',
    kind: 'doctors',
    position: { lon: 9.885, lat: 47.3 },
    ...overrides,
});
const build = (...pois: Poi[]): ReturnType<typeof buildMedical> =>
    buildMedical(pois, [], model, buildings, lifts.cableHeight, medical.color, { pins: true });

describe('buildMedical (FR-FEAT-008)', () => {
    it.each([
        ['mountain_rescue', 'Mountain rescue', 'mountain-rescue'],
        ['defibrillator', 'Defibrillator', 'defibrillator'],
        ['first_aid', 'First aid', 'first-aid'],
        ['doctors', 'Doctor', 'doctor'],
        ['pharmacy', 'Pharmacy', 'pharmacy'],
    ])('titles an unnamed %s %s with its own pin', (kind, title, icon) => {
        const { targets, pins } = build(poi({ kind }));

        expect(targets[0]!.info).toMatchObject({ kind: 'medical', title, subtitle: '', category: title, icon });
        expect(pins).toEqual([expect.objectContaining({ id: 'medical-node/1', kind: 'pin', icon, color: medical.color })]);
    });

    it('shows name and kind, and tags whether a defibrillator is indoors', () => {
        const { targets } = build(poi({ kind: 'defibrillator', name: 'AED Talstation', indoor: false, wheelchair: 'yes' }));

        expect(targets[0]!.info).toMatchObject({ title: 'AED Talstation', subtitle: 'Defibrillator' });
        expect(targets[0]!.info.tags).toEqual([
            { icon: 'indoor', label: 'Outdoors' },
            { icon: 'wheelchair', label: 'Wheelchair accessible' },
        ]);
    });

    it('takes medical places only', () => {
        expect(isMedical(poi())).toBe(true);
        expect(isMedical(poi({ category: 'gastronomy', kind: 'restaurant' }))).toBe(false);
    });
});

describe('medicalFacts (FR-FEAT-008)', () => {
    it('lists everything with a value before the elevation', () => {
        expect(
            medicalFacts(
                poi({
                    locationNote: 'Neben der Kassa',
                    openingHours: 'Mo-Fr 08:00-12:00',
                    website: 'https://www.dr-huber.at/',
                    facebook: 'https://www.facebook.com/drhuber',
                    phone: '+43 6456 7200',
                    email: 'praxis@dr-huber.at',
                    address: 'Römerweg 2, 5562 Obertauern',
                    specialities: ['general', 'sports_medicine'],
                    operator: 'Dr. Huber',
                }),
                1740.4
            )
        ).toEqual([
            { icon: 'address', label: 'Location', value: 'Neben der Kassa' },
            { icon: 'time', label: 'Opening hours', value: 'Mo-Fr 08:00-12:00' },
            { icon: 'phone', label: 'Phone', value: '+43 6456 7200', href: 'tel:+4364567200' },
            { icon: 'website', label: 'Website', value: 'dr-huber.at', href: 'https://www.dr-huber.at/' },
            { icon: 'website', label: 'Facebook', value: 'facebook.com/drhuber', href: 'https://www.facebook.com/drhuber' },
            { icon: 'email', label: 'Email', value: 'praxis@dr-huber.at', href: 'mailto:praxis@dr-huber.at' },
            { icon: 'address', label: 'Address', value: 'Römerweg 2, 5562 Obertauern' },
            { icon: 'speciality', label: 'Speciality', value: 'General, Sports medicine' },
            { icon: 'operator', label: 'Operator', value: 'Dr. Huber' },
            { icon: 'elevation', label: 'Elevation', value: '1740 m' },
        ]);
    });
});
