// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomSnowflakePicker } from '@/adapters/in/ui/dom-snowflake-picker';

describe('DomSnowflakePicker', () => {
    it('sets the least number of snowflakes and removes it with the same one', () => {
        const changes: (number | undefined)[] = [];
        const picker = new DomSnowflakePicker(document, (count) => {
            changes.push(count);
            picker.update(count);
        });
        picker.update(undefined);
        const buttons = [...picker.element.querySelectorAll<HTMLButtonElement>('.snowflake-picker button')];
        const note = picker.element.querySelector<HTMLElement>('.snowflake-note')!;
        const output = picker.element.querySelector('output')!;
        expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
            'At least 1 snowflake',
            'At least 2 snowflakes',
            'At least 3 snowflakes',
            'At least 4 snowflakes',
            'At least 5 snowflakes',
        ]);
        expect(output.textContent).toBe('Any');
        expect(note.hidden).toBe(true);

        buttons[2]!.click();
        expect(output.textContent).toBe('3+ snowflakes');
        expect(note.hidden).toBe(false);
        expect(buttons.map((button) => button.classList.contains('chosen'))).toEqual([true, true, true, false, false]);
        expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false']);

        buttons[4]!.click();
        expect(output.textContent).toBe('5 snowflakes');
        buttons[4]!.click();
        expect(output.textContent).toBe('Any');
        expect(changes).toEqual([3, 5, undefined]);
    });
});
