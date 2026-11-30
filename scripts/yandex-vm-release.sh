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
for file in source.tar.gz frontend-release.json api-image.tar.gz;do
  echo "release_transfer_started=$file bytes=$(stat -c %s "release-artifacts/$file")"
  transferred=false
  for attempt in 1 2;do
    if timeout --signal=TERM --kill-after=10s 600 scp -F "$ssh_config" "release-artifacts/$file" "fit-yc:$remote/$file.partial";then
      transferred=true;break
    fi
    echo "release_transfer_retry=$file attempt=$attempt"
  done
  test "$transferred" = true
  digest=$(sha256sum "release-artifacts/$file" | cut -d' ' -f1)
  printf '%s  %s\n' "$digest" "$remote/$file.partial" | ssh -F "$ssh_config" fit-yc "sha256sum --check --status && mv '$remote/$file.partial' '$remote/$file'"
  echo "release_transfer_verified=$file"
done
scp -F "$ssh_config" scripts/yandex-vm-promote.sh fit-yc:"$remote/promote.sh"
ssh -F "$ssh_config" fit-yc "sudo bash '$remote/promote.sh' '$remote' '$sha' '$id'"
