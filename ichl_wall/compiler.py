"""Compile the bounded wall family and inspect the artifacts that were written."""

import hashlib
import json

from .contract import (
    CARD,
    CATALOG,
    FIELDS,
    FRAMING,
    STREAMS,
    WIKI,
    WORKFLOW,
    configured_instance,
    obj,
)
from .documents import csv_text, drawing, field_sheet, icon, page, text_pdf, write_fcstd
from .model import (
    compile_geometry,
    connections,
    features,
    interface_records,
    plan_cuts,
    procedure,
    purchase_list,
    quality,
    rationale,
)
from .validation import validate_outputs


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def compile_package(raw, out, selected=None):
    cfg = configured_instance(raw)
    spacing = cfg["spacing_in"]
    title = "ICHL-015-OC" + str(spacing)
    cad = compile_geometry(spacing)
    members = cad["members"]
    dims = features(members)
    joints = connections(members, cfg)
    cuts = plan_cuts(members, cfg)
    rows, quote_gaps, total = purchase_list(cuts, joints, cfg)
    qc = quality(cfg)
    steps = procedure(members, joints, cuts, qc)
    reasons = rationale(cfg)
    faces = interface_records(cfg)
    documents = {
        "rationale": (
            "design rationale",
            [
                (
                    v["id"],
                    v["reason"]
                    + " Source: "
                    + v["source"]
                    + (" | Also: " + v["other_source"] if v.get("other_source") else ""),
                )
                for v in reasons
            ],
        ),
        "instructions": (
            "build instructions",
            [
                (
                    f"{i}. {s['id']}",
                    s["text"] + (" Tools: " + ", ".join(s["tools"]) + "." if s["tools"] else ""),
                )
                for i, s in enumerate(steps, 1)
            ],
        ),
        "qc": (
            "inspection record",
            [
                (
                    q["id"],
                    q["method"]
                    + f" Target {q['target_in']:g} in. "
                    + q["status"]
                    + ". "
                    + (
                        json.dumps(q["observation"], ensure_ascii=False)
                        if q["observation"]
                        else "Awaiting measurements."
                    ),
                )
                for q in qc
            ],
        ),
    }
    for name, (subtitle, sections) in documents.items():
        (out / (name + ".html")).write_text(page(title + " " + subtitle, sections), encoding="utf-8")
        (out / (name + ".pdf")).write_bytes(text_pdf(title + " " + subtitle, sections))
    raw_files = {
        "bom.csv": csv_text(rows),
        "cuts.csv": csv_text(cuts),
        "cheatsheet.svg": field_sheet(cfg, cuts, joints, steps, qc),
        "drawing.svg": drawing(members, dims, cfg["drawing_dimensions"]),
        "icon.svg": icon(spacing),
    }
    json_files = {
        "geometry.json": {"units": "in", "frame": "X across, Y depth, Z up", "members": members},
        "connections.json": {"units": "in", "joints": joints},
        "instructions.json": {"steps": steps},
        "interfaces.json": {
            "units": "in",
            "faces": faces,
            "internal": ["internal.stud_plate", "internal.plate_lap"],
        },
        "qc.json": {"inspections": qc},
        "rationale.json": {"decisions": reasons},
        "purchase_summary.json": {"currency": "USD", "total_usd": total, "gaps": quote_gaps},
    }
    for name, content in raw_files.items():
        (out / name).write_text(content, encoding="utf-8")
    for name, data in json_files.items():
        write_json(out / name, data)
    write_fcstd(out / "wall.FCStd", cad["files"])
    checks, gap_map = validate_outputs(out, cfg, dims)
    streams = []
    (out / "definitions").mkdir()
    (out / "instances").mkdir()
    for definition in STREAMS:
        k = definition["id"]
        keys = list(dict.fromkeys(["schema_version", "module_id", "spacing_in", *definition["inputs"]]))
        schema_file = f"definitions/{k}.schema.json"
        instance_file = f"instances/{k}.json"
        write_json(
            out / schema_file,
            dict(
                obj({key: FIELDS[key] for key in keys}),
                title=definition["title"],
                **{"$schema": "https://json-schema.org/draft/2020-12/schema"},
            ),
        )
        write_json(out / instance_file, {key: cfg[key] for key in keys})
        failures = [name for name, passed in checks[k] if not passed]
        gaps = gap_map.get(k, [])
        streams.append(
            {
                "id": k,
                "title": definition["title"],
                "dependencies": definition["dependencies"],
                "status": "invalid" if failures else "blocked" if gaps else "ready_for_review",
                "files": [*definition["files"], schema_file, instance_file],
                "checks": [{"name": name, "passed": bool(passed)} for name, passed in checks[k]],
                "gaps": gaps,
            }
        )
    if selected:
        streams = [s for s in streams if s["id"] == selected]
        keep = {name for s in streams for name in s["files"]}
        for path in out.rglob("*"):
            if path.is_file() and path.relative_to(out).as_posix() not in keep:
                path.unlink()
    write_json(out / "instance.json", cfg)
    manifest = {
        "module_id": CATALOG["module_id"],
        "schema_version": 1,
        "variant": title,
        "spacing_in": spacing,
        "workstreams": streams,
        "members": members,
        "available_dimensions": dims,
        "purchase_total_usd": total,
        "sources": [WIKI, CARD, WORKFLOW, FRAMING],
        "review_status": "unreviewed",
        "hashes": {
            p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(out.rglob("*"))
            if p.is_file()
        },
    }
    write_json(out / "manifest.json", manifest)
    return manifest
