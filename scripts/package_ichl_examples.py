"""Regenerate the two downloadable example wall packages using the normal CAD CLI."""

from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]


def main():
    examples = ROOT / "ichl_wall/examples"
    examples.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=examples) as scratch:
        for variant in ("OC16", "OC24"):
            folder = Path(scratch) / variant
            subprocess.run(
                [sys.executable, "-m", "ichl_wall", "build", "--instance",
                 f"ichl_wall/instances/{variant}.json", "--out", str(folder)],
                cwd=ROOT, check=True,
            )
            output = folder.with_suffix(".zip")
            with ZipFile(output, "w") as archive:
                for src in sorted(p for p in folder.rglob("*") if p.is_file()):
                    entry = ZipInfo(src.relative_to(folder).as_posix())
                    entry.compress_type = ZIP_DEFLATED
                    entry.external_attr = 0o100644 << 16
                    archive.writestr(entry, src.read_bytes())
            output.replace(examples / output.name)


if __name__ == "__main__":
    main()
