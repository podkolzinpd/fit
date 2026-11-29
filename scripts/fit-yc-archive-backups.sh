#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+-[0-9]+$ ]]
id="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
kind=${1:-backups};case "$kind" in backups|state|media) ;; *) exit 2;; esac
config=${FIT_YC_SSH_CONFIG:?}
directory="/opt/fit/operations/$id"
private="/opt/fit/secrets/archive-cloudru-$id.env"
cleanup(){ ssh -F "$config" fit-yc "sudo rm -f -- '$private'"; }
ssh -F "$config" fit-yc "set -e; sudo test ! -L '$private'; sudo test ! -L '$directory'; sudo test ! -e '$private'; sudo test ! -e '$directory'; sudo install -d -m 755 '$directory'"
trap cleanup EXIT
tar -cf - scripts/fit-yc-archive-backups.mjs scripts/yandex-vm-backup-policy.mjs scripts/repair-cloudru-media-acl.mjs | ssh -F "$config" fit-yc "sudo tar -xf - -C '$directory' --strip-components=1"
python3 - <<'PY' | ssh -F "$config" fit-yc "sudo python3 -c 'import json,os,sys;from pathlib import Path;os.umask(0o077);x=json.load(sys.stdin);p=Path(sys.argv[1]);assert not p.exists() and not p.is_symlink();assert set(x)=={\"CLOUDRU_BACKUP_KEY_ID\",\"CLOUDRU_BACKUP_KEY_SECRET\",\"CLOUDRU_BACKUP_ACCOUNT_ID\"};assert all(v and \"\\n\" not in v and \"\\r\" not in v for v in x.values());p.write_text(\"\".join(k+\"=\"+v+\"\\n\" for k,v in x.items()));p.chmod(0o600)' '$private'"
import os,json
print(json.dumps({k:os.environ[k] for k in ['CLOUDRU_BACKUP_KEY_ID','CLOUDRU_BACKUP_KEY_SECRET','CLOUDRU_BACKUP_ACCOUNT_ID']}))
PY
ssh -F "$config" fit-yc "sudo bash -s -- '$id' '$kind'" <<'REMOTE'
set -euo pipefail
umask 077
id=${1:?};kind=${2:?};case "$kind" in backups|state|media) ;; *) exit 2;; esac
[[ "$id" =~ ^[0-9]+-[0-9]+$ ]]
test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd
test -e /opt/fit-copy/PRODUCTION_ACTIVE
revision=$(cat /opt/fit/RUNNING_SHA);[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
container="fit-yc-archive-$id"
private="/opt/fit/secrets/archive-cloudru-$id.env"
directory="/opt/fit/operations/$id"
podman container exists "$container" && exit 1
cleanup(){ podman rm --force --ignore "$container" >/dev/null;rm -f -- "$private";touch "$directory/FINISHED"; }
trap cleanup EXIT
timeout --signal=TERM --kill-after=15s 900 podman run --name "$container" --rm --read-only --user 0 --network host --memory=512m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
 --env-file "$private" --env-file /opt/fit/secrets/yandex-backup.env --env CLOUDRU_TENANT_ID=f071c7d5-cf0f-4538-9415-bbf9a9c94338 --env ARCHIVE_ATTEMPT="$id" --env ARCHIVE_KIND="$kind" \
 -v "$directory:/ops:ro" "localhost/fit-api:$revision" node /ops/fit-yc-archive-backups.mjs
REMOTE
