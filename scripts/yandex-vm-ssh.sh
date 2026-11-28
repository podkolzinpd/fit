#!/usr/bin/env bash
# A single GitHub-hosted job gets SSH from its own /32, then removes the rule.
set -Eeuo pipefail
test "$GITHUB_REPOSITORY" = podkolzinpd/fit
[[ "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+-[0-9]+$ ]]
test -n "${FIT_YC_SSH_PRIVATE_KEY:?}"
group=enp603jbho724jkd4vci
folder=b1gt7dfqg9sht9slnno5
scratch=$(mktemp -d "$RUNNER_TEMP/fit-yc-ssh.XXXXXX")
chmod 700 "$scratch"
tag="fit-gh-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-${GITHUB_JOB:?}"
rule=
cleanup() {
  local original=$?
  trap - EXIT INT TERM
  set +e
  local failed=0
  # Read back even after an unknown create outcome. Never remove another job's rule.
  yc vpc security-group get "$group" --format json > "$scratch/group-final.json"
  if test "$?" = 0;then
    if ids=$(jq -r --arg tag "$tag" '.rules[] | select(.description==$tag) | .id' "$scratch/group-final.json");then
      while IFS= read -r id;do
        test -n "$id" || continue
        yc vpc security-group update-rules "$group" --delete-rule-id "$id" --format json > /dev/null || failed=1
      done <<< "$ids"
    else failed=1;fi
  else failed=1;fi
  rm -f -- "$scratch/key" "$scratch/ssh.conf"
  if test "$failed" != 0;then echo 'Temporary SSH rule cleanup failed.' >&2;exit 1;fi
  echo 'temporary_github_ssh_access_removed=true'
  exit "$original"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
yc vpc security-group get "$group" --format json > "$scratch/group.json"
jq -e --arg folder "$folder" '.folder_id==$folder' "$scratch/group.json" >/dev/null
ip=$(curl --fail --silent --show-error --max-time 15 https://api.ipify.org)
python3 - "$ip" <<'PY'
import ipaddress,sys
ip=ipaddress.ip_address(sys.argv[1])
assert ip.version==4 and ip.is_global
PY
yc vpc security-group update-rules "$group" \
  --add-rule "direction=ingress,port=22,protocol=tcp,v4-cidrs=$ip/32,description=$tag" \
  --format json > "$scratch/group-updated.json"
rule=$(jq -er --arg tag "$tag" '.rules[] | select(.description==$tag) | .id' "$scratch/group-updated.json")
test -n "$rule"
umask 077
printf '%s\n' "$FIT_YC_SSH_PRIVATE_KEY" > "$scratch/key"
unset FIT_YC_SSH_PRIVATE_KEY
cat > "$scratch/ssh.conf" <<EOF
Host fit-yc
  HostName 89.169.148.38
  User deploy
  IdentityFile $scratch/key
  IdentitiesOnly yes
  StrictHostKeyChecking yes
  UserKnownHostsFile $GITHUB_WORKSPACE/scripts/yandex-vm-known-hosts
  ConnectTimeout 15
  ServerAliveInterval 15
EOF
export FIT_YC_SSH_CONFIG="$scratch/ssh.conf"
for n in $(seq 1 12);do
  if ssh -F "$FIT_YC_SSH_CONFIG" fit-yc 'test "$(curl -fsS --max-time 5 -H Metadata-Flavor:Google http://169.254.169.254/computeMetadata/v1/instance/id)" = fhm0ju8244ctffsq4lvd';then break;fi
  test "$n" -lt 12
  sleep 5
done
"$@"
