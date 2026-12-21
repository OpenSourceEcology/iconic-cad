# Library Integration Plan

> **Status as of 2026-12-20.** The plan text below is the original and is not
> rewritten; where it says `wall_instances.yaml` is the authored source, the
> current state is the reverse. Evidence at the HEAD of this date:
>
> - **L1 (validate the 15 modules): done.** `library/modules/*/` holds 15 entries
>   (`schema.py`, `compiler.py`, `meta.yaml`, `expect.yaml`) and `seh_lib/` holds the
>   shared builders. CI runs the step "Validate library entry code"
>   (`python -m libtools validate-code --root . --all`) in `.github/workflows/ci.yml`,
>   and `.github/workflows/geometry-verify.yml` runs
>   `python3 -m libtools validate-output --root . --all`. The drift test is
>   `tests/test_library_drift.py`.
> - **L2 (palette from the library): done.** `build_lib.py` validates entries first
>   (`validate_entries()`), then regenerates the derived assets, and
>   `wall_instances.yaml` is now generated from the entries by
>   `scripts/gen_wall_instances.py` (CI step "Assert wall_instances.yaml is generated
>   from library entries"). The "inverting L1's drift direction" option was taken.
> - **L3 (second construction system): demonstrator present.**
>   `web/data/systems/seh.json` and `vcs12.json` exist, and
>   `scripts/bake_external_library.py` is the external-library bake step. Not
>   re-checked here beyond the files' presence.
> - **L4:** not assessed in this status line.

Goal: connect Iconic CAD (the interface) to validated part libraries built on
the [Schema Canon](https://wiki.opensourceecology.org/wiki/Schema_Canon)
structure, as implemented in
[vcs-library](https://github.com/OpenSourceEcology/vcs-library). Three
milestones, each independently shippable. Tracking issues: L1 / L2 / L3 on the
issue tracker.

Standing constraints:

- The M0 "Geometry Trust" milestone (issues #1–7) is unchanged and still the
  gate for calling any output build-ready. L1–L3 add validation and plumbing;
  they must not silently alter existing framing geometry. Where a validator
  exposes an M0-class geometry problem, record it against the relevant issue
  instead of patching around it.
- Web behavior parity: after L2 the browser app must produce byte-identical
  `specs.json` semantics and identical geometry for the existing 15 modules
  (existing parity + BREP-verify CI jobs are the judges).
- `libtools` comes from vcs-library as a dependency
  (`pip install git+https://github.com/OpenSourceEcology/vcs-library`), not a
  copy. Anything missing from libtools gets added upstream in vcs-library,
  keeping it library-agnostic.

## L1 — Validate Iconic CAD's own modules (SEH library)

Iconic CAD's 15 modules exist only as `wall_instances.yaml` entries; nothing
validates their compiled geometry beyond compiler-vs-compiler parity. L1
expresses each module as a library entry and runs both validator tiers in CI.

Layout (in this repo):

```
library/
  modules/<yaml id>/          # one entry per wall_instances.yaml instance
    schema.py                 # SCHEMA mirroring the YAML instance parameters
    compiler.py               # def compile(schema, doc) -> list; thin wrapper
    meta.yaml                 # owner: Collin DeSantis; provenance: wall_instances.yaml + wiki
    expect.yaml               # envelope, member roles/counts, overlap, params
seh_lib/                      # shared family builders the thin compilers call
```

Contracts:

- `seh_lib` reuses `generate_wall_library.py`'s geometry logic (refactor the
  reusable core into `seh_lib`, keep `generate_wall_library.py` as a thin
  caller so the existing pipeline is untouched). Entry compilers may import
  `seh_lib` (repo-local shared code is allowed here; the vcs-library
  self-contained rule applies to that repo's seeded entries, not to this one).
- A drift test (fast CI) asserts: set of entry ids == set of YAML instance
  ids, and each entry's SCHEMA parameters == the YAML instance parameters.
  `wall_instances.yaml` remains the authored source of truth in L1; entries
  are its validated projection.
- expect.yaml member-role counts come from `docs/aperture_framing_reference.md`
  and the YAML params (stud counts from spacing math). Known M0 deviations
  (e.g. single top plate, #1) get expect values matching CURRENT behavior plus
  a `known_issues` note in meta.yaml naming the M0 issue — the entry validates
  what the code does today; the M0 fix updates both together.
- CI: fast job runs `validate-code`; the existing FreeCAD job additionally
  runs `validate-output` for `library/**` / `seh_lib/**` changes.

Done when: all 15 entries pass both tiers in CI; drift test green; M0
deviations recorded not masked.

## L2 — Palette from the library

`build_lib.py` currently derives every web asset from `wall_instances.yaml`.
L2 rebases derivation onto the library entries so the palette is generated
from validated entries only.

- `build_lib.py` gains an entry-driven path: enumerate `library/modules/`,
  refuse to bake any entry that fails validation (validators become the gate
  in the asset pipeline, not just CI), then produce the same artifacts as
  today: `cad_library/*.FCStd`, `web/assets/lib/*__{n,s,e,w}.brp`,
  `specs.json`, `volumes.json`, thumbnails.
- `wall_instances.yaml` becomes generated FROM the entries (inverting L1's
  drift direction) or is retired; pick whichever keeps
  `docs/adding_modules.md`'s five-touch-point workflow simplest, and update
  that doc.
- Parity gates (existing CI) must stay green with zero geometry diffs.

Done when: `python build_lib.py --verify` passes with the entry-driven path
as default and a failing entry blocks the bake with a clear message.

## L3 — Multiple construction systems in the editor (VCS demonstrator)

The editor currently hardcodes one construction system (SEH panelized: module
widths, 16/24" OC, port derivation in `snap.js`/`constants.js`). L3 makes the
system a data question and demonstrates it by loading VCS 12-ft wall modules
from vcs-library as a second palette.

vcs-library side (upstream, done first):

- Optional `interface:` section in `meta.yaml`:
  `interface: {system: vcs12, role: wall|roof|floor|assembly, width_in, height_in, depth_in, exterior_face: -y}` for entries that are placeable
  modules. Validators treat `interface` as optional and check only internal
  consistency (dims positive, role known). Ontology doc gains an "Interface
  metadata" section.
- `libtools export-json` already emits the schema; the bake tooling consumes
  the JSON export plus BREPs compiled from the entries.

iconic-cad side:

- A system manifest per construction system:
  `web/data/systems/{seh.json,vcs12.json}` — module grid (in), stud spacing,
  wall depth, snap rules id, palette entries (id, thumb, BREP base name,
  dims). `constants.js` values used by snapping move behind the active
  manifest (SEH manifest reproduces current constants exactly).
- Bake step for external libraries: a script that, given a checkout of
  vcs-library, compiles its wall-role entries under FreeCAD, bakes
  per-direction BREPs and thumbnails into `web/assets/lib/vcs12/`, and emits
  the vcs12 manifest. VCS entries that fail validation are refused, same as
  L2.
- Editor: a system selector (project option, default SEH, stored in the
  layout doc as `project.system`). Placement, snapping, and 3D for VCS wall
  modules work at demonstrator level: corner-port snapping on the 12-ft grid.
  Explicitly out of scope for the demonstrator, disabled with visible notices
  when the VCS system is active: interior-wall blocking flow, BOM pricing,
  fab cards, foundation generation, FCStd/IFC export. Mixed-system layouts
  are rejected on load and on palette switch.
- A layout saved in one system round-trips (save/load) losslessly.

Done when: a user can pick VCS-12, place Catarina's wall modules with corner
snapping, see them in 3D, save/load the layout; SEH behavior is bit-identical
to before when SEH is active (parity CI green).

L3 implementation note: in this checkout `freecadcmd` was unavailable during
the local bake, so `scripts/bake_external_library.py` validated the vcs-library
interface entries and refreshed `vcs12.json`, but the VCS BREP and thumbnail
assets remain listed in `web/assets/lib/vcs12/ASSETS_PENDING.txt`. Until those
assets are baked, the editor preview uses manifest dimensions for VCS wall
boxes rather than parsed BREP geometry.

### Manifest systems: VCS-12 and OBI modules

A manifest system is a construction system whose palette comes from a baked
library manifest rather than from the editor's own module list.
`web/js/systems.js` lists them (`isManifestSystem`); today they are `vcs12`
and `obi`. Every manifest system gets the same demonstrator
behavior: exterior wall placement with corner snapping, wall boxes in 3D at
each module's manifest size, save/load, and visible notices for the disabled
tools (interior walls, apertures, BOM pricing, foundation trade, fab drawings,
FreeCAD and IFC export).

`obi` ("OBI modules") carries the modules of the
[Open Building Institute](https://www.openbuildinginstitute.org/library-modules/)
from [obi-library](https://github.com/OpenSourceEcology/obi-library). Every
entry of the library is baked to BREP, but the palette takes only what
exterior wall placement handles: walls 96 in tall and at least 6 in deep
(`PALETTE_RULES` in the bake script). That is the 6.5 in insulated walls in
all four widths (12 to 48 in, each a multiple of the 3 in module grid), the
greenhouse glazed, vent, door, window, plywood and chicken door walls, and the
two 2015 glazed edge walls. The 4.5 in insulated walls are OBI's interior
walls, and manifest systems place exterior walls only; stem walls are 12 to
48 in tall and sit under a wall rather than forming one. Roofs, decks, lofts
and furniture are baked for later use and are not placeable.

Projects saved while the system was called `obi_greenhouse` still open:
`canonicalSystemId` in `systems.js` maps the old id to `obi` when a file is
loaded, so the next save writes `obi`.

Bake a system's manifest and assets with `--system` (default `vcs12`):

```bash
python3 scripts/bake_external_library.py <vcs-library checkout>
python3 scripts/bake_external_library.py --system obi <obi-library checkout>
```

This writes `web/data/systems/<system>.json` and, with `freecadcmd`
available, `web/assets/lib/<system>/<id>__{north,south,east,west}.brp`,
`volumes.json` and one SVG thumbnail per palette wall. `systems.js` keeps an inline
copy of each manifest for Node tests; `tests/systems_manifest.mjs` fails if
the copy and the JSON file differ.

To add another manifest system: add its header to `SYSTEMS` in
`scripts/bake_external_library.py`, bake it, add it to `MANIFEST_SYSTEMS` and
the inline manifests in `web/js/systems.js`, and add an option to
`#opt-system` in `web/index.html`.

## Sequencing and risk

L1 → L2 strictly ordered (L2 bakes from L1's entries). The vcs-library
interface-metadata work can proceed in parallel with L1. L3 editor work
starts after L2 lands. If L3 uncovers geometry problems in VCS entries
(likely — their `expect.yaml` envelopes were derived from schema math, not
from placement in a shared coordinate frame), findings go to vcs-library
`known_issues` for the entry owner, and the demonstrator ships with whatever
subset passes.

## L4 — Custom assemblies: save to files, load into the browser

Users compose validated modules into their own assemblies and carry them as
plain files — no server, no accounts. Ownership follows the file. Tracking
issue: L4.

What can be authored in the browser is an ARRANGEMENT of validated modules
(layer: assembly). New module geometry still requires the FreeCAD bake and
validators (the workbench's job). UI copy may say "custom module"; files say
`layer: assembly` and default to `status: wip`.

Foundation — the assembly translator (pure data, heavily tested):

- `web/js/assembly_translate.js`: two inverse functions.
  `explodeAssembly(assemblySchema, systemManifest) -> entities[]` maps the
  walls/modules data dict (Catarina's cabin format: named walls with typed
  module lists, offsets, rotations) to editor entities placed relative to a
  drop origin. `composeAssembly(entities, meta) -> assemblySchema` is its
  inverse; round-trip must be lossless for supported content. Unsupported
  content (foundation, interior walls in VCS mode) is rejected with a
  message naming the entity.
- Placement of a library assembly = explode at drop position: the user gets
  individually editable modules, not a monolith.

Save ("Save as custom module"):

- Select placed modules → name + author prompt → the editor builds a zip
  that IS a library entry directory: `schema.py` (the assembly data dict,
  data-only discipline, generated as text), `compiler.py` (a copy of a
  template interpreter compiler shipped with the app — structurally the
  cabin-assembly compiler: reads SCHEMA walls/modules, delegates to family
  builders), `meta.yaml` (owner from prompt, `status: wip`, provenance
  naming the editor and system), `expect.yaml` (envelope from the selection
  bbox + tolerance; solids min_count from per-module counts; params empty),
  `<id>.json` (the canonical export-json view — this is what the browser
  reads back), `README.txt` (two lines: what this is; how to validate with
  libtools). Zip filename = entry id.

Load ("My Library"):

- Zip upload (baseline, all browsers) and directory picker where available.
  The browser parses `<id>.json` only — never executes Python. Entries whose
  modules reference unknown ids (not in the active system manifest) are
  refused with the missing ids listed. Loaded entries appear in a My Library
  palette tab with generated 2D thumbnails; placing one explodes it.
- Loaded libraries persist for the session only (no storage backend); a
  layout that used an exploded custom assembly saves/loads as ordinary
  entities, so nothing breaks when the library zip is absent.

Done when: place modules → save as custom entry → clear canvas → load the
zip → place it → identical entities return (round-trip test); the exported
zip passes `libtools validate-code` untouched on a machine with Python; SEH
and VCS parity CI stay green.
