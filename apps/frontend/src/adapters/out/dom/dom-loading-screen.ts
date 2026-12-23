import { type IconDefinition, faCableCar, faCheck, faCube, faLocationDot, faMountain } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-area';

/** The steps until a terrain shows, as the loading screen lists them (FR-SEARCH-015). */
type Step = 'ski-area' | 'terrain' | 'model';

const STEPS: Record<Step, { label: string; icon: IconDefinition }> = {
    'ski-area': { label: 'Ski area', icon: faLocationDot },
    'terrain': { label: 'Terrain', icon: faMountain },
    'model': { label: '3D model', icon: faCube },
};

const isStep = (subject: LoadingSubject): subject is Step => subject in STEPS;

/**
 * A card in the middle of the 3D view while the app starts and while a ski area or region loads, until its terrain is
 * shown (FR-SEARCH-015): the ski area's name and location, a progress bar and the steps (ski area, terrain, 3D model)
 * with what is done, running and next. A region without ski area has no ski-area step. The card is in `index.html`,
 * so it shows before the app's code has loaded; when another ski area is opened, the old one stays visible behind it.
 * The texture and the layers load without it.
 */
export class DomLoadingScreen implements StatusView, Pick<SkiAreaView, 'showSkiArea'> {
    private starting = true;
    /** Steps of the current load in the order they started, and those still running (a step started twice is listed twice). */
    private steps: Step[] = [];
    private running: Step[] = [];
    private area: SkiArea | undefined;
    private renderPending = false;
    private readonly title: HTMLElement;
    private readonly subtitle: HTMLElement;
    private readonly progress: HTMLElement;
    private readonly bar: HTMLElement;
    private readonly count: HTMLElement;
    private readonly list: HTMLElement;

    /** `element`: `#loading` with its `.loading-card`, whose content is replaced. */
    constructor(private readonly element: HTMLElement) {
        const doc = element.ownerDocument;
        const make = (tag: string, className: string, ...children: (Node | string)[]): HTMLElement => {
            const node = doc.createElement(tag);
            node.className = className;
            node.append(...children);
            return node;
        };
        this.title = make('strong', 'loading-title');
        this.subtitle = make('span', 'loading-subtitle');
        this.bar = make('div', 'loading-bar-fill');
        this.count = make('span', 'loading-count');
        this.progress = make('div', 'loading-progress', make('div', 'loading-bar', this.bar, make('div', 'loading-bar-track')), this.count);
        this.list = make('ol', 'loading-steps');
        const card = element.querySelector('.loading-card') ?? element.appendChild(make('div', 'loading-card'));
        card.replaceChildren(
            make(
                'div',
                'loading-header',
                make('span', 'loading-badge', createIcon(doc, faCableCar)),
                make('div', 'loading-name', this.title, this.subtitle)
            ),
            this.progress,
            this.list
        );
        this.apply();
    }

    /** The app has started; until then the screen shows whatever loads. */
    started(): void {
        this.starting = false;
        this.render();
    }

    /** The ski area being opened, once it is known; `undefined` for a region without ski area. */
    showSkiArea(area: SkiArea | undefined): void {
        this.area = area;
        this.render();
    }

    showLoading(subject: LoadingSubject): void {
        if (!isStep(subject)) return;
        // a new ski area, or a step that already ran, begins a new load
        if (subject === 'ski-area' || this.steps.includes(subject)) {
            this.steps = [];
            this.area = undefined;
        }
        this.steps.push(subject);
        this.running.push(subject);
        this.render();
    }

    done(subject: LoadingSubject): void {
        if (!isStep(subject)) return;
        const index = this.running.lastIndexOf(subject);
        if (index < 0) return;
        this.running.splice(index, 1);
        this.render();
    }

    showError(): void {
        // errors are shown by the status line; the screen goes with the load that failed (its `done`)
    }

    /**
     * Shows the state once the current task is done: opening a ski area ends `ski-area` just before it starts
     * `terrain`, which must not end the start screen.
     */
    private render(): void {
        if (this.renderPending) return;
        this.renderPending = true;
        queueMicrotask(() => {
            this.renderPending = false;
            this.apply();
        });
    }

    private apply(): void {
        const visible = this.starting || this.running.length > 0;
        // the start covers the empty page; later loads keep the shown ski area visible behind the card
        if (!visible) this.element.classList.remove('loading-start');
        this.element.classList.toggle('loading-hidden', !visible);
        this.element.setAttribute('aria-busy', String(visible));
        if (visible) this.showSteps();
    }

    private showSteps(): void {
        const withSkiArea = this.steps[0] === 'ski-area';
        const all: Step[] = withSkiArea ? ['ski-area', 'terrain', 'model'] : ['terrain', 'model'];
        const shown = this.steps.length > 0;
        const [title, subtitle] = this.area
            ? [this.area.name, skiAreaLocation(this.area)]
            : !shown
              ? ['SlopeScape', 'Starting…']
              : withSkiArea
                ? ['Ski area', 'Looking it up…']
                : ['Region', 'Selected map section'];
        this.title.textContent = title;
        this.subtitle.textContent = subtitle;
        this.progress.hidden = !shown;
        this.list.hidden = !shown;
        if (!shown) return;
        const states = all.map((step) => (this.running.includes(step) ? 'now' : this.steps.includes(step) ? 'done' : 'todo'));
        const finished = states.filter((state) => state === 'done').length;
        const now = states.filter((state) => state === 'now').length;
        // the active indicator, the gap and the track share the bar (Material 3 linear progress indicator)
        this.bar.style.width = `${(((finished + now / 2) / all.length) * 100).toFixed(1)}%`;
        this.count.textContent = `Step ${Math.min(finished + 1, all.length)} of ${all.length}`;
        const doc = this.element.ownerDocument;
        const firstTodo = states.indexOf('todo');
        this.list.replaceChildren(
            ...all.map((step, i) => {
                const state = states[i]!;
                const item = doc.createElement('li');
                item.className = `loading-step loading-step-${state}`;
                const icon = doc.createElement('span');
                icon.className = 'loading-step-icon';
                icon.append(createIcon(doc, STEPS[step].icon));
                const label = doc.createElement('span');
                label.className = 'loading-step-label';
                label.textContent = STEPS[step].label;
                const mark = doc.createElement('span');
                mark.className = 'loading-step-state';
                if (state === 'now') {
                    const spinner = doc.createElement('span');
                    spinner.className = 'loading-spinner';
                    mark.append(spinner);
                } else if (state === 'done') {
                    mark.append(createIcon(doc, faCheck), 'Done');
                } else {
                    mark.textContent = i === firstTodo ? 'Next' : '';
                }
                item.append(icon, label, mark);
                return item;
            })
        );
    }
}
