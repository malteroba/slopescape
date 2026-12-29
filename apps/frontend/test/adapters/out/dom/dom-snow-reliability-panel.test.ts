// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BETA_NOTE } from '@/adapters/out/dom/beta-tag';
import { DomSnowReliabilityPanel, NO_RATING, NO_SEASON, NO_USUAL, SEASON_FAILED } from '@/adapters/out/dom/dom-snow-reliability-panel';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

const SEASON: SnowSeason = {
    startsOn: '2026-11-01',
    usual: {
        depths: Array.from({ length: 181 }, () => ({ lowCm: 10, medianCm: 20, highCm: 40 })),
        firstWinter: '2016/17',
        lastWinter: '2025/26',
    },
    currentCm: [25],
    station: 'Obertauern',
    elevationM: 1772,
    distanceKm: 0.7,
    provider: { name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/' },
};
const rated = (id: string, snowDaysPercent = 73): Pick<SkiArea, 'id' | 'snowReliability'> => ({ id, snowReliability: { snowDaysPercent } });

describe('DomSnowReliabilityPanel (FR-SNOW-001 to 005)', () => {
    let loadSeason: (id: string) => Promise<SnowSeason | undefined>;
    let panel: DomSnowReliabilityPanel;

    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
    const query = <T extends HTMLElement = HTMLElement>(selector: string): T => panel.element.querySelector<T>(selector)!;
    const toggle = (): HTMLButtonElement => query<HTMLButtonElement>('.snow-season-toggle');
    const details = (): HTMLElement => query('.snow-season-details');

    beforeEach(() => {
        loadSeason = vi.fn(async () => SEASON);
        panel = new DomSnowReliabilityPanel(document, { loadSeason: (id) => loadSeason(id) });
    });

    it('shows the rating with its reason', () => {
        panel.showSkiArea(rated('a'));
        expect(panel.element.hidden).toBe(false);
        expect(query('h3').textContent).toBe(`Snow reliabilityBeta${BETA_NOTE}natural snow`);
        expect(query('.snowflakes').getAttribute('aria-label')).toBe('3 of 5 snowflakes');
        expect(query('.snow-rating').textContent).toBe('Medium');
        expect(query('p').textContent).toBe(
            'From December to March, at least 70 % of the runs have 30 cm of snow or more on about 7 of 10 days.'
        );
        panel.setUnits('imperial');
        expect(query('p').textContent).toContain('12 in of snow');
    });

    it('says so without a rating and offers no season then (FR-SNOW-003)', () => {
        expect(panel.element.hidden).toBe(true);
        toggle().click();
        panel.showSkiArea({ id: 'a' });
        expect(panel.element.hidden).toBe(false);
        expect(query('p').textContent).toBe(NO_RATING);
        expect(query('.snowflakes')).toBeNull();
        expect([toggle().hidden, details().hidden]).toEqual([true, true]);
        expect(loadSeason).not.toHaveBeenCalled();

        panel.showSkiArea(rated('b'));
        expect([toggle().hidden, details().hidden]).toEqual([false, false]);
        panel.showSkiArea(undefined);
        expect(panel.element.hidden).toBe(true);
    });

    it('loads the season once it is opened, and names the station and the source', async () => {
        panel.showSkiArea(rated('a'));
        expect(details().hidden).toBe(true);
        expect(loadSeason).not.toHaveBeenCalled();

        toggle().click();
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(details().getAttribute('aria-busy')).toBe('true');
        await settle();
        expect(details().getAttribute('aria-busy')).toBe('false');
        expect(query('.snow-season-reading').textContent).toBe('1 Nov: 25 cm, usually 20 cm');
        expect([...details().querySelectorAll('.snow-note')].map(({ textContent }) => textContent)).toEqual([
            'Obertauern at 1,772 m, 1 km',
            'Usual: winters 2016/17 to 2025/26 · GeoSphere Austria',
        ]);
        expect(query<HTMLAnchorElement>('.snow-note a').href).toBe('https://data.hub.geosphere.at/');

        toggle().click();
        toggle().click();
        expect(loadSeason).toHaveBeenCalledExactlyOnceWith('a');
    });

    it('stays open for the next ski area and drops an answer for the former one', async () => {
        const answers = new Map<string, (season: SnowSeason) => void>();
        loadSeason = (id) => new Promise((resolve) => void answers.set(id, resolve));
        panel.showSkiArea(rated('a'));
        toggle().click();
        panel.showSkiArea(rated('b'));
        answers.get('a')!({ ...SEASON, station: 'A' });
        await settle();
        expect(details().getAttribute('aria-busy')).toBe('true');
        answers.get('b')!({ ...SEASON, station: 'B' });
        await settle();
        expect(query('.snow-note').textContent).toContain('B at');
    });

    it('names the station of the past winters if it is another one, and says so without any', async () => {
        const substitute = {
            station: 'Tauplitz',
            elevationM: 1600,
            distanceKm: 12,
            provider: { name: 'Other', url: 'https://other.example/' },
        };
        const { usual, ...alone } = SEASON;
        loadSeason = async (id) => (id === 'a' ? { ...SEASON, usual: { ...usual!, substitute } } : alone);
        const past = (): string => [...details().querySelectorAll('.snow-note')].at(-1)!.textContent;
        panel.showSkiArea(rated('a'));
        toggle().click();
        await settle();
        expect(past()).toBe('Usual: winters 2016/17 to 2025/26 from Tauplitz at 1,600 m, 12 km · GeoSphere Austria · Other');
        panel.showSkiArea(rated('b'));
        await settle();
        expect(past()).toBe(`${NO_USUAL} · GeoSphere Austria`);
    });

    it('says so when there is no station', async () => {
        loadSeason = async () => undefined;
        panel.showSkiArea(rated('a'));
        toggle().click();
        await settle();
        expect(details().textContent).toBe(NO_SEASON);
    });

    it('offers to try again after a failure', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        loadSeason = async () => Promise.reject(new Error('offline'));
        panel.showSkiArea(rated('a'));
        toggle().click();
        await settle();
        expect(details().textContent).toContain(SEASON_FAILED);
        expect(warn).toHaveBeenCalledOnce();

        loadSeason = async () => SEASON;
        details().querySelector('button')!.click();
        await settle();
        expect(query('.snow-season')).not.toBeNull();
        warn.mockRestore();
    });
});
