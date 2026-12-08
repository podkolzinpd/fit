// Self-contained so the exact tested function can also run in an offline HTML.
// It consumes an existing authorized snapshot and never reads or writes Fit.
export function convertFitToHevy(snapshot, options = {}) {
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const fail = message => { throw new Error(message) }
  if (!record(snapshot) || snapshot.format !== 'fit-account-data-v1'
    || !['client', 'trainer'].includes(snapshot.role) || typeof snapshot.exportedAt !== 'string'
    || !record(snapshot.datasets) || !record(snapshot.counts)) {
    fail('Выберите data.json из полного архива Fit поддерживаемой версии.')
  }
  for (const [name, rows] of Object.entries(snapshot.datasets)) {
    if (!Array.isArray(rows) || !rows.every(record) || snapshot.counts[name] !== rows.length) fail(`Неполный набор данных: ${name}`)
  }
  for (const name of Object.keys(snapshot.counts)) {
    if (!Object.hasOwn(snapshot.datasets, name)) fail(`Отсутствует набор данных: ${name}`)
  }
  const data = snapshot.datasets
  for (const name of ['workouts', 'workout_exercises', 'workout_sets']) {
    if (!Array.isArray(data[name])) fail(`Отсутствует набор данных: ${name}`)
    if (data[name].some(row => typeof row.id !== 'string' || !row.id)
      || new Set(data[name].map(row => row.id)).size !== data[name].length) fail(`Нарушена уникальность записей: ${name}`)
  }
  const workouts = new Map(data.workouts.map(row => [row.id, row]))
  const exercises = new Map(data.workout_exercises.map(row => [row.id, row]))
  const byWorkout = new Map(), byExercise = new Map()
  for (const row of data.workout_exercises) {
    const parent = workouts.get(row.workout_id)
    if (!parent || row.client_id != null && row.client_id !== parent.client_id) fail('Нарушена связь упражнения с тренировкой.')
    const list = byWorkout.get(row.workout_id) ?? []
    list.push(row); byWorkout.set(row.workout_id, list)
  }
  for (const row of data.workout_sets) {
    const parent = exercises.get(row.workout_exercise_id)
    if (!parent || row.client_id != null && row.client_id !== workouts.get(parent.workout_id).client_id) fail('Нарушена связь подхода с тренировкой.')
    const list = byExercise.get(row.workout_exercise_id) ?? []
    list.push(row); byExercise.set(row.workout_exercise_id, list)
  }
  const names = new Map((data.clients ?? []).map(row => [row.id, row.full_name]))
  const athletes = new Map()
  for (const row of data.workouts) {
    if (typeof row.client_id !== 'string' || !row.client_id) fail('У тренировки отсутствует подтверждённая карточка спортсмена.')
    const athlete = athletes.get(row.client_id) ?? { id: row.client_id, name: names.get(row.client_id) || `История карточки ${row.client_id}`, workouts: 0 }
    athlete.workouts++; athletes.set(row.client_id, athlete)
  }
  const inventory = [...athletes.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  if (!options.athleteId) return { athletes: inventory, catalog: [], workoutReview: [], ready: false, csv: null, report: null }
  if (!athletes.has(options.athleteId)) fail('Выберите одну карточку спортсмена из этого архива.')
  if (options.timezone) {
    try { new Intl.DateTimeFormat('en', { timeZone: options.timezone }).format(0) }
    catch { fail('Укажите действующий часовой пояс, например Europe/Moscow.') }
  }
  const report = {
    format: 'fit-hevy-conversion-v1', sourceFormat: snapshot.format, snapshotAt: snapshot.exportedAt,
    athleteId: options.athleteId, compatibilityVerified: false,
    units: { weight: 'kg', distance: options.distanceUnit ?? null }, timezone: options.timezone ?? null,
    included: [], excluded: [], adjustments: [], errors: [],
    retainedOnlyInFullArchive: ['plans', 'templates', 'superset_links', 'goals_and_subgoals', 'measurements', 'images', 'finance', 'trainer_private_notes', 'feedback', 'unconfirmed_sets'],
    warnings: [
      'Конвертированный CSV официально Hevy не поддерживается. Успешная подготовка не доказывает импорт; сначала проверьте тестовый профиль.',
      'В один профиль переносится одна выбранная карточка спортсмена. Карточки не объединяются по имени или email.',
      'В Hevy один активный импорт. Отмена прежнего импорта удаляет внесённые им записи. Разбиение файла не даёт добавочного импорта.',
      'Планы и связи суперсетов автоматически не импортируются. Сохраните полный архив Fit, включая JSON и Excel.',
      'Проверяйте в Hevy даты, длительности, дробные значения и единицы расстояния: CSV не содержит отдельного поля часового пояса/единиц расстояния.',
    ],
    limits: { workouts: 3000, newExercises: 300, characters: 6000000 },
    sources: ['https://help.hevyapp.com/hc/en-us/articles/35687878672663-Importing-Strong-Data-into-Hevy'],
  }
  const issue = (workout, exercise, set, reason, review = false) => {
    const children = byWorkout.get(workout.id) ?? []
    report.excluded.push({ workoutId: workout.id, ...(exercise ? { exerciseId: exercise.id } : {}), ...(set ? { setId: set.id } : {}),
      ...(!exercise ? { exerciseIds: children.map(row => row.id), setIds: children.flatMap(row => (byExercise.get(row.id) ?? []).map(item => item.id)) } : {}), reason, requiresReview: review })
  }
  // Decimal-string arithmetic keeps long numbers and zero distinct from null.
  const decimal = (value, { integer = false, negative = false } = {}) => {
    if (value === null || value === undefined || value === '') return ''
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value)
    if (typeof value !== 'string' || !(negative ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/).test(value)
      || integer && !/^\d+$/.test(value)) throw new Error('invalid_numeric_fact')
    return value
  }
  const scale = (value, multiplier) => {
    if (value === '') return ''
    const [whole, fraction = ''] = value.split('.')
    const count = fraction.length, raw = (BigInt(whole + fraction) * BigInt(multiplier)).toString().padStart(count + 1, '0')
    if (!count) return raw
    return `${raw.slice(0, -count)}.${raw.slice(-count)}`.replace(/\.?0+$/, '')
  }
  const normalized = value => value.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
  const text = value => value == null ? '' : typeof value === 'string' ? value : fail('Текстовое поле архива имеет неверный тип.')
  const order = rows => [...rows].sort((a, b) => {
    const left = decimal(a.position, { integer: true }), right = decimal(b.position, { integer: true })
    if (left === '' || right === '') fail('В архиве отсутствует порядок упражнений или подходов.')
    return BigInt(left) < BigInt(right) ? -1 : BigInt(left) > BigInt(right) ? 1 : a.id.localeCompare(b.id)
  })
  const catalog = new Map(), candidates = [], workoutReview = []
  const selected = data.workouts.filter(row => row.client_id === options.athleteId)
    .sort((a, b) => text(a.workout_date).localeCompare(text(b.workout_date)) || text(a.start_time).localeCompare(text(b.start_time)) || a.id.localeCompare(b.id))
  for (const workout of selected) {
    if (workout.status !== 'done' || workout.deleted_at) { issue(workout, null, null, workout.deleted_at ? 'deleted_workout' : 'not_completed'); continue }
    const override = record(options.workoutOverrides?.[workout.id]) ? options.workoutOverrides[workout.id] : {}
    let date = override.date || text(workout.workout_date), time = override.time || text(workout.start_time), dateConflict = false
    if (!time && workout.started_at && options.timezone) {
      const stamp = new Date(workout.started_at)
      if (!Number.isNaN(stamp.getTime())) {
        let parts
        try { parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: options.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(stamp).map(part => [part.type, part.value])) }
        catch { fail('Укажите действующий часовой пояс, например Europe/Moscow.') }
        const fromStamp = `${parts.year}-${parts.month}-${parts.day}`
        dateConflict = Boolean(date && date !== fromStamp && !override.date)
        date ||= fromStamp; time = `${parts.hour}:${parts.minute}:${parts.second}`
      }
    }
    if (!time && options.missingTime) {
      time = options.missingTime
      report.adjustments.push({ workoutId: workout.id, reason: 'explicit_batch_import_time_for_missing', original: null, imported: time })
    }
    let duration = ''
    let rawDuration = override.durationSeconds ?? workout.actual_duration_sec
    if ((rawDuration == null || rawDuration === '') && options.missingDurationSeconds) {
      rawDuration = options.missingDurationSeconds
      report.adjustments.push({ workoutId: workout.id, reason: 'explicit_batch_import_duration_for_missing', original: null, imported: rawDuration })
    }
    try { duration = decimal(rawDuration, { integer: true }) } catch { /* Reported explicitly below; never substituted. */ }
    const title = text(override.title ?? workout.title) || 'Тренировка Fit'
    workoutReview.push({ id: workout.id, title, date, time, durationSeconds: duration, dateConflict })
    if (Object.keys(override).length) report.adjustments.push({ workoutId: workout.id, reason: 'explicit_import_metadata_override', values: Object.fromEntries(['date', 'time', 'durationSeconds', 'title'].filter(key => Object.hasOwn(override, key)).map(key => [key, override[key]])) })
    const rows = []
    for (const exercise of order(byWorkout.get(workout.id) ?? [])) {
      const key = JSON.stringify([exercise.exercise_source ?? null, exercise.exercise_ref ?? null, exercise.custom_exercise_id ?? null, exercise.exercise_name ?? null, exercise.input_kind ?? null])
      for (const set of order(byExercise.get(exercise.id) ?? [])) {
        if (!set.confirmed_at) { issue(workout, exercise, set, 'not_confirmed', Object.keys(set).some(k => k.startsWith('fact_') && set[k] != null)); continue }
        try {
          const weight = decimal(set.fact_weight_kg, { negative: true }), reps = decimal(set.fact_reps, { integer: true })
          let seconds = decimal(set.fact_duration_sec), minutes = decimal(set.fact_duration_min), distance = decimal(set.fact_distance_km), rpe = decimal(set.fact_rpe)
          if (minutes !== '') {
            const converted = scale(minutes, 60)
            if (seconds !== '' && normalized(seconds) !== normalized(converted)) throw new Error('conflicting_duration_facts')
            seconds ||= converted
          }
          if (!['strength', 'reps', 'duration', 'distance'].includes(exercise.input_kind)) throw new Error('unknown_input_kind')
          if ((['strength', 'reps'].includes(exercise.input_kind) && reps === '') || exercise.input_kind === 'duration' && seconds === '' || exercise.input_kind === 'distance' && distance === '') throw new Error('missing_primary_fact')
          if (rpe !== '' && (!/^(?:[0-9](?:\.0*|\.50*)?|10(?:\.0*)?)$/.test(rpe))) throw new Error('invalid_rpe')
          if (distance !== '') {
            if (!['m', 'km'].includes(options.distanceUnit)) throw new Error('distance_unit_requires_review')
            if (options.distanceUnit === 'm') distance = scale(distance, 1000)
          }
          if (!catalog.has(key)) catalog.set(key, { key, name: text(exercise.exercise_name), kind: exercise.input_kind })
          rows.push({ key, exercise, set, weight, reps, seconds, distance, rpe })
        } catch (error) { issue(workout, exercise, set, error.message, true) }
      }
    }
    if (!rows.length) { issue(workout, null, null, 'no_transferable_sets'); continue }
    if (!validDate(date) || !validTime(time) || dateConflict || duration === '') {
      issue(workout, null, null, dateConflict ? 'timezone_date_conflict' : 'missing_or_invalid_workout_date_time_duration', true); continue
    }
    if (time.length === 5) time += ':00'
    const total = BigInt(duration), hours = total / 3600n, mins = total % 3600n / 60n, secs = total % 60n
    const formattedDuration = [hours ? `${hours}h` : '', mins ? `${mins}m` : '', secs || !total ? `${secs}s` : ''].filter(Boolean).join(' ')
    candidates.push({ workout, title, date: `${date} ${time}`, duration: formattedDuration, rows })
  }
  const mapping = options.mapping ?? {}, targetNames = new Map(), newExercises = new Set()
  const usedKeys = new Set(candidates.flatMap(candidate => candidate.rows.map(row => row.key)))
  for (const item of catalog.values()) {
    if (!usedKeys.has(item.key)) continue
    const target = Object.hasOwn(mapping, item.key) ? mapping[item.key] : null
    const name = record(target) ? target.name : null
    if (typeof name !== 'string' || !name.trim() || name.trim() !== name || /[\r\n\x00-\x1f]/.test(name) || /^[\s]*[=+@-]/.test(name)) {
      report.errors.push({ reason: 'exercise_mapping_required', exerciseKey: item.key }); continue
    }
    targetNames.set(item.key, name)
    if (target.inHevyCatalog !== true) newExercises.add(name)
  }
  if (candidates.length > 3000) report.errors.push({ reason: 'workout_limit', actual: candidates.length, maximum: 3000 })
  if (newExercises.size > 300) report.errors.push({ reason: 'new_exercise_limit', actual: newExercises.size, maximum: 300 })
  if (!options.mappingConfirmed) report.errors.push({ reason: 'mapping_confirmation_required' })
  if (!options.allowSubset && report.excluded.some(row => row.requiresReview)) report.errors.push({ reason: 'excluded_facts_require_review' })
  if (!candidates.length) report.errors.push({ reason: 'no_transferable_workouts' })
  const headers = ['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE']
  const csvRows = [], usedDates = new Map(), adjustedText = new Map(), escapedText = new Map()
  const safeText = (value, workoutId, column, exerciseId) => {
    if (/^[\s\x00-\x1f]*[=+@-]/u.test(value)) {
      const key = `${workoutId}\0${column}\0${exerciseId ?? ''}`, previous = adjustedText.get(key) ?? new Set()
      if (!previous.has(value)) report.adjustments.push({ workoutId, ...(exerciseId ? { exerciseId } : {}), column, reason: 'spreadsheet_formula_escaped', original: value })
      previous.add(value); adjustedText.set(key, previous)
      if (!escapedText.has(value)) escapedText.set(value, "'" + value)
      return escapedText.get(value)
    }
    return value
  }
  for (const candidate of candidates) {
    const { workout, date, duration, rows } = candidate
    const title = candidate.title
    if (usedDates.has(date)) report.errors.push({ reason: 'workout_timestamp_collision', workoutIds: [usedDates.get(date), workout.id] })
    usedDates.set(date, workout.id)
    const setOrders = new Map()
    for (const row of rows) {
      const number = (setOrders.get(row.exercise.id) ?? 0) + 1; setOrders.set(row.exercise.id, number)
      csvRows.push([date, safeText(title, workout.id, 'Workout Name'), duration, targetNames.get(row.key) ?? '', String(number), row.weight, row.reps, row.distance, row.seconds,
        safeText(text(row.exercise.client_note), workout.id, 'Notes', row.exercise.id), safeText(text(workout.notes), workout.id, 'Workout Notes'), row.rpe])
      report.included.push({ row: csvRows.length + 1, workoutId: workout.id, exerciseId: row.exercise.id, setId: row.set.id, exerciseKey: row.key })
    }
  }
  const cell = value => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
  // Measure repeated cells once before constructing CSV. A long workout note
  // repeated over many sets cannot allocate an oversized output string.
  const measured = new Map()
  let characters = 0, codepoints = 0, utf8Bytes = 0
  for (const row of [headers, ...csvRows]) {
    characters += row.length; codepoints += row.length; utf8Bytes += row.length // commas + final newline
    for (const value of row) {
      if (!measured.has(value)) {
        let points = 0, bytes = 0, quotes = 0
        for (const character of value) {
          const point = character.codePointAt(0)
          if (point >= 0xd800 && point <= 0xdfff) fail('В архиве есть некорректная Unicode-строка.')
          points++; bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
          if (character === '"') quotes++
        }
        const overhead = /[",\r\n]/.test(value) ? quotes + 2 : 0
        measured.set(value, { characters: value.length + overhead, codepoints: points + overhead, bytes: bytes + overhead })
      }
      const size = measured.get(value)
      characters += size.characters; codepoints += size.codepoints; utf8Bytes += size.bytes
    }
  }
  if (characters > 6000000) report.errors.push({ reason: 'character_limit', actual: characters, maximum: 6000000 })
  const sourceSets = selected.flatMap(workout => (byWorkout.get(workout.id) ?? []).flatMap(exercise => byExercise.get(exercise.id) ?? []))
  report.counts = { sourceWorkouts: selected.length, sourceSets: sourceSets.length, includedWorkouts: candidates.length, includedSets: csvRows.length, excludedSets: sourceSets.length - csvRows.length, excludedRecords: report.excluded.length, newExercises: newExercises.size, characters, unicodeCodepoints: codepoints, characterMeasure: 'UTF-16 code units; conservative limit for non-BMP text', utf8Bytes }
  report.exerciseMapping = [...catalog.values()].map(item => ({ ...item, includedInCSV: usedKeys.has(item.key), target: targetNames.has(item.key) ? { name: targetNames.get(item.key), inHevyCatalog: mapping[item.key].inHevyCatalog === true } : null }))
  report.ready = report.errors.length === 0
  return { athletes: inventory, catalog: [...catalog.values()], workoutReview, ready: report.ready,
    csv: report.ready ? [headers, ...csvRows].map(row => row.map(cell).join(',')).join('\n') + '\n' : null, report }
}
