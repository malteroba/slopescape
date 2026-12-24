import { describe, expect, it } from 'vitest';
import { continueHash, finishHash, hashState, hashString } from '@/domain/shared/hash';

describe('hash', () => {
    it('continues a prefix state like hashing the whole string', () => {
        for (const [prefix, suffix] of [
            ['rock:12:', '-7:x'],
            ['', 'abc'],
            ['abc', ''],
        ] as const) {
            expect(finishHash(continueHash(hashState(prefix), suffix))).toBe(hashString(prefix + suffix));
        }
    });

    it('stays in [0, 1)', () => {
        for (const value of ['', 'a', 'scree:-3:9:size']) {
            expect(hashString(value)).toBeGreaterThanOrEqual(0);
            expect(hashString(value)).toBeLessThan(1);
        }
    });
});
