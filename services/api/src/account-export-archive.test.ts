import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { buildAccountArchive, buildAccountWorkbook, exportCsv, exportWorkbook, zipFiles } from './account-export-archive.js'
import type { AccountDataSnapshot } from './account-data-export.js'

// Python's independent ZIP/CRC/XML parsers verify the on-disk interchange
// format, not a second copy of the writer. No production Python dependency.
function unzip(bytes: Buffer): Record<string, string> {
  return JSON.parse(execFileSync('python3', ['-c', `import sys,io,zipfile,json,base64
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 assert z.testzip() is None
 print(json.dumps({n:base64.b64encode(z.read(n)).decode() for n in z.namelist()}))`], { input: bytes, encoding: 'utf8' })) as Record<string, string>
}
const decode = (files: Record<string, string>, name: string) => Buffer.from(files[name]!, 'base64').toString('utf8')
const snapshot = (): AccountDataSnapshot => ({ format: 'fit-account-data-v1', role: 'client', exportedAt: '2026-12-06T15:00:00+00', timezone: 'Europe/Moscow', clientId: null,
  datasets: { workouts: [{ id: 'workout-1', title: 'День 1', workout_date: '2026-12-01', status: 'done' }], workout_sets: [{ id: 'set-1', plan_reps: '10', fact_reps: '0', confirmed_at: null }] }, counts: { workouts: 1, workout_sets: 1 }, limitations: ['Only existing access'] })
const apps: FastifyInstance[] = []
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())) })

