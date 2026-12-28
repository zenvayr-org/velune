/**
 * Supplied VÉLUNE artwork, hosted on Cloudinary (uploaded 2026-12-28).
 * Originals live locally in design/velune/assets/; the GitHub snapshot
 * route is UTF-8 only, so binary artwork is served from Cloudinary,
 * matching the ZENVAYR workflow. Transformations below are Cloudinary
 * delivery transforms of the same supplied artwork (verified 200).
 *
 * Editorial imagery always comes from the clean runway artwork
 * (velune/runway, 1585x992, model centred around x=800). The reference
 * image is a UI screenshot: it is used ONLY for tight garment-thumbnail
 * crops (see referenceCrop in mock-data.ts), never as photography.
 */
const cloudinary = (transform: string, name: string) =>
  `https://res.cloudinary.com/d0kojcth/image/upload/${transform}/velune/${name}.png`;

/** Explicit crop of the runway artwork, then resized for delivery. */
const runwayCrop = (x: number, y: number, w: number, h: number, outW = 900) =>
  cloudinary(
    `c_crop,x_${x},y_${y},w_${w},h_${h}/w_${outW},f_auto,q_auto`,
    "runway",
  );

export const RUNWAY_IMAGE = cloudinary("f_auto,q_auto", "runway");
export const REFERENCE_IMAGE = cloudinary("f_auto,q_auto", "reference");

/** Wide cinematic crop for the homepage hero. */
export const RUNWAY_HERO = cloudinary("w_1920,c_limit,f_auto,q_auto", "runway");

/**
 * Portrait editorial crops of the runway artwork (3:4). Every crop keeps
 * the model/garment clearly in frame; offsets vary the composition so
 * neighbouring cards never repeat the same image.
 */
/** Full figure centred, architecture either side. */
export const RUNWAY_PORTRAIT = runwayCrop(430, 0, 744, 992);
/** Closer torso crop — blazer, tote and face fill the frame. */
export const RUNWAY_PORTRAIT_CLOSE = runwayCrop(545, 30, 540, 720);
/** Model right of centre, halo sweeping in from the left. */
export const RUNWAY_PORTRAIT_LEFT = runwayCrop(300, 0, 744, 992);
/** Model left of centre, metallic ribbon behind. */
export const RUNWAY_PORTRAIT_RIGHT = runwayCrop(560, 0, 744, 992);
/** Tight upper-body crop for icon/editorial cards. */
export const RUNWAY_PORTRAIT_TIGHT = runwayCrop(590, 40, 465, 620);

/**
 * CSS filters that recolour the scarlet tailoring into the preset
 * colourways. Shared by Shop the Look, product imagery and bag
 * thumbnails so a Midnight/Plum variant never shows as scarlet.
 */
export const COLOURWAY_FILTERS: Record<string, string> = {
  scarlet: "none",
  midnight: "hue-rotate(215deg) saturate(0.55) brightness(0.72)",
  plum: "hue-rotate(-38deg) saturate(0.8) brightness(0.82)",
  navy: "hue-rotate(215deg) saturate(0.55) brightness(0.72)",
  burgundy: "hue-rotate(-18deg) saturate(0.78) brightness(0.9)",
};

export const colourwayFilter = (color: string | undefined) =>
  color ? COLOURWAY_FILTERS[color.toLowerCase()] : undefined;
