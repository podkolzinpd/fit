#!/usr/bin/env bash
set -euo pipefail
ssh -F "${FIT_YC_SSH_CONFIG:?}" fit-yc 'sudo python3 -' <<'PY'
import json,shutil,subprocess
from pathlib import Path
assert Path('/opt/fit-copy/PRODUCTION_ACTIVE').exists()
units={n:subprocess.run(['systemctl','is-active','--quiet',n]).returncode==0 for n in ['fit-api','fit-frontend-stage','fit-speechkit','fit-jitsi','nginx','coturn','fit-background.timer','certbot.timer']}
assert all(units.values())
print(json.dumps({'event':'hosted_yandex_vm_inspected','units':units,'release':Path('/opt/fit/RUNNING_SHA').read_text().strip(),'hostNode':shutil.which('node'),'hostPodman':shutil.which('podman'),'diskFreeBytes':shutil.disk_usage('/').free}))
PY
