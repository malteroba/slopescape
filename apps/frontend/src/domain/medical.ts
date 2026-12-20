import type { Building } from './building';
import type { FactIcon, FeatureFact, FeatureInfo } from './feature-info';
import { wheelchairTag, withTags, yesNoTag } from './feature-tags';
import type { PinIcon } from './labels';
import type { Poi } from './poi';
import { type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import type { BuildingStyle, HexColor } from './rendering-style';
import { phoneLink, websiteName } from './restaurants';
import type { TerrainModel } from './terrain-model';
import { DEFAULT_UNITS, type UnitSystem, formatElevation } from './units';

/** Kinds of medical places (OSM tag values of the POI category `safety`): their names and pin icons. */
const MEDICAL_KINDS: Readonly<Record<string, { name: string; icon: PinIcon }>> = {
    mountain_rescue: { name: 'Mountain rescue', icon: 'mountain-rescue' },
    defibrillator: { name: 'Defibrillator', icon: 'defibrillator' },
    first_aid: { name: 'First aid', icon: 'first-aid' },
    doctors: { name: 'Doctor', icon: 'doctor' },
    pharmacy: { name: 'Pharmacy', icon: 'pharmacy' },
};

/** Whether a point of interest is a doctor, a pharmacy, a defibrillator, a first-aid or a mountain-rescue post. */
export const isMedical = (poi: Poi): boolean => poi.category === 'safety' && poi.kind in MEDICAL_KINDS;

const kindOf = (poi: Poi): { name: string; icon: PinIcon } => MEDICAL_KINDS[poi.kind] ?? { name: 'Medical', icon: 'first-aid' };

/**
 * Targets of the medical places (FR-FEAT-008), like the restaurants': each is hit around its location and, if it lies in
 * a house, anywhere on that house; with `pins`, a pin each (an icon by its kind).
 */
export function buildMedical(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle,
    cableHeight: number,
    color: HexColor,
    options: { pins: boolean; units?: UnitSystem | undefined }
): PoiTargets {
    const markers = pois.filter(isMedical).map((poi): PoiMarker => ({
        id: `medical-${poi.id}`,
        buildingId: poi.id,
        position: poi.position,
        color,
        icon: kindOf(poi).icon,
        pin: true,
        describe: (elevationM) => medicalInfo(poi, elevationM, color, options.units),
    }));
    return buildPoiTargets(markers, buildings, model, style, cableHeight, options);
}

/** `['general', 'sports_medicine']` → `General, Sports medicine`. */
const specialityNames = (values: readonly string[]): string =>
    values
        .map((value) => value.replace(/_/g, ' '))
        .map((text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`)
        .join(', ');

/** The facts of a medical place's panel (FR-FEAT-008): all that OSM tells about it, then its elevation. */
export function medicalFacts(poi: Poi, elevationM: number, units: UnitSystem = DEFAULT_UNITS): FeatureFact[] {
    const facts: FeatureFact[] = [];
    const add = (icon: FactIcon, label: string, value: string | undefined, href?: string): void => {
        if (value !== undefined) facts.push({ icon, label, value, ...(href !== undefined && { href }) });
    };
    add('address', 'Location', poi.locationNote);
    add('time', 'Opening hours', poi.openingHours);
    if (poi.phone !== undefined) add('phone', 'Phone', poi.phone, phoneLink(poi.phone));
    if (poi.website !== undefined) add('website', 'Website', websiteName(poi.website), poi.website);
    if (poi.facebook !== undefined) add('website', 'Facebook', websiteName(poi.facebook), poi.facebook);
    if (poi.email !== undefined) add('email', 'Email', poi.email, `mailto:${poi.email}`);
    add('address', 'Address', poi.address);
    if (poi.specialities !== undefined) add('speciality', 'Speciality', specialityNames(poi.specialities));
    add('operator', 'Operator', poi.operator);
    add('elevation', 'Elevation', formatElevation(elevationM, units));
    return facts;
}

function medicalInfo(poi: Poi, elevationM: number, color: HexColor, units: UnitSystem | undefined): FeatureInfo {
    const { name: category, icon } = kindOf(poi);
    return {
        kind: 'medical',
        icon,
        title: poi.name ?? category,
        subtitle: poi.name !== undefined ? category : '',
        category,
        colors: [color],
        facts: medicalFacts(poi, elevationM, units),
        ...withTags(yesNoTag('indoor', poi.indoor, 'Indoors', 'Outdoors'), wheelchairTag(poi)),
    };
}
