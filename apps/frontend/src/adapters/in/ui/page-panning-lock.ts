/**
 * Keeps touch gestures from panning the page. With the on-screen keyboard open, the browser can pan the visual
 * viewport even though the page does not scroll (`overflow: hidden`), and Firefox on Android then hides its address
 * bar. A vertical swipe is let through only where an element can scroll in its direction (the suggestions, the bottom
 * sheet); everything else (e.g. swiping over a short suggestion list) is cancelled. The 3D view handles its own
 * gestures by pointer events and is not affected.
 */
export function lockPagePanning(doc: Document): void {
    let lastY = 0;
    doc.addEventListener(
        'touchstart',
        (event) => {
            lastY = event.touches[0]?.clientY ?? 0;
        },
        { passive: true }
    );
    doc.addEventListener(
        'touchmove',
        (event) => {
            const y = event.touches[0]?.clientY ?? lastY;
            const deltaY = lastY - y;
            lastY = y;
            // pinch zoom of the page is not wanted either
            if (event.touches.length > 1 || !canScroll(event.target, deltaY)) event.preventDefault();
        },
        { passive: false }
    );
}

/** True if `target` or one of its ancestors can scroll by `deltaY` (> 0: content moves up, i.e. scrolling down). */
export function canScroll(target: EventTarget | null, deltaY: number): boolean {
    for (let element = target instanceof Element ? target : null; element; element = element.parentElement) {
        const { overflowY } = getComputedStyle(element);
        if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
        const max = element.scrollHeight - element.clientHeight;
        if (max <= 0) continue;
        if (deltaY > 0 ? element.scrollTop < max : deltaY < 0 ? element.scrollTop > 0 : true) return true;
    }
    return false;
}
