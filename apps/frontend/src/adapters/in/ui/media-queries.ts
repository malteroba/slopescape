/** The window sizes of `styles/media.css` that the code needs too, by the name they have there (`--phone`, …). */
export const MEDIA_QUERIES = {
    'phone': '(max-width: 699px), ((pointer: coarse) and (max-height: 499px))',
    'list-wide': '(min-width: 1200px)',
    'list-extra-wide': '(min-width: 1600px)',
} as const;
