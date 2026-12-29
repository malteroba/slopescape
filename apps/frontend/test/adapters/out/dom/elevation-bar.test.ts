// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { elevationBar } from '@/adapters/out/dom/elevation-bar';

describe('elevationBar', () => {
    it('shows the elevation range on a scale up to 4000 m', () => {
        const bar = elevationBar(document, 1000, 3000);

        const range = bar.querySelector('span')!;
        expect([range.style.left, range.style.right]).toEqual(['25%', '25%']);
        expect(bar.getAttribute('aria-hidden')).toBe('true');
    });
});
