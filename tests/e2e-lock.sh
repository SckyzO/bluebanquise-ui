#!/usr/bin/env bash
# Runs a command while holding the e2e lock, so two e2e or lab test runs on one machine take
# turns instead of saturating it. The lock file is $E2E_LOCK (the Makefile sets it). The lock is
# held on file descriptor 9, which the command inherits through exec, so it is released when the
# command ends. The exit status is the command's. Usage: tests/e2e-lock.sh <command...>
set -euo pipefail

: "${E2E_LOCK:?E2E_LOCK is not set (run through make, or set it to a lock file path)}"
if ! command -v flock > /dev/null; then
  echo "e2e-lock: flock (util-linux) is needed to run the e2e and lab tests one at a time" >&2
  exit 1
fi

if [ -L "$E2E_LOCK" ]; then
  echo "e2e-lock: $E2E_LOCK is a symbolic link, refusing to use it as the lock" >&2
  exit 1
fi
exec 9>> "$E2E_LOCK"
if ! flock -n 9; then
  echo "e2e-lock: another e2e or lab test run holds $E2E_LOCK, waiting for it to end" >&2
  flock 9
fi
exec "$@"
