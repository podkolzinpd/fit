#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd
test -e /opt/fit-copy/PRODUCTION_ACTIVE
mode=${1:?};id=${2:?}
[[ "$id" =~ ^[0-9]+-[0-9]+$ ]]
root="/opt/fit/operations/$id"
trap 'touch "$root/FINISHED"' EXIT
revision=$(cat /opt/fit/RUNNING_SHA)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
image="localhost/fit-api:$revision"
case "$mode" in
 maintain-disk)
  exec 9>/run/lock/fit-yc-release.lock
  flock --timeout 900 9
  curl -fsS --max-time 10 http://127.0.0.1:18080/ready >/dev/null
  python3 "$root/scripts/yandex-vm-retention.py"
  curl -fsS --max-time 10 http://127.0.0.1:18080/ready >/dev/null
  ;;
 backup)
  exec 9>/run/lock/fit-yc-release.lock
  flock --timeout 900 9
  directory="/opt/fit/backup-attempts/$id"
  test ! -e "$directory"
  install -d -m 700 "$directory"
  restore_client="fit-yc-restore-check-$id"
  podman container exists "$restore_client" && exit 1
  cleanup(){
    podman rm --force --ignore "$restore_client" >/dev/null
    rm -f -- "$directory/original.dump" "$directory/readback.dump" "$directory/restore.sql" "$directory/validate.sql"
    touch "$root/FINISHED"
  }
  trap cleanup EXIT
  podman run --rm --read-only --user 0 --network host --memory=512m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file /opt/fit/secrets/copy-owner.env --env-file /opt/fit/secrets/yandex-backup.env --env BACKUP_ATTEMPT="$id" \
    -v "$directory:/backup" -v "$root/scripts:/ops:ro" "$image" node /ops/yandex-vm-backup.mjs
  podman run --rm --read-only --user 0 --network host --memory=512m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file /opt/fit/secrets/copy-owner.env --env BACKUP_ATTEMPT="$id" \
    -v "$directory:/backup" -v "$root/scripts:/ops:ro" "$image" node /ops/yandex-vm-native-restore.mjs
  podman cp fit-api-stage:/app/certs/yandex-cloud-ca.pem "$directory/ca.pem"
  client_image='public.ecr.aws/docker/library/postgres:17@sha256:3cec7eb015ba8adb28139fa5c83b8489cdf0e666e53dfdf20f598ae0cc8739e3'
  if ! timeout --signal=TERM --kill-after=10s 300 podman run --name "$restore_client" --rm --read-only --user 0 --network host --memory=512m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file /opt/fit/secrets/copy-owner.env -v "$directory:/backup:ro" --entrypoint sh "$client_image" -c '
      export PGHOST="$MIGRATION_DATABASE_HOST" PGPORT=6432 PGUSER=fit_owner PGPASSWORD="$MIGRATION_DATABASE_PASSWORD" PGSSLMODE=verify-full PGSSLROOTCERT=/backup/ca.pem PGCONNECT_TIMEOUT=10
      exec psql --no-psqlrc --dbname=fit_restore_46200779354_1 --set=ON_ERROR_STOP=1 --quiet --tuples-only --no-align --file=/backup/validate.sql
    ' > "$directory/private-restore-output.txt" 2> "$directory/private-restore-error.txt";then
    chmod 600 "$directory/private-restore-error.txt" "$directory/private-restore-output.txt"
    echo 'yandex_native_restore_sql_failed=true';exit 1
  fi
  grep -qx 'yandex_native_full_restore_rolled_back' "$directory/private-restore-output.txt"
  touch "$directory/RESTORE_ROLLED_BACK"
  podman run --rm --read-only --user 0 --network host --memory=256m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file /opt/fit/secrets/copy-owner.env --env BACKUP_ATTEMPT="$id" \
    -v "$directory:/backup:ro" -v "$root/scripts:/ops:ro" "$image" node /ops/yandex-vm-restore-verify.mjs
  date -u +%Y-%m-%dT%H:%M:%SZ > /opt/fit/BACKUP_VERIFIED_AT
  chmod 644 /opt/fit/BACKUP_VERIFIED_AT
  ;;
 install-monitor)
  install -d -m 755 /opt/fit-monitor
  install -m 644 "$root/infra/monitoring/monitor.py" /opt/fit-monitor/monitor.py
  install -m 644 "$root/infra/monitoring/fit-monitor.service" "$root/infra/monitoring/fit-monitor.timer" /etc/systemd/system/
  systemd-analyze verify /etc/systemd/system/fit-monitor.service /etc/systemd/system/fit-monitor.timer
  systemctl daemon-reload
  systemctl enable --now fit-monitor.timer
  systemctl start fit-monitor.service
  test "$(systemctl show fit-monitor.service -p Result --value)" = success
  echo 'yandex_host_monitor_installed=true'
  ;;
 export-monitor)
  /usr/bin/python3 /opt/fit-monitor/monitor.py --mode export --state /var/lib/fit-monitor/state.json
  ;;
 *) exit 2;;
esac
