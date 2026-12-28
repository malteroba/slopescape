import { describe, expect, it } from 'vitest';
import { meteoFranceName } from '@/adapters/out/snow-depth/meteo-france-stations';

describe('meteoFranceName', () => {
    it.each([
        ['AURON_NIVO', 'Auron'],
        ['SUPER DEVOLUY_NIVO2', 'Super Devoluy'],
        ['VAL THORENS_SAPC', 'Val Thorens'],
        ['ABRIES -S-', 'Abries'],
        ['CAUTERETS_LYS', 'Cauterets Lys'],
        ['LES ECRINS-NIVOSE', 'Les Ecrins-Nivose'],
        ['La Plagne', 'La Plagne'],
    ])('writes %s as %s', (name, expected) => {
        expect(meteoFranceName(name)).toBe(expected);
    });
});
