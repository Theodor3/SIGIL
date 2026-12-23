@echo off
setlocal
if not defined SIGIL_TOOLS_HOME set "SIGIL_TOOLS_HOME=C:\workspace\SigilLab\2026-12-22\Agent-Tools"
"%SIGIL_TOOLS_HOME%\python\Scripts\python.exe" -I -B "%~dp0workspace.py" %*
exit /b %ERRORLEVEL%
