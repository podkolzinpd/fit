import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { AccountDataExportDeniedError, DatabaseAccountDataExporter, readExportClientOptions, readAccountDataSnapshot, type AccountDataSnapshot } from './account-data-export.js'
import type { DatabaseConnection, DatabasePool } from './db/types.js'
import { YandexAppSessionInvalidError } from './db/yandex-app-transaction.js'

const session = { accessMode: 'read_write' as const, token: 's'.repeat(43) }
const actorId = '10000000-0000-4000-8000-000000000001'
const apps: FastifyInstance[] = []
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())) })
const snapshot: AccountDataSnapshot = { format: 'fit-account-data-v1', exportedAt: '2026-12-06T12:00:00Z', timezone: 'Europe/Moscow', role: 'client', clientId: null, counts: {}, datasets: {}, limitations: [] }

function database() {
  const query = vi.fn((sql: string): Promise<Record<string, unknown>[]> => {
    if (sql.includes('list_client_finance_self_v2')) return Promise.resolve([{ result: { trainers: [] } }])
    if (sql.includes('list_favorite_workouts')) return Promise.resolve([{ favorites: [] }])
    if (sql.includes('resolve_yandex_app_session')) return Promise.resolve([{ profile_id: actorId }])
    if (sql.includes('account_role as role')) return Promise.resolve([{ role: 'client', timezone: 'Europe/Moscow', exported_at: snapshot.exportedAt }])
    return Promise.resolve([])
  })
  const release = vi.fn()
  const connection = { query, release } as unknown as DatabaseConnection
  const pool = { connect: () => Promise.resolve(connection), end: () => Promise.resolve() } satisfies DatabasePool
  return { query, release, pool, connection }
}

describe('account data export', () => {
  it('uses the existing actor resolver and one read-only repeatable snapshot', async () => {
    const db = database()
    const result = await new DatabaseAccountDataExporter(db.pool).snapshot(session)
    expect(result.role).toBe('client')
    expect(Object.keys(result.datasets)).toHaveLength(19)
    const sql = db.query.mock.calls.map(call => call[0])
    expect(sql[0]).toBe('begin isolation level repeatable read read only')
    expect(sql[1]).toContain('resolve_yandex_app_session')
    expect(sql[2]).toContain('request.jwt.claim.sub')
    expect(sql.at(-1)).toBe('commit')
    expect(sql.join('\n')).not.toMatch(/\blimit\b|\boffset\b|security definer|insert into|update public|delete from/i)
    expect(sql.join('\n')).toContain('trainer_id = auth.uid()')
    expect(db.release).toHaveBeenCalledOnce()
  })

  it('rolls back rather than returning a partial snapshot after a failed dataset', async () => {
    const db = database()
    db.query.mockImplementation(sql => {
      if (sql.includes('resolve_yandex_app_session')) return Promise.resolve([{ profile_id: actorId }])
      if (sql.includes('account_role as role')) return Promise.resolve([{ role: 'trainer', timezone: 'UTC', exported_at: snapshot.exportedAt }])
      if (sql.includes('from public.workout_sets')) throw new Error('incomplete')
      return Promise.resolve([])
    })
    await expect(new DatabaseAccountDataExporter(db.pool).snapshot(session)).rejects.toThrow('incomplete')
    expect(db.query.mock.calls.at(-1)?.[0]).toBe('rollback')
    expect(db.release).toHaveBeenCalledOnce()
  })

  it('rejects unknown client selection and inconsistent counts', async () => {
    const db = database()
    await expect(readAccountDataSnapshot(db.connection, actorId)).rejects.toBeInstanceOf(AccountDataExportDeniedError)
    db.query.mockImplementation(sql => {
      if (sql.includes('account_role as role')) return Promise.resolve([{ role: 'client', timezone: 'UTC', exported_at: snapshot.exportedAt }])
      if (sql.includes('from public.workouts')) return Promise.resolve([{ data: { id: actorId }, total: '2' }])
      return Promise.resolve([])
    })
    await expect(readAccountDataSnapshot(db.connection)).rejects.toThrow('count mismatch')
  })

  it('offers disconnected own finance history without exposing it to athlete metadata reads', async () => {
    const db = database()
    db.query.mockImplementation(sql => {
      if (sql.includes('account_role as role')) return Promise.resolve([{ role: 'trainer' }])
      if (sql.includes('list_client_overviews')) return Promise.resolve([{ id: 'current', name: 'Текущий', archived: false, historical: false }])
      if (sql.includes('union select client_id')) return Promise.resolve([{ client_id: actorId }])
      if (sql.includes('list_trainer_finance_client_v2')) return Promise.resolve([{ result: { clientId: actorId, clientName: 'История' } }])
      return Promise.resolve([])
    })
    expect(await readExportClientOptions(db.connection)).toContainEqual({ id: actorId, name: 'История', archived: true, historical: true })
    db.query.mockImplementation(() => Promise.resolve([{ role: 'client' }]))
    await expect(readExportClientOptions(db.connection)).rejects.toBeInstanceOf(AccountDataExportDeniedError)
  })

  it('requires a valid session and empty query for noncached client export options', async () => {
    const options = vi.fn(() => Promise.resolve([{ id: actorId, name: 'Synthetic', archived: true, historical: true }]))
    const app = buildApp({ accountDataExporter: { snapshot: () => Promise.resolve(snapshot), clientOptions: options }, logger: false }); apps.push(app)
    expect((await app.inject('/v1/data-export/clients')).statusCode).toBe(401)
    const headers = { 'x-fit-session': session.token }
    expect((await app.inject({ url: '/v1/data-export/clients?actorId='+actorId, headers })).statusCode).toBe(400)
    const response = await app.inject({ url: '/v1/data-export/clients', headers })
    expect(response.statusCode).toBe(200);expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({ clients: [{ id: actorId, name: 'Synthetic', archived: true, historical: true }] })
    expect(options).toHaveBeenCalledExactlyOnceWith(session)
  })

  it('authenticates, validates filters, prevents caching, and never accepts actor selection', async () => {
    const read = vi.fn(() => Promise.resolve(snapshot))
    const app = buildApp({ accountDataExporter: { snapshot: read }, logger: false }); apps.push(app)
    expect((await app.inject('/v1/data-export')).statusCode).toBe(401)
    const headers = { 'x-fit-session': session.token }
    for (const url of ['/v1/data-export?actorId='+actorId, '/v1/data-export?clientId=bad', '/v1/data-export?limit=100']) {
      expect((await app.inject({ url, headers })).statusCode).toBe(400)
    }
    const response = await app.inject({ url: '/v1/data-export', headers })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['content-disposition']).toContain('attachment;')
    expect(response.json()).toEqual(snapshot)
    expect(read).toHaveBeenCalledExactlyOnceWith(session, undefined)
  })

  it.each([[new AccountDataExportDeniedError(), 403], [new YandexAppSessionInvalidError(), 401], [new Error('private database details'), 503]])('reports a safe failure without a downloadable partial archive', async (error, code) => {
    const app = buildApp({ accountDataExporter: { snapshot: () => Promise.reject(error) }, logger: false }); apps.push(app)
    const response = await app.inject({ url: '/v1/data-export', headers: { 'x-fit-session': session.token } })
    expect(response.statusCode).toBe(code)
    expect(response.headers['content-disposition']).toBeUndefined()
    expect(response.body).not.toContain('private database details')
  })
})
