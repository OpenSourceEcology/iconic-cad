"""Inspect serialized wall assets against the module requirements and named references."""

import csv
import json
import math
import xml.etree.ElementTree as ET
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from zipfile import ZipFile

from .model import side_mate


def xml_nodes(path, tag):
    return ET.parse(path).getroot().findall(".//{*}" + tag)


def read_csv(path):
    with path.open(newline="", encoding="utf-8") as source:
        return list(csv.DictReader(source))


def validate_outputs(out, cfg, dims):
    def load(name):
        return json.loads((out / name).read_text(encoding="utf-8"))

    spacing = cfg["spacing_in"]
    title = f"ICHL-015-OC{spacing}"
    members = load("geometry.json")["members"]
    joints = load("connections.json")["joints"]
    reasons = load("rationale.json")["decisions"]
    faces = load("interfaces.json")["faces"]
    steps = load("instructions.json")["steps"]
    qc = load("qc.json")["inspections"]
    cuts = read_csv(out / "cuts.csv")
    summary = load("purchase_summary.json")
    quote_gaps = summary["gaps"]
    ids = {m["id"] for m in members}
    # The reference fixtures are specified independently of the JS enumerator.
    x_fixture = [0, 16, 32, 46.5] if spacing == 16 else [0, 24, 46.5]
    with ZipFile(out / "wall.FCStd") as archive:
        declared = ET.fromstring(archive.read("Document.xml")).findall("./Objects/Object")
        brps = {n for n in archive.namelist() if n.endswith(".brp")}
        cad_ok = (
            brps == {o.get("name") + ".brp" for o in declared} == {k.replace(".", "_") + ".brp" for k in ids}
        )
    member_ok = (
        [m["x_in"] for m in members if m["role"] == "stud"] == x_fixture
        and len(members) == len(x_fixture) + 3
        and all(m["depth_in"] == 5.5 for m in members)
        and all(
            (m["z_in"], m["height_in"], m["width_in"]) == (1.5, 91.5, 1.5)
            for m in members
            if m["role"] == "stud"
        )
        and [(m["z_in"], m["height_in"], m["width_in"]) for m in members if m["role"] != "stud"]
        == [(0, 1.5, 48), (93, 1.5, 48), (94.5, 1.5, 48)]
    )
    cut_rows = read_csv(out / "cuts.csv")
    cut_ids = Counter(r["member_id"] for r in cut_rows)
    stock_ok = True
    for stock in {r["stock_id"] for r in cut_rows}:
        board = [r for r in cut_rows if r["stock_id"] == stock]
        used = sum(float(r["finished_in"]) + float(r["kerf_in"]) for r in board)
        stock_ok &= abs(used + float(board[-1]["remaining_after_cut_in"]) - cfg["stock_length_in"]) < 1e-7
    parsed_bom = read_csv(out / "bom.csv")
    hardware_counts = Counter()
    for j in joints:
        if j["count"] is not None:
            hardware_counts[j["hardware_id"]] += j["count"]
    price_arithmetic = True
    amount = Decimal("0.00")
    for row in parsed_bom:
        packs = math.ceil(int(row["units_required"]) / int(row["units_per_pack"]))
        if int(row["packs"]) != packs:
            price_arithmetic = False
        if row["pack_price_usd"]:
            subtotal = (Decimal(row["pack_price_usd"]) * packs).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            price_arithmetic &= subtotal == Decimal(row["line_total_usd"])
            amount += subtotal
    price_arithmetic &= (
        summary["total_usd"] is None if quote_gaps else Decimal(summary["total_usd"]) == amount
    )
    quoted_counts = {
        r["item_id"]: int(r["units_required"]) for r in parsed_bom if r["item_id"] != "lumber.2x6"
    }
    observed_ids = {
        n.get("data-member") for n in xml_nodes(out / "drawing.svg", "rect") if n.get("data-member")
    }
    refs = {d["id"]: d["value_in"] for d in dims}
    missing = [d for d in cfg["drawing_dimensions"] if d not in refs]
    draw_nodes = xml_nodes(out / "drawing.svg", "g")
    draw_measures = {
        n.get("data-feature"): float(n.get("data-value-in")) for n in draw_nodes if n.get("data-value-in")
    }
    icon_node = ET.parse(out / "icon.svg").getroot()
    icon_text = [n.text for n in xml_nodes(out / "icon.svg", "text")]
    sheet_text = [n.text for n in xml_nodes(out / "cheatsheet.svg", "text")]
    joint_gaps = list(dict.fromkeys(g for j in joints for g in j["gaps"]))
    gap_map = {
        "connections": joint_gaps,
        "bom": quote_gaps,
        "instructions": joint_gaps.copy(),
        "cheatsheet": joint_gaps.copy(),
        "rationale": ["Review the competing framing schedules and record the selected source."]
        if cfg["fastening"] is None
        else [],
        "qc": [
            f"{q['id']}: collect signed measurements and a sourced tolerance."
            for q in qc
            if q["status"] == "pending"
        ],
        "interfaces": [
            f"{f['id']}: review the mating detail, tolerance, clearance and alignment."
            for f in faces
            if not f["review"]
        ],
        "drawings": [f"{k}: select a feature present in {title}." for k in missing],
    }
    checks = {
        "geometry": [
            ("Framing dimensions, plate stack and stud placement match the bounded fixture", member_ok),
            ("Native CAD contains each named framing solid", cad_ok),
        ],
        "connections": [
            (
                "Every contact references two framing members",
                all(len(set(j["members"])) == 2 and set(j["members"]) <= ids for j in joints),
            ),
            ("Both ends of each stud and the plate lap have a joint", len(joints) == 2 * len(x_fixture) + 1),
        ],
        "rationale": [
            (
                "Decision identifiers are unique and required decisions cite evidence",
                all(r["source"] and r["reason"] for r in reasons)
                and len(reasons) == len({r["id"] for r in reasons}),
            )
        ],
        "bom": [
            (
                "Lumber quantity equals the count of allocated boards",
                int(next(r["units_required"] for r in parsed_bom if r["item_id"] == "lumber.2x6"))
                == len({r["stock_id"] for r in cut_rows}),
            ),
            ("Hardware quantities reconcile to specified joints", dict(hardware_counts) == quoted_counts),
            ("Pack quantities, line prices and complete purchase total reconcile", price_arithmetic),
        ],
        "instructions": [
            (
                "Each named piece has an installation operation",
                {m for s in steps if s["id"] in ("join-studs", "cap") for m in s["members"]} == ids,
            ),
            (
                "Step dependencies are ordered",
                all(set(s["after"]) <= {o["id"] for o in steps[:i]} for i, s in enumerate(steps)),
            ),
        ],
        "drawings": [
            ("Elevation names every frame member", observed_ids == ids),
            (
                "Selected named dimensions exist and parse to current geometry",
                not missing and draw_measures == {k: refs[k] for k in cfg["drawing_dimensions"] if k in refs},
            ),
        ],
        "cheatsheet": [
            (
                "Every cut group and physical check appears on the field sheet",
                all(
                    f"{n} × {length:g} in" in sheet_text
                    for length, n in Counter(float(r["finished_in"]) for r in cuts).items()
                )
                and all(any(line.startswith(q["id"] + " •") for line in sheet_text) for q in qc),
            )
        ],
        "cuts": [
            (
                "Each modeled piece has exactly one cut of its modeled length",
                cut_ids == Counter(ids)
                and all(
                    float(r["finished_in"])
                    == next(m["length_in"] for m in members if m["id"] == r["member_id"])
                    for r in cut_rows
                ),
            ),
            ("Stock length reconciles to finished lengths, kerf and remaining offcut", stock_ok),
        ],
        "qc": [
            (
                "Only signed observations for this configuration receive a result",
                all((q["observation"] is None) == (q["status"] == "pending") for q in qc),
            ),
            (
                "Entered observations satisfy their specified tolerances",
                all(q["status"] != "fail" for q in qc),
            ),
        ],
        "interfaces": [
            ("Opposing side profiles mate nominally", side_mate(faces[0], faces[1])),
            (
                "Two left faces and a mismatched profile are rejected",
                not side_mate(faces[0], faces[0])
                and not side_mate(faces[0], dict(faces[1], side_profile_in=[3.5, 96])),
            ),
        ],
        "icons": [
            (
                "Visible SVG values agree with machine-readable module, width, height and spacing",
                icon_node.get("data-module-id") in icon_text
                and f"{icon_node.get('data-spacing-in')} in OC" in icon_text
                and icon_node.get("data-spacing-in") == str(spacing)
                and f"{icon_node.get('data-width-in')} × {icon_node.get('data-height-in')} in · 2×6"
                in icon_text,
            )
        ],
    }
    # Surface any invalid upstream result on the field material that reproduces it.
    if any(q["status"] == "fail" for q in qc):
        gap_map["cheatsheet"].append("A recorded QC measurement failed; inspect qc.json.")
        gap_map["instructions"].append("A recorded QC measurement failed; inspect qc.json.")
    gap_map["qc"].extend(
        q["id"] + ": recorded measurement is outside tolerance." for q in qc if q["status"] == "fail"
    )
    return checks, gap_map
