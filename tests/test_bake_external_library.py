"""scripts/bake_external_library.py: per-system manifests (no FreeCAD needed)."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_script():
    spec = importlib.util.spec_from_file_location(
        "bake_external_library_under_test", ROOT / "scripts" / "bake_external_library.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _wall(entry_id, width_in=48.0):
    return {
        "id": entry_id,
        "title": entry_id.replace("_", " "),
        "interface": {"system": "x", "role": "wall", "width_in": width_in,
                      "height_in": 96.0, "depth_in": 6.0, "exterior_face": "-y"},
    }


def test_default_paths_are_vcs12():
    bake = _load_script()
    assert bake.OUT_DIR == ROOT / "web" / "assets" / "lib" / "vcs12"
    assert bake.MANIFEST_PATH == ROOT / "web" / "data" / "systems" / "vcs12.json"


def test_set_system_moves_output_paths():
    bake = _load_script()
    bake.set_system("obi_greenhouse")
    assert bake.OUT_DIR == ROOT / "web" / "assets" / "lib" / "obi_greenhouse"
    assert bake.MANIFEST_PATH == ROOT / "web" / "data" / "systems" / "obi_greenhouse.json"


def test_vcs12_manifest_header_unchanged():
    bake = _load_script()
    manifest = bake.system_manifest("vcs12", [_wall("extwall_standard")])
    assert list(manifest) == ["id", "label", "module_grid_in", "stud_spacing_in", "wall_depth_in", "palette"]
    assert {k: v for k, v in manifest.items() if k != "palette"} == {
        "id": "vcs12",
        "label": "VCS 12-ft Demonstrator",
        "module_grid_in": 12,
        "stud_spacing_in": 24,
        "wall_depth_in": 6,
    }
    assert manifest["palette"][0]["thumb"] == "assets/lib/vcs12/extwall_standard.svg"
    assert manifest["palette"][0]["brep_base"] == "assets/lib/vcs12/extwall_standard"


def test_committed_obi_manifest_matches_bake_header():
    bake = _load_script()
    committed = json.loads((ROOT / "web" / "data" / "systems" / "obi_greenhouse.json").read_text())
    header = {k: v for k, v in committed.items() if k != "palette"}
    assert header == {"id": "obi_greenhouse", **bake.SYSTEMS["obi_greenhouse"]}
    for item in committed["palette"]:
        assert item["thumb"] == f"assets/lib/obi_greenhouse/{item['id']}.svg"
        assert item["brep_base"] == f"assets/lib/obi_greenhouse/{item['id']}"

