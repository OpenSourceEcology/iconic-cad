"""Run or verify the ICHL-015 workstreams from the Iconic CAD repository root."""

import argparse
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from .compiler import compile_package
from .contract import FIELDS, STREAMS, obj, validate


def parse_file(path):
    if path.stat().st_size > 256_000:
        raise ValueError("input document exceeds 256 kB")
    return json.loads(path.read_text(encoding="utf-8"))


def compare(package, expected):
    """Regenerate from the editable source; a modified manifest cannot bless a changed asset."""

    def names(root):
        return {p.relative_to(root) for p in root.rglob("*") if p.is_file()}

    expected_files = names(expected)
    actual_files = names(package)
    issues = ["Missing: " + str(p) for p in sorted(expected_files - actual_files)]
    issues.extend("Unexpected: " + str(p) for p in sorted(actual_files - expected_files))
    for path in sorted(actual_files & expected_files):
        if expected.joinpath(path).read_bytes() != package.joinpath(path).read_bytes():
            issues.append("Changed: " + str(path))
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(required=True, dest="command")
    build = cmds.add_parser("build")
    build.add_argument("--instance", type=Path, required=True)
    build.add_argument("--out", type=Path, required=True)
    build.add_argument(
        "--apply-instance",
        type=Path,
        metavar="FILE",
        help="apply an edited instances/<workstream>.json to the base before regenerating the package",
    )
    verify = cmds.add_parser("validate")
    verify.add_argument("--package", type=Path, required=True)
    for cmd in (build, verify):
        cmd.add_argument("--workstream", choices=[s["id"] for s in STREAMS], help="single workstream package")
    args = parser.parse_args()
    try:
        if args.command == "build":
            dest = args.out.absolute()
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists() and (not dest.is_dir() or any(dest.iterdir())):
                raise ValueError("output directory must be new or empty")
            cfg = parse_file(args.instance)
            if args.apply_instance:
                stream_id = args.apply_instance.stem
                definition = next((s for s in STREAMS if s["id"] == stream_id), None)
                if definition is None:
                    raise ValueError("use the workstream filename supplied under instances/")
                fields = ["schema_version", "module_id", "spacing_in", *definition["inputs"]]
                patch = parse_file(args.apply_instance)
                validate(patch, obj({key: FIELDS[key] for key in fields}), stream_id)
                cfg = dict(cfg, **patch)
            with TemporaryDirectory(dir=dest.parent, prefix=".ichl-wall-") as scratch:
                stage = Path(scratch) / "package"
                stage.mkdir()
                manifest = compile_package(cfg, stage, args.workstream)
                # POSIX rename atomically claims a new destination or replaces an empty directory.
                stage.rename(dest)
        else:
            cfg = parse_file(args.package / "instance.json")
            with TemporaryDirectory() as scratch:
                manifest = compile_package(cfg, Path(scratch), args.workstream)
                issues = compare(args.package, Path(scratch))
                if issues:
                    raise ValueError("\n".join(issues))
        for s in manifest["workstreams"]:
            print(f"{s['id']}: {s['status']}")
        return 2 if any(s["status"] == "invalid" for s in manifest["workstreams"]) else 0
    except (ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
