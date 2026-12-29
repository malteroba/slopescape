import { MOUSE, PerspectiveCamera, TOUCH, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Vec3 } from '@/domain/shared/geo';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { intersectTerrain } from '@/domain/terrain/terrain-raycast';
import { flyView, isFlyInputIdle } from '@/domain/view/camera-fly';
import { type VisibleArea, approach, centreShift } from '@/domain/view/centre-view';
import { depthRange } from '@/domain/view/depth-range';
import { type GroundShift, type PanSample, glide, grabPanShift, isGlideOver, releaseVelocity } from '@/domain/view/grab-pan';
import { arrivalStart, placeView, viewBetween } from '@/domain/view/place-view';
import { type ViewState, constrainView, terrainDiagonal } from '@/domain/view/view-state';
import { GrabPanInput } from './grab-pan-input';
import { KeyboardFlyInput } from './keyboard-fly-input';

const MIN_CLEARANCE_M = 30;
/** Keyboard fly speed in metres per second per metre of camera-target distance (moves faster when zoomed out). */
const FLY_SPEED_PER_DISTANCE = 0.6;
const FLY_FAST_FACTOR = 3;
/** Grab panning follows the pointer up to this many times the distance of the grabbed point (not to the horizon). */
const GRAB_REACH_FACTOR = 4;
/** Caps the glide after a release, in metres per second per metre of camera-target distance. */
const MAX_GLIDE_SPEED_PER_DISTANCE = 4;
/** The foot of a flag stands this far below the centre of the visible area, so that the flag itself is in the centre. */
const FLAG_BELOW_CENTRE_PX = 50;
/** Centring a flag takes it at most this many camera-target distances away: in a flat view it stays lower instead. */
const CENTRE_REACH_FACTOR = 2;
/** The flag is centred when less than this is left, per metre of camera distance (about half a pixel). */
const CENTRED_PER_DISTANCE = 0.0005;
/** Duration of the flight to a place found by the search. */
const FLIGHT_SECONDS = 1;
/** Duration of the arrival at a region that was opened. */
const ARRIVAL_SECONDS = 2.5;

export interface CameraRigOptions {
    /** Asked before the view moves by itself (FR-SET-003). */
    reducedMotion: () => boolean;
    /** The part of the canvas to centre the selected flag in (FR-CAM-009); undefined: the view stays. */
    centreIn: () => VisibleArea | undefined;
    /** The camera was rotated or zoomed: the scene is to be rendered. */
    onChange: () => void;
    /** A click or tap without dragging, in client coordinates. */
    onClick: (x: number, y: number, touch: boolean) => void;
}

/** The camera and everything that moves it: mouse, touch and keyboard, gliding, centring a flag, and the limits of the terrain. */
export class CameraRig {
    readonly camera = new PerspectiveCamera(45, 1, 1, 100_000);
    private readonly controls: OrbitControls;
    private readonly flyInput = new KeyboardFlyInput(window);
    private terrain: TerrainModel | undefined;
    /** The terrain point held under the pointer while panning, with the reach and the shifts so far. */
    private grab: { point: Vec3; reachM: number; samples: PanSample[] } | undefined;
    /** Velocity of the glide after a pan, until it has slowed down. */
    private glideVelocity: GroundShift | undefined;
    /** The view is moving the flag of the selection to the centre of the visible area (FR-CAM-009). */
    private centring = false;
    /** The flight to a place found by the search (FR-SEARCH-023), or the arrival at an opened region (FR-CAM-011). */
    private flight: { kind: 'search' | 'arrival'; from: ViewState; to: ViewState; seconds: number; duration: number } | undefined;
    /** The view was panned since the last frame. */
    private panned = false;

    constructor(
        private readonly element: HTMLElement,
        private readonly options: CameraRigOptions
    ) {
        this.controls = new OrbitControls(this.camera, element);
        this.controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
        this.controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
        // panning is grab panning (`GrabPanInput`); the controls rotate and zoom, damped
        this.controls.enablePan = false;
        this.controls.enableDamping = true;
        this.controls.zoomToCursor = true;
        this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
        this.controls.minDistance = 100;
        this.controls.addEventListener('change', options.onChange);
        this.controls.addEventListener('start', () => {
            this.stopMoving();
            this.pivotOnTerrain();
        });
        this.showPanCursor(element);
        new GrabPanInput(
            element,
            {
                start: (x, y, time) => this.startGrab(x, y, time),
                move: (x, y, time) => this.moveGrab(x, y, time),
                end: (time, released) => this.endGrab(time, released),
            },
            {
                start: () => this.startTapRotate(),
                move: (deltaX, deltaY) => this.tapRotate(deltaX, deltaY),
                end: () => undefined,
            },
            options.onClick
        );
    }

