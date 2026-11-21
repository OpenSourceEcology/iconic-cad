"""Reopen the generated OC16 and OC24 FCStd documents in a FreeCAD Python environment."""

import argparse
from math import isclose
from pathlib import Path

import FreeCAD


def check_document(path, spacing):
    # Independent inspection of the solids as FreeCAD reads them. Dimensions here
    # specify the bounded software example, pending comparison to a built wall.
    document = FreeCAD.openDocument(str(path.resolve()))
    try:
        document.recompute()
        parts = {obj.Label: obj.Shape for obj in document.Objects if hasattr(obj, "Shape")}
        expected = {
            "plate.bottom": (0, 0, 0, 48, 5.5, 1.5),
            "plate.top1": (0, 0, 93, 48, 5.5, 1.5),
            "plate.top2": (0, 0, 94.5, 48, 5.5, 1.5),
            "stud.left": (0, 0, 1.5, 1.5, 5.5, 91.5),
            "stud.right": (46.5, 0, 1.5, 1.5, 5.5, 91.5),
        }
        for location in range(spacing, 48, spacing):
            expected[f"stud.at{location}"] = (location, 0, 1.5, 1.5, 5.5, 91.5)
        if set(parts) != set(expected) or len(document.Objects) != len(expected):
            raise ValueError(f"Unexpected member inventory in {path}: {list(parts)}")
        for name, shape in parts.items():
            bounds = shape.BoundBox
            observed = (bounds.XMin, bounds.YMin, bounds.ZMin, bounds.XLength, bounds.YLength, bounds.ZLength)
            if len(shape.Solids) != 1 or not shape.isValid():
                raise ValueError(f"{path}: {name} is not one valid solid")
            if not all(isclose(mm, inch * 25.4, abs_tol=0.002) for mm, inch in zip(observed, expected[name])):
                raise ValueError(f"{path}: incorrect {name} bounds (mm) {observed}")
        print(f"OC{spacing}: reopened {len(parts)} named framing solids; all placements and dimensions verified.")
    finally:
        FreeCAD.closeDocument(document.Name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("oc16", type=Path)
    parser.add_argument("oc24", type=Path)
    args = parser.parse_args()
    check_document(args.oc16, 16)
    check_document(args.oc24, 24)
