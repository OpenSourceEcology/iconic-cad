"""Source schemas for the reusable wall workflows and their configured instances."""

import json
import math
import re
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
CATALOG = json.loads((HERE / "catalog.json").read_text())
STREAMS = CATALOG["workstreams"]
CARD = "https://github.com/OpenSourceEcology/iconic-cad/blob/63c3618e8e8ccd2e66fa2eec325c8648366fb5c6/web/data/card_templates/standard.json"
WIKI = "https://wiki.opensourceecology.org/index.php?title=ICHL-015&oldid=339171"
WORKFLOW = "https://wiki.opensourceecology.org/index.php?title=Iconic_CAD_Workflow_Example&oldid=321455"
FRAMING = "https://wiki.opensourceecology.org/index.php?title=Wall_Framing&oldid=327956"
QC_IDS = ["width", "height", "diagonal_difference", "layout_offset"]
FACES = ["left", "right", "top", "bottom", "partition"]
TEXT = {"type": "string", "minLength": 1, "maxLength": 1200}
ID = dict(TEXT, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")
POS = {"type": "number", "exclusiveMinimum": 0, "maximum": 1000000}
NONNEG = {"type": "number", "minimum": 0, "maximum": 1000000}


def obj(fields, required=None):
    return {
        "type": "object",
        "properties": fields,
        "required": list(fields if required is None else required),
        "additionalProperties": False,
    }


def array(items, limit=64, **constraints):
    return dict(type="array", items=items, maxItems=limit, **constraints)


def mapping(value):
    return {"type": "object", "additionalProperties": value, "propertyNames": ID, "maxProperties": 64}


SIGN = {"source": TEXT, "reviewer": TEXT}
FASTEN = obj(
    dict(
        SIGN,
        hardware_id=ID,
        per_joint={"type": "integer", "minimum": 1, "maximum": 100},
        installation=TEXT,
        positions_in=array(array(NONNEG, 2, minItems=2), 100),
    ),
    ["source", "reviewer", "hardware_id", "per_joint"],
)
QUOTE = obj(
    {
        "supplier": TEXT,
        "url": dict(TEXT, pattern="^https?://[^ ]+$"),
        "as_of": {"type": "string", "format": "date"},
        "unit_price_usd": NONNEG,
        "stock_length_in": {"type": "number", "minimum": 91.5, "maximum": 240},
        "units_per_pack": {"type": "integer", "minimum": 1, "maximum": 100000},
        "alternatives": array(dict(TEXT, pattern="^https?://[^ ]+$"), 6, uniqueItems=True),
        "alternatives_note": TEXT,
    },
    ["supplier", "url", "as_of", "unit_price_usd"],
)
# Each observation names its wall configuration so rotating the instance from OC16
# to OC24 cannot transfer a previously signed physical inspection to another wall.
INSPECTION = obj(
    dict(
        SIGN,
        spacing_in={"enum": [16, 24]},
        measured_in=NONNEG,
        tolerance_in=NONNEG,
        specimen=TEXT,
        method=TEXT,
    )
)
FACE_REVIEW = obj(
    dict(SIGN, mate=TEXT, alignment=TEXT, clearance_in=NONNEG, tolerance_in=NONNEG, requirement=TEXT)
)
FIELDS = {
    "schema_version": {"const": 1},
    "module_id": {"const": "ICHL-015"},
    "spacing_in": {"enum": [16, 24]},
    "drawing_dimensions": array(ID, 12, minItems=1, uniqueItems=True),
    "fastening": {"anyOf": [{"type": "null"}, FASTEN]},
    "plate_fastening": {"anyOf": [{"type": "null"}, FASTEN]},
    "stock_length_in": {"type": "number", "minimum": 91.5, "maximum": 240},
    "kerf_in": {"type": "number", "minimum": 0, "maximum": 0.5},
    "quotes": mapping(QUOTE),
    "decisions": array(obj(dict(SIGN, id=ID, reason=TEXT))),
    "inspections": obj({k: INSPECTION for k in QC_IDS}, []),
    "interface_reviews": obj({k: FACE_REVIEW for k in FACES}, []),
}
INSTANCE_SCHEMA = obj(FIELDS)
TYPE = {
    "null": type(None),
    "object": dict,
    "array": list,
    "string": str,
    "number": (int, float),
    "integer": int,
}


def validate(value, spec, path="instance"):
    """Evaluate the bounded JSON Schema vocabulary used by the definitions above."""

    def fail(message):
        raise ValueError(f"{path}: {message}")

    if "anyOf" in spec:
        branch = spec["anyOf"][0 if value is None else 1]
        return validate(value, branch, path)
    if "const" in spec and (value != spec["const"] or type(value) != type(spec["const"])):
        fail(f"expected {spec['const']!r}")
    if "enum" in spec and not any(v == value and type(value) == type(v) for v in spec["enum"]):
        fail(f"choose one of {spec['enum']}")
    kind = spec.get("type")
    if not kind:
        return
    if not isinstance(value, TYPE[kind]) or type(value) is bool:
        fail(f"expected {kind}")
    if kind == "object":
        props = spec.get("properties", {})
        missing = set(spec.get("required", [])) - set(value)
        if missing:
            fail("missing " + ", ".join(sorted(missing)))
        if len(value) > spec.get("maxProperties", 100):
            fail("too many fields")
        for key, item in value.items():
            if "propertyNames" in spec:
                validate(key, spec["propertyNames"], path + ".key")
            sub = props.get(key, spec["additionalProperties"])
            if sub is False:
                fail(f"unknown field {key!r}")
            validate(item, sub, f"{path}.{key}")
    elif kind == "array":
        if not spec.get("minItems", 0) <= len(value) <= spec["maxItems"]:
            fail("array length outside allowed range")
        for i, item in enumerate(value):
            validate(item, spec["items"], f"{path}[{i}]")
        if spec.get("uniqueItems") and len(set(value)) != len(value):
            fail("duplicate values")
    elif kind == "string":
        if not value.strip() or len(value) > spec.get("maxLength", 1200) or any(ord(c) < 32 for c in value):
            fail("enter nonempty, printable text within the field length")
        if "pattern" in spec and not re.search(spec["pattern"], value):
            fail("invalid identifier or URL")
        if spec.get("format") == "date":
            try:
                if date.fromisoformat(value).isoformat() != value:
                    fail("use YYYY-MM-DD")
            except ValueError:
                fail("use YYYY-MM-DD")
    elif kind in ("number", "integer"):
        if (type(value) is float and not math.isfinite(value)) or not spec.get(
            "minimum", -math.inf
        ) <= value <= spec.get("maximum", math.inf):
            fail("outside supported range")


def configured_instance(value):
    if not isinstance(value, dict):
        raise ValueError("instance: expected object")
    base = json.loads((HERE / "instances/OC16.json").read_text())
    # The schema permits filling optional editing controls from the reference template.
    for key in ("schema_version", "module_id", "spacing_in"):
        if key not in value:
            raise ValueError("missing " + key)
    base.update(value)
    validate(base, INSTANCE_SCHEMA)
    if len({d["id"] for d in base["decisions"]}) != len(base["decisions"]):
        raise ValueError("duplicate decision id")
    return base
