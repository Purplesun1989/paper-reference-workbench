@echo off
setlocal
where py.exe >nul 2>&1
if errorlevel 1 (
    python -B "%~dp0workbench.py" serve --open
) else (
    py -3 -B "%~dp0workbench.py" serve --open
)
if errorlevel 1 pause
