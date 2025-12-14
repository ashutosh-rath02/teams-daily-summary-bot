@echo off
echo Cleaning up node_modules and package-lock.json...
if exist node_modules rmdir /s /q node_modules
if exist package-lock.json del /f /q package-lock.json
echo.
echo Installing dependencies...
call npm install
echo.
echo Done! If you still see errors, make sure:
echo 1. Docker is running (for database)
echo 2. Visual Studio C++ Build Tools are installed (if needed)
echo 3. You have the correct Node.js version (18+)

