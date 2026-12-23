import { type IconDefinition, faCheck, faCube, faLocationDot, faMountain } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

/** The steps until a terrain shows, as the ski-area card lists them while loading (FR-SEARCH-015). */
type Step = 'ski-area' | 'terrain' | 'model';

const STEPS: Record<Step, { label: string; icon: IconDefinition }> = {
    'ski-area': { label: 'Ski area', icon: faLocationDot },
    'terrain': { label: 'Terrain', icon: faMountain },
    'model': { label: '3D model', icon: faCube },
};

const isStep = (subject: LoadingSubject): subject is Step => subject in STEPS;

/** What is loading: a ski area (looked up in the catalog first) or a region without ski area. */
export type LoadingKind = 'ski-area' | 'region';

/**
 * The progress of opening a ski area or region until its terrain is shown (FR-SEARCH-015): a progress bar with
 * "Step n of m" and the steps (ski area, terrain, 3D model) with what is done, running and next. A region without ski
 * area has no ski-area step. The texture and the layers load without it.
 * `element` is shown by the ski-area card (`DomSkiAreaView.showLoading`); `onChange` hears when a load begins and ends.
 */
export class DomLoadingProgress implements StatusView {
    readonly element: HTMLElement;
    /** Steps of the current load in the order they started, and those still running (a step started twice is listed twice). */
    private steps: Step[] = [];
    private running: Step[] = [];
    private kind: LoadingKind | undefined;
    private renderPending = false;
    private readonly bar: HTMLElement;
    private readonly count: HTMLElement;
    private readonly list: HTMLElement;

    constructor(
        doc: Document,
        private readonly onChange: (loading: LoadingKind | undefined) => void
    ) {
        const make = (tag: string, className: string, ...children: (Node | string)[]): HTMLElement => {
            const node = doc.createElement(tag);
            node.className = className;
            node.append(...children);
            return node;
        };
        this.bar = make('div', 'loading-bar-fill');
        this.count = make('span', 'loading-count');
        this.list = make('ol', 'loading-steps');
        this.element = make(
            'div',
            'loading-progress',
            make('div', 'loading-bar', this.bar, make('div', 'loading-bar-track')),
            this.count,
            this.list
        );
        this.element.setAttribute('role', 'status');
        this.element.setAttribute('aria-label', 'Loading');
    }

    showLoading(subject: LoadingSubject): void {
        if (!isStep(subject)) return;
        // a new ski area, or a step that already ran, begins a new load
        if (subject === 'ski-area' || this.steps.includes(subject)) this.steps = [];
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
        // errors are shown by the status line; the progress goes with the load that failed (its `done`)
    }

    /**
     * Shows the state once the current task is done: opening a ski area ends `ski-area` just before it starts
     * `terrain`, which must not end the load.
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
        const kind: LoadingKind | undefined = this.running.length === 0 ? undefined : this.steps[0] === 'ski-area' ? 'ski-area' : 'region';
        if (kind) this.showSteps(kind);
        if (kind !== this.kind) {
            this.kind = kind;
            this.onChange(kind);
        }
    }

    private showSteps(kind: LoadingKind): void {
        const all: Step[] = kind === 'ski-area' ? ['ski-area', 'terrain', 'model'] : ['terrain', 'model'];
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
