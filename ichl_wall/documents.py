"""Render the framing package in portable, inspectable formats."""

import csv
import io
import textwrap
import xml.etree.ElementTree as ET
from collections import Counter
from html import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def csv_text(rows):
    buf = io.StringIO(newline="")
    writer = csv.DictWriter(buf, fieldnames=rows[0].keys(), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def write_fcstd(path, files):
    with ZipFile(path, "w") as archive:
        # FreeCAD restores BREP files in the declaration order in Document.xml.
        names = ["Document.xml", *(n for n in files if n.endswith(".brp")), "GuiDocument.xml"]
        for name in names:
            content = files[name]
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, content)


def page(title, sections):
    body = "".join("<h2>" + escape(k) + "</h2><p>" + escape(v) + "</p>" for k, v in sections)
    return (
        "<!doctype html><html lang='en'><meta charset='utf-8'><title>" + escape(title) + "</title>"
        "<style>body{max-width:48em;margin:2em auto;font:16px/1.45 system-ui} h2{font-size:1.1em}"
        "@media print{body{margin:1cm}}</style><main><h1>"
        + escape(title)
        + "</h1>"
        + body
        + "</main></html>\n"
    )


def root(w, h, title):
    svg = ET.Element(
        "svg",
        {
            "xmlns": "http://www.w3.org/2000/svg",
            "viewBox": f"0 0 {w} {h}",
            "width": str(w),
            "height": str(h),
            "role": "img",
        },
    )
    ET.SubElement(svg, "title").text = title
    ET.SubElement(svg, "rect", {"width": "100%", "height": "100%", "fill": "white"})
    return svg


def elem(parent, tag, **attrs):
    return ET.SubElement(parent, tag, {k: str(v) for k, v in attrs.items()})


def label(parent, x, y, s, size=13):
    elem(
        parent, "text", x=x, y=y, fill="#172d32", **{"font-family": "sans-serif", "font-size": size}
    ).text = str(s)


def drawing(members, features, selected):
    height = max(590, 160 + len(selected) * 45)
    svg = root(860, height, "Wall framing fabrication drawing")
    label(svg, 24, 32, "ICHL-015 | Frame elevation and side view", 20)
    scale, base, left = 4.7, 530, 48
    for m in members:
        dim = {
            "x": left + m["x_in"] * scale,
            "y": base - (m["z_in"] + m["height_in"]) * scale,
            "width": m["width_in"] * scale,
            "height": m["height_in"] * scale,
        }
        elem(svg, "rect", **dim, stroke="#193435", fill="#d8b78c", **{"data-member": m["id"]})
        elem(
            svg,
            "rect",
            x=347 + m["y_in"] * scale,
            y=dim["y"],
            width=m["depth_in"] * scale,
            height=dim["height"],
            stroke="#193435",
            fill="#d8b78c",
        )
    label(svg, left, 555, "Front • X/Z")
    label(svg, 328, 555, "Side • Y/Z")
    label(svg, 410, 64, "Selected dimensions · inches", 16)
    by_id = {f["id"]: f for f in features}
    for i, k in enumerate(selected):
        g = elem(svg, "g", **{"data-feature": k})
        if k not in by_id:
            label(g, 410, 96 + i * 45, k + " — missing feature")
            continue
        f = by_id[k]
        g.set("data-value-in", str(f["value_in"]))
        label(g, 410, 96 + i * 45, f["label"] + f" = {f['value_in']:g} in")
        # Associate a selected dimension visually with its named feature.
        if k.startswith("wall."):
            x1, z1, x2, z2 = (0, -2, 48, -2) if k.endswith("width") else (-2, 0, -2, 96)
        else:
            member_id, axis = k.rsplit(".", 1)
            m = next(m for m in members if m["id"] == member_id)
            x, z = m["x_in"], m["z_in"]
            if axis == "offset":
                x1, z1, x2, z2 = 0, z + 6, x, z + 6
            elif m["role"] == "stud":
                x1, z1, x2, z2 = x + 0.75, z, x + 0.75, z + m["height_in"]
            else:
                x1, z1, x2, z2 = x, z + 0.75, x + m["width_in"], z + 0.75
        for x, z in [(x1, z1), (x2, z2)]:
            elem(g, "circle", cx=left + x * scale, cy=base - z * scale, r=2.5, fill="#b64c22")
        elem(
            g,
            "line",
            x1=left + x1 * scale,
            y1=base - z1 * scale,
            x2=left + x2 * scale,
            y2=base - z2 * scale,
            stroke="#b64c22",
            **{"stroke-width": 1.4},
        )
    return ET.tostring(svg, encoding="unicode")


