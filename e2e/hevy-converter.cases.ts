import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const source = await readFile(new URL('./fixtures/hevy-snapshot.json', import.meta.url), 'utf8')
const athlete = '11111111-1111-4111-8111-111111111111'
type Snapshot = { role: string; datasets: Record<string, Record<string, unknown>[]>; counts: Record<string, number> }
const names = [['Жим штанги', 'Bench Press (Barbell)'], ['Подъём гантелей', 'Bicep Curl (Dumbbell)'], ['Планка', 'Plank']]
async function upload(page: Page, content = source) {
  await page.getByLabel('Файл data.json', { exact: true }).setInputFiles({ name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(content) })
  await page.getByRole('combobox', { name: 'Одна карточка спортсмена', exact: true }).selectOption(athlete)
  for (const [fit, hevy] of names) await page.getByLabel(`Название в Hevy для «${fit}»`, { exact: true }).fill(hevy!)
}
async function prepare(page: Page) {
  await page.getByRole('checkbox', { name: /^Названия упражнений проверены/ }).check()
  await page.getByRole('button', { name: 'Подготовить CSV и отчёт', exact: true }).click()
}
export function hevyConverterCases() {
  test.beforeEach(async ({ context }) => {
    // Silence only final audio output in both engines; keep real media/graph APIs.
    await context.addInitScript(() => {
      const connect = Reflect.get(AudioNode.prototype, 'connect') as AudioNode['connect'], sinks = new WeakMap<BaseAudioContext, GainNode>()
      const observed: GainNode[] = []
      Object.assign(window, { __fitQuietSinks: observed })
      AudioNode.prototype.connect = function (this: AudioNode, destination: AudioNode | AudioParam, output?: number, input?: number) {
        const args: unknown[] = [destination]
        if (output !== undefined) args.push(output)
        if (input !== undefined) args.push(input)
        if (destination === this.context.destination) {
          let sink = sinks.get(this.context)
          if (!sink) {
            sink = this.context.createGain(); sink.gain.value = 0
            Reflect.apply(connect, sink, [this.context.destination]); sinks.set(this.context, sink); observed.push(sink)
          }
          args[0] = sink; Reflect.apply(connect, this, args)
          return destination
        }
        return Reflect.apply(connect, this, args) as AudioNode
      } as AudioNode['connect']
      const play = Reflect.get(HTMLMediaElement.prototype, 'play') as HTMLMediaElement['play']
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { this.muted = true; return play.call(this) }
    })
  })
  for (const role of ['trainer', 'client'] as const) test(`offline Hevy converter saves exact private ${role} history in Lime`, async ({ page }, info) => {
    const snapshot = JSON.parse(source) as Snapshot
    if (role === 'client') {
      snapshot.role = 'client'
      snapshot.datasets.clients = snapshot.datasets.clients!.slice(0, 1)
      snapshot.datasets.workouts = snapshot.datasets.workouts!.slice(0, 2)
      snapshot.datasets.workout_exercises = snapshot.datasets.workout_exercises!.slice(0, 3)
      snapshot.datasets.workout_sets = snapshot.datasets.workout_sets!.slice(0, 5)
      snapshot.datasets.client_trainers = []; snapshot.datasets.trainer_finance_payments = []
      snapshot.counts = Object.fromEntries(Object.entries(snapshot.datasets).map(([name, rows]) => [name, rows.length]))
    }
    await page.goto('/tools/fit-to-hevy.html')
    const requests: string[] = []
    page.on('request', request => { requests.push(request.url()) })
    await upload(page, JSON.stringify(snapshot))
    if (role === 'client') await page.getByRole('button', { name: 'Сменить тему', exact: true }).click()
    await prepare(page)
    await expect(page.getByText('Переносимая часть: 2 тренировки, 5 подходов. Исключено записей: 0.', { exact: true })).toBeVisible()
    const link = page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })
    await expect(link).toHaveCSS('background-color', 'rgb(209, 253, 45)')
    const pending = page.waitForEvent('download'); await link.click(); const download = await pending
    const path = info.outputPath('fit-hevy.csv'); await download.saveAs(path)
    const csv = await readFile(path, 'utf8')
    expect(csv).toContain('20.25,10'); expect(csv).toContain(',0,12,'); expect(csv).toContain(',45,'); expect(csv).toContain(',60,')
    expect(csv).not.toMatch(/PRIVATE-|99999/)
    const reportPending = page.waitForEvent('download'); await page.getByRole('link', { name: 'Скачать отчёт', exact: true }).click()
    const reportPath = info.outputPath('fit-hevy-report.json'); await (await reportPending).saveAs(reportPath)
    const reportText = await readFile(reportPath, 'utf8'), report = JSON.parse(reportText) as { athleteId: string; compatibilityVerified: boolean; output: { sha256: string; bytes: number }; sourceFile: { sha256: string } }
    expect(report.athleteId).toBe(athlete); expect(report.compatibilityVerified).toBe(false); expect(reportText).not.toMatch(/PRIVATE-|99999/)
    expect(report.output.sha256).toBe(createHash('sha256').update(csv).digest('hex')); expect(report.output.bytes).toBe(Buffer.byteLength(csv))
    expect(report.sourceFile.sha256).toBe(createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'))
    expect(requests).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('heading', { name: '4. Подготовь и проверь файл', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`hevy-${role}.png`), fullPage: true })
    await page.locator('section').filter({ has: page.getByRole('heading', { name: '4. Подготовь и проверь файл', exact: true }) }).screenshot({ path: info.outputPath(`hevy-${role}-result.png`) })
  })
  test('changing a mapping or loading invalid input immediately removes stale CSV', async ({ page }) => {
    await page.goto('/tools/fit-to-hevy.html'); await upload(page); await prepare(page)
    const csv = page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })
    await expect(csv).toBeVisible()
    await page.getByLabel('Название в Hevy для «Жим штанги»', { exact: true }).fill('Changed exercise')
    await expect(csv).toHaveCount(0); await expect(page.getByRole('checkbox', { name: /^Названия упражнений проверены/ })).not.toBeChecked()
    await page.getByLabel('Файл data.json', { exact: true }).setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
    await expect(page.getByText('Выберите data.json из полного архива Fit поддерживаемой версии.', { exact: true })).toBeVisible()
    await expect(csv).toHaveCount(0); await expect(page.getByRole('combobox', { name: 'Одна карточка спортсмена', exact: true }).getByRole('option')).toHaveCount(1)
  })
  test('missing metadata is blocked until explicit import-only values are supplied', async ({ page }) => {
    const snapshot = JSON.parse(source) as Snapshot
    snapshot.datasets.workouts![0]!.start_time = null; snapshot.datasets.workouts![0]!.actual_duration_sec = null
    await page.goto('/tools/fit-to-hevy.html'); await upload(page, JSON.stringify(snapshot)); await prepare(page)
    await expect(page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })).toHaveCount(0)
    await page.getByText('Необязательно: параметры импорта для записей без времени', { exact: true }).click()
    await page.getByLabel('Время только для записей без времени (чч:мм:сс)', { exact: true }).fill('12:30')
    await page.getByLabel('Длительность только для записей без неё, секунд', { exact: true }).fill('1800')
    await prepare(page)
    await expect(page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })).toBeVisible()
    await expect(page.locator('pre')).toContainText('explicit_batch_import_time_for_missing')
  })
  test('local account strings cannot inject markup or make external requests', async ({ page }) => {
    const snapshot = JSON.parse(source) as Snapshot
    snapshot.datasets.clients![0]!.full_name = '</option><img src="https://example.invalid/leak" onerror="window.__hevyInjected=1">'
    await page.goto('/tools/fit-to-hevy.html')
    const requests: string[] = []; page.on('request', request => { requests.push(request.url()) })
    await upload(page, JSON.stringify(snapshot)); await prepare(page)
    await expect(page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })).toBeVisible()
    await expect(page.locator('img')).toHaveCount(0)
    expect(await page.evaluate(() => Reflect.get(window, '__hevyInjected') as unknown)).toBeUndefined(); expect(requests).toEqual([])
  })
  test('long source names and workout titles wrap without horizontal overflow', async ({ page }) => {
    const snapshot = JSON.parse(source) as Snapshot, longName = 'ДлинноеНазвание'.repeat(25)
    snapshot.datasets.workout_exercises![0]!.exercise_name = longName
    snapshot.datasets.workouts![0]!.title = longName
    await page.goto('/tools/fit-to-hevy.html')
    await page.getByLabel('Файл data.json', { exact: true }).setInputFiles({ name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(snapshot)) })
    await page.getByRole('combobox', { name: 'Одна карточка спортсмена', exact: true }).selectOption(athlete)
    await page.getByText('3. Проверь даты и длительности', { exact: true }).click()
    await expect(page.getByLabel(`Название в Hevy для «${longName}»`, { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
  test('the single HTML works through file protocol without a server or app session; quiet output remains real', async ({ page }, info) => {
    await page.goto(new URL('../public/tools/fit-to-hevy.html', import.meta.url).href)
    const requests: string[] = []; page.on('request', request => { requests.push(request.url()) })
    await upload(page); await prepare(page)
    await expect(page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true })).toBeVisible()
    const pending = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Скачать CSV для проверки в Hevy', exact: true }).click()
    const path = info.outputPath('fit-hevy-offline.csv'); await (await pending).saveAs(path)
    expect(await readFile(path, 'utf8')).toContain('20.25,10')
    expect(requests).toEqual([])
    const quiet = await page.evaluate(async () => {
      const context = new AudioContext(), oscillator = context.createOscillator()
      const returned = oscillator.connect(context.destination)
      oscillator.start(); oscillator.stop(context.currentTime + 0.001)
      const sinks = Reflect.get(window, '__fitQuietSinks') as GainNode[]
      const result = { gain: sinks[0]?.gain.value, realDestinationReturned: returned === context.destination }
      await context.close(); return result
    })
    expect(quiet).toEqual({ gain: 0, realDestinationReturned: true })
  })
}
