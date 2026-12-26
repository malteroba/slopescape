import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';

export interface ModalDialogOptions {
    id: string;
    /** CSS classes next to `modal-dialog`. */
    className: string;
    /** Accessible name of the dialog. */
    label: string;
}

/**
 * A modal `<dialog>`: the native element closes with Escape and moves the focus in and back; the button from
 * `createCloseButton` and a click on the backdrop close it too. The caller fills `element` and calls `attach` once.
 * `openBeside` shows it without a backdrop, with the page still usable.
 */
export class ModalDialog {
    readonly element: HTMLDialogElement;
    /** How it was opened; undefined while closed. */
    private mode: 'over' | 'beside' | undefined;

    constructor(
        private readonly doc: Document,
        { id, className, label }: ModalDialogOptions
    ) {
        this.element = doc.createElement('dialog');
        this.element.id = id;
        this.element.className = `modal-dialog ${className}`;
        this.element.setAttribute('aria-label', label);
        // a click on the backdrop reaches the dialog itself, a click into its content one of its children
        this.element.addEventListener('click', (event) => {
            if (event.target === this.element && this.mode === 'over') this.close();
        });
        // the native element does this only while modal
        this.element.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.isBeside) this.close();
        });
        this.element.addEventListener('close', () => {
            // the event comes late: it may be open again
            if (!this.element.open) this.mode = undefined;
        });
    }

    /** Adds the dialog, still closed, to the page. */
    attach(): void {
        this.doc.body.append(this.element);
    }

    open(): void {
        this.mode = 'over';
        this.element.showModal();
    }

    openBeside(): void {
        this.mode = 'beside';
        this.element.show();
    }

    /** Open, with the page still usable. */
    get isBeside(): boolean {
        return this.element.open && this.mode === 'beside';
    }

    close(): void {
        this.mode = undefined;
        this.element.close();
    }

    /** A × button that closes the dialog. */
    createCloseButton(label = 'Close'): HTMLButtonElement {
        const button = this.doc.createElement('button');
        Object.assign(button, { type: 'button', className: 'icon-button dialog-close', title: label });
        button.setAttribute('aria-label', label);
        button.append(createIcon(this.doc, faXmark));
        button.addEventListener('click', () => this.close());
        return button;
    }
}

/** A dialog as a centred card with × and a title that also names it; the content is appended to its `element`. */
export function createCardDialog(doc: Document, options: { id: string; className: string; title: string }): ModalDialog {
    const { id, className, title } = options;
    const dialog = new ModalDialog(doc, { id, className: `dialog-card ${className}`, label: title });
    const heading = doc.createElement('h2');
    heading.textContent = title;
    dialog.element.append(dialog.createCloseButton(), heading);
    return dialog;
}
