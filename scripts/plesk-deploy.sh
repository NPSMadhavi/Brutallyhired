#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL must be set in the deployment environment before deploying." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Node.js and npm must be available in the Plesk deployment environment." >&2
  exit 1
fi

node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 22)) {
  console.error(`Node.js 22.22 or newer is required; found ${process.versions.node}.`);
  process.exit(1);
}
'

npm ci --include=dev
npm run db:generate
npm run build --workspace=@verity/proctoring-contracts --workspace=@verity/shared
npm run build --workspace=@verity/candidate-portal
npm run build --workspace=@verity/admin-portal
npm run build --workspace=@verity/backend

for required_file in \
  "apps/candidate-portal/dist/index.html" \
  "apps/candidate-portal/dist/admin/index.html" \
  "apps/backend/dist/index.js"
do
  if [[ ! -f "$required_file" ]]; then
    echo "Expected build artifact missing: $required_file" >&2
    exit 1
  fi
done

if [[ ! -d "apps/candidate-portal/dist/admin/assets" ]]; then
  echo "Expected admin assets directory missing: apps/candidate-portal/dist/admin/assets" >&2
  exit 1
fi

npm run db:deploy
