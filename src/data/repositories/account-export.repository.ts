import { z } from 'zod'
import { requestAccountArchive, requestExportClients } from '../queries/account-export.queries'
import { yandexAppSessionTransport } from '../yandex-app-session-transport'

const optionsSchema = z.object({ clients: z.array(z.object({ id: z.uuid(), name: z.string(), archived: z.boolean(), historical: z.boolean() })) })
export const accountExportRepository = {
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
