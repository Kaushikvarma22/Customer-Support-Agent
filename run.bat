@echo off
cd /d "%~dp0"
"%USERPROFILE%\.venvs\support-agent\Scripts\python.exe" -m uvicorn app.main:app --reload --port 8000
