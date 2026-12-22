import { faArrowLeft, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { BusLineInfo, FeatureInfo, FeatureTag } from '@/domain/feature-info';
import { sameStopName } from '@/domain/transport';
import { cardBody } from './card-body';
import { START_IN_PEEK } from './dom-bottom-sheet';
import { elevationProfileChart } from './elevation-profile-chart';
import { FACT_ICONS } from './fact-icons';
import { createIcon } from './icons';
import { keyFigureList } from './key-figures';
import { PIN_ICONS } from './pin-icons';

/** What the panel of a bus line (FR-FEAT-020) and the elevation profile of a run (FR-FEAT-021) ask for. */
export interface FeatureDetailsHandlers {
    /** A line was opened (its id) or left (`undefined`). */
    onBusLine: (id: string | undefined) => void;
    /** A stop of the list is hovered (its target id) or left (`undefined`). */
    onStopHover: (targetId: string | undefined) => void;
    /** A stop of the list was clicked: select it, keeping the line. */
    onStopSelect: (targetId: string, lineId: string) => void;
    /** The user reads the elevation profile at this distance. */
    onProfileRead: (distanceM: number) => void;
}

const NO_HANDLERS: FeatureDetailsHandlers = {
    onBusLine: () => undefined,
    onStopHover: () => undefined,
    onStopSelect: () => undefined,
    onProfileRead: () => undefined,
};

/**
 * The details of the selected lift, run or restaurant as a card: below the search field on wide screens, in the bottom sheet on
 * phones (`DomBottomSheet`). The close button and Escape call `onClose`. The bus lines of a stop are links (FR-FEAT-020):
 * choosing one shows the line's panel instead, with its stops in the region and the stop's own marked, and calls
 * `onBusLine` with its id; its back button returns to the stop and calls `onBusLine(undefined)`. Hovering a stop of the
 * list calls `onStopHover` with its target id (leaving it: `undefined`), clicking another stop `onStopSelect`.
 */
export class DomFeatureDetailsView implements FeatureDetailsView {
    constructor(
        private readonly element: HTMLElement,
        private readonly onClose: () => void,
        private readonly handlers: FeatureDetailsHandlers = NO_HANDLERS
    ) {
        element.hidden = true;
        element.ownerDocument.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !this.element.hidden) this.onClose();
        });
    }

    /** The bus line shown, with the destination of its shown direction. */
    private shownLine: { id: string; to: string | undefined } | undefined;

    show(info: FeatureInfo, distanceM?: number): void {
        this.shownLine = undefined;
        const doc = this.element.ownerDocument;
        const header = this.header(this.badges(info), info.title, info.category, info.ref);
        if (info.keyFigures) header.append(keyFigureList(doc, info.keyFigures));
        const facts = doc.createElement('dl');
        for (const fact of info.facts) {
            // icon in front of the label
            const term = doc.createElement('dt');
            const label = doc.createElement('span');
            label.className = 'fact-label';
            label.textContent = fact.label;
            // labels and values are cut with an ellipsis when too long: the full text on hover
            label.title = fact.label;
            const line = fact.busLineId !== undefined ? info.busLines?.find((candidate) => candidate.id === fact.busLineId) : undefined;
            if (line) {
                const link = doc.createElement('button');
                link.type = 'button';
                link.className = 'fact-link';
                link.append(label);
                link.addEventListener('click', () => {
                    this.renderBusLine(info, line, 0);
                    this.handlers.onBusLine(line.id);
                });
                term.append(createIcon(doc, FACT_ICONS[fact.icon]), link);
            } else {
                term.append(createIcon(doc, FACT_ICONS[fact.icon]), label);
            }
            const value = doc.createElement('dd');
            if (fact.href !== undefined) {
                const link = doc.createElement('a');
                link.className = 'fact-value-link';
                link.href = fact.href;
                link.textContent = fact.value;
                // websites open in a new tab, so the map stays as it is
                if (/^https?:/.test(fact.href)) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
                value.append(link);
            } else {
                value.textContent = fact.value;
            }
            value.title = fact.value;
            facts.append(term, value);
        }
        const content: HTMLElement[] = [];
        if (info.tags) content.push(this.tagList(info.tags));
        if (info.facts.length > 0) content.push(facts);
        if (info.elevationProfile) {
            content.push(elevationProfileChart(doc, info.elevationProfile, { distanceM, onRead: (at) => this.handlers.onProfileRead(at) }));
        }
        // what matters most about a lift or run is in its header, so the sheet of phones need not cover the map
        this.element.toggleAttribute(START_IN_PEEK, info.kind === 'run' || info.kind === 'lift');
        this.element.replaceChildren(header, cardBody(doc, ...content));
        this.element.hidden = false;
    }

    /**
     * The panel of a bus line of the stop `info` (e.g. after another stop of the line was selected from its list), in the
     * direction shown last for that line.
     */
    showBusLine(info: FeatureInfo, lineId: string): void {
        const line = info.busLines?.find((candidate) => candidate.id === lineId);
        if (!line) {
            this.show(info);
            return;
        }
        const last = this.shownLine?.id === lineId ? this.shownLine.to : undefined;
        const direction = Math.max(
            0,
            line.directions.findIndex((candidate) => candidate.to === last)
        );
        this.renderBusLine(info, line, direction);
    }

    /** The panel of a bus line of the stop `info`: its directions, each with its stops; `direction` shown. */
    private renderBusLine(info: FeatureInfo, line: BusLineInfo, direction: number): void {
        this.shownLine = { id: line.id, to: line.directions[direction]?.to };
        const doc = this.element.ownerDocument;
        const back = this.backButton(() => {
            this.show(info);
            this.handlers.onBusLine(undefined);
        });
        const header = this.header(back, line.label, `Bus line · ${info.title}`);
        const content: HTMLElement[] = [];
        if (line.directions.length > 1) {
            const switcher = doc.createElement('div');
            switcher.className = 'line-directions';
            switcher.setAttribute('role', 'group');
            line.directions.forEach((candidate, i) => {
                const button = doc.createElement('button');
                button.type = 'button';
                button.textContent = `→ ${candidate.to ?? `Direction ${i + 1}`}`;
                button.setAttribute('aria-pressed', String(i === direction));
                button.addEventListener('click', () => this.renderBusLine(info, line, i));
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
        // where the route begins and ends beyond the region, unless that end is one of the stops listed
        const listed = (name: string): boolean => titles.some((title) => sameStopName(title, name));
        if (shown?.from !== undefined && !listed(shown.from)) list.append(this.stopItem(`${shown.from} …`, 'beyond'));
        for (const stop of shown?.stops ?? []) {
            const item = this.stopItem(stop.title, stop.targetId === line.stopTargetId ? 'current' : undefined);
            if (stop.targetId === line.stopTargetId) item.setAttribute('aria-current', 'location');
            // its flag on the map while hovered
            item.addEventListener('mouseenter', () => this.handlers.onStopHover(stop.targetId));
            item.addEventListener('mouseleave', () => this.handlers.onStopHover(undefined));
            // another stop: selected, the line stays
            if (stop.targetId !== line.stopTargetId)
                item.addEventListener('click', () => this.handlers.onStopSelect(stop.targetId, line.id));
            list.append(item);
        }
        if (shown?.to !== undefined && !listed(shown.to)) list.append(this.stopItem(`… ${shown.to}`, 'beyond'));
        content.push(list);
        this.element.replaceChildren(header, cardBody(doc, ...content));
        this.element.hidden = false;
    }

    private tagList(tags: readonly FeatureTag[]): HTMLElement {
        const doc = this.element.ownerDocument;
        const list = doc.createElement('ul');
        list.className = 'feature-tags';
        for (const { icon, label } of tags) {
            const item = doc.createElement('li');
            item.append(createIcon(doc, FACT_ICONS[icon]), label);
            list.append(item);
        }
        return list;
    }

    private stopItem(text: string, kind?: 'current' | 'beyond'): HTMLElement {
        const item = this.element.ownerDocument.createElement('li');
        item.textContent = text;
        if (kind) item.className = kind;
        return item;
    }

    private backButton(onBack: () => void): HTMLElement {
        const doc = this.element.ownerDocument;
        const back = doc.createElement('button');
        back.type = 'button';
        back.className = 'card-back';
        back.setAttribute('aria-label', 'Back');
        back.append(createIcon(doc, faArrowLeft));
        back.addEventListener('click', onBack);
        return back;
    }

    /** One round badge per colour, e.g. a run that turns from blue to red; the first (on top) carries the feature's pin icon. */
    private badges(info: FeatureInfo): HTMLElement {
        const doc = this.element.ownerDocument;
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
        return swatch;
    }

    /** The leading element (badges or the back button), title (after its number, if given), subtitle and the close button. */
    private header(leading: HTMLElement, titleText: string, subtitle: string, ref?: string): HTMLElement {
        const doc = this.element.ownerDocument;
        const header = doc.createElement('header');
        const heading = doc.createElement('div');
        heading.className = 'card-heading';
        const title = doc.createElement('h2');
        if (ref !== undefined) {
            const number = doc.createElement('span');
            number.className = 'feature-ref';
            number.textContent = ref;
            title.append(number, ' ');
        }
        title.append(titleText);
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
        header.append(leading, heading, close);
        return header;
    }

    hide(): void {
        this.element.hidden = true;
        this.element.replaceChildren();
    }
}