    /** Camera and target as plain values. */
    get view(): ViewState {
        const { position } = this.camera;
        const { target } = this.controls;
        return { cameraPosition: { x: position.x, y: position.y, z: position.z }, target: { x: target.x, y: target.y, z: target.z } };
    }

    get distanceToTarget(): number {
        return this.camera.position.distanceTo(this.controls.target);
    }

    /** The terrain the camera moves over; undefined while there is none. */
    setTerrain(model: TerrainModel | undefined): void {
        this.terrain = model;
        if (model) this.controls.maxDistance = terrainDiagonal(model) * 2;
    }

    setView({ cameraPosition, target }: ViewState): void {
        this.centring = false;
        this.flight = undefined;
        this.moveTo({ cameraPosition, target });
        this.controls.update();
    }

    /** Zooms in slowly to the start view of a region that was just opened (FR-CAM-011); with reduced motion it is there at once. */
    arriveAt(view: ViewState): void {
        if (this.options.reducedMotion()) {
            this.setView(view);
            return;
        }
        const from = arrivalStart(view);
        this.setView(from);
        this.flight = { kind: 'arrival', from, to: view, seconds: 0, duration: ARRIVAL_SECONDS };
    }

    /** The view of a region that was built again: a running arrival goes on and ends there. */
    keepView(view: ViewState): void {
        if (this.flight?.kind === 'arrival') this.flight.to = view;
        else this.setView(view);
    }

    resize(width: number, height: number): void {
        this.camera.aspect = width / Math.max(height, 1);
        this.camera.updateProjectionMatrix();
    }

    /** Moves the camera on by one frame, towards `flag` while centring it; returns whether it moved. */
    advance(seconds: number, flag: Vec3 | undefined): boolean {
        const flew = this.fly(seconds);
        if (flew) {
            this.centring = false;
            this.flight = undefined;
        }
        this.flyOn(seconds);
        this.centreOn(flag, seconds);
        const panned = this.glideOn(seconds) || this.panned;
        this.panned = false;
        return this.controls.update() || flew || panned;
    }

    /** Before rendering: keeps the camera within its limits and fits the depth range. */
    constrain(): void {
        this.keepTargetOnTerrain();
        this.clampAboveTerrain();
        this.fitDepthRange();
    }

    startCentring(): void {
        // a flight centres the flag when it has arrived
        if (!this.options.centreIn() || this.flight) return;
        this.glideVelocity = undefined;
        this.centring = true;
    }

    /** The selection changes or goes: neither centring nor a flight to it goes on. */
    stopCentring(): void {
        this.centring = false;
        this.flight = undefined;
    }

    /** Flies to a place where something `sizeM` across is to be seen, then centres it like a selection; with reduced motion at once. */
    flyTo(place: Vec3, sizeM: number): void {
        this.stopMoving();
        const from = this.view;
        this.flight = {
            kind: 'search',
            from,
            to: placeView(from, place, sizeM),
            seconds: this.options.reducedMotion() ? FLIGHT_SECONDS : 0,
            duration: FLIGHT_SECONDS,
        };
    }

    /** One step of the flight; any input of the user ends it. */
    private flyOn(seconds: number): void {
        if (!this.flight) return;
        const { from, to, duration } = this.flight;
        this.flight.seconds += seconds;
        const share = Math.min(this.flight.seconds / duration, 1);
        this.moveTo(viewBetween(from, to, share));
        this.keepTargetOnTerrain();
        this.clampAboveTerrain();
        this.camera.updateMatrixWorld();
        this.panned = true;
        if (share < 1) return;
        this.flight = undefined;
        this.startCentring();
    }

