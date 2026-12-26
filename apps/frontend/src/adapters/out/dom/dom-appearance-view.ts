import type { AppearanceView } from '@/application/ports/appearance-view';
import type { Appearance } from '@/domain/settings/settings';

export type ColorSchemeQuery = Pick<MediaQueryList, 'matches' | 'addEventListener'>;

/**
 * Puts `data-theme="light"` or `"dark"` on the page's root element (FR-SET-006); the styles take their colours from it
 * (`styles/base.css`). `query` is `prefers-color-scheme: dark`, which `system` follows.
 */
export class DomAppearanceView implements AppearanceView {
    constructor(
        private readonly root: HTMLElement,
        private readonly query: ColorSchemeQuery,
        private appearance: Appearance
    ) {
        query.addEventListener('change', () => this.apply());
        this.apply();
    }

    get dark(): boolean {
        return this.appearance === 'system' ? this.query.matches : this.appearance === 'dark';
    }

    setAppearance(appearance: Appearance): void {
        this.appearance = appearance;
        this.apply();
    }

    private apply(): void {
        this.root.dataset.theme = this.dark ? 'dark' : 'light';
    }
}
