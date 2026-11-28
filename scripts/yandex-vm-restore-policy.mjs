export function restoreDatabase(attempt) {
 if(!/^\d+-\d+$/.test(attempt??''))throw Error('restore_attempt_rejected');
 const name='fit_restore_'+attempt.replace('-','_');
 if(name.length>63)throw Error('restore_attempt_rejected');
 return name;
}
export function nativeRestoreList(list) {
 // These extensions are installed by the managed database API, just as in the
 // initial migration. Keep every other archive entry and every data row intact.
 return list.split('\n').map(line=>!line.startsWith(';')&&(/ EXTENSION - (pgaudit|pg_stat_statements|plpgsql)\s*$/.test(line)||/ COMMENT - EXTENSION (pgaudit|pg_stat_statements|plpgsql)\s*$/.test(line))?';'+line:line).join('\n');
}
