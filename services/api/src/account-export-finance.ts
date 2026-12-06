import type { DatabaseClient } from './db/types.js'
import type { ExportRecord } from './account-data-export.js'

const common = 'id trainer_id client_id created_at updated_at version'
const tables = [
  ['trainer_finance_packages', `${common} kind title sessions_total opening_used_sessions price_cents starts_on ends_on payment_due_on comment closed_at`],
  ['trainer_finance_payments', `${common} package_id amount_cents received_on source comment voided_at void_reason`],
  ['trainer_finance_sessions', `${common} package_id workout_id disposition source comment voided_at void_reason`],
  ['trainer_finance_events', 'id trainer_id client_id entity_type entity_id event_type actor_id previous_data current_data created_at'],
] as const

/** Same transaction/snapshot as training data; existing RLS and balance RPCs. */
export async function readAccountExportFinance(client: DatabaseClient, role: 'trainer' | 'client', clientId?: string): Promise<Record<string, ExportRecord[]>> {
  if (role === 'client') {
    const [row] = await client.query<{ result: ExportRecord }>('select public.list_client_finance_self_v2() as result')
    if (!row?.result || !Array.isArray(row.result.trainers)) throw new Error('Client finance export incomplete')
    return { client_finance: [{ id: 'self', ...row.result }] }
  }
  const result: Record<string, ExportRecord[]> = {}
  const ids = new Set<string>()
  for (const [table, fields] of tables) {
    const rows = await client.query<{ data: ExportRecord; total: string }>(
      `select (select jsonb_object_agg(k, case when jsonb_typeof(v) = 'number'
          then to_jsonb(v #>> '{}') else v end)
        from jsonb_each(to_jsonb(record)) field(k,v) where k = any($1::text[])) as data,
        count(*) over()::text as total
       from public.${table} record where trainer_id = auth.uid()
         and ($2::uuid is null or client_id = $2::uuid) order by id`, [fields.split(' '), clientId ?? null])
    if (rows.length !== Number(rows[0]?.total ?? 0)) throw new Error('Finance export count mismatch')
    const data = rows.map(row => row.data)
    if (data.some(row => typeof row.id !== 'string' || typeof row.client_id !== 'string')
      || new Set(data.map(row => row.id)).size !== data.length) throw new Error('Finance export identity mismatch')
    for (const row of data) ids.add(row.client_id as string)
    result[table] = data
  }
  result.finance_balances = []
  result.finance_package_balances = []
  for (const id of [...ids].sort()) {
    const [row] = await client.query<{ result: ExportRecord }>('select public.list_trainer_finance_client_v2($1) as result', [id])
    if (!row?.result || row.result.clientId !== id || !Array.isArray(row.result.packages)) throw new Error('Finance balance export incomplete')
    result.finance_balances.push({ id, ...row.result })
    for (const value of row.result.packages as unknown[]) {
      if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string') throw new Error('Finance package balance incomplete')
      result.finance_package_balances.push({ clientId: id, ...value })
    }
  }
  return result
}
