import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { convertFitToHevy } from './lib/fit-hevy-converter.mjs'

export async function convertFile(args) {
  const values = {}
  for (let i = 0; i < args.length; i++) {
    const key = args[i]
    if (key === '--template') { values.template = true; continue }
    if (!['--input', '--out', '--config', '--athlete'].includes(key) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Параметры: --input data.json --out новая-папка --athlete ID (--template | --config hevy-settings.json)')
    if (Object.hasOwn(values, key)) throw new Error(`Повторный параметр: ${key}`)
    values[key] = args[++i]
  }
  if (!values['--input'] || !values['--out'] || !values['--athlete'] || Boolean(values.template) === Boolean(values['--config'])) throw new Error('Укажите --input, --out, --athlete и ровно один режим: --template или --config.')
  const sourceBytes = await readFile(resolve(values['--input']))
  let snapshot
  try { snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(sourceBytes)) }
  catch { throw new Error('Нужен корректный файл data.json в UTF-8 из полного архива Fit.') }
  const config = values.template ? { timezone: snapshot.timezone } : JSON.parse(await readFile(resolve(values['--config']), 'utf8'))
  const result = convertFitToHevy(snapshot, { ...config, athleteId: values['--athlete'] })
  result.report.sourceFile = { bytes: sourceBytes.length, sha256: createHash('sha256').update(sourceBytes).digest('hex') }
  if (result.ready) result.report.output = { filename: 'fit-hevy.csv', bytes: Buffer.byteLength(result.csv), sha256: createHash('sha256').update(result.csv).digest('hex') }
  const destination = resolve(values['--out'])
  // A new directory prevents overwriting an original archive or old conversion.
  await mkdir(destination)
  if (values.template) {
    const template = { timezone: snapshot.timezone, distanceUnit: '', mappingConfirmed: false, allowSubset: false,
      mapping: Object.fromEntries(result.catalog.map(item => [item.key, { name: '', inHevyCatalog: false, fitName: item.name, kind: item.kind }])), workoutOverrides: {} }
    await writeFile(join(destination, 'hevy-settings.json'), JSON.stringify(template, null, 2) + '\n', { flag: 'wx' })
  }
  await writeFile(join(destination, 'fit-hevy-report.json'), JSON.stringify(result.report, null, 2) + '\n', { flag: 'wx' })
  if (result.ready) await writeFile(join(destination, 'fit-hevy.csv'), result.csv, { flag: 'wx' })
  return { ready: result.ready, template: Boolean(values.template), counts: result.report.counts, output: destination }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await convertFile(process.argv.slice(2))
    console.log(JSON.stringify(result))
    if (!result.template && !result.ready) process.exitCode = 2
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
