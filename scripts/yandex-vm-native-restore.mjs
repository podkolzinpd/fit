import {spawnSync} from 'node:child_process';
import {writeFile,appendFile,chmod,readFile} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {restoreDatabase,nativeRestoreList,nativeRestoreProof} from './yandex-vm-restore-policy.mjs';
try{
 restoreDatabase(process.env.BACKUP_ATTEMPT);
 if(process.env.MIGRATION_DATABASE_HOST!=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net'||process.env.MIGRATION_DATABASE_PORT!=='6432'||process.env.MIGRATION_DATABASE_NAME!=='fit'||process.env.MIGRATION_DATABASE_USER!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full')throw Error('restore_target_rejected');
 const list=spawnSync('pg_restore',['--list','/backup/readback.dump'],{encoding:'utf8',maxBuffer:4*1024*1024});
 if(list.status!==0)throw Error('restore_list_failed');
 await writeFile('/backup/restore.list',nativeRestoreList(list.stdout),{mode:0o600});
 const result=spawnSync('pg_restore',['--no-owner','--use-list=/backup/restore.list','--file=/backup/restore.sql','/backup/readback.dump'],{encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024});
 if(result.status!==0){await writeFile('/backup/private-restore-error.txt',result.stderr??'',{mode:0o600});throw Error('restore_sql_generation_failed');}
 await chmod('/backup/restore.sql',0o600);
 await writeFile('/backup/validate.sql',"BEGIN;\nDO $fit_empty$ BEGIN IF current_database()<>'fit_restore_46200779354_1' OR EXISTS(SELECT 1 FROM pg_tables WHERE schemaname NOT LIKE 'pg_%' AND schemaname<>'information_schema') THEN RAISE EXCEPTION 'restore_validation_database_not_empty'; END IF; END $fit_empty$;\nSET LOCAL timezone='UTC';\n",{mode:0o600});
 await pipeline(createReadStream('/backup/restore.sql'),createWriteStream('/backup/validate.sql',{flags:'a'}));
 const expected=JSON.parse(await readFile('/backup/manifest.json','utf8'));
 await appendFile('/backup/validate.sql',nativeRestoreProof(expected));
 console.log(JSON.stringify({event:'yandex_native_restore_script_prepared'}));
}catch(e){console.log(JSON.stringify({event:'yandex_native_restore_failed',reason:/^restore_[a-z_]+$/.test(e.message??'')?e.message:'database'}));process.exitCode=1;}
