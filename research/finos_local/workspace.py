"""Explicit installation and startup actions for the private FINOS Workspace stack."""

import argparse
import os
from pathlib import Path
import re
import subprocess
import sys


HERE = Path(__file__).resolve().parent
HOME = Path(os.getenv("SIGIL_TOOLS_HOME", "C:/workspace/SigilLab/2026-12-22/Agent-Tools")).resolve()
SOURCE = HOME / "finos"
BACKEND = SOURCE / "backend-api" / "backend"
VERSION = os.getenv("WORKSPACE_VERSION", "latest")
IMAGES = (
    "mysql:8.0", "valkey/valkey:9.1.2-alpine",
    *(f"finos/workspace-{part}:{VERSION}" for part in ("backend", "web", "agent", "agent-mcp")),
)


def call(*argv, cwd=SOURCE):
    env = os.environ.copy()
    env.update(
        WORKSPACE_VERSION=VERSION,
        SIGIL_TOOLS_HOME=HOME.as_posix(),
        SIGIL_FINOS_LOCAL=HERE.as_posix(),
        SIGIL_RESEARCH=HERE.parent.as_posix(),
    )
    subprocess.run(argv, cwd=cwd, env=env, check=True)


def compose(*args):
    call("docker", "compose", "-p", "sigil-finos",
         "-f", "docker-compose.yml", "-f", "docker-compose.hub.yml",
         "-f", str(HERE / "local.yml"), *args)


def administrator():
    email = input("Local FINOS administrator email: ").strip()
    if not re.fullmatch(r"[^@\s-][^@\s]*@[^@\s]+", email):
        raise ValueError("Enter one email address.")
    return email


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("pull", "setup", "start", "set-password", "stop"))
    action = parser.parse_args().action
    if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}", VERSION):
        raise ValueError("WORKSPACE_VERSION must be an image tag.")
    if action == "pull":
        for image in IMAGES:
            call("docker", "pull", "--platform", "linux/amd64", image)
    elif action == "setup":
        # Leave any existing environment and local account configuration alone.
        for path in (BACKEND / "envs/.env", BACKEND / "scripts/cfgs/config.toml",
                     SOURCE / "agent/.env", BACKEND / "user_create.json"):
            if path.exists():
                raise ValueError("Existing FINOS configuration found. Setup will not overwrite it.")
        call(sys.executable, "-B", "-m", "scripts.create_local_env",
             "--admin-email", administrator(), "--no-extra-admins", cwd=BACKEND)
    elif action == "start":
        compose("up", "--detach", "--no-build", "--pull", "never", "--wait")
        print("FINOS Workspace: http://localhost:3000")
        print("First launch only: use Workspace.cmd set-password in this terminal.")
        print("Add the Sigil data connection at http://sigil-desks:5050 inside Workspace.")
    elif action == "set-password":
        print("This changes the local administrator password and ends existing sessions.")
        compose("run", "--rm", "--no-deps", "--pull", "never", "init",
                "python", "-m", "scripts.init_users", "--new-password", administrator())
    else:
        compose("stop")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        sys.exit(exc.returncode)
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))
