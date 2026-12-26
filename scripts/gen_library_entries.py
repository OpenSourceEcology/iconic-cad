#!/usr/bin/env python3
"""Generate libtools library entries from wall_instances.yaml."""

from __future__ import annotations

import argparse
import difflib
import pprint
import re
import shutil
import sys
import tempfile
from collections import Counter
from pathlib import Path

import yaml

from aperture_envelope import validate_aperture_envelopes


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
SOURCE_YAML = ROOT / "wall_instances.yaml"
MODULE_DIR = ROOT / "library" / "modules"
WIKI_SOURCE = "https://wiki.opensourceecology.org/wiki/Wall_instances.yaml"
ENTRY_FILES = ("schema.py", "compiler.py", "meta.yaml", "expect.yaml")


LUMBER_ACTUAL_IN = {
    "2x2": (1.5, 1.5),
    "2x3": (1.5, 2.5),
    "2x4": (1.5, 3.5),
    "2x6": (1.5, 5.5),
    "2x8": (1.5, 7.25),
    "2x10": (1.5, 9.25),
    "2x12": (1.5, 11.25),
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true", help="fail if generated entries drift")
    args = parser.parse_args()

    instances = load_instances()
    if args.verify:
        return verify(instances)

    write_entries(MODULE_DIR, instances, clean=True)
    return 0


def load_instances() -> list[dict]:
    with SOURCE_YAML.open("r", encoding="utf-8") as f:
        instances = yaml.safe_load(f)["instances"]
    validate_aperture_envelopes(instances)
    return instances


def verify(instances: list[dict]) -> int:
    with tempfile.TemporaryDirectory() as tmp:
        generated = Path(tmp) / "modules"
        write_entries(generated, instances, clean=False)
        diffs = collect_diffs(generated, MODULE_DIR)
        if diffs:
            sys.stderr.write("library/modules is out of sync with wall_instances.yaml\n")
            sys.stderr.write("\n".join(diffs))
            return 1
    return 0


def write_entries(root: Path, instances: list[dict], clean: bool) -> None:
    if clean and root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True, exist_ok=True)

    expected_ids = {inst["id"] for inst in instances}
    if clean:
        for child in root.iterdir():
            if child.is_dir() and child.name not in expected_ids:
                shutil.rmtree(child)

    for inst in instances:
        entry_dir = root / inst["id"]
        entry_dir.mkdir(parents=True, exist_ok=True)
        write_text(entry_dir / "schema.py", schema_py(inst))
        write_text(entry_dir / "compiler.py", compiler_py())
        write_yaml(entry_dir / "meta.yaml", meta_yaml(inst))
        write_yaml(entry_dir / "expect.yaml", expect_yaml(inst))


def collect_diffs(generated: Path, committed: Path) -> list[str]:
    diffs = []
    entry_names = {p.name for p in generated.iterdir() if p.is_dir()} | {
        p.name for p in committed.iterdir() if p.is_dir()
    }
    paths = [
        Path(entry_name) / file_name
        for entry_name in sorted(entry_names)
        for file_name in ENTRY_FILES
    ]
    for rel in paths:
        left = generated / rel
        right = committed / rel
        left_text = left.read_text(encoding="utf-8") if left.exists() else ""
        right_text = right.read_text(encoding="utf-8") if right.exists() else ""
        if left_text == right_text:
            continue
        diffs.extend(
            difflib.unified_diff(
                right_text.splitlines(),
                left_text.splitlines(),
                fromfile=f"library/modules/{rel}",
                tofile=f"generated/{rel}",
                lineterm="",
            )
        )
    return [line + "\n" for line in diffs]


def schema_py(inst: dict) -> str:
    schema = {
        "schema_name": schema_name(inst),
        "units": "in",
        "document_name": inst["id"],
        "family": inst["family"],
        "parameters": pairs_literal(inst["parameters"]),
    }
    schema.update(validator_params(inst))
    body = pprint.pformat(schema, width=88, sort_dicts=False)
    return f'"""Generated schema for {inst["id"]}."""\n\nSCHEMA = {body}\n'


def compiler_py() -> str:
    return """from seh_lib import build_instance_into_doc, instance_from_schema


def compile(schema, doc):
    instance = instance_from_schema(schema)
    build_instance_into_doc(instance, doc)
    return list(doc.Objects)
"""


def meta_yaml(inst: dict) -> dict:
    meta = {
        "id": inst["id"],
        "layer": "module",
        "title": inst["id"].replace("_", " ").title(),
        "owner": "Collin DeSantis",
        "license": "OSE",
        "version": "0.1.0",
        "status": "active",
        "provenance": {
            "author": "Collin DeSantis",
            "source_file": "wall_instances.yaml",
            "source": WIKI_SOURCE,
        },
        "slots": {
            "icon": None,
            "fab_drawing": None,
            "bom": None,
            "cheatsheet": None,
        },
    }
    issues = known_issues(inst)
    if issues:
        meta["known_issues"] = issues
    return meta


