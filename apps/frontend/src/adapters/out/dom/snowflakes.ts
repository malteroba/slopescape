import { faSnowflake } from '@fortawesome/free-solid-svg-icons';
import { MAX_SNOWFLAKES } from '@/domain/ski-areas/snow-reliability';
import { createIcon } from './icons';

/** The snow reliability as snowflakes, the missing ones pale; without a rating all are even paler and only decoration (`styles/snow-reliability.css`). */
export function snowflakes(doc: Document, count: number | undefined): HTMLElement {
    const element = doc.createElement('span');
    element.className = count === undefined ? 'snowflakes unknown' : 'snowflakes';
    if (count === undefined) element.setAttribute('aria-hidden', 'true');
    else {
        element.setAttribute('role', 'img');
        element.setAttribute('aria-label', `${count} of ${MAX_SNOWFLAKES} snowflakes`);
    }
    for (let i = 0; i < MAX_SNOWFLAKES; i++)
        element.append(createIcon(doc, faSnowflake, count === undefined || i < count ? 'snowflake' : 'snowflake missing'));
    return element;
}
