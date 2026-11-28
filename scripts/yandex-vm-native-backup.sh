#!/usr/bin/env bash
# Restore only into a disposable database on the exact provider-native cluster.
set -euo pipefail
cluster=c9q5ic9v0500c217e71n
folder=b1gt7dfqg9sht9slnno5
[[ "${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}" =~ ^[0-9]+-[0-9]+$ ]]
database="fit_restore_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}"
[[ "$database" =~ ^fit_restore_[0-9]+_[0-9]+$ && ${#database} -le 63 ]]
test "$(yc managed-postgresql cluster get "$cluster" --format json | jq -er .folder_id)" = "$folder"
databases(){ yc managed-postgresql database list --cluster-id "$cluster" --format json; }
test "$(databases | jq --arg db "$database" '[.[] | select(.name==$db)] | length')" = 0
cleanup(){
  local result=$?
  trap - EXIT INT TERM
  set +e
  local state
  state=$(databases) || { echo 'restore_database_cleanup_lookup_failed=true';exit 1; }
  if test "$(jq --arg db "$database" '[.[] | select(.name==$db)] | length' <<<"$state")" != 0;then
    jq -e --arg db "$database" --arg cluster "$cluster" '.[] | select(.name==$db and .cluster_id==$cluster and .owner=="fit_owner")' <<<"$state" >/dev/null || exit 1
    yc managed-postgresql database delete "$database" --cluster-id "$cluster" --quiet >/dev/null || exit 1
  fi
  test "$(databases | jq --arg db "$database" '[.[] | select(.name==$db)] | length')" = 0 || exit 1
  echo 'temporary_restore_database_removed=true'
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
yc managed-postgresql database create "$database" --cluster-id "$cluster" --owner fit_owner --lc-collate C --lc-type C --extensions pgaudit,pg_stat_statements >/dev/null
bash scripts/yandex-vm-ssh.sh bash scripts/yandex-vm-operation.sh backup
