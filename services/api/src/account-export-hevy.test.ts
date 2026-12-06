import { describe, expect, it } from 'vitest'
import { hevyReadiness } from './account-export-hevy.js'
import type { AccountDataSnapshot } from './account-data-export.js'

const source = (): AccountDataSnapshot => ({ format: 'fit-account-data-v1', role: 'trainer', clientId: null,
  exportedAt: '2026-12-06T12:00:00Z', timezone: 'Europe/Moscow', counts: {}, limitations: [], datasets: {
    workouts: [{ id: 'done', client_id: 'a', status: 'done', workout_date: '2026-12-01', started_at: null },
      { id: 'plan', client_id: 'a', status: 'planned' }, { id: 'other', client_id: 'b', status: 'done' }],
    workout_exercises: [{ id: 'exercise', workout_id: 'done', exercise_name: 'Тяга · вариант1' }],
    workout_sets: [{ id: 'zero', workout_exercise_id: 'exercise', confirmed_at: '2026-12-01T10:00:00Z', fact_reps: '0', fact_weight_kg: '1234567890123456.789', plan_reps: '10' },
      { id: 'unconfirmed', workout_exercise_id: 'exercise', confirmed_at: null, fact_reps: '10' },
      { id: 'plan-only', workout_exercise_id: 'exercise', confirmed_at: '2026-12-01T10:00:00Z', fact_reps: null, plan_reps: '12' }],
  } })
describe('honest Hevy preparation', () => {
  it('separates athletes and preserves exact facts without fabricating plans, dates or compatibility', () => {
    const snapshot = source(), before = JSON.stringify(snapshot), report = hevyReadiness(snapshot)
    expect(report.importFile).toBe(false); expect(report.compatibilityVerified).toBe(false)
    expect(report.athletes).toHaveLength(2)
    const athlete = report.athletes.find(value => value.clientId === 'a')!
    expect(athlete.candidates).toHaveLength(1)
    expect(athlete.candidates[0]).toMatchObject({ startedAt: null, workoutDate: '2026-12-01', exercises: [{ confirmedSets: [{ id: 'zero', facts: { fact_reps: '0', fact_weight_kg: '1234567890123456.789' } }], excludedSets: [{ setId: 'unconfirmed', reason: 'not_confirmed' }, { setId: 'plan-only', reason: 'no_recorded_measurement' }] }] })
    expect(JSON.stringify(athlete.candidates)).not.toContain('plan_reps')
    expect(athlete.excluded).toContainEqual({ workoutId: 'plan', reason: 'not_completed', status: 'planned' })
    expect(JSON.stringify(snapshot)).toBe(before)
    expect(report.athletes.find(value => value.clientId === 'b')!.candidates).toEqual([])
  })
  it('reports the full over-limit set rather than silently trimming it to Hevy limits', () => {
    const snapshot = source()
    snapshot.datasets.workouts = Array.from({ length: 3001 }, (_, index) => ({ ...snapshot.datasets.workouts![0], id: `w${index}` }))
    snapshot.datasets.workout_exercises = snapshot.datasets.workouts.map(workout => ({ ...snapshot.datasets.workout_exercises![0], id: `e${String(workout.id)}`, workout_id: workout.id }))
    snapshot.datasets.workout_sets = snapshot.datasets.workout_exercises.map(exercise => ({ ...snapshot.datasets.workout_sets![0], workout_exercise_id: exercise.id }))
    const report = hevyReadiness(snapshot)
    expect(report.athletes[0]!.exceedsWorkoutLimit).toBe(true)
    expect(report.athletes[0]!.candidates).toHaveLength(3001)
    expect(report.athletes[0]!.characterLimitVerified).toBe(false)
  })
})
