import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
import { ModalDialog } from '@/adapters/in/ui/modal-dialog';
import { pullToClose } from '@/adapters/in/ui/pull-to-close';
import { createIcon } from '@/adapters/out/dom/icons';
import type { ChangeSettingsUseCase } from '@/application/usecases/change-settings-use-case';
import {
    APPEARANCES,
    type Appearance,
    GRAPHICS_QUALITIES,
    type GraphicsQuality,
    MOTION_PREFERENCES,
    type MotionPreference,
    type Settings,
    exaggerationOptions,
} from '@/domain/settings/settings';
import { UNIT_SYSTEMS, type UnitSystem } from '@/domain/shared/units';

/** Where the settings are a bottom sheet, as in `styles/settings.css`. */
const BOTTOM_SHEET = '(max-width: 599px)';

/** How an option is shown: its name and a few words on what it does. */
interface OptionText {
    name: string;
    note: string;
}

const APPEARANCE_TEXTS: Record<Appearance, OptionText> = {
    system: { name: 'System', note: 'Like your device' },
    light: { name: 'Light', note: 'Always light' },
    dark: { name: 'Dark', note: 'Always dark' },
};
const UNIT_TEXTS: Record<UnitSystem, OptionText> = {
    metric: { name: 'Metric', note: 'Metres and kilometres' },
    imperial: { name: 'Imperial', note: 'Feet and miles' },
};
const MOTION_TEXTS: Record<MotionPreference, OptionText> = {
    system: { name: 'System', note: 'Like your device' },
    reduced: { name: 'Reduced', note: 'Without movement' },
    full: { name: 'Full', note: 'Always animated' },
};
const QUALITY_TEXTS: Record<GraphicsQuality, OptionText> = {
    auto: { name: 'Automatic', note: 'Chosen for this device' },
    low: { name: 'Low', note: 'Faster on weak devices' },
    high: { name: 'High', note: 'Shows more detail' },
};

function exaggerationText(value: number): OptionText {
    const name = `${value}×`;
    if (value === 1) return { name, note: 'True proportions' };
    return { name, note: value === 2 ? 'Twice as high' : `${Math.round((value - 1) * 100)}% higher` };
}

interface Choice<K extends keyof Settings> {
    key: K;
    title: string;
    options: readonly (OptionText & { value: Settings[K] })[];
}

/** A setting in the list: the header with the chosen option opens and closes the options below it. */
interface Group {
    element: HTMLElement;
    header: HTMLButtonElement;
}

/**
 * The settings (FR-SET-001 to 007) in a modal side sheet, on phones a bottom sheet: a list with one group of radio buttons
 * per setting, of which at most one is open, and a switch for what is only on or off. Every choice applies at once, so
 * there is nothing to save.
 */
export class DomSettingsDialog {
    private readonly dialog: ModalDialog;
    private readonly groups: readonly Group[];

    constructor(
        private readonly doc: Document,
        private readonly changeSettings: Pick<ChangeSettingsUseCase, 'execute'>,
        settings: Settings,
        /** The exaggeration of the rendering style, offered besides the usual ones. */
        styleExaggeration: number
    ) {
        this.dialog = new ModalDialog(doc, { id: 'settings', className: 'settings-sheet', label: 'Settings' });
        const header = doc.createElement('header');
        const title = doc.createElement('h2');
        title.textContent = 'Settings';
        header.append(title, this.dialog.createCloseButton());
        const phone = doc.defaultView!.matchMedia(BOTTOM_SHEET);
        pullToClose(
            this.dialog.element,
            header,
            () => this.dialog.close(),
            () => phone.matches
        );
        this.groups = [
            this.group(settings, {
                key: 'appearance',
                title: 'Appearance',
                options: APPEARANCES.map((value) => ({ value, ...APPEARANCE_TEXTS[value] })),
            }),
            this.group(settings, {
                key: 'units',
                title: 'Units',
                options: UNIT_SYSTEMS.map((value) => ({ value, ...UNIT_TEXTS[value] })),
            }),
            this.group(settings, {
                key: 'motion',
                title: 'Animations',
                options: MOTION_PREFERENCES.map((value) => ({ value, ...MOTION_TEXTS[value] })),
            }),
            this.group(settings, {
                key: 'verticalExaggeration',
                title: 'Terrain height',
                options: exaggerationOptions(styleExaggeration).map((value) => ({ value, ...exaggerationText(value) })),
            }),
            this.group(settings, {
                key: 'quality',
                title: 'Graphics quality',
                options: GRAPHICS_QUALITIES.map((value) => ({ value, ...QUALITY_TEXTS[value] })),
            }),
        ];
        const list = doc.createElement('div');
        list.className = 'settings-list';
        list.append(
            ...this.groups.map(({ element }) => element),
            this.toggle(settings, 'showStats', { name: 'Performance stats', note: 'Frame rate and memory use' })
        );
        const body = doc.createElement('div');
        body.className = 'settings-body';
        body.append(list);
        // in one element: a press that ends elsewhere in the sheet counts as a click on what holds both places, and one on the
        // dialog itself would close it
        const content = doc.createElement('div');
        content.className = 'settings-content';
        content.append(header, body);
        this.dialog.element.append(content);
        this.dialog.attach();
    }

