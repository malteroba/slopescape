// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { faLocationDot } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';

describe('createIcon (ADR-0029)', () => {
    it('draws a Font Awesome icon as a decorative inline SVG in its own proportions', () => {
        const svg = createIcon(document, faLocationDot, 'option-icon');

        expect(svg.getAttribute('class')).toBe('icon option-icon');
        expect(svg.getAttribute('viewBox')).toBe('0 0 384 512');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(svg.querySelector('path')!.getAttribute('d')).toBe(faLocationDot.icon[4]);
    });

    it('draws every path of a duotone icon', () => {
        const svg = createIcon(document, { ...faLocationDot, icon: [10, 20, [], 'f000', ['M0 0', 'M1 1']] });

        expect(svg.getAttribute('class')).toBe('icon');
        expect([...svg.querySelectorAll('path')].map((path) => path.getAttribute('d'))).toEqual(['M0 0', 'M1 1']);
    });
});
