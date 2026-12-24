import { type ModalDialog, createCardDialog } from '@/adapters/in/ui/modal-dialog';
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

const APPEARANCE_NAMES: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const QUALITY_NAMES: Record<GraphicsQuality, string> = { auto: 'Automatic', low: 'Low', high: 'High' };
const MOTION_NAMES: Record<MotionPreference, string> = { system: 'System', reduced: 'Reduced', full: 'Full' };
const UNIT_NAMES: Record<UnitSystem, string> = { metric: 'Metric (m, km)', imperial: 'Imperial (ft, mi)' };

interface Choice<K extends keyof Settings> {
    key: K;
    title: string;
    hint?: string;
    options: readonly { value: Settings[K]; name: string }[];
}

/**
 * The settings (FR-SET-001 to 007) as a dialog: one row of radio buttons per setting. Every choice applies at once, so
 * there is nothing to save.
 */
export class DomSettingsDialog {
    private readonly dialog: ModalDialog;

    constructor(
        private readonly doc: Document,
        private readonly changeSettings: Pick<ChangeSettingsUseCase, 'execute'>,
        settings: Settings,
        /** The exaggeration of the rendering style, offered besides the usual ones. */
        styleExaggeration: number
    ) {
        this.dialog = createCardDialog(doc, { id: 'settings', className: 'settings-dialog', title: 'Settings' });
        this.dialog.element.append(
            this.group(settings, {
                key: 'appearance',
                title: 'Appearance',
                options: APPEARANCES.map((value) => ({ value, name: APPEARANCE_NAMES[value] })),
            }),
            this.group(settings, {
                key: 'units',
                title: 'Units',
                options: UNIT_SYSTEMS.map((value) => ({ value, name: UNIT_NAMES[value] })),
            }),
            this.group(settings, {
                key: 'verticalExaggeration',
                title: 'Terrain height',
                hint: 'Exaggerates the mountains; 1× shows true proportions.',
                options: exaggerationOptions(styleExaggeration).map((value) => ({ value, name: `${value}×` })),
            }),
            this.group(settings, {
                key: 'quality',
                title: 'Graphics quality',
                hint: 'Low is faster on weak devices, High shows more detail.',
                options: GRAPHICS_QUALITIES.map((value) => ({ value, name: QUALITY_NAMES[value] })),
            }),
            this.group(settings, {
                key: 'motion',
                title: 'Animations',
                options: MOTION_PREFERENCES.map((value) => ({ value, name: MOTION_NAMES[value] })),
            }),
            this.group(settings, {
                key: 'showStats',
                title: 'Performance stats',
                hint: 'Shows frame rate, triangles and memory use on the map.',
                options: [
                    { value: false, name: 'Off' },
                    { value: true, name: 'On' },
                ],
            })
        );
        this.dialog.attach();
    }

    open(): void {
        this.dialog.open();
    }

    private group<K extends keyof Settings>(settings: Settings, { key, title, hint, options }: Choice<K>): HTMLFieldSetElement {
        const { doc } = this;
        const group = doc.createElement('fieldset');
        const legend = doc.createElement('legend');
        legend.textContent = title;
        const choices = doc.createElement('div');
        choices.className = 'settings-choices';
        for (const { value, name } of options) {
            const label = doc.createElement('label');
            const radio = doc.createElement('input');
            Object.assign(radio, { type: 'radio', name: `setting-${key}`, value: String(value) });
            radio.checked = settings[key] === value;
            radio.addEventListener('change', () => {
                const change: Partial<Settings> = {};
                change[key] = value;
                void this.changeSettings.execute(change);
            });
            const text = doc.createElement('span');
            text.textContent = name;
            label.append(radio, text);
            choices.append(label);
        }
        group.append(legend, choices);
        if (hint !== undefined) {
            const note = doc.createElement('p');
            note.id = `setting-${key}-hint`;
            note.textContent = hint;
            group.setAttribute('aria-describedby', note.id);
            group.append(note);
        }
        return group;
    }
}
