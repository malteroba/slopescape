import type { SkiArea } from '@/domain/ski-areas/ski-area';

/** What the start screen offers besides the search (recently viewed ski areas are in the search, FR-SEARCH-011). */
export interface WelcomeContent {
    /** Well-known ski areas. */
    popular: SkiArea[];
}

/** The start screen shown while no ski area or region is selected: logo, a short introduction and ski areas to pick. */
export interface WelcomeView {
    /** Shows the start screen, or updates its content while it shows. */
    show(content: WelcomeContent): void;
    hide(): void;
}
