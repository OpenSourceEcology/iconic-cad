# Design, compare and document a build

Serve the CAD web directory on port 8080 and Tutor on port 4173. Both run locally without accounts. Use the same browser profile so Tutor can collect work from Part Bench and Village.

## Try a repair

Open **Fix Trapped Room & Mixed OC**. Preview a change, inspect the green outline and apply it. Undo restores the previous panel. The exercise checks room connectivity on a grid by looking on either side of each door. Deleting the dividing wall fails the exercise. Automatic corrections cover compatible Level 1 panel swaps and straight gaps and right-angle corners that can be closed with matching catalog panels. Review the highlighted run before applying it. One Undo removes the whole repair. The estimate's **Design Check** rows also offer review actions.

Rooms show a suggested use when a recognized fixture is centered inside. Your room names take priority. Route checks use the center of the opening and treat a door as a connection. They do not evaluate clearance, stairs, accessibility or code compliance. **Ask Tutor** opens the Academy guide with the current goal and panel count. The panel information window offers questions about individual assembly stages.

## Compare costs

Open **Build budget** in the materials sidebar. Pin the current layout before editing a starter to compare both designs at the same rates. Pins last until reload. To retain rates, choose **Save rates in project** after editing, then save the CAD file. This includes the budget, crew and pricing assumptions in shared files. **Remove saved rates** clears them from the current project. Save again to update the file. **Wall framing** compares wall stock at catalog prices plus crew labor. Use **Whole build** for an early planning estimate.

Try “$35,000, four volunteers, three weeks, two bedrooms and a greenhouse” and select **Use brief**. The brief reader recognizes common amounts, crew counts, bedrooms, greenhouse requests, days and weeks. Review the fields before using the results. Unrecognized details leave existing values unchanged. Weeks count as five 8-hour workdays. Pay defaults to zero for volunteer labor. The planner divides total person-hours evenly among the crew without sequencing trades or estimating delays.

The planner shows up to three largest matching starters. The bedroom count uses reachable rooms named Bedroom or identified by a bed. An open loft is not a separate bedroom. Greenhouse starters add a partitioned east room with extra windows, an interior door and a conventional roof. The room name tracks this choice after saving. Sun exposure, ventilation and growing conditions still need review.

**Whole-build rates and allowances** lets you adjust the following estimates.

- Concrete and skirt quantities use the generated foundation, or a projected 4-inch slab with a 12 × 18-inch grade beam and climate-based skirt. Prices start at the local catalog rates.
- Roof and upper floor use the generated deck areas, including roof slope and eaves. They follow the rectangular framing model. These are gross areas before opening deductions.
- Additional sample rates cover openings, finish and building systems per enclosed square foot, greenhouse equipment and extra crew hours. Enter only crew hours outside installed rates. Include site work, logistics, permits and contingency under **Site + other**.
- Open shells omit whole-build costs. Check partial totals and substitute local quotes before making budget decisions. The estimates do not establish construction readiness.

The pooled cut list groups wall boards by nominal section and allows 1/8 inch between cuts. It leaves BOM quantities unchanged. Verify dimensions, stock, grades and waste before purchasing.

## Inspect and render

Generate the foundation and advance to **3D Preview**. Choose shed, flat or gable and adjust rise per 12 units of run. The conceptual roof spans the bounding rectangle of the enclosed upper level. Irregular outlines may be covered beyond the walls. The estimate counts roof pieces and sheets. Select **Include conceptual roof** in the export menu for roof decks in IFC and both decks and rafters in FreeCAD. The option starts off. Close the uppermost exterior perimeter first.

Play the build sequence or move the slider. Switch to Finished mode for a walk using WASD and mouse drag. Click a hinged door to open it. Walking is a ground-floor preview with simplified wall collisions. **Save 3D view** exports a PNG with a 3,200-pixel long edge.

For a path-traced view, download **Blender Cycles scene**. In Blender 4.5, open the generated Python file in the Scripting workspace and run it, then press F12. The script creates a new scene with visible triangles, a camera, sun and procedural materials. It leaves existing scenes intact. For a batch render, run the following command with your output path.

```sh
blender -b -P iconic-home.py -- /absolute/path/home.png
```

## Move between CAD, Tutor and the workshop

**Place in Village** sends the layout in a compressed URL fragment. With saved Whole build rates, CAD recalculates the total and person-hours for Village when you send the layout. Send the updated home again after changes. Village keeps the CAD source for editing and a simplified site model. In Tutor, **My portfolio → Download builder project** bundles the latest saved Part Bench drawing, Village project with imported houses and progress. Choose a house before downloading. Load this file in CAD to resume the selected design.

**Export Menu → Workshop log** links notes, photos and peer feedback to individual panels. Save the project after starting a log. To move evidence to another browser, export the contribution ZIP, open the included project.json in CAD and import the ZIP inside Workshop log. Review replacements before confirming. Moving or changing a panel can make older records inapplicable. The ZIP includes names and images. Review those before sharing. No publication is automatic.
