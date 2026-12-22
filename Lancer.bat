@echo off
chcp 65001 >nul
title Studio voix
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js est introuvable. Installe-le depuis nodejs.org puis relance ce fichier. & pause & exit /b 1)
node server.mjs --open
pause