    /** Ray from the camera through a point of the canvas, in the local frame. */
    pointerRay(clientX: number, clientY: number): { origin: Vec3; direction: Vec3 } {
        const rect = this.element.getBoundingClientRect();
        const ndcX = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
        const ndcY = 1 - ((clientY - rect.top) / Math.max(rect.height, 1)) * 2;
        const { position } = this.camera;
        const through = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
        return {
            origin: { x: position.x, y: position.y, z: position.z },
            direction: { x: through.x - position.x, y: through.y - position.y, z: through.z - position.z },
        };
    }

    private moveTo({ cameraPosition, target }: ViewState): void {
        this.camera.position.set(cameraPosition.x, cameraPosition.y, cameraPosition.z);
        this.controls.target.set(target.x, target.y, target.z);
    }

    /** Applies the keyboard fly input for the time elapsed since the last frame; returns whether the camera moved. */
    private fly(seconds: number): boolean {
        const input = this.flyInput.input;
        if (!this.terrain || isFlyInputIdle(input) || seconds <= 0) return false;

        const speed = this.distanceToTarget * FLY_SPEED_PER_DISTANCE * (this.flyInput.fast ? FLY_FAST_FACTOR : 1);
        this.moveTo(flyView(this.view, input, speed * seconds, this.terrain.bounds));
        return true;
    }

    /** Keeps the orbit target inside the terrain's box, so panning and zooming cannot lose the terrain (FR-CAM-008). */
    private keepTargetOnTerrain(): void {
        if (!this.terrain) return;
        const { view } = this;
        const next = constrainView(view, this.terrain.bounds);
        if (next !== view) this.moveTo(next);
    }

    /** Keeps the camera above the terrain surface. */
    private clampAboveTerrain(): void {
        if (!this.terrain) return;
        const { position } = this.camera;
        const minY = terrainHeightAt(this.terrain, position.x, position.z) + MIN_CLEARANCE_M;
        if (position.y < minY) position.y = minY;
    }

    /**
     * Moves the orbit target along the view axis onto the terrain in the screen centre, so rotating pivots
     * around the visible ground and panning follows it; the view itself does not change.
     */
    private pivotOnTerrain(): void {
        if (!this.terrain) return;
        const { position } = this.camera;
        const { target } = this.controls;
        const hit = intersectTerrain(
            this.terrain,
            { x: position.x, y: position.y, z: position.z },
            { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z }
        );
        if (hit && Math.hypot(hit.x - position.x, hit.y - position.y, hit.z - position.z) >= this.controls.minDistance) {
            target.set(hit.x, hit.y, hit.z);
        }
    }

    /** Double tap and drag (FR-CAM-001): rotating pivots around the terrain in the screen centre; a glide stops. */
    private startTapRotate(): void {
        this.stopMoving();
        this.pivotOnTerrain();
    }

    /** Same angles per pixel as the controls' own rotation (a drag over the canvas height turns a full circle). */
    private tapRotate(deltaX: number, deltaY: number): void {
        const height = Math.max(this.element.clientHeight, 1);
        const radiansPerPx = ((2 * Math.PI) / height) * this.controls.rotateSpeed;
        this.controls.rotateLeft(deltaX * radiansPerPx);
        this.controls.rotateUp(deltaY * radiansPerPx);
    }

    /** Holds the terrain point under the pointer (FR-CAM-003); a running glide stops. */
    private startGrab(clientX: number, clientY: number, timeMs: number): void {
        this.stopMoving();
        this.grab = undefined;
        const ray = this.pointerRay(clientX, clientY);
        const point = this.terrain && intersectTerrain(this.terrain, ray.origin, ray.direction);
        if (!point) return;
        const distance = Math.hypot(point.x - ray.origin.x, point.y - ray.origin.y, point.z - ray.origin.z);
        this.grab = { point, reachM: GRAB_REACH_FACTOR * distance, samples: [{ timeMs, x: 0, z: 0 }] };
    }

    /** Shifts the view so that the grabbed point is under the pointer again. */
    private moveGrab(clientX: number, clientY: number, timeMs: number): void {
        if (!this.grab) return;
        const ray = this.pointerRay(clientX, clientY);
        const shift = grabPanShift(this.grab.point, ray.origin, ray.direction, this.grab.reachM);
        if (!shift) return;
        this.shiftView(shift);
        const last = this.grab.samples.at(-1)!;
        this.grab.samples.push({ timeMs, x: last.x + shift.x, z: last.z + shift.z });
        // a long drag only needs the recent moves for the release speed
        if (this.grab.samples.length > 64) this.grab.samples.splice(0, 32);
    }