describe('portable account archives', () => {
  it('downloads one workbook with readable history, all original goals/subgoals and finance without reading media', () => {
    const source = snapshot(); source.role = 'trainer'
    source.datasets.client_goals = [{ id: 'goal-1', title: 'Цель: сила' }]
    source.datasets.goal_stages = [{ id: 'stage-1', goal_id: 'goal-1', title: 'Подцель: техника' }]
    source.datasets.goal_criteria = [{ id: 'criterion-1', goal_id: 'goal-1', target_value: '20.25' }]
    source.datasets.finance_balances = [{ clientId: 'client-1', paidCents: 50000 }]
    source.datasets.clients = [{ id: 'client-1', profile_photo: { path: 'not-downloaded.jpg' } }]
    for (const [name, rows] of Object.entries(source.datasets)) source.counts[name] = rows.length
    const files = unzip(buildAccountWorkbook(source)), workbook = decode(files, 'xl/workbook.xml')
    for (const name of ['workout_history_1', ...Object.keys(source.datasets).map(name => name + '_1')]) expect(workbook).toContain(name)
    const xmls = Object.keys(files).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).map(name => decode(files, name)).join('\n')
    for (const value of ['Цель: сила', 'Подцель: техника', '<v>20.25</v>', '<v>50000</v>', '<v>0</v>', 'Изображения', 'Приватные данные тренера']) {
      expect(xmls).toContain(value === 'Изображения' ? 'Исходные изображения' : value)
    }
    expect(Object.keys(files).some(name => name.startsWith('media/'))).toBe(false)
    source.counts.goal_stages = 2
    expect(() => buildAccountWorkbook(source)).toThrow('counts mismatch')
    delete source.datasets.goal_stages
    expect(() => buildAccountWorkbook(source)).toThrow('counts mismatch')
  })

  it('serves direct Excel from the same authorized snapshot and fails before sending partial downloads', async () => {
    const clientId = '10000000-0000-4000-8000-000000000001', token = 's'.repeat(43)
    const read = vi.fn(() => Promise.resolve(snapshot())), archive = vi.fn()
    const app = buildApp({ logger: false, accountDataExporter: { snapshot: read, archive } }); apps.push(app)
    expect((await app.inject('/v1/data-export?format=xlsx')).statusCode).toBe(401)
    const response = await app.inject({ url: '/v1/data-export?format=xlsx&clientId='+clientId, headers: { 'x-fit-session': token } })
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(response.headers['content-disposition']).toContain('fit-data.xlsx')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(Object.keys(unzip(response.rawPayload))).toContain('xl/workbook.xml')
    expect(read).toHaveBeenCalledExactlyOnceWith({ accessMode: 'read_write', token }, clientId)
    expect(archive).not.toHaveBeenCalled()
    read.mockResolvedValueOnce({ ...snapshot(), counts: { workouts: 999 } })
    const failure = await app.inject({ url: '/v1/data-export?format=xlsx', headers: { 'x-fit-session': token } })
    expect(failure.statusCode).toBe(503)
    expect(failure.headers['content-disposition']).toBeUndefined()
    expect(failure.body).not.toContain('counts mismatch')
    expect((await app.inject({ url: '/v1/data-export?format=xlsx&actorId='+clientId, headers: { 'x-fit-session': token } })).statusCode).toBe(400)
  })
  it('writes real ZIP with independent CRC/readback and rejects unsafe or duplicate paths', () => {
    const zip = zipFiles([{ name: 'test.txt', bytes: Buffer.from('123456789') }])
    expect(decode(unzip(zip), 'test.txt')).toBe('123456789')
    expect(zip.readUInt32LE(14)).toBe(0xcbf43926)
    for (const name of ['../test', '/etc/test', 'foo/../test', 'bad\\name']) expect(() => zipFiles([{ name, bytes: Buffer.alloc(0) }])).toThrow('path')
    expect(() => zipFiles([{ name: 'same', bytes: Buffer.alloc(0) }, { name: 'same', bytes: Buffer.alloc(0) }])).toThrow('count')
  })

  it('keeps multiline Cyrillic, quoting, dates, zero and negative goal deltas while protecting formulas', () => {
    const csv = exportCsv([{ title: 'Цель, "сила"\nбез потерь', value: '-1.250', day: '2026-12-01', zero: '0', empty: null, note: ' \t=HYPERLINK("bad")' }]).toString('utf8')
    expect(csv.startsWith('\ufeff')).toBe(true)
    expect(csv).toContain('"Цель, ""сила""\nбез потерь"')
    expect(csv).toContain('"-1.250"')
    expect(csv).toContain('"0"')
    expect(csv).toContain('"\' \t=HYPERLINK(')
    expect(csv).toContain('2026-12-01')
  })

  it('writes OOXML with typed numbers, literal formulas, precise long values and complete text parts', () => {
    const long = 'Тест 🐅'.repeat(7000)
    const xlsx = exportWorkbook([{ name: 'workout_sets', rows: [{ id: '000123', fact_weight_kg: '20.25', fact_reps: '0', paidCents: 2500000, plan_reps: null, note: '=1+2', value: '1234567890123456.789', text: long, xml: '<test>&_x0001_\u0001' }] }])
    const files = unzip(xlsx), xml = decode(files, 'xl/worksheets/sheet1.xml')
    expect(decode(files, '[Content_Types].xml')).toContain('spreadsheetml.sheet.main+xml')
    expect(xml).not.toContain('<f>')
    expect(xml).toContain('<v>20.25</v>')
    expect(xml).toContain('<v>2500000</v>')
    expect(xml).toContain('<v>0</v>')
    expect(xml).toContain('1234567890123456.789')
    expect(xml).toContain('text__part2')
    expect(xml).toContain('&lt;test&gt;&amp;_x005F_x0001__x0001_')
    const result = JSON.parse(execFileSync('python3', ['-c', `import sys,io,zipfile,json,re,xml.etree.ElementTree as E
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 r=E.fromstring(z.read('xl/worksheets/sheet1.xml'));ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
 rows=r.findall('s:sheetData/s:row',ns)
 def val(c):
  v=c.find('s:is/s:t',ns)
  return v.text if v is not None and v.text is not None else ''
 titles={re.sub(r'[0-9]+','',c.attrib['r']):val(c) for c in rows[0]}; values={re.sub(r'[0-9]+','',c.attrib['r']):val(c) for c in rows[1]}
 print(json.dumps({title:values.get(col,'') for col,title in titles.items()}))`], { input: xlsx, encoding: 'utf8' })) as Record<string, string>
    expect(result.id).toBe('000123')
    expect(result.note).toBe('=1+2')
    expect(createHash('sha256').update(result.text! + result.text__part2! + (result.text__part3 ?? '')).digest('hex')).toBe(createHash('sha256').update(long).digest('hex'))
  })

  it('reconciles all manifest hashes/sizes, source JSON/counts, CSV parts and embedded workbook', async () => {
    const source = snapshot(), files = unzip(await buildAccountArchive(source))
    const manifest = JSON.parse(decode(files, 'manifest.json')) as { complete: boolean; counts: Record<string, number>; files: Array<{ name: string; size: number; sha256: string }> }
    expect(manifest.complete).toBe(true)
    expect(manifest.counts).toEqual(source.counts)
    expect(JSON.parse(decode(files, 'data.json'))).toEqual(source)
    expect(Object.keys(files)).toHaveLength(manifest.files.length + 1)
    for (const file of manifest.files) {
      const bytes = Buffer.from(files[file.name]!, 'base64')
      expect(bytes.length).toBe(file.size)
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(file.sha256)
    }
    expect(Object.keys(unzip(Buffer.from(files['fit-data.xlsx']!, 'base64')))).toContain('xl/workbook.xml')
    source.counts.workouts = 2
    await expect(buildAccountArchive(source)).rejects.toThrow('counts mismatch')
  })

  it('includes exact authorized media and fails the whole archive if a file is missing or changed', async () => {
    const source = snapshot(), bytes = Buffer.from('synthetic image'), hash = createHash('sha256').update(bytes).digest('hex')
    source.datasets.clients = [{ id: 'client-1', profile_photo: { path: 'client-1/file.jpg', sha256: hash, sizeBytes: bytes.length } }]; source.counts.clients = 1
    const read = vi.fn(() => Promise.resolve(bytes))
    expect(decode(unzip(await buildAccountArchive(source, { read })), 'media/clients/client-1.jpg')).toBe('synthetic image')
    expect(read).toHaveBeenCalledExactlyOnceWith('client-profile-media', 'client-1/file.jpg')
    await expect(buildAccountArchive(source)).rejects.toThrow('metadata unavailable')
    await expect(buildAccountArchive(source, { read: () => Promise.resolve(undefined) })).rejects.toThrow('integrity')
    await expect(buildAccountArchive(source, { read: () => Promise.resolve(Buffer.from('changed')) })).rejects.toThrow('integrity')
  })

  it('separates all trainer clients and personal library without mixing their records', async () => {
    const source = snapshot(); source.role = 'trainer'
    source.datasets.profiles = [{ id: 'coach' }]
    source.datasets.clients = [{ id: 'first', full_name: 'Первый' }, { id: 'second', full_name: 'Второй' }]
    source.datasets.workouts = [{ id: 'one', client_id: 'first' }, { id: 'two', client_id: 'second' }]
    source.datasets.workout_sets = []
    source.datasets.client_trainers = [{ client_id: 'first', note: 'Private first' }, { client_id: 'second', note: 'Private second' }]
    source.datasets.custom_exercises = [{ id: 'own', created_by: 'coach' }, { id: 'other', created_by: 'athlete' }]
    for (const [name, rows] of Object.entries(source.datasets)) source.counts[name] = rows.length
    const files = unzip(await buildAccountArchive(source))
    const first = decode(files, 'clients/first/data.json')
    expect(first).toContain('Private first')
    expect(first).not.toContain('Private second')
    expect(first).not.toContain('"id":"two"')
    expect(decode(files, 'clients/first/history/workout_history_1.csv')).toContain('first')
    expect(decode(files, 'clients/first/history/workout_history_1.csv')).not.toContain('second')
    expect(decode(files, 'clients/index.csv')).toContain('Второй')
    expect(decode(files, 'clients/first/README.txt')).toContain('Не пересылайте целиком')
    const library = JSON.parse(decode(files, 'library/data.json')) as { custom_exercises: Array<{ id: string }> }
    expect(library.custom_exercises.map(row=>row.id)).toEqual(['own'])
    expect(Object.keys(unzip(Buffer.from(files['clients/first/fit-data.xlsx']!, 'base64')))).toContain('xl/workbook.xml')
  })

  it('serves ZIP only after successful assembly and validates format without accepting actor IDs', async () => {
    const archive = vi.fn(() => buildAccountArchive(snapshot()))
    const app = buildApp({ logger: false, accountDataExporter: { snapshot: () => Promise.resolve(snapshot()), archive } }); apps.push(app)
    const headers = { 'x-fit-session': 's'.repeat(43) }
    expect((await app.inject({ url: '/v1/data-export?format=exe', headers })).statusCode).toBe(400)
    const response = await app.inject({ url: '/v1/data-export?format=zip', headers })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['content-type']).toBe('application/zip')
    expect(response.headers['content-disposition']).toContain('fit-data.zip')
    expect(Object.keys(unzip(response.rawPayload))).toContain('data.json')
    archive.mockRejectedValueOnce(new Error('missing private media'))
    const failed = await app.inject({ url: '/v1/data-export?format=zip', headers })
    expect(failed.statusCode).toBe(503)
    expect(failed.headers['content-disposition']).toBeUndefined()
    expect(failed.body).not.toContain('private media')
  })
})
