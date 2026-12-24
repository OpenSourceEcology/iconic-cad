# ICHL-015 wall reference compiler

Generate both documented 48 × 96 in, 2×6 plain wall frames from the SEH member enumerator. The package contains a native FreeCAD assembly of named solids, fabrication drawing, parametric icon, stock allocation and purchasing sheets, decision records, an internal joint schedule, an ordered build procedure, a field sheet, an inspection record, and shared mating-face references.

## Run from the Iconic CAD repository root

The downloadable [OC16 package](examples/OC16.zip) and [OC24 package](examples/OC24.zip) include the configured instances, definitions, generated files and validation manifests. Maintainers can refresh both downloads with `python3 scripts/package_ichl_examples.py`.

The CLI uses Python 3.11+ and Node 20.19+ with no third-party dependencies. Node runs the existing browser member enumerator, FreeCAD BREP exporter and fab-card renderer, so `drawing.svg` is the app's shop sheet limited to the lumber frame. Python compiles, checks, and packages the workstreams. FreeCAD is optional for opening and independently verifying the native file.

```sh
python3 -m ichl_wall build --instance ichl_wall/instances/OC16.json --out out/OC16
python3 -m ichl_wall build --instance ichl_wall/instances/OC24.json --out out/OC24
python3 -m ichl_wall validate --package out/OC16
python3 -m ichl_wall validate --package out/OC24
python3 -m unittest discover -s tests -p test_ichl_wall.py
```

Use a fresh output directory each time. Both a full generation and a single-workstream generation write their outputs together after compilation. `manifest.json` records each workstream's output files, prerequisites, validation results, open questions and status. `ready_for_review` means the software's defined checks passed. OSE retains engineering and construction review. `blocked` records missing evidence or inputs. `invalid` reports a failed check and returns exit code 2, with the diagnosis and reviewable outputs in the package. Malformed input returns exit code 2 before creating the output directory.

Each workstream has a JSON Schema in `definitions/` and its configured input projection in `instances/`. A contributor may edit the complete `instance.json` or apply a workstream edit by its original filename.

```sh
# After editing out/OC16/instances/connections.json, regenerate all affected material.
python3 -m ichl_wall build --instance out/OC16/instance.json \
  --apply-instance out/OC16/instances/connections.json --out out/OC16-revised

# Generate and verify a standalone drawing workstream.
python3 -m ichl_wall build --instance ichl_wall/instances/OC16.json \
  --workstream drawings --out out/drawing
python3 -m ichl_wall validate --workstream drawings --package out/drawing
```

## How to check the handoff

1. Inspect `wall.FCStd` and `geometry.json`. The left edge, bottom and exterior framing face are the X, Z and Y datums. Geometry JSON uses inches. FreeCAD BREP coordinates use millimetres. OC16 has four studs, OC24 has three, and both have three plates. The source SEH assembly includes sheathing. This package includes framing lumber only.
2. Trace a piece from `geometry.json` to `cuts.csv` by member ID and from there to its stock board and `bom.csv`. Stock length and saw kerf are editable planning assumptions. With 96 in stock and ⅛ in kerf, a single board cannot yield two finished 48 in pieces. Waste after each cut is explicit.
3. Start with `fastening` and `plate_fastening` empty. The two source accounts of stud fastening need a construction review. Once the schedule is known, enter the actual hardware ID, quantity per joint, reviewer, and evidence reference. Add `installation` and `positions_in` for a complete record. Each position is [X,Y] in inches from the lower-left corner of the horizontal contact face. The stud-end face is 1.5 × 5.5 in. Top-plate contacts are 48 × 5.5 in. Changes update the joint records, hardware purchase counts, build procedure, rationale and field sheet together.
4. Add a supplier quote per item ID. `unit_price_usd` is the price for one purchasing pack. `units_per_pack` defaults to one. Lumber quotes also specify the quoted stock_length_in. Changing board length invalidates the existing quote. Each quote has a supplier, URL, ISO date, and either two distinct alternatives or a reviewed explanation. The full purchasing total remains pending while counts or quotes are missing.
5. Add `stud.at16.offset` to the drawing selections and regenerate. Change the spacing to 24 while keeping that selection. The drawing workstream reports the missing reference and the sheet prints it as not on this wall. Select `stud.at24.offset` to repair the sheet. Datum references such as `wall.width` survive either configuration.
6. QC observations require a specimen ID, matching spacing, a measured value, tolerance, method, reviewer and source. These software fixtures confer no physical inspection. A recorded out-of-tolerance measurement produces an invalid QC result. A variant change leaves the other specimen's observation pending. Face specifications record reviewed requirements separately from joint hardware.

`catalog.json` defines the workstream catalog, dependencies and input choices. `contract.py` defines reusable schemas. `model.py` derives material, joint and inspection records. `compiler.py` and `documents.py` generate the outputs. `validation.py` checks their contents, and the CLI's validate command reproduces the package to check its contents and SHA-256 manifest. The inspectable PDF records have printable HTML and structured Unicode JSON companions.

## Source and attribution

The wall geometry extends Collin DeSantis and OSE's existing wall variants and shared browser model. The authored [standard-wall card](https://github.com/OpenSourceEcology/iconic-cad/blob/63c3618e8e8ccd2e66fa2eec325c8648366fb5c6/web/data/card_templates/standard.json) credits Open Source Ecology and is CC BY-SA 4.0. The software uses this repository's license. The module scope and variants follow [ICHL-015 revision 339171](https://wiki.opensourceecology.org/index.php?title=ICHL-015&oldid=339171). The construction review starts from [Wall Framing revision 327956](https://wiki.opensourceecology.org/index.php?title=Wall_Framing&oldid=327956) and [the earlier wall workflow revision 321455](https://wiki.opensourceecology.org/index.php?title=Iconic_CAD_Workflow_Example&oldid=321455).
