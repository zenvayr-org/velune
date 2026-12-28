/**
 * Supplied VÉLUNE artwork, hosted on Cloudinary (uploaded 2026-12-28).
 * Originals live locally in design/velune/assets/; the GitHub snapshot
 * route is UTF-8 only, so binary artwork is served from Cloudinary,
 * matching the ZENVAYR workflow. Transformations below are Cloudinary
 * delivery transforms of the same supplied artwork (verified 200).
 */
const cloudinary = (transform: string, name: string) =>
  `https://res.cloudinary.com/d0kojcth/image/upload/${transform}/velune/${name}.png`;

export const RUNWAY_IMAGE = cloudinary("f_auto,q_auto", "runway");
export const REFERENCE_IMAGE = cloudinary("f_auto,q_auto", "reference");

/** Wide cinematic crop for the homepage hero. */
export const RUNWAY_HERO = cloudinary("w_1920,c_limit,f_auto,q_auto", "runway");
/** Portrait editorial crops of the runway artwork. */
export const RUNWAY_PORTRAIT = cloudinary(
  "w_900,h_1200,c_fill,g_auto,f_auto,q_auto",
  "runway",
);
export const RUNWAY_PORTRAIT_WEST = cloudinary(
  "w_900,h_1200,c_fill,g_west,f_auto,q_auto",
  "runway",
);
export const RUNWAY_PORTRAIT_EAST = cloudinary(
  "w_900,h_1200,c_fill,g_east,f_auto,q_auto",
  "runway",
);
export const REFERENCE_PORTRAIT = cloudinary(
  "w_900,h_1200,c_fill,g_west,f_auto,q_auto",
  "reference",
);
