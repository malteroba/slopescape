import { type ViewBounds, type ViewState, constrainView } from './view-state';

/** Requested movement per axis, each in [-1, 1]; forward/right are relative to the camera heading. */
export interface FlyInput {
    forward: number;
    right: number;
    up: number;
}

export function isFlyInputIdle(input: FlyInput): boolean {
    return input.forward === 0 && input.right === 0 && input.up === 0;
}

/**
 * Moves camera and target together by `distance` metres: forward/right along the ground plane in the
 * camera's heading, up/down vertically. The target stays within `bounds`, so the view never leaves the terrain;
 * the camera keeps its offset to the target.
 */
export function flyView(view: ViewState, input: FlyInput, distance: number, bounds: ViewBounds): ViewState {
    const { forwardX, forwardZ } = groundHeading(view);
    const rightX = -forwardZ;
    const rightZ = forwardX;
    const length = Math.hypot(input.forward, input.right, input.up);
    if (length === 0 || distance <= 0) return view;
    const scale = distance / Math.max(length, 1);

    const dx = (forwardX * input.forward + rightX * input.right) * scale;
    const dy = input.up * scale;
    const dz = (forwardZ * input.forward + rightZ * input.right) * scale;
    const { target, cameraPosition } = view;
    return constrainView(
        {
            target: { x: target.x + dx, y: target.y + dy, z: target.z + dz },
            cameraPosition: { x: cameraPosition.x + dx, y: cameraPosition.y + dy, z: cameraPosition.z + dz },
        },
        bounds
    );
}

/** Unit vector of the viewing direction projected onto the ground plane; north (-z) when looking straight down. */
function groundHeading(view: ViewState): { forwardX: number; forwardZ: number } {
    const dx = view.target.x - view.cameraPosition.x;
    const dz = view.target.z - view.cameraPosition.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return { forwardX: 0, forwardZ: -1 };
    return { forwardX: dx / length, forwardZ: dz / length };
}
