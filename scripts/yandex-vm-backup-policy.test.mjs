import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertYandexBackupAcl} from './yandex-vm-backup-policy.mjs';
const grant={Grantee:{Type:'CanonicalUser',ID:'ajemjnvu3ue707cv01e2'},Permission:'FULL_CONTROL'};
test('the exact backup principal is accepted even with Yandex empty owner metadata',()=>{
 assert.doesNotThrow(()=>assertYandexBackupAcl({Owner:{ID:''},Grants:[grant]}));
});
test('a public grant cannot be hidden alongside the expected private grant',()=>{
 assert.throws(()=>assertYandexBackupAcl({Grants:[grant,{Grantee:{Type:'Group',URI:'http://acs.amazonaws.com/groups/global/AllUsers'},Permission:'READ'}]}));
});
test('unknown principals, empty ACLs and unknown permission types fail closed',()=>{
 for(const grants of [[],[{...grant,Grantee:{Type:'CanonicalUser',ID:'another-account'}}],[{...grant,Permission:'UNKNOWN'}]])assert.throws(()=>assertYandexBackupAcl({Grants:grants}));
});
