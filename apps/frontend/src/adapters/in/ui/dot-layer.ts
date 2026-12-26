import { CanvasLayer, type MapView, toZoom0 } from '@/adapters/in/ui/canvas-layer';
import type { GeoPoint } from '@/domain/shared/geo';
import { dotScale } from '@/domain/ski-areas/ski-area-map';

export interface Dot {
    readonly location: GeoPoint;
    readonly size: 'small' | 'large' | 'selected';
    /** A star instead of the dot (FR-FAV-002). */
    readonly isFavourite?: boolean;
}

export interface DotColors {
    readonly fill: string;
    readonly outline: string;
    readonly favourite: string;
}

const RADIUS = { small: 3.5, large: 6, selected: 8 };
/** Stars are as large at every zoom, so that favourites are found in a crowd of dots. */
const STAR_RADIUS = { small: 9, large: 9, selected: 12 };
const OUTLINE = { small: 1.25, large: 1.25, selected: 2.5 };

/** The dots of the ski areas, with stars for the favourites. */
export class DotLayer extends CanvasLayer {
    private dots: readonly { readonly x: number; readonly y: number; readonly size: Dot['size']; readonly isFavourite: boolean }[] = [];
    private colors: DotColors;

    constructor(pane: string, colors: DotColors) {
        super(pane);
        this.colors = colors;
    }

    /** The last ones lie on top. */
    show(dots: readonly Dot[]): void {
        this.dots = dots.map(({ location, size, isFavourite = false }) => ({ ...toZoom0(location), size, isFavourite }));
        this.redraw();
    }

    setColors(colors: DotColors): void {
        this.colors = colors;
        this.redraw();
    }

    protected override paint(context: CanvasRenderingContext2D, view: MapView): void {
        const scale = dotScale(Math.log2(view.scale));
        const margin = STAR_RADIUS.selected + OUTLINE.selected;
        context.strokeStyle = this.colors.outline;
        for (const dot of this.dots) {
            const x = dot.x * view.scale + view.x;
            const y = dot.y * view.scale + view.y;
            if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) continue;
            context.fillStyle = dot.isFavourite ? this.colors.favourite : this.colors.fill;
            context.beginPath();
            if (dot.isFavourite) traceStar(context, x, y, STAR_RADIUS[dot.size]);
            else context.arc(x, y, RADIUS[dot.size] * (dot.size === 'selected' ? 1 : scale), 0, 2 * Math.PI);
            context.lineWidth = OUTLINE[dot.size];
            context.fill();
            context.stroke();
        }
    }
}

/** Five points, the first one up. */
function traceStar(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
    for (let i = 0; i < 10; i++) {
        const distance = i % 2 === 0 ? radius : radius / 2;
        const angle = (i * Math.PI) / 5;
        context.lineTo(x + distance * Math.sin(angle), y - distance * Math.cos(angle));
    }
    context.closePath();
}
