import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDERING_STYLE, completeRenderingStyle, parseRenderingStyle, resolveRenderingStyle } from '@/domain/rendering-style';
import shipped from '../../public/rendering-style.json';

describe('DEFAULT_RENDERING_STYLE', () => {
    it('is the shipped rendering-style.json', () => {
        expect(DEFAULT_RENDERING_STYLE).toEqual(parseRenderingStyle(shipped));
    });
});

describe('parseRenderingStyle', () => {
    it.each([
        [{ piste: {} }, 'Unknown key "piste"'],
        [{ pistes: { areaOpacty: 0.3 } }, 'Unknown key "pistes.areaOpacty"'],
        [{ pistes: { areaOpacity: 1.5 } }, 'pistes.areaOpacity must be a number between 0 and 1'],
        [{ pistes: { outlineWidth: '2' } }, 'pistes.outlineWidth must be a number greater than 0'],
        [{ lifts: { cableHeight: -1 } }, 'lifts.cableHeight must be a number ≥ 0'],
        [{ terrain: { verticalExaggeration: 0 } }, 'terrain.verticalExaggeration must be a number greater than 0'],
        [{ lifts: { color: 'red' } }, 'lifts.color must be a colour like "#1f6fd1"'],
        [{ pistes: { colors: { uses: { sled: '#12345' } } } }, 'pistes.colors.uses.sled must be a colour'],
        [{ pistes: [] }, 'pistes must be an object'],
        [null, 'rendering style must be an object'],
    ])('rejects %j', (json, message) => {
        expect(() => parseRenderingStyle(json)).toThrow(message);
    });

    it('accepts colours for difficulties without a default', () => {
        expect(parseRenderingStyle({ pistes: { colors: { difficulty: { very_hard: '#000000' } } } })).toEqual({
            pistes: { colors: { difficulty: { very_hard: 0 } } },
        });
    });
});

describe('completeRenderingStyle', () => {
    it('names every missing key', () => {
        const { lifts, ...rest } = DEFAULT_RENDERING_STYLE;
        const { unknown, ...colors } = rest.pistes.colors;
        expect(lifts).toBeDefined();
        expect(unknown).toBeDefined();
        expect(() => completeRenderingStyle({ ...rest, pistes: { ...rest.pistes, colors } })).toThrow(
            'missing pistes.colors.unknown, lifts.lineWidth, lifts.cableHeight, lifts.surfaceOffset, lifts.color'
        );
    });
});

describe('resolveRenderingStyle', () => {
    it('returns the defaults without overrides', () => {
        expect(resolveRenderingStyle({})).toEqual(DEFAULT_RENDERING_STYLE);
    });

    it('overrides single values and merges colour tables per key', () => {
        const style = resolveRenderingStyle({
            terrain: { verticalExaggeration: 1.5 },
            pistes: { centerLineOpacity: 0.6, colors: { uses: { sled: 0x123456 }, unknown: 0xffffff } },
        });

        expect(style.terrain.verticalExaggeration).toBe(1.5);
        expect(style.pistes.centerLineOpacity).toBe(0.6);
        expect(style.pistes.areaOpacity).toBe(DEFAULT_RENDERING_STYLE.pistes.areaOpacity);
        expect(style.pistes.colors.uses).toEqual({ ...DEFAULT_RENDERING_STYLE.pistes.colors.uses, sled: 0x123456 });
        expect(style.pistes.colors.difficulty).toEqual(DEFAULT_RENDERING_STYLE.pistes.colors.difficulty);
        expect(style.pistes.colors.unknown).toBe(0xffffff);
        expect(style.lifts).toEqual(DEFAULT_RENDERING_STYLE.lifts);
    });
});
