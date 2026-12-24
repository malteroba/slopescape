import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from './icons';

/** The button in the header of a card that closes it. */
export function cardCloseButton(doc: Document, onClose: () => void): HTMLButtonElement {
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'card-close';
    close.setAttribute('aria-label', 'Close');
    close.append(createIcon(doc, faXmark));
    close.addEventListener('click', onClose);
    return close;
}
