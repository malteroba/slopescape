/** Space to the edges of the window. */
const MARGIN_PX = 8;

let tooltipCount = 0;

export interface TooltipOptions {
    /** A tap or click shows it too: for elements that do nothing else, as there is no pointer to hover with on phones. */
    onTap?: boolean;
}

/**
 * Explains an element that can have the focus, e.g. a button (`styles/tooltip.css`), and returns it together with its tooltip, to be added in
 * its place. Hovering and the keyboard focus show it, with `onTap` a tap too; the element is described by it for screen readers. It is a
 * popover, so neither a scrolling panel nor a dialog cuts it off; the browser closes it with Escape or a tap elsewhere.
 */
export function withTooltip(target: HTMLElement, text: string, { onTap = false }: TooltipOptions = {}): HTMLElement {
    const doc = target.ownerDocument;
    const tooltip = doc.createElement('span');
    tooltip.className = 'tooltip';
    tooltip.id = `tooltip-${++tooltipCount}`;
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('popover', 'auto');
    tooltip.textContent = text;
    target.setAttribute('aria-describedby', tooltip.id);

    const isOpen = (): boolean => tooltip.matches(':popover-open');
    const hide = (): void => {
        doc.removeEventListener('scroll', hide, true);
        if (isOpen()) tooltip.hidePopover();
    };
    const show = (): void => {
        if (isOpen()) return;
        tooltip.showPopover();
        place(tooltip, target);
        // it would stay where it is while the element moves away
        doc.addEventListener('scroll', hide, true);
    };
    const element = doc.createElement('span');
    element.className = 'tooltip-anchor';
    element.append(target, tooltip);
    // on the element around both, so the pointer can move onto the tooltip
    element.addEventListener('pointerenter', ({ pointerType }) => {
        if (pointerType === 'mouse') show();
    });
    // a finger leaves at the end of the tap that shows it
    element.addEventListener('pointerleave', ({ pointerType }) => {
        if (pointerType === 'mouse') hide();
    });
    target.addEventListener('focus', () => {
        if (target.matches(':focus-visible')) show();
    });
    target.addEventListener('blur', hide);
    // the tap that closes an open popover is one on the element too
    if (onTap) target.addEventListener('click', show);
    return element;
}

/** Below the element, or above it without room there, and always inside the window. */
function place(tooltip: HTMLElement, target: HTMLElement): void {
    const { clientWidth, clientHeight } = tooltip.ownerDocument.documentElement;
    const { left, top, bottom } = target.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    tooltip.style.left = `${Math.max(MARGIN_PX, Math.min(left, clientWidth - width - MARGIN_PX))}px`;
    tooltip.style.top = `${bottom + height + MARGIN_PX <= clientHeight ? bottom : Math.max(MARGIN_PX, top - height)}px`;
}
