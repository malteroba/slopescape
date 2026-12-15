import {
    type IconDefinition,
    faBeerMugEmpty,
    faBurger,
    faBus,
    faCableCar,
    faCity,
    faHouse,
    faHouseChimney,
    faMountain,
    faMugHot,
    faPersonSkiing,
    faSquareParking,
    faTrain,
    faUtensils,
} from '@fortawesome/free-solid-svg-icons';
import type { PinIcon } from '@/domain/labels';
import { TEMAKI_ICONS } from './temaki-icons';

/** Icons of the pins (map) and the details card: Font Awesome (ADR-0029), lift types it lacks from Temaki (CC0, `temaki-icons.ts`). */
export const PIN_ICONS: Readonly<Record<PinIcon, Pick<IconDefinition, 'icon'>>> = {
    'restaurant': faUtensils,
    'hut': faHouseChimney,
    'cafe': faMugHot,
    'bar': faBeerMugEmpty,
    'fast-food': faBurger,
    'bus': faBus,
    'train': faTrain,
    'parking': faSquareParking,
    'peak': faMountain,
    'village': faHouse,
    'town': faCity,
    'lift': faCableCar,
    'chair-lift': TEMAKI_ICONS.chairLift,
    'drag-lift': TEMAKI_ICONS.dragLift,
    't-bar-lift': TEMAKI_ICONS.tBarLift,
    'j-bar-lift': TEMAKI_ICONS.jBarLift,
    'platter-lift': TEMAKI_ICONS.platterLift,
    'run': faPersonSkiing,
};
