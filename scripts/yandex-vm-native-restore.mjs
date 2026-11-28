import {spawnSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {restoreDatabase,nativeRestoreList} from './yandex-vm-restore-policy.mjs';
try{
 const database=restoreDatabase(process.env.BACKUP_ATTEMPT);
 if(process.env.MIGRATION_DATABASE_HOST!=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net'||process.env.MIGRATION_DATABASE_PORT!=='6432'||process.env.MIGRATION_DATABASE_NAME!=='fit'||process.env.MIGRATION_DATABASE_USER!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full')throw Error('restore_target_rejected');
 const list=spawnSync('pg_restore',['--list','/backup/readback.dump'],{encoding:'utf8',maxBuffer:4*1024*1024});
 if(list.status!==0)throw Error('restore_list_failed');
 await writeFile('/backup/restore.list',nativeRestoreList(list.stdout),{mode:0o600});
 const result=spawnSync('pg_restore',['--dbname='+database,'--single-transaction','--exit-on-error','--no-owner','--use-list=/backup/restore.list','/backup/readback.dump'],{env:{...process.env,PGHOST:process.env.MIGRATION_DATABASE_HOST,PGPORT:'6432',PGDATABASE:database,PGUSER:'fit_owner',PGPASSWORD:process.env.MIGRATION_DATABASE_PASSWORD,PGSSLMODE:'verify-full',PGSSLROOTCERT:'/app/certs/yandex-cloud-ca.pem',PGCONNECT_TIMEOUT:'10'},encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024});
 if(result.status!==0){await writeFile('/backup/private-restore-error.txt',result.stderr??'',{mode:0o600});throw Error('restore_sql_failed');}
 console.log(JSON.stringify({event:'yandex_native_restore_completed'}));
}catch(e){console.log(JSON.stringify({event:'yandex_native_restore_failed',reason:/^restore_[a-z_]+$/.test(e.message??'')?e.message:'database'}));process.exitCode=1;}
