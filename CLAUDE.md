# Whiteboard project notes

## Shortcut registry

- Define key bindings and their Portuguese descriptions in `src/shortcuts/index.ts`. Keyboard handlers look up an action by scope. The shortcuts panel and UI hints read the same registry. Keep the browser's native paste event for clipboard files.
- Equation editing is a pure source and selection transform in `src/equations/editing.ts`. The control restores the caret after applying a transform. `src/equations/shortcuts.ts` defines the expansions and replacements with localized names and previews used by the searchable panel. The renderer receives the resulting LaTeX as entered.

## Unified math text and hyperlinks

- T and Q open the same editor. Q preselects the insertion point inside display math. Text supports dollar delimiters, literal currency and Unicode symbols. Formula runs use MathJax's SVG geometry and baseline. Text, math and hyperlink runs share their layout across canvas, PNG and PDF.
- Rich text adds a v1 scene type with editable source and validated local runs. Legacy text, equations and Bhaskara retain their existing storage. Editing them keeps the object ID, transform and PDF attachment.
- Treat links as data with explicit HTTP(S) validation. A click can open a link while Ctrl dragging still pans the board. PDF links use transformed and frame-clipped boxes. The archive worker validates runs independently of the MathJax renderer.

## Scope and workflow

- The functionality-first brief supersedes the older milestones below. Complete one stage, run the production build and unit tests for new logic, publish to GitHub Pages, and update the Brazilian Portuguese `CHANGELOG.md`. Stop after delivery and wait for classroom feedback. Performance work starts with an observed classroom issue.
- `docs/PLAN.md` records the approved phases and acceptance criteria. Keep changes within the current milestone, run the app and milestone tests, and record gaps before moving on.
- Use Brazilian Portuguese for interface text and English for code, comments, and identifiers.
- The application is a client-only React and TypeScript project. Keep runtime packages and bundled assets within the license policy in the plan, and update the README inventory when dependencies change.

## C1 Cartesian plots

- Store a plot as a rectangular scene object with range, grid step, axis style, aspect lock and an ordered array of colored function expressions. The archive keeps the existing version 1 container. Plot geometry is derived from the same input for the editor preview, canvas, PNG and PDF.
- The expression parser accepts only numeric expressions, the supported functions and constants. Adaptive sampling clips curves to the plot and separates discontinuity branches. Labels are ASCII and use vector PDF text. The editor caps each plot at 12 functions and each axis at 160 grid intervals.
- Uniform selection resize preserves 1:1 scaling. Turning the lock back on after a nonuniform resize restores perpendicular axes using the current spans.

## C2 Geometry instruments

- Instruments are scene objects with shared vector geometry for the canvas and opt-in PDF export. Their standard transforms, clipboard operations and undo use the existing scene history. PDF exports omit the guides by default. Compass circles and arcs are separate shape objects.
- Arc mode takes two drags and uses cubic Bézier segments for the drawing. The draft is transient and Esc cancels it.

## C2b Instrument guides

- With solid instruments enabled, the entry edge persists until another edge is closer by four screen pixels. Clip centerline segments against each convex body and detour by the shorter perimeter route. With overlapping bodies, a subpath break replaces a connection that still crosses a body. Alt bypasses the constraint for the corresponding input. Shape recognition checks the resulting shape against the same bodies.
- The freehand outline is clipped outside the bodies after smoothing so neither the pen nor the highlighter paints across a corner. Clipped contours and subpath breaks stay in the same stroke and undo together. Canvas, PNG, PDF and hit-testing use the resulting contours. The optional fields extend the v1 archive.
- Protractor rays start at the transformed center and measure relative to the instrument's base. Shift bypasses degree rounding. Angle and compass radius readings use live canvas labels. The compass lock remembers the last successful radius in board units for the session.

## Geometric solids

- Store editable model dimensions, orthographic angles and appearance in a `solid` scene object. Editing keeps its center and affine orientation. Selection resizing preserves proportions. The scene's history and v1 archive handle solids with the other objects.
- The preview, canvas, PNG and PDF share projected paths. Convex mesh adjacency classifies hidden edges. Surfaces of revolution use projected circular arcs and analytic tangent generators. Optional face fills and guides share the same paths and PDF exports use native stroke dashes.

