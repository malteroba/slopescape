import type { MotionView } from '@/application/ports/motion-view';
import type { MotionPreference } from '@/domain/settings/settings';

export type MotionQuery = Pick<MediaQueryList, 'matches' | 'addEventListener'>;

/**
 * Puts `data-motion="reduced"` or `"full"` on the page's root element (FR-SET-003); the styles turn their animations off
 * by it instead of by `prefers-reduced-motion`, so the setting can override the system either way. `query` is that media query.
 */
export class DomMotionView implements MotionView {
    constructor(
        private readonly root: HTMLElement,
        private readonly query: MotionQuery,
        private preference: MotionPreference
    ) {
        query.addEventListener('change', () => this.apply());
        this.apply();
    }

    get reduced(): boolean {
        return this.preference === 'system' ? this.query.matches : this.preference === 'reduced';
    }

    setMotion(preference: MotionPreference): void {
        this.preference = preference;
        this.apply();
    }

    private apply(): void {
        this.root.dataset.motion = this.reduced ? 'reduced' : 'full';
    }
}
