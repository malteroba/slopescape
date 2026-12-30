import { type SourceReference, deriveSkiAreaId } from './ski-area-id';

/**
 * Indoor ski halls (FR-SEARCH-024), by their ski-area IDs as in the URL, one for each source. OpenSkiData does not mark
 * them, and OpenStreetMap only some, so they are listed by hand. Not listed: artificial slopes in the open and halls with
 * a slope outside.
 */
const INDOOR_SKI_HALL_IDS: ReadonlySet<string> = new Set([
    // SnowWorld Landgraaf, NL
    'osm-way-283482300',
    'skimap-18176',
    // SnowWorld Zoetermeer, NL
    'osm-way-44685627',
    'skimap-17604',
    // SnowWorld Amsterdam, NL
    'osm-way-52427577',
    'skimap-18179',
    // SnowWorld Rucphen-Breda, NL
    'osm-way-274183393',
    'skimap-18178',
    // SnowWorld Terneuzen, NL
    'skimap-18177',
    // De Uithof, The Hague, NL
    'osm-way-1578226098',
    // Indoor Ski Rotterdam, NL
    'skimap-18560',
    // SnowWorld Antwerpen, BE
    'osm-way-23172829',
    'skimap-18181',
    // Snow Valley Peer, BE
    'osm-way-1266095516',
    // Snow World Bispingen, DE
    'osm-way-1578634695',
    // alpincenter Bottrop, DE
    'osm-way-1578567707',
    // alpincenter Hamburg-Wittenburg, DE
    'osm-way-736488546',
    // Snowhall Amnéville, FR
    'osm-relation-19806623',
    'skimap-14941',
    // Chill Factore Manchester, GB
    'osm-way-166724627',
    'skimap-4833',
    // The Snow Centre Manchester, GB
    'osm-way-1458511418',
    // The Snow Centre Hemel Hempstead, GB
    'osm-way-1435163594',
    // SnowDome Tamworth, GB
    'osm-way-1594970858',
    // Xscape Castleford, GB
    'skimap-4764',
    // Xscape Milton Keynes, GB
    'skimap-4765',
    // Snozone Madrid, ES
    'skimap-18568',
    // Ski Egypt, EG
    'skimap-18475',
    // Snowplanet Silverdale, NZ
    'osm-way-339468206',
    'skimap-2633',
    // Big Snow American Dream, US
    'osm-way-755762044',
    'skimap-2658',
    // Snowland Gramado, BR
    'skimap-1139',
    // Sayama, JP
    'osm-way-1574856186',
    'skimap-1468',
    // Snova Shinyokohama, JP
    'skimap-1470',
    // Qiaobo Ice Dome (Indoor), CN
    'skimap-13900',
    // Dayongshan (Indoor), CN
    'skimap-13901',
    // Wanda Harbin (Indoor), CN
    'skimap-13884',
    // Qianhai Snow World Shenzhen, CN
    'osm-way-1444644800',
    'skimap-19487',
    // Sunac Snow Park Guangzhou, CN
    'osm-relation-11612375',
    'skimap-14020',
    'osm-relation-16275599',
    // Qingtian (青田乐园室内滑雪场), CN
    'osm-way-1359796499',
    // Jihua Park Chongqing (际华园室内滑雪场), CN
    'osm-way-1359293649',
]);

/** Compares every source, so a hall stays known when its ID changes, e.g. as it gets mapped in OpenStreetMap. */
export const isIndoorSkiHall = (sources: readonly SourceReference[]): boolean =>
    sources.some((source) => INDOOR_SKI_HALL_IDS.has(deriveSkiAreaId([source]) ?? ''));
