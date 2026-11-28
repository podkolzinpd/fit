export function assertYandexBackupAcl(acl){
 if(!acl.Grants?.length||acl.Grants.some(g=>g.Grantee?.Type!=='CanonicalUser'||g.Grantee.ID!=='ajemjnvu3ue707cv01e2'||!['READ','WRITE','READ_ACP','WRITE_ACP','FULL_CONTROL'].includes(g.Permission)))throw Error('backup_acl_rejected');
}
