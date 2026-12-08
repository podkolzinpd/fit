import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Blob as NodeBlob } from 'node:buffer'
import { createHash, webcrypto } from 'node:crypto'
import { HevyExportForm } from './HevyExportForm'

const read = vi.hoisted(() => vi.fn())
vi.mock('../../data/repositories/account-export.repository', () => ({ accountExportRepository: { readSnapshot: read } }))
const athlete = '11111111-1111-4111-8111-111111111111', workout = '22222222-2222-4222-8222-222222222222', exercise = '33333333-3333-4333-8333-333333333333'
function snapshot() {
  return { format: 'fit-account-data-v1', role: 'client', exportedAt: '2026-12-08T10:00:00Z', timezone: 'Europe/Moscow', clientId: null, limitations: [],
    datasets: {
      clients: [{ id: athlete, full_name: 'Тестовый спортсмен' }],
      workouts: [{ id: workout, client_id: athlete, status: 'done', title: 'Тестовая тренировка', workout_date: '2026-12-01', start_time: '10:00:00' as string | null, actual_duration_sec: '1800' as string | null, notes: 'Русская заметка, с запятой' }],
      workout_exercises: [{ id: exercise, workout_id: workout, client_id: athlete, position: '0', exercise_name: 'Жим штанги', exercise_source: 'system', exercise_ref: 'bench', input_kind: 'strength', client_note: 'Проверка "кавычек"' }],
      workout_sets: [
        { id: 'set-1', workout_exercise_id: exercise, client_id: athlete, position: '0', confirmed_at: '2026-12-01T10:00:00Z', fact_weight_kg: '20.25', fact_reps: '10', fact_rpe: '7.5' },
        { id: 'set-2', workout_exercise_id: exercise, client_id: athlete, position: '1', confirmed_at: '2026-12-01T10:01:00Z', fact_weight_kg: '0', fact_reps: '12', fact_rpe: null },
      ],
      trainer_finance_payments: [] as Array<{ amount_cents: string; note: string }>,
    }, counts: { clients: 1, workouts: 1, workout_exercises: 1, workout_sets: 2, trainer_finance_payments: 0 } }
}
function envelope(value = snapshot()) {
  const json = JSON.stringify(value)
  return { snapshot: value, sourceFile: { bytes: Buffer.byteLength(json), sha256: createHash('sha256').update(json).digest('hex') } }
}
const blobs: NodeBlob[] = [], create = vi.fn((blob: NodeBlob) => { blobs.push(blob); return 'blob:hevy-' + blobs.length }), revoke = vi.fn(), click = vi.fn()
beforeEach(() => {
  vi.clearAllMocks(); blobs.length = 0; read.mockResolvedValue(envelope())
  vi.stubGlobal('Blob', NodeBlob); vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click)
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
function setup(role: 'client' | 'trainer' = 'client') {
  return render(<HevyExportForm role={role} clients={[{ id: athlete, name: 'Тестовый спортсмен', archived: false, historical: false }]} clientsPending={false} clientsFailed={false} />)
}
async function load(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Подготовить CSV для Hevy' }))
  await screen.findByRole('checkbox', { name: /^Проверил названия и килограммы/ })
}
async function download(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox', { name: /^Проверил названия и килограммы/ }))
  await user.click(screen.getByRole('button', { name: 'Скачать CSV для Hevy' }))
  await screen.findByRole('link', { name: 'Скачать CSV ещё раз' })
}
describe('direct single CSV without archive extraction', () => {
  it('creates exactly the selected recorded facts, source checksum and optional report without saving JSON/ZIP first', async () => {
    setup(); const user = userEvent.setup(); await load(user)
    expect(read).toHaveBeenCalledExactlyOnceWith(undefined)
    expect(screen.getByRole('button', { name: 'Скачать CSV для Hevy' })).toBeDisabled()
    await download(user)
    expect(click).toHaveBeenCalledTimes(1); expect(blobs).toHaveLength(2)
    const csv = await blobs[0]!.text(), report = await blobs[1]!.text()
    expect(csv).toContain('Жим штанги'); expect(csv).toContain('20.25,10'); expect(csv).toContain(',0,12,'); expect(csv).toContain('7.5')
    expect(csv).toContain('"Проверка ""кавычек"""'); expect(report).toContain(createHash('sha256').update(csv).digest('hex'))
    expect(report).toContain(envelope().sourceFile.sha256)
    expect(screen.getByRole('link', { name: 'Скачать CSV ещё раз' })).toHaveAttribute('download', 'fit-hevy.csv')
    expect(screen.getByText('Переносимая часть: 1 тренировка, 2 подхода. Исключено подходов: 0.')).toBeInTheDocument()
  })
  it('requires one trainer card and excludes private finance from CSV/report', async () => {
    const data = snapshot(); data.role = 'trainer'; data.datasets.trainer_finance_payments.push({ amount_cents: '99999', note: 'PRIVATE-FINANCE' }); data.counts.trainer_finance_payments = 1
    read.mockResolvedValue(envelope(data)); setup('trainer'); const user = userEvent.setup()
    expect(screen.getByRole('button', { name: 'Подготовить CSV для Hevy' })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Клиент для Hevy'), athlete); await load(user); await download(user)
    expect(read).toHaveBeenCalledExactlyOnceWith(athlete)
    expect(await blobs[0]!.text()).not.toMatch(/PRIVATE-FINANCE|99999/)
    expect(await blobs[1]!.text()).not.toMatch(/PRIVATE-FINANCE|99999/)
  })
  it('invalidates CSV and confirmation immediately when exercise mapping changes', async () => {
    setup(); const user = userEvent.setup(); await load(user); await download(user)
    await user.click(screen.getByText(/Проверить названия упражнений/))
    await user.type(screen.getByLabelText('Название в Hevy для «Жим штанги»'), ' updated')
    expect(revoke).toHaveBeenCalledWith('blob:hevy-1'); expect(revoke).toHaveBeenCalledWith('blob:hevy-2')
    expect(screen.queryByRole('link', { name: 'Скачать CSV ещё раз' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Проверил названия и килограммы/ })).not.toBeChecked()
  })
  it('blocks missing time, then logs an explicitly chosen import-only value without modifying the source', async () => {
    const data = snapshot(); data.datasets.workouts[0]!.start_time = null; read.mockResolvedValue(envelope(data))
    setup(); const user = userEvent.setup(); await load(user)
    await user.click(screen.getByRole('checkbox', { name: /^Проверил названия и килограммы/ })); await user.click(screen.getByRole('button', { name: 'Скачать CSV для Hevy' }))
    await screen.findByText(/Часть записанного результата исключена/)
    expect(click).not.toHaveBeenCalled(); expect(screen.queryByRole('link', { name: 'Скачать CSV ещё раз' })).not.toBeInTheDocument()
    await user.click(screen.getByText('Даты, время и единицы'))
    await user.type(screen.getByLabelText('Время только для записей без времени'), '10:30:00'); await download(user)
    expect(await blobs[blobs.length - 1]!.text()).toContain('explicit_batch_import_time_for_missing')
    expect(data.datasets.workouts[0]!.start_time).toBeNull()
  })
  it('does not make a late response from a closed form downloadable', async () => {
    let finish!: (value: ReturnType<typeof envelope>) => void
    read.mockReturnValue(new Promise<ReturnType<typeof envelope>>(resolve => { finish = resolve }))
    const view = setup(); await userEvent.click(screen.getByRole('button', { name: 'Подготовить CSV для Hevy' })); view.unmount()
    await act(async () => { finish(envelope()); await Promise.resolve() })
    await waitFor(() => expect(create).not.toHaveBeenCalled()); expect(click).not.toHaveBeenCalled()
  })
  it('rejects another trainer card instead of combining its history', async () => {
    const data = snapshot(); data.role = 'trainer'
    const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    data.datasets.workouts[0]!.client_id = other; data.datasets.workout_exercises[0]!.client_id = other
    for (const set of data.datasets.workout_sets) set.client_id = other
    read.mockResolvedValue(envelope(data)); setup('trainer'); const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Клиент для Hevy'), athlete)
    await user.click(screen.getByRole('button', { name: 'Подготовить CSV для Hevy' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('не соответствует выбранной карточке')
    expect(click).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled()
  })
  it('refuses a response for a different account role', async () => {
    const data = snapshot(); data.role = 'trainer'; read.mockResolvedValue(envelope(data))
    setup(); await userEvent.click(screen.getByRole('button', { name: 'Подготовить CSV для Hevy' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Учётная запись изменилась')
    expect(click).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled()
  })
})
