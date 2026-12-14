// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomBottomSheet } from '@/adapters/out/dom/dom-bottom-sheet';

interface Harness {
    sheet: HTMLElement;
    home: HTMLElement;
    skiArea: HTMLElement;
    details: HTMLElement;
    bottomSheet: DomBottomSheet;
    dismissed: number[];
}

function setup(active = true): Harness {
    document.body.innerHTML = `
        <div id="home">
            <section id="ski" hidden></section>
            <section id="details" hidden></section>
        </div>
        <div id="sheet"><div class="sheet-grabber"></div><div class="sheet-body"></div></div>`;
    const byId = (id: string): HTMLElement => document.getElementById(id)!;
    const dismissed: number[] = [];
    const details = byId('details');
    const bottomSheet = new DomBottomSheet(
        { sheet: byId('sheet'), home: byId('home'), skiAreaCard: byId('ski'), detailsCard: details, root: document.documentElement },
        () => {
            dismissed.push(1);
            details.hidden = true;
        }
    );
    bottomSheet.setActive(active);
    return { sheet: byId('sheet'), home: byId('home'), skiArea: byId('ski'), details, bottomSheet, dismissed };
}

const show = (card: HTMLElement, title: string): void => {
    card.innerHTML = `<header><h2>${title}</h2><button class="card-close">×</button></header><dl></dl>`;
    card.hidden = false;
};

/** MutationObserver reports after the current task. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function pointer(target: Element, type: string, clientY: number, timeStamp: number): void {
    const event = new PointerEvent(type, { bubbles: true, pointerId: 1, clientY });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    target.dispatchEvent(event);
}

/** A drag on `target` from `fromY` to `toY` within `durationMs`. */
function drag(target: Element, fromY: number, toY: number, durationMs: number): void {
    pointer(target, 'pointerdown', fromY, 0);
    const steps = 5;
    for (let i = 1; i <= steps; i++) pointer(target, 'pointermove', fromY + ((toY - fromY) * i) / steps, (durationMs * i) / steps);
    pointer(target, 'pointerup', toY, durationMs);
}

describe('DomBottomSheet (FR-SEARCH-013, FR-FEAT-008)', () => {
    it('takes the cards on phones and gives them back on wide screens', () => {
        const { sheet, home, skiArea, details, bottomSheet } = setup();

        expect(sheet.querySelector('.sheet-body')!.children).toHaveLength(2);
        expect(sheet.hidden).toBe(true);

        bottomSheet.setActive(false);

        expect([...home.children]).toEqual([skiArea, details]);
        expect(sheet.hidden).toBe(true);
    });

    it('shows a ski area in peek and keeps space for layers and attribution', async () => {
        const { sheet, skiArea } = setup();

        show(skiArea, 'Obertauern');
        await settle();

        expect(sheet.hidden).toBe(false);
        expect(sheet.dataset['state']).toBe('peek');
        expect(document.documentElement.style.getPropertyValue('--sheet-peek')).toMatch(/px$/);
    });

    it('opens for a selected lift or run and returns to the ski area in peek when it is closed', async () => {
        const { sheet, skiArea, details } = setup();
        show(skiArea, 'Obertauern');
        await settle();

        show(details, 'Run 10c');
        await settle();
        expect(sheet.dataset['state']).toBe('open');

        details.hidden = true;
        await settle();
        expect(sheet.dataset['state']).toBe('peek');
    });

    it('toggles with a tap on the header, but not on its buttons', async () => {
        const { sheet, skiArea } = setup();
        show(skiArea, 'Obertauern');
        await settle();
        const header = skiArea.querySelector('header')!;

        drag(header, 500, 501, 100);
        expect(sheet.dataset['state']).toBe('open');

        drag(skiArea.querySelector('button')!, 500, 501, 100);
        expect(sheet.dataset['state']).toBe('open');

        drag(sheet.querySelector('.sheet-grabber')!, 500, 500, 100);
        expect(sheet.dataset['state']).toBe('peek');
    });

    it('folds the open ski-area card back to peek on a tap outside, but not on a drag of the map', async () => {
        const { sheet, skiArea } = setup();
        show(skiArea, 'Obertauern');
        await settle();
        drag(skiArea.querySelector('header')!, 500, 501, 100);
        expect(sheet.dataset['state']).toBe('open');

        drag(document.body, 100, 160, 100);
        expect(sheet.dataset['state']).toBe('open');

        drag(document.body, 100, 101, 100);
        expect(sheet.dataset['state']).toBe('peek');
    });

    it('follows a flick up and down', async () => {
        const { sheet, skiArea } = setup();
        show(skiArea, 'Obertauern');
        await settle();
        const grabber = sheet.querySelector('.sheet-grabber')!;

        drag(grabber, 500, 440, 60);
        expect(sheet.dataset['state']).toBe('open');

        drag(grabber, 300, 360, 60);
        expect(sheet.dataset['state']).toBe('peek');
    });

    it('closes the details when flicked down from peek, but never the ski area', async () => {
        const { sheet, skiArea, details, dismissed } = setup();
        show(skiArea, 'Obertauern');
        show(details, 'Run 10c');
        await settle();
        const grabber = sheet.querySelector('.sheet-grabber')!;

        drag(grabber, 300, 360, 60);
        expect(sheet.dataset['state']).toBe('peek');
        expect(dismissed).toEqual([]);

        drag(grabber, 700, 760, 60);
        expect(dismissed).toEqual([1]);
        await settle();

        drag(grabber, 700, 760, 60);
        expect(dismissed).toEqual([1]);
        expect(sheet.hidden).toBe(false);
    });

    it('hides without a card', async () => {
        const { sheet, skiArea } = setup();
        show(skiArea, 'Obertauern');
        await settle();

        skiArea.hidden = true;
        await settle();

        expect(sheet.hidden).toBe(true);
    });
});
