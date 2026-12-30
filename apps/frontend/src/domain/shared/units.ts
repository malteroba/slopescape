/** Units of the shown lengths, elevations and speeds (FR-SET-004); all data and computations stay metric. */
export const UNIT_SYSTEMS = ['metric', 'imperial'] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

export const DEFAULT_UNITS: UnitSystem = 'metric';

const FEET_PER_METRE = 1 / 0.3048;
const METRES_PER_MILE = 1609.344;
const SECONDS_PER_MINUTE = 60;
/** Shorter lengths are given in feet. */
const MIN_MILES = 0.5;

/** A distance: `1.8 km` or `440 m`; `1.1 mi` or `1,430 ft`. */
export function formatLength(metres: number, units: UnitSystem = DEFAULT_UNITS): string {
    if (units === 'imperial') {
        const miles = metres / METRES_PER_MILE;
        return miles >= MIN_MILES ? `${miles.toFixed(1)} mi` : `${grouped(Math.round((metres * FEET_PER_METRE) / 10) * 10)} ft`;
    }
    return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 10) * 10} m`;
}

/** An elevation or a height difference: `1234 m` or `4,049 ft`. */
export function formatElevation(metres: number, units: UnitSystem = DEFAULT_UNITS): string {
    return units === 'imperial' ? `${grouped(metres * FEET_PER_METRE)} ft` : `${Math.round(metres)} m`;
}

/** The lowest and the highest elevation: `1234 – 2345 m`. */
export const formatElevationRange = (minM: number, maxM: number, units: UnitSystem = DEFAULT_UNITS): string =>
    `${formatElevation(minM, units).replace(/ \S+$/, '')} – ${formatElevation(maxM, units)}`;

/** With the thousands grouped, for texts: `1,772 m`. */
export const formatGroupedElevation = (metres: number, units: UnitSystem = DEFAULT_UNITS): string =>
    units === 'metric' ? `${grouped(metres)} m` : formatElevation(metres, units);

/** The lowest and the highest elevation with the thousands grouped: `1,234 – 2,345 m`. */
export const formatGroupedElevationRange = (minM: number, maxM: number, units: UnitSystem = DEFAULT_UNITS): string =>
    `${formatGroupedElevation(minM, units).replace(/ \S+$/, '')} – ${formatGroupedElevation(maxM, units)}`;

/** How far away a place is, in whole kilometres: `8 km`. */
export const formatDistance = (km: number, units: UnitSystem = DEFAULT_UNITS): string =>
    units === 'metric' ? `${Math.max(1, Math.round(km))} km` : formatLength(km * 1000, units);

/** The speed of a lift: `5.0 m/s` or, as usual for lifts in the US, `984 ft/min`. */
export function formatSpeed(metresPerSecond: number, units: UnitSystem = DEFAULT_UNITS): string {
    return units === 'imperial'
        ? `${grouped(metresPerSecond * FEET_PER_METRE * SECONDS_PER_MINUTE)} ft/min`
        : `${metresPerSecond.toFixed(1)} m/s`;
}

const CM_PER_INCH = 2.54;

/** A snow depth or new snow without its unit, `<1` for traces: in centimetres or inches. */
export function snowAmount(cm: number, units: UnitSystem = DEFAULT_UNITS): string {
    const amount = units === 'imperial' ? cm / CM_PER_INCH : cm;
    return amount > 0.05 && amount < 0.5 ? '<1' : String(Math.round(amount));
}

export const snowUnit = (units: UnitSystem = DEFAULT_UNITS): string => (units === 'imperial' ? 'in' : 'cm');

const grouped = (value: number): string => Math.round(value).toLocaleString('en-GB');

/** To the nearest hundred without the unit, for forecasts, which are no more exact: `1,700`. */
export const roundedElevation = (metres: number, units: UnitSystem = DEFAULT_UNITS): string =>
    (Math.round((units === 'imperial' ? metres / 0.3048 : metres) / 100) * 100).toLocaleString('en-GB');

/** A temperature without the unit, with a real minus sign: `−4`. */
export const temperatureValue = (celsius: number, units: UnitSystem = DEFAULT_UNITS): string =>
    String(Math.round(units === 'imperial' ? celsius * 1.8 + 32 : celsius)).replace('-', '−');

export const temperatureUnit = (units: UnitSystem = DEFAULT_UNITS): string => (units === 'imperial' ? '°F' : '°C');
