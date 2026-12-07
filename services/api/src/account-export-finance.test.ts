import { describe, expect, it, vi } from 'vitest'
import type { DatabaseClient } from './db/types.js'
import { readAccountExportFinance } from './account-export-finance.js'

function clientFor(read: (sql: string, values?: readonly unknown[]) => Promise<unknown[]>) {
  return { query: vi.fn(read) } as unknown as DatabaseClient
}
const card = '10000000-0000-4000-8000-000000000001'
describe('export finance without business writes', () => {
  it('uses the existing client-safe RPC without reading private trainer tables', async () => {
    const query = vi.fn(() => Promise.resolve([{ result: { trainers: [{ trainerId: 'coach', packages: [], payments: [] }] } }]))
    const rows = await readAccountExportFinance(clientFor(query), 'client')
    expect(rows.client_finance).toEqual([{ id: 'self', trainers: [{ trainerId: 'coach', packages: [], payments: [] }] }])
    expect(query).toHaveBeenCalledExactlyOnceWith('select public.list_client_finance_self_v2() as result')
  })
  it('retains the complete ledger and copies existing balance payloads in the same transaction', async () => {
    const balance = { clientId: card, clientName: 'Synthetic', packages: [{ id: 'package', openingUsedSessions: 2, sessionsUsed: 3, sessionsRemaining: 7, dueCents: 500 }], payments: [], sessions: [] }
    const query = vi.fn((sql: string, values?: readonly unknown[]) => {
      if (sql.includes('list_trainer_finance_client_v2')) return Promise.resolve([{ result: balance }])
      expect(sql).toContain('trainer_id = auth.uid()')
      expect(values?.[1]).toBe(card)
      return Promise.resolve([{ total: '1', data: { id: sql.includes('trainer_finance_events') ? '9007199254740993' : sql.match(/from public\.(\w+)/)![1], client_id: card, voided_at: '2026-12-01', amount_cents: '100000000000' } }])
    })
    const rows = await readAccountExportFinance(clientFor(query), 'trainer', card)
    expect(rows.finance_balances).toEqual([{ id: card, ...balance }])
    expect(rows.finance_package_balances).toEqual([{ clientId: card, ...balance.packages[0] }])
    expect(rows.trainer_finance_events![0]!.id).toBe('9007199254740993')
    expect(rows.trainer_finance_payments![0]).toMatchObject({ voided_at: '2026-12-01', amount_cents: '100000000000' })
    expect(query.mock.calls.map(call=>call[0]).join('\n')).not.toMatch(/\binsert\b|\bupdate\b|\bdelete\b|\blimit\b|\boffset\b/i)
  })
  it('fails on incomplete ledger counts or missing authoritative balances', async () => {
    await expect(readAccountExportFinance(clientFor(() => Promise.resolve([{ total: '2', data: { id: 'one', client_id: card } }])), 'trainer')).rejects.toThrow('count mismatch')
    await expect(readAccountExportFinance(clientFor(sql => Promise.resolve(sql.includes('list_trainer_finance_client_v2') ? [] : [{ total: '1', data: { id: 'one', client_id: card } }])), 'trainer')).rejects.toThrow('balance export incomplete')
  })
})
