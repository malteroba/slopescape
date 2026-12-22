/**
 * Keeps touch gestures from panning the page. With the on-screen keyboard open, the browser can pan the visual
 * viewport even though the page does not scroll (`overflow: hidden`), and Firefox on Android then hides its address
 * bar. A vertical swipe is let through only where an element can scroll in its direction (the suggestions, the bottom
 * sheet), a sideways one only where one can scroll sideways (chips) or on a slider; everything else (e.g. swiping over a short suggestion list) is cancelled. The 3D view handles its own
 * gestures by pointer events and is not affected.
 */
export function lockPagePanning(doc: Document): void {
    let lastX = 0;
    let lastY = 0;
    doc.addEventListener(
        'touchstart',
        (event) => {
            lastX = event.touches[0]?.clientX ?? 0;
            lastY = event.touches[0]?.clientY ?? 0;
        },
        { passive: true }
    );
    doc.addEventListener(
        'touchmove',
        (event) => {
            const x = event.touches[0]?.clientX ?? lastX;
            const y = event.touches[0]?.clientY ?? lastY;
            const deltaX = lastX - x;
            const deltaY = lastY - y;
            lastX = x;
            lastY = y;
            // pinch zoom of the page is not wanted either
            if (event.touches.length > 1 || !(isSlider(event.target) || canScroll(event.target, deltaY, deltaX))) event.preventDefault();
        },
        { passive: false }
    );
}

const isSlider = (target: EventTarget | null): boolean => target instanceof HTMLInputElement && target.type === 'range';

/**
 * True if `target` or one of its ancestors can scroll by `deltaY` (> 0: content moves up, i.e. scrolling down) or, for a
 * mostly sideways move, by `deltaX`.
 */
export function canScroll(target: EventTarget | null, deltaY: number, deltaX = 0): boolean {
    const sideways = Math.abs(deltaX) > Math.abs(deltaY);
    for (let element = target instanceof Element ? target : null; element; element = element.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(element);
        if (sideways && (overflowX === 'auto' || overflowX === 'scroll') && element.scrollWidth > element.clientWidth) return true;
        if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
        const max = element.scrollHeight - element.clientHeight;
        if (max <= 0) continue;
        if (deltaY > 0 ? element.scrollTop < max : deltaY < 0 ? element.scrollTop > 0 : true) return true;
    }
    return false;
}
