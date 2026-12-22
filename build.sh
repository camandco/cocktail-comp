#!/bin/sh
# Rebuilds the script you paste into Google Apps Script. Run after changing engine.js or backend/glue.gs.
cd "$(dirname "$0")" && cat engine.js backend/glue.gs > backend/Code.gs
