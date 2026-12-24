import { describe, expect, it } from 'vitest';
import { exaggerationOptions, qualityProfile } from '@/domain/settings/settings';

describe('qualityProfile (FR-SET-002)', () => {
    it('follows the device automatically', () => {
        expect(qualityProfile('auto', false)).toEqual(qualityProfile('high', false));
        expect(qualityProfile('auto', true)).toMatchObject({ maxGridSize: 512, maxTextureSize: 2048, maxPixelRatio: 2 });
    });

    it('overrides the device when chosen', () => {
        expect(qualityProfile('high', true)).toEqual(qualityProfile('high', false));
        expect(qualityProfile('low', false)).toEqual(qualityProfile('low', true));
    });

    it('renders fewer pixels at low than a phone does automatically', () => {
        expect(qualityProfile('low', true)).toEqual({ ...qualityProfile('auto', true), maxPixelRatio: 1 });
    });
});

describe('exaggerationOptions (FR-SET-005)', () => {
    it('offers the one of the rendering style too, in order and once', () => {
        expect(exaggerationOptions(1)).toEqual([1, 1.25, 1.5, 2]);
        expect(exaggerationOptions(1.3)).toEqual([1, 1.25, 1.3, 1.5, 2]);
    });
});
