"""Build the pinned Tippecanoe CLI offline with the POSIX MSYS2 toolchain on Windows."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

if __package__:
    from .install_tippecanoe import ARCHIVE_SHA256, REVISION, source
else:
    from install_tippecanoe import ARCHIVE_SHA256, REVISION, source


def units(root):
    # Read only the main target's dependency list. No Makefile recipes are executed.
    target = next(line for line in (root / "Makefile").read_text(encoding="utf8").splitlines()
                  if line.startswith("tippecanoe: "))
    for obj in target.split()[1:]:
        name = Path(obj)
        if name.suffix != ".o" or name.is_absolute() or ".." in name.parts:
            raise ValueError(f"Unexpected Felt object name {obj}")
        for extension in (".cpp", ".c"):
            src = name.with_suffix(extension)
            if (root / src).is_file():
                yield src.as_posix(), name.as_posix()
                break
        else:
            raise ValueError(f"No C or C++ source for {obj}")


def prepare(root):
    # Cygwin/MSYS provide POSIX statvfs. Preserve upstream's free-space warning.
    main = root / "main.cpp"
    body = main.read_text(encoding="utf8")
    body = body.replace("#include <sys/statfs.h>", "#include <sys/statvfs.h>")
    body = body.replace("struct statfs fsstat", "struct statvfs fsstat")
    body = body.replace("fstatfs(", "fstatvfs(").replace("Warning: fstatfs", "Warning: fstatvfs")
    body = body.replace("fsstat.f_bsize * fsstat.f_bavail", "fsstat.f_frsize * fsstat.f_bavail")
    main.write_text(body, encoding="utf8", newline="\n")
    # Mapping hints affect paging only. Some MSYS headers omit the BSD constants.
    (root / "msys_compat.h").write_text(
        "#include <sys/mman.h>\n"
        "#if !defined(MADV_RANDOM) || !defined(MADV_SEQUENTIAL) || "
        "!defined(MADV_WILLNEED) || !defined(MADV_DONTNEED)\n"
        "#define madvise(addr, length, advice) ((void)0)\n"
        "#endif\n", encoding="ascii", newline="\n")


def build(msys, sources, out, jobs):
    tools = msys / "usr" / "bin"
    out.parent.mkdir(exist_ok=True, parents=True)
    if out.exists():
        raise FileExistsError("Choose a new output directory")
    env = os.environ.copy()
    env["PATH"] = os.pathsep.join([str(tools), str(Path(env["SystemRoot"]) / "System32")])
    env["MSYSTEM"] = "MSYS"
    # An inherited MinGW/Visual Studio environment must not contribute headers or libraries.
    for key in ("CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "LIBRARY_PATH",
                "COMPILER_PATH", "GCC_EXEC_PREFIX", "INCLUDE", "LIB"):
        env.pop(key, None)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix="sigil-msys-") as tmp:
        stage = Path(tmp)
        src = source(sources, stage)
        prepare(src)
        env["TMPDIR"] = "."
        env["TMP"] = env["TEMP"] = str(stage)
        inputs = list(units(src))

        def compile_unit(unit):
            name, obj = unit
            compiler = tools / ("g++.exe" if name.endswith(".cpp") else "gcc.exe")
            standard = "-std=gnu++17" if name.endswith(".cpp") else "-std=gnu11"
            print(f"Compiling {name}", flush=True)
            subprocess.run([str(compiler), standard, "-O2", "-DNDEBUG", "-D_GNU_SOURCE",
                            "-DBUILD_INFO=sigil_msys", "-I.", "-Iclipper2/include",
                            "-include", "msys_compat.h", "-c", name, "-o", obj],
                           cwd=src, env=env, check=True)

        pool = ThreadPoolExecutor(max_workers=jobs)
        try:
            list(pool.map(compile_unit, inputs))
        finally:
            pool.shutdown(wait=True, cancel_futures=True)

        print("Linking tippecanoe.exe", flush=True)
        subprocess.run([str(tools / "g++.exe"), "-std=gnu++17", "-O2", "-s",
                        "-o", "tippecanoe.exe", *(obj for _, obj in inputs),
                        "-lm", "-lz", "-lsqlite3", "-lpthread"], cwd=src, env=env, check=True)

        # Keep the POSIX runtime and its /tmp private. No machine PATH or registry changes.
        package = stage / "install"
        binary_dir = package / "usr/bin"
        binary_dir.mkdir(parents=True)
        (package / "tmp").mkdir()
        shutil.copyfile(src / "tippecanoe.exe", binary_dir / "tippecanoe.exe")
        for dll in tools.glob("msys-*.dll"):
            shutil.copyfile(dll, binary_dir / dll.name)
        for license_file in src.rglob("LICENSE*"):
            if license_file.is_file():
                target = package / "licenses" / license_file.relative_to(src)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(license_file, target)
        notices = msys / "usr/share/licenses"
        if notices.is_dir():
            shutil.copytree(notices, package / "licenses/msys2")
        (package / "source.json").write_text(json.dumps({
            "project": "felt/tippecanoe", "version": "2.82.0", "revision": REVISION,
            "sourceSha256": ARCHIVE_SHA256, "target": "tippecanoe",
            "toolchain": "MSYS2 POSIX GCC, GNU C++17, -O2",
            "changes": ["Use POSIX fstatvfs", "Omit unsupported mmap paging hints"],
        }, indent=2) + "\n", encoding="utf8")
        package.rename(out)
    print(out / "usr/bin/tippecanoe.exe")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--msys", required=True, type=Path, help="MSYS2 POSIX root containing usr/bin/g++.exe")
    cli.add_argument("--sources", required=True, type=Path, help="Directory with the cached Felt source ZIP")
    cli.add_argument("--out", required=True, type=Path, help="New private installation directory")
    cli.add_argument("--jobs", type=int, default=2, choices=range(1, 9), help="Parallel compiles")
    args = cli.parse_args()
    if os.name != "nt":
        cli.error("Use Windows Python with the POSIX MSYS2 compiler for this build.")
    build(args.msys.resolve(), args.sources.resolve(), args.out.resolve(), args.jobs)
