import { workoutHistoryRows } from './account-export-workout-view.js'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
import type { AccountDataSnapshot, ExportRecord } from './account-data-export.js'
import type { MediaObjectStorage, MediaNamespace } from './object-storage-media.js'

export interface ExportFile { name: string; bytes: Buffer }
const ROWS_PER_PART = 50_000
const TEXT_PART_LENGTH = 32_000
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value >>> 0
})
function crc32(bytes: Uint8Array) {
  let value = 0xffffffff
  for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255]!
  return (value ^ 0xffffffff) >>> 0
}
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

// Small, dependency-free ZIP writer. Fail before HTTP success when ZIP32's
// structural bounds would be exceeded; never wrap offsets or truncate files.
export function zipFiles(files: readonly ExportFile[]): Buffer {
  if (files.length > 65_535 || new Set(files.map(file => file.name)).size !== files.length) throw new Error('Invalid export file count')
  const contents: Buffer[] = [], directory: Buffer[] = []
  let offset = 0
  for (const file of files) {
    if (!/^[a-zA-Z0-9._/[\]-]+$/.test(file.name) || file.name.startsWith('/') || file.name.split('/').includes('..')) throw new Error('Invalid archive path')
    const name = Buffer.from(file.name), compressed = deflateRawSync(file.bytes), crc = crc32(file.bytes)
    if (name.length > 65_535 || file.bytes.length > 0xffffffff || offset + compressed.length + name.length + 30 > 0xffffffff) throw new Error('Export exceeds ZIP32 bounds')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(8, 8); local.writeUInt16LE(33, 12); local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(file.bytes.length, 22); local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(33, 14)
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(file.bytes.length, 24)
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42)
    contents.push(local, name, compressed); directory.push(central, name)
    offset += local.length + name.length + compressed.length
  }
  const centralSize = directory.reduce((sum, item) => sum + item.length, 0)
  if (offset + centralSize > 0xffffffff) throw new Error('Export directory exceeds ZIP32 bounds')
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...contents, ...directory, end])
}

