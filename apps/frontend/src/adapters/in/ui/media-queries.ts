/** The window sizes of `styles/media.css` that the code needs too, by the name they have there (`--phone`, …). */
export const MEDIA_QUERIES = {
    'phone': '(max-width: 699px), ((pointer: coarse) and (max-height: 499px))',
    'menu-beside': '(min-width: 1600px) and ((min-height: 500px) or (pointer: fine))',
    'list-wide': '(min-width: 1200px)',
    'list-compact': '(max-width: 768px), ((pointer: coarse) and (max-width: 1199px))',
} as const;
