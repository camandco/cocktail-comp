#!/bin/sh
# Rebuilds the backend. Run after changing engine.js or worker/glue.js, then deploy it.
cd "$(dirname "$0")" && cat engine.js worker/glue.js > worker/worker.js
