import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';

/**
 * Icons Font Awesome Free lacks, drawn for SlopeScape (MIT like the code) in the same form: a 512 × 512 box, one filled
 * path. Plain shapes: a cable, a grip and a chair seen from the side.
 */
export const OWN_ICONS = {
    /** A chair hanging from its cable (Font Awesome's `person-ski-lift` is Pro only). */
    chairLift: {
        icon: [
            512,
            512,
            [],
            '',
            'M0 112L512 40L512 104L0 176Z' +
                'M200 84L272 74L272 240L200 240Z' +
                'M200 184L352 184Q424 184 424 256L424 456L352 456L352 256L200 256Z' +
                'M88 384L424 384L424 456L152 456Q88 456 88 392Z' +
                'M88 304L160 304L160 420L88 420Z',
        ],
    },
} satisfies Record<string, Pick<IconDefinition, 'icon'>>;
