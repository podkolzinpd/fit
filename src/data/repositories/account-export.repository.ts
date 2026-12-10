import { z } from 'zod'
import { requestAccountArchive, requestAccountSnapshot, requestExportClients } from '../queries/account-export.queries'
import { yandexAppSessionTransport } from '../yandex-app-session-transport'

const optionsSchema = z.object({ clients: z.array(z.object({ id: z.uuid(), name: z.string(), archived: z.boolean(), historical: z.boolean() })) })
const snapshotSchema = z.object({
  format: z.literal('fit-account-data-v1'), role: z.enum(['trainer', 'client']),
  exportedAt: z.string(), timezone: z.string(), clientId: z.uuid().nullable(),
  datasets: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  counts: z.record(z.string(), z.number().int().nonnegative()), limitations: z.array(z.string()),
})
export const accountExportRepository = {
  async readSnapshot(clientId?: string) {
    const session = yandexAppSessionTransport()
    if (!session) throw new Error('Войдите в Fit снова, чтобы выгрузить данные.')
    const response = await requestAccountSnapshot(session.apiBaseUrl, session.sessionToken, clientId)
    if (!response.ok) {
      if (response.status === 401) throw new Error('Сессия истекла. Войдите в Fit снова.')
      if (response.status === 403) throw new Error('Доступ к этим данным закрыт.')
      throw new Error('Не удалось подготовить историю. Данные не изменены. Попробуйте ещё раз.')
    }
    if (!response.headers.get('content-type')?.startsWith('application/json')) throw new Error('Не удалось прочитать данные Fit. Попробуйте ещё раз.')
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > 100 * 1024 * 1024) throw new Error('История больше 100MiB. Сохраните все данные в Excel; для такого объёма используйте отдельный конвертер для Node.js.')
    let value: unknown
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
    catch { throw new Error('Не удалось прочитать целую историю. Повторите подготовку.') }
    const result = snapshotSchema.safeParse(value)
    if (!result.success) throw new Error('Получены неполные данные. Повторите подготовку.')
    if (!globalThis.crypto?.subtle) throw new Error('Для проверки файла нужен актуальный браузер с поддержкой SHA256.')
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const sha256 = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('')
    return { snapshot: result.data, sourceFile: { bytes: bytes.byteLength, sha256 } }
  },

  async clients() {
    const session = yandexAppSessionTransport()
    if (!session) throw new Error('Войдите в Fit снова, чтобы выгрузить данные.')
    const response = await requestExportClients(session.apiBaseUrl, session.sessionToken)
    if (!response.ok) throw new Error('Не удалось загрузить полный список клиентов.')
    const value: unknown = await response.json()
    const parsed = optionsSchema.safeParse(value)
    if (!parsed.success) throw new Error('Получен неполный список клиентов. Попробуйте ещё раз.')
    return parsed.data.clients
  },
  async download(clientId?: string, format: 'zip' | 'xlsx' = 'zip'): Promise<Blob> {
    const session = yandexAppSessionTransport()
    if (!session) throw new Error('Войдите в Fit снова, чтобы выгрузить данные.')
    const response = await requestAccountArchive(session.apiBaseUrl, session.sessionToken, clientId, format)
    if (!response.ok) {
      if (response.status === 401) throw new Error('Сессия истекла. Войдите в Fit снова.')
      if (response.status === 403) throw new Error('Доступ к этим данным закрыт.')
      throw new Error(`Не удалось подготовить ${format === 'xlsx' ? 'файл Excel' : 'полный архив'}. Данные не изменены. Попробуйте ещё раз.`)
    }
    const contentType = format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/zip'
    if (!response.headers.get('content-type')?.startsWith(contentType)) throw new Error(`Сервер не вернул ${format === 'xlsx' ? 'файл Excel' : 'архив'}. Попробуйте ещё раз.`)
    const blob = await response.blob()
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
    if (signature.length !== 4 || signature[0] !== 80 || signature[1] !== 75 || signature[2] !== 3 || signature[3] !== 4) throw new Error(`${format === 'xlsx' ? 'Файл Excel' : 'Архив'} получен не полностью. Попробуйте ещё раз.`)
    return blob
  },
}
