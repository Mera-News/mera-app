import { ContentPlate, GLASS_EDGE } from '@/components/custom/GlassSurface';

/** Always true; both card bases still read it. Cards are an opaque `surface` plate with a hairline. */
export const CARDS_USE_GLASS = true;

/** Hairline edge for a card. */
export const GLASS_CARD_EDGE = GLASS_EDGE;

/** Absolute-fill background for a card: the opaque surface fill (see `ContentPlate`). */
export const CardGlassPlate = ContentPlate;

export default CardGlassPlate;
