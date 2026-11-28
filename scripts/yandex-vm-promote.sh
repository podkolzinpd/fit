#!/usr/bin/env bash
set -Eeuo pipefail
test "$(id -u)" = 0
test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd
test -e /opt/fit-copy/PRODUCTION_ACTIVE
exec 9>/run/lock/fit-yc-release.lock
flock --timeout 900 9
incoming=${1:?};sha=${2:?};attempt=${3:?}
[[ "$sha" =~ ^[a-f0-9]{40}$ && "$attempt" =~ ^[0-9]+-[0-9]+$ ]]
test "$incoming" = "/opt/fit/incoming/$attempt"
release="/opt/fit/releases/$sha/$attempt"
test ! -e "$release"
install -d -m 755 "$release"
tar -xzf "$incoming/source.tar.gz" -C "$release"
cd "$release"
gzip -dc "$incoming/api-image.tar.gz" | podman load >/dev/null
image="localhost/fit-api:$sha"
podman image exists "$image"
old_sha=$(cat /opt/fit/RUNNING_SHA)
[[ "$old_sha" =~ ^[a-f0-9]{40}$ ]]
candidate="fit-yandex-candidate-$attempt"
test ! -e "$incoming/previous-api.service"
cp -p /etc/systemd/system/fit-api.service "$incoming/previous-api.service"
cp -p /opt/fit/RUNNING_SHA "$incoming/previous-sha"
api_changed=false
frontend_changed=false
cleanup(){ podman rm --force --ignore "$candidate" >/dev/null; }
rollback(){
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  cleanup
  if test "$frontend_changed" = true;then
    cp "$incoming/previous-frontend.conf" /etc/nginx/fit-frontend-stage.conf
    cp "$incoming/previous-frontend.service" /etc/systemd/system/fit-frontend-stage.service
    ln -s "$old_frontend" "$incoming/frontend.previous"
    mv -Tf "$incoming/frontend.previous" /opt/fit/frontend/current
    systemctl daemon-reload
    systemctl restart fit-frontend-stage.service || { echo 'Frontend rollback failed.' >&2;exit 1; }
  fi
  if test "$api_changed" = true;then
    cp "$incoming/previous-sha" /opt/fit/RUNNING_SHA
    cp "$incoming/previous-api.service" /etc/systemd/system/fit-api.service
    systemctl daemon-reload
    if ! systemctl restart fit-api.service;then echo 'API rollback failed.' >&2;exit 1;fi
    for n in $(seq 1 30);do
      if curl -fsS --max-time 5 http://127.0.0.1:18080/health | jq -e --arg sha "$old_sha" '.releaseId==$sha' >/dev/null;then echo 'previous_api_restored=true';exit "$code";fi
      sleep 2
    done
    echo 'API rollback readiness failed.' >&2
  fi
  exit "$code"
}
trap rollback ERR
trap 'rollback 130' INT
trap 'rollback 143' TERM
trap 'cleanup; touch "$incoming/FINISHED"' EXIT
current_main(){ curl -fsS --max-time 15 https://api.github.com/repos/podkolzinpd/fit/commits/main | jq -er '.sha'; }
test "$(current_main)" = "$sha"
# Bound the owner environment without exposing its contents.
python3 - <<'PY'
from pathlib import Path
def env(p):return dict(x.split('=',1) for x in Path(p).read_text().splitlines() if x and not x.startswith('#') and '=' in x)
a=env('/opt/fit/secrets/api.env');o=env('/opt/fit/secrets/copy-owner.env')
assert a['DATABASE_HOST']=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net' and a['DATABASE_PORT']=='6432' and a['DATABASE_USER']=='fit_api' and a['DATABASE_NAME']=='fit' and a['DATABASE_SSL_MODE']=='verify-full'
assert a['FIT_MEDIA_STORAGE_PROVIDER']=='yandex' and a['YANDEX_OAUTH_CLIENT_ID']=='fdc7e12c472b475690fbb387d8698663'
assert o['MIGRATION_DATABASE_HOST']==a['DATABASE_HOST'] and o['MIGRATION_DATABASE_USER']=='fit_owner'
PY
backup="/opt/fit/db-backups/$sha/$attempt"
install -d -m 700 "$backup"
flock --timeout 65 /run/lock/fit-cloudru-background.lock \
  podman run --rm --read-only --user 0 --network host --cap-drop=ALL --security-opt=no-new-privileges \
  --env-file /opt/fit/secrets/copy-owner.env --env FIT_YC_MIGRATION_CONFIRMATION=APPLY_YANDEX_VM_PENDING_MIGRATIONS \
  -v "$backup:/backup" -v "$release/scripts/yandex-vm-migrate.mjs:/vm-migrate.mjs:ro" "$image" node /vm-migrate.mjs
podman run --detach --name "$candidate" --publish 127.0.0.1:18082:8080 \
  --env-file /opt/fit/secrets/api.env --env APP_ENV=stage --env PORT=8080 --env FIT_RELEASE_ID="$sha" "$image" >/dev/null
for n in $(seq 1 30);do
  if curl -fsS --max-time 5 http://127.0.0.1:18082/ready >/dev/null;then break;fi
  test "$n" -lt 30;sleep 2
done
curl -fsS --max-time 10 http://127.0.0.1:18082/health | jq -e --arg sha "$sha" '.releaseId==$sha' >/dev/null
test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:18082/v1/clients)" = 401
cleanup
# Keep systemd in charge after every release and reboot, with the exact new image.
test "$(current_main)" = "$sha"
api_changed=true
python3 - "$sha" <<'PY'
import re,sys
from pathlib import Path
p=Path('/etc/systemd/system/fit-api.service');s=p.read_text()
s,n=re.subn(r'(?<=FIT_RELEASE_ID=)[a-f0-9]{40}',sys.argv[1],s);assert n==1
s,n=re.subn(r'(?<=localhost/fit-api:)[a-f0-9]{40}',sys.argv[1],s);assert n==1
next_path=p.with_name(p.name+'.next');next_path.write_text(s);next_path.chmod(0o644);next_path.replace(p)
PY
printf '%s\n' "$sha" > /opt/fit/.RUNNING_SHA.next
chmod 644 /opt/fit/.RUNNING_SHA.next
mv -Tf /opt/fit/.RUNNING_SHA.next /opt/fit/RUNNING_SHA
systemctl daemon-reload
systemctl restart fit-api.service
for n in $(seq 1 30);do
  if curl -fsS --max-time 5 http://127.0.0.1:18080/ready >/dev/null;then break;fi
  test "$n" -lt 30;sleep 2
