import { describe, expect, it } from 'vitest';
import { glob } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

describe('test layout', () => {
    it('keeps tests out of src/ (they mirror the src structure under test/)', async () => {
        const misplaced: string[] = [];
        for await (const file of glob(['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'], { cwd: root })) {
            misplaced.push(file);
        }
        expect(misplaced).toEqual([]);
    });
});
