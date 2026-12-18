# Open Source Domus

Serve the repository's web directory over HTTP and open [the building study](../web/building.html). The [model](../web/data/domus.json) is the source for the floor plans, exploded projection, component schedule and parametric FreeCAD boxes. Use **Save model** to preserve changes. All processing happens locally.

## What the study represents

The two plans were reconstructed from the dimensioned December 2026 sheet. Coordinates are local millimetres, increasing right and down from each plan's top left corner. A component box is [x, y, z, width, depth, height]. The level origin translates it to world space. FreeCAD reverses the Y axis. Zones are label positions, independent of the solids. Compass-like identifiers refer to sheet directions only. The original drawings and renderings are excluded.

- L1 measures 124 ft 9 in by 65 ft including the garden. L2 spans 82 ft 6 in by 65 ft including both balconies. These rectangles are not habitable area figures.
- The initial 567 in offset aligns the front walls and the garage partition with the upper return. Aligning the plant room with the kitchen wall gives 448 in. Obtain a common grid or a section before fixing the translation. The top edges coincide by assumption.
- The 120 in storey, 114 in walls, 6 in deck and opening heights are assumptions. Some aperture widths, placements, partitions and service volumes are approximate. An opening volume marks reserved space. It is not masonry. Four full-height columns follow the annotation. The standalone ground sheet also contains other column symbols. The roof, staircase geometry, details, support, piping and conductor routes need further drawings.
- Service intent follows the water Rev A, hot water Rev C and power A.1 briefs. Keep the three independent hot water sets separate. Resolve the greywater label, seven condenser symbols versus six bedroom units, roof catchment and the 5 ft balcony versus 1.5 m note. Confirm L2 tank loads and their supports. Placed equipment is conceptual. Unlocated items remain schedule-only.

**Export scope.** FreeCAD output contains editable Part::Box objects, including opening and equipment envelopes. Recompute on opening to generate shapes. Check the schedule for unplaced items. SVG excludes source raster images. The extent overlap check catches intersecting boxes at a tolerance of 0.1 mm. It does not assess structural adequacy, headroom, connections or accessibility. This study has no construction pricing or fabrication release.

## Editing and future revisions

Choose an object in plan or in the component list. Part JSON exports the selected object, level and source for reuse. For an unplaced item, fill all six fields before proposing placement. When exporting a brief for an unplaced item, the context includes the entire floor. Edit local dimensions, review and apply, or download an **LLM brief**. It contains the selected geometry, nearby components and a proposed response format. Send only material approved for the chosen model. No provider, account or network inference is built in. Paste plain JSON into the review area. Each edit requires an existing ID, the exact before box (null for a first placement), a new box and a reason. Use one change set for dependent edits. The editor checks all edits before applying any and reports proposed overlaps. Review the result and undo as needed. The source revision identifies the input set, not a unique hash of each working copy.

On receiving more drawings, preserve the old JSON, record the source revision, keep IDs for unchanged parts and compare changed geometry against the local working copy. Resolve coordinate differences before combining edits. New parts and sources belong in the JSON source. Assign a unique ID, level, source key, family and name. Omit box if location is unknown. Update fixture counts and tests when the source changes. Existing boxes can be revised through the review tool. Native CAD import and automatic source synchronization are future work.

The panel editor retains its own layout contract. It rejects study files before clearing a design. Both workspaces can display local .icref files. Use Plan reference in the panel editor or Load underlay here. The private file is JSON with schema iconic.reference/0.1, units mm and two planes, each with id L1 or L2, x_mm, y_mm, w_mm, h_mm and png (a PNG data URL). The building study uses its own active origins. The panel canvas uses the file offsets. The reference is transient and excluded from exports.

## Verification

Run `node tests/run_js.mjs building`. The existing browser CI runner also invokes the building smoke test. For an independent geometry check, open the downloaded FCStd in FreeCAD, recompute, compare each named box with the model and save a copy to persist its generated shapes.

## Public tour and component studies

