// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { canScroll } from '@/adapters/in/ui/page-panning-lock';

function list(scrollHeight: number, clientHeight: number, scrollTop: number): { list: HTMLElement; item: HTMLElement } {
    const element = document.createElement('ul');
    element.style.overflowY = 'auto';
    const item = document.createElement('li');
    element.append(item);
    document.body.replaceChildren(element);
    Object.defineProperty(element, 'scrollHeight', { value: scrollHeight });
    Object.defineProperty(element, 'clientHeight', { value: clientHeight });
    element.scrollTop = scrollTop;
    Object.defineProperty(element, 'scrollTop', { value: scrollTop });
    return { list: element, item };
}

describe('canScroll (page panning lock)', () => {
    it('lets a swipe through where the list can scroll in its direction', () => {
        const { item } = list(500, 200, 100);

        expect(canScroll(item, 10)).toBe(true);
        expect(canScroll(item, -10)).toBe(true);
    });

    it('stops it at the ends of the list', () => {
        expect(canScroll(list(500, 200, 0).item, -10)).toBe(false);
        expect(canScroll(list(500, 200, 300).item, 10)).toBe(false);
    });

    it('lets a sideways swipe through where a row can scroll sideways', () => {
        const row = document.createElement('div');
        row.style.overflowX = 'auto';
        const chip = document.createElement('button');
        row.append(chip);
        document.body.replaceChildren(row);
        Object.defineProperty(row, 'scrollWidth', { value: 500 });
        Object.defineProperty(row, 'clientWidth', { value: 200 });

        expect(canScroll(chip, 2, 10)).toBe(true);
        expect(canScroll(chip, 10, 2)).toBe(false);
        expect(canScroll(document.body, 2, 10)).toBe(false);
    });

    it('stops it on a list too short to scroll and outside of lists', () => {
        expect(canScroll(list(150, 200, 0).item, 10)).toBe(false);
        expect(canScroll(document.body, 10)).toBe(false);
        expect(canScroll(null, 10)).toBe(false);
    });
});
