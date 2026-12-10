import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import './data-export.css'
import { HevyExportForm } from './HevyExportForm'
import { accountExportRepository } from '../../data/repositories/account-export.repository'

export function DataExportSection({ role, actorId }: { role: 'trainer' | 'client'; actorId: string }) {
  const [opened, setOpened] = useState(false)
  return <details className="data-export-section" onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>Выгрузить мои данные</summary>
    {opened && <DataExportForm role={role} actorId={actorId} />}
  </details>
}

export function DataExportForm({ role, actorId }: { role: 'trainer' | 'client'; actorId: string }) {
  const clients = useQuery({ queryKey: ['account-export-clients', actorId], queryFn: () => accountExportRepository.clients(), enabled: role === 'trainer' })
  const [scope, setScope] = useState('all'), [clientId, setClientId] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [url, setUrl] = useState('')
  const [format, setFormat] = useState<'xlsx' | 'zip'>('xlsx')
  const [hevyOpen, setHevyOpen] = useState(false)
  const resource = useRef(''), generation = useRef(0)
  function clear() {
    if (resource.current) URL.revokeObjectURL(resource.current)
    resource.current = ''; setUrl(''); setError('')
  }
  useEffect(() => () => {
    generation.current++
    if (resource.current) URL.revokeObjectURL(resource.current)
  }, [])
  async function prepare(nextFormat: 'xlsx' | 'zip') {
    const current = ++generation.current
    clear(); setBusy(true); setFormat(nextFormat)
    try {
      const blob = await accountExportRepository.download(scope === 'client' ? clientId : undefined, nextFormat)
      if (current !== generation.current) return
      resource.current = URL.createObjectURL(blob); setUrl(resource.current)
      if (nextFormat === 'xlsx') {
        const link = document.createElement('a')
        link.href = resource.current; link.download = 'fit-data.xlsx'
        document.body.append(link); link.click(); link.remove()
      }
    } catch (reason) {
      if (current === generation.current) setError(reason instanceof Error ? reason.message : 'Не удалось подготовить архив. Попробуйте ещё раз.')
    } finally { if (current === generation.current) setBusy(false) }
  }
  return <div className="stack data-export-form" aria-label="Выгрузка данных">
    <p>Один Excel-файл: тренировки, планы, шаблоны, цели с подцелями и замеры за весь доступный период. Всё на отдельных листах, без распаковки папок.</p>
    {role === 'trainer' && <>
      <p>Включает вашу библиотеку, клиентов и финансовую историю. Это приватный файл: не пересылайте его клиентам целиком.</p>
      <label className="field"><span>Что выгрузить</span><select disabled={busy} value={scope} onChange={event => { clear(); setScope(event.target.value) }}><option value="all">Все мои данные</option><option value="client">Данные одного клиента</option></select></label>
      {scope === 'client' && <>
        <label className="field"><span>Клиент</span><select disabled={busy || clients.isPending} value={clientId} onChange={event => { clear(); setClientId(event.target.value) }}><option value="">Выберите клиента</option>{clients.data?.map(client => <option key={client.id} value={client.id}>{client.name}{client.historical ? ' · история' : client.archived ? ' · архив' : ''}</option>)}</select></label>
        {clients.isPending && <p role="status">Загружаем клиентов…</p>}
        {clients.error && <div role="alert"><p>Не удалось загрузить список. Все свои данные можно выгрузить общим файлом.</p><button className="secondary" type="button" onClick={() => { void clients.refetch() }}>Повторить загрузку списка</button></div>}
      </>}
    </>}
    <div className="data-export-actions" role="group" aria-label="Формат выгрузки">
      <button className="primary" type="button" disabled={busy || (scope === 'client' && !clientId)} onClick={() => { void prepare('xlsx') }}>{busy && format === 'xlsx' ? 'Готовим Excel…' : 'Скачать Excel'}</button>
      <button className="primary" type="button" onClick={() => setHevyOpen(value => !value)} aria-expanded={hevyOpen}>Скачать CSV</button>
    </div>
    <p>CSV — для переноса тренировок в Hevy. Перед скачиванием можно проверить параметры переноса.</p>
    {hevyOpen && <HevyExportForm key={actorId} role={role} clients={clients.data ?? []} clientsPending={clients.isPending} clientsFailed={Boolean(clients.error)} />}
    <p>Фотографии не встроены в Excel. Их можно сохранить полным архивом ниже.</p>
    <details className="data-export-more"><summary>Фотографии и другие форматы</summary><div className="stack">
      <p>Полный архив с фотографиями, Excel, CSV и исходными данными JSON. Пригодится для отдельного сохранения изображений и переноса данных.</p>
      <button className="secondary" type="button" disabled={busy || (scope === 'client' && !clientId)} onClick={() => { void prepare('zip') }}>{busy && format === 'zip' ? 'Готовим архив…' : 'Подготовить архив'}</button>
    </div></details>
    {busy && <p role="status">{format === 'xlsx' ? 'Готовим один Excel-файл. Скачивание начнётся автоматически.' : 'Собираем полный архив. Дождитесь окончания подготовки.'}</p>}
    {error && <p role="alert">{error}</p>}
    {error && <button className="secondary" type="button" disabled={busy} onClick={() => { void prepare(format) }}>Попробовать ещё раз</button>}
    {url && <div className="stack"><p role="status">{format === 'xlsx' ? 'Excel готов. Если скачивание не началось, нажмите ссылку ниже.' : 'Архив готов. Сохраните файл на своё устройство.'}</p><a className="button primary data-export-download" href={url} download={format === 'xlsx' ? 'fit-data.xlsx' : 'fit-data.zip'}>{format === 'xlsx' ? 'Скачать Excel ещё раз' : 'Скачать архив'}</a></div>}
  </div>
}
