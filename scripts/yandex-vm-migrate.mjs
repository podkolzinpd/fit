// Reuse the existing transactional migration engine with an exact VM/DB boundary.
import {createRequire} from 'node:module';
import {existsSync,statSync,writeFileSync,chmodSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {buildDatabaseConnectionConfig} from '/app/dist/db/connection-config.js';
import {migrateCloudruRelease,migrationFailureReason} from '/app/dist/cloudru-release-migrations.js';
const {Client}=createRequire('/app/package.json')('pg');
const host='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net';
try{
 if(process.getuid()!==0||process.env.FIT_YC_MIGRATION_CONFIRMATION!=='APPLY_YANDEX_VM_PENDING_MIGRATIONS'||process.env.MIGRATION_DATABASE_HOST!==host||process.env.MIGRATION_DATABASE_PORT!=='6432'||process.env.MIGRATION_DATABASE_NAME!=='fit'||process.env.MIGRATION_DATABASE_USER!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full')throw Error('yandex_migration_target_rejected');
 const config=buildDatabaseConnectionConfig('MIGRATION_DATABASE');
 const db=new Client({...config,connectionTimeoutMillis:10000});
 const backup=async()=>{
  const directory=statSync('/backup');
  if(!directory.isDirectory()||directory.uid!==0||(directory.mode&0o077)!==0||existsSync('/backup/before-migrations.dump'))throw Error('yandex_backup_path_rejected');
  const r=spawnSync('pg_dump',['--format=custom','--no-owner','--lock-wait-timeout=10s','--file=/backup/before-migrations.dump'],{env:{...process.env,PGHOST:host,PGPORT:'6432',PGDATABASE:'fit',PGUSER:'fit_owner',PGPASSWORD:config.password,PGSSLMODE:'verify-full',PGSSLROOTCERT:'/app/certs/yandex-cloud-ca.pem',PGCONNECT_TIMEOUT:'10'},encoding:'utf8',timeout:300000,maxBuffer:1024*1024});
  if(r.status!==0){writeFileSync('/backup/private-error.txt',r.stderr??'',{mode:0o600});throw Error('yandex_backup_failed');}
  chmodSync('/backup/before-migrations.dump',0o600);
  if(statSync('/backup/before-migrations.dump').size===0||spawnSync('pg_restore',['--list','/backup/before-migrations.dump'],{stdio:'ignore',timeout:30000}).status!==0)throw Error('yandex_backup_invalid');
 };
 let applied;
 try{await db.connect();applied=await migrateCloudruRelease({client:db,expectedDatabase:'fit',expectedOwner:'fit_owner',directory:'/app/db/migrations',backup});}finally{await db.end();}
 console.log(JSON.stringify({event:'yandex_vm_migrations_verified',applied}));
}catch(e){console.log(JSON.stringify({event:'yandex_vm_migration_failed',reason:e.message?.startsWith('yandex_')?e.message:migrationFailureReason(e),code:/^[0-9A-Z]{5}$/.test(e.code??'')?e.code:'unknown'}));process.exitCode=1;}
