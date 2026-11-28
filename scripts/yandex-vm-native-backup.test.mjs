import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {restoreDatabase,nativeRestoreList,nativeRestoreProof} from './yandex-vm-restore-policy.mjs';

async function exercise({childCode=0,wrongFolder=false,wrongOwner=false}={}){
 const root=await mkdtemp(join(tmpdir(),'fit-native-backup-'));
 const bin=join(root,'bin');await mkdir(bin);await mkdir(join(root,'scripts'));
 const log=join(root,'events.jsonl');
 await writeFile(join(root,'scripts/yandex-vm-ssh.sh'),`echo child >> "$TEST_LOG"\nexit ${childCode}\n`);
 await writeFile(join(bin,'yc'),`#!/usr/bin/env python3
import sys,json,os
+a=sys.argv[1:]
+with open(os.environ['TEST_LOG'],'a') as f:f.write(json.dumps(a)+'\\n')
+if a[:3]==['managed-postgresql','cluster','get']:print(json.dumps({'folder_id':os.environ['TEST_FOLDER'],'deletion_protection':True}))
+elif a[:3]==['managed-postgresql','database','get']:print(json.dumps({'name':'fit_restore_46200779354_1','owner':os.environ['TEST_OWNER'],'cluster_id':'c9q5ic9v0500c217e71n'}))
+else:sys.exit(9)
`.replaceAll('\n+','\n'),{mode:0o755});
 try{
  const result=spawnSync('bash',[resolve('scripts/yandex-vm-native-backup.sh')],{cwd:root,encoding:'utf8',timeout:15000,env:{...process.env,PATH:bin+':'+process.env.PATH,GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',TEST_LOG:log,TEST_FOLDER:wrongFolder?'other':'b1gt7dfqg9sht9slnno5',TEST_OWNER:wrongOwner?'other':'fit_owner'}});
  return {result,events:(await readFile(log,'utf8')).trim().split('\n')};
 }finally{await rm(root,{recursive:true,force:true});}
}
test('native drill uses the existing validation database without changing provider protection',async()=>{
 const x=await exercise();assert.equal(x.result.status,0,x.result.stderr);assert(x.events.includes('child'));
 assert(!x.events.some(s=>/create|delete|update/.test(s)));
});
test('failed verification preserves failure without changing provider state',async()=>{
 const x=await exercise({childCode:7});assert.equal(x.result.status,7,x.result.stderr);
 assert(!x.events.some(s=>/create|delete|update/.test(s)));
});
test('wrong folder or database owner is rejected before reaching the VM',async()=>{
 for(const options of [{wrongFolder:true},{wrongOwner:true}]){
  const x=await exercise(options);assert.notEqual(x.result.status,0);assert(!x.events.includes('child'));
 }
});
test('restore target is fixed to the protected validation database',()=>{
 assert.equal(restoreDatabase('123-1'),'fit_restore_46200779354_1');
 for(const value of ['fit','123-1;drop database fit','../123','', '1'.repeat(70)+'-1'])assert.throws(()=>restoreDatabase(value));
});
test('native restore skips only provider extensions and catalog ACL while preserving application schema, data and grants',()=>{
 const input='1; 3079 1 EXTENSION - pgaudit\n2; 0 0 COMMENT - EXTENSION pgaudit\n3; 3079 2 EXTENSION - unknown\n4; 1259 3 TABLE public workouts fit_owner\n5; 0 3 TABLE DATA public workouts fit_owner';
 const providerAcl='6; 0 0 ACL pg_catalog FUNCTION pg_replication_origin_advance(text, pg_lsn) postgres';
 const extensionAcl='8; 0 0 ACL public FUNCTION pg_stat_statements_reset(oid, oid, bigint, boolean) mdb_admin';
 assert.equal(nativeRestoreList(extensionAcl),';'+extensionAcl);
 const providerView='9; 0 0 ACL public TABLE pg_stat_statements mdb_admin';
 assert.equal(nativeRestoreList(providerView),';'+providerView);
 const providerDefault='11; 0 0 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES postgres';
 const applicationDefault='12; 0 0 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES fit_owner';
 assert.equal(nativeRestoreList(providerDefault+'\n'+applicationDefault),';'+providerDefault+'\n'+applicationDefault);
 const tableAcl='10; 0 0 ACL public TABLE workouts fit_owner';
 assert.equal(nativeRestoreList(tableAcl),tableAcl);
 const applicationAcl='7; 0 0 ACL public FUNCTION can_read_workout(uuid) fit_owner';
 assert.equal(nativeRestoreList(providerAcl+'\n'+applicationAcl),';'+providerAcl+'\n'+applicationAcl);
 assert.equal(nativeRestoreList(input),';1; 3079 1 EXTENSION - pgaudit\n;2; 0 0 COMMENT - EXTENSION pgaudit\n3; 3079 2 EXTENSION - unknown\n4; 1259 3 TABLE public workouts fit_owner\n5; 0 3 TABLE DATA public workouts fit_owner');
});
test('proof validates all content and security before rollback, with no schema identifiers interpolated as SQL',()=>{
 const proof=nativeRestoreProof({tables:[{schemaname:'public',tablename:"x'; DROP TABLE y;--",rows:'1',digest:'a'.repeat(32)}]});
 assert(proof.includes('SET CONSTRAINTS ALL IMMEDIATE'));
 assert(proof.includes("tablename\":\"x''; DROP TABLE y;--"));
 assert(proof.includes('format('));assert(proof.includes('restored_content_mismatch'));assert(proof.includes('restored_security_mismatch'));
 assert(proof.indexOf('ROLLBACK;')>proof.indexOf('restored_security_mismatch'));
 assert.throws(()=>nativeRestoreProof({tables:[{schemaname:'public',tablename:'x',rows:'0;COMMIT',digest:'a'.repeat(32)}]}));
});