    /** Opens the sheet with all groups closed. */
    open(): void {
        this.expand(undefined);
        this.dialog.open();
    }

    /** Opens one group and closes the others; `undefined` closes all. */
    private expand(header: HTMLButtonElement | undefined): void {
        for (const group of this.groups) group.header.setAttribute('aria-expanded', String(group.header === header));
    }

    private group<K extends keyof Settings>(settings: Settings, { key, title, options }: Choice<K>): Group {
        const { doc } = this;
        const id = `setting-${key}`;
        const element = doc.createElement('section');
        element.className = 'settings-group';

        const header = doc.createElement('button');
        Object.assign(header, { type: 'button', className: 'settings-header' });
        header.setAttribute('aria-expanded', 'false');
        header.setAttribute('aria-controls', id);
        const name = this.text('settings-title', title);
        name.id = `${id}-title`;
        const chosen = this.text('settings-note', options.find(({ value }) => value === settings[key])?.name ?? '');
        header.append(name, chosen, createIcon(doc, faChevronDown));
        header.addEventListener('click', () => this.expand(header.getAttribute('aria-expanded') === 'true' ? undefined : header));
        const heading = doc.createElement('h3');
        heading.append(header);

        const choices = doc.createElement('div');
        choices.className = 'settings-choices';
        choices.setAttribute('role', 'radiogroup');
        choices.setAttribute('aria-labelledby', name.id);
        for (const option of options) {
            const label = doc.createElement('label');
            const radio = doc.createElement('input');
            Object.assign(radio, { type: 'radio', name: id, value: String(option.value) });
            radio.checked = settings[key] === option.value;
            radio.addEventListener('change', () => {
                chosen.textContent = option.name;
                const change: Partial<Settings> = {};
                change[key] = option.value;
                void this.changeSettings.execute(change);
            });
            label.append(radio, this.text('settings-name', option.name), this.text('settings-note', option.note));
            choices.append(label);
        }
        const panel = doc.createElement('div');
        panel.id = id;
        panel.className = 'settings-panel';
        panel.append(choices);
        // on low screens the options may open below the visible part of the sheet
        panel.addEventListener('transitionend', ({ target }) => {
            if (target === panel && header.getAttribute('aria-expanded') === 'true') element.scrollIntoView({ block: 'nearest' });
        });

        element.append(heading, panel);
        return { element, header };
    }

    /** A setting that is only on or off: a row like the header of a group, with a switch in place of the arrow. */
    private toggle(settings: Settings, key: 'showStats', { name, note }: OptionText): HTMLElement {
        const { doc } = this;
        const element = doc.createElement('section');
        element.className = 'settings-group';
        const row = doc.createElement('label');
        row.className = 'settings-header';
        const box = doc.createElement('input');
        Object.assign(box, { type: 'checkbox', className: 'switch', name: `setting-${key}`, checked: settings[key] });
        box.setAttribute('role', 'switch');
        box.addEventListener('change', () => void this.changeSettings.execute({ [key]: box.checked }));
        row.append(this.text('settings-title', name), this.text('settings-note', note), box);
        element.append(row);
        return element;
    }

    private text(className: string, content: string): HTMLSpanElement {
        const span = this.doc.createElement('span');
        span.className = className;
        span.textContent = content;
        return span;
    }
}
