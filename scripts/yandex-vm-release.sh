#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = podkolzinpd/fit
test "$GITHUB_REF" = refs/heads/main
sha=${RELEASE_SHA:?}
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
[[ "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+-[0-9]+$ ]]
test "$(git rev-parse HEAD)" = "$sha"
test "$(git ls-remote origin refs/heads/main | cut -f1)" = "$sha"
ssh_config=${FIT_YC_SSH_CONFIG:?}
id="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
remote="/opt/fit/incoming/$id"
ssh -F "$ssh_config" fit-yc "test ! -e '$remote'; sudo install -d -m 755 -o deploy -g deploy '$remote'"
scp -F "$ssh_config" release-artifacts/source.tar.gz release-artifacts/frontend-release.json release-artifacts/api-image.tar.gz fit-yc:"$remote/"
scp -F "$ssh_config" scripts/yandex-vm-promote.sh fit-yc:"$remote/promote.sh"
ssh -F "$ssh_config" fit-yc "sudo bash '$remote/promote.sh' '$remote' '$sha' '$id'"
