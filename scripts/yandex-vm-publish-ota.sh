#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = podkolzinpd/fit
test "$GITHUB_REF" = refs/heads/main
sha=${SOURCE_COMMIT:?};native=${NEW_NATIVE_APK:-false}
[[ "$sha" =~ ^[a-f0-9]{40}$ && "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+-[0-9]+$ ]]
case "$native" in true|false) ;; *) exit 2;; esac
test "$(git rev-parse HEAD)" = "$sha"
id="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
directory="/opt/fit/ota-release/$id"
config=${FIT_YC_SSH_CONFIG:?}
git archive --format=tar "$sha" | gzip > "$RUNNER_TEMP/ota-source.tar.gz"
ssh -F "$config" fit-yc "test ! -e '$directory'; sudo install -d -m 755 -o deploy -g deploy '$directory'"
scp -F "$config" "$RUNNER_TEMP/ota-source.tar.gz" fit-yc:"$directory/source.tar.gz"
tar -C ota-release -cf - . | ssh -F "$config" fit-yc "mkdir '$directory/artifacts'; tar -xf - -C '$directory/artifacts'"
ssh -F "$config" fit-yc "sudo bash -s -- '$directory' '$sha' '$native'" <<'REMOTE'
set -euo pipefail
test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd
exec 9>/run/lock/fit-yc-release.lock
flock --timeout 900 9
directory=$1;sha=$2;native=$3
trap 'touch "$directory/FINISHED"' EXIT
test "$(cat /opt/fit/RUNNING_SHA)" = "$sha"
test "$(curl -fsS --max-time 15 https://api.github.com/repos/podkolzinpd/fit/commits/main | jq -er '.sha')" = "$sha"
mkdir "$directory/source"
tar -xzf "$directory/source.tar.gz" -C "$directory/source"
cd "$directory/source"
extra=();if test "$native" = true;then extra+=(--new-native-apk);fi
/opt/fit/tools/node scripts/publish-android-ota.mjs publish "$directory/artifacts" "$sha" "${extra[@]}"
REMOTE
