@echo off
setlocal
rem Sends your work to GitHub: commits any changes (you type a message), then pushes.
rem Afterwards it can publish a new version for people to download.
rem Pushing also updates the website that everyone plays on: https://xenowhiff.github.io/InstantMap/
rem Files listed in .gitignore are never sent. This repo is PUBLIC: anyone can read what you push.
title InstantMap - push to GitHub
cd /d "%~dp0"

for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD') do set BRANCH=%%b
if not defined BRANCH goto :fail
echo Branch: %BRANCH%
echo.

git status --short > "%TEMP%\instantmap-status.txt"
for %%s in ("%TEMP%\instantmap-status.txt") do set STATUS_SIZE=%%~zs
del "%TEMP%\instantmap-status.txt"
if "%STATUS_SIZE%"=="0" (
  echo No uncommitted changes.
  goto :push
)

echo Uncommitted changes:
git status --short
echo.
set "MSG="
set /p "MSG=Describe these changes (Enter for 'Update InstantMap'): "
if not defined MSG set "MSG=Update InstantMap"
git add -A || goto :fail
git commit -m "%MSG%" || goto :fail

:push
echo.
echo Pushing %BRANCH% to GitHub...
git push -u origin %BRANCH% || goto :fail
echo.
echo Done. %BRANCH% is on GitHub.
if "%BRANCH%"=="main" echo The website updates in a few minutes: https://xenowhiff.github.io/InstantMap/

rem ---------- optional: publish a version people can download ----------
echo.
for /f "delims=" %%t in ('git describe --tags --abbrev^=0 2^>nul') do echo Latest version: %%t
echo The optional download stays on that version until you publish a new one.
set "VER="
set /p "VER=New version number to publish, like 0.2 (Enter to skip): "
if not defined VER goto :done
if /i "%VER:~0,1%"=="v" set "VER=%VER:~1%"
echo %VER%| findstr /r /x "[0-9][0-9]*\.[0-9][0-9.]*" >nul || goto :badversion

rem A tag left over from a failed publish of this same commit is fine to reuse.
git tag "v%VER%" 2>nul
for /f %%h in ('git rev-parse HEAD') do set HEAD_ID=%%h
for /f %%h in ('git rev-list -n 1 "v%VER%"') do set TAG_ID=%%h
if not "%HEAD_ID%"=="%TAG_ID%" goto :versiontaken

if not exist dist mkdir dist
git archive --format=zip --prefix=InstantMap/ -o dist/InstantMap.zip "v%VER%" index.html css js launcher "Start InstantMap.bat" "HOW TO USE.txt" || goto :failpublish
git push origin "refs/tags/v%VER%" || goto :failpublish
gh release create "v%VER%" dist/InstantMap.zip --verify-tag --title "InstantMap %VER%" --generate-notes || goto :failpublish
echo.
echo Published. The download link on the GitHub page now gives version %VER%.

:done
echo.
pause
exit /b 0

:badversion
echo.
echo "%VER%" is not a version number. Your work is pushed, but no version was published.
echo Run this again and type something like 0.2
pause
exit /b 1

:versiontaken
echo.
echo Version %VER% already exists. Your work is pushed, but no version was published.
echo Run this again and pick a higher number.
pause
exit /b 1

:failpublish
echo.
echo Your work is pushed, but version %VER% was not published.
echo Copy everything above and send it to the assistant.
pause
exit /b 1

:fail
echo.
echo Nothing was pushed. Copy everything above and send it to the assistant.
pause
exit /b 1
