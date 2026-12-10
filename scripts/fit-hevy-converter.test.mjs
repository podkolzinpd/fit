import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { convertFitToHevy } from './lib/fit-hevy-converter.mjs'
import { renderHevyConverter } from './build-hevy-converter.mjs'
import { convertFile } from './convert-fit-to-hevy.mjs'

const fixture = JSON.parse(await readFile(new URL('../e2e/fixtures/hevy-snapshot.json', import.meta.url), 'utf8'))
const athleteId = fixture.datasets.workouts[0].client_id
const source = () => structuredClone(fixture)
const recount = snapshot => { snapshot.counts = Object.fromEntries(Object.entries(snapshot.datasets).map(([name, rows]) => [name, rows.length])); return snapshot }
function settings(snapshot) {
  const preview = convertFitToHevy(snapshot, { athleteId, timezone: 'Europe/Moscow' })
  const names = { 'Жим штанги': 'Bench Press (Barbell)', 'Подъём гантелей': 'Bicep Curl (Dumbbell)', 'Планка': 'Plank' }
  return { athleteId, timezone: 'Europe/Moscow', mappingConfirmed: true, mapping: Object.fromEntries(preview.catalog.map(item => [item.key, { name: names[item.name] ?? item.name, inHevyCatalog: true }])) }
}
const hasError = (result, code) => result.report.errors.some(error => error.reason === code)
test('one athlete, all five actual sets, zero/null/decimal/text precision and no source mutation', () => {
  const snapshot = source(), before = JSON.stringify(snapshot), result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.ready, true); assert.equal(result.report.compatibilityVerified, false)
  assert.equal(result.report.counts.includedWorkouts, 2); assert.equal(result.report.counts.includedSets, 5)
  assert.match(result.csv, /^Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n/)
  assert.match(result.csv, /,Bench Press \(Barbell\),1,20\.25,10,,,"Тест, запятая"/)
  assert.match(result.csv, /,Bench Press \(Barbell\),2,0,12,,,/)
  assert.match(result.csv, /,Plank,1,,,,45,,/); assert.match(result.csv, /,Plank,2,,,,60,,/)
  assert.match(result.csv, /Тест ""кавычек"" и русского текста/)
  assert.doesNotMatch(result.csv + JSON.stringify(result.report), /PRIVATE-|99999|plan_weight_kg/)
  assert.equal(JSON.stringify(snapshot), before)
  assert.equal(result.report.counts.characters, result.csv.length)
  assert.equal(result.report.counts.utf8Bytes, Buffer.byteLength(result.csv))
})
test('trainer roster is inventory only; report and CSV stay scoped to the explicit client', () => {
  const snapshot = source()
  assert.equal(convertFitToHevy(snapshot).athletes.length, 2)
  assert.equal(convertFitToHevy(snapshot).report, null)
  assert.throws(() => convertFitToHevy(snapshot, { athleteId: 'unknown' }), /одну карточку/)
  const config = { ...settings(snapshot), athleteId: fixture.datasets.workouts[2].client_id }
  const preview = convertFitToHevy(snapshot, config)
  config.mapping = Object.fromEntries(preview.catalog.map(item => [item.key, { name: 'Other exercise', inHevyCatalog: true }]))
  const result = convertFitToHevy(snapshot, config)
  assert.equal(result.report.counts.includedSets, 1)
  assert.doesNotMatch(result.csv + JSON.stringify(result.report), /FIT TEST|Жим|Планка|s1|s2/)
})
test('planned, deleted, unconfirmed and plan-only rows never become completed facts', () => {
  const snapshot = source(), rows = snapshot.datasets
  rows.workouts.push({ ...rows.workouts[0], id: 'planned', status: 'planned' }, { ...rows.workouts[0], id: 'deleted', deleted_at: '2026-12-01T10:00:00Z' })
  rows.workout_sets.push({ id: 'not-confirmed', workout_exercise_id: 'e1', position: '5', fact_reps: '3', plan_reps: '99' }, { id: 'only-plan', workout_exercise_id: 'e1', position: '6', confirmed_at: '2026-12-01T10:00:00Z', plan_reps: '99' })
  recount(snapshot)
  const config = settings(snapshot), result = convertFitToHevy(snapshot, config)
  assert.equal(result.csv, null); assert.ok(hasError(result, 'excluded_facts_require_review'))
  const subset = convertFitToHevy(snapshot, { ...config, allowSubset: true })
  assert.equal(subset.report.counts.includedSets, 5)
  assert.doesNotMatch(subset.csv, /,99,|,3,/)
  for (const reason of ['not_completed', 'deleted_workout', 'not_confirmed', 'missing_primary_fact']) assert.ok(subset.report.excluded.some(row => row.reason === reason))
})
test('never invents midnight or duration; explicit import metadata overrides are reported', () => {
  const snapshot = source()
  snapshot.datasets.workouts[0].start_time = null; snapshot.datasets.workouts[0].actual_duration_sec = null
  const config = settings(snapshot), rejected = convertFitToHevy(snapshot, config)
  assert.equal(rejected.csv, null)
  assert.ok(rejected.workoutReview.some(row => row.id === 'w1' && row.time === '' && row.durationSeconds === ''))
  const completed = convertFitToHevy(snapshot, { ...config, workoutOverrides: { w1: { time: '10:00', durationSeconds: '1800' } } })
  assert.equal(completed.ready, true)
  assert.match(completed.csv, /2026-12-01 10:00:00,FIT TEST 1,30m/)
  assert.ok(completed.report.adjustments.some(row => row.reason === 'explicit_import_metadata_override'))
  assert.equal(snapshot.datasets.workouts[0].start_time, null)
})
test('timezone conversion preserves LocalDate and detects a different day instead of silently shifting', () => {
  const snapshot = source(), workout = snapshot.datasets.workouts[0]
  workout.start_time = null; workout.started_at = '2026-11-30T22:30:00Z'
  const config = settings(snapshot)
  assert.match(convertFitToHevy(snapshot, config).csv, /2026-12-01 01:30:00/)
  const wrongZone = convertFitToHevy(snapshot, { ...config, timezone: 'UTC' })
  assert.equal(wrongZone.csv, null); assert.ok(wrongZone.report.excluded.some(row => row.reason === 'timezone_date_conflict'))
})
test('batch metadata is opt-in, applies only to missing fields and records every substitution', () => {
  const snapshot = source(); snapshot.datasets.workouts[0].start_time = null; snapshot.datasets.workouts[0].actual_duration_sec = null
  const result = convertFitToHevy(snapshot, { ...settings(snapshot), missingTime: '12:30', missingDurationSeconds: '2400' })
  assert.equal(result.ready, true); assert.match(result.csv, /2026-12-01 12:30:00,FIT TEST 1,40m/)
  assert.match(result.csv, /2026-12-02 11:15:00,FIT TEST 2,15m/)
  assert.equal(result.report.adjustments.filter(row => row.reason.startsWith('explicit_batch_')).length, 2)
  assert.equal(snapshot.datasets.workouts[0].start_time, null)
})
test('same timestamps do not silently merge different workout identities', () => {
  const snapshot = source(), first = snapshot.datasets.workouts[0], second = snapshot.datasets.workouts[1]
  second.workout_date = first.workout_date; second.start_time = first.start_time
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(hasError(result, 'workout_timestamp_collision'))
})
test('keeps huge numeric strings intact and refuses rounded numeric JSON input', () => {
  const snapshot = source(); snapshot.datasets.workout_sets[0].fact_weight_kg = '1234567890123456.7890123456789'
  assert.match(convertFitToHevy(snapshot, settings(snapshot)).csv, /1234567890123456\.7890123456789/)
  snapshot.datasets.workout_sets[0].fact_weight_kg = 12345678901234567
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(result.report.excluded.some(row => row.reason === 'invalid_numeric_fact'))
})
test('duration facts use exact arithmetic and conflicting fields are reported', () => {
  const snapshot = source(), set = snapshot.datasets.workout_sets[3]
  set.fact_duration_sec = '90.000'; set.fact_duration_min = '1.500'
  assert.match(convertFitToHevy(snapshot, settings(snapshot)).csv, /,Plank,1,,,,90\.000,,/)
  set.fact_duration_min = '2'
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(result.report.excluded.some(row => row.reason === 'conflicting_duration_facts'))
})
test('distance requires an explicit target unit and converts km to metres without floating point loss', () => {
  const snapshot = source(); snapshot.datasets.workout_sets[3].fact_distance_km = '1.234567890123456789'
  const rejected = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(rejected.csv, null); assert.ok(rejected.report.excluded.some(row => row.reason === 'distance_unit_requires_review'))
  const metres = convertFitToHevy(snapshot, { ...settings(snapshot), distanceUnit: 'm' })
  assert.equal(metres.ready, true); assert.match(metres.csv, /,1234\.567890123456789,45,/)
})
test('exercise identity is explicit; same visible name with a different source is not guessed', () => {
  const snapshot = source(); snapshot.datasets.workout_exercises[1].exercise_name = 'Жим штанги'
  const config = settings(snapshot), keys = Object.keys(config.mapping)
  assert.equal(keys.length, 3); delete config.mapping[keys[0]]
  const rejected = convertFitToHevy(snapshot, config)
  assert.equal(rejected.csv, null); assert.ok(hasError(rejected, 'exercise_mapping_required'))
  assert.ok(hasError(convertFitToHevy(snapshot, { ...settings(snapshot), mappingConfirmed: false }), 'mapping_confirmation_required'))
})
test('spreadsheet formula protection is explicit and never alters recorded facts', () => {
  const snapshot = source(); snapshot.datasets.workouts[0].notes = '\t=1+1'; snapshot.datasets.workouts[0].title = '+unsafe'
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.ready, true); assert.match(result.csv, /'\+unsafe/); assert.match(result.csv, /'\t=1\+1/)
  assert.equal(result.report.adjustments.filter(row => row.reason === 'spreadsheet_formula_escaped').length, 2)
  const config = settings(snapshot); config.mapping[Object.keys(config.mapping)[0]].name = '=unsafe'
  assert.equal(convertFitToHevy(snapshot, config).csv, null)
})
test('counts and cross-client/hierarchy corruption fail before any file is returned', () => {
  const snapshot = source(); snapshot.counts.workouts++
  assert.throws(() => convertFitToHevy(snapshot), /Неполный/)
  const corrupt = source(); corrupt.datasets.workout_sets[0].client_id = 'another-client'
  assert.throws(() => convertFitToHevy(corrupt), /связь подхода/)
  corrupt.datasets.workout_sets[0].client_id = undefined; corrupt.datasets.workout_sets[0].workout_exercise_id = 'missing'
  assert.throws(() => convertFitToHevy(corrupt), /связь подхода/)
})
test('3001 workouts are rejected as a whole; no first100 or first3000 truncation', () => {
  const snapshot = source(), w = snapshot.datasets.workouts[0], e = snapshot.datasets.workout_exercises[0], s = snapshot.datasets.workout_sets[0]
  snapshot.datasets.workouts = []; snapshot.datasets.workout_exercises = []; snapshot.datasets.workout_sets = []
  for (let n = 0; n < 3001; n++) {
    snapshot.datasets.workouts.push({ ...w, id: `w${n}`, workout_date: new Date(Date.UTC(2010, 0, 1 + n)).toISOString().slice(0, 10) })
    snapshot.datasets.workout_exercises.push({ ...e, id: `e${n}`, workout_id: `w${n}` })
    snapshot.datasets.workout_sets.push({ ...s, id: `s${n}`, workout_exercise_id: `e${n}` })
  }
  recount(snapshot)
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(hasError(result, 'workout_limit')); assert.equal(result.report.counts.includedWorkouts, 3001); assert.equal(result.report.included.length, 3001)
})
test('new exercise limit uses verified target identities, not the number of source exercises', () => {
  const snapshot = source(), e = snapshot.datasets.workout_exercises[0], s = snapshot.datasets.workout_sets[0]
  snapshot.datasets.workout_exercises = []; snapshot.datasets.workout_sets = []
  for (let n = 0; n < 301; n++) {
    snapshot.datasets.workout_exercises.push({ ...e, id: `e${n}`, position: String(n), exercise_ref: `ref${n}`, exercise_name: `Exercise ${n}` })
    snapshot.datasets.workout_sets.push({ ...s, id: `s${n}`, workout_exercise_id: `e${n}` })
  }
  recount(snapshot)
  const config = settings(snapshot)
  for (const value of Object.values(config.mapping)) value.inHevyCatalog = false
  assert.ok(hasError(convertFitToHevy(snapshot, config), 'new_exercise_limit'))
  Object.values(config.mapping)[0].inHevyCatalog = true
  assert.equal(convertFitToHevy(snapshot, config).ready, true)
})
test('character limit includes notes and Cyrillic; nothing is silently cut', () => {
  const snapshot = source(); snapshot.datasets.workouts[1].notes = 'я'.repeat(3000001)
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(hasError(result, 'character_limit')); assert.ok(result.report.counts.characters > 6000000)
})
test('offline page is deterministic and CSP allows only exact inline code/style, never connections', async () => {
  const html = renderHevyConverter()
  assert.equal(html, await readFile(new URL('../public/tools/fit-to-hevy.html', import.meta.url), 'utf8'))
  for (const tag of ['script', 'style']) {
    const body = html.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))[1]
    assert.ok(html.includes(`sha256-${createHash('sha256').update(body).digest('base64')}`))
  }
  assert.match(html, /connect-src 'none'/); assert.match(html, /default-src 'none'/)
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|indexedDB|\.innerHTML/)
})
test('oversized repeated notes are measured without constructing a huge CSV or duplicating audit text', () => {
  const snapshot = source(), set = snapshot.datasets.workout_sets[0]
  snapshot.datasets.workouts = snapshot.datasets.workouts.slice(0, 1)
  snapshot.datasets.workout_exercises = snapshot.datasets.workout_exercises.slice(0, 1)
  snapshot.datasets.workout_sets = Array.from({ length: 10000 }, (_, i) => ({ ...set, id: `s${i}`, position: String(i) }))
  snapshot.datasets.workouts[0].notes = '=' + 'я'.repeat(100000)
  recount(snapshot)
  const result = convertFitToHevy(snapshot, settings(snapshot))
  assert.equal(result.csv, null); assert.ok(hasError(result, 'character_limit'))
  assert.ok(result.report.counts.characters > 1_000_000_000)
  assert.equal(result.report.adjustments.filter(row => row.reason === 'spreadsheet_formula_escaped').length, 1)
  assert.equal(result.report.included.length, 10000)
})
test('CLI creates a fresh destination, saves reports for blocked output and refuses overwrite', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fit-hevy-unit-'))
  try {
    const input = join(directory, 'data.json'), config = join(directory, 'settings.json'), output = join(directory, 'ready')
    await writeFile(input, JSON.stringify(fixture)); await writeFile(config, JSON.stringify(settings(fixture)))
    const args = ['--input', input, '--out', output, '--athlete', athleteId, '--config', config]
    assert.equal((await convertFile(args)).ready, true)
    assert.deepEqual((await readdir(output)).sort(), ['fit-hevy-report.json', 'fit-hevy.csv'])
    assert.equal(await readFile(join(output, 'fit-hevy.csv'), 'utf8'), convertFitToHevy(fixture, settings(fixture)).csv)
    const report = JSON.parse(await readFile(join(output, 'fit-hevy-report.json'), 'utf8'))
    assert.equal(report.output.sha256, createHash('sha256').update(convertFitToHevy(fixture, settings(fixture)).csv).digest('hex'))
    await assert.rejects(convertFile(args), /EEXIST/)
    await writeFile(config, '{}')
    const blocked = join(directory, 'blocked')
    assert.equal((await convertFile(['--input', input, '--out', blocked, '--athlete', athleteId, '--config', config])).ready, false)
    assert.deepEqual(await readdir(blocked), ['fit-hevy-report.json'])
    await assert.rejects(convertFile(['--input', input, '--out', output, '--athlete', athleteId, '--template', '--config', config]), /ровно один/)
    const invalid = Buffer.from(JSON.stringify(fixture)); invalid[invalid.indexOf(Buffer.from('FIT TEST 1'))] = 0xff
    await writeFile(input, invalid)
    await assert.rejects(convertFile(['--input', input, '--out', join(directory, 'invalid'), '--athlete', athleteId, '--config', config]), /UTF-8/)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
