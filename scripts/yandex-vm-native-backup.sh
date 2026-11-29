#!/usr/bin/env bash
# The provider-protected validation DB stays empty outside a rollback-only drill.
set -euo pipefail
cluster=c9q5ic9v0500c217e71n
database=fit_restore_46200779354_1
[[ "${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}" =~ ^[0-9]+-[0-9]+$ ]]
yc managed-postgresql cluster get "$cluster" --format json | jq -e 'select(.folder_id=="b1gt7dfqg9sht9slnno5" and .deletion_protection==true)' >/dev/null
yc managed-postgresql database get "$database" --cluster-id "$cluster" --format json | jq -e --arg cluster "$cluster" --arg db "$database" 'select(.name==$db and .cluster_id==$cluster and .owner=="fit_owner")' >/dev/null
bash scripts/yandex-vm-ssh.sh bash scripts/yandex-vm-operation.sh backup
