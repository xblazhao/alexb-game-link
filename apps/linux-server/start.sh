#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-8989}"
export ORIGIN="${ORIGIN:-http://43.143.74.162:8989}"
export WG_HOST="${WG_HOST:-43.143.74.162}"
export WG_PORT="${WG_PORT:-51820}"
export DATA="${DATA:-$PWD/data}"
export ALEXB_HUB="${ALEXB_HUB:-$PWD/alexb-hub}"
exec node server.mjs
