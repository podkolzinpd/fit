import {createRequire} from 'node:module';
import {readFile,writeFile,stat,chmod} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {encryptCloudruBackup,decryptCloudruBackup} from '/app/dist/cloudru-backup.js';
import {buildDatabaseConnectionConfig} from '/app/dist/db/connection-config.js';
import {databaseManifest} from './yandex-vm-db-manifest.mjs';
const require=createRequire('/app/package.json');
const {Client}=require('pg');
const {S3Client,GetBucketAclCommand,GetBucketPolicyCommand,PutObjectCommand,GetObjectCommand}=require('@aws-sdk/client-s3');
const bucket='fit-copy-backups-b1gt7dfqg9sht9slnno5';
let storage;
try{
 if(process.getuid()!==0||process.env.MIGRATION_DATABASE_HOST!=='rc1a-ps1pjrrchshmr1nd.mdb.yandexcloud.net'||process.env.MIGRATION_DATABASE_PORT!=='6432'||process.env.MIGRATION_DATABASE_NAME!=='fit'||process.env.MIGRATION_DATABASE_USER!=='fit_owner'||process.env.MIGRATION_DATABASE_SSL_MODE!=='verify-full'||!/^\d+-\d+$/.test(process.env.BACKUP_ATTEMPT??''))throw Error('backup_target_rejected');
 const directory=await stat('/backup');if(directory.uid!==0||(directory.mode&0o077)!==0)throw Error('backup_directory_rejected');
 storage=new S3Client({endpoint:'https://storage.yandexcloud.net',region:'ru-central1',maxAttempts:3,credentials:{accessKeyId:process.env.YANDEX_BACKUP_ACCESS_KEY_ID,secretAccessKey:process.env.YANDEX_BACKUP_SECRET_ACCESS_KEY}});
 const acl=await storage.send(new GetBucketAclCommand({Bucket:bucket}));
 // Object Storage may return an empty Owner.ID. Bind every actual grant to
 // the exact dedicated backup principal instead of accepting arbitrary owners.
 if(!acl.Grants?.length||acl.Grants.some(g=>g.Grantee?.Type!=='CanonicalUser'||g.Grantee.ID!=='ajemjnvu3ue707cv01e2'||!['READ','WRITE','READ_ACP','WRITE_ACP','FULL_CONTROL'].includes(g.Permission)))throw Error('backup_acl_rejected');
 try{await storage.send(new GetBucketPolicyCommand({Bucket:bucket}));throw Error('backup_policy_rejected');}catch(e){if(!['NoSuchBucketPolicy','NoSuchPolicy'].includes(e.name))throw e;}
 const config=buildDatabaseConnectionConfig('MIGRATION_DATABASE');
 const db=new Client({...config,connectionTimeoutMillis:10000,query_timeout:30000});
 let manifest;
 try{
  await db.connect();await db.query('begin isolation level repeatable read read only');
  const snapshot=(await db.query('select pg_export_snapshot() snapshot')).rows[0].snapshot;
  manifest=await databaseManifest(db);
  const r=spawnSync('pg_dump',['--format=custom','--no-owner','--snapshot='+snapshot,'--file=/backup/original.dump'],{env:{...process.env,PGHOST:config.host,PGPORT:'6432',PGDATABASE:'fit',PGUSER:'fit_owner',PGPASSWORD:config.password,PGSSLMODE:'verify-full',PGSSLROOTCERT:'/app/certs/yandex-cloud-ca.pem',PGCONNECT_TIMEOUT:'10'},encoding:'utf8',timeout:300000,maxBuffer:1024*1024});
  if(r.status!==0){await writeFile('/backup/private-error.txt',r.stderr??'',{mode:0o600});throw Error('backup_dump_failed');}
  await chmod('/backup/original.dump',0o600);await db.query('rollback');
 }finally{await db.end();}
 if((await stat('/backup/original.dump')).size>64*1024*1024)throw Error('backup_size_limit');
 const plain=await readFile('/backup/original.dump');
 const encrypted=encryptCloudruBackup(plain,process.env.FIT_BACKUP_ENCRYPTION_KEY);
 const digest=createHash('sha256').update(encrypted).digest('hex');
 const key='db/'+new Date().toISOString().slice(0,10)+'/'+process.env.BACKUP_ATTEMPT+'.dump.aesgcm';
 await storage.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:encrypted,ContentType:'application/octet-stream',IfNoneMatch:'*',Metadata:{sha256:digest,'encryption-format':'FITBKP01','key-version':'v1'}}));
 const response=await storage.send(new GetObjectCommand({Bucket:bucket,Key:key}));
 const bytes=Buffer.from(await response.Body.transformToByteArray());
 if(bytes.length!==encrypted.length||createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('backup_readback_mismatch');
 const restored=decryptCloudruBackup(bytes,process.env.FIT_BACKUP_ENCRYPTION_KEY);
 if(!restored.equals(plain))throw Error('backup_decryption_mismatch');
 await writeFile('/backup/readback.dump',restored,{mode:0o600});
 await writeFile('/backup/manifest.json',JSON.stringify(manifest),{mode:0o600});
 console.log(JSON.stringify({event:'yandex_encrypted_backup_readback_verified',tables:manifest.tables.length,rows:manifest.rows,encryptedBytes:bytes.length,sha256:digest}));
}catch(e){console.log(JSON.stringify({event:'yandex_backup_failed',reason:/^backup_[a-z_]+$/.test(e.message??'')?e.message:'storage_or_database',status:e.$metadata?.httpStatusCode??0}));process.exitCode=1;}
finally{storage?.destroy();}
