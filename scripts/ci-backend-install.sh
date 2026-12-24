#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/../backend/docker/npm-retry.sh" 3 npm ci
