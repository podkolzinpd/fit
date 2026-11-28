import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

async function exercise({childCode=0,unknownCreate=false,wrongFolder=false}={}){
 const root=await mkdtemp(join(tmpdir(),'fit-yc-ssh-test-'));
 const bin=join(root,'bin');await mkdir(bin);
 const state=join(root,'group.json');const events=join(root,'events.jsonl');
 await writeFile(state,JSON.stringify({folder_id:wrongFolder?'another-folder':'b1gt7dfqg9sht9slnno5',rules:[{id:'untouched',description:'another-owner'}]}));
 const mock=`#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
p=Path(os.environ['TEST_GROUP']);x=json.loads(p.read_text());a=sys.argv[1:]
with open(os.environ['TEST_EVENTS'],'a') as f:f.write(json.dumps(a)+'\\n')
if 'get' in a:print(json.dumps(x))
elif '--add-rule' in a:
 tag=a[a.index('--add-rule')+1].split('description=')[1]
 x['rules'].append({'id':'this-job-only','description':tag});p.write_text(json.dumps(x))
 if os.environ['TEST_UNKNOWN']=='true':sys.exit(2)
 print(json.dumps(x))
elif '--delete-rule-id' in a:
 ident=a[a.index('--delete-rule-id')+1];x['rules']=[r for r in x['rules'] if r['id']!=ident];p.write_text(json.dumps(x));print('{}')
else:sys.exit(9)
`;
 for(const [name,body] of Object.entries({yc:mock,curl:'#!/bin/sh\nprintf 8.8.8.8\n',ssh:'#!/bin/sh\nexit 0\n'}))await writeFile(join(bin,name),body,{mode:0o755});
 try{
  const result=spawnSync('bash',[resolve('scripts/yandex-vm-ssh.sh'),'bash','-c',`exit ${childCode}`],{encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH,GITHUB_REPOSITORY:'podkolzinpd/fit',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',GITHUB_JOB:'test',GITHUB_WORKSPACE:root,RUNNER_TEMP:root,FIT_YC_SSH_PRIVATE_KEY:'synthetic-test-key',TEST_GROUP:state,TEST_EVENTS:events,TEST_UNKNOWN:String(unknownCreate)},timeout:15000});
  const final=JSON.parse(await readFile(state,'utf8'));
  const log=(await readFile(events,'utf8')).trim().split('\n').map(JSON.parse);
  for(const directory of await readdir(root,{withFileTypes:true}))if(directory.isDirectory()&&directory.name.startsWith('fit-yc-ssh.'))assert(!(await readdir(join(root,directory.name))).includes('key'));
  return {result,final,log};
 }finally{await rm(root,{recursive:true,force:true});}
}
test('a failed deployment preserves its exit code and closes only its temporary rule',async()=>{
 const {result,final,log}=await exercise({childCode:7});
 assert.equal(result.status,7,result.stderr);assert.deepEqual(final.rules,[{id:'untouched',description:'another-owner'}]);
 assert.equal(log.filter(x=>x.includes('--delete-rule-id')).length,1);
 assert(log.some(x=>x.some(a=>a.includes('port=22,protocol=tcp,v4-cidrs=8.8.8.8/32'))));
});
test('an unknown create outcome is read back and cleaned up',async()=>{
 const {result,final}=await exercise({unknownCreate:true});
 assert.equal(result.status,2,result.stderr);assert.deepEqual(final.rules,[{id:'untouched',description:'another-owner'}]);
});
test('a security group from another folder is rejected without adding a rule',async()=>{
 const {result,final,log}=await exercise({wrongFolder:true});
 assert.notEqual(result.status,0);assert.equal(final.rules.length,1);assert(!log.some(x=>x.includes('--add-rule')));
});