function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return value.toString()
  if (typeof value === 'object') return JSON.stringify(value)
  throw new Error('Unsupported export value')
}
function columns(rows: readonly ExportRecord[]) {
  return [...new Set(rows.flatMap(row => Object.keys(row)))].sort()
}
export function exportCsv(rows: readonly ExportRecord[]): Buffer {
  const keys = columns(rows)
  const cell = (value: unknown) => {
    let result = text(value)
    // Decimal numbers, including a negative goal delta, are data. Other
    // formula-like strings remain literal; originals are preserved in JSON.
    let start = 0
    while (start < result.length && (result.charCodeAt(start) <= 32 || /\s/.test(result[start]!))) start++
    if (!/^-?\d+(?:\.\d+)?$/.test(result) && /^[=+@-]/.test(result.slice(start))) result = "'" + result
    return '"' + result.replaceAll('"', '""') + '"'
  }
  return Buffer.from('\ufeff' + [keys.map(cell).join(','), ...rows.map(row => keys.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n')
}
function xml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
function excelText(value: string) {
  return xml(value.replace(/_x[0-9a-f]{4}_/gi, match => '_x005F_' + match.slice(1))
    .split('').map(char => {
      const code = char.charCodeAt(0)
      return code < 32 && code !== 9 && code !== 10 && code !== 13
        ? `_x${code.toString(16).padStart(4, '0')}_` : char
    }).join(''))
}
function letters(index: number) {
  let result = ''
  do { result = String.fromCharCode(65 + index % 26) + result; index = Math.floor(index / 26) - 1 } while (index >= 0)
  return result
}
function chunks(value: string) {
  const result: string[] = []
  for (let start = 0; start < value.length;) {
    let end = Math.min(value.length, start + TEXT_PART_LENGTH)
    if (end < value.length && /[\ud800-\udbff]/.test(value[end - 1]!)) end--
    result.push(value.slice(start, end)); start = end
  }
  return result.length ? result : ['']
}
const numericField = /^(?:(?:plan|fact)_(?:weight_kg|reps|duration_min|duration_sec|distance_km|rpe)|(?:weight_kg|chest_cm|waist_cm|hip_cm|height_cm|age_years|value|target_value|range_min|range_max|baseline_value|secondary_target_value|position|sessions_total|sessions_used|sessions_remaining|price_cents|paid_cents|due_cents|amount_cents|sessionsTotal|sessionsUsed|sessionsRemaining|openingUsedSessions|priceCents|paidCents|dueCents|amountCents))$/

export function exportWorkbook(sheets: readonly { name: string; rows: readonly ExportRecord[] }[]): Buffer {
  const files: ExportFile[] = []
  const sheetNames: string[] = []
  for (const [sheetIndex, sheet] of sheets.entries()) {
    const baseKeys = columns(sheet.rows)
    const keys = baseKeys.flatMap(key => {
      const count = Math.max(1, ...sheet.rows.map(row => chunks(text(row[key])).length))
      return Array.from({ length: count }, (_, part) => ({ key, part, title: part ? `${key}__part${part + 1}` : key }))
    })
    if (keys.length > 16_384 || sheet.rows.length > 1_048_575) throw new Error('Excel sheet bounds exceeded')
    sheetNames.push(`${sheetIndex + 1}_${sheet.name}`.slice(0, 31))
    const cell = (value: unknown, key: string, address: string, header = false) => {
      if (value === null || value === undefined) return ''
      const s = text(value)
      // Excel stores only 15 significant decimal digits; longer values/IDs
      // stay text instead of silently rounding them.
      const numeric = !header && numericField.test(key) && /^-?\d+(?:\.\d+)?$/.test(s) && s.replace(/[^0-9]/g, '').length <= 15
      return numeric ? `<c r="${address}"><v>${s}</v></c>`
        : `<c r="${address}" t="inlineStr"${header ? ' s="1"' : ''}><is><t xml:space="preserve">${excelText(s)}</t></is></c>`
    }
    const rows = [`<row r="1">${keys.map((key, index) => cell(key.title, '', `${letters(index)}1`, true)).join('')}</row>`]
    for (const [rowIndex, row] of sheet.rows.entries()) rows.push(`<row r="${rowIndex + 2}">${keys.map((key, col) => {
      const value = row[key.key]
      return cell(value == null ? null : chunks(text(value))[key.part], key.part ? '' : key.key, `${letters(col)}${rowIndex + 2}`)
    }).join('')}</row>`)
    files.push({ name: `xl/worksheets/sheet${sheetIndex + 1}.xml`, bytes: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultColWidth="22"/><sheetData>${rows.join('')}</sheetData>${keys.length ? `<autoFilter ref="A1:${letters(keys.length - 1)}${sheet.rows.length + 1}"/>` : ''}</worksheet>`) })
  }
  const file = (name: string, value: string) => files.push({ name, bytes: Buffer.from(value) })
  file('[Content_Types].xml', `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`)
  file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  file('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames.map((name, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`)
  file('xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`)
  file('xl/styles.xml', '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
  return zipFiles(files)
}

// A direct workbook is an additional presentation of the same authorized
// snapshot. It does not read media or change the complete archive format.
export function buildAccountWorkbook(snapshot: AccountDataSnapshot): Buffer {
  for (const [name, count] of Object.entries(snapshot.counts)) {
    if (snapshot.datasets[name]?.length !== count) throw new Error('Workbook counts mismatch')
  }
  const sheets: Array<{ name: string; rows: ExportRecord[] }> = [{ name: 'О файле', rows: [
    { parameter: 'Срез данных', value: snapshot.exportedAt },
    { parameter: 'Часовой пояс', value: snapshot.timezone },
    { parameter: 'Содержание', value: 'Весь доступный период. История тренировок — на следующих листах; далее исходные данные, включая цели и подцели. Большие наборы продолжаются на следующих листах без обрезания.' },
    { parameter: 'Значения', value: 'План и факт раздельно. Пустое значение не означает ноль. Вес — кг, время duration_sec — секунды, duration_min — минуты, distance_km — километры; суммы cents — копейки.' },
    { parameter: 'Точность', value: 'Числа длиннее 15 цифр сохранены текстом. Длинные тексты продолжены в колонках __part2, __part3: соединяйте без разделителя.' },
    { parameter: 'Фотографии', value: 'Исходные изображения в этот Excel не встроены. Для сохранения фотографий отдельно скачайте полный архив с фотографиями в Fit.' },
    { parameter: 'Приватность', value: snapshot.role === 'trainer' ? 'Приватные данные тренера, включая его заметки и финансы. Не пересылайте общий файл клиентам.' : 'Только данные, доступные вашей учётной записи.' },
    ...snapshot.limitations.map(value => ({ parameter: 'Ограничение', value })),
  ] }]
  const addParts = (name: string, rows: ExportRecord[]) => {
    for (let offset = 0; offset < Math.max(rows.length, 1); offset += ROWS_PER_PART) {
      sheets.push({ name: `${name}_${1 + offset / ROWS_PER_PART}`, rows: rows.slice(offset, offset + ROWS_PER_PART) })
    }
  }
  addParts('workout_history', workoutHistoryRows(snapshot))
  for (const [name, rows] of Object.entries(snapshot.datasets)) {
    if (snapshot.counts[name] !== rows.length) throw new Error('Workbook counts mismatch')
    addParts(name, rows)
  }
  return exportWorkbook(sheets)
}

export async function buildAccountArchive(snapshot: AccountDataSnapshot, media?: Pick<MediaObjectStorage, 'read'>): Promise<Buffer> {
  const files: ExportFile[] = [{ name: 'data.json', bytes: Buffer.from(JSON.stringify(snapshot)) }]
  const sheets: Array<{ name: string; rows: ExportRecord[] }> = []
  for (const [dataset, rows] of Object.entries(snapshot.datasets)) {
    if (snapshot.counts[dataset] !== rows.length) throw new Error('Archive counts mismatch')
    for (let offset = 0; offset < Math.max(rows.length, 1); offset += ROWS_PER_PART) {
      const name = `${dataset}_${1 + offset / ROWS_PER_PART}`, part = rows.slice(offset, offset + ROWS_PER_PART)
      files.push({ name: `csv/${name}.csv`, bytes: exportCsv(part) }); sheets.push({ name, rows: part })
    }
  }
  const history = workoutHistoryRows(snapshot), historySheets: typeof sheets = []
  for (let offset = 0; offset < Math.max(history.length, 1); offset += ROWS_PER_PART) {
    const name = `workout_history_${1 + offset / ROWS_PER_PART}`, rows = history.slice(offset, offset + ROWS_PER_PART)
    files.push({ name: `history/${name}.csv`, bytes: exportCsv(rows) }); historySheets.push({ name, rows })
  }
  sheets.unshift(...historySheets)
  files.push({ name: 'fit-data.xlsx', bytes: exportWorkbook(sheets) })
  const viewCounts: Record<string, number> = { workout_history: history.length }
  if (snapshot.role === 'trainer' && snapshot.clientId === null) {
    const ids = new Set<string>()
    for (const [name, rows] of Object.entries(snapshot.datasets)) for (const row of rows) {
      const id = name === 'clients' ? row.id : row.client_id ?? row.clientId
      if (typeof id === 'string') ids.add(id)
    }
    const index: ExportRecord[] = []
    for (const id of [...ids].sort()) {
      const own = snapshot.datasets.clients?.find(row => row.id === id)
      const balance = snapshot.datasets.finance_balances?.find(row => row.clientId === id)
      const name = own?.full_name ?? balance?.clientName ?? 'Историческая карточка'
      const child: AccountDataSnapshot = { ...snapshot, clientId: id, datasets: {}, counts: {} }
      const childSheets: Array<{ name: string; rows: ExportRecord[] }> = []
      for (const [dataset, rows] of Object.entries(snapshot.datasets)) {
        const filtered = rows.filter(row => (dataset === 'clients' ? row.id : row.client_id ?? row.clientId) === id)
        if (!filtered.length) continue
        child.datasets[dataset] = filtered; child.counts[dataset] = filtered.length
        for (let offset = 0; offset < filtered.length; offset += ROWS_PER_PART) {
          const part = filtered.slice(offset, offset + ROWS_PER_PART), partName = `${dataset}_${1 + offset / ROWS_PER_PART}`
          files.push({ name: `clients/${id}/csv/${partName}.csv`, bytes: exportCsv(part) })
          childSheets.push({ name: partName, rows: part })
        }
      }
      index.push({ client_id: id, name, workouts: child.counts.workouts ?? 0 })
      files.push({ name: `clients/${id}/data.json`, bytes: Buffer.from(JSON.stringify(child)) })
      const childHistory = workoutHistoryRows(child), childHistorySheets: typeof childSheets = []
      viewCounts[`clients/${id}/workout_history`] = childHistory.length
      for (let offset = 0; offset < Math.max(childHistory.length, 1); offset += ROWS_PER_PART) {
        const name = `workout_history_${1 + offset / ROWS_PER_PART}`, rows = childHistory.slice(offset, offset + ROWS_PER_PART)
        files.push({ name: `clients/${id}/history/${name}.csv`, bytes: exportCsv(rows) }); childHistorySheets.push({ name, rows })
      }
      childSheets.unshift(...childHistorySheets)
      files.push({ name: `clients/${id}/fit-data.xlsx`, bytes: exportWorkbook(childSheets) })
      files.push({ name: `clients/${id}/README.txt`, bytes: Buffer.from('Приватный архив тренера по одному клиенту. Может содержать личные заметки и финансовые комментарии. Не пересылайте целиком. Изображения находятся в общей папке media. Полный manifest находится в корне архива.') })
    }
    files.push({ name: 'clients/index.csv', bytes: exportCsv(index) })
    const actorId = snapshot.datasets.profiles?.[0]?.id
    const library = {
      workout_templates: snapshot.datasets.workout_templates ?? [],
      custom_exercises: (snapshot.datasets.custom_exercises ?? []).filter(row => typeof actorId === 'string' && (row.created_by === actorId || (!row.created_by && row.trainer_id === actorId))),
    }
    files.push({ name: 'library/data.json', bytes: Buffer.from(JSON.stringify(library)) })
  }

  const include = async (namespace: MediaNamespace, path: unknown, expectedHash: unknown, expectedSize: unknown, name: string) => {
    if (typeof path !== 'string' || typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash) || !Number.isSafeInteger(Number(expectedSize)) || !media) throw new Error('Export media metadata unavailable')
    const bytes = await media.read(namespace, path)
    if (!bytes || bytes.byteLength !== Number(expectedSize) || sha256(bytes) !== expectedHash) throw new Error('Export media integrity failed')
    files.push({ name, bytes: Buffer.from(bytes) })
  }
  for (const client of snapshot.datasets.clients ?? []) {
    if (client.profile_photo && typeof client.profile_photo === 'object') {
      const photo = client.profile_photo as ExportRecord
      await include('client-profile-media', photo.path, photo.sha256, photo.sizeBytes, `media/clients/${text(client.id)}.jpg`)
    }
  }
  for (const exercise of snapshot.datasets.custom_exercises ?? []) {
    if (exercise.image_path) await include('custom-exercise-media', exercise.image_path, exercise.image_sha256, exercise.image_size_bytes, `media/exercises/${text(exercise.id)}.jpg`)
  }
  files.push({ name: 'README.txt', bytes: Buffer.from(`Архив Fit\nСрез: ${snapshot.exportedAt}\nЧасовой пояс: ${snapshot.timezone}\nРоль: ${snapshot.role}\n\nЭто личный архив. Архив тренера содержит его приватные заметки: не пересылайте его клиентам целиком.\n\nhistory/workout_history_*.csv и первые листы Excel — история с датой, названием тренировки, упражнением и планом/фактом подхода в одной строке; пустые тренировки и упражнения тоже сохранены. Это дополнение, исходные наборы не заменены.\n\ndata.json — исходные данные с точными десятичными строками, null и идентификаторами связей.\nCSV — UTF-8 с BOM, разделитель запятая, одна строка на сущность. Формульные тексты защищены апострофом; оригиналы в JSON.\nfit-data.xlsx — лист на каждый набор/часть. Длинные тексты продолжены в соседних колонках __part2, __part3: соединяйте без разделителя. Длинные числа остаются текстом для сохранения точности.\nПустое значение не означает ноль. План plan_* и факт fact_* хранятся отдельно, confirmed_at — подтверждение. Значения duration_sec в секундах, duration_min в минутах, distance_km в км, weight_kg в кг; деньги *_cents и *Cents в копейках. Даты и время не пересчитывались.\nПри объёме более${ROWS_PER_PART} строк набор делится на части без обрезания. media содержит проверенные по SHA256 исходные личные изображения. Каталог стандартных упражнений не копируется.\nmanifest.json содержит количества и SHA256/размер каждого другого файла; сам manifest в свой список не входит.\n\n${snapshot.limitations.join('\n')}\nЭтот архив не является файлом импорта Hevy.\n`) })
  files.push({ name: 'manifest.json', bytes: Buffer.from(JSON.stringify({ format: 'fit-archive-v1', complete: true, snapshotAt: snapshot.exportedAt, role: snapshot.role, counts: snapshot.counts, viewCounts, files: files.map(file => ({ name: file.name, size: file.bytes.length, sha256: sha256(file.bytes) })) })) })
  return zipFiles(files)
}
