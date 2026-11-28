#!/usr/bin/env bash
set -euo pipefail
ssh -F "${FIT_YC_SSH_CONFIG:?}" fit-yc 'sudo python3 -' <<'PY'
import json,shutil,subprocess,re
from pathlib import Path
assert Path('/opt/fit-copy/PRODUCTION_ACTIVE').exists()
units={n:subprocess.run(['systemctl','is-active','--quiet',n]).returncode==0 for n in ['fit-api','fit-frontend-stage','fit-speechkit','fit-jitsi','nginx','coturn','fit-background.timer','certbot.timer']}
assert all(units.values())
print(json.dumps({'event':'hosted_yandex_vm_inspected','units':units,'release':Path('/opt/fit/RUNNING_SHA').read_text().strip(),'hostNode':shutil.which('node'),'hostPodman':shutil.which('podman'),'diskFreeBytes':shutil.disk_usage('/').free}))
for p in sorted(Path('/opt/fit/backup-attempts').glob('*/private-restore-error.txt'))[-5:]:
    content=p.read_text()[:131072]
    codes=[]
    for role in ['fit_api','fit_owner','fit_datalens','mdb_admin','mdb_monitor','mdb_replication']:
        if f'role "{role}" does not exist' in content:codes.append('missing_role:'+role)
    for ext in ['pgaudit','pg_stat_statements','plpgsql']:
        if re.search(r'extension "'+ext+r'".*(?:not available|no installation)',content):codes.append('missing_extension:'+ext)
    for text,label in [('permission denied','permission_denied'),('must be owner','owner_required'),('has no installation script','extension_version'),('already exists','object_exists'),('unrecognized configuration parameter','server_parameter')]:
        if text in content:codes.append(label)
    print(json.dumps({'event':'private_restore_error_classification','attempt':p.parent.name,'codes':codes,'errors':content.count('ERROR:')}))
PY
