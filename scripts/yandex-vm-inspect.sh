#!/usr/bin/env bash
set -euo pipefail
ssh -F "${FIT_YC_SSH_CONFIG:?}" fit-yc 'sudo python3 -' <<'PY'
import json,shutil,subprocess,re
from pathlib import Path
assert Path('/opt/fit-copy/PRODUCTION_ACTIVE').exists()
units={n:subprocess.run(['systemctl','is-active','--quiet',n]).returncode==0 for n in ['fit-api','fit-frontend-stage','fit-speechkit','fit-jitsi','nginx','coturn','fit-background.timer','certbot.timer']}
assert all(units.values())
print(json.dumps({'event':'hosted_yandex_vm_inspected','units':units,'release':Path('/opt/fit/RUNNING_SHA').read_text().strip(),'hostNode':shutil.which('node'),'hostPodman':shutil.which('podman'),'diskFreeBytes':shutil.disk_usage('/').free}))
for d in sorted(Path('/opt/fit/incoming').glob('*'))[-5:]:
    if d.is_dir():print(json.dumps({'event':'release_transfer_files','attempt':d.name,'files':[{ 'name':p.name,'bytes':p.stat().st_size } for p in d.iterdir() if p.is_file() and p.name in ['source.tar.gz','frontend-release.json','api-image.tar.gz','promote.sh','FINISHED']]}))
print(json.dumps({'event':'sshd_sftp_subsystem','lines':[line.strip() for line in Path('/etc/ssh/sshd_config').read_text().splitlines() if line.strip().startswith('Subsystem')]}))
for p in sorted(Path('/opt/fit/backup-attempts').glob('*/private-restore-error.txt'))[-5:]:
    content=p.read_text()[:131072]
    codes=[]
    for role in ['fit_api','fit_owner','fit_datalens','mdb_admin','mdb_monitor','mdb_replication']:
        if f'role "{role}" does not exist' in content:codes.append('missing_role:'+role)
    for ext in ['pgaudit','pg_stat_statements','plpgsql']:
        if re.search(r'extension "'+ext+r'".*(?:not available|no installation)',content):codes.append('missing_extension:'+ext)
    for text,label in [('permission denied','permission_denied'),('must be owner','owner_required'),('has no installation script','extension_version'),('already exists','object_exists'),('unrecognized configuration parameter','server_parameter')]:
        if text in content:codes.append(label)
    vocabulary=set('cannot drop schema because other objects depend on it extension collation type unsupported superuser only must be current grantor role grant not a member of function invalid input syntax relation constraint duplicate key violates already exists permission denied value sequence setting parameter reserved name is an owner database some under version control file could open stat no such directory or system catalog operator query timeout terminating connection administrator command configuration object alter create provider icu libc encoding locale zero length delimited identifier copy from stdin failed public references column trusted privileges required language change default'.split())
    terms=[]
    for line in content.splitlines():
        if 'ERROR:' in line:
            line=re.sub(r'"[^"\n]*"|\x27[^\x27\n]*\x27','',line.split('ERROR:',1)[1])
            terms.append([word for word in re.findall('[a-z]+',line.lower()) if word in vocabulary])
    functionNames=[]
    for line in content.splitlines():
        if 'ERROR:' in line:
            for name in re.findall(r'function ([a-z_][a-z0-9_]+)',line):
                functionNames.append(name)
    parameters=[]
    for line in content.splitlines():
        if 'ERROR:' in line:parameters.extend(re.findall(r'parameter "([a-z_][a-z0-9_.]{0,63})"',line))
    commandKinds=[m.group(1) for m in re.finditer(r'Command was: (CREATE|ALTER|DROP|GRANT|REVOKE|SET|COPY|SELECT)\b',content)]
    print(json.dumps({'event':'private_restore_error_classification','attempt':p.parent.name,'codes':codes,'errors':content.count('ERROR:'),'reasonTerms':terms,'parameterNames':parameters,'commandKinds':commandKinds,'functionNames':functionNames,'grantFunctions':re.findall(r'ON FUNCTION ([a-z_][a-z0-9_.]{0,100})\(',content)}))
for p in sorted(Path('/opt/fit/backup-attempts').glob('*/restore.list'))[-5:]:
    matches=[]
    for line in p.read_text().splitlines():
        if ' ACL ' in line and 'FUNCTION pg_replication_origin_advance(' in line:
            matches.append({'namespace':line.split(' ACL ',1)[1].split(' FUNCTION ',1)[0],'skipped':line.startswith(';')})
    defaults=[]
    for line in p.read_text().splitlines():
        if ' DEFAULT ACL ' in line:
            role=line.rsplit(' ',1)[-1]
            defaults.append({'role':role if role in ['fit_owner','mdb_admin','postgres','mdb_monitor','mdb_replication','pg_database_owner'] else 'other_role','skipped':line.startswith(';')})
    print(json.dumps({'event':'provider_default_acl_toc','attempt':p.parent.name,'entries':defaults}))
    print(json.dumps({'event':'provider_catalog_acl_toc','attempt':p.parent.name,'entries':matches}))
PY
ssh -F "${FIT_YC_SSH_CONFIG:?}" fit-yc 'revision=$(cat /opt/fit/RUNNING_SHA); sudo podman run -i --rm --read-only --network host --env-file /opt/fit/secrets/copy-owner.env "localhost/fit-api:$revision" node --input-type=module' <<'JS'
import {buildDatabaseConnectionConfig} from '/app/dist/db/connection-config.js';
import {createRequire} from 'node:module';
const {Client}=createRequire('/app/package.json')('pg');
const db=new Client({...buildDatabaseConnectionConfig('MIGRATION_DATABASE'),connectionTimeoutMillis:10000,query_timeout:10000});
try{await db.connect();console.log(JSON.stringify({event:'database_owner_capabilities',rows:(await db.query('select rolcreatedb,rolcreaterole,rolsuper from pg_roles where rolname=current_user')).rows}));}catch(e){console.log(JSON.stringify({event:'database_metadata_failed',code:/^[A-Z0-9]{5}$/.test(e.code??'')?e.code:'unknown'}));process.exitCode=1;}finally{await db.end();}
JS

probe="$RUNNER_TEMP/fit-transfer-probe-$GITHUB_RUN_ID"
dd if=/dev/urandom of="$probe" bs=1M count=4 status=none
for protocol in sftp legacy;do
  started=$(date +%s)
  if test "$protocol" = legacy;then opts=(-O);else opts=();fi
  if timeout 100 scp "${opts[@]}" -F "$FIT_YC_SSH_CONFIG" "$probe" "fit-yc:/tmp/fit-transfer-probe-$GITHUB_RUN_ID";then
    echo "transfer_probe_protocol=$protocol seconds=$(( $(date +%s)-started )) bytes=4194304"
  else echo "transfer_probe_protocol=$protocol failed=true";fi
  ssh -F "$FIT_YC_SSH_CONFIG" fit-yc "rm -f /tmp/fit-transfer-probe-$GITHUB_RUN_ID"
done
rm -f "$probe"
