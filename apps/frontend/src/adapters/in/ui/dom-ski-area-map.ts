import {
    Canvas,
    CircleMarker,
    DivIcon,
    LatLngBounds,
    LayerGroup,
    Map as LeafletMap,
    Marker,
    Polyline,
    TileLayer,
    Tooltip,
    control,
} from 'leaflet';
import type { SkiAreaMap } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { SmoothZoom } from '@/adapters/in/ui/smooth-zoom';
import type { BBox, GeoPoint } from '@/domain/shared/geo';
import type { SkiAreaListEntry } from '@/domain/ski-areas/ski-area-list';
import {
    FIRST_MAP_EXTENT,
    areasToName,
    densestPart,
    dotScale,
    extentOf,
    isLargeArea,
    nearestPoint,
    placeLabels,
} from '@/domain/ski-areas/ski-area-map';
import 'leaflet/dist/leaflet.css';

export interface DomSkiAreaMapOptions {
    /** With `{z}`, `{x}` and `{y}`. */
    tileUrl: string;
    /** Country borders; the map does not wait for them and does without them if they fail. */
    borders: Promise<readonly (readonly GeoPoint[])[]>;
    reducedMotion: () => boolean;
    /** The user has chosen a ski area, or the empty map (`undefined`). */
    onSelect: (id: string | undefined) => void;
}

/** Required by EOX for its Terrain Light tiles, in this place and with these links. */
const link = (href: string, text: string): string => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const ATTRIBUTION = [
    `${link('https://maps.eox.at', 'Terrain Light')} { Data © ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors and ${link('https://maps.eox.at/#data', 'others')}, Rendering © ${link('https://eox.at', 'EOX')} }`,
    `Ski areas: ${link('https://openskimap.org', 'OpenSkiMap.org')}`,
].join(' | ');

/** Highest zoom of the tiles (`TERRAIN_LIGHT` in the backend); the map enlarges them for one more level. */
const TILE_MAX_ZOOM = 9;
/** An overview of the region (a phone shows about 40 km in the Alps); the 3D view has the details. */
const MAX_ZOOM = 10;
/** Zoomed out, the map shows about a continent: on phones by this zoom, on wide screens at most this share of the world. */
const MIN_ZOOM = 3.75;
const MAX_WORLD_SHARE = 1 / 3;
/** Fitting a single ski area still shows its surroundings. */
const FIT_MAX_ZOOM = 9;
/** On narrow screens the first view shows a part of the Alps rather than a crowd of dots. */
const FIRST_MIN_ZOOM = 6;
const FIT_PADDING: [number, number] = [32, 48];
const MAX_LATITUDE = 75;
const TILE_SIZE = 256;

/** Quiet, but still told from roads and rivers by its dashes. */
const BORDER_LINE = { weight: 1.25, opacity: 0.6, dashArray: '6 3' };
/** Between the images (200) and the dots (400). */
const BORDER_PANE = { name: 'borders', zIndex: '300' };

const DOT_RADIUS = { small: 3.5, large: 6, selected: 8 };
/** How far from a dot a click or tap still selects it. */
const HIT_DISTANCE = { mouse: 10, touch: 24 };
/** Size of the labels in pixels, to place them before they exist (`.map-label` in `ski-area-map.css`). */
const LABEL = { height: 26, offset: 10, padding: 22, charWidth: 6.4, maxWidth: 190 };
/** Labels are placed this far beyond the edges (share of the map's size), so they are there when the map is moved. */
const LABEL_MARGIN = 0.3;

/**
 * The map of ski areas (FR-SEARCH-017, ADR-0039), drawn by Leaflet: a dot for every ski area, and the names of as many
 * as fit, the largest first. This module and Leaflet are loaded when the map is first shown.
 */
export class DomSkiAreaMap implements SkiAreaMap {
    private readonly map: LeafletMap;
    private readonly dots = new LayerGroup();
    private readonly dotsById = new Map<string, CircleMarker>();
    private readonly labels = new Map<string, Marker>();
    private borders: Polyline | undefined;
    private readonly tooltip = new Tooltip({ className: 'map-tooltip', direction: 'top', offset: [0, -6] });
    /** The largest first. */
    private entries: readonly SkiAreaListEntry[] = [];
    private selectedId: string | undefined;
    private dotScale: number;
    /** Height of the search field and the tabs over the map, width of details or filters over it. */
    private covered = { top: 0, left: 0 };

