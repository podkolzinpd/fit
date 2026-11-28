#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" = 0
test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd
test -e /opt/fit-copy/PRODUCTION_ACTIVE
mode=${1:?};id=${2:?}
[[ "$id" =~ ^[0-9]+-[0-9]+$ ]]
root="/opt/fit/operations/$id"
revision=$(cat /opt/fit/RUNNING_SHA)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
image="localhost/fit-api:$revision"
case "$mode" in
 backup)
  exec 9>/run/lock/fit-yc-release.lock
  flock --timeout 900 9
  directory="/opt/fit/backup-attempts/$id"
  test ! -e "$directory"
  install -d -m 700 "$directory"
  container="fit-yc-backup-restore-$id"
  volume="$container"
  podman container exists "$container" && exit 1
  podman volume exists "$volume" && exit 1
  cleanup(){
    podman rm --force --ignore "$container" >/dev/null
    if podman volume exists "$volume";then podman volume rm "$volume" >/dev/null;fi
    rm -f -- "$directory/original.dump" "$directory/readback.dump"
  }
  trap cleanup EXIT
  podman run --rm --read-only --user 0 --network host --memory=512m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
    --env-file /opt/fit/secrets/copy-owner.env --env-file /opt/fit/secrets/yandex-backup.env --env BACKUP_ATTEMPT="$id" \
    -v "$directory:/backup" -v "$root/scripts:/ops:ro" "$image" node /ops/yandex-vm-backup.mjs
  restore_image="localhost/fit-yc-backup-restore:$revision"
  podman build --pull=missing --memory=512m --cpu-period=100000 --cpu-quota=50000 -t "$restore_image" -f "$root/infra/cloudru/backup-restore.Dockerfile" "$root/infra/cloudru" >/dev/null
  podman volume create "$volume" >/dev/null
  podman run --detach --name "$container" --network=none --memory=512m --cpus=0.5 --pids-limit=256 \
    --env POSTGRES_USER=fit_owner --env POSTGRES_DB=fit_restore --env POSTGRES_HOST_AUTH_METHOD=trust \
    -v "$volume:/var/lib/postgresql/data" -v "$directory:/backup:ro" "$restore_image" >/dev/null
  for n in $(seq 1 30);do
    if podman exec "$container" pg_isready -U fit_owner -d fit_restore >/dev/null 2>&1;then break;fi
    test "$n" -lt 30;sleep 1
  done
  podman exec "$container" psql -U fit_owner -d fit_restore -v ON_ERROR_STOP=1 -qc 'create role fit_api nologin; create role fit_datalens nologin;' >/dev/null
  if ! podman exec --user 0 "$container" pg_restore --clean --if-exists --no-owner --exit-on-error --username fit_owner --dbname fit_restore /backup/readback.dump > /dev/null 2> "$directory/private-restore-error.txt";then
    chmod 600 "$directory/private-restore-error.txt"
    echo 'yandex_backup_restore_sql_failed=true';exit 1
  fi
  podman run --rm --read-only --user 0 --network "container:$container" --memory=256m --cpus=0.5 --cap-drop=ALL --security-opt=no-new-privileges \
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
