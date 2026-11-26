#!/bin/sh
set -eu
# Mounted Railway volumes may initially belong to root. Only initialize the
# dedicated journal directory as root; the worker itself always runs as node.
if [ "$(id -u)" -eq 0 ]; then
  install -d -m 0700 -o node -g node "${ENIGMA_AIRDROP_DATA_DIR:-/data}"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
