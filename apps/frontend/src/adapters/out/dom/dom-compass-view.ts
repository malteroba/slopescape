import type { CompassView } from '@/application/ports/compass-view';
import { COMPASS_DIRECTIONS, compassDirection } from '@/domain/view/compass';

const TICK_DEGREES = 15;
const LETTERS_DEGREES = 45;
/** The strip goes on this far beyond north on both sides, more than half of what is visible (`--compass-degree` in CSS). */
const OVERLAP_DEGREES = 105;

/** A strip of the compass directions along the top edge, as in many games; what the camera looks at is in its centre. */
export class DomCompassView implements CompassView {
    private readonly strip: HTMLElement;
    private shownHeading: string | undefined;

    constructor(private readonly element: HTMLElement) {
        const doc = element.ownerDocument;
        this.strip = doc.createElement('div');
        this.strip.className = 'compass-strip';
        for (let degrees = -OVERLAP_DEGREES; degrees <= 360 + OVERLAP_DEGREES; degrees += TICK_DEGREES) {
            this.strip.append(this.mark(degrees));
        }
        const visible = doc.createElement('div');
        visible.className = 'compass-window';
        visible.append(this.strip);
        element.setAttribute('role', 'img');
        element.replaceChildren(visible);
    }

    showHeading(degrees: number): void {
        this.element.hidden = false;
        const heading = degrees.toFixed(1);
        // called with every frame, also when the camera only moves or zooms
        if (heading === this.shownHeading) return;
        this.shownHeading = heading;
        this.strip.style.setProperty('--heading', heading);
        this.element.setAttribute('aria-label', `Looking ${compassDirection(degrees)}`);
    }

    hide(): void {
        this.element.hidden = true;
    }

    /** The letters of a direction, or a tick between them. */
    private mark(degrees: number): HTMLElement {
        const mark = this.element.ownerDocument.createElement('span');
        mark.style.setProperty('--at', String(degrees));
        const heading = (degrees + 360) % 360;
        if (heading % LETTERS_DEGREES !== 0) {
            mark.className = 'compass-tick';
            return mark;
        }
        const direction = COMPASS_DIRECTIONS[heading / LETTERS_DEGREES]!;
        mark.className = direction.includes('-') ? 'compass-letters' : 'compass-letters main';
        mark.classList.toggle('north', direction === 'north');
        mark.textContent = direction
            .split('-')
            .map((word) => word.charAt(0).toUpperCase())
            .join('');
        return mark;
    }
}