    constructor(
        private readonly container: HTMLElement,
        private readonly options: DomSkiAreaMapOptions
    ) {
        focusWithoutScrolling(container);
        this.map = new LeafletMap(container, {
            renderer: new Canvas({ padding: 0.3 }),
            // stops where the fingers or the wheel stop
            zoomSnap: 0,
            maxZoom: MAX_ZOOM,
            bounceAtZoomLimits: false,
            maxBounds: [
                [-MAX_LATITUDE, -180],
                [MAX_LATITUDE, 180],
            ],
            maxBoundsViscosity: 1,
            zoomControl: false,
        });
        const { defaultView } = container.ownerDocument;
        if (defaultView) new SmoothZoom(this.map, defaultView);
        // stays at the lower right, as EOX asks for
        this.map.attributionControl.setPrefix(false);
        // at the right above the attribution, where neither details nor filters cover it
        control.zoom({ position: 'bottomright' }).addTo(this.map);
        // sharp screens get the tiles of the next zoom level at half their size
        const sharp = (defaultView?.devicePixelRatio ?? 1) > 1;
        const tileSize = sharp ? TILE_SIZE / 2 : TILE_SIZE;
        const tiles = new TileLayer(options.tileUrl, {
            attribution: ATTRIBUTION,
            noWrap: true,
            // on touch screens Leaflet would otherwise wait for the end of the gesture
            updateWhenIdle: false,
            maxZoom: MAX_ZOOM,
            ...(sharp ? { tileSize, zoomOffset: 1, maxNativeZoom: TILE_MAX_ZOOM - 1 } : { maxNativeZoom: TILE_MAX_ZOOM }),
        });
        // tiles overlap by a pixel: between two zoom levels there would be fine lines between them
        tiles.on('tileloadstart', ({ tile }) => Object.assign(tile.style, { width: `${tileSize + 1}px`, height: `${tileSize + 1}px` }));
        tiles.addTo(this.map);
        this.dots.addTo(this.map);
        void this.showBorders();
        this.updateMinZoom();
        const first = toBounds(FIRST_MAP_EXTENT);
        this.map.setView(first.getCenter(), Math.max(FIRST_MIN_ZOOM, this.map.getBoundsZoom(first)), { animate: false });
        this.dotScale = dotScale(this.map.getZoom());

        // Leaflet only follows the window, but the menu changes the width too; hidden, there is nothing to measure
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(() => container.clientWidth > 0 && this.resize()).observe(container);
        }

