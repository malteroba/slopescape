import type { CompassView } from '@/application/ports/compass-view';
import { headingDegrees } from '@/domain/view/compass';
import type { ViewState } from '@/domain/view/view-state';

/** Turns the compass with the camera; without a terrain (`undefined`) there is no compass (FR-CAM-010). */
export class ShowCompassUseCase {
    constructor(private readonly compass: CompassView) {}

    execute(view: ViewState | undefined): void {
        if (view) this.compass.showHeading(headingDegrees(view));
        else this.compass.hide();
    }
}
