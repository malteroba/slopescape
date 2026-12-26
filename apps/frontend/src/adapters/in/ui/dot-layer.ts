import { CanvasLayer, type MapView, toZoom0 } from '@/adapters/in/ui/canvas-layer';
import type { GeoPoint } from '@/domain/shared/geo';
import { dotScale } from '@/domain/ski-areas/ski-area-map';

export interface Dot {
    readonly location: GeoPoint;
    readonly size: 'small' | 'large' | 'selected';
}

export interface DotColors {
    readonly fill: string;
    readonly outline: string;
}

const RADIUS = { small: 3.5, large: 6, selected: 8 };
const OUTLINE = { small: 1.25, large: 1.25, selected: 2.5 };

/** The dots of the ski areas. */
export class DotLayer extends CanvasLayer {
    private dots: readonly { readonly x: number; readonly y: number; readonly size: Dot['size'] }[] = [];
    private colors: DotColors;

    constructor(pane: string, colors: DotColors) {
        super(pane);
        this.colors = colors;
    }

    /** The last ones lie on top. */
    show(dots: readonly Dot[]): void {
        this.dots = dots.map(({ location, size }) => ({ ...toZoom0(location), size }));
        this.redraw();
    }

    setColors(colors: DotColors): void {
        this.colors = colors;
        this.redraw();
    }

    protected override paint(context: CanvasRenderingContext2D, view: MapView): void {
        const scale = dotScale(Math.log2(view.scale));
        const margin = RADIUS.selected + OUTLINE.selected;
        context.fillStyle = this.colors.fill;
        context.strokeStyle = this.colors.outline;
        for (const dot of this.dots) {
            const x = dot.x * view.scale + view.x;
            const y = dot.y * view.scale + view.y;
            if (x < -margin || y < -margin || x > view.width + margin || y > view.height + margin) continue;
            context.beginPath();
            context.arc(x, y, RADIUS[dot.size] * (dot.size === 'selected' ? 1 : scale), 0, 2 * Math.PI);
            context.lineWidth = OUTLINE[dot.size];
            context.fill();
            context.stroke();
        }
    }
}
