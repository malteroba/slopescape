import type { AttributionView } from '@/application/ports/attribution-view';

export class DomAttributionView implements AttributionView {
    constructor(private readonly element: HTMLElement) {}

    showAttributions(attributions: string[]): void {
        this.element.textContent = attributions.join(' · ');
    }
}
