import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, nativeSignIn, nativeRequest } from './native-local-fixture'

export function accountExportScenarios() {
  for (const role of ['client', 'trainer'] as const) test(`${role} saves a complete private account archive`, async ({ page }, info) => {
    await nativeSignIn(page, role, role)
    const snapshot = await nativeRequest(page, '/v1/data-export')
    expect(snapshot.status).toBe(200)
    const source = await snapshot.json() as { role: string; counts: Record<string, number> }
    expect(source.role).toBe(role)
    expect(source.counts.workouts).toBeGreaterThan(0)
    await page.goto(role === 'trainer' ? '/profile/settings?section=account' : '/me/settings')
    await page.getByText('Выгрузить мои данные', { exact: true }).click()
    const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/data-export'
      && new URL(response.url()).searchParams.get('format') === 'zip')
    await page.getByRole('button', { name: 'Подготовить архив' }).click()
    const response = await pendingResponse
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/zip')
    const bytes = await response.body()
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50)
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
    await page.screenshot({ path: info.outputPath(`export-${role}.png`), fullPage: true })
  })

  test('trainer selects an authorized client for a separate private archive', async ({ page }) => {
    await nativeSignIn(page, 'trainer')
    const response = await nativeRequest(page, '/v1/data-export/clients')
    expect(response.status).toBe(200)
    const options = await response.json() as { clients: { id: string }[] }
    expect(options.clients.length).toBeGreaterThan(0)
    const selected = options.clients[0]
    if (!selected) throw new Error('Synthetic trainer has no authorized export client')
    await page.goto('/profile/settings?section=account')
    await page.getByText('Выгрузить мои данные', { exact: true }).click()
    await page.getByLabel('Что выгрузить', { exact: true }).selectOption('client')
    await page.getByLabel('Клиент', { exact: true }).selectOption(selected.id)
    const pending = page.waitForResponse(result => new URL(result.url()).pathname === '/v1/data-export'
      && new URL(result.url()).searchParams.get('clientId') === selected.id)
    await page.getByRole('button', { name: 'Подготовить архив' }).click()
    expect((await pending).status()).toBe(200)
    await expect(page.getByRole('link', { name: 'Скачать архив', exact: true })).toBeVisible()
  })
}
