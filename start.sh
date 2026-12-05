#!/usr/bin/env bash
set -e
echo "Installing EdgeLog dependencies..."
npm install
echo "Running TypeScript type-check..."
npm run type-check
echo "Starting EdgeLog on http://localhost:3000 ..."
npm run dev