    /** After a release in motion, the view glides on and slows down. */
    private endGrab(timeMs: number, released: boolean): void {
        const grab = this.grab;
        this.grab = undefined;
        if (!grab || !released) return;
        const velocity = releaseVelocity(grab.samples, timeMs);
        const distance = this.distanceToTarget;
        const speed = Math.hypot(velocity.x, velocity.z);
        const scale = Math.min(1, (MAX_GLIDE_SPEED_PER_DISTANCE * distance) / (speed || 1));
        const capped = { x: velocity.x * scale, z: velocity.z * scale };
        this.glideVelocity = isGlideOver(capped, distance) ? undefined : capped;
    }

    private glideOn(seconds: number): boolean {
        if (!this.glideVelocity || seconds <= 0) return false;
        const step = glide(this.glideVelocity, seconds);
        this.shiftView(step.shift);
        const distance = this.distanceToTarget;
        this.glideVelocity = isGlideOver(step.velocity, distance) ? undefined : step.velocity;
        return true;
    }

    /** The user takes over: neither glide nor centring nor flight goes on. */
    private stopMoving(): void {
        this.glideVelocity = undefined;
        this.centring = false;
        this.flight = undefined;
    }

    /**
     * One step of moving the selected flag to the centre of the visible area (FR-CAM-009). The area is asked for in every
     * frame, as the bottom sheet takes its height only after the selection; the flag may move on meanwhile.
     */
    private centreOn(flag: Vec3 | undefined, seconds: number): void {
        const area = this.centring ? this.options.centreIn() : undefined;
        if (!area || !flag) {
            this.centring = false;
            return;
        }
        if (seconds <= 0) return;
        const { position } = this.camera;
        const distance = this.distanceToTarget;
        const shift = centreShift(flag, area, FLAG_BELOW_CENTRE_PX, CENTRE_REACH_FACTOR * distance, (x, y) => this.pointerRay(x, y));
        if (!shift) {
            this.centring = false;
            return;
        }
        const { x, z } = position;
        const step = this.options.reducedMotion() ? shift : approach(shift, seconds);
        this.shiftView(step);
        const left = Math.hypot(shift.x, shift.z);
        const moved = Math.hypot(position.x - x, position.z - z);
        // there, or held back by the edge of the terrain (FR-CAM-008)
        if (this.options.reducedMotion() || left < CENTRED_PER_DISTANCE * distance || moved < Math.hypot(step.x, step.z) * 0.01)
            this.centring = false;
    }

    /** Moves camera and target together on the ground plane, kept on the terrain (FR-CAM-008). */
    private shiftView(shift: GroundShift): void {
        this.camera.position.x += shift.x;
        this.camera.position.z += shift.z;
        this.controls.target.x += shift.x;
        this.controls.target.z += shift.z;
        this.keepTargetOnTerrain();
        this.clampAboveTerrain();
        // the next pointer ray must start from the moved camera, before the next frame is rendered
        this.camera.updateMatrixWorld();
        this.panned = true;
    }

    /** Fits the near and far plane to the camera's height and the terrain, against depth flicker. */
    private fitDepthRange(): void {
        if (!this.terrain) return;
        const { position } = this.camera;
        const ground = terrainHeightAt(this.terrain, position.x, position.z);
        const { near, far } = depthRange({ x: position.x, y: position.y, z: position.z }, ground, this.terrain.bounds);
        // the projection changes only when a plane moves noticeably
        if (Math.abs(near - this.camera.near) < 0.01 * near && Math.abs(far - this.camera.far) < 0.01 * far) return;
        this.camera.near = near;
        this.camera.far = far;
        this.camera.updateProjectionMatrix();
    }

    /** Grabbing cursor while panning with the left mouse button; with a modifier the controls rotate instead. */
    private showPanCursor(element: HTMLElement): void {
        element.addEventListener('pointerdown', (event) => {
            const modified = event.ctrlKey || event.metaKey || event.shiftKey;
            if (event.pointerType === 'mouse' && event.button === 0 && !modified) element.style.cursor = 'grabbing';
        });
        const reset = (): void => {
            element.style.cursor = '';
        };
        element.addEventListener('pointerup', reset);
        element.addEventListener('pointercancel', reset);
        element.addEventListener('lostpointercapture', reset);
    }
}
