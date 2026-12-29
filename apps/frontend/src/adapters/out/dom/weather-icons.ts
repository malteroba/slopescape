import type { Sky } from '@/domain/ski-areas/weather';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CLOUD = 'M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.8 9.1 5 5 0 0 1 18 19z';
const RAYS = 8;

/** The weather of a day as a small picture in several colours (styles in `weather.css`), which Font Awesome does not have. */
export function weatherIcon(doc: Document, sky: Sky): SVGSVGElement {
    const create = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] => {
        const element = doc.createElementNS(SVG_NS, tag);
        for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
        return element;
    };
    const sun = (x: number, y: number, radius: number): SVGElement[] => {
        const rays = Array.from({ length: RAYS }, (_, i) => {
            const [cos, sin] = [Math.cos((i * 2 * Math.PI) / RAYS), Math.sin((i * 2 * Math.PI) / RAYS)];
            const at = (r: number): string => `${(x + cos * r).toFixed(2)} ${(y + sin * r).toFixed(2)}`;
            return `M${at(radius + 2.4)}L${at(radius + 4)}`;
        });
        return [create('circle', { class: 'sun', cx: x, cy: y, r: radius }), create('path', { class: 'sun-rays', d: rays.join('') })];
    };
    const cloud = (x: number, y: number): SVGElement => create('path', { class: 'cloud', d: CLOUD, transform: `translate(${x} ${y})` });
    const flake = (cx: number, cy: number): SVGElement => create('circle', { class: 'flake', cx, cy, r: 1.6 });
    const drop = (x: number, y: number): SVGElement => create('path', { class: 'drop', d: `M${x + 0.8} ${y - 1.8}L${x - 0.8} ${y + 1.8}` });
    const parts: Record<Sky, () => SVGElement[]> = {
        'sunny': () => sun(14, 12, 5),
        'partly cloudy': () => [...sun(18, 8, 4), cloud(1, 3)],
        'cloudy': () => [cloud(1.5, 0)],
        'rain': () => [cloud(1.5, -3), drop(8.5, 19.8), drop(14, 21.2), drop(19.5, 19.8)],
        'snow': () => [cloud(1.5, -3), flake(8.5, 19.5), flake(14, 21.8), flake(19.5, 19.5)],
        'rain and snow': () => [cloud(1.5, -3), drop(8.5, 19.8), flake(14, 21.8), drop(19.5, 19.8)],
    };
    const svg = create('svg', { 'class': 'weather-icon', 'viewBox': '0 0 28 24', 'role': 'img', 'aria-label': sky });
    svg.append(...parts[sky]());
    return svg;
}
