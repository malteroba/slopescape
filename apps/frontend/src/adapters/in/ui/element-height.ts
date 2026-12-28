/** Publishes the height of `element` as the CSS variable `name` on `root`, for what is placed above or below it. */
export function trackElementHeight(element: HTMLElement, root: HTMLElement, name: string): void {
    const update = (): void => root.style.setProperty(name, `${element.offsetHeight}px`);
    new ResizeObserver(update).observe(element);
    update();
}
