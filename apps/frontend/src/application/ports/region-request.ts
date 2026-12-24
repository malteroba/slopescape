import type { RunConvention } from '@/domain/map-data/ski-feature';
import type { BBox } from '@/domain/shared/geo';

/** The region being shown; `skiAreaId` is set when it was opened as a ski area. */
export interface RegionRequest {
    bbox: BBox;
    skiAreaId?: string;
    /** How the ski area colours its runs; European if missing. */
    runConvention?: RunConvention;
}
