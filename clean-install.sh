#!/bin/bash
echo "Cleaning up node_modules and package-lock.json..."
rm -rf node_modules
rm -f package-lock.json
echo ""
echo "Installing dependencies..."
npm install
echo ""
echo "Done! If you still see errors, make sure:"
echo "1. Docker is running (for database)"
echo "2. You have the correct Node.js version (18+)"

