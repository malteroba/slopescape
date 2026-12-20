import { describe, expect, it } from 'vitest';
import { decodeAttributionsHeader, encodeAttributionsHeader } from '../src/texture';

describe('attributions header', () => {
    it('round-trips attributions outside Latin-1', () => {
        const attributions = { onMap: ['© ČÚZK'], about: ['国土地理院'] };

        expect(decodeAttributionsHeader(encodeAttributionsHeader(attributions))).toEqual(attributions);
    });

    it('shows the former list format on the map and ignores anything else', () => {
        expect(decodeAttributionsHeader(encodeURIComponent('["A"]'))).toEqual({ onMap: ['A'], about: [] });
        for (const value of [undefined, null, '', '%', '1', '{"onMap":1}']) {
            expect(decodeAttributionsHeader(value)).toEqual({ onMap: [], about: [] });
        }
    });
});
