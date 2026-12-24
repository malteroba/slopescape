import type { MotionPreference } from '@/domain/settings/settings';

/** Turns the animations of the user interface and the map on or off (FR-SET-003). */
export interface MotionView {
    setMotion(preference: MotionPreference): void;
}
