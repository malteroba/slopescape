/** Downward speed in px/ms above which releasing closes the sheet, however far it was pulled (as in `DomBottomSheet`). */
const FLICK_SPEED = 0.4;
/** Share of the sheet's height from which a slow pull closes it. */
const CLOSE_SHARE = 0.3;

/**
 * Lets a finger pull `sheet` down by its `handle`: the sheet follows (`transform` only, class `pulling` while dragged) and
 * on release closes (`onClose`) or returns to its place. Buttons in the handle stay buttons. `enabled` is asked at the
 * start of a pull, for sheets that are at the bottom only on small screens.
 */
export function pullToClose(sheet: HTMLElement, handle: HTMLElement, onClose: () => void, enabled: () => boolean = () => true): void {
    let pull: { id: number; startY: number; offset: number; lastY: number; lastT: number; speed: number } | undefined;

    handle.addEventListener('pointerdown', (event) => {
        if (pull || !enabled() || (event.target as Element).closest('button')) return;
        pull = { id: event.pointerId, startY: event.clientY, offset: 0, lastY: event.clientY, lastT: event.timeStamp, speed: 0 };
        handle.setPointerCapture?.(event.pointerId);
        sheet.classList.add('pulling');
    });
    handle.addEventListener('pointermove', (event) => {
        if (!pull || event.pointerId !== pull.id) return;
        const dt = event.timeStamp - pull.lastT;
        // smoothed speed of the last moves, positive downwards
        if (dt > 0) pull.speed = 0.6 * ((event.clientY - pull.lastY) / dt) + 0.4 * pull.speed;
        pull.lastY = event.clientY;
        pull.lastT = event.timeStamp;
        pull.offset = Math.max(0, event.clientY - pull.startY);
        sheet.style.transform = `translateY(${pull.offset}px)`;
    });
    const release = (event: PointerEvent, cancelled: boolean): void => {
        if (!pull || event.pointerId !== pull.id) return;
        const { offset, speed } = pull;
        pull = undefined;
        // from here the transition of the stylesheet takes over, starting where the finger left the sheet
        sheet.classList.remove('pulling');
        sheet.style.removeProperty('transform');
        if (cancelled || offset === 0) return;
        const flicked = Math.abs(speed) > FLICK_SPEED;
        if (flicked ? speed > 0 : offset > sheet.offsetHeight * CLOSE_SHARE) onClose();
    };
    handle.addEventListener('pointerup', (event) => release(event, false));
    handle.addEventListener('pointercancel', (event) => release(event, true));
}
