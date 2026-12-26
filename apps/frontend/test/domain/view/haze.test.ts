import { describe, expect, it } from 'vitest';
import { hazeFor } from '@/domain/view/haze';

describe('hazeFor', () => {
    it('starts at the distance of what the camera looks at', () => {
        expect(hazeFor(6000).startM).toBe(6000);
    });

    it('keeps the surroundings clear close to the ground', () => {
        expect(hazeFor(100).startM).toBe(1500);
    });

    it('reaches equally far in close views and farther with the distance in overviews', () => {
        expect(hazeFor(100).reachM).toBe(13_000);
        expect(hazeFor(6000).reachM).toBe(13_000);
        expect(hazeFor(20_000).reachM).toBe(32_000);
    });
});
