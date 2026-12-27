// The Mera mark's shapes, on the app icon's 1024 square. The mark (MeraLogo) and the welcome film draw the same ones.
export const HEX_D = 'M512 170 L745 304 L745 720 L512 854 L279 720 L279 304 Z';
/** The background card grid: 150x110 cards on a 170 pitch, three rows. */
export const CARD_ROWS = [330, 465, 600] as const;
export const CARD_PITCH = 170;
/** Still grid: the three columns the static glyph has always drawn. */
export const STILL_CARD_COLUMNS = [320, 490, 660] as const;
export const SPOTLIGHT_D = 'M512 760 L450 485 L574 485 Z';
/** The cone's apex, at x 512. */
export const APEX_Y = 760;
export const DOT = { x: 512, y: 748, r: 16 } as const;
/** The part of the square the mark fills: the hexagon and its stroke. */
export const VB_X = 255;
export const VB_Y = 146;
export const VB_W = 514;
export const VB_H = 732;
export const VIEW_BOX = `${VB_X} ${VB_Y} ${VB_W} ${VB_H}`;
/** How far below the view's centre the cone apex (512, 760) sits, as a
 *  fraction of the view's size. `meet` centres the glyph horizontally, which
 *  puts x=512 at exactly the centre of a square view, so only y is off. */
export const APEX_BELOW_CENTRE = (APEX_Y - VB_Y) / VB_H - 0.5;