        this.map.on('moveend', () => this.renderLabels());
        this.map.on('zoomend', () => this.scaleDots());
        this.map.on('resize', () => this.updateMinZoom());
        this.map.on('click', ({ containerPoint, originalEvent }) =>
            options.onSelect(this.entryAt(containerPoint, HIT_DISTANCE[isTouch(originalEvent) ? 'touch' : 'mouse'])?.area.id)
        );
        if (defaultView?.matchMedia('(hover: hover)').matches) this.showNamesOnHover();
        // the canvas takes its colours from the theme
        new MutationObserver(() => {
            this.renderDots();
            this.borders?.setStyle({ color: this.borderColor });
        }).observe(container.ownerDocument.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme'],
        });
    }

    showEntries(entries: readonly SkiAreaListEntry[]): void {
        this.entries = entries.toSorted((a, b) => (b.figures.runs ?? 0) - (a.figures.runs ?? 0));
        this.renderDots();
        this.renderLabels();
    }

    select(id: string | undefined): void {
        if (id === this.selectedId) return;
        const previous = this.selectedId;
        this.selectedId = id;
        for (const entry of this.entries) {
            if (entry.area.id === previous || entry.area.id === id) this.styleDot(entry);
        }
        if (id !== undefined) this.dotsById.get(id)?.bringToFront();
        this.renderLabels();
    }

    get anyVisible(): boolean {
        const { x, y } = this.map.getSize();
        const bounds = new LatLngBounds(
            this.map.containerPointToLatLng([this.covered.left, y]),
            this.map.containerPointToLatLng([x, this.covered.top])
        );
        return this.entries.some(({ area }) => bounds.contains(toLatLng(area.location)));
    }

    fitEntries(): void {
        // results on several continents do not fit: then where most of them are
        const { x, y } = this.map.getSize();
        const zoom = this.map.getMinZoom();
        const points = this.entries.map(({ area: { location } }) => {
            const position = this.map.project(toLatLng(location), zoom);
            return { x: position.x, y: position.y, location };
        });
        const part = densestPart(points, x - this.covered.left - 2 * FIT_PADDING[0], y - this.covered.top - 2 * FIT_PADDING[1]);
        const extent = extentOf(part.map(({ location }) => location));
        if (extent) this.fit(extent, !this.options.reducedMotion());
    }

    /**
     * The middle of the shown part stays in the middle of the part below `top`; details and filters come and go, so the map
     * does not move for them.
     */
    setCovered(covered: { top: number; left: number }): void {
        const { top } = this.covered;
        this.covered = covered;
        if (covered.top !== top) this.map.panBy([0, (top - covered.top) / 2], { animate: false });
    }

    reveal(id: string, coveredBottom: number): void {
        const entry = this.entries.find(({ area }) => area.id === id);
        if (!entry) return;
        const side = this.labelWidth(entry) / 2 + 8;
        this.map.panInside(toLatLng(entry.area.location), {
            paddingTopLeft: [this.covered.left + side, this.covered.top + LABEL.height + LABEL.offset + 8],
            paddingBottomRight: [side, coveredBottom + 24],
            animate: !this.options.reducedMotion(),
        });
    }

    resize(): void {
        this.map.invalidateSize({ animate: false, pan: false });
    }

    private fit(extent: BBox, animate: boolean): void {
        this.map.fitBounds(toBounds(extent), {
            paddingTopLeft: [FIT_PADDING[0] + this.covered.left, FIT_PADDING[1] + this.covered.top],
            paddingBottomRight: [FIT_PADDING[0], FIT_PADDING[1]],
            maxZoom: FIT_MAX_ZOOM,
            animate,
        });
    }

    /** About a continent, and never beyond the upper and lower edge of the world. */
    private updateMinZoom(): void {
        const { x, y } = this.map.getSize();
        this.map.setMinZoom(Math.max(MIN_ZOOM, Math.log2(Math.max(x / MAX_WORLD_SHARE, y) / TILE_SIZE)));
    }

    private async showBorders(): Promise<void> {
        try {
            const lines = await this.options.borders;
            const { name, zIndex } = BORDER_PANE;
            const pane = this.map.createPane(name);
            pane.style.zIndex = zIndex;
            // clicks and the pointer are for the map
            pane.style.pointerEvents = 'none';
            this.borders = new Polyline(
                lines.map((line) => line.map(toLatLng)),
                { ...BORDER_LINE, color: this.borderColor, interactive: false, renderer: new Canvas({ pane: name, padding: 0.3 }) }
            ).addTo(this.map);
        } catch (error) {
            console.error(error);
        }
    }

    private get borderColor(): string {
        return getComputedStyle(this.container).getPropertyValue('--map-border').trim() || 'gray';
    }

    private scaleDots(): void {
        const scale = dotScale(this.map.getZoom());
        if (scale === this.dotScale) return;
        this.dotScale = scale;
        for (const entry of this.entries) this.dotsById.get(entry.area.id)?.setRadius(this.dotRadius(entry));
    }

    private dotRadius(entry: SkiAreaListEntry): number {
        if (entry.area.id === this.selectedId) return DOT_RADIUS.selected;
        return this.dotScale * (isLargeArea(entry) ? DOT_RADIUS.large : DOT_RADIUS.small);
    }

    private renderDots(): void {
        this.dots.clearLayers();
        this.dotsById.clear();
        // the largest last, so they lie on top
        for (const entry of this.entries.toReversed()) {
            const { area } = entry;
            // the map finds the dot below the pointer itself, as they are too small to hit
            const dot = new CircleMarker(toLatLng(area.location), { interactive: false });
            this.dotsById.set(area.id, dot);
            this.styleDot(entry);
            this.dots.addLayer(dot);
        }
        if (this.selectedId !== undefined) this.dotsById.get(this.selectedId)?.bringToFront();
    }

    private styleDot(entry: SkiAreaListEntry): void {
        const isSelected = entry.area.id === this.selectedId;
        const dot = this.dotsById.get(entry.area.id);
        const style = getComputedStyle(this.container);
        dot?.setRadius(this.dotRadius(entry));
        dot?.setStyle({
            color: style.getPropertyValue('--map-dot-outline').trim() || 'white',
            fillColor: style.getPropertyValue('--map-dot').trim() || 'black',
            weight: isSelected ? 2.5 : 1.25,
            fillOpacity: 1,
        });
    }

    private renderLabels(): void {
        const zoom = this.map.getZoom();
        const shown = this.map.getBounds().pad(LABEL_MARGIN);
        const selected = this.entries.find(({ area }) => area.id === this.selectedId);
        const named = areasToName(this.entries.filter(({ area }) => shown.contains(toLatLng(area.location))));
        const candidates = [...(selected ? [selected] : []), ...named.filter((entry) => entry !== selected)].map((entry) => {
            const { x, y } = this.map.project(toLatLng(entry.area.location), zoom);
            return {
                entry,
                x,
                y: y - LABEL.offset,
                width: this.labelWidth(entry),
                height: LABEL.height,
            };
        });
        const placed = new Map(placeLabels(candidates).map(({ entry }) => [entry.area.id, entry]));
        // labels that stay keep their element, and with it the focus
        for (const [id, label] of this.labels) {
            if (placed.has(id)) continue;
            label.remove();
            this.labels.delete(id);
        }
        for (const [id, entry] of placed) {
            let label = this.labels.get(id);
            if (!label) {
                label = this.createLabel(entry).addTo(this.map);
                this.labels.set(id, label);
            }
            label.getElement()?.classList.toggle('selected', id === this.selectedId);
            label.setZIndexOffset(id === this.selectedId ? 100_000 : 0);
        }
        this.tooltip.remove();
    }

    private labelWidth(entry: SkiAreaListEntry): number {
        return Math.min(LABEL.maxWidth, LABEL.padding + entry.area.name.length * LABEL.charWidth);
    }

    private createLabel(entry: SkiAreaListEntry): Marker {
        const { id, name, location } = entry.area;
        const label = new Marker(toLatLng(location), {
            icon: new DivIcon({ className: 'map-label', html: this.labelContent(entry), iconSize: undefined }),
            title: name,
            alt: name,
        });
        label.on('add', () => label.getElement()?.setAttribute('aria-label', name));
        label.on('click', () => this.options.onSelect(id));
        label.on('keydown', ({ originalEvent }) => {
            if (originalEvent.key !== 'Enter' && originalEvent.key !== ' ') return;
            originalEvent.preventDefault();
            this.options.onSelect(id);
        });
        return label;
    }

    private labelContent(entry: SkiAreaListEntry): HTMLElement {
        const doc = this.container.ownerDocument;
        const content = doc.createElement('span');
        const name = doc.createElement('b');
        name.textContent = entry.area.name;
        content.append(name);
        return content;
    }

    private entryAt(position: { x: number; y: number }, maxDistance: number): SkiAreaListEntry | undefined {
        const points = this.entries.map((entry) => {
            const { x, y } = this.map.latLngToContainerPoint(toLatLng(entry.area.location));
            return { entry, x, y };
        });
        return nearestPoint(points, position, maxDistance)?.entry;
    }

    private showNamesOnHover(): void {
        this.map.on('mousemove', ({ containerPoint, originalEvent }) => {
            const isOnMap = !(originalEvent.target as Element).closest('.map-label, .leaflet-control');
            const entry = isOnMap ? this.entryAt(containerPoint, HIT_DISTANCE.mouse) : undefined;
            this.container.classList.toggle('over-dot', entry !== undefined);
            if (!entry || this.labels.has(entry.area.id)) this.tooltip.remove();
            else this.tooltip.setLatLng(toLatLng(entry.area.location)).setContent(this.labelContent(entry)).addTo(this.map);
        });
        this.map.on('mouseout', () => this.tooltip.remove());
    }
}

const toBounds = ({ minLon, minLat, maxLon, maxLat }: BBox): LatLngBounds => new LatLngBounds([minLat, minLon], [maxLat, maxLon]);
const toLatLng = ({ lon, lat }: GeoPoint): [lat: number, lon: number] => [lat, lon];

/** Clicks are pointer events in current browsers. */
const isTouch = (event: MouseEvent): boolean => 'pointerType' in event && event.pointerType === 'touch';

/**
 * Leaflet focuses the map on every press. While the on-screen keyboard is open, Firefox for Android then scrolls to the map,
 * which is taller than the free part of the screen: search field and tabs would leave the screen until the keyboard closes.
 */
function focusWithoutScrolling(container: HTMLElement): void {
    container.focus = (options) => HTMLElement.prototype.focus.call(container, { ...options, preventScroll: true });
}
