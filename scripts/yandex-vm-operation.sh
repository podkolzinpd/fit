#!/usr/bin/env bash
set -euo pipefail
mode=${1:?}
case "$mode" in backup|install-monitor|export-monitor|maintain-disk) ;; *) exit 2;; esac
[[ "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+-[0-9]+$ ]]
id="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
directory="/opt/fit/operations/$id"
ssh_config=${FIT_YC_SSH_CONFIG:?}
ssh -F "$ssh_config" fit-yc "sudo install -d -m 755 '$directory'"
tar -cf - scripts/yandex-vm-operation-remote.sh scripts/yandex-vm-backup.mjs scripts/yandex-vm-backup-policy.mjs scripts/yandex-vm-db-manifest.mjs scripts/yandex-vm-restore-verify.mjs scripts/yandex-vm-native-restore.mjs scripts/yandex-vm-restore-policy.mjs scripts/yandex-vm-retention.py infra/monitoring infra/cloudru/backup-restore.Dockerfile | ssh -F "$ssh_config" fit-yc "sudo tar -xf - -C '$directory'"
if test "$mode" = backup;then
  python3 - <<'PY' | ssh -F "$ssh_config" fit-yc 'sudo python3 -c '\''import json,os,sys;from pathlib import Path;os.umask(0o077);x=json.load(sys.stdin);p=Path("/opt/fit/secrets/yandex-backup.env");assert not p.is_symlink();assert all("\n" not in v and "\r" not in v and v for v in x.values());p.write_text("".join(k+"="+v+"\n" for k,v in x.items()));p.chmod(0o600)'\'''
import json,os,re
c=json.loads(os.environ['FIT_YC_BACKUP_CONFIG_JSON'])
assert c['bucket']=='fit-copy-backups-b1gt7dfqg9sht9slnno5'
key=os.environ['FIT_BACKUP_ENCRYPTION_KEY'];assert re.fullmatch('[a-f0-9]{64}',key)
print(json.dumps({'YANDEX_BACKUP_ACCESS_KEY_ID':c['access_key'],'YANDEX_BACKUP_SECRET_ACCESS_KEY':c['secret'],'FIT_BACKUP_ENCRYPTION_KEY':key}))
PY
fi
ssh -F "$ssh_config" fit-yc "sudo bash '$directory/scripts/yandex-vm-operation-remote.sh' '$mode' '$id'"
