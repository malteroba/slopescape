import type { Region } from '@/domain/region';

export interface RegionCatalog {
    list(): Promise<Region[]>;
}
