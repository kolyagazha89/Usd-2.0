#!/usr/bin/env bash
# Run after the production build on the same builder. A layer hit is not
# sufficient: read the real locked tarball again with networking disabled.
set -euo pipefail
cd "$(dirname "$0")/.."
{
  cat backend/Dockerfile
  cat <<'DOCKER'
FROM dependencies AS verify-npm-cache
RUN --network=none --mount=type=cache,id=usd-backend-npm-v1,target=/root/.npm/_cacache,sharing=locked \
    test "$(npm config get maxsockets)" = 5 \
    && test "$(npm config get fetch-timeout)" -gt 300000 \
    && test "$(npm config get strict-ssl)" = true \
    && test "$(npm config get ignore-scripts)" = false \
    && node -e '\
      const {resolved, integrity} = require("./package-lock.json").packages["node_modules/watchpack"]; \
      const file = require("node:child_process").execFileSync("npm", ["pack", "--offline", "--silent", resolved], {encoding:"utf8"}).trim(); \
      const hash = require("node:crypto").createHash("sha512").update(require("node:fs").readFileSync(file)).digest("base64"); \
      require("node:assert/strict").equal("sha512-" + hash, integrity); \
      console.log("PASS: verified watchpack from persistent npm cache with no network")'
DOCKER
} | docker build --progress=plain --target verify-npm-cache -f - backend
