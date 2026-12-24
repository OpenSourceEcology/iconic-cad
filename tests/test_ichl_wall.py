"""Exercise the supported wall variants, pending evidence, and authoring failures."""

import csv
import json
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

from ichl_wall.__main__ import compare
from ichl_wall.compiler import compile_package
from ichl_wall.contract import HERE, configured_instance

ROOT = HERE.parent


def default(oc):
    return json.loads((HERE / "instances" / f"OC{oc}.json").read_text())


def read_csv(path):
    with path.open(newline="") as source:
        return list(csv.DictReader(source))


def resolve(key):
    return {
        "hardware_id": key,
        "per_joint": 2,
        "source": "Test fixture drawing, sheet 1",
        "reviewer": "Fixture tester",
        "positions_in": [[0.5, 1], [0.5, 3]],
        "installation": "Fixture installation rule.",
    }


class WallPackage(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    def build(self, name, config, stream=None):
        folder = self.folder / name
        folder.mkdir()
        return compile_package(config, folder, stream), folder

    def test_regenerated_references(self):
        p16, _ = self.build("a", default(16))
        p24, d24 = self.build("b", default(24))
        self.assertEqual(len(p16["workstreams"]), 11)
        self.assertEqual(len(p16["members"]), 7)
        self.assertEqual(len(p24["members"]), 6)
        self.assertEqual([m["x_in"] for m in p24["members"] if m["role"] == "stud"], [0, 24, 46.5])
        self.assertEqual(
            {s["id"] for s in p16["workstreams"] if s["status"] == "ready_for_review"},
            {"geometry", "drawings", "icons", "cuts"},
        )
        self.assertEqual(read_csv(d24 / "bom.csv")[0]["units_required"], "6")
        self.assertIsNone(p24["purchase_total_usd"])
        with ZipFile(d24 / "wall.FCStd") as archive:
            self.assertEqual(
                archive.namelist(),
                [
                    "Document.xml",
                    "plate_bottom.brp",
                    "plate_top1.brp",
                    "plate_top2.brp",
                    "stud_left.brp",
                    "stud_at24.brp",
                    "stud_right.brp",
                    "GuiDocument.xml",
                ],
            )
        for s in p16["workstreams"]:
            self.assertTrue(all(c["passed"] for c in s["checks"]), s["id"])
            self.assertTrue(all((self.folder / "a" / f).exists() for f in s["files"]))
        self.assertTrue((d24 / "qc.pdf").read_bytes().startswith(b"%PDF-"))
        self.assertTrue(
            all(q["status"] == "pending" for q in json.loads((d24 / "qc.json").read_text())["inspections"])
        )

    def test_reviewed_schedule_changes_downstream_outputs_and_rounds_packs(self):
        cfg = default(16)
        cfg.update(fastening=resolve("fixture-stud"), plate_fastening=resolve("fixture-cap"))
        cfg["quotes"] = {
            k: {
                "supplier": "Fixture",
                "url": "https://example.test/fixture",
                "as_of": "2026-11-17",
                "unit_price_usd": price,
                "units_per_pack": pack,
                "alternatives_note": "Fixture review.",
            }
            for k, price, pack in [("lumber.2x6", 5, 1), ("fixture-stud", 4, 10), ("fixture-cap", 2, 10)]
        }
        cfg["quotes"]["lumber.2x6"]["stock_length_in"] = 96
        manifest, d = self.build("with-review", cfg)
        self.assertEqual(manifest["purchase_total_usd"], "45.00")
        status = {s["id"]: s["status"] for s in manifest["workstreams"]}
        for k in ("connections", "bom", "instructions", "rationale", "cheatsheet"):
            self.assertEqual(status[k], "ready_for_review", k)
        js = json.loads((d / "connections.json").read_text())["joints"]
        self.assertEqual(len(js), 9)
        self.assertEqual(sum(len(j["positions_in"]) for j in js), 18)
        self.assertIn("fixture-stud", (d / "instructions.html").read_text())
        self.assertIn("fixture-cap", (d / "cheatsheet.svg").read_text())
        self.assertNotIn("Confirm which schedule applies.", (d / "rationale.html").read_text())
        cfg["spacing_in"] = 24
        p24, d24 = self.build("varied", cfg)
        self.assertEqual(p24["purchase_total_usd"], "40.00")
        self.assertEqual(
            next(r["units_required"] for r in read_csv(d24 / "bom.csv") if r["item_id"] == "fixture-stud"),
            "12",
        )

        cfg["stock_length_in"] = 192
        changed, folder = self.build("new-stock", cfg)
        self.assertIsNone(changed["purchase_total_usd"])
        lumber = next(r for r in read_csv(folder / "bom.csv") if r["item_id"] == "lumber.2x6")
        self.assertEqual(lumber["line_total_usd"], "")

    def test_incomplete_contact_and_false_physical_pass(self):
        cfg = default(16)
        cfg["fastening"] = resolve("fixture-stud")
        del cfg["fastening"]["positions_in"]
        cfg["inspections"]["width"] = {
            "source": "Test field note",
            "reviewer": "Fixture builder",
            "specimen": "Sample A",
            "spacing_in": 16,
            "tolerance_in": 0.125,
            "method": "Tape",
            "measured_in": 49,
        }
        m, d = self.build("fail", cfg)
        status = {s["id"]: s["status"] for s in m["workstreams"]}
        self.assertEqual(status["connections"], "blocked")
        self.assertEqual(status["qc"], "invalid")
        self.assertEqual(json.loads((d / "qc.json").read_text())["inspections"][0]["status"], "fail")
        cfg["spacing_in"] = 24
        _, d24 = self.build("other", cfg)
        self.assertEqual(json.loads((d24 / "qc.json").read_text())["inspections"][0]["status"], "pending")

        cfg["spacing_in"] = 16
        cfg.update(fastening=resolve("fixture-stud"), plate_fastening=resolve("fixture-cap"))
        m, _ = self.build("signed-connections", cfg)
        work = {s["id"]: s for s in m["workstreams"]}
        self.assertEqual(work["connections"]["status"], "ready_for_review")
        self.assertEqual(work["qc"]["status"], "invalid")
        self.assertEqual(len(work["instructions"]["gaps"]), 1)
        self.assertEqual(len(work["cheatsheet"]["gaps"]), 1)

    def test_named_selection_regeneration_and_repair(self):
        cfg = default(16)
        cfg["drawing_dimensions"] = ["stud.at16.offset"]
        a, _ = self.build("first", cfg, "drawings")
        self.assertEqual(a["workstreams"][0]["status"], "ready_for_review")
        cfg["spacing_in"] = 24
        b, d = self.build("second", cfg, "drawings")
        self.assertEqual(b["workstreams"][0]["status"], "invalid")
        self.assertIn("stud.at16.offset", b["workstreams"][0]["gaps"][0])
        self.assertFalse((d / "wall.FCStd").exists())
        cfg["drawing_dimensions"] = ["stud.at24.offset"]
        c, _ = self.build("fixed", cfg, "drawings")
        self.assertEqual(c["workstreams"][0]["status"], "ready_for_review")

    def test_drawing_draws_each_chosen_dimension_on_the_frame(self):
        for oc in (16, 24):
            with self.subTest(oc=oc):
                cfg = default(oc)
                chosen = {
                    "wall.width": (48, "48″ (4′-0″)"),
                    "wall.height": (96, "96″ (8′-0″)"),
                    "stud.right.length": (91.5, "91½″"),
                    "stud.right.offset": (46.5, "46½″"),
                    f"stud.at{oc}.offset": (oc, f"{oc}″"),
                    "plate.top2.length": (48, "48″"),
                }
                cfg["drawing_dimensions"] = [*chosen, "stud.at99.offset"]
                built, folder = self.build(f"draw{oc}", cfg, "drawings")
                self.assertEqual(built["workstreams"][0]["status"], "invalid")
                self.assertEqual(len(built["workstreams"][0]["gaps"]), 1)
                svg = ET.parse(folder / "drawing.svg").getroot()
                rects = {r.get("data-member"): r for r in svg.findall(".//{*}rect") if r.get("data-member")}
                self.assertEqual(set(rects), {m["id"] for m in built["members"]})
                # Drawn scale, taken from a plate; each line must be that long.
                scale = float(rects["plate.bottom"].get("width")) / 48
                groups = {g.get("data-feature"): g for g in svg.findall(".//{*}g")}
                self.assertEqual(set(groups), {*chosen, "stud.at99.offset"})
                for key, (value, printed) in chosen.items():
                    g = groups[key]
                    self.assertEqual(float(g.get("data-value-in")), value)
                    self.assertEqual([t.text for t in g.findall("{*}text")], [printed])
                    main = [n for n in g.findall("{*}line") if n.get("stroke-width") == "0.8"]
                    self.assertEqual(len(main), 1)
                    ends = [float(main[0].get(k)) for k in ("x1", "y1", "x2", "y2")]
                    length = abs(ends[2] - ends[0]) + abs(ends[3] - ends[1])
                    self.assertAlmostEqual(length, value * scale, delta=0.05)
                self.assertIsNone(groups["stud.at99.offset"].get("data-value-in"))
                self.assertIn("not on this wall", groups["stud.at99.offset"].find("{*}text").text)

    def test_drawing_shows_framing_only_and_no_fastener(self):
        cfg = default(16)
        cfg.update(fastening=resolve("fixture-stud"), plate_fastening=resolve("fixture-cap"))
        for name, config in [("open", default(16)), ("chosen", cfg)]:
            _, folder = self.build(name, config, "drawings")
            svg = (folder / "drawing.svg").read_text(encoding="utf-8")
            self.assertNotRegex(
                svg.lower(), r"sheath|osb|wrap|insulat|r-19|gasket|screw|nail|t25|bolt|staple|fixture|fasten"
            )

    def test_reproducibility_and_corruption(self):
        _, a = self.build("one", default(16))
        _, b = self.build("two", default(16))
        self.assertEqual(compare(a, b), [])
        (a / "cuts.csv").write_text("truncated")
        self.assertEqual(compare(a, b), ["Changed: cuts.csv"])

    def test_invalid_inputs_and_no_partial_output(self):
        for field, value in [
            ("spacing_in", 17),
            ("spacing_in", True),
            ("kerf_in", float("nan")),
            ("drawing_dimensions", ["wall.width", "wall.width"]),
            ("unknown", False),
        ]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                configured_instance(dict(default(16), **{field: value}))
        bad = self.folder / "bad.json"
        bad.write_text(
            json.dumps(dict(default(16), fastening=dict(resolve("fixture"), positions_in=[[0, 2], [1, 1]])))
        )
        dest = self.folder / "output"
        result = subprocess.run(
            [sys.executable, "-m", "ichl_wall", "build", "--instance", str(bad), "--out", str(dest)],
            check=False,
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("inside the contact face", result.stderr)
        self.assertFalse(dest.exists())