def icon(spacing):
    svg = root(128, 128, "ICHL-015 wall framing")
    svg.set("data-module-id", "ICHL-015")
    svg.set("data-spacing-in", str(spacing))
    svg.set("data-width-in", "48")
    svg.set("data-height-in", "96")
    elem(svg, "rect", x=2, y=2, width=124, height=124, stroke="black", fill="none", **{"stroke-width": 3})
    label(svg, 9, 20, "ICHL-015", 15)
    label(svg, 9, 39, "48 × 96 in · 2×6", 13)
    for x in [0, *range(spacing, 47, spacing), 46.5]:
        elem(svg, "rect", x=16 + x * 2, y=49, width=3, height=45, fill="#704c30")
    for y in (46, 94):
        elem(svg, "rect", x=16, y=y, width=96, height=3, fill="#704c30")
    label(svg, 9, 117, f"{spacing} in OC", 14)
    return ET.tostring(svg, encoding="unicode")


def field_sheet(instance, cuts, joints, steps, qc):
    grouped = Counter(r["finished_in"] for r in cuts)
    n_boards = len({r["stock_id"] for r in cuts})
    rows = [
        f"ICHL-015 • OC{instance['spacing_in']} • Framing field sheet",
        "Draft for review | Pieces and cuts",
        f"{n_boards} boards of 2×6 stock at {instance['stock_length_in']:g} in. Saw kerf {instance['kerf_in']:g} in.",
    ]
    rows.extend(f"{count} × {length:g} in" for length, count in sorted(grouped.items()))
    rows += ["Internal joint schedule"]
    for rule in ("fastening", "plate_fastening"):
        js = [j for j in joints if j["rule"] == rule]
        summary = (
            (str(sum(j["count"] for j in js)) + " × " + js[0]["hardware_id"])
            if js[0]["review"]
            else "hardware pending review"
        )
        rows.append(f"{len(js)} {rule.replace('_', ' ')} joints • {summary}")
    tools = sorted({tool for s in steps for tool in s["tools"]})
    rows += ["Tools • " + ", ".join(tools), "Sequence"]
    for i, s in enumerate(steps):
        rows.extend(textwrap.wrap(f"{i + 1}. {s['text']}", 78))
    rows += ["Quality checks"]
    for q in qc:
        rows.append(f"{q['id']} • target {q['target_in']:g} in • {q['status']}")
    svg = root(790, 56 + 24 * len(rows), "ICHL-015 field sheet")
    for i, row in enumerate(rows):
        label(svg, 25, 32 + 24 * i, row, 19 if i == 0 else 15)
    return ET.tostring(svg, encoding="unicode")


def text_pdf(title, sections):
    """Write a deterministic Letter-sized PDF with a standard WinAnsi font."""
    lines = []
    for heading, body in sections:
        lines.extend([(heading, True), *((s, False) for s in textwrap.wrap(body, 85)), ("", False)])
    pages = [lines[i : i + 42] for i in range(0, len(lines), 42)] or [[]]
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ]

    def escaped(s):
        # Keep non-Western observations legible as Unicode code points; the
        # accompanying HTML/JSON retains verbatim contributor text and source URLs.
        s = "".join(c if can_be_winansi(c) else f"[U+{ord(c):04X}]" for c in s)
        return s.encode("cp1252").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")

    def put(s, font, pts, y):
        return (
            b"BT /"
            + font
            + b" "
            + str(pts).encode()
            + b" Tf 42 "
            + str(y).encode()
            + b" Td ("
            + escaped(s)
            + b") Tj ET\n"
        )

    kids = []
    for number, lines_on_page in enumerate(pages, 1):
        i = len(objects) + 1
        kids.append(f"{i} 0 R")
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents {i + 1} 0 R >>".encode()
        )
        stream = put(title, b"B", 17, 742)
        for row, (s, bold) in enumerate(lines_on_page):
            stream += put(s, b"B" if bold else b"R", 10, 706 - row * 15)
        stream += put(f"ICHL-015  |  Review copy  |  {number} / {len(pages)}", b"R", 9, 34)
        objects.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"endstream")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for i, content in enumerate(objects, 1):
        offsets.append(buf.tell())
        buf.write(f"{i} 0 obj\n".encode() + content + b"\nendobj\n")
    xref = buf.tell()
    buf.write(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for v in offsets[1:]:
        buf.write(f"{v:010d} 00000 n \n".encode())
    buf.write(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return buf.getvalue()


def can_be_winansi(char):
    try:
        char.encode("cp1252")
        return True
    except UnicodeEncodeError:
        return False
