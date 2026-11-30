#!/usr/bin/env bash
set -euo pipefail
sha=${1:?}
output=${2:?}
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
# Only the transitive runtime helpers and files used by yandex-vm-promote.sh.
# API code and migrations are already in the exact-SHA image; frontend is bundled.
git archive --format=tar "$sha" -- \
  scripts/yandex-vm-migrate.mjs \
  scripts/prepare-cloudru-frontend.mjs \
  scripts/frontend-release.mjs \
  scripts/prepare-yandex-frontend.mjs \
  scripts/frontend-routing.mjs \
  scripts/promote-cloudru-frontend.sh \
  scripts/verify-cloudru-frontend.mjs \
  infra/cloudru/fit-frontend-stage.service | gzip > "$output"
