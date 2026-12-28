# Build the VÉLUNE AI Atelier frontend

Work in the current repository. Implement the first VÉLUNE fashion shopping screen using Next.js App Router, React and TypeScript. Inspect the existing project, lockfile, styling and routes before changing anything. Preserve existing pages, configuration and unrelated edits. If a storefront already exists, add /atelier and link to it. If this is a new project, make the atelier the opening page. Scope this task to the frontend.

## Use the actual design files

Open assets/reference.png first, then run the supplied index.html with atelier.css and atelier.js. These are the visual target and interactive reference. Port the working design directly to React. Keep the design as close as possible to the reference. Use the supplied assets/runway.png for the hero photograph. Keep the red suit, full figure, halo, metallic ribbons, floor reflections and light blush background. Copy the two assets to public/velune and update the CSS asset URLs. The existing prototype crops the portrait and product images from reference.png with background-position and background-size. Preserve those crops or replace them with matching dedicated catalog photos later.

The screenshot is for comparison and thumbnail crops only. Render every word, price, input, hotspot, icon and button as real interface elements. Exclude ChatGPT overlays, black capture borders, and any additional banners, section headings, toolbars, badges, or generic storefront content. Do not embed the prototype in an iframe or replace the page with a screenshot.

## Composition

At 1586 × 992 use the original image as the measurement guide. Keep the red suit centered, visible from head to heel. The upper-left VÉLUNE wordmark begins near x46. Center the three navigation items Collections, AI Atelier and Saved looks. The active item has a thin black underline. Place the outlined bag and live count at the right.

The left column starts near x45, y165. Use the spaced AI STYLING STUDIO label, the large upright serif “Virtual” and the tightly set italic “Fitting Room” on the next line. Match the working CSS. Keep the translucent portrait card near x51, y435 and approximately 425 × 198. Below it place the editable fashion-week prompt with its circular submit icon, then Generate another look.

Position the translucent shopping panel near x1120, y167 at approximately 404 × 634. Preserve its subtle white edge, blur, generous product images and thin serif type. List Sculpted blazer $240, Wide-leg trousers $160 and Mini tote $120. Calculate the black button total from product data. Add the two thin white connector lines and accessible clickable markers over the blazer and tote. Keep the Original / AI try-on segmented control at bottom center with AI try-on selected. Use the prototype CSS proportions, not a fixed-size artboard.

Match the responsive rules in atelier.css. On phones, show the header, centered model, comparison switch, title, styling controls and shop panel in that order. Let the page scroll vertically. Avoid horizontal scrolling, cropped controls, tiny text and overlapping navigation. Use a two-column layout below the photo at tablet widths where it fits.

## Implementation

1. Split components by responsibility. Suggested pieces are AtelierHeader, RunwayStage, StylingControls, ShopTheLook, ProductDrawer, SavedLooks and BagDrawer. Use locally scoped styles or CSS Modules. Keep Tailwind if the host app uses it. Avoid global resets that affect other routes.
2. Port the data, saved colorways, prompt presets, color filters and quantity logic from atelier.js into typed React state. Use semantic buttons and a keyboard-accessible dialog with Escape and focus restoration. Keep all existing actions working. Read browser storage only after mount. Validate stored data and handle storage being disabled.
3. Support a local photo preview for JPG, PNG and WebP up to 10 MB. Revoke previous object URLs on replacement or unmount. Do not send images to external services or persist photos. Preserve the disclosure explaining that AI try-on previews preset looks on the model.
4. Keep the default Scarlet look and provide the Midnight and Plum presets. The prompt can match keywords to presets. For unsupported requests, show the three choices. Do not claim live generation or real garment transfer. Keep the bag local and leave checkout out of scope.
5. Prepare typed interfaces for a future catalog and stylist API. Do not add API keys, paid dependencies, AWS resources, authentication, payment integrations or backend services during this phase.

## Acceptance checks

- Run the project's build and type checks. Fix errors within the changed files.
- Inspect screenshots at 1586 × 992, 1366 × 768, 1024 × 768, 768 × 1024, 390 × 844 and 360 × 800. Compare desktop against assets/reference.png and refine any visible misalignment. Check the model, title, product card, hotspots, totals and toggle.
- Verify that adding the outfit produces three items and $520. Removing the mini tote gives two items and $400. Test saved-look persistence after refresh, both preview modes, photo removal, invalid file errors, prompt submission, keyboard navigation and Escape.
- Return the actual changed files, start command, preview route, screenshots if available and a short report of what was tested. Identify simulated features clearly.
