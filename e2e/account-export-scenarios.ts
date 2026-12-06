import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, nativeSignIn, nativeRequest, nativeEnableLime, type Page } from './native-local-fixture'

type ExportPresentation = { lime?: boolean; clientTheme?: 'light' | 'dark'; clientOnly?: boolean }
async function openExportSession(page: Page, role: 'trainer' | 'client', options: ExportPresentation) {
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
  await expect(page.getByRole('button', { name: 'Подготовить архив' })).toHaveCSS('background-color', 'rgb(209, 253, 45)')
  if (role === 'trainer') {
    const select = await page.getByRole('combobox', { name: 'Что выгрузить', exact: true }).boundingBox()
    expect(select?.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
async function openExportPanel(page: Page, role: 'trainer' | 'client', options: ExportPresentation) {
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
