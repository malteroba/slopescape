import type { RenderingStyle } from '@/domain/style/rendering-style';

export interface RenderingStyleRepository {
    /** The configured style, completed with the defaults; rejects if the configuration is invalid. */
    load(): Promise<RenderingStyle>;
}
