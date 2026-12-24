import { describe, expect, it } from 'vitest';
import { decodeAttributionsHeader, encodeAttributionsHeader } from '../src/texture';

describe('attributions header', () => {
    it('round-trips attributions outside Latin-1', () => {
        const attributions = { onMap: ['© ČÚZK'], about: ['国土地理院'] };

        expect(decodeAttributionsHeader(encodeAttributionsHeader(attributions))).toEqual(attributions);
    });

    it('ignores anything else', () => {
        for (const value of [undefined, null, '', '%', '1', '["A"]', '{"onMap":1}']) {
            expect(decodeAttributionsHeader(value)).toEqual({ onMap: [], about: [] });
        }
    });
});
