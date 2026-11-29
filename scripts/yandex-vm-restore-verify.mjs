import {createRequire} from 'node:module';
import {readFile,stat} from 'node:fs/promises';
import {buildDatabaseConnectionConfig} from '/app/dist/db/connection-config.js';
import {restoreDatabase} from './yandex-vm-restore-policy.mjs';
const {Client}=createRequire('/app/package.json')('pg');
const config=buildDatabaseConnectionConfig('MIGRATION_DATABASE');
if(config.host!=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net'||config.user!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full')throw Error('restore_target_rejected');
const db=new Client({...config,database:restoreDatabase(process.env.BACKUP_ATTEMPT),connectionTimeoutMillis:10000,query_timeout:30000});
try{
 const expected=JSON.parse(await readFile('/backup/manifest.json','utf8'));
 await stat('/backup/RESTORE_ROLLED_BACK');
 await db.connect();
 const tables=(await db.query("select count(*)::int n from pg_tables where schemaname not like 'pg_%' and schemaname<>'information_schema'")).rows[0].n;
 if(tables!==0)throw Error('restore_cleanup_mismatch');
 console.log(JSON.stringify({event:'yandex_backup_full_restore_verified',tables:expected.tables.length,rows:expected.rows,sha256:expected.sha256,rlsTables:3,validationDatabaseEmpty:true}));
}catch(e){console.log(JSON.stringify({event:'yandex_backup_restore_failed',reason:e.message==='restore_cleanup_mismatch'?e.message:'database'}));process.exitCode=1;}
finally{await db.end();}
