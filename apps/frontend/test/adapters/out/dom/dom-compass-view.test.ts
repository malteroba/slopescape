// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomCompassView } from '@/adapters/out/dom/dom-compass-view';

function setup(): { element: HTMLElement; compass: DomCompassView; strip: HTMLElement } {
    const element = document.createElement('div');
    element.hidden = true;
    const compass = new DomCompassView(element);
    return { element, compass, strip: element.querySelector('.compass-strip')! };
}

describe('DomCompassView (FR-CAM-010)', () => {
    it('has the letters at their directions, repeated on both sides of north', () => {
        const { strip } = setup();
        const letters = Array.from(strip.querySelectorAll<HTMLElement>('.compass-letters'));
        expect(letters.map((mark) => `${mark.textContent} ${mark.style.getPropertyValue('--at')}`)).toEqual([
            ...['W -90', 'NW -45', 'N 0', 'NE 45', 'E 90', 'SE 135', 'S 180', 'SW 225', 'W 270', 'NW 315'],
            ...['N 360', 'NE 405', 'E 450'],
        ]);
    });

    it('moves the strip to the heading and names the direction', () => {
        const { element, compass, strip } = setup();

        compass.showHeading(47.25);

        expect(element.hidden).toBe(false);
        expect(strip.style.getPropertyValue('--heading')).toBe('47.3');
        expect(element.getAttribute('aria-label')).toBe('Looking north-east');
    });

    it('hides and comes back', () => {
        const { element, compass } = setup();
        compass.showHeading(10);
        compass.hide();
        expect(element.hidden).toBe(true);
        compass.showHeading(10);
        expect(element.hidden).toBe(false);
    });
});
