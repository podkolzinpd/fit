import type { AccountDataSnapshot, ExportRecord } from './account-data-export.js'

// A readable left-joined history complements, never replaces, the original
// normalized datasets. Empty workouts/exercises remain visible in the history.
export function workoutHistoryRows(snapshot: AccountDataSnapshot): ExportRecord[] {
  const exercises = new Map<unknown, ExportRecord[]>(), sets = new Map<unknown, ExportRecord[]>()
  for (const row of snapshot.datasets.workout_exercises ?? []) {
    const group = exercises.get(row.workout_id) ?? []
    group.push(row); exercises.set(row.workout_id, group)
  }
  for (const row of snapshot.datasets.workout_sets ?? []) {
    const group = sets.get(row.workout_exercise_id) ?? []
    group.push(row); sets.set(row.workout_exercise_id, group)
  }
  const names = new Map((snapshot.datasets.clients ?? []).map(row => [row.id, row.full_name]))
  const order = (value: unknown) => typeof value === 'string' ? value : ''
  const workouts = [...(snapshot.datasets.workouts ?? [])].sort((a,b) => order(a.workout_date).localeCompare(order(b.workout_date)) || order(a.start_time).localeCompare(order(b.start_time)) || order(a.id).localeCompare(order(b.id)))
  const byPosition = (a: ExportRecord, b: ExportRecord) => Number(a.position ?? 0) - Number(b.position ?? 0)
  const rows: ExportRecord[] = []
  for (const workout of workouts) {
    const related = [...(exercises.get(workout.id) ?? [])].sort(byPosition)
    for (const exercise of related.length ? related : [null]) {
      const relatedSets = exercise ? [...(sets.get(exercise.id) ?? [])].sort(byPosition) : []
      for (const set of relatedSets.length ? relatedSets : [null]) {
        rows.push({
          client_id: workout.client_id, client_name: names.get(workout.client_id) ?? null,
          workout_date: workout.workout_date, start_time: workout.start_time, end_time: workout.end_time,
          workout_title: workout.title, workout_status: workout.status, deleted_at: workout.deleted_at,
          workout_id: workout.id, workout_notes: workout.notes, training_format: workout.training_format,
          actual_duration_sec: workout.actual_duration_sec, client_comment: workout.client_comment, session_rpe: workout.session_rpe,
          exercise_id: exercise?.id ?? null, exercise_name: exercise?.exercise_name ?? null,
          exercise_position: exercise?.position ?? null, input_kind: exercise?.input_kind ?? null,
          trainer_comment: exercise?.trainer_comment ?? null, client_note: exercise?.client_note ?? null,
          block_id: exercise?.block_id ?? null, block_type: exercise?.block_type ?? null,
          set_id: set?.id ?? null, set_position: set?.position ?? null,
          plan_weight_kg: set?.plan_weight_kg ?? null, fact_weight_kg: set?.fact_weight_kg ?? null,
          plan_reps: set?.plan_reps ?? null, fact_reps: set?.fact_reps ?? null,
          plan_duration_sec: set?.plan_duration_sec ?? null, fact_duration_sec: set?.fact_duration_sec ?? null,
          plan_duration_min: set?.plan_duration_min ?? null, fact_duration_min: set?.fact_duration_min ?? null,
          plan_distance_km: set?.plan_distance_km ?? null, fact_distance_km: set?.fact_distance_km ?? null,
          plan_rpe: set?.plan_rpe ?? null, fact_rpe: set?.fact_rpe ?? null, confirmed_at: set?.confirmed_at ?? null,
        })
      }
    }
  }
  return rows
}
