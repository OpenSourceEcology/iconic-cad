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
    bake.set_system("obi")
    assert bake.OUT_DIR == ROOT / "web" / "assets" / "lib" / "obi"
    assert bake.MANIFEST_PATH == ROOT / "web" / "data" / "systems" / "obi.json"


def test_obi_greenhouse_is_no_longer_a_bake_system():
    bake = _load_script()
    assert "obi" in bake.SYSTEMS
    assert "obi_greenhouse" not in bake.SYSTEMS
    assert bake.SYSTEMS["obi"]["label"] == "OBI modules"


def test_every_role_is_baked():
    bake = _load_script()
    assert bake.BAKED_ROLES == {"wall", "ceiling", "roof", "floor", "assembly"}


def _entry(entry_id, role, height_in=96.0, depth_in=6.5):
    data = _wall(entry_id)
    data["interface"].update({"role": role, "height_in": height_in, "depth_in": depth_in})
    return data


def test_obi_palette_takes_full_height_exterior_walls_only():
    bake = _load_script()
    entries = [
        _entry("insulated_wall_4x8x6_5", "wall"),
        _entry("insulated_wall_1x8x6_5", "wall"),
        _entry("plywood_wall_48", "wall", depth_in=6.0),
        _entry("insulated_wall_4x8x4_5", "wall", depth_in=4.5),
        _entry("insulated_stem_wall_2x4x6_5", "wall", height_in=24.0),
        _entry("insulated_roof_4x8x6_5", "roof"),
        _entry("multipurpose_deck_4x8_boards", "floor"),
        _entry("wood_table_30x50", "assembly"),
    ]
    ids = [d["id"] for d in bake.palette_entries("obi", entries)]
    assert ids == ["insulated_wall_4x8x6_5", "insulated_wall_1x8x6_5", "plywood_wall_48"]


def test_vcs12_palette_keeps_every_wall():
    bake = _load_script()
    entries = [_entry("extwall_front_rake", "wall", height_in=60.0, depth_in=6.0),
               _entry("extwall_standard", "wall", depth_in=6.0),
               _entry("ceiling_attic_storage", "ceiling")]
    ids = [d["id"] for d in bake.palette_entries("vcs12", entries)]
    assert ids == ["extwall_front_rake", "extwall_standard"]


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
    committed = json.loads((ROOT / "web" / "data" / "systems" / "obi.json").read_text())
    header = {k: v for k, v in committed.items() if k != "palette"}
    assert header == {"id": "obi", **bake.SYSTEMS["obi"]}
    for item in committed["palette"]:
        assert item["thumb"] == f"assets/lib/obi/{item['id']}.svg"
        assert item["brep_base"] == f"assets/lib/obi/{item['id']}"
        assert item["height_in"] >= bake.PALETTE_RULES["obi"]["min_height_in"]
        assert item["depth_in"] >= bake.PALETTE_RULES["obi"]["min_depth_in"]
