"""Install the pinned Felt source as a user-local binary or a local Docker image."""

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

REVISION = "a888304b19cf1ed144341a8218a9421f47248d4e"
ARCHIVE_SHA256 = "dd59db9fe56654d19709f26e5b8ba5145c6202918c6b3ed079c15542a455c351"
IMAGE = "sigil-tippecanoe:2.82.0"


def source(folder, work):
    archive = folder / f"tippecanoe-{REVISION[:10]}.zip"
    with archive.open("rb") as raw:
        if hashlib.file_digest(raw, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("Expected the pinned Felt v2.82.0 GitHub source archive")
        raw.seek(0)
        with ZipFile(raw) as package:
            package.extractall(work)
    return work / f"tippecanoe-{REVISION}"


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", required=True, type=Path, help="Folder containing the Felt source ZIP")
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--docker", action="store_true", help="Build the local Linux image with Docker")
    mode.add_argument("--prefix", type=Path, help="New installation prefix for a POSIX build")
    args = cli.parse_args()
    if os.name == "nt" and not args.docker:
        cli.error("For the POSIX build, run this script inside an existing Linux distribution.")
    with tempfile.TemporaryDirectory(prefix="sigil-tippecanoe-") as tmp:
        src = source(args.sources, Path(tmp))
        if args.docker:
            # Send only the pinned source and this Dockerfile to the local engine.
            shutil.copyfile(Path(__file__).with_name("Dockerfile.tippecanoe"), src / "Dockerfile")
            subprocess.run(["docker", "--context", "default", "build", "-t", IMAGE, "."],
                           check=True, cwd=src)
            print("--tippecanoe-image", IMAGE)
            return
        prefix = (args.prefix or Path.home() / ".local/opt/sigil-tippecanoe-2.82.0").resolve()
        if prefix.exists():
            cli.error("Choose a new --prefix. Existing installations are left intact.")
        subprocess.run(["make", "-j2", "tippecanoe"], check=True, cwd=src)
        prefix.mkdir(parents=True)
        binary = prefix / "tippecanoe"
        shutil.copy2(src / "tippecanoe", binary)
        for text in src.glob("LICENSE*"):
            if text.is_file():
                shutil.copyfile(text, prefix / text.name)
        print("--tippecanoe", binary)


if __name__ == "__main__":
    main()
