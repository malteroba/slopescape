import { describe, expect, it } from 'vitest';
import { type CountryRegion, RegionCountries } from '@/domain/ski-area-places';

const at = (countryCode: string, region?: string): CountryRegion => ({ countryCode, ...(region !== undefined && { region }) });

describe('RegionCountries', () => {
    const regions = new RegionCountries();
    regions.add([at('AT', 'Tyrol'), at('AT', 'Bavaria'), at('DE', 'Bavaria')]);
    regions.add([at('DE', 'Bavaria')]);
    regions.add([at('AT', 'Tyrol')]);

    it('drops the rarer country of a region that a ski area has in two countries', () => {
        expect(regions.distinct([at('AT', 'Bavaria'), at('DE', 'Bavaria'), at('AT', 'Tyrol')])).toEqual([
            at('AT', 'Tyrol'),
            at('DE', 'Bavaria'),
        ]);
    });

    it('keeps the country when only its region is wrong', () => {
        expect(regions.distinct([at('AT', 'Bavaria'), at('DE', 'Bavaria')])).toEqual([at('DE', 'Bavaria'), at('AT')]);
    });

    it('keeps a region that the ski area has in one country, and equally common ones', () => {
        expect(regions.distinct([at('AT', 'Bavaria')])).toEqual([at('AT', 'Bavaria')]);
        expect(regions.distinct([at('X', 'Same'), at('Y', 'Same')])).toEqual([at('X', 'Same'), at('Y', 'Same')]);
    });

    it('puts the country and region named most often first', () => {
        const places = [at('CH', 'Valais'), at('FR', 'Ain'), at('FR', 'Savoie'), at('FR', 'Savoie')];
        expect(regions.distinct(places)).toEqual([at('FR', 'Savoie'), at('FR', 'Ain'), at('CH', 'Valais')]);
    });

    it('merges repeated places and a bare country with its region', () => {
        expect(regions.distinct([at('AT'), at('AT', 'Tyrol'), at('AT', 'Tyrol'), at('DE'), at('DE')])).toEqual([
            at('AT', 'Tyrol'),
            at('DE'),
        ]);
    });
});
