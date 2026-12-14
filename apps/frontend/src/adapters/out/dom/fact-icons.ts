import {
    type IconDefinition,
    faArrowTrendDown,
    faChair,
    faClock,
    faFire,
    faGaugeHigh,
    faHashtag,
    faLightbulb,
    faLinkSlash,
    faMountain,
    faRulerHorizontal,
    faSnowflake,
    faUmbrella,
    faUpDown,
    faUsers,
} from '@fortawesome/free-solid-svg-icons';
import type { FactIcon } from '@/domain/feature-info';

/** Font Awesome icons of the facts in the details panel (ADR-0029). */
export const FACT_ICONS: Readonly<Record<FactIcon, IconDefinition>> = {
    number: faHashtag,
    length: faRulerHorizontal,
    vertical: faUpDown,
    elevation: faMountain,
    time: faClock,
    speed: faGaugeHigh,
    capacity: faUsers,
    seats: faChair,
    heating: faFire,
    hood: faUmbrella,
    detachable: faLinkSlash,
    gradient: faArrowTrendDown,
    grooming: faSnowflake,
    floodlit: faLightbulb,
};
