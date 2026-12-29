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
const runwayCrop = (x: number, y: number, w: number, h: number, outW = 1400) =>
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
/** Lower-body crop — wide-leg trousers and pointed heels. */
export const RUNWAY_LOWER = runwayCrop(560, 430, 465, 562);
/** Feet/heels crop for footwear cards. */
export const RUNWAY_FEET = runwayCrop(600, 640, 420, 352);
/** Hand + mini tote detail crop for accessories. */
export const RUNWAY_TOTE = runwayCrop(520, 380, 480, 612);
/** Architecture/halo crop with model at the edge, for outerwear/editorial variety. */
export const RUNWAY_HALO = runwayCrop(180, 0, 744, 992);
/** Halo architecture, model only at the right edge — collection variety. */
export const RUNWAY_HALO_LEFT = runwayCrop(0, 0, 744, 992);
/** Metallic ribbon architecture, model only at the left edge. */
export const RUNWAY_RIBBON = runwayCrop(841, 0, 744, 992);
/**
 * Garment-detail crops with no face in frame (Step 3 polish). Used for
 * menswear/unisex cards so the women's runway model is not presented as
 * menswear photography, and to vary the catalog grid.
 */
export const RUNWAY_TORSO_DETAIL = runwayCrop(620, 190, 390, 520);
export const RUNWAY_BLAZER_DETAIL = runwayCrop(640, 200, 360, 480);
export const RUNWAY_TROUSERS_DETAIL = runwayCrop(660, 420, 340, 453);
/**
 * Tight shoe crops (Step 3 imagery fix, visually verified against the
 * local artwork). The supplied art only shows the pointed toe of each
 * shoe under the wide-leg hem (right toe ≈ x895–976, y861–887; left
 * toe ≈ x686–743, y863–883), so these crops sit low on the hem/floor
 * line to make the shoe the subject instead of the trousers.
 */
export const RUNWAY_SHOE_RIGHT = runwayCrop(855, 805, 165, 187);
export const RUNWAY_SHOE_LEFT = runwayCrop(640, 800, 140, 187);
/** Both hems and both shoe toes, portrait so card cover-crop keeps them. */
export const RUNWAY_SHOES_BOTH = runwayCrop(620, 459, 400, 533);
/** Landscape evening-tailoring crop, model centred (collection card). */
export const RUNWAY_EVENING = runwayCrop(520, 60, 640, 400);
/** Tight mini-tote crops: bag fills the frame (Step 3 polish). */
export const RUNWAY_BAG_CLOSE = runwayCrop(560, 480, 240, 320);
export const RUNWAY_BAG_TIGHT = runwayCrop(590, 510, 170, 227);

/**
 * AI-generated demo footwear product imagery (2026-12-28). The supplied
 * runway artwork only shows a shoe toe under the trouser hem, so dedicated
 * full-shoe images were generated in the VÉLUNE blush/ivory palette,
 * inspected, and uploaded to Cloudinary as velune/footwear-<colour>.
 * Originals live locally in design/generated-footwear/.
 */
const footwearImage = (colour: string) =>
  `https://res.cloudinary.com/d0kojcth/image/upload/w_1200,f_auto,q_auto/velune/footwear-${colour}.webp`;
export const FOOTWEAR_BLACK = footwearImage("black");
export const FOOTWEAR_BURGUNDY = footwearImage("burgundy");
export const FOOTWEAR_SCARLET = footwearImage("scarlet");
export const FOOTWEAR_MIDNIGHT = footwearImage("midnight");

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
  black: "grayscale(0.92) brightness(0.52) contrast(1.12)",
  noir: "grayscale(0.92) brightness(0.52) contrast(1.12)",
};

export const colourwayFilter = (color: string | undefined) =>
  color ? COLOURWAY_FILTERS[color.toLowerCase()] : undefined;

/**
 * Approved campaign photography (Prompt 02, 2026-12-29): clean regions
 * cropped from the four approved design references — baked-in navigation
 * and text excluded. AI-generated campaign imagery (see README).
 */
export const CAMPAIGN_WINTER = "/campaign/winter-26.webp";
export const CAMPAIGN_SUMMER = "/campaign/summer-tailoring.webp";
export const CAMPAIGN_SUMMER_BAG = "/campaign/summer-bag.webp";
export const CAMPAIGN_STYLIST = "/campaign/stylist-scarlet.webp";
