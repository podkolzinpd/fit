import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import './data-export.css'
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
  const resource = useRef(''), generation = useRef(0)
  function clear() {
    if (resource.current) URL.revokeObjectURL(resource.current)
    resource.current = ''; setUrl(''); setError('')
  }
  useEffect(() => () => {
    generation.current++
    if (resource.current) URL.revokeObjectURL(resource.current)
  }, [])
  async function prepare() {
    const current = ++generation.current
    clear(); setBusy(true)
    try {
      const blob = await accountExportRepository.download(scope === 'client' ? clientId : undefined)
      if (current !== generation.current) return
      resource.current = URL.createObjectURL(blob); setUrl(resource.current)
    } catch (reason) {
      if (current === generation.current) setError(reason instanceof Error ? reason.message : 'Не удалось подготовить архив. Попробуйте ещё раз.')
    } finally { if (current === generation.current) setBusy(false) }
  }
  return <div className="stack data-export-form" aria-label="Выгрузка данных">
    <p>Весь доступный период: тренировки, планы, шаблоны, цели с подцелями, замеры и личные изображения. В архиве — Excel, CSV и исходные данные.</p>
    {role === 'trainer' && <>
      <p>Включает вашу библиотеку, клиентов и финансовую историю. Это приватный архив: не пересылайте его клиентам целиком.</p>
      <label className="field"><span>Что выгрузить</span><select disabled={busy} value={scope} onChange={event => { clear(); setScope(event.target.value) }}><option value="all">Все мои данные</option><option value="client">Данные одного клиента</option></select></label>
      {scope === 'client' && <>
        <label className="field"><span>Клиент</span><select disabled={busy || clients.isPending} value={clientId} onChange={event => { clear(); setClientId(event.target.value) }}><option value="">Выберите клиента</option>{clients.data?.map(client => <option key={client.id} value={client.id}>{client.name}{client.historical ? ' · история' : client.archived ? ' · архив' : ''}</option>)}</select></label>
        {clients.isPending && <p role="status">Загружаем клиентов…</p>}
        {clients.error && <div role="alert"><p>Не удалось загрузить список. Все свои данные можно выгрузить общим архивом.</p><button className="secondary" type="button" onClick={() => { void clients.refetch() }}>Повторить загрузку списка</button></div>}
      </>}
    </>}
    <button className="primary" type="button" disabled={busy || (scope === 'client' && !clientId)} onClick={() => { void prepare() }}>{busy ? 'Готовим архив…' : error ? 'Попробовать ещё раз' : 'Подготовить архив'}</button>
    {busy && <p role="status">Собираем полный архив. Дождитесь окончания подготовки.</p>}
    {error && <p role="alert">{error}</p>}
    {url && <div className="stack"><p role="status">Архив готов. Сохраните файл на своё устройство.</p><a className="button primary data-export-download" href={url} download="fit-data.zip">Скачать архив</a></div>}
  </div>
}
