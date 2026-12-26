import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { MEDIA_QUERIES } from '../../apps/frontend/src/adapters/in/ui/media-queries';

describe('window sizes', () => {
    it('are the same in the code and in the styles of the frontend', async () => {
        const css = await readFile(new URL('../../apps/frontend/src/styles/media.css', import.meta.url), 'utf8');
        const named = new Map(Array.from(css.matchAll(/@custom-media --([\w-]+) ([^;]+);/g), ([, name, query]) => [name, query]));

        for (const [name, query] of Object.entries(MEDIA_QUERIES)) expect(named.get(name), name).toBe(query);
    });
});
