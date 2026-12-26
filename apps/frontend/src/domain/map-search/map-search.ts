import { positionOnTrack } from '@/domain/feature-info/descent-track';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { Label, PinIcon } from '@/domain/feature-info/labels';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import { STATION_NAMES } from '@/domain/ski/ski-targets';
import { type SearchText, matchText, normalizeSearchText, searchText } from './text-match';

/** What a result of the search on the map leads to: something with details, or a peak or place that has only its flag. */
export type FoundPlace =
    | {
          kind: 'feature';
          target: FeatureTarget;
          /** Foot of its flag. */
          point: Vec3;
          /** Title of the flag if it is not the target's, e.g. a lift's station. */
          title?: string;
          /** Where the flag stands on a run's elevation profile. */
          distanceM?: number;
      }
    | { kind: 'landmark'; label: Label };

/** Something of the shown region that the search finds by its name, number or category (FR-SEARCH-021). */
export interface MapSearchEntry {
    /** With the number before it, if the name does not have it, e.g. `5 Familienabfahrt`. */
    title: string;
    /** Short line below the title, e.g. `Chair lift · 8 seats`; empty if the title says it all. */
    subtitle: string;
    icon: PinIcon;
    color?: HexColor;
    found: FoundPlace;
    /** Prepared for matching. */
    name: SearchText;
    category: SearchText;
}

/** Results of the same match in this order: what a skier looks for first. */
const KIND_ORDER = ['lift', 'run', 'restaurant', 'ski-service', 'landmark', 'transport', 'medical'] as const;

/**
 * The entries of a layer: its targets (of a run that forks only the longest way of each name), the lift stations that have
 * a name of their own, and its flags of peaks and places. What has no name of its own (`hasName`) is left out: a search would
 * list many equal rows, e.g. `Parking`.
 */
export function mapSearchEntries({ targets, labels }: Pick<LayerGeometry, 'targets' | 'labels'>): MapSearchEntry[] {
    const seenRuns = new Set<string>();
    const features = targets.flatMap((target) => {
        const { info, runId } = target;
        if (!hasName(info)) return [];
        if (runId !== undefined) {
            const key = `${runId} ${info.title}`;
            if (seenRuns.has(key)) return [];
            seenRuns.add(key);
        }
        const found = placeOf(target);
        return [...(found ? [featureEntry(found)] : []), ...stationEntries(target)];
    });
    const landmarks = labels.flatMap((label): MapSearchEntry[] => {
        if (label.kind !== 'peak' && label.kind !== 'place') return [];
        const category = label.icon === 'peak' ? 'Peak' : label.icon === 'village' ? 'Village' : 'Town';
        return [
            {
                title: label.title,
                subtitle: [category, label.subtitle].filter((part) => part !== undefined).join(' · '),
                icon: label.icon ?? 'peak',
                ...(label.color !== undefined && { color: label.color }),
                found: { kind: 'landmark', label },
                name: searchText(label.title),
                category: searchText(category),
            },
        ];
    });
    return [...features, ...landmarks];
}

/**
 * The entries matching the query, best first: by name or number, then by category (`restaurant` lists them all), then with
 * typos; equal ones by kind and name. A single letter finds whole words only, a digit also what begins with it (runs 5 and 5a).
 */
export function searchMap(query: string, entries: readonly MapSearchEntry[], limit: number): MapSearchEntry[] {
    const q = normalizeSearchText(query);
    if (q === '') return [];
    const matches = entries.map((entry) => ({ entry, score: matchText(q, entry.name, entry.category) })).filter(({ score }) => score > 0);
    return bestOfRuns(matches)
        .sort(
            (a, b) =>
                b.score - a.score ||
                kindRank(a.entry) - kindRank(b.entry) ||
                a.entry.title.localeCompare(b.entry.title, undefined, { numeric: true, sensitivity: 'base' })
        )
        .slice(0, limit)
        .map(({ entry }) => entry);
}

/** Of the ways through one run, whose names may differ, only the best match; of equal ones the longest, which comes first. */
function bestOfRuns(matches: readonly Match[]): Match[] {
    const best = new Map<string, Match>();
    for (const match of matches) {
        const id = runIdOf(match.entry);
        const known = id !== undefined ? best.get(id) : undefined;
        if (id !== undefined && (!known || match.score > known.score)) best.set(id, match);
    }
    return matches.filter((match) => {
        const id = runIdOf(match.entry);
        return id === undefined || best.get(id) === match;
    });
}

const runIdOf = ({ found }: MapSearchEntry): string | undefined => (found.kind === 'feature' ? found.target.runId : undefined);

interface Match {
    entry: MapSearchEntry;
    score: number;
}

/** Whether something has a name or number; without, its title is what it is, e.g. `Parking` or `Drag lift`. */
const hasName = ({ unnamed, title, category }: FeatureInfo): boolean =>
    !unnamed && normalizeSearchText(title) !== normalizeSearchText(category);

type FoundFeature = Extract<FoundPlace, { kind: 'feature' }>;

function featureEntry(found: FoundFeature): MapSearchEntry {
    const { info } = found.target;
    const title = found.title ?? (info.ref !== undefined ? `${info.ref} ${info.title}` : info.title);
    return {
        title,
        subtitle: info.subtitle,
        icon: info.icon,
        ...(info.colors[0] !== undefined && { color: info.colors[0] }),
        found,
        name: searchText(title),
        category: searchText(info.category),
    };
}

/** Stations named in OSM; the others repeat the name of their lift, which is found itself. */
function stationEntries(target: FeatureTarget): MapSearchEntry[] {
    const generic = Object.values(STATION_NAMES).map((end) => `${target.info.title} – ${end}`);
    return (target.pickPins ?? []).flatMap(({ position, title }) =>
        title === undefined || generic.includes(title) ? [] : [featureEntry({ kind: 'feature', target, point: position, title })]
    );
}

/** Where the flag of a target stands: on its house, else in the middle of the run or lift, else at its location. */
function placeOf(target: FeatureTarget): FoundFeature | undefined {
    const { flagAnchor, track, pickLines } = target;
    if (flagAnchor) return { kind: 'feature', target, point: flagAnchor };
    if (track && track.length > 0) {
        const distanceM = track.at(-1)!.distanceM / 2;
        return { kind: 'feature', target, point: positionOnTrack(track, distanceM), distanceM };
    }
    const line = [...pickLines].sort((a, b) => horizontalLength(b) - horizontalLength(a))[0];
    return line && line.length > 0 ? { kind: 'feature', target, point: middleOf(line) } : undefined;
}

const horizontalLength = (line: readonly Vec3[]): number =>
    line.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - line[i - 1]!.x, p.z - line[i - 1]!.z)), 0);

/** The point halfway along a line. */
function middleOf(line: readonly Vec3[]): Vec3 {
    let left = horizontalLength(line) / 2;
    for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length > 0 && length >= left) {
            const t = left / length;
            return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) };
        }
        left -= length;
    }
    return line[0]!;
}

function kindRank({ found }: MapSearchEntry): number {
    return KIND_ORDER.indexOf(found.kind === 'landmark' ? 'landmark' : found.target.info.kind);
}
