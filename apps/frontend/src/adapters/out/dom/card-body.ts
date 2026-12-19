/**
 * The part of a card below its header: it scrolls inside the card when the card is longer than the room it has, while
 * the header stays in place (see `.card-body` in `styles/cards.css`).
 */
export function cardBody(doc: Document, ...children: Node[]): HTMLElement {
    const body = doc.createElement('div');
    body.className = 'card-body';
    body.append(...children);
    return body;
}
