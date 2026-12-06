import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, nativeSignIn } from './native-local-fixture'
import { buildAccountArchive } from '../services/api/src/account-export-archive'

export function accountExportScenarios() {
  for (const role of ['client', 'trainer'] as const) test(`${role} saves a complete private account archive`, async ({ page }, info) => {
    const bytes = await buildAccountArchive({ format: 'fit-account-data-v1', role, exportedAt: '2026-12-06T12:00:00Z', timezone: 'Europe/Moscow', clientId: null,
      datasets: { workouts: [{ id: 'synthetic-workout', title: 'Тестовая тренировка', status: 'done' }] }, counts: { workouts: 1 }, limitations: ['Isolated synthetic acceptance'] })
    let requests = 0
    await page.route('**/v1/data-export?*', route => {
      requests++
      const url = new URL(route.request().url())
      expect(url.searchParams.get('format')).toBe('zip')
      expect(url.searchParams.has('actorId')).toBe(false)
      return route.fulfill({ contentType: 'application/zip', body: bytes })
    })
    await nativeSignIn(page, role, role)
    await page.goto(role === 'trainer' ? '/profile/settings?section=account' : '/me/settings')
    await page.getByText('Выгрузить мои данные', { exact: true }).click()
    await page.getByRole('button', { name: 'Подготовить архив' }).click()
    const link = page.getByRole('link', { name: 'Скачать архив', exact: true })
    await expect(link).toBeVisible()
    const pending = page.waitForEvent('download')
    await link.click()
    const download = await pending
    expect(download.suggestedFilename()).toBe('fit-data.zip')
    const path = info.outputPath('fit-data.zip')
    await download.saveAs(path)
    const actual = await readFile(path)
    expect(createHash('sha256').update(actual).digest('hex')).toBe(createHash('sha256').update(bytes).digest('hex'))
    expect(requests).toBe(1)
    await page.screenshot({ path: info.outputPath(`export-${role}.png`), fullPage: true })
  })
}
