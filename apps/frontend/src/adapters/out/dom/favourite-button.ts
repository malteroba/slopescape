import { faStar } from '@fortawesome/free-solid-svg-icons';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';
import { createIcon } from './icons';

/** The star that makes a ski area a favourite (FR-FAV-002): an outline, filled for a favourite (`styles/favourites.css`). */
export function favouriteButton(doc: Document, onToggle: () => void): HTMLButtonElement {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'favourite-button';
    button.append(createIcon(doc, faStar));
    button.addEventListener('click', (event) => {
        // the row of a list opens its ski area
        event.stopPropagation();
        onToggle();
    });
    return button;
}

export function setFavourite(button: HTMLButtonElement, name: string, isFavourite: boolean): void {
    button.setAttribute('aria-pressed', String(isFavourite));
    button.setAttribute('aria-label', `Favourite: ${name}`);
    button.title = isFavourite ? 'Remove from favourites' : 'Add to favourites';
}

/** Explains the favourites where they are listed, as long as there are none (FR-FAV-006); `elsewhere` names the other place that lists them. */
export function favouritesPlaceholder(doc: Document, elsewhere: 'menu' | 'search'): HTMLElement {
    const text = doc.createElement('p');
    text.className = 'favourites-placeholder';
    const title = doc.createElement('strong');
    title.textContent = 'No favourites yet';
    const star = createIcon(doc, faStar);
    text.append(
        title,
        'Mark a ski area with the star ',
        star,
        ` on its card or in the list of ski areas. You then find it here and in the ${elsewhere}.`
    );
    return text;
}

/** The star of a card, which shows one ski area after the other; kept up to date wherever the favourites are changed. */
export class DomFavouriteStar {
    readonly element: HTMLButtonElement;
    private area: FavouriteSkiArea | undefined;

    constructor(
        doc: Document,
        private readonly favourites: Pick<FavouriteSkiAreas, 'has' | 'toggle' | 'onChange'>
    ) {
        this.element = favouriteButton(doc, () => {
            if (this.area) favourites.toggle(this.area);
        });
        favourites.onChange(() => this.update());
    }

    showSkiArea(area: FavouriteSkiArea | undefined): void {
        this.area = area;
        this.update();
    }

    private update(): void {
        if (this.area) setFavourite(this.element, this.area.name, this.favourites.has(this.area.id));
    }
}
