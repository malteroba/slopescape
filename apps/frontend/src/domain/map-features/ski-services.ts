import type { FeatureFact, FeatureInfo } from '@/domain/feature-info/feature-info';
import { factList, wheelchairTag, withTags, yesNoTag } from '@/domain/feature-info/feature-tags';
import type { PinIcon } from '@/domain/feature-info/labels';
import type { Building } from '@/domain/map-data/building';
import type { Poi } from '@/domain/map-data/poi';
import type { HexColor } from '@/domain/shared/color';
import { DEFAULT_UNITS, type UnitSystem, formatElevation } from '@/domain/shared/units';
import type { BuildingStyle } from '@/domain/style/rendering-style';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import { phoneLink, websiteName } from './restaurants';

/** Kinds of ski services (OSM tag values of `shop=ski`, `amenity=ski_rental`, `amenity=ski_school`) and their names. */
const SKI_SERVICE_KINDS: Readonly<Record<string, string>> = {
    ski: 'Ski shop',
    ski_rental: 'Ski rental',
    ski_school: 'Ski school',
};

const PIN_ICONS: Readonly<Record<string, PinIcon>> = {
    ski: 'ski-shop',
    ski_rental: 'ski-rental',
    ski_school: 'ski-school',
};

/** Names of OSM `rental` values; others are shown with blanks for underscores. */
const RENTALS: Readonly<Record<string, string>> = {
    'ski': 'Skis',
    'snowboard': 'Snowboards',
    'ski_boots': 'Ski boots',
    'snowboard_boots': 'Snowboard boots',
    'ski_poles': 'Poles',
    'helmet': 'Helmets',
    'snowshoes': 'Snowshoes',
    'sled': 'Sleds',
    'toboggan': 'Sleds',
    'bicycle': 'Bikes',
    'e-bike': 'E-bikes',
};

/** Names of OSM `sport` values; others are shown with blanks for underscores. */
const SPORTS: Readonly<Record<string, string>> = {
    skiing: 'Skiing',
    snowboard: 'Snowboarding',
    cross_country_skiing: 'Cross-country skiing',
    nordic_skiing: 'Cross-country skiing',
    ski_touring: 'Ski touring',
    freeride: 'Freeride',
};

/** Whether a point of interest is a ski shop, a ski rental or a ski school. */
export const isSkiService = (poi: Poi): boolean => poi.category === 'ski-services' && poi.kind in SKI_SERVICE_KINDS;

/** What kind of ski service a point of interest is: `Ski shop`, `Ski rental` or `Ski school`. */
export const skiServiceCategory = (poi: Poi): string => SKI_SERVICE_KINDS[poi.kind] ?? 'Ski service';

const skiServiceIcon = (poi: Poi): PinIcon => PIN_ICONS[poi.kind] ?? 'ski-shop';

/**
 * Targets of the ski services (FR-FEAT-008), like the restaurants': each is hit around its location and, if it lies in a
 * house, anywhere on that house; with `pins`, a pin per ski service (an icon by its kind).
 */
export function buildSkiServices(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle,
    cableHeight: number,
    color: HexColor,
    options: { pins: boolean; units?: UnitSystem | undefined }
): PoiTargets {
    const markers = pois.filter(isSkiService).map((poi): PoiMarker => ({
        id: `ski-service-${poi.id}`,
        buildingId: poi.id,
        position: poi.position,
        color,
        icon: skiServiceIcon(poi),
        pin: true,
        describe: (elevationM) => skiServiceInfo(poi, elevationM, color, options.units),
    }));
    return buildPoiTargets(markers, buildings, model, style, cableHeight, options);
}

/** `ski_boots` → `Ski boots`, else the given name. */
const valueName = (value: string, names: Readonly<Record<string, string>>): string => {
    const text = value.replace(/_/g, ' ');
    return names[value] ?? `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/** A list of OSM values by their names, each once, e.g. `Skis, Snowboards`. */
const valueNames = (values: readonly string[] | undefined, names: Readonly<Record<string, string>>): string | undefined =>
    values === undefined || values.length === 0 ? undefined : [...new Set(values.map((value) => valueName(value, names)))].join(', ');

/** The facts of a ski service's panel (FR-FEAT-008): all that OSM tells about it, then its elevation. */
export function skiServiceFacts(poi: Poi, elevationM: number, units: UnitSystem = DEFAULT_UNITS): FeatureFact[] {
    const { facts, add } = factList();
    add('time', 'Opening hours', poi.openingHours);
    if (poi.website !== undefined) add('website', 'Website', websiteName(poi.website), poi.website);
    if (poi.facebook !== undefined) add('website', 'Facebook', websiteName(poi.facebook), poi.facebook);
    if (poi.phone !== undefined) add('phone', 'Phone', poi.phone, phoneLink(poi.phone));
    if (poi.email !== undefined) add('email', 'Email', poi.email, `mailto:${poi.email}`);
    add('address', 'Address', poi.address);
    add('rental', 'Rental', valueNames(poi.rentals, RENTALS));
    add('sports', poi.kind === 'ski_school' ? 'Lessons' : 'Sports', valueNames(poi.sports, SPORTS));
    add('brand', 'Brand', poi.brand);
    add('operator', 'Operator', poi.operator);
    add('elevation', 'Elevation', formatElevation(elevationM, units));
    return facts;
}

function skiServiceInfo(poi: Poi, elevationM: number, color: HexColor, units: UnitSystem | undefined): FeatureInfo {
    const category = skiServiceCategory(poi);
    return {
        kind: 'ski-service',
        icon: skiServiceIcon(poi),
        title: poi.name ?? category,
        subtitle: poi.name !== undefined ? category : '',
        category,
        colors: [color],
        facts: skiServiceFacts(poi, elevationM, units),
        ...withTags(yesNoTag('repair', poi.repair, 'Repair', 'No repair'), wheelchairTag(poi)),
    };
}
