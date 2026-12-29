import { describe, expect, it } from 'vitest';
import { stationName } from '@/adapters/out/snow-depth/station-name';

describe('stationName', () => {
    it.each([
        ['VAL THORENS', 'Val Thorens'],
        ['ST.ANTON/ARLBERG', 'St.Anton/Arlberg'],
        ['HEMSEDAL II', 'Hemsedal II'],
        ["L'ALPE D'HUEZ", "L'Alpe D'Huez"],
        ['Les Menuires', 'Les Menuires'],
    ])('writes %s as %s', (name, expected) => {
        expect(stationName(name)).toBe(expected);
    });
});
