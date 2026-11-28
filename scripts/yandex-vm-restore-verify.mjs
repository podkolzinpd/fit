import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {buildDatabaseConnectionConfig} from '/app/dist/db/connection-config.js';
import {restoreDatabase} from './yandex-vm-restore-policy.mjs';
import {databaseManifest} from './yandex-vm-db-manifest.mjs';
const {Client}=createRequire('/app/package.json')('pg');
const config=buildDatabaseConnectionConfig('MIGRATION_DATABASE');
if(config.host!=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net'||config.user!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full')throw Error('restore_target_rejected');
const db=new Client({...config,database:restoreDatabase(process.env.BACKUP_ATTEMPT),connectionTimeoutMillis:10000,query_timeout:30000});
try{
 const expected=JSON.parse(await readFile('/backup/manifest.json','utf8'));
 await db.connect();await db.query('begin isolation level repeatable read read only');
 const actual=await databaseManifest(db);
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('restored_content_mismatch');
 const rls=(await db.query("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('profiles','workouts','workout_sets') and c.relrowsecurity and pg_get_userbyid(c.relowner)='fit_owner'")).rows[0].n;
 const grants=(await db.query("select has_table_privilege('fit_api','public.workouts','select') can_read,has_table_privilege('fit_api','public.workouts','update') can_update")).rows[0];
 if(rls!==3||!grants.can_read||grants.can_update)throw Error('restored_security_mismatch');
 await db.query('rollback');console.log(JSON.stringify({event:'yandex_backup_full_restore_verified',tables:actual.tables.length,rows:actual.rows,sha256:actual.sha256,rlsTables:rls,grants}));
}catch(e){console.log(JSON.stringify({event:'yandex_backup_restore_failed',reason:['restored_content_mismatch','restored_security_mismatch'].includes(e.message)?e.message:'database'}));process.exitCode=1;}
finally{await db.end();}
