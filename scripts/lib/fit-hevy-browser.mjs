// No network, storage, HTML injection, app session, or production API access.
export function startHevyConverter(convert) {
  const get = id => document.getElementById(id)
  const make = (tag, text, className) => {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
  }
  let snapshot = null, sourceFile = null, mapping = {}, overrides = {}, version = 0, outputVersion = 0
  const resources = []
  function invalidate() {
    outputVersion++
    for (const url of resources.splice(0)) URL.revokeObjectURL(url)
    get('downloads').replaceChildren(); get('result').replaceChildren()
  }
  function changed() { invalidate(); get('confirmed').checked = false; get('subset').checked = false }
  function amount(count, forms) {
    const tail = count % 100
    return `${count} ${forms[tail >= 11 && tail <= 14 ? 2 : count % 10 === 1 ? 0 : count % 10 >= 2 && count % 10 <= 4 ? 1 : 2]}`
  }
  async function checksum(bytes) {
    if (!globalThis.crypto?.subtle) throw new Error('Для локальной проверки SHA256 откройте HTML в актуальном браузере.')
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
  }
  function settings() {
    return { athleteId: get('athlete').value, timezone: get('timezone').value.trim(), distanceUnit: get('distance').value,
      missingTime: get('missing-time').value.trim(), missingDurationSeconds: get('missing-duration').value.trim(),
      mapping, workoutOverrides: overrides, mappingConfirmed: get('confirmed').checked, allowSubset: get('subset').checked }
  }
  function showError(reason) { invalidate(); get('result').append(make('p', reason instanceof Error ? reason.message : String(reason), 'error')) }
  function field(caption, value, onChange, type = 'text') {
    const label = make('label', undefined, 'field'), name = make('span', caption), input = make('input')
    input.type = type; input.value = value; input.addEventListener('input', () => { changed(); onChange(input.value) })
    label.append(name, input); return label
  }
  function check(caption, value, onChange) {
    const label = make('label', undefined, 'check'), input = make('input')
    input.type = 'checkbox'; input.checked = value
    input.addEventListener('change', () => { changed(); onChange(input.checked) })
    label.append(input, make('span', caption)); return label
  }
  function setup() {
    invalidate(); get('mapping').replaceChildren(); get('workouts').replaceChildren()
    get('editor').hidden = true
    if (!snapshot || !get('athlete').value) return
    try {
      const preview = convert(snapshot, settings())
      for (const item of preview.catalog) {
        const row = make('div', undefined, 'mapping-row'), current = mapping[item.key] ?? { name: '', inHevyCatalog: false }
        mapping[item.key] = current
        const kind = { strength: 'Вес и повторы', reps: 'Повторы', duration: 'Время', distance: 'Расстояние' }[item.kind] ?? 'Проверьте тип упражнения'
        row.append(make('p', `${item.name} · ${kind}`, 'source-name'),
          field(`Название в Hevy для «${item.name}»`, current.name, value => { current.name = value }),
          check(`«${item.name}»: целевое упражнение уже есть в каталоге Hevy`, current.inHevyCatalog, value => { current.inHevyCatalog = value }))
        get('mapping').append(row)
      }
      for (const item of preview.workoutReview) {
        const row = make('fieldset'), legend = make('legend', item.title), current = overrides[item.id] ?? {}
        const change = (key, value) => { current[key] = value; overrides[item.id] = current }
        row.append(legend, make('p', `Карточка тренировки: ${item.id}`, 'muted'),
          field('Дата для CSV', current.date ?? item.date, value => change('date', value), 'date'),
          field('Время для CSV (чч:мм:сс)', current.time ?? item.time, value => change('time', value)),
          field('Длительность тренировки, секунд', current.durationSeconds ?? item.durationSeconds, value => change('durationSeconds', value)))
        if (item.dateConflict) row.append(make('p', 'Дата начала в выбранном часовом поясе расходится с датой записи. Проверьте и укажите дату явно.', 'error'))
        get('workouts').append(row)
      }
      get('editor').hidden = false
      get('result').append(make('p', `Найдено упражнений для сопоставления: ${preview.catalog.length}. Заполните названия и проверьте параметры ниже.`, 'muted'))
    } catch (reason) { showError(reason) }
  }
  function download(name, content, mime, caption) {
    const url = URL.createObjectURL(new Blob([content], { type: mime })); resources.push(url)
    const link = make('a', caption, 'button'); link.href = url; link.download = name; get('downloads').append(link)
  }
  const reasons = {
    exercise_mapping_required: 'Укажите точные названия упражнений в Hevy.', mapping_confirmation_required: 'Подтвердите названия, килограммы и ограничения импорта.',
    excluded_facts_require_review: 'Часть записанного факта исключена. Проверьте отчёт; исправьте параметры или явно разрешите только переносимую часть.',
    no_transferable_workouts: 'Нет тренировок, которые можно перенести с текущими параметрами.', workout_limit: 'Больше3000 тренировок: Hevy не примет один импорт. Файл не обрезан.',
    new_exercise_limit: 'Больше300 новых упражнений: проверьте соответствия существующему каталогу Hevy.', character_limit: 'CSV превышает6000000 символов. Файл не обрезан.',
    workout_timestamp_collision: 'Две тренировки имеют одинаковое время начала. Проверьте даты/время явно, чтобы импортёр не объединил их.',
  }
  get('file').addEventListener('change', async event => {
    const currentVersion = ++version, file = event.target.files?.[0]
    snapshot = null; sourceFile = null; mapping = {}; overrides = {}; invalidate(); get('editor').hidden = true; get('athlete').replaceChildren(make('option', 'Выберите спортсмена'))
    get('athlete').options[0].value = ''; get('confirmed').checked = false; get('subset').checked = false
    get('missing-time').value = ''; get('missing-duration').value = ''; get('distance').value = ''
    if (!file) return
    if (file.size > 100 * 1024 * 1024) { showError('Файл больше100MiB. Используйте версию конвертера для Node.js; архив не обрезается.'); return }
    try {
      const bytes = await file.arrayBuffer()
      let value
      try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
      catch { throw new Error('Нужен корректный файл data.json в UTF-8 из полного архива Fit.') }
      const sha256 = await checksum(bytes)
      if (currentVersion !== version) return
      const preview = convert(value)
      snapshot = value
      sourceFile = { bytes: file.size, sha256 }
      get('timezone').value = typeof value.timezone === 'string' ? value.timezone : ''
      for (const athlete of preview.athletes) {
        const duplicateName = preview.athletes.filter(item => item.name === athlete.name).length > 1
        const option = make('option', `${athlete.name} · ${amount(athlete.workouts, ['тренировка', 'тренировки', 'тренировок'])}${duplicateName ? ` · карточка ${athlete.id.slice(0, 8)}` : ''}`)
        option.value = athlete.id; get('athlete').append(option)
      }
      get('result').append(make('p', preview.athletes.length ? 'Архив прочитан. Выберите одну карточку спортсмена.' : 'В этом архиве нет тренировок.'))
    } catch (reason) { if (currentVersion === version) showError(reason) }
  })
  get('athlete').addEventListener('change', () => {
    mapping = {}; overrides = {}; get('confirmed').checked = false; get('subset').checked = false
    get('missing-time').value = ''; get('missing-duration').value = ''; get('distance').value = ''
    get('timezone').value = typeof snapshot?.timezone === 'string' ? snapshot.timezone : ''
    setup()
  })
  get('timezone').addEventListener('input', changed)
  get('timezone').addEventListener('change', setup)
  get('distance').addEventListener('change', () => { changed(); setup() })
  for (const id of ['missing-time', 'missing-duration']) {
    get(id).addEventListener('input', changed)
    get(id).addEventListener('change', setup)
  }
  for (const id of ['confirmed', 'subset']) get(id).addEventListener('change', invalidate)
  get('prepare').addEventListener('click', async () => {
    invalidate()
    const currentOutput = outputVersion
    if (!snapshot) { showError('Сначала выберите data.json из полного архива Fit.'); return }
    try {
      const result = convert(snapshot, settings()), report = result.report
      if (!report) { showError('Выберите одну карточку спортсмена.'); return }
      report.sourceFile = sourceFile
      if (result.ready) {
        const bytes = new TextEncoder().encode(result.csv), sha256 = await checksum(bytes)
        if (currentOutput !== outputVersion) return
        report.output = { filename: 'fit-hevy.csv', bytes: bytes.length, sha256 }
      }
      get('result').append(make('p', `Переносимая часть: ${amount(report.counts.includedWorkouts, ['тренировка', 'тренировки', 'тренировок'])}, ${amount(report.counts.includedSets, ['подход', 'подхода', 'подходов'])}. Исключено записей: ${report.counts.excludedRecords}.`, 'summary'))
      const errors = [...new Set(report.errors.map(error => reasons[error.reason] ?? error.reason))]
      for (const error of errors) get('result').append(make('p', error, 'error'))
      if (result.ready) get('result').append(make('p', 'CSV подготовлен. Сначала проверьте его импорт в тестовом профиле Hevy. Полный архив Fit сохраните отдельно.', 'success'))
      const details = make('details'), summary = make('summary', 'Подробный отчёт: исключения, исходные ID и изменения для CSV')
      details.append(summary, make('pre', JSON.stringify(report, null, 2))); get('result').append(details)
      download('fit-hevy-report.json', JSON.stringify(report, null, 2) + '\n', 'application/json;charset=utf-8', 'Скачать отчёт')
      if (result.ready) download('fit-hevy.csv', result.csv, 'text/csv;charset=utf-8', 'Скачать CSV для проверки в Hevy')
    } catch (reason) { if (currentOutput === outputVersion) showError(reason) }
  })
  get('theme').addEventListener('click', () => { document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light' })
  addEventListener('pagehide', invalidate)
}
