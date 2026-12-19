// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { ModalDialog, createCardDialog } from '@/adapters/in/ui/modal-dialog';

describe('ModalDialog', () => {
    let dialog: ModalDialog;
    let content: HTMLElement;

    beforeEach(() => {
        document.body.replaceChildren();
        dialog = new ModalDialog(document, { id: 'test', className: 'test-dialog', label: 'Test' });
        content = document.createElement('p');
        dialog.element.append(dialog.createCloseButton('Close test'), content);
        dialog.attach();
    });

    it('is on the page with its name, closed until opened', () => {
        expect(document.getElementById('test')).toBe(dialog.element);
        expect(dialog.element.className).toBe('modal-dialog test-dialog');
        expect(dialog.element.getAttribute('aria-label')).toBe('Test');
        expect(dialog.element.open).toBe(false);

        dialog.open();
        expect(dialog.element.open).toBe(true);

        dialog.close();
        expect(dialog.element.open).toBe(false);
    });

    it('closes with its close button', () => {
        const button = dialog.element.querySelector<HTMLButtonElement>('.dialog-close')!;
        expect(button.getAttribute('aria-label')).toBe('Close test');
        dialog.open();

        button.click();

        expect(dialog.element.open).toBe(false);
    });

    it('closes with a click on the backdrop, not with a click into its content', () => {
        dialog.open();

        content.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(dialog.element.open).toBe(true);

        dialog.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(dialog.element.open).toBe(false);
    });
});

describe('createCardDialog', () => {
    it('starts with a close button and the title, which names the dialog', () => {
        const { element } = createCardDialog(document, { id: 'card', className: 'my-card', title: 'My card' });

        expect(element.className).toBe('modal-dialog dialog-card my-card');
        expect(element.getAttribute('aria-label')).toBe('My card');
        expect(Array.from(element.children).map((child) => child.tagName)).toEqual(['BUTTON', 'H2']);
        expect(element.querySelector('h2')!.textContent).toBe('My card');
    });
});
