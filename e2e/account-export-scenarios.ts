import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { test, expect, nativeSignIn, nativeRequest, nativeEnableLime, type Page } from './native-local-fixture'

type ExportPresentation = { lime?: boolean; clientTheme?: 'light' | 'dark'; clientOnly?: boolean }
async function openExportSession(page: Page, role: 'trainer' | 'client', options: ExportPresentation) {
  // Keep actual playback/graph APIs; silence final output in both engines.
  await page.context().addInitScript(() => {
    const connect = Reflect.get(AudioNode.prototype, 'connect') as AudioNode['connect']
    const sinks = new WeakMap<BaseAudioContext, GainNode>()
    AudioNode.prototype.connect = function (this: AudioNode, destination: AudioNode | AudioParam, output?: number, input?: number) {
      const args: unknown[] = [destination]
      if (output !== undefined) args.push(output)
      if (input !== undefined) args.push(input)
      if (destination === this.context.destination) {
        let sink = sinks.get(this.context)
        if (!sink) { sink = this.context.createGain(); sink.gain.value = 0; Reflect.apply(connect, sink, [this.context.destination]); sinks.set(this.context, sink) }
        args[0] = sink; Reflect.apply(connect, this, args); return destination
      }
      return Reflect.apply(connect, this, args) as AudioNode
    } as AudioNode['connect']
    const play = Reflect.get(HTMLMediaElement.prototype, 'play') as HTMLMediaElement['play']
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { this.muted = true; return play.call(this) }
  })
  if (options.lime) await nativeEnableLime()
  await nativeSignIn(page, role, role)
  await expect(page).toHaveURL(role === 'trainer' ? /\/today$/ : /\/me$/)
  if (options.lime) {
    const response = await nativeRequest(page, '/v1/auth/yandex/session')
    expect(response.status).toBe(200)
    const { profile } = await response.json() as { profile: { id: string; experiments: { fitLime: boolean; clientLime: boolean; trainerScheduleV2: boolean } } }
    expect(role === 'trainer' ? profile.experiments.fitLime && profile.experiments.trainerScheduleV2 : profile.experiments.clientLime).toBe(true)
    if (role === 'client') await page.evaluate(({ id, theme }) => localStorage.setItem(`fit.clientLime.theme.${id}`, theme), { id: profile.id, theme: options.clientTheme ?? 'dark' })
  }
}
async function expectLimeExport(page: Page, role: 'trainer' | 'client', options: ExportPresentation) {
  if (!options.lime) return
  const shell = page.locator('.phone-frame')
  await expect(shell).toHaveClass(role === 'trainer' ? /fit-lime-shell/ : /fit-client-lime/)
  if (role === 'client' && options.clientTheme === 'light') await expect(shell).toHaveClass(/theme-light/)
  // The released dark theme is the base scope, without a theme-dark class.
  await expect(shell).toHaveCSS('background-color', role === 'client' && options.clientTheme === 'light' ? 'rgb(246, 247, 242)' : 'rgb(0, 0, 0)')
  await expect(page.getByRole('button', { name: 'Скачать Excel', exact: true })).toHaveCSS('background-color', 'rgb(209, 253, 45)')
  if (role === 'trainer') {
    const select = await page.getByRole('combobox', { name: 'Что выгрузить', exact: true }).boundingBox()
    expect(select?.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
async function openExportPanel(page: Page, role: 'trainer' | 'client', options: ExportPresentation, archive = true) {
  await page.goto(role === 'trainer' ? '/profile/settings?section=account' : '/me/settings')
  await expect(page.locator('#fit-startup-shell')).toHaveCount(0)
  await expect(page.getByRole('status', { name: 'Загружаем Fit', exact: true })).toHaveCount(0)
  if (role === 'client') await expect(page.getByRole('region', { name: 'Вид карты тела', exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const shell = page.locator('.phone-frame')
  if (options.lime) await expect(shell).toHaveClass(role === 'trainer' ? /fit-lime-shell/ : /fit-client-lime/)
  else await expect(shell).not.toHaveClass(/fit-lime-shell|fit-client-lime/)
  await page.getByText('Выгрузить мои данные', { exact: true }).click()
  await expect(page.locator('.data-export-section')).toHaveAttribute('open', '')
  await expectLimeExport(page, role, options)
  if (archive) await page.getByText('Фотографии и другие форматы', { exact: true }).click()
}
export function accountExportScenarios(options: ExportPresentation = {}) {
  const label = options.lime ? `Lime ${options.clientTheme ?? 'dark'} ` : ''
  for (const role of options.clientOnly ? ['client'] as const : ['client', 'trainer'] as const) test(`${label}${role} saves a complete private account archive`, async ({ page }, info) => {
    await openExportSession(page, role, options)
    const created = await nativeRequest(page, '/v1/workouts/completed', { method: 'POST', body: {
      clientId: '11111111-1111-4111-8111-111111111111', workoutDate: '2026-12-01',
      notes: 'Synthetic archive acceptance', trainingFormat: 'with_trainer', actualDurationSec: 120,
      exercises: [{ position: 0, source: 'system', ref: 'squat', name: 'Синтетический присед',
        customExerciseId: null, muscleGroup: 'legs', inputKind: 'strength',
        blockId: '60000000-0000-4000-8000-000000000001', blockType: 'single', blockPreset: 'set', blockRounds: 1,
        restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 60, trainerComment: null,
        sets: [{ position: 0, weightKg: 20.25, reps: 10 }] }],
    } })
    expect(created.status).toBe(201)
    const snapshot = await nativeRequest(page, '/v1/data-export')
    expect(snapshot.status).toBe(200)
    const source = await snapshot.json() as { role: string; counts: Record<string, number> }
    expect(source.role).toBe(role)
    expect(source.counts.workouts).toBeGreaterThan(0)
    await openExportPanel(page, role, options)
    const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname.replace(/^\/api(?=\/v1\/)/, '') === '/v1/data-export'
      && new URL(response.url()).searchParams.get('format') === 'zip')
    await page.getByRole('button', { name: 'Подготовить архив' }).click()
    const response = await pendingResponse
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/zip')
    const bytes = await response.body()
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50)
    const link = page.getByRole('link', { name: 'Скачать архив', exact: true })
    await expect(link).toBeVisible()
    if (options.lime) await expect(link).toHaveCSS('background-color', 'rgb(209, 253, 45)')
    const pending = page.waitForEvent('download')
    await link.click()
    const download = await pending
    expect(download.suggestedFilename()).toBe('fit-data.zip')
    const path = info.outputPath('fit-data.zip')
    await download.saveAs(path)
    const actual = await readFile(path)
    expect(createHash('sha256').update(actual).digest('hex')).toBe(createHash('sha256').update(bytes).digest('hex'))
    await page.locator('.data-export-section').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`export-${label ? `lime-${options.clientTheme ?? 'dark'}-` : ''}${role}.png`), fullPage: true })
    if (options.lime) await page.locator('.data-export-section').screenshot({ path: info.outputPath(`export-panel-${options.clientTheme ?? 'dark'}-${role}.png`) })
  })

  if (!options.clientOnly) test(`${label}trainer selects an authorized client for a separate private archive`, async ({ page }) => {
    await openExportSession(page, 'trainer', options)
    const response = await nativeRequest(page, '/v1/data-export/clients')
    expect(response.status).toBe(200)
    const clientOptions = await response.json() as { clients: { id: string }[] }
    expect(clientOptions.clients.length).toBeGreaterThan(0)
    const selected = clientOptions.clients[0]
    if (!selected) throw new Error('Synthetic trainer has no authorized export client')
    await openExportPanel(page, 'trainer', options)
    await page.getByRole('combobox', { name: 'Что выгрузить', exact: true }).selectOption('client')
    await page.getByRole('combobox', { name: 'Клиент', exact: true }).selectOption(selected.id)
    const pending = page.waitForResponse(result => new URL(result.url()).pathname.replace(/^\/api(?=\/v1\/)/, '') === '/v1/data-export'
      && new URL(result.url()).searchParams.get('clientId') === selected.id)
    await page.getByRole('button', { name: 'Подготовить архив' }).click()
    expect((await pending).status()).toBe(200)
    await expect(page.getByRole('link', { name: 'Скачать архив', exact: true })).toBeVisible()
  })
}


// A real one-click file download has distinct browser/Safari gesture behavior;
// preserve the original complete ZIP scenarios above rather than replacing them.
export function singleFileExportScenarios(options: ExportPresentation = {}) {
  const label = options.lime ? 'Lime ' : ''
  for (const role of ['client', 'trainer'] as const) test(`${label}${role} downloads one Excel file directly and retains the complete archive option`, async ({ page }, info) => {
    await openExportSession(page, role, options)
    expect((await nativeRequest(page, '/v1/workouts/completed', { method: 'POST', body: {
      clientId: '11111111-1111-4111-8111-111111111111', workoutDate: '2026-12-01',
      notes: 'Synthetic single workbook history', trainingFormat: 'with_trainer', actualDurationSec: 120,
      exercises: [{ position: 0, source: 'system', ref: 'squat', name: 'Синтетический присед',
        customExerciseId: null, muscleGroup: 'legs', inputKind: 'strength',
        blockId: '60000000-0000-4000-8000-000000000001', blockType: 'single', blockPreset: 'set', blockRounds: 1,
        restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 60, trainerComment: null,
        sets: [{ position: 0, weightKg: 20.25, reps: 10 }] }],
    } })).status).toBe(201)
    const sourceResponse = await nativeRequest(page, '/v1/data-export')
    expect(sourceResponse.status).toBe(200)
    const source = await sourceResponse.json() as { counts: Record<string, number> }
    await openExportPanel(page, role, options, false)
    await expect(page.getByText('Фотографии и другие форматы', { exact: true }).locator('..')).not.toHaveAttribute('open', '')
    const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname.replace(/^\/api(?=\/v1\/)/, '') === '/v1/data-export' && new URL(response.url()).searchParams.get('format') === 'xlsx')
    const pendingDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать Excel', exact: true }).click()
    const response = await pendingResponse
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    const download = await pendingDownload
    expect(download.suggestedFilename()).toBe('fit-data.xlsx')
    const path = info.outputPath('fit-data.xlsx'); await download.saveAs(path)
    const bytes = await readFile(path)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(createHash('sha256').update(await response.body()).digest('hex'))
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50)
    const xmls: Record<string, string> = {}
    for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
      const method = bytes.readUInt16LE(offset + 8), size = bytes.readUInt32LE(offset + 18)
      const nameLength = bytes.readUInt16LE(offset + 26), extraLength = bytes.readUInt16LE(offset + 28)
      const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8')
      const start = offset + 30 + nameLength + extraLength, data = bytes.subarray(start, start + size)
      expect([0, 8]).toContain(method)
      xmls[name] = (method === 8 ? inflateRawSync(data) : data).toString('utf8')
      offset = start + size
    }
    expect(xmls['xl/workbook.xml']).toContain('workout_history_1')
    expect(xmls['xl/worksheets/sheet2.xml']).toContain('Синтетический присед')
    expect(xmls['xl/worksheets/sheet2.xml']).toContain('<v>20.25</v>')
    expect(xmls['xl/worksheets/sheet2.xml']).toContain('<v>10</v>')
    const check = await nativeRequest(page, '/v1/data-export')
    expect((await check.json() as { counts: Record<string, number> }).counts).toEqual(source.counts)
    await expect(page.getByRole('link', { name: 'Скачать Excel ещё раз', exact: true })).toHaveAttribute('download', 'fit-data.xlsx')
    const fallback = page.getByRole('link', { name: 'Скачать Excel ещё раз', exact: true })
    await fallback.scrollIntoViewIfNeeded()
    await expect(fallback).toBeInViewport()
    expect(await fallback.evaluate(element => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) })).toBe(true)
    const repeatedDownload = page.waitForEvent('download')
    await fallback.click()
    const repeatedPath = info.outputPath('fit-data-repeated.xlsx')
    await (await repeatedDownload).saveAs(repeatedPath)
    expect(createHash('sha256').update(await readFile(repeatedPath)).digest('hex')).toBe(createHash('sha256').update(bytes).digest('hex'))
    await page.screenshot({ path: info.outputPath(`single-file-${role}-viewport.png`) })
    await page.locator('.data-export-section').screenshot({ path: info.outputPath(`single-file-${role}.png`) })
    await page.getByText('Фотографии и другие форматы', { exact: true }).click()
    await expect(page.getByRole('button', { name: 'Подготовить архив', exact: true })).toBeVisible()
  })
  test(`${label}trainer downloads one selected card in Excel without exporting another card`, async ({ page }, info) => {
    await openExportSession(page, 'trainer', options)
    const clientOptions = await (await nativeRequest(page, '/v1/data-export/clients')).json() as { clients: { id: string }[] }
    const selected = clientOptions.clients[0]; if (!selected) throw new Error('Synthetic export client missing')
    await openExportPanel(page, 'trainer', options, false)
    await page.getByRole('combobox', { name: 'Что выгрузить', exact: true }).selectOption('client')
    await page.getByRole('combobox', { name: 'Клиент', exact: true }).selectOption(selected.id)
    const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname.replace(/^\/api(?=\/v1\/)/, '') === '/v1/data-export' && new URL(response.url()).searchParams.get('format') === 'xlsx')
    const pendingDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать Excel', exact: true }).click()
    const response = await pendingResponse
    expect(response.status()).toBe(200)
    expect(new URL(response.url()).searchParams.get('clientId')).toBe(selected.id)
    const download = await pendingDownload; expect(download.suggestedFilename()).toBe('fit-data.xlsx')
    await download.saveAs(info.outputPath('fit-data-selected.xlsx'))
  })
}
