import { useEffect, useRef, useState } from 'react'
import { accountExportRepository } from '../../data/repositories/account-export.repository'
import { convertFitToHevy, type HevyAthlete, type HevyExercise, type HevyMapping, type HevyOptions, type HevyReport, type HevyWorkoutReview } from '../../../scripts/lib/fit-hevy-converter.mjs'

const explanations: Record<string, string> = {
  exercise_mapping_required: 'Проверьте названия упражнений.', mapping_confirmation_required: 'Подтвердите названия и единицы.',
  excluded_facts_require_review: 'Часть записанного результата исключена. Проверьте отчёт и параметры; перенос только оставшейся части требует отдельного выбора.',
  no_transferable_workouts: 'Нет завершённых тренировок с подходящими записанными результатами.',
  workout_limit: 'Больше 3 000 тренировок. Hevy не примет один импорт; файл не обрезан.',
  new_exercise_limit: 'Больше 300 новых упражнений. Укажите точные соответствия существующему каталогу Hevy.',
  character_limit: 'CSV больше 6 000 000 символов. Файл не обрезан.',
  workout_timestamp_collision: 'Две тренировки имеют одинаковое время начала. Проверьте даты и время отдельно.',
  not_completed: 'Плановая или незавершённая тренировка', deleted_workout: 'Удалённая тренировка',
  not_confirmed: 'Неподтверждённый подход', missing_primary_fact: 'Нет записанного результата',
  invalid_numeric_fact: 'Непереносимое числовое значение', unknown_input_kind: 'Неизвестный тип упражнения',
  conflicting_duration_facts: 'Записанное время в минутах и секундах расходится', invalid_rpe: 'Непереносимое значение RPE',
  distance_unit_requires_review: 'Не подтверждены единицы расстояния',
  missing_or_invalid_workout_date_time_duration: 'Нужно проверить дату, время или длительность тренировки',
  timezone_date_conflict: 'Дата начала в выбранном часовом поясе расходится с датой записи',
  no_transferable_sets: 'Нет подходов, готовых к переносу',
}
type Snapshot = { snapshot: unknown; sourceFile: { bytes: number; sha256: string }; timezone: string }
type Client = { id: string; name: string; archived: boolean; historical: boolean }
function amount(count: number, forms: [string, string, string]) {
  const tail = count % 100
  return `${count} ${forms[tail >= 11 && tail <= 14 ? 2 : count % 10 === 1 ? 0 : count % 10 >= 2 && count % 10 <= 4 ? 1 : 2]}`
}
function saveFile(url: string, name: string) {
  const link = document.createElement('a'); link.href = url; link.download = name
  document.body.append(link); link.click(); link.remove()
}
export function HevyExportForm({ role, clients, clientsPending, clientsFailed }: {
  role: 'trainer' | 'client'; clients: Client[]; clientsPending: boolean; clientsFailed: boolean
}) {
  const [clientId, setClientId] = useState(''), [source, setSource] = useState<Snapshot | null>(null)
  const [athletes, setAthletes] = useState<HevyAthlete[]>([]), [athleteId, setAthleteId] = useState('')
  const [catalog, setCatalog] = useState<HevyExercise[]>([]), [workouts, setWorkouts] = useState<HevyWorkoutReview[]>([])
  const [mapping, setMapping] = useState<Record<string, HevyMapping>>({})
  const [overrides, setOverrides] = useState<NonNullable<HevyOptions['workoutOverrides']>>({})
  const [timezone, setTimezone] = useState(''), [distanceUnit, setDistanceUnit] = useState<'' | 'm' | 'km'>('')
  const [missingTime, setMissingTime] = useState(''), [missingDuration, setMissingDuration] = useState('')
  const [confirmed, setConfirmed] = useState(false), [subset, setSubset] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [report, setReport] = useState<HevyReport | null>(null), [csvUrl, setCsvUrl] = useState(''), [reportUrl, setReportUrl] = useState('')
  const generation = useRef(0), resources = useRef<string[]>([])
  function revoke() { for (const url of resources.current.splice(0)) URL.revokeObjectURL(url) }
  function invalidate() { generation.current++; revoke(); setCsvUrl(''); setReportUrl(''); setReport(null); setError('') }
  function edit() { invalidate(); setConfirmed(false); setSubset(false) }
  useEffect(() => () => { generation.current++; for (const url of resources.current.splice(0)) URL.revokeObjectURL(url) }, [])
  function selectAthlete(value: string, data = source) { setAthleteId(value); setOverrides({}); setMissingTime(''); setMissingDuration(''); setDistanceUnit('')
    setTimezone(data?.timezone ?? '')
    if (!data || !value) { setCatalog([]); setWorkouts([]); setMapping({}); return }
    try {
      const preview = convertFitToHevy(data.snapshot, { athleteId: value, timezone: data.timezone })
      setCatalog(preview.catalog); setWorkouts(preview.workoutReview)
      // Preserve source names; never guess translation or a Hevy catalog match.
      setMapping(Object.fromEntries(preview.catalog.map(item => [item.key, { name: item.name, inHevyCatalog: false }])))
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось прочитать историю.') }
  }
  async function load() {
    invalidate(); const current = generation.current; setConfirmed(false); setSubset(false); setSource(null); setAthletes([]); setAthleteId(''); setCatalog([]); setWorkouts([]); setMapping({}); setBusy(true)
    try {
      const data = await accountExportRepository.readSnapshot(role === 'trainer' ? clientId : undefined)
      if (current !== generation.current) return
      if (data.snapshot.role !== role) throw new Error('Учётная запись изменилась. Откройте настройки заново.')
      const snapshot: Snapshot = { ...data, timezone: data.snapshot.timezone }, preview = convertFitToHevy(data.snapshot)
      if (role === 'trainer' && preview.athletes.some(item => item.id !== clientId)) throw new Error('Выгрузка не соответствует выбранной карточке. Повторите подготовку.')
      setSource(snapshot); setAthletes(preview.athletes)
      if (preview.athletes.length === 1) selectAthlete(preview.athletes[0]!.id, snapshot)
      else if (!preview.athletes.length) setError('В этой выгрузке нет тренировок. Все остальные данные можно сохранить в Excel.')
    } catch (reason) { if (current === generation.current) setError(reason instanceof Error ? reason.message : 'Не удалось прочитать историю.') }
    finally { if (current === generation.current) setBusy(false) }
  }
  async function prepare() {
    invalidate(); const current = generation.current; setBusy(true)
    try {
      if (!source || !athleteId) throw new Error('Выберите одну карточку спортсмена.')
      const result = convertFitToHevy(source.snapshot, { athleteId, timezone, distanceUnit, missingTime, missingDurationSeconds: missingDuration,
        mapping, workoutOverrides: overrides, mappingConfirmed: confirmed, allowSubset: subset })
      if (!result.report) throw new Error('Сначала подготовьте историю.')
      const next = { ...result.report, sourceFile: source.sourceFile }
      if (result.ready && result.csv !== null) {
        const bytes = new TextEncoder().encode(result.csv), digest = await crypto.subtle.digest('SHA-256', bytes)
        if (current !== generation.current) return
        next.output = { filename: 'fit-hevy.csv', bytes: bytes.length, sha256: [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('') }
        const url = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=utf-8' })); resources.current.push(url); setCsvUrl(url)
        saveFile(url, 'fit-hevy.csv')
      }
      if (current !== generation.current) return
      const url = URL.createObjectURL(new Blob([JSON.stringify(next, null, 2) + '\n'], { type: 'application/json' }))
      resources.current.push(url); setReportUrl(url); setReport(next)
    } catch (reason) { if (current === generation.current) setError(reason instanceof Error ? reason.message : 'Не удалось подготовить CSV.') }
    finally { if (current === generation.current) setBusy(false) }
  }
  const excluded = report ? [...new Set(report.excluded.map(item => explanations[item.reason] ?? 'Запись требует проверки в отчёте'))] : []
  return <section className="stack hevy-export" aria-label="CSV для Hevy">
    <p>Один CSV с завершёнными тренировками и подтверждёнными подходами. ZIP и папки для этого скачивать не нужно.</p>
    <p>Сначала проверьте импорт в тестовом профиле Hevy. Не отменяйте прежний импорт ради пробы: это удалит внесённые им записи. Совместимость нашего CSV пока не подтверждена.</p>
    {role === 'trainer' && <label className="field"><span>Клиент для Hevy</span><select disabled={busy || clientsPending} value={clientId} onChange={event => {
      edit(); setSource(null); setAthletes([]); setAthleteId(''); setCatalog([]); setWorkouts([]); setClientId(event.target.value)
    }}><option value="">Выберите одного клиента</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}{client.historical ? ' · история' : client.archived ? ' · архив' : ''}</option>)}</select></label>}
    {role === 'trainer' && clientsFailed && <p role="alert">Список клиентов не загрузился. Повторите его загрузку в разделе Excel выше.</p>}
    <button className="secondary" type="button" disabled={busy || role === 'trainer' && !clientId} onClick={() => { void load() }}>{busy && !source ? 'Читаем историю…' : source ? 'Обновить историю для Hevy' : 'Подготовить CSV для Hevy'}</button>
    {athletes.length > 1 && <label className="field"><span>Карточка спортсмена для Hevy</span><select disabled={busy} value={athleteId} onChange={event => { edit(); selectAthlete(event.target.value) }}><option value="">Выберите одну карточку</option>{athletes.map(item => <option key={item.id} value={item.id}>{item.name}{athletes.filter(other => other.name === item.name).length > 1 ? ` · карточка ${item.id.slice(0, 8)}` : ''}</option>)}</select></label>}
    {source && athleteId && <>
      <p>Названия сохраняются как в Fit; Hevy может создать пользовательские упражнения. При желании укажите названия из его каталога.</p>
      <details><summary>Проверить названия упражнений ({catalog.length})</summary><div className="stack">{catalog.map(item => <fieldset key={item.key}><legend>{item.name}</legend>
        <label className="hevy-field"><span>Название в Hevy для «{item.name}»</span><input disabled={busy} value={mapping[item.key]?.name ?? ''} onChange={event => { edit(); setMapping(value => ({ ...value, [item.key]: { name: event.target.value, inHevyCatalog: value[item.key]?.inHevyCatalog ?? false } })) }} /></label>
        <label className="hevy-check"><input type="checkbox" disabled={busy} checked={mapping[item.key]?.inHevyCatalog ?? false} onChange={event => { edit(); setMapping(value => ({ ...value, [item.key]: { name: value[item.key]?.name ?? '', inHevyCatalog: event.target.checked } })) }} /><span>Это название проверено в каталоге Hevy</span></label>
      </fieldset>)}</div></details>
      <details><summary>Даты, время и единицы</summary><div className="stack">
        <label className="hevy-field"><span>Часовой пояс для Hevy</span><input disabled={busy} value={timezone} onChange={event => { edit(); setTimezone(event.target.value) }} /></label>
        <label className="field"><span>Расстояние в целевом формате Hevy</span><select disabled={busy} value={distanceUnit} onChange={event => { edit(); setDistanceUnit(event.target.value as '' | 'm' | 'km') }}><option value="">Не подтверждено</option><option value="m">Метры — проверено по образцу</option><option value="km">Километры — проверено по образцу</option></select></label>
        <p>Пустые время и длительность не угадываются. Можно явно указать параметры только для записей, где они отсутствуют; каждое изменение попадёт в отчёт, история Fit сохранится.</p>
        <label className="hevy-field"><span>Время только для записей без времени</span><input disabled={busy} placeholder="Не подставлять" value={missingTime} onChange={event => { edit(); setMissingTime(event.target.value) }} /></label>
        <label className="hevy-field"><span>Длительность только для записей без неё, секунд</span><input disabled={busy} inputMode="numeric" placeholder="Не подставлять" value={missingDuration} onChange={event => { edit(); setMissingDuration(event.target.value) }} /></label>
        <details><summary>Проверить каждую тренировку ({workouts.length})</summary><div className="stack">{workouts.map(item => <fieldset key={item.id}><legend>{item.title}</legend>{(['date', 'time', 'durationSeconds'] as const).map(key => <label className="hevy-field" key={key}><span>{key === 'date' ? 'Дата для CSV' : key === 'time' ? 'Время для CSV' : 'Длительность для CSV, секунд'}</span><input disabled={busy} type={key === 'date' ? 'date' : 'text'} value={overrides[item.id]?.[key] ?? (key === 'durationSeconds' ? item.durationSeconds : item[key])} onChange={event => { edit(); setOverrides(value => ({ ...value, [item.id]: { ...value[item.id], [key]: event.target.value } })) }} /></label>)}</fieldset>)}</div></details>
      </div></details>
      <label className="hevy-check"><input type="checkbox" disabled={busy} checked={confirmed} onChange={event => { invalidate(); setConfirmed(event.target.checked) }} /><span>Проверил названия и килограммы. Понимаю, что нужен тестовый импорт; планы, цели с подцелями, фото и финансы сохраняю отдельно в Excel и полном архиве.</span></label>
      <label className="hevy-check"><input type="checkbox" disabled={busy} checked={subset} onChange={event => { invalidate(); setSubset(event.target.checked) }} /><span>После проверки отчёта разрешаю CSV только с переносимой частью, если есть исключённые факты.</span></label>
      <button className="primary" type="button" disabled={busy || !confirmed} onClick={() => { void prepare() }}>{busy ? 'Готовим CSV…' : 'Скачать CSV для Hevy'}</button>
    </>}
    {error && <p role="alert">{error}</p>}
    {report && <div className="stack" role="status"><p>Переносимая часть: {amount(report.counts.includedWorkouts, ['тренировка', 'тренировки', 'тренировок'])}, {amount(report.counts.includedSets, ['подход', 'подхода', 'подходов'])}. Исключено подходов: {report.counts.excludedSets}.</p>
      {report.errors.map((item, index) => <p key={index}>{explanations[item.reason] ?? 'Проверьте параметры переноса и отчёт.'}</p>)}
      {excluded.length > 0 && <details><summary>Причины исключений</summary><ul>{excluded.map(value => <li key={value}>{value}</li>)}</ul></details>}
      {csvUrl && <a className="button primary data-export-download" href={csvUrl} download="fit-hevy.csv">Скачать CSV ещё раз</a>}
      {csvUrl && <p>В Hevy: Profile → Settings → Export &amp; Import Data → Import Data → Import Strong CSV. Выберите fit-hevy.csv.</p>}
      <details><summary>Подробный отчёт переноса</summary><p>Планы, шаблоны, связи суперсетов, цели с подцелями, замеры, фото и финансы этим CSV в Hevy не переносятся. Сохраните Excel и нужные изображения отдельно.</p><pre>{JSON.stringify(report, null, 2)}</pre>{reportUrl && <a href={reportUrl} download="fit-hevy-report.json">Скачать отчёт отдельно</a>}</details>
    </div>}
  </section>
}
