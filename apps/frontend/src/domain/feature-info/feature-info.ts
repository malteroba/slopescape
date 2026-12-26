import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import type { TrackPoint } from './descent-track';
import type { ElevationProfile } from './elevation-profile';
import type { PinIcon } from './labels';

/** Symbol of a fact in the details panel; the renderer of the panel draws it. */
export type FactIcon =
    | 'length'
    | 'elevation'
    | 'time'
    | 'speed'
    | 'capacity'
    | 'heating'
    | 'hood'
    | 'detachable'
    | 'grooming'
    | 'floodlit'
    | 'spaces'
    | 'fee'
    | 'lines'
    | 'departures'
    | 'shelter'
    | 'bench'
    | 'lit'
    | 'wheelchair'
    | 'operator'
    | 'network'
    | 'park-ride'
    | 'website'
    | 'phone'
    | 'terrace'
    | 'vegetarian'
    | 'vegan'
    | 'email'
    | 'address'
    | 'rental'
    | 'repair'
    | 'sports'
    | 'brand'
    | 'speciality'
    | 'indoor'
    | 'estimate';

/** One line of the details panel, e.g. `Length` – `1.8 km`. */
export interface FeatureFact {
    icon: FactIcon;
    label: string;
    value: string;
    /** The value links there (a website, opened in a new tab, or a `tel:` or `mailto:` link). */
    href?: string;
    /** A bus line at a stop: the id of its entry in `FeatureTarget.busLines`, highlighted on demand (FR-FEAT-020). */
    busLineId?: string;
}

/** A main figure of a feature, shown large, e.g. `3.3 km` – `Length`. */
export interface KeyFigure {
    label: string;
    value: string;
}

/** A property that needs no value, e.g. `Floodlit`; the panel shows all of them in one line. */
export interface FeatureTag {
    icon: FactIcon;
    label: string;
}

/** Kinds of things to hover and select, in the order they win when several are under the pointer. */
export const FEATURE_KINDS = ['restaurant', 'ski-service', 'medical', 'transport', 'lift', 'run'] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** What the hover flag and the details panel show about a lift, a run, a restaurant, a ski service, a medical place or a transport stop (FR-FEAT-008). */
export interface FeatureInfo {
    kind: FeatureKind;
    /** Symbol of the pin on its flag. */
    icon: PinIcon;
    title: string;
    /** A run without name and number, its title says what it is; only set when true. */
    unnamed?: true;
    /** Number of a named lift or run, shown before its title in the panel (an unnamed one has it in the title). */
    ref?: string;
    /** Short line for the flag, e.g. `Chair lift · 8 seats · 4:30 min`. */
    subtitle: string;
    /** Kind line of the panel, e.g. `Chair lift` or `Run · Easy / Intermediate`. */
    category: string;
    /** Colours of the feature, each once; for a run by height (the colour of its highest piece first). */
    colors: HexColor[];
    /** The main figures of a lift or run, at most three, below the title. */
    keyFigures?: KeyFigure[];
    facts: FeatureFact[];
    /** Shown above the facts: yes/no properties and a run's grooming. */
    tags?: FeatureTag[];
    /** Of the way through a run (FR-FEAT-021). */
    elevationProfile?: ElevationProfile;
    /** A bus stop's lines, each linked from its fact (`FeatureFact.busLineId`, FR-FEAT-020). */
    busLines?: BusLineInfo[];
}

/**
 * Something the pointer can hover and select: one lift, one way through a run or a restaurant (FR-FEAT-008). `lines` are in the
 * local frame (cables at their height, runs on the surface) and serve for highlighting. Runs mapped as
 * areas are left out: their centre lines carry more data, and switching between area and line while hovering is
 * irritating.
 */
export interface FeatureTarget {
    id: string;
    info: FeatureInfo;
    lines: Vec3[][];
    /** Colour of every line, as drawn (a run's pieces by their own difficulty). */
    lineColors: HexColor[];
    /**
     * Lines the pointer is matched against, each a band of `pickHalfWidthM` to either side: an aerial lift is picked
     * by the middle between its cables, so hovering between them hits it too; a run by its centre line with the width
     * of its drawn band, where this way is the longest one.
     */
    pickLines: Vec3[][];
    pickHalfWidthM: number;
    /** Solids the pointer hits anywhere inside (e.g. a restaurant's house); the flag stands on `anchor`. */
    pickAreas?: PickArea[];
    /** Pins of the target (a restaurant's, a lift's stations): hit within their radius, before its lines. */
    pickPins?: PickPin[];
    /**
     * A stop's bus lines (FR-FEAT-020): the ways of each line in the region, on the terrain; not part of the highlight,
     * shown one at a time when its fact is chosen in the details panel.
     */
    busLines?: BusLineWays[];
    /** An aerial lift: its stations get pins. */
    aerial?: boolean;
    /**
     * The highlight grows from this point to its full size when shown (the ring around a restaurant or bus stop without a
     * house), scaled about it in all three axes: on an even slope the shrunken ring still lies on the terrain.
     */
    growFrom?: Vec3;
    /** Fixed foot of the flag, wherever the target is hit (e.g. a restaurant's roof); else the picked point. */
    flagAnchor?: Vec3;
    /** The run this is one of the ways through; the ways of a forked run share it. */
    runId?: string;
    /** A run's descent on the map: where the places of its elevation profile are (FR-FEAT-021). */
    track?: TrackPoint[];
}

/** The ways of one bus line (both directions) in the region, and where the pins of its stops stand. */
export interface BusLineWays {
    id: string;
    lines: Vec3[][];
    /** The stops of the line in the region, each once: their target and the foot of their pin (roof or ground). */
    stops: { targetId: string; position: Vec3 }[];
}

/** A bus line at a stop, for its panel (FR-FEAT-020): its directions with their stops in the region in order. */
export interface BusLineInfo {
    id: string;
    /** `Line 40`, else the route's name. */
    label: string;
    /** The stop whose panel links the line. */
    stopTargetId: string;
    directions: BusLineDirection[];
}

export interface BusLineDirection {
    from?: string;
    to?: string;
    /** Stops in the region in the order of the route: their target (to mark the shown stop) and title. */
    stops: { targetId: string; title: string }[];
}

/** A pin of a target; hovered there, the flag stands on it and shows `title` (e.g. a lift's station) if given. */
export interface PickPin {
    position: Vec3;
    title?: string;
}

/** A solid hit inside the screen hull of its `corners`; the flag stands on `anchor` and shows `title` if given. */
export interface PickArea {
    corners: Vec3[];
    anchor: Vec3;
    title?: string;
}
