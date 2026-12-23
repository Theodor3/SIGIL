"""Package Perspective from five existing npm archives. No registry or npm steps."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tarfile
from tempfile import TemporaryDirectory

from serve import DEFAULT, HERE, PACKAGES


VERSION = "5.13.0"


def copy_member(archive, item, destination):
    # Only open fixed, regular files. Never extract a path taken from the tar header.
    member = archive.getmember("package/" + item)
    if not member.isfile() or member.size > 128 * 1024 * 1024:
        raise ValueError(f"Expected a regular browser asset for {item}")
    path = destination / item
    path.parent.mkdir(exist_ok=True, parents=True)
    with archive.extractfile(member) as src, path.open("xb") as dst:
        shutil.copyfileobj(src, dst)


def assemble(archives, destination):
    sources = []
    for package, assets in PACKAGES.items():
        file = archives / f"{package}-{VERSION}.tgz"
        folder = destination / "packages" / package
        with file.open("rb") as raw:
            digest = hashlib.file_digest(raw, "sha256").hexdigest()
        with tarfile.open(file, "r:gz") as archive:
            copy_member(archive, "package.json", folder)
            meta = json.loads((folder / "package.json").read_bytes())
            if meta["name"] != "@perspective-dev/" + package or meta["version"] != VERSION:
                raise ValueError(f"Expected @perspective-dev/{package} {VERSION} in {file}")
            for item in ("LICENSE.md", *assets):
                copy_member(archive, item, folder)
            sources.append({"package": meta["name"], "version": VERSION,
                            "archive": file.name, "sha256": digest})
    for source, target in (("src.js", "src.js"), ("offline.js", "runtime.js"),
                           ("serve.py", "serve.py"), ("README.md", "README.md")):
        shutil.copyfile(HERE / source, destination / target)
    theme = b'<link rel="stylesheet" href="/packages/viewer/dist/css/pro-dark.css">'
    page = (HERE / "index.html").read_bytes().replace(b"</head>", theme + b"\n</head>", 1)
    (destination / "index.html").write_bytes(page)
    (destination / "sources.json").write_text(json.dumps(sources, indent=2) + "\n", encoding="utf8")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--archives", type=Path, default=Path.home() / "Downloads")
    cli.add_argument("--out", type=Path, default=DEFAULT)
    cli.add_argument("--examples", type=Path, help="Folder with Sigil's public example exports")
    args = cli.parse_args()
    folder = args.out.resolve()
    if folder.exists():
        cli.error("Choose a new folder with --out. Existing installations are left intact.")
    folder.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder.parent) as stage:
        bundle = Path(stage) / "perspective"
        assemble(args.archives, bundle)
        if args.examples:
            (bundle / "examples").mkdir()
            for key, name in (("ivv","ivv-openbb"),("options","options"),("history","history"),("ranked","ranked")):
                shutil.copyfile(args.examples / (name+".desk.json"), bundle / "examples" / (key+".json"))
        bundle.rename(folder)
    print(folder / "serve.py")


if __name__ == "__main__":
    main()
