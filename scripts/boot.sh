#!/bin/sh
set -eu
if [ -f /run/app-secrets/db ]; then
  export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(cat /run/app-secrets/db)}"
  export ADMIN_PASSWORD="${ADMIN_PASSWORD:-$(cat /run/app-secrets/admin)}"
  export VIEWER_PASSWORD="${VIEWER_PASSWORD:-$(cat /run/app-secrets/viewer)}"
fi
exec "$@"
