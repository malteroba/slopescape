import type { WeatherProvider } from '@/domain/snow-depth';

export const SLF_ID = 'slf';
export const SLF_PROVIDER: WeatherProvider = { name: 'SLF', url: 'https://www.slf.ch/' };

/** The other automatic stations measure wind on the ridges; the study plots of the observers have no type. */
export const measuresSnow = (type: string | undefined): boolean => !type || type.startsWith('SNOW');
