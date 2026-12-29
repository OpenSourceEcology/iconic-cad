# Iconic CAD - Web UI

By Collin DeSantis. Developed in collaboration with [Open Source Ecology](http://opensourceecology.org).

> **This is Open Source Ecology's fork** of Collin DeSantis's Iconic CAD, continued
> under [OpenSourceEcology/iconic-cad](https://github.com/OpenSourceEcology/iconic-cad)
> with agent-assisted development. All of the design and original implementation are
> Collin's — see [AUTHORS.md](AUTHORS.md). Upstream original:
> [gitlab.com/collindesantis/iconic-cad](https://gitlab.com/collindesantis/iconic-cad).
> Changes here flow back upstream where useful.

Usage video: https://youtu.be/L8IsKB0XknQ

The [ICHL-015 framing compiler](ichl_wall/README.md) generates eleven reviewable workstreams for a bounded wall family. Download the [OC16 example](ichl_wall/examples/OC16.zip) or the [OC24 example](ichl_wall/examples/OC24.zip), or use the [Iconic Tutor authoring workspace](https://github.com/OpenSourceEcology/iconic-tutor/blob/main/docs/ichl-authoring.md).

Browser-based drag-and-snap wall layout tool that compiles directly to 3D FreeCAD models.

**Status:** Exterior walls, interior walls with blocking (continuous/transverse), window and door aperture modules, live 3D preview, BOM estimator, save/load, in-browser FreeCAD (`.FCStd`) export, and the JSON-to-FreeCAD compiler are all working. An in-browser IFC4 export (one box per module: walls, partitions, doors and windows in openings, foundation; no framing members) is new and checked with IfcOpenShell, not yet in commercial BIM tools; the older command-line `export_ifc.py` remains **experimental**.

**Construction systems:** New layouts default to the SEH panelized system. The project setup modal also offers two manifest systems, whose palettes are baked from external part libraries: the VCS-12 demonstrator (`web/data/systems/vcs12.json`, from [vcs-library](https://github.com/OpenSourceEcology/vcs-library)) and OBI modules (`web/data/systems/obi.json`, the full-height exterior walls of the [Open Building Institute](https://www.openbuildinginstitute.org/library-modules/) module library from [obi-library](https://github.com/OpenSourceEcology/obi-library)). Manifest systems enable exterior wall placement only and disable interior walls, BOM pricing, foundation trade flow, fab cards, and CAD export paths.

Download the [Builder examples](examples/builder/) for editable projects, a render and CAD exports. See the [builder workflow](docs/builder-workflow.md) for guided repairs, budget comparisons, 3D views, Village and workshop evidence.

## Quick start

> **Just want the layout tool + FreeCAD export?** Do steps 1, 4, 5, 6 only. The
> in-browser **Export FreeCAD** button needs no Python deps and no library
> generation — those (steps 2–3) are only for the command-line compiler and the
> command-line IFC export. The in-browser **Export to IFC** needs neither.

### 1. Clone the repo

```bash
git clone https://github.com/OpenSourceEcology/iconic-cad.git
# upstream original: https://gitlab.com/collindesantis/iconic-cad.git
cd iconic-cad
```

### 2. Install Python dependencies

```bash
pip install -r requirements.txt
```

Changing the module library (`python build_lib.py`, below) or running the test
suite also needs the pinned `libtools` validator from
[vcs-library](https://github.com/OpenSourceEcology/vcs-library):

```bash
pip install -r requirements-dev.txt   # pytest + requirements-build.txt (libtools)
```

### 3. Generate the wall module library

```bash
./generate.sh
```

This creates `cad_library/` with FreeCAD .FCStd files for each wall module type
(exterior and interior) — the parts the **command-line** compiler
(`compile_from_json.py`) loads. `cad_library/` is gitignored, so generate it
once after cloning.

> **Note:** Re-run after pulling new changes — wall specs may have been added or
> updated since your last generation.

<details>
<summary>Raw freecadcmd command</summary>

```bash
freecadcmd -c "import sys; sys.argv=['generate_wall_library.py','wall_instances.yaml']; exec(open('generate_wall_library.py').read())"
```
</details>

> **Changing the module library?** Modules are authored under
> `library/modules/<id>/` (`schema.py`, `meta.yaml`, `expect.yaml`).
> `wall_instances.yaml` is generated from those entries by
> `scripts/gen_wall_instances.py`; do not edit it directly. After changing an
> entry, `./generate.sh` is not enough — the committed browser-export assets
> (`web/assets/lib/*.brp`, `volumes.json`, `specs.json`, and `web/thumbs/*.png`)
> also need rebuilding. One command validates the entries and does all of it:
>
> ```bash
> python build_lib.py            # validate entries, then regenerate every derived artifact from them
> python build_lib.py --verify   # rebuild to a temp dir and diff vs committed (clobbers nothing)
> ```
>
> This is **only** for people changing the library. Just designing a house and
> exporting (steps 1, 4, 5, 6) needs none of it — the committed assets suffice.
> See [docs/adding_modules.md](docs/adding_modules.md) for the full walkthrough.

### 4. Start the web server

From the repository root:

```bash
python3 -m http.server 8080 --directory web
```

The `--directory web` flag serves the `web/` folder at the root URL, so you can run the command from the base directory without `cd`-ing into `web/`.

### 5. Design your layout

Open http://localhost:8080/ in your browser.

- Click a directional wall icon in the sidebar to pick it up
- Click on the canvas to place the first module (free placement)
- Subsequent modules snap to corner ports on existing walls (blue dots)
- The darkened border on each icon shows the exterior (OSB) side
- Interior walls (dashed border) snap perpendicular to exterior walls
- Press **C** or **T** to switch blocking mode before placing interior walls
- Right-click or Escape to cancel a placement

### 6. Export to FreeCAD

When the layout is done, click **Export FreeCAD** to download a ready-to-open
`.FCStd` file built entirely in the browser — no terminal, FreeCAD install, or
the library-generation step (3) required. The geometry (walls, blocking, aperture
framing) matches the Python compiler exactly.

Open the downloaded `.FCStd` file in FreeCAD to view the result.

<details>
<summary>Prefer the command line? Export JSON and compile instead</summary>

Click **Export JSON** instead, then run:

```bash
./compile.sh layout.json
```

Replace `layout.json` with whatever your exported file is named (e.g. `layout(2).json`). The output `.FCStd` file will have the same name. This path needs FreeCAD and the generated `cad_library/` (step 3).

Raw `freecadcmd` equivalent:

```bash
freecadcmd -c "import sys; sys.argv=['compile_from_json.py','layout.json']; exec(open('compile_from_json.py').read())"
```
</details>

### 7. Export to IFC

**Export menu → Export to IFC** downloads `<project name>.ifc`, an IFC4 file
(ISO 10303-21 text, `application/x-step`) built in the browser by
`web/js/ifc.js`, for BIM tools (Revit, ArchiCAD, Bonsai/BlenderBIM, FreeCAD's
BIM workbench). It is a module-level model, not a framing model: one box per
module, no studs, plates or blocking (use the FreeCAD export for those).

| Layout entity | IFC4 |
|---|---|
| exterior wall module | `IfcWall` |
| interior wall module | `IfcWall`, PredefinedType `PARTITIONING` |
| window / door module (exterior or interior) | the host `IfcWall`, voided by an `IfcOpeningElement` the size of the rough opening and filled by an `IfcWindow` or `IfcDoor` (OverallWidth/OverallHeight = rough opening) |
| foundation slab / grade beam / frost skirt | `IfcSlab` `BASESLAB` / `IfcFooting` `STRIP_FOOTING` / `IfcBuildingElementProxy` `USERDEFINED` (`frost_skirt`) |
| any other kind | `IfcBuildingElementProxy` `USERDEFINED`, ObjectType = kind |

Elements sit in one `IfcBuildingStorey` per level under
`IfcProject → IfcSite → IfcBuilding`. Lengths are millimetres (inches × 25.4).
Placement matches the FreeCAD export: right-handed, +Y toward plan north (the
plan's Y axis reversed), origin at the layout's minimum corner. Each element
carries an `IconicCAD_Module` property set (entity id, module id, design id,
direction, level, sizes, rough opening, blocking connections) and walls carry
`Pset_WallCommon.IsExternal`. GlobalIds are derived from the project name and
entity ids, and the header timestamp is fixed, so re-exporting the same layout
gives a byte-identical file and unchanged walls keep their GlobalIds.

The browser export is new: `node tests/web_ifc.mjs` checks its structure, and
its output was checked with IfcOpenShell 0.8.4 (schema validation and
geometry for every element); it has not been tried in commercial BIM tools yet.

<details>
<summary>Command-line IFC export (experimental)</summary>

> **Experimental — not fully supported, in testing.** `export_ifc.py` reads an
> exported layout JSON and writes one box-shaped `IfcWall` per wall or
> interior-wall module (window and door modules are plain wall boxes, no
> openings); foundation entities are skipped with a warning. Wall sizes match
> the browser export, but it places walls differently: plan Y is not reversed,
> and east/west walls land one wall depth to the west of their plan position.
> Needs `ifcopenshell` (`requirements.txt`).
>
> ```bash
> python3 export_ifc.py layout.json
> ```
</details>

## Dependencies

- **FreeCAD** (with `freecadcmd` CLI) — generates the wall module library and compiles layouts to `.FCStd`
- **Python 3** with **PyYAML**, **numpy**, **ifcopenshell** — see `requirements.txt`
- **A web browser** — runs the layout tool (no internet required after initial load)

```bash
# Install Python deps (all platforms)
pip install -r requirements.txt

# FreeCAD — system package
# Arch Linux
sudo pacman -S freecad

# Debian / Ubuntu
sudo apt install freecad

# Fedora
sudo dnf install freecad

# openSUSE
sudo zypper install freecad
```

**CI runs:** Python 3.12 and Node 20 (`.github/workflows/ci.yml`), with the pinned versions in `requirements*.txt` (ifcopenshell 0.8.5). The CI test job does not install FreeCAD; the FreeCAD BREP check runs in a separate job (`.github/workflows/geometry-verify.yml`).

## How it works

1. **Web UI** (`web/index.html` + `web/js/`) — drag wall modules onto a canvas. Exterior walls snap to corner ports. Interior walls snap perpendicular to exterior walls with automatic blocking detection (C1/C2/T). Live 3D preview and BOM estimator update as you build.
2. **Export** — the layout is saved as JSON (`entities` schema) with exact mm positions, directions, and blocking connection data for each module.
3. **Three output paths:**
   - **Browser FreeCAD export** (`web/js/fcstd.js`) — builds a `.FCStd` directly in the browser using pre-baked BREPs from `web/assets/lib/` and the same blocking math as the Python compiler. No terminal needed.
   - **Python FreeCAD compiler** (`compile_from_json.py`) — loads wall shapes from `cad_library/`, rotates, places, and builds blocking geometry via FreeCAD. Run via `./compile.sh layout.json`.
   - **IFC export** (`export_ifc.py`) — **experimental, in testing, not fully supported.** Emits an IFC4 model with one box `IfcWall` per wall or interior-wall module (no framing geometry), with heights taken from `web/assets/lib/specs.json`. Foundation entities are not exported; the command names them in a warning. Run via `python3 export_ifc.py layout.json`.

## Wall modules

### Exterior walls (2x6 + OSB)

| Module | Width | Height | Studs | Spacing |
|--------|-------|--------|-------|---------|
| wall_4x8_2x6_16oc | 48" (4') | 96" (8') | 2x6 | 16" OC |
| wall_4x8_2x6_24oc | 48" (4') | 96" (8') | 2x6 | 24" OC |
| wall_3x8.5_2x6_16oc | 36" (3') | 102" (8.5') | 2x6 | 16" OC |

Exterior wall depth: 5.5" stud + 7/16" OSB = ~6" total.

### Interior walls (2x4, no OSB)

| Module | Width | Height | Studs | Spacing |
|--------|-------|--------|-------|---------|
| iwall_4x8_2x4_16oc | 48" (4') | 96" (8') | 2x4 | 16" OC |
| iwall_4x8_2x4_24oc | 48" (4') | 96" (8') | 2x4 | 24" OC |
| iwall_3x8.5_2x4_single | 36" (3') | 102" (8.5') | 2x4 | 1 center stud |

Interior wall depth: 3.5" (stud only). Blocking at T-junctions:
- **C1** - 1 continuous 2x4 stud (when near an existing stud)
- **C2** - 2 continuous 2x4 studs flanking the interior wall (when in the open)
- **T** - horizontal ladder blocking between studs

### Window + door apertures

| Module | Type | Panel | Rough opening | Lumber |
|--------|------|-------|---------------|--------|
| window_4x8_2x6_36x48 | window | 4' × 8' | 36" × 48", sill 24" | 2x6 + OSB |
| window_4x9_2x6_36x48 | window | 4' × 9' | 36" × 48", sill 24" | 2x6 + OSB |
| window_4x10_2x6_36x48 | window | 4' × 10' | 36" × 48", sill 24" | 2x6 + OSB |
| door_4x8_2x6_38x83 | door (in-swing) | 4' × 8' | 38" × 83" to floor | 2x6 + OSB |
| door_out_4x8_2x6_38x83 | door (out-swing) | 4' × 8' | 38" × 83" to floor | 2x6 + OSB |
| double_door_8x8_2x6_72x83 | double door (kept for saved designs) | 8' × 8' | 72" × 83" to floor | 2x6 + OSB |
| sliding_8x8_2x6_72x80 | sliding patio | 8' × 8' | 72" × 80" to floor | 2x6 + OSB |
| garage_9x8_2x6_96x84 | garage (kept for saved designs) | 9' × 8' | 96" × 84" to floor | 2x6 + OSB |
| double_door_8x9_2x6_72x78 | double door, as built in the Seed Eco-Home 4 | 8' × 8'-11⅝" | 72¼" × 78½" to floor | 2x6 + OSB |
| garage_20x13_2x6_194x85 | garage wall, as built in the Seed Eco-Home 4 | 20' × 12'-7½" | 16'-1½" × 84¾" to floor | 2x6 + OSB |
| idoor_4x8_2x4_38x83 | interior door | 4' × 8' | 38" × 83" to floor | 2x4 (no OSB) |

A door is a window taken to the floor — one parametric `aperture_wall_panel`
(see `wall_instances.yaml`). Apertures snap like any wall panel; pick one from
the library and press **R** to rotate. The opening is cut out of the OSB (note:
[docs/aperture_framing_reference.md](docs/aperture_framing_reference.md) instead
says the OSB covers the whole panel face and the opening is cut on install; the two
differ and the question is tracked in issue #4, CAD-AUD-005), the
plan symbol shows the conventional architectural silhouette (window glazing,
door leaf + swing arc), and an N/S/E/W letter marks the facing. Windows frame
king/jack studs, a header, top cripples, a sill, lower cripples, a subheader
nailer, and horizontal blocking every 24" per the OSE window spec. Framing dims
are measured from OSE source CAD — see
[docs/aperture_framing_reference.md](docs/aperture_framing_reference.md). To add
more modules, follow [docs/adding_modules.md](docs/adding_modules.md).

**Door swing:** in-swing vs out-swing are separate library tiles; the swing arc
on the canvas shows which way the leaf opens. When you place an interior door at
a seam, the tool checks its swing arc against every placed door's arc (real
geometric overlap, computed from the drawn sectors) and refuses positions where
two leaves would collide — rotate (**R**) to flip the swing to a clear side.

Interior walls may only bolt onto an exterior window/door module at a **seam**
(a panel edge shared with the adjacent module, where double king studs give a
real bolting surface) — never across the opening, and only via a centered
T-junction connection. Corner port-snapping interior→exterior is disabled, and
interior doors place by T-junction only (so they can't float off another
interior module). Interior-wall placement keep-outs, as enforced in `web/js/snap.js` using the
constants in `web/js/constants.js`: contacts on the same exterior wall must be at
least `MIN_IWALL_SPACING_MM` (12") apart, a contact must be at least
`CORNER_KEEPOUT_MM` (6") from the centerline of a perpendicular exterior wall at a
building corner, and an interior wall may not run parallel to and within
`MIN_IWALL_TO_EXT_PARALLEL_MM` (12") of an exterior wall it overlaps along its length. Plain exterior walls keep the normal mid-panel
C1/C2/T blocking.

## Key concepts

- **Directional icons**: darkened border = exterior (OSB) side. Dashed border = interior wall (no OSB). N/S/E/W indicates wall facing direction.
- **Snap-to-port**: exterior modules connect at corner ports. The user controls which corners connect, determining the wall relationship at each joint.
- **T-junction snap**: interior walls snap perpendicular to exterior wall faces. Press C/T to choose blocking mode. The system auto-detects C1 vs C2 based on stud proximity and enforces the interior-wall keep-outs listed above (`MIN_IWALL_SPACING_MM`, 12", between interior walls).
- **Primary/secondary walls**: at corners, one wall runs through (primary) and the other fits between (secondary). Per OSE spec, N/S walls are primary (roof-bearing).

## Project structure

```
web/index.html           # HTML shell — loads web/js/main.js
web/js/main.js           # Entry point — wires up all modules
web/js/state.js          # Document model (entities, levels, layers) + UI state
web/js/constants.js      # Module definitions (MODULES, APERTURE_MODULES, …)
web/js/app.js            # Model-change dispatcher, tab switching
web/js/render2d.js       # 2D plan canvas (hotpath)
web/js/render3d.js       # three.js 3D preview + experiment view
web/js/snap.js           # Port snap, T-junction snap, blocking-type detection
web/js/geometry.js       # Bounding box + port positions after rotation
web/js/io.js             # JSON export / save / load
web/js/fcstd.js          # Browser FreeCAD export (BREP injection, blocking)
web/js/bom.js            # Bill-of-materials estimator
web/js/ui.js             # Toolbar / library palette / sidebar rendering
web/js/view.js           # Coordinate transforms (mm ↔ px)
web/pricing.json         # Material specs and unit prices for BOM
web/assets/lib/specs.json  # Wall framing params (generated by scripts/gen_specs.py)
compile_from_json.py     # JSON → FreeCAD compiler (Python, with blocking geometry)
export_ifc.py            # JSON → IFC4 export (Python, requires ifcopenshell)
generate_wall_library.py # Generate wall module .FCStd files from YAML
build_lib.py             # One command: validate library entries, regenerate ALL derived artifacts from them
scripts/bake_geometry.py # freecadcmd worker: bakes cad_library + per-direction .brp + volumes.json
wall_instances.yaml      # GENERATED from library/modules/*/schema.py (scripts/gen_wall_instances.py) — do not edit
library/modules/<id>/    # Authored module entries (schema.py, compiler.py, meta.yaml, expect.yaml), 17 modules
seh_lib/                 # Shared FreeCAD wall-panel builders the library entries' compilers call
ichl_wall/               # ICHL-015 framing compiler (`python3 -m ichl_wall`), instances and OC16/OC24 example packages
foundation_lib.py        # Python port of the foundation derivation (web/js/region.js + foundation_geom.js) used by compile_from_json.py
web/js/{region,foundation_geom,foundation}.js  # Build region flood-fill, foundation solids, and the Foundation trade popup
web/machines.html        # Machine workbench (web/js/machines.js, machine-core.js, machine-fcstd.js); see docs/machines.md
scripts/gen_specs.py     # Generate web/assets/lib/specs.json from YAML (no FreeCAD)
generate.sh              # Wrapper: run generate_wall_library.py via freecadcmd (cad_library only)
compile.sh               # Wrapper: run compile_from_json.py via freecadcmd
tests/                   # Parity + unit tests (no FreeCAD required); `node tests/run_js.mjs` runs every JS test
icons/                   # 24 directional SVG icons (exterior + interior walls)
cad_library/             # Generated .FCStd modules (run generate.sh)
docs/                    # Module-authoring guide, aperture framing reference, design decisions
```

## Legacy workflows

Previous compiler approaches are archived on the [`legacy`](https://github.com/OpenSourceEcology/iconic-cad/tree/legacy) branch:

| Compiler | Approach | Limitation |
|----------|----------|------------|
| `legacy/compile_house_loop.py` | Marcin's original - clusters icons into N/S/E/W runs, walks sequentially | Rectangular buildings only |
| `compile_house.py` | Port-based BFS - graph traversal with port markers in CAD files | Corner alignment bug at perpendicular connections |
| `legacy/grid-placement/compile_house_grid.py` | Grid-based placement on uniform grid | Non-square modules don't fit a grid |
| `legacy/run-based-compiler/compile_house_runs.py` | Auto-detects wall runs from SVG, connects with dimension math | Complex, fragile at inner corners |

All used the Inkscape/SVG workflow: place icons in Inkscape → parse SVG → assemble in FreeCAD. The web UI approach on `main` replaces this by letting the user control placement directly.

## Progress logs

Dated narrative entries — the design decisions, the why, and commit references
behind each milestone — live in [`docs/logs/`](docs/logs/). They are the
greppable companion to the slide decks. Start with the
[index](docs/logs/README.md) for the newest-first list.

## Design decisions

Why the tool is shaped the way it is — the no-backend constraint, framing-as-backbone, and the rejected compiler approaches — is documented in [`docs/design_decisions.md`](docs/design_decisions.md). Read it before proposing architectural changes.

## License

Licensed under the **GNU Affero General Public License v3.0** (AGPL-3.0). See [LICENSE](LICENSE) for the full text.

In short: you may use, modify, and redistribute this software freely. If you run a modified version as a network service, you must make your modified source available to users of that service under the same license. See [AUTHORS.md](AUTHORS.md) for attribution.
