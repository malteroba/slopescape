import { faSnowflake } from '@fortawesome/free-solid-svg-icons';
import { MAX_SNOWFLAKES } from '@/domain/ski-areas/snow-reliability';
import { createIcon } from './icons';

/** The snow reliability as snowflakes, the missing ones pale (`styles/snow-reliability.css`). */
export function snowflakes(doc: Document, count: number): HTMLElement {
    const element = doc.createElement('span');
    element.className = 'snowflakes';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', `${count} of ${MAX_SNOWFLAKES} snowflakes`);
    for (let i = 0; i < MAX_SNOWFLAKES; i++) element.append(createIcon(doc, faSnowflake, i < count ? 'snowflake' : 'snowflake missing'));
    return element;
}