The [Domus page](https://iconic-cad.goodancestor.com/domus/) tells the story in English and Spanish, with an annotated plan, an exploded model and a water budget. Background comes from [Good Ancestor’s essay and Andrew Malone’s original account](https://goodancestor.com/open-source-urban-housing-for-the-caribbean-using-roman-inspired-design/). The architectural images are original AI concept illustrations. The plan and volumes come from the reconstruction. Do not infer dimensions from the illustrations.

The nine geometric studies in [kit.js](../landing/domus/kit.js) produce parameter JSON, an SVG elevation or plan, and a FreeCAD macro. A study opens next to the house in a fresh workbench. To add it to an edited document use Open JSON on its exported study file. Undo removes the staged group. The main workbench shows a rectangular envelope for the arch. The macro cuts the exact curved opening. The balcony sketch includes only the front rail. These studies exclude structural sizing, reinforcement, joints, hardware, drainage, electrical design and engineering approval.

When updating the master model, run `node scripts/sync_domus.mjs` to embed the current model in both pages and refresh the downloadable JSON, regenerate the recomputed FreeCAD download, recheck the tour stops and update the model counts. The JS suite compares all published copies with the canonical model. GitHub Pages stages landing as web/about. To reproduce both entry points locally, serve web with the landing directory available at /about/ as in the browser test.

### Walkthrough

The optional WebGL tour loads the same embedded study as the plan. Move with the arrow keys or the on-screen controls, drag to look around, or select a marked viewpoint. Movement is unconstrained. The unmeasured ground, joinery detail, furniture, railings, conceptual canopy, planting, pool finish and generic solar arc are presentation aids. They do not enter the study or cost sheet. The equipment layer shows placed envelopes. When WebGL is unavailable, use the existing SVG view. The eight AI-generated gallery scenes illustrate possible daily use.

The public host serves only the landing tree. Keep its three.module.js and THREE-LICENSE.txt identical to the vendored Three.js module and license under web/vendor/three. The renderer loads only when the walkthrough opens.

### Parts and labor

Open the cost worksheet from the landing page or the CAD editor. In the editor the worksheet reads current accepted geometry. Volumes use net boxes in cubic metres. Equipment and opening assemblies use unit counts, including unplaced equipment. Staged studies remain alternatives and are excluded from the house. Price a single study from the library. The arch quantity subtracts its opening. Joists and frames use linear metres. The roof part, environment, annotations and conceptual canopy are independent of the main model.

Enter parts cost per unit, person-hours per unit and labor cost per hour. Each measured line uses quantity × parts price × (1 + waste fraction). Each assembly uses quantity × parts price. Labor uses quantity × hours per unit × wage. Known parts and labor are rounded to cents per line. Contingency applies once to their sum. A blank is unknown. Zero explicitly waives that input. A partially priced line contributes known costs and stays flagged. Sample prices are fictional. Currency selection changes the accounting unit without conversion.

Use custom rows for additional whole-house work and separate quotes. Export a CSV snapshot for review, or save a domus.rates/1 file for a future version. Rates and custom work stay in memory until reload. Reload a rates file separately after opening a model. Prices are never sent to a service or included in the public reconstruction. Check drawings, scope, duplicated or omitted work and local supplier quotes before using totals.

### Study 01 · office and kitchen

Open [the plan comparison](https://iconic-cad.goodancestor.com/domus/#revision) or [preview the three edits](https://opensourceecology.github.io/iconic-cad/building.html?case=openings). The red marks are a schematic redraw of a design request. The master model is unchanged. The new west door opens from the L1 office to the outside courtyard. Its north and south jambs, height and width mirror the retained inside door (`L1_office_bath_o0`). Custom widths keep the north jamb fixed. Kitchen option 1 follows rendering 7. Two equal returns and a flat head frame the view of the island and hatch from the inner courtyard. The dark trim is illustrative and excluded from quantities. The north kitchen opening faces the dining doorway. The west kitchen hatch stays.

The office opening matches the modeled 863.6 mm (34 inch) width. Kitchen widths of 3400 and 2032 mm remain estimates. Head heights are 2133.6, 2438.4 and 2133.6 mm. Confirm handing and dimensions. The plan cuts at 1200 mm and shows illustrative mirrored swings. The office door is a volume reservation in CAD. The two passages are voids. The blocks above them reserve space without specifying structural supports. Have the wall loads, services and circulation reviewed before any site work.

The AI brief describes these constraints. An assistant can return its response object as JSON. Widths can be set independently, with zero to omit a change. Enter whole millimetres for the kitchen and up to one decimal place for the office. The workbench checks revision, unchanged reference walls, dimensions and box intersections before enabling explicit local application. Use Undo or save a separate file. This example has no model API call. The cost comparison prices the changed new-build scope with a single rate sheet. Demolition, support, rescheduling and changes to finishes need separate quotes.
