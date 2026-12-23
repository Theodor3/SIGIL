@echo off
call "%~dp0sigil-tools.cmd" viewer --open
if errorlevel 1 pause
