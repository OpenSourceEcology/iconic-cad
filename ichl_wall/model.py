"""Derive the eleven wall assets from one named frame and its editable decisions."""

import json
import math
import subprocess
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal

from .contract import CARD, FACES, FRAMING, HERE, QC_IDS, WIKI, WORKFLOW


def run_node(script, *args):
    """Run one of this package's Node scripts against Iconic CAD's own modules."""
    try:
        return subprocess.run(
            ["node", str(HERE / script), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=30,
            check=True,
        ).stdout
    except FileNotFoundError as exc:
        raise ValueError("Node.js 20.19+ is required for Iconic CAD's framing generator") from exc
    except subprocess.CalledProcessError as exc:
        raise ValueError(f"Iconic CAD {script} failed: " + exc.stderr.strip()) from exc


def compile_geometry(spacing):
    return json.loads(run_node("geometry.mjs", str(spacing)))


def drawing(spacing, selected):
    """The framing sheet, drawn by the app's own fab-card renderer."""
    return run_node("sheet.mjs", str(spacing), json.dumps(selected))


def features(members):
    result = [
        {
            "id": "wall.width",
            "label": "Wall width",
            "value_in": max(m["x_in"] + m["width_in"] for m in members),
        },
        {
            "id": "wall.height",
            "label": "Wall height",
            "value_in": max(m["z_in"] + m["height_in"] for m in members),
        },
    ]
    for m in members:
        result.append(
            {"id": m["id"] + ".length", "label": m["id"] + " cut length", "value_in": m["length_in"]}
        )
        if m["role"] == "stud":
            result.append(
                {"id": m["id"] + ".offset", "label": m["id"] + " left-edge offset", "value_in": m["x_in"]}
            )
    return result


def connections(members, instance):
    joints = []

    def add(a, b, rule, origin, extent, z_normal):
        choice = instance[rule]
        count = choice["per_joint"] if choice else None
        positions = choice.get("positions_in", []) if choice else []
        issues = []
        if not choice:
            issues.append("Review hardware identity and count for " + rule + ".")
        elif len({tuple(p) for p in positions}) != len(positions) or any(
            not 0 < x < extent[0] or not 0 < y < extent[1] for x, y in positions
        ):
            raise ValueError(rule + ".positions_in must be distinct points inside the contact face")
        elif len(positions) != count or not choice.get("installation"):
            issues.append(
                "Record installation rule and one local contact-face position per fastener for " + rule + "."
            )
        joints.append(
            {
                "id": a + "--" + b,
                "members": [a, b],
                "rule": rule,
                "origin_in": origin,
                "normal_z": z_normal,
                "interface": "internal.stud_plate" if rule == "fastening" else "internal.plate_lap",
                "hardware_id": choice["hardware_id"] if choice else None,
                "count": count,
                "positions_in": [[origin[0] + x, origin[1] + y, origin[2]] for x, y in positions],
                "review": choice,
                "gaps": issues,
            }
        )

    for m in members:
        if m["role"] == "stud":
            add(
                m["id"],
                "plate.bottom",
                "fastening",
                [m["x_in"], 0, m["z_in"]],
                [m["width_in"], m["depth_in"]],
                1,
            )
            add(
                m["id"],
                "plate.top1",
                "fastening",
                [m["x_in"], 0, m["z_in"] + m["height_in"]],
                [m["width_in"], m["depth_in"]],
                -1,
            )
    top = next(m for m in members if m["id"] == "plate.top2")
    add(
        "plate.top1",
        "plate.top2",
        "plate_fastening",
        [0, 0, top["z_in"]],
        [top["width_in"], top["depth_in"]],
        -1,
    )
    return joints


def plan_cuts(members, instance):
    """First-fit decreasing by finished length. Each offcut consumes one declared saw kerf."""
    size, kerf = instance["stock_length_in"], instance["kerf_in"]
    boards, cuts = [], []
    for m in sorted(members, key=lambda row: (-row["length_in"], row["id"])):
        length = m["length_in"]
        for i, left in enumerate(boards + [size]):
            waste = 0 if math.isclose(left, length, abs_tol=1e-8) else kerf
            if left + 1e-8 < length + waste:
                continue
            if i == len(boards):
                boards.append(size)
            boards[i] = round(left - length - waste, 8)
            cuts.append(
                {
                    "member_id": m["id"],
                    "stock_id": f"board-{i + 1:02d}",
                    "spec": "2x6",
                    "stock_length_in": size,
                    "finished_in": length,
                    "kerf_in": waste,
                    "remaining_after_cut_in": boards[i],
                }
            )
            break
        else:
            raise ValueError(f"Stock is too short to cut {m['id']} with the specified kerf")
    return cuts


def purchase_list(cuts, joints, instance):
    counts = Counter({"lumber.2x6": len({r["stock_id"] for r in cuts})})
    for joint in joints:
        if joint["hardware_id"]:
            if joint["hardware_id"] == "lumber.2x6":
                raise ValueError("hardware_id collides with the lumber stock identifier")
            counts[joint["hardware_id"]] += joint["count"]
    rows, gaps = [], []
    for item, qty in sorted(counts.items()):
        quote = instance["quotes"].get(item)
        if item == "lumber.2x6" and quote and quote.get("stock_length_in") != instance["stock_length_in"]:
            gaps.append(f"Source lumber.2x6 at the selected {instance['stock_length_in']:g} in stock length.")
            quote = None
        description = (
            f"2x6 x {instance['stock_length_in']:g} in boards"
            if item == "lumber.2x6"
            else "internal fasteners"
        )
        pack = quote.get("units_per_pack", 1) if quote else 1
        packs = math.ceil(qty / pack)
        price = Decimal(str(quote["unit_price_usd"])) if quote else None
        cost = (price * packs).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if quote else None
        if not quote:
            gaps.append(f"Supply a dated USD supplier quote for {item}.")
        elif len(set(quote.get("alternatives", [])) - {quote["url"]}) < 2 and not quote.get(
            "alternatives_note"
        ):
            gaps.append(f"Add alternative suppliers for {item} or document unavailable alternatives.")
        rows.append(
            {
                "item_id": item,
                "description": description,
                "units_required": qty,
                "units_per_pack": pack,
                "packs": packs,
                "supplier": quote["supplier"] if quote else "",
                "url": quote["url"] if quote else "",
                "as_of": quote["as_of"] if quote else "",
                "pack_price_usd": str(price) if quote else "",
                "line_total_usd": str(cost) if quote else "",
                "alternatives": " ".join(quote.get("alternatives", [])) if quote else "",
                "alternatives_note": quote.get("alternatives_note", "") if quote else "",
            }
        )
    if any(j["count"] is None for j in joints):
        gaps.append("Purchasing total is incomplete until both joint quantities are resolved.")
    total = None if gaps else str(sum(Decimal(r["line_total_usd"]) for r in rows))
    return rows, gaps, total


def quality(instance):
    targets = {"width": 48, "height": 96, "diagonal_difference": 0, "layout_offset": 0}
    methods = {
        "width": "Measure across the outer stud faces.",
        "height": "Measure across the bottom and cap plates.",
        "diagonal_difference": "Measure both diagonals; record their absolute difference.",
        "layout_offset": "Check every stud left-edge offset against the drawing; record the maximum absolute error.",
    }
    result = []
    for key in QC_IDS:
        obs = instance["inspections"].get(key)
        applies = obs and obs["spacing_in"] == instance["spacing_in"]
        status = "pending"
        if applies:
            status = (
                "pass" if abs(obs["measured_in"] - targets[key]) <= obs["tolerance_in"] + 1e-9 else "fail"
            )
        result.append(
            {
                "id": key,
                "method": methods[key],
                "target_in": targets[key],
                "status": status,
                "observation": obs if applies else None,
            }
        )
    return result


def rationale(instance):
    rows = [
        {
            "id": "scope",
            "reason": "Model the plain frame. Keep sheathing and insulation as adjoining systems.",
            "source": WIKI,
        },
        {
            "id": "spacing",
            "reason": f"This wall uses the registry's OC{instance['spacing_in']} variant.",
            "source": WIKI,
        },
        {
            "id": "height",
            "reason": "The framing guide ties the eight-foot module height to stock panel lengths.",
            "source": FRAMING,
        },
        {
            "id": "fastening-evidence",
            "reason": (
                "The wall card names T25 screws. The older workflow describes ring-shank nails for wood framing. "
                + (
                    "The contributed stud-to-plate choice and its source are recorded below."
                    if instance["fastening"]
                    else "Confirm which schedule applies."
                )
            ),
            "source": CARD,
            "other_source": WORKFLOW,
        },
    ]
    for key in ["fastening", "plate_fastening"]:
        if instance[key]:
            r = instance[key]
            rows.append(
                {
                    "id": "selected." + key,
                    "reason": f"{r['hardware_id']}, {r['per_joint']} per joint",
                    "source": r["source"],
                    "reviewer": r["reviewer"],
                }
            )
    rows.append(
        {
            "id": "stock-plan",
            "reason": f"Stock planning assumes {instance['stock_length_in']:g}-inch boards and {instance['kerf_in']:g}-inch saw kerf. The cut list uses first-fit decreasing packing and charges a kerf whenever a cut leaves an offcut.",
            "source": "Editable project stock_length_in and kerf_in fields",
        }
    )
    rows.extend(instance["decisions"])
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("decision ID collides with a required design decision")
    return rows


def procedure(members, joints, cuts, observations):
    steps = [
        {
            "id": "cut",
            "after": [],
            "members": [r["member_id"] for r in cuts],
            "text": "Label each board and cut its pieces in the cuts.csv sequence.",
            "tools": ["saw", "tape measure"],
        },
        {
            "id": "layout",
            "after": ["cut"],
            "members": ["plate.bottom", "plate.top1"],
            "text": "Lay out the stud left edges from the left reference face at "
            + ", ".join(f"{m['x_in']:g}" for m in members if m["role"] == "stud")
            + " inches.",
            "tools": ["square", "tape measure"],
        },
    ]
    for rule, id_, pred, verb in [
        ("fastening", "join-studs", "layout", "Attach studs to the bottom and first top plate"),
        ("plate_fastening", "cap", "join-studs", "Attach the second top plate"),
    ]:
        group = [j for j in joints if j["rule"] == rule]
        decision = group[0]["review"]
        detail = (
            (
                f"{decision['per_joint']} × {decision['hardware_id']} at each joint. "
                + decision.get("installation", "Installation detail pending.")
            )
            if decision
            else "Hardware schedule pending review."
        )
        steps.append(
            {
                "id": id_,
                "after": [pred],
                "text": verb + ". " + detail,
                "tools": [],
                "members": sorted({m for j in group for m in j["members"]}),
                "joints": [j["id"] for j in group],
            }
        )
    steps.append(
        {
            "id": "inspect",
            "after": ["cap"],
            "members": [],
            "text": "Record the four measurements in qc.json.",
            "tools": ["square", "tape measure"],
            "checks": [q["id"] for q in observations],
        }
    )
    return steps


def interface_records(instance):
    specs = {
        "left": ("x-", 0, "ICHL-015/right"),
        "right": ("x+", 48, "ICHL-015/left"),
        "top": ("z+", 96, "ICHL-017 or ICHL-024"),
        "bottom": ("z-", 0, "ICHL-004 or ICHL-007"),
        "partition": ("y+", 5.5, "ICHL-023"),
    }
    return [
        {
            "id": f"ICHL-015/{f}",
            "face": f,
            "normal": specs[f][0],
            "datum_in": specs[f][1],
            "candidate_mate": specs[f][2],
            "side_profile_in": [5.5, 96] if f in ("left", "right") else None,
            "source": WIKI,
            "review": instance["interface_reviews"].get(f),
        }
        for f in FACES
    ]


def side_mate(a, b):
    return (a["face"], b["face"]) in {("left", "right"), ("right", "left")} and a["side_profile_in"] == b[
        "side_profile_in"
    ]