## Quick graph, calculator and quadratic solver

- Quick graph uses the same plot objects and window defaults as the detailed editor. It adds to a selected plot or inserts a new one in view. Invisible curves are detected from the generated paths. The board can still store functions outside the current window.
- The calculator shares the arithmetic parser with plotting. Calculator-specific domain errors, angles, remainder and factorial use the calculator context. The display rounds to 12 significant digits while chained calculations use the full result.
- Bhaskara uses normalized rational coefficients. Radical simplification extracts factors through 10,000 and any remaining perfect square. A large composite can remain under the radical with its exact value. The floating panels are UI state. Inserting a derivation creates ordinary vector equation objects in one history operation.

## New board

- The new board flow atomically replaces the IndexedDB objects, history and assets before clearing the scene. Its undo checkpoint retains the old document and file handle in memory for 30 seconds or until the first edit. A restored checkpoint is saved through the same transaction.
- A native file write must close successfully before backup-and-clear proceeds. The browser download fallback cannot report completion. It keeps the current board and asks the user to verify the file before discarding. Native file associations are session state.

## C3 Shape recognition

- Recognition uses the pen's raw mouse samples in CSS pixels. A 700 ms hold within 3 px triggers a preview when the trace fits a supported shape. Short or ambiguous traces remain ink. Instrument snapping and highlighting keep their existing behavior.
- Releasing the mouse records the original ink and then replaces it with a standard shape of the same color, thickness and stacking order. One undo restores the ink and a second undo removes it. The toggle is stored separately as a browser preference.
- Closed outlines compare the closure gap to 15% of their screen span. Concentrated turns identify polygon corners. Each recognized polygon must also fit the trace along its edges. Shallow corners and repeated radial deviations help keep many-sided outlines out of the ellipse fallback. The 5° rectangle snap emits axis-aligned rectangles. Tilted rectangles and other quadrilaterals reuse polygon geometry.

## Milestone 1 decisions

- `src/core` owns scene data, coordinates, spatial queries, and stroke geometry. Keep the model serializable. Canvas contexts, `Path2D` objects and index entries are derived state.
- Use world coordinates with Y increasing downwards, an affine transform per stroke, and a camera defined by the world point at the center of the viewport. Convert pointer positions in CSS pixels, then apply device pixel ratio when rendering.
- The input controller consumes Pointer Events and batches ink work into animation frames. React and Zustand own the visible controls and settings. During writing, use the live canvas for the preview and commit the completed stroke to the confirmed canvas.
- Use One Euro filtering in CSS-pixel space and `perfect-freehand` for the filled outline. Store the brush settings with each stroke for reproducible geometry. Mouse input uses simulated pressure.
- Query RBush for visible strokes, then apply drawing order. Cache confirmed paths per immutable stroke and redraw at the requested zoom. Start with `Path2D` and culling. If the 10,000-stroke benchmark misses the target, report measurements to the user before implementing tiles with `OffscreenCanvas`.
- Build with esbuild and run unit tests with the Node test runner. Browser tests use Node and the Chrome DevTools Protocol to launch installed Chrome or Edge with a temporary profile and a loopback debugging endpoint. Vite and Playwright were evaluated and excluded because their published bundles include code under licenses outside the approved list.
- The dense 10,000-stroke benchmark missed 60 FPS. Record the original measurements in `docs/PERF.md`. The user approved proceeding to Milestone 2 with that limitation.

## Milestone 2 decisions

- `src/documents/store.ts` owns the document and history. Store a confirmed pointer gesture as one history operation and queue edits in IndexedDB. Mark a revision as saved only after its transaction completes. Recovery reads the committed scene and history. Importing a portable snapshot resets local history.
- `src/documents/archive.ts` defines the ZIP contract. Keep `manifest.json` and `scene.json` versioned, serialize model state and keep browser handles and caches outside the archive. Validate ZIP limits and the manifest before replacing the active board. Run compression and validation in the archive worker.
- Keep native file pickers tied to the user gesture. Browser upload and download use the same `.board` parser and writer. Cancelled or invalid imports preserve the current scene.
- Keep offline files scoped to the app URL, with a precache list generated from the production build. Activate a waiting worker after document writes finish and the user chooses to update. GitHub Pages serves the static `dist/` directory.
- Record classroom problems only when reported. Include the build, browser, steps, impact and follow-up. PDF prototypes and library selection belong to Milestone 3. KaTeX and MathJax prototypes belong to Milestone 4. Multi-tab detection, asset SHA-256 and history checkpoints remain deferred until after Milestone 5.

