# FINOS Workspace on this computer

This launcher runs the [FINOS Workspace distribution](https://github.com/finos-labs/finos-workspace/tree/688a52df34373667332c49eaec304811200412f9) with its Docker Hub overlay and the Sigil data connector. The source tree lives under `C:\workspace\SigilLab\2026-12-22\Agent-Tools\finos`. The Windows launcher uses the sibling `python\Scripts\python.exe` and four existing `tables\*.desk.json` exports. Set `SIGIL_TOOLS_HOME` if the private install moves.

## First use

Use a running local Docker Desktop Linux engine with Docker Compose 2.24.4 or newer. This overlay uses Compose's port replacement syntax. It needs ports 3000 and 8000 available on loopback. No GitHub registry login, source build or model key is required for the dashboards.

Run each command from the Sigil root in a terminal, in sequence. They perform separate actions.

```powershell
.\research\finos_local\Workspace.cmd pull
.\research\finos_local\Workspace.cmd setup
.\research\finos_local\Workspace.cmd start
.\research\finos_local\Workspace.cmd set-password
```

1. **pull** downloads the public Linux AMD64 images for the backend, frontend, agent, MCP, MySQL 8.0 and Valkey 9.1.2. It leaves services stopped. The default FINOS release tag is `latest`, which can include pre-releases. To retain a specific published tag, set `WORKSPACE_VERSION` to that tag including its leading `v` before every command. The image tag and source commit are independent.
2. **setup** asks for the local administrator email. The official configuration generator writes private settings inside the unpacked FINOS tree with `--no-extra-admins`. Keep these files local. Existing settings are preserved. Skip this step on later visits.
3. **start** starts only this Compose project from local images and waits for startup. FINOS initializes the database on first launch. The browser and API ports bind to 127.0.0.1. Automatic restart, browser-side scripts in HTML widgets and the AI panel are disabled. The agent containers have no published ports. No model credentials are supplied by the launcher.
4. **set-password** passes the administrator email to the official interactive initializer. Enter the new password in its terminal prompt. Repeating this action resets that account's password and ends its active sessions.

Open [Workspace](http://localhost:3000) and sign in with the local administrator. Under **Connections**, add **Sigil** with endpoint `http://sigil-desks:5050`. This address is for the FINOS API inside Docker. Open **Sigil research** under Apps to use the four prepared snapshots.

## Later visits

Use `Workspace.cmd start` to return. Run `.\research\finos_local\Workspace.cmd stop` from the Sigil root when finished. The `sigil-finos` project retains its database and saved dashboards in named Docker volumes. A stop followed by start reloads desk exports. The launcher never resets volumes or changes Docker permissions.

The connector shares an internal Docker network with the API. It reuses the existing Sigil HTML and raw-record serializer, mounts only the two connector sources plus the four selected exports read-only, and publishes no host port. The exports are IVV holdings, option scenarios, ranked factors and history. Anyone granted access to this connection can read its data. The independent host-only connector in `research/workspace` can still be used without running the FINOS application.
