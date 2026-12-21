#!/usr/bin/env python3
"""
Bake placeable part-library entries into Iconic CAD editor assets.

Usage:
    scripts/bake_external_library.py <path-to-vcs-library-checkout>
    scripts/bake_external_library.py --system obi <path-to-obi-library-checkout>

--system picks the construction system (default vcs12). The script uses the
checkout's installed/importable libtools package to discover entries whose
interface metadata names that system, validates them with validate-code, and
writes web/data/systems/<system>.json with the placeable wall entries as the
palette. When freecadcmd is available it also compiles every entry of the
system (walls, ceilings, roofs, floors and assemblies) and bakes per-direction
BREP assets into web/assets/lib/<system>/, with each entry's volume in
volumes.json. Only walls that pass the system's palette rule are placeable;
everything else is baked but stays out of the palette.

Libraries: vcs12 from https://github.com/OpenSourceEcology/vcs-library,
obi from https://github.com/OpenSourceEcology/obi-library.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from textwrap import dedent

REPO_ROOT = Path(__file__).resolve().parents[1]
DIRECTIONS = ("north", "south", "east", "west")

# Manifest header per construction system. The palette comes from the library.
SYSTEMS = {
    "vcs12": {
        "label": "VCS 12-ft Demonstrator",
        "module_grid_in": 12,
        "stud_spacing_in": 24,
        "wall_depth_in": 6,
    },
    "obi": {
        "label": "OBI modules",
        "module_grid_in": 3,
        "stud_spacing_in": 24,
        "wall_depth_in": 6.5,
    },
}
BAKED_ROLES = {"wall", "ceiling", "roof", "floor", "assembly"}

# Which wall entries join the palette. Manifest systems place exterior walls
# only, and placement assumes a full-storey wall. OBI's library also has 4.5 in
# interior walls and short stem walls; those stay out of the palette. Systems
# without a rule take every wall entry.
PALETTE_RULES = {
    "obi": {"min_height_in": 96.0, "min_depth_in": 6.0},
}

OUT_DIR = REPO_ROOT / "web" / "assets" / "lib" / "vcs12"
MANIFEST_PATH = REPO_ROOT / "web" / "data" / "systems" / "vcs12.json"


def set_system(system_id: str) -> None:
    global OUT_DIR, MANIFEST_PATH
    OUT_DIR = REPO_ROOT / "web" / "assets" / "lib" / system_id
    MANIFEST_PATH = REPO_ROOT / "web" / "data" / "systems" / f"{system_id}.json"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("library_root", type=Path)
    ap.add_argument("--system", default="vcs12", choices=sorted(SYSTEMS),
                    help="construction system id to bake (default vcs12)")
    ap.add_argument("--no-thumbs", action="store_true", help="skip thumbnail generation")
    args = ap.parse_args()
    system_id = args.system
    set_system(system_id)

    lib_root = args.library_root.resolve()
    if not (lib_root / "library").is_dir():
      fail(f"not a part-library checkout: {lib_root}")

    sys.path.insert(0, str(lib_root))
    from libtools.export_json import export_entry
    from libtools.registry import discover

    entries = discover(lib_root)
    exported = [export_entry(e) for e in entries]
    placeable = [
        (entry, data) for entry, data in zip(entries, exported)
        if (data.get("interface") or {}).get("system") == system_id
        and (data.get("interface") or {}).get("role") in BAKED_ROLES
    ]
    if not any(data["interface"]["role"] == "wall" for _, data in placeable):
        fail(f"no {system_id} wall interface entries found")

    validate_ids = [data["id"] for _, data in placeable]
    validate_code(lib_root, validate_ids)

    wall_entries = palette_entries(system_id, [data for _, data in placeable])
    manifest = system_manifest(system_id, wall_entries)
    write_json(MANIFEST_PATH, manifest)
    print(f"wrote {MANIFEST_PATH.relative_to(REPO_ROOT)} ({len(wall_entries)} wall modules, "
          f"{len(validate_ids)} entries baked)")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    freecadcmd = shutil.which(os.environ.get("FREECADCMD", "freecadcmd"))
    if not freecadcmd:
        write_pending(validate_ids, "freecadcmd not found; BREP and thumbnail assets were not baked")
        print("freecadcmd not found; wrote manifest only")
        return 0

    bake_geometry(freecadcmd, lib_root, validate_ids)
    if args.no_thumbs:
        write_pending(validate_ids, "thumbnail bake skipped; BREP assets were baked")
        print("thumbnail bake skipped")
    else:
        write_placeholder_svgs(wall_entries)
        print("wrote placeholder SVG thumbnails; replace with rendered PNGs when the viewer bake is available")
    return 0


def fail(msg: str) -> None:
    print("ERROR: " + msg, file=sys.stderr)
    raise SystemExit(1)


def validate_code(root: Path, ids: list[str]) -> None:
    with tempfile.TemporaryDirectory(prefix="iconic-vcs-reports-") as reports:
        cmd = [
            sys.executable, "-m", "libtools", "validate-code",
            "--root", str(root),
            "--reports-dir", reports,
            *ids,
        ]
        print("[validate] " + " ".join(cmd))
        res = subprocess.run(cmd, cwd=REPO_ROOT)
    if res.returncode != 0:
        fail("validate-code failed; refusing to bake library assets")


def palette_entries(system_id: str, entries: list[dict]) -> list[dict]:
    """The wall entries a system places, by its PALETTE_RULES row."""
    rule = PALETTE_RULES.get(system_id, {})
    walls = []
    for data in entries:
        iface = data["interface"]
        if iface["role"] != "wall":
            continue
        if float(iface["height_in"]) < rule.get("min_height_in", 0.0):
            continue
        if float(iface["depth_in"]) < rule.get("min_depth_in", 0.0):
            continue
        walls.append(data)
    return walls


def system_manifest(system_id: str, wall_entries: list[dict]) -> dict:
    palette = []
    for data in sorted(wall_entries, key=lambda d: d["id"]):
        iface = data["interface"]
        palette.append({
            "id": data["id"],
            "label": data.get("title") or data["id"],
            "thumb": f"assets/lib/{system_id}/{data['id']}.svg",
            "brep_base": f"assets/lib/{system_id}/{data['id']}",
            "width_in": float(iface["width_in"]),
            "height_in": float(iface["height_in"]),
            "depth_in": float(iface["depth_in"]),
            "exterior_face": iface["exterior_face"],
        })
    return {"id": system_id, **SYSTEMS[system_id], "palette": palette}


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def write_pending(ids: list[str], reason: str) -> None:
    lines = [reason, "", "Pending assets:"]
    for entry_id in ids:
        for direction in DIRECTIONS:
            lines.append(f"- {entry_id}__{direction}.brp")
        lines.append(f"- {entry_id}.svg")
    (OUT_DIR / "ASSETS_PENDING.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def bake_geometry(freecadcmd: str, lib_root: Path, ids: list[str]) -> None:
    driver = dedent(
        r'''
        import importlib.util
        import os
        from pathlib import Path
        import sys

        root = Path(os.environ["VCS_LIBRARY_ROOT"]).resolve()
        out_dir = Path(os.environ["ICONIC_VCS_OUT"]).resolve()
        ids = os.environ["ICONIC_VCS_IDS"].split(",")
        sys.path.insert(0, os.environ["ICONIC_LIBTOOLS_PARENT"])
        sys.path.insert(0, str(root))

        import FreeCAD as App
        import Part
        from libtools.registry import discover, load_schema

        ROT = {"north": 0.0, "east": 90.0, "south": 180.0, "west": 270.0}

        def load_compiler(path):
            spec = importlib.util.spec_from_file_location("_vcs_compiler_" + path.parent.name, path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod

        def entry_shape(doc):
            shapes = []
            for obj in doc.Objects:
                shape = getattr(obj, "Shape", None)
                solids = getattr(shape, "Solids", None) if shape is not None else None
                if shape is not None and solids:
                    shapes.append(shape.copy())
            if not shapes:
                raise RuntimeError("compiled document produced no solids")
            return Part.makeCompound(shapes)

        def bake_dir(shape, rot):
            s = shape.copy()
            s.rotate(App.Vector(0, 0, 0), App.Vector(0, 0, 1), rot)
            bb = s.BoundBox
            s.translate(App.Vector(-bb.XMin, -bb.YMin, -bb.ZMin))
            return s.mirror(App.Vector(0, 0, 0), App.Vector(0, 1, 0))

        entries = {entry.id: entry for entry in discover(root)}
        out_dir.mkdir(parents=True, exist_ok=True)
        volumes = {}
        for entry_id in ids:
            entry = entries[entry_id]
            schema = load_schema(entry)
            compiler = load_compiler(entry.compiler_path)
            doc = App.newDocument(schema["document_name"])
            compiler.compile(schema, doc)
            doc.recompute()
            shape = entry_shape(doc)
            volumes[entry_id] = int(round(shape.Volume))
            for direction, rot in ROT.items():
                bake_dir(shape, rot).exportBrep(str(out_dir / f"{entry_id}__{direction}.brp"))
            App.closeDocument(doc.Name)
            print(f"baked {entry_id}")

        import json
        (out_dir / "volumes.json").write_text(json.dumps(volumes, indent=2) + "\n", encoding="utf-8")
        '''
    )
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as f:
        f.write(driver)
        driver_path = f.name
    env = os.environ.copy()
    env["VCS_LIBRARY_ROOT"] = str(lib_root)
    env["ICONIC_VCS_OUT"] = str(OUT_DIR)
    env["ICONIC_VCS_IDS"] = ",".join(ids)
    import libtools
    env["ICONIC_LIBTOOLS_PARENT"] = str(Path(libtools.__file__).resolve().parent.parent)
    cmd = [freecadcmd, driver_path]
    print("[geometry] " + " ".join(cmd))
    try:
        res = subprocess.run(cmd, cwd=REPO_ROOT, env=env)
    finally:
        Path(driver_path).unlink(missing_ok=True)
    if res.returncode != 0:
        fail("freecadcmd bake failed")


def write_placeholder_svgs(wall_entries: list[dict]) -> None:
    for data in wall_entries:
        iface = data["interface"]
        w = float(iface["width_in"])
        h = float(iface["height_in"])
        label = data["id"].replace("_", " ")
        svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90">
  <rect width="120" height="90" fill="#111828"/>
  <rect x="18" y="18" width="84" height="44" rx="2" fill="#2a3a5c" stroke="#4fc3f7" stroke-width="2"/>
  <rect x="18" y="18" width="84" height="8" fill="#4fc3f7" opacity="0.28"/>
  <text x="60" y="74" text-anchor="middle" fill="#ddeeff" font-size="8" font-family="monospace">{label}</text>
  <text x="60" y="84" text-anchor="middle" fill="#8a93a8" font-size="7" font-family="monospace">{w:g} x {h:g} in</text>
</svg>
'''
        (OUT_DIR / f"{data['id']}.svg").write_text(svg, encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(main())