## Stage A decisions

- Whole-stroke erasing uses one grouped edit per gesture. Extra scene types, optional stroke opacity and PDF links extend `.board` v1. Existing IndexedDB stores and older add-stroke commands remain readable.
- The selection clipboard is local to the tab. Browser paste and drag-and-drop also accept files. Some Windows clipboard sources do not expose copied PDFs to the browser, so use the file picker or drop the PDF in that case.
- Use PDF.js for fixed high-resolution full-page previews. The build publishes an explicit list of workers and supporting assets; system fonts substitute for the omitted GPL Liberation assets. PDF import accepts unencrypted files. Frame export prefers the original PDF page and falls back to a high-resolution raster for unsupported content, while handwriting remains vector paths. Temporary board and toolbar display settings apply to the current session. The export uses a plain background color for the board; PDF page content keeps its own background.

## Classroom reports and Stage B

- Classroom feedback reported native text selection on the chrome of the app and requested right-button panning. Suppress native selection on the interface and preserve it in inputs and editors. Right drag pans, middle click is inert, and Ctrl+A on the board selects unlocked objects.
- Stage B adds an HTML textarea over the canvas and serializable text and shape objects. Double-click editing applies in the Text and Select tools. Shift snaps edges to 45-degree increments and makes rectangles and ellipses square or round. Shape exports stay vector. PDF text uses the standard Helvetica face, with a raster fallback for objects with characters unsupported by the PDF font. The application reports fallback counts.
- Text and shapes shipped separately for classroom testing. The user delegated the equation engine decision and authorized continuing without another approval. Equations remain distinct from text objects. Presentation uses the existing live canvas for its cursor, laser and spotlight. The top controls reserve their own space when shown.

### Equation engine decision

Use MathJax 4.1.3 with the STIX Two SVG font. MathJax emits glyph paths and rule rectangles directly. One adapter flattens their local transforms and normalizes them to the equation's box. Canvas, SVG preview, PNG and PDF reuse those coordinates. KaTeX emits HTML and MathML. Vector export with KaTeX would require adapting CSS layout and extracting glyph outlines from its fonts. Both licenses fit the project. MathJax runtime code is Apache-2.0 and its STIX Two outlines are OFL-1.1. KaTeX runtime code is MIT and its fonts are OFL-1.1. [MathJax SVG output](https://docs.mathjax.org/en/latest/output/svg.html) · [KaTeX output options](https://katex.org/docs/options) · [KaTeX font license](https://github.com/KaTeX/KaTeX/issues/339)

| Candidate | Minified files | Gzip sum | Bytes used for first fraction | First / repeated fraction |
| --- | ---: | ---: | ---: | ---: |
| KaTeX 0.19.1 HTML with CSS and WOFF2 | 550,948 B | 341,539 B | 333,868 B | 15.3 / 0.5 ms |
| MathJax 4.1.3 SVG with STIX Two | 1,238,946 B | 400,486 B | 966,580 B | 29.3 / 1.6 ms |

Measurements on 2026-11-24 use five alternating runs on Chrome 157.0.8103.80 headless on Windows, a 1080 × 720 viewport, fresh navigation, disabled HTTP cache and an uncompressed loopback server. Times are medians from import to the first fraction rendered, followed by a repeat with modules and fonts loaded. KaTeX time ends at visible HTML after `document.fonts.ready`. MathJax time includes drawing the SVG paths through `Path2D`. Gzip is the sum of separately compressed files. KaTeX numbers exclude the additional code needed for vector export. The roughly 59 kB difference in gzip and 14 ms on the local first render were acceptable for the shorter vector integration. MathJax starts on demand in the editor, and the PWA includes its local resources in the offline build.

Persist the editable LaTeX and normalized vector paths as a separate `.board` v1 object. Text remains a plain text object. Inserted equations use the current pen color. SVG font ranges shipped beyond the base are Latin, double-struck and calligraphic. The app does not load a MathJax CDN or expose custom packages in the editor.
