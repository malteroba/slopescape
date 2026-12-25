export interface CompassView {
    /** Shows the direction the camera looks in, in degrees clockwise from north, in [0, 360). */
    showHeading(degrees: number): void;
    hide(): void;
}
