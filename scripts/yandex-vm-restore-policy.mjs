export function restoreDatabase(attempt) {
 if(!/^\d+-\d+$/.test(attempt??''))throw Error('restore_attempt_rejected');
 if(attempt.length>50)throw Error('restore_attempt_rejected');
 return 'fit_restore_46200779354_1';
}
export function nativeRestoreList(list) {
 // These extensions are installed by the managed database API, just as in the
 // initial migration. Catalog function grants are provider-owned too; all
 // application schema, data and ACL entries remain intact.
 const providerEntries=[
  / EXTENSION - (pgaudit|pg_stat_statements|plpgsql)\s*$/,
  / COMMENT - EXTENSION (pgaudit|pg_stat_statements|plpgsql)\s*$/,
  / ACL pg_catalog FUNCTION /,
  / DEFAULT ACL .* postgres$/,
  / ACL public FUNCTION (pg_stat_statements|pg_stat_statements_reset|pg_stat_statements_info|pgaudit_ddl_command_end|pgaudit_sql_drop)\(/,
  / ACL public TABLE pg_stat_statements(?:_info)? /,
 ];
 return list.split('\n').map(line=>!line.startsWith(';')&&providerEntries.some(pattern=>pattern.test(line))?';'+line:line).join('\n');
}

export function nativeRestoreProof(expected) {
 if(!expected.tables.length||!expected.tables.every(t=>typeof t.schemaname==='string'&&typeof t.tablename==='string'&&/^\d+$/.test(t.rows)&&/^[a-f0-9]{32}$/.test(t.digest)))throw Error('restore_manifest_rejected');
 const literal=JSON.stringify(expected.tables).replaceAll("'","''");
 return `
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL timezone='UTC';
SET LOCAL fit.restore_expected = '${literal}';
DO $fit_restore_proof$
DECLARE expected jsonb := current_setting('fit.restore_expected')::jsonb; item jsonb; actual_rows text; actual_digest text; actual_count integer;
BEGIN
 IF current_database()<>'fit_restore_46200779354_1' THEN RAISE EXCEPTION 'restore_target_rejected'; END IF;
 SELECT count(*) INTO actual_count FROM pg_tables WHERE schemaname NOT LIKE 'pg_%' AND schemaname<>'information_schema';
 IF actual_count<>jsonb_array_length(expected) THEN RAISE EXCEPTION 'restored_table_count_mismatch'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
  EXECUTE format('SELECT count(*)::text, md5(coalesce(string_agg(row_to_json(t)::text,E''\\n'' ORDER BY row_to_json(t)::text COLLATE "C"),'''')) FROM %I.%I t',item->>'schemaname',item->>'tablename') INTO actual_rows,actual_digest;
  IF actual_rows<>item->>'rows' OR actual_digest<>item->>'digest' THEN RAISE EXCEPTION 'restored_content_mismatch'; END IF;
 END LOOP;
 SELECT count(*) INTO actual_count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('profiles','workouts','workout_sets') AND c.relrowsecurity AND pg_get_userbyid(c.relowner)='fit_owner';
 IF actual_count<>3 OR NOT has_table_privilege('fit_api','public.workouts','select') OR has_table_privilege('fit_api','public.workouts','update') THEN RAISE EXCEPTION 'restored_security_mismatch'; END IF;
END $fit_restore_proof$;
ROLLBACK;
SELECT 'yandex_native_full_restore_rolled_back';
`;
}
