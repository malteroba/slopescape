import { faArrowLeft, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { BusLineInfo, FeatureInfo } from '@/domain/feature-info';
import { FACT_ICONS } from './fact-icons';
import { createIcon } from './icons';
import { PIN_ICONS } from './pin-icons';

/**
 * The details of the selected lift, run or restaurant as a card: below the search field on wide screens, in the bottom sheet on
 * phones (`DomBottomSheet`). The close button and Escape call `onClose`. The bus lines of a stop are links (FR-FEAT-020):
 * choosing one shows the line's panel instead, with its stops in the region and the stop's own marked, and calls
 * `onBusLine` with its id; its back button returns to the stop and calls `onBusLine(undefined)`.
 */
export class DomFeatureDetailsView implements FeatureDetailsView {
    constructor(
        private readonly element: HTMLElement,
        private readonly onClose: () => void,
        private readonly onBusLine: (id: string | undefined) => void = () => undefined
    ) {
        element.hidden = true;
        element.ownerDocument.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !this.element.hidden) this.onClose();
        });
    }

    show(info: FeatureInfo): void {
        const doc = this.element.ownerDocument;
        const header = this.header(info, info.title, info.category);
        const facts = doc.createElement('dl');
        for (const fact of info.facts) {
            // icon in front of the label
            const term = doc.createElement('dt');
            const label = doc.createElement('span');
            label.textContent = fact.label;
            const line = fact.busLineId !== undefined ? info.busLines?.find((candidate) => candidate.id === fact.busLineId) : undefined;
            if (line) {
                const link = doc.createElement('button');
                link.type = 'button';
                link.className = 'fact-link';
                link.append(label);
                link.addEventListener('click', () => this.showBusLine(info, line));
                term.append(createIcon(doc, FACT_ICONS[fact.icon]), link);
            } else {
                term.append(createIcon(doc, FACT_ICONS[fact.icon]), label);
            }
            const value = doc.createElement('dd');
            value.textContent = fact.value;
            facts.append(term, value);
        }
        this.element.replaceChildren(header, ...(info.facts.length > 0 ? [facts] : []));
        this.element.hidden = false;
    }

    /** The panel of a bus line of the stop `info`: its directions, each with its stops; the first direction shown. */
    private showBusLine(info: FeatureInfo, line: BusLineInfo, direction = 0): void {
        const doc = this.element.ownerDocument;
        const header = this.header(info, line.label, `Bus line · ${info.title}`);
        const back = doc.createElement('button');
        back.type = 'button';
        back.className = 'card-back';
        back.setAttribute('aria-label', 'Back');
        back.append(createIcon(doc, faArrowLeft));
        back.addEventListener('click', () => {
            this.show(info);
            this.onBusLine(undefined);
        });
        header.prepend(back);
        const content: HTMLElement[] = [header];
        if (line.directions.length > 1) {
            const switcher = doc.createElement('div');
            switcher.className = 'line-directions';
            switcher.setAttribute('role', 'group');
            line.directions.forEach((candidate, i) => {
                const button = doc.createElement('button');
                button.type = 'button';
                button.textContent = `→ ${candidate.to ?? `Direction ${i + 1}`}`;
                button.setAttribute('aria-pressed', String(i === direction));
                button.addEventListener('click', () => this.showBusLine(info, line, i));
                switcher.append(button);
            });
            content.push(switcher);
        } else if (line.directions[0]?.to !== undefined) {
            const to = doc.createElement('div');
            to.className = 'line-directions';
            to.textContent = `→ ${line.directions[0].to}`;
            content.push(to);
        }
        const shown = line.directions[direction];
        const list = doc.createElement('ol');
        list.className = 'line-stops';
        const titles = shown?.stops.map((stop) => stop.title) ?? [];
        // where the route begins and ends beyond the region
        if (shown?.from !== undefined && titles[0] !== shown.from) list.append(this.stopItem(`${shown.from} …`, 'beyond'));
        for (const stop of shown?.stops ?? []) {
            const item = this.stopItem(stop.title, stop.targetId === line.stopTargetId ? 'current' : undefined);
            if (stop.targetId === line.stopTargetId) item.setAttribute('aria-current', 'location');
            list.append(item);
        }
        if (shown?.to !== undefined && titles.at(-1) !== shown.to) list.append(this.stopItem(`… ${shown.to}`, 'beyond'));
        content.push(list);
        this.element.replaceChildren(...content);
        this.element.hidden = false;
        this.onBusLine(line.id);
    }

    private stopItem(text: string, kind?: 'current' | 'beyond'): HTMLElement {
        const item = this.element.ownerDocument.createElement('li');
        item.textContent = text;
        if (kind) item.className = kind;
        return item;
    }

    /** Badges, title, subtitle and the close button. */
    private header(info: FeatureInfo, titleText: string, subtitle: string): HTMLElement {
        const doc = this.element.ownerDocument;
        const header = doc.createElement('header');
        // one round badge per colour, e.g. a run that turns from blue to red; the first (on top) carries the feature's pin icon
        const swatch = doc.createElement('span');
        swatch.className = info.colors.length > 1 ? 'feature-swatches several' : 'feature-swatches';
        swatch.style.setProperty('--n', String(info.colors.length));
        info.colors.forEach((color, i) => {
            const dot = doc.createElement('span');
            dot.className = `feature-swatch feature-swatch-${info.kind}`;
            dot.style.setProperty('--i', String(i));
            dot.style.background = `#${color.toString(16).padStart(6, '0')}`;
            if (i === 0) dot.append(createIcon(doc, PIN_ICONS[info.icon]));
            swatch.appendChild(dot);
        });
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        const title = doc.createElement('h2');
        title.textContent = titleText;
        const category = doc.createElement('div');
        category.className = 'card-subtitle';
        category.textContent = subtitle;
        heading.append(title, category);
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'card-close';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => this.onClose());
        header.append(swatch, heading, close);
        return header;
    }

    hide(): void {
        this.element.hidden = true;
        this.element.replaceChildren();
    }
}
