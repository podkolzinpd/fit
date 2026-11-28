import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {restoreDatabase,nativeRestoreList} from './yandex-vm-restore-policy.mjs';

async function exercise({childCode=0,unknownCreate=false,existing=false,wrongFolder=false}={}){
 const root=await mkdtemp(join(tmpdir(),'fit-native-backup-'));
 const bin=join(root,'bin');await mkdir(bin);await mkdir(join(root,'scripts'));
 const primary={name:'fit',cluster_id:'c9q5ic9v0500c217e71n',owner:'fit_owner'};
 const state=join(root,'state.json');const log=join(root,'events.jsonl');
 await writeFile(state,JSON.stringify([primary,...existing?[{...primary,name:'fit_restore_123_1'}]:[]]));
 await writeFile(join(root,'scripts/yandex-vm-ssh.sh'),`exit ${childCode}\n`);
 await writeFile(join(bin,'yc'),`#!/usr/bin/env python3
import sys,json,os
from pathlib import Path
a=sys.argv[1:];p=Path(os.environ['TEST_STATE']);x=json.loads(p.read_text())
with open(os.environ['TEST_LOG'],'a') as f:f.write(json.dumps(a)+'\\n')
if a[:3]==['managed-postgresql','cluster','get']:print(json.dumps({'folder_id':os.environ['TEST_FOLDER']}))
elif a[:3]==['managed-postgresql','database','list']:print(json.dumps(x))
elif a[:3]==['managed-postgresql','database','create']:
 x.append({'name':a[3],'owner':'fit_owner','cluster_id':'c9q5ic9v0500c217e71n'});p.write_text(json.dumps(x))
 if os.environ['TEST_UNKNOWN']=='true':sys.exit(2)
elif a[:3]==['managed-postgresql','database','delete']:
 assert a[3]=='fit_restore_123_1';p.write_text(json.dumps([d for d in x if d['name']!=a[3]]))
else:sys.exit(9)
`,{mode:0o755});
 try{
  const result=spawnSync('bash',[resolve('scripts/yandex-vm-native-backup.sh')],{cwd:root,encoding:'utf8',timeout:15000,env:{...process.env,PATH:bin+':'+process.env.PATH,GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',TEST_STATE:state,TEST_LOG:log,TEST_FOLDER:wrongFolder?'other':'b1gt7dfqg9sht9slnno5',TEST_UNKNOWN:String(unknownCreate)}});
  return {result,state:JSON.parse(await readFile(state,'utf8')),events:(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse),primary};
 }finally{await rm(root,{recursive:true,force:true});}
}
test('successful native drill removes only its temporary database',async()=>{
 const x=await exercise();assert.equal(x.result.status,0,x.result.stderr);assert.deepEqual(x.state,[x.primary]);
});
test('failed verification preserves failure and removes only its database',async()=>{
 const x=await exercise({childCode:7});assert.equal(x.result.status,7,x.result.stderr);assert.deepEqual(x.state,[x.primary]);
});
test('unknown creation outcome is reconciled before cleanup',async()=>{
 const x=await exercise({unknownCreate:true});assert.equal(x.result.status,2,x.result.stderr);assert.deepEqual(x.state,[x.primary]);
});
test('pre-existing database and wrong folder are never modified',async()=>{
 for(const options of [{existing:true},{wrongFolder:true}]){
  const x=await exercise(options);assert.notEqual(x.result.status,0);assert(!x.events.some(a=>['create','delete'].includes(a[2])));
 }
});
test('restore target rejects production names and arbitrary input',()=>{
 assert.equal(restoreDatabase('123-1'),'fit_restore_123_1');
 for(const value of ['fit','123-1;drop database fit','../123','', '1'.repeat(70)+'-1'])assert.throws(()=>restoreDatabase(value));
});
test('native restore skips only provider-installed extensions while preserving schema and data',()=>{
 const input='1; 3079 1 EXTENSION - pgaudit\n2; 0 0 COMMENT - EXTENSION pgaudit\n3; 3079 2 EXTENSION - unknown\n4; 1259 3 TABLE public workouts fit_owner\n5; 0 3 TABLE DATA public workouts fit_owner';
 assert.equal(nativeRestoreList(input),';1; 3079 1 EXTENSION - pgaudit\n;2; 0 0 COMMENT - EXTENSION pgaudit\n3; 3079 2 EXTENSION - unknown\n4; 1259 3 TABLE public workouts fit_owner\n5; 0 3 TABLE DATA public workouts fit_owner');
});
