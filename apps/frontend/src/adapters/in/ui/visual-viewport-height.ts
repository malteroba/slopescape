/**
 * Publishes the height of the visual viewport as `--visual-height` on `root`. With the on-screen keyboard open the
 * visual viewport is smaller than the layout viewport (iOS Safari does not resize the layout); lists sized by it stay
 * above the keyboard and scroll inside instead of panning the page.
 */
export function trackVisualViewportHeight(view: Pick<Window, 'visualViewport'>, root: HTMLElement): void {
    const viewport = view.visualViewport;
    if (!viewport) return;
    const update = (): void => root.style.setProperty('--visual-height', `${Math.round(viewport.height)}px`);
    viewport.addEventListener('resize', update);
    update();
}
