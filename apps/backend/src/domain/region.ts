import type { BoundingBox } from './bounding-box';

/** A predefined, named area that can be rendered. */
export interface Region {
    readonly id: string;
    readonly name: string;
    readonly bbox: BoundingBox;
}
