import {createHash} from 'node:crypto';
export async function databaseManifest(db){
 await db.query("set local timezone='UTC'");
 const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname not like 'pg_%' and schemaname<>'information_schema' order by 1,2")).rows;
 const quote=x=>'"'+x.replaceAll('"','""')+'"';
 for(const t of tables){const r=(await db.query(`select count(*)::text n,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by row_to_json(t)::text collate "C"),'')) digest from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0];t.rows=r.n;t.digest=r.digest;}
 return {tables,sha256:createHash('sha256').update(JSON.stringify(tables)).digest('hex'),rows:tables.reduce((n,t)=>n+Number(t.rows),0)};
}
