import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

test('runtime archive includes the release helper closure and excludes repository assets', () => {
  const scratch=mkdtempSync(join(tmpdir(),'fit-runtime-pack-'))
  try {
    const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
    const archive=join(scratch,'source.tar.gz')
    execFileSync('bash',['scripts/pack-yandex-vm-runtime.sh',sha,archive])
    execFileSync('tar',['-xzf',archive,'-C',scratch])
    const names=execFileSync('tar',['-tzf',archive],{encoding:'utf8'}).trim().split('\n').filter(x=>!x.endsWith('/'))
    assert.equal(names.length,8)
    assert.ok(readFileSync(archive).length<64*1024)
    for(const file of names.filter(x=>x.endsWith('.mjs'))) {
      const source=readFileSync(join(scratch,file),'utf8')
      for(const match of source.matchAll(/from ['"]\.\/([^'"]+)['"]/g)) {
        assert.ok(names.includes('scripts/'+match[1]),`missing dependency ${match[1]}`)
      }
      execFileSync(process.execPath,['--check',join(scratch,file)])
    }
    for(const file of ['scripts/prepare-cloudru-frontend.mjs','scripts/verify-cloudru-frontend.mjs']) {
      execFileSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify('file://'+join(scratch,file))})`])
    }
    execFileSync('bash',['-n',join(scratch,'scripts/promote-cloudru-frontend.sh')])
    // Shell helpers also consume checked-in files outside their import graph.
    // Missing units must fail before any production API/frontend activation.
    for(const file of names.filter(x=>x.endsWith('.sh'))) {
      const source=readFileSync(join(scratch,file),'utf8')
      for(const [path] of source.matchAll(/\binfra\/[\w./-]+/g)) {
        assert.ok(names.includes(path),`missing runtime file ${path}`)
        assert.ok(readFileSync(join(scratch,path)).length>0)
      }
    }
  } finally {rmSync(scratch,{recursive:true,force:true})}
})
