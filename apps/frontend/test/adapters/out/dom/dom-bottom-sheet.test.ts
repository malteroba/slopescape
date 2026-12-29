// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomBottomSheet, SHOWN_IN_PEEK, START_IN_PEEK } from '@/adapters/out/dom/dom-bottom-sheet';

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

    it('opens for a selected feature and returns to the ski area in peek when it is closed', async () => {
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

    it('shows details that ask for it in peek first, also after others that were open', async () => {
        const { sheet, details } = setup();
        show(details, 'Uga');
        await settle();
        expect(sheet.dataset['state']).toBe('open');

        details.toggleAttribute(START_IN_PEEK, true);
        show(details, 'Run 10c');
        await settle();
        expect(sheet.dataset['state']).toBe('peek');
    });

    it('keeps its top edge in place when other contents change its height', async () => {
        const { sheet, details, bottomSheet } = setup();
        expect(bottomSheet.coveredHeight).toBe(0);
        const PEEK = 100;
        let height = 400;
        const offset = (): number => Number(/translateY\((-?[\d.]+)px\)/.exec(sheet.style.transform)?.[1] ?? 0);
        Object.defineProperty(sheet, 'offsetHeight', { get: () => height });
        sheet.getBoundingClientRect = () => new DOMRect(0, offset(), 300, height);
        const show100 = (title: string): void => {
            details.toggleAttribute(START_IN_PEEK, true);
            show(details, title);
            details.querySelector('header')!.getBoundingClientRect = () => new DOMRect(0, offset(), 300, PEEK - 12);
        };
        show100('Run 1');
        await settle();
        expect(offset()).toBe(300);
        expect(bottomSheet.coveredHeight).toBe(PEEK);

        const visible: number[] = [];
        const setTransform = new MutationObserver(() => undefined);
        setTransform.observe(sheet, { attributes: true, attributeFilter: ['style'], attributeOldValue: true });
        height = 250;
        show100('Lift 2');
        await settle();
        visible.push(height - offset());
        for (const record of setTransform.takeRecords()) {
            const old = /translateY\((-?[\d.]+)px\)/.exec(record.oldValue ?? '')?.[1];
            if (old !== undefined && Number(old) !== 300) visible.push(height - Number(old));
        }

        expect(new Set(visible)).toEqual(new Set([PEEK]));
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

    describe('full state', () => {
        const PEEK = 100;
        const offsetOf = (sheet: HTMLElement): number => Number(/translateY\((-?[\d.]+)px\)/.exec(sheet.style.transform)?.[1] ?? 0);

        /** The ski area in peek, its card `contentPx` high on a screen that is 560 px high when open and 740 px when full. */
        async function setupHeights(contentPx: number): Promise<Harness & { grabber: Element; visible: () => number }> {
            const harness = setup();
            const { sheet, skiArea } = harness;
            const height = (): number => Math.min(contentPx, sheet.classList.contains('sheet-tall') ? 740 : 560);
            Object.defineProperty(sheet, 'offsetHeight', { get: height });
            sheet.getBoundingClientRect = () => new DOMRect(0, offsetOf(sheet), 300, height());
            show(skiArea, 'Obertauern');
            skiArea.querySelector('header')!.getBoundingClientRect = () => new DOMRect(0, offsetOf(sheet), 300, PEEK - 12);
            await settle();
            return { ...harness, grabber: sheet.querySelector('.sheet-grabber')!, visible: () => height() - offsetOf(sheet) };
        }

        const endTransition = (sheet: HTMLElement): void => {
            const event = new Event('transitionend');
            Object.defineProperty(event, 'propertyName', { value: 'transform' });
            sheet.dispatchEvent(event);
        };

        it('goes one state up with each tap and from full back to peek', async () => {
            const { sheet, grabber, visible } = await setupHeights(2000);
            const states: [string | undefined, number][] = [];
            for (let i = 0; i < 3; i++) {
                drag(grabber, 500, 500, 100);
                states.push([sheet.dataset['state'], visible()]);
            }
            expect(states).toEqual([
                ['open', 560],
                ['full', 740],
                ['peek', PEEK],
            ]);
        });

        it('snaps to the nearest state after a slow drag', async () => {
            const { sheet, grabber, visible } = await setupHeights(2000);

            drag(grabber, 700, 100, 5000);
            expect([sheet.dataset['state'], visible()]).toEqual(['full', 740]);

            drag(grabber, 100, 220, 5000);
            expect([sheet.dataset['state'], visible()]).toEqual(['open', 560]);

            drag(grabber, 200, 260, 5000);
            expect([sheet.dataset['state'], visible()]).toEqual(['open', 560]);
        });

        it('follows a flick to the next state in its direction', async () => {
            const { sheet, grabber } = await setupHeights(2000);
            const states: (string | undefined)[] = [];
            for (const by of [-60, -60, 60, 60]) {
                drag(grabber, 400, 400 + by, 60);
                states.push(sheet.dataset['state']);
            }
            expect(states).toEqual(['open', 'full', 'open', 'peek']);
        });

        it('keeps its height until it has come down, then the body gets the height of the open state', async () => {
            const { sheet, grabber, visible } = await setupHeights(2000);
            drag(grabber, 700, 100, 5000);

            drag(grabber, 100, 220, 5000);
            expect(sheet.classList.contains('sheet-tall')).toBe(true);

            endTransition(sheet);
            expect(sheet.classList.contains('sheet-tall')).toBe(false);
            expect(visible()).toBe(560);
        });

        it('does not exist for a card with hardly more to show', async () => {
            const { sheet, grabber } = await setupHeights(570);
            drag(grabber, 500, 500, 100);
            expect(sheet.dataset['state']).toBe('open');

            drag(grabber, 300, 200, 60);
            expect(sheet.dataset['state']).toBe('open');

            drag(grabber, 500, 500, 100);
            expect(sheet.dataset['state']).toBe('peek');
        });

        it('folds back to peek on a tap outside and centres the map as if open', async () => {
            const { sheet, grabber, bottomSheet } = await setupHeights(2000);
            drag(grabber, 700, 100, 5000);
            expect(bottomSheet.coveredHeight).toBe(560);

            drag(document.body, 20, 20, 100);
            expect(sheet.dataset['state']).toBe('peek');
        });
    });

    describe('part of the body shown in the peek', () => {
        async function setupLink(): Promise<Harness & { link: HTMLElement; clicks: () => number }> {
            const harness = setup();
            const { skiArea, sheet } = harness;
            show(skiArea, 'Obertauern');
            skiArea.insertAdjacentHTML(
                'beforeend',
                `<div class="card-body"><section ${SHOWN_IN_PEEK}><a href="#">View</a></section></div>`
            );
            await settle();
            let clicks = 0;
            const link = skiArea.querySelector('a')!;
            link.addEventListener('click', (event) => {
                event.preventDefault();
                clicks++;
            });
            expect(sheet.dataset['state']).toBe('peek');
            return { ...harness, link, clicks: () => clicks };
        }

        it('counts for the height of the peek, however far the body is scrolled', async () => {
            const { skiArea, sheet, bottomSheet } = await setupLink();
            Object.defineProperty(sheet, 'offsetHeight', { value: 500 });
            sheet.getBoundingClientRect = () => new DOMRect(0, 0, 300, 500);
            skiArea.querySelector('header')!.getBoundingClientRect = () => new DOMRect(0, 0, 300, 90);
            skiArea.querySelector('section')!.getBoundingClientRect = () => new DOMRect(0, 60, 300, 70);
            skiArea.querySelector('.card-body')!.scrollTop = 30;
            expect(bottomSheet.coveredHeight).toBe(160);
        });

        it('leaves a tap to the link', async () => {
            const { sheet, link, clicks } = await setupLink();
            drag(link, 500, 501, 100);
            link.click();
            expect(sheet.dataset['state']).toBe('peek');
            expect(clicks()).toBe(1);
        });

        it('drags the sheet in the peek without following the link, but not while open', async () => {
            const { sheet, link, clicks } = await setupLink();
            drag(link, 500, 440, 60);
            link.click();
            expect(sheet.dataset['state']).toBe('open');
            expect(clicks()).toBe(0);
            await settle();

            drag(link, 300, 360, 60);
            expect(sheet.dataset['state']).toBe('open');
            link.click();
            expect(clicks()).toBe(1);
        });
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
