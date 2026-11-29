import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {cloudruBackupStorageCredentials,assertPrivateBackupAcl,decryptCloudruBackup,encryptCloudruBackup} from '/app/dist/cloudru-backup.js';
import {planMediaAclReadRepair} from './repair-cloudru-media-acl.mjs';
import {assertYandexBackupAcl} from './yandex-vm-backup-policy.mjs';
const {S3Client,ListObjectsV2Command,GetBucketAclCommand,GetBucketVersioningCommand,ListObjectVersionsCommand,GetObjectCommand,PutObjectCommand}=createRequire('/app/package.json')('@aws-sdk/client-s3');
const kind=process.env.ARCHIVE_KIND??'backups';
const buckets={backups:'fit-cloudru-backups-c2ad3760',state:'fit-cloudru-tfstate-c2ad3760',media:'fit-cloudru-stage-media-c2ad3760'};
if(!Object.hasOwn(buckets,kind))throw Error('archive_kind_rejected');
const sourceBucket=buckets[kind];
const targetBucket='fit-copy-backups-b1gt7dfqg9sht9slnno5';
const sha=x=>createHash('sha256').update(x).digest('hex');
const validKey=x=>kind!=='backups'?typeof x==='string'&&x.length>0&&x.length<2048&&!/[\x00-\x1f\x7f]/.test(x):/^db\/\d{4}-\d{2}-\d{2}\/\d+-\d+\.dump\.aesgcm$/.test(x??'');
let source,target,stage='configuration';
try{
 if(process.getuid()!==0||!/^\d+-\d+$/.test(process.env.ARCHIVE_ATTEMPT??''))throw Error('archive_configuration_rejected');
 source=new S3Client({endpoint:'https://s3.cloud.ru',forcePathStyle:true,region:'ru-central-1',maxAttempts:3,credentials:cloudruBackupStorageCredentials(process.env)});
 target=new S3Client({endpoint:'https://storage.yandexcloud.net',region:'ru-central1',maxAttempts:3,credentials:{accessKeyId:process.env.YANDEX_BACKUP_ACCESS_KEY_ID,secretAccessKey:process.env.YANDEX_BACKUP_SECRET_ACCESS_KEY}});
 stage='source_acl';
 const sourceAcl=await source.send(new GetBucketAclCommand({Bucket:sourceBucket}));
 console.log(JSON.stringify({event:'cloudru_archive_source_acl',kind,ownerPresent:Boolean(sourceAcl.Owner?.ID),grants:sourceAcl.Grants?.length??0,canonicalGrants:(sourceAcl.Grants??[]).filter(x=>x.Grantee?.Type==='CanonicalUser').length,groupGrants:(sourceAcl.Grants??[]).filter(x=>x.Grantee?.Type==='Group').length,knownBackupGrants:(sourceAcl.Grants??[]).filter(x=>x.Grantee?.ID===process.env.CLOUDRU_BACKUP_ACCOUNT_ID).length}));
 if(kind==='media')planMediaAclReadRepair(sourceAcl);else assertPrivateBackupAcl(sourceAcl,process.env.CLOUDRU_BACKUP_ACCOUNT_ID);
 stage='target_acl';
 assertYandexBackupAcl(await target.send(new GetBucketAclCommand({Bucket:targetBucket})));
 stage='source_versioning';
 const versioning=(await source.send(new GetBucketVersioningCommand({Bucket:sourceBucket}))).Status;
 async function inventory(){
  const entries=[];let token,keyMarker,versionMarker;
  do{
   if(versioning){
    const page=await source.send(new ListObjectVersionsCommand({Bucket:sourceBucket,KeyMarker:keyMarker,VersionIdMarker:versionMarker}));
    for(const x of page.Versions??[])entries.push({key:x.Key,size:x.Size,version:x.VersionId,latest:x.IsLatest});
    for(const x of page.DeleteMarkers??[])entries.push({key:x.Key,version:x.VersionId,latest:x.IsLatest,deleted:true});
    keyMarker=page.IsTruncated?page.NextKeyMarker:undefined;versionMarker=page.IsTruncated?page.NextVersionIdMarker:undefined;
   }else{
    const page=await source.send(new ListObjectsV2Command({Bucket:sourceBucket,ContinuationToken:token}));
    for(const x of page.Contents??[])entries.push({key:x.Key,size:x.Size});
    token=page.IsTruncated?page.NextContinuationToken:undefined;
   }
   if(entries.length>10000)throw Error('archive_object_limit');
  }while(token||keyMarker);
  if(entries.some(x=>!validKey(x.key)||(!x.deleted&&(!Number.isSafeInteger(x.size)||x.size<0||x.size>128*1024*1024)))||entries.reduce((n,x)=>n+(x.size??0),0)>3*1024**3)throw Error('archive_inventory_rejected');
  return entries.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
 }
 stage='source_inventory';
 const before=await inventory();if(!before.length)throw Error('archive_inventory_empty');
 const receipts=[];let bytes=0;
 for(const item of before){
  if(item.deleted){receipts.push(item);continue;}
  stage='source_object';
  const value=await source.send(new GetObjectCommand({Bucket:sourceBucket,Key:item.key,...item.version?{VersionId:item.version}:{}}));
  const original=Buffer.from(await value.Body.transformToByteArray());
  if(original.length!==item.size)throw Error('archive_source_size_mismatch');
  const sourceDigest=sha(original);
  if(value.Metadata?.sha256&&value.Metadata.sha256!==sourceDigest)throw Error('archive_source_checksum_mismatch');
  if(kind==='backups'){const plain=decryptCloudruBackup(original,process.env.FIT_BACKUP_ENCRYPTION_KEY);plain.fill(0);}
  const encrypted=kind==='backups'?original:encryptCloudruBackup(original,process.env.FIT_BACKUP_ENCRYPTION_KEY);
  const digest=sha(encrypted);
  const key='cloudru-archive/'+sourceBucket+'/'+(item.version?'versions/'+sha(item.version)+'/':'current/')+(kind==='backups'?'':sourceDigest+'/')+item.key+(kind==='backups'?'':'.aesgcm');
  stage='target_put';
  try{await target.send(new PutObjectCommand({Bucket:targetBucket,Key:key,Body:encrypted,IfNoneMatch:'*',ContentType:'application/octet-stream',Metadata:{sha256:digest,'encryption-format':'FITBKP01','key-version':'v1'}}));}
  catch(e){if(e.$metadata?.httpStatusCode!==412)throw e;}
  stage='target_readback';
  const downloaded=await target.send(new GetObjectCommand({Bucket:targetBucket,Key:key}));
  const readback=Buffer.from(await downloaded.Body.transformToByteArray());
  if(kind==='backups'){if(readback.length!==encrypted.length||sha(readback)!==digest)throw Error('archive_target_readback_mismatch');}
  else{const plain=decryptCloudruBackup(readback,process.env.FIT_BACKUP_ENCRYPTION_KEY);if(sha(plain)!==sourceDigest)throw Error('archive_target_readback_mismatch');plain.fill(0);}
  receipts.push({...item,targetKey:key,sha256:sha(readback),sourceSha256:sourceDigest});bytes+=original.length;
 }
 stage='source_recheck';
 if(JSON.stringify(before)!==JSON.stringify(await inventory()))throw Error('archive_source_changed');
 stage='manifest';
 const manifest=Buffer.from(JSON.stringify({sourceBucket,versioning:versioning??'disabled',receipts}));
 const manifestKey='cloudru-archive/manifests/'+process.env.ARCHIVE_ATTEMPT+'.json';
 await target.send(new PutObjectCommand({Bucket:targetBucket,Key:manifestKey,Body:manifest,IfNoneMatch:'*',ContentType:'application/json',Metadata:{sha256:sha(manifest)}}));
 const mr=await target.send(new GetObjectCommand({Bucket:targetBucket,Key:manifestKey}));
 if(sha(Buffer.from(await mr.Body.transformToByteArray()))!==sha(manifest))throw Error('archive_manifest_readback_mismatch');
 console.log(JSON.stringify({event:'cloudru_backup_archive_verified',kind,sourceBucket,objects:receipts.filter(x=>!x.deleted).length,deleteMarkers:receipts.filter(x=>x.deleted).length,bytes,manifestSha256:sha(manifest),sourceVersioning:versioning??'disabled',sourceUnchanged:true}));
}catch(e){console.log(JSON.stringify({event:'cloudru_backup_archive_failed',kind,stage,reason:/^(archive_[a-z_]+|backup_bucket_not_private)$/.test(e.message??'')?e.message:'storage_or_crypto',status:e.$metadata?.httpStatusCode??0}));process.exitCode=1;}
finally{source?.destroy();target?.destroy();}
