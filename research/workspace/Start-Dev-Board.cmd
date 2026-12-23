@echo off
setlocal
cd /d "%~dp0..\.."
if not defined SIGIL_TOOLS_HOME set "SIGIL_TOOLS_HOME=C:\workspace\SigilLab\2026-12-22\Agent-Tools"
"%SIGIL_TOOLS_HOME%\python\Scripts\python.exe" -B -m research.dev_board watch
if errorlevel 1 pause