def expect_yaml(inst: dict) -> dict:
    p = inst["parameters"]
    width_in = p["nominal_width_ft"] * 12.0
    height_in = p["nominal_height_ft"] * 12.0
    _stud_t, stud_depth = LUMBER_ACTUAL_IN[p["stud_lumber_nominal"]]
    osb = p["osb_thickness_in"]
    roles = role_counts(inst)

    return {
        "envelope": {
            "bbox_in": {
                "x": [0.0, round(width_in, 6)],
                "y": [round(-osb, 6), round(stud_depth, 6)],
                "z": [0.0, round(height_in, 6)],
            },
            "tolerance_in": 0.05,
        },
        "solids": {
            "min_count": sum(role["count"] for role in roles),
            "roles": roles,
        },
        "overlap": {
            "tolerance_in3": 0.01,
            "allowed_contact": allowed_contacts(inst),
        },
        "params": param_rules(inst),
    }


def role_counts(inst: dict) -> list[dict]:
    p = inst["parameters"]
    if "aperture" in p:
        return aperture_role_counts(inst)
    return plain_wall_role_counts(inst)


def plain_wall_role_counts(inst: dict) -> list[dict]:
    p = inst["parameters"]
    width_in = p["nominal_width_ft"] * 12.0
    st, _sd = LUMBER_ACTUAL_IN[p["stud_lumber_nominal"]]
    stud_count = len(stud_positions(width_in, st, p["stud_spacing_oc_in"]))
    roles = [
        {"pattern": "bottom_plate", "count": 1},
        {"pattern": "top_plate*", "count": p["top_plate_count"]},
        {"pattern": "stud_*", "count": stud_count},
    ]
    if p["osb_thickness_in"] > 0:
        roles.append({"pattern": "osb_panel", "count": 1})
    roles.append({"pattern": "port_*", "count": 2})
    return roles


def house_role_counts(inst: dict) -> list[dict]:
    """Role counts for a house wall, read from the member list it is built from."""
    from seh_lib.wall_builder import boxes_from_members, members_for

    counts = Counter(re.sub(r"_(left|right|\d+)$", "", box[0]) for box in boxes_from_members(members_for(inst["id"]), 1.0))
    roles = [{"pattern": f"{name}*", "count": count} for name, count in counts.items()]
    return [*roles, {"pattern": "osb_panel", "count": 1}, {"pattern": "port_*", "count": 2}]


def aperture_role_counts(inst: dict) -> list[dict]:
    p = inst["parameters"]
    if "frame" in p:
        return house_role_counts(inst)
    a = p["aperture"]
    width_in = p["nominal_width_ft"] * 12.0
    height_in = p["nominal_height_ft"] * 12.0
    st, _sd = LUMBER_ACTUAL_IN[p["stud_lumber_nominal"]]
    _hdr_t, hdr_depth = LUMBER_ACTUAL_IN[a["header_lumber_nominal"]]
    ro_w = a["rough_opening_width_in"]
    ro_h = a["rough_opening_height_in"]
    sill_top = a.get("sill_height_in", 0) or 0
    is_window = a["type"] == "window" and sill_top > 0

    # docs/aperture_framing_reference.md: exterior aperture panels use a
    # double top plate; the measured non-bearing interior door uses one.
    # Full-height vertical members stop at the underside of that authored stack.
    # docs/aperture_framing_reference.md "Interior 2x4 door": the non-bearing
    # interior door has no jacks; full-height inner studs frame the opening and
    # a single flat header (1.5 in vertical) sits at the RO top.
    interior = p["osb_thickness_in"] == 0
    top_plate_z = height_in - p["top_plate_count"] * st
    ro_top = sill_top + ro_h
    header_top = ro_top + (st if interior else hdr_depth)
    cripple_count = len(
        cripple_x_positions(width_in, st, p["stud_spacing_oc_in"], (width_in - ro_w) / 2.0, (width_in + ro_w) / 2.0)
    )
    # A gap thinner than a stud gets no cripples (OSE, December 2026).
    top_cripple_count = cripple_count if top_plate_z - header_top >= st else 0

    roles = [
        {"pattern": "bottom_plate*", "count": 1 if is_window else 2},
        {"pattern": "top_plate*", "count": p["top_plate_count"]},
        {"pattern": "king_stud_*", "count": 2},
        {"pattern": "stud_*" if interior else "jack_stud_*", "count": 2},
        {"pattern": "header", "count": 1},
    ]
    if top_cripple_count:
        roles.append({"pattern": "top_cripple_*", "count": top_cripple_count})

    if is_window:
        # docs/aperture_framing_reference.md: windows add a sill, lower
        # OC-grid cripples, a subheader just above the sole plate when the
        # lower zone is tall enough, and horizontal blocking every 24 inches
        # upward from the top of that subheader.
        lower_top = sill_top - st
        lower_bot = st
        roles.append({"pattern": "sill", "count": 1})
        has_subheader = lower_top - lower_bot > st + (1.0 / 25.4)
        if has_subheader:
            roles.append({"pattern": "subheader", "count": 1})
        cripple_bot = lower_bot + (st if has_subheader else 0)
        if lower_top - cripple_bot > (1.0 / 25.4):
            roles.append({"pattern": "lower_cripple_*", "count": cripple_count})
        blocking = 0
        z = cripple_bot + 24.0
        while z + st < lower_top - (1.0 / 25.4):
            blocking += 1
            z += 24.0
        if blocking:
            roles.append({"pattern": "blocking_*", "count": blocking})

    if p["osb_thickness_in"] > 0:
        roles.append({"pattern": "osb_panel", "count": 1})
    roles.append({"pattern": "port_*", "count": 2})
    return roles


