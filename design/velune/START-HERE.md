# VÉLUNE · AI Atelier

Open index.html in a browser to try the responsive prototype. No installation, account, network connection or API key is needed. To use a local web server, run `python -m http.server 8080` in the unzipped folder and open http://localhost:8080.

For a coding agent, add this folder to your project as design/velune and paste the contents of AGENT-PROMPT.md. If your agent cannot read ZIP files, unzip it first. The visual reference is assets/reference.png. The clean runway background is assets/runway.png.

## Try the interface

- Select either white hotspot or a product row to inspect a piece.
- Use Collections to preview three tailoring colors. Type “navy for an evening event” into the prompt or choose Generate another look.
- Use Saved looks to save or remove the currently selected colorway.
- Add all three items and check the $520 subtotal. Remove the tote and it becomes $400.
- Choose Change and select a photo. Original shows your picture. AI try-on shows a preset on the runway model. Remove the photo through Change.

## Scope

The working mockup uses HTML, CSS and JavaScript. It is a design reference for the Next.js implementation. Photographs stay in the active browser tab. The bag and saved looks use local storage when available. The demo uses keyword matching and preset color filters. It does not generate images, modify uploaded photos, contact a backend or place orders.

The product and portrait thumbnails use CSS crops from the supplied reference to preserve the exact artwork. Keep the reference dimensions intact until separate catalog assets are available. The clean runway was reconstructed from that reference and may differ in small photographic details.