done
curl -fsS --max-time 10 http://127.0.0.1:18080/health | jq -e --arg sha "$sha" '.releaseId==$sha' >/dev/null
install -d -m 755 /opt/fit/tools
if ! test -x /opt/fit/tools/node;then podman cp fit-api-stage:/usr/local/bin/node /opt/fit/tools/node;chmod 755 /opt/fit/tools/node;fi
export PATH="/opt/fit/tools:$PATH"
export RUNNER_TEMP="$incoming/tmp"
mkdir -p "$RUNNER_TEMP"
candidate_dir="/opt/fit/frontend/candidates/$sha-$attempt"
prepared="$incoming/prepared"
test ! -e "$prepared"
node scripts/prepare-cloudru-frontend.mjs "$incoming/frontend-release.json" "$prepared" "$sha" "$candidate_dir/site"
install -d -m 755 /opt/fit/frontend/candidates
cp -a "$prepared" "$candidate_dir"
test "$(current_main)" = "$sha"
old_frontend=$(readlink -f /opt/fit/frontend/current)
cp -p /etc/nginx/fit-frontend-stage.conf "$incoming/previous-frontend.conf"
cp -p /etc/systemd/system/fit-frontend-stage.service "$incoming/previous-frontend.service"
frontend_changed=true
bash scripts/promote-cloudru-frontend.sh "$incoming/frontend-release.json" "$candidate_dir" "$sha"
curl -fsS --max-time 10 --resolve fit-training.ru:443:127.0.0.1 https://fit-training.ru/api/health | jq -e --arg sha "$sha" '.releaseId==$sha' >/dev/null
echo "yandex_vm_release_verified=$sha"
trap - ERR
