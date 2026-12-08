import { fetchWithTimeout } from './request-timeout'

export function requestAccountArchive(apiBaseUrl: string, token: string, clientId?: string, format: 'zip' | 'xlsx' = 'zip'): Promise<Response> {
  const query = new URLSearchParams({ format })
  if (clientId) query.set('clientId', clientId)
  return fetchWithTimeout(globalThis.fetch, `${apiBaseUrl}/v1/data-export?${query}`, {
    headers: { 'x-fit-session': token }, cache: 'no-store',
  }, 120_000, `Подготовка ${format === 'xlsx' ? 'Excel' : 'архива'} заняла слишком много времени. Попробуйте ещё раз.`)
}

export function requestExportClients(apiBaseUrl: string, token: string): Promise<Response> {
  return fetchWithTimeout(globalThis.fetch, `${apiBaseUrl}/v1/data-export/clients`, {
    headers: { 'x-fit-session': token }, cache: 'no-store',
  }, 15_000, 'Не удалось загрузить список клиентов. Попробуйте ещё раз.')
}


export function requestAccountSnapshot(apiBaseUrl: string, token: string, clientId?: string): Promise<Response> {
  const query = new URLSearchParams({ format: 'json' })
  if (clientId) query.set('clientId', clientId)
  return fetchWithTimeout(globalThis.fetch, `${apiBaseUrl}/v1/data-export?${query}`, {
    headers: { 'x-fit-session': token }, cache: 'no-store',
  }, 120_000, 'Подготовка данных заняла слишком много времени. Попробуйте ещё раз.')
}