def validator_params(inst: dict) -> dict:
    p = inst["parameters"]
    params = {
        "module_width_in": p["nominal_width_ft"] * 12.0,
        "module_height_in": p["nominal_height_ft"] * 12.0,
        "stud_spacing_in": p["stud_spacing_oc_in"],
        "top_plate_count": p["top_plate_count"],
        "osb_thickness_in": p["osb_thickness_in"],
    }
    if "aperture" in p:
        a = p["aperture"]
        params.update(
            {
                "rough_opening_width_in": a["rough_opening_width_in"],
                "rough_opening_height_in": a["rough_opening_height_in"],
                "sill_height_in": a["sill_height_in"],
                "header_plies": a["header_plies"],
            }
        )
    return params


def param_rules(inst: dict) -> list[dict]:
    rules = []
    for key, value in validator_params(inst).items():
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            rules.append({"key": key, "min": value, "max": value})
    return rules


def known_issues(inst: dict) -> list[str]:
    p = inst["parameters"]
    issues = []
    if "aperture" in p and p["osb_thickness_in"] > 0:
        issues.append(
            "CAD-AUD-005: current exterior aperture geometry cuts the OSB opening in CAD; expect.yaml records current behavior."
        )
    aperture = p.get("aperture") or {}
    if "frame" in p:
        issues.append(
            "Framed as the Seed Eco-Home 4 model, with one top plate: the second goes on in the field, across the panel joints. OSB is one sheet with the opening cut out; the house model's sheet joints are not drawn."
        )
        return issues
    if aperture.get("type") == "double_door":
        issues.append(
            "SOL-01 follow-up: the exterior double door requires two top plates, but its 83 in rough opening plus 2x12 header does not fit below a double stack in the 96 in envelope. It remains single-plate pending an explicit envelope/header decision."
        )
    if aperture.get("type") == "garage":
        issues.append(
            "SOL-03: the exterior garage requires two top plates, but its 84 in rough opening plus 2x12 header does not fit the 96 in envelope. It remains single-plate pending an explicit envelope/header decision; the header intersects that plate (408.375 in3)."
        )
    if inst["id"] == "idoor_4x8_2x4_38x83":
        issues.append(
            "CAD-AUD-010: interior door follows the measured docs/aperture_framing_reference.md layout (no jacks, full-height inner studs, flat 2x4 header) except stud/cripple lengths (theoretical 96 in panel vs measured precut 95.62 in) and cripple x (16 in OC vs measured 15.50/31.00); both conflict with other written rules and are pinned in tests/aperture_reference.mjs."
        )
    return issues


def allowed_contacts(inst: dict) -> list[list[str]]:
    # The garage header reaches into the top plate (SOL-03). Keep that separate
    # known intersection allowlisted until its envelope/header policy is ruled.
    aperture = inst["parameters"].get("aperture")
    if not aperture:
        return []
    if aperture.get("type") == "garage":
        return [["top_plate", "header"]]
    return []


def pairs_literal(value):
    if isinstance(value, dict):
        return tuple((key, pairs_literal(child)) for key, child in value.items())
    return value


def stud_positions(width_in: float, stud_thick_in: float, spacing_oc_in: float) -> list[float]:
    pos = [0.0]
    right_edge = width_in - stud_thick_in
    cur = spacing_oc_in
    while cur + stud_thick_in <= right_edge:
        pos.append(cur)
        cur += spacing_oc_in
    if pos[-1] != right_edge:
        pos.append(right_edge)
    return pos


def cripple_x_positions(width_in, st_in, spacing_in, lo_in, hi_in):
    xs = [
        x
        for x in stud_positions(width_in, st_in, spacing_in)
        if lo_in < x and x + st_in < hi_in
    ]
    if not xs:
        xs = [(lo_in + hi_in) / 2.0 - st_in / 2.0]
    return xs


def schema_name(inst: dict) -> str:
    return "".join(part.capitalize() for part in inst["family"].split("_"))


def write_text(path: Path, text: str) -> None:
    path.write_text(text, encoding="utf-8")


def write_yaml(path: Path, data: dict) -> None:
    path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(main())
