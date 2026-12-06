import type { AccountDataSnapshot, ExportRecord } from './account-data-export.js'

// Readiness only. No Strong headings or importer compatibility are guessed.
// A real supported sample and an authorized synthetic import are still required.
export function hevyReadiness(snapshot: AccountDataSnapshot) {
  const clients = new Map<string, { clientId: string; completedWorkouts: number; candidates: ExportRecord[]; excluded: ExportRecord[]; exercises: Set<string> }>()
  const group = (id: string) => {
    let value = clients.get(id)
    if (!value) {
      value = { clientId: id, completedWorkouts: 0, candidates: [], excluded: [], exercises: new Set<string>() }
      clients.set(id, value)
    }
    return value
  }
  const exercisesByWorkout = new Map<unknown, ExportRecord[]>()
  const setsByExercise = new Map<unknown, ExportRecord[]>()
  for (const exercise of snapshot.datasets.workout_exercises ?? []) {
    const rows = exercisesByWorkout.get(exercise.workout_id) ?? []
    rows.push(exercise); exercisesByWorkout.set(exercise.workout_id, rows)
  }
  for (const set of snapshot.datasets.workout_sets ?? []) {
    const rows = setsByExercise.get(set.workout_exercise_id) ?? []
    rows.push(set); setsByExercise.set(set.workout_exercise_id, rows)
  }
  for (const workout of snapshot.datasets.workouts ?? []) {
    const clientId = typeof workout.client_id === 'string' ? workout.client_id : snapshot.clientId
    if (!clientId) throw new Error('Hevy preparation requires an explicit athlete identity')
    const athlete = group(clientId)
    if (workout.status !== 'done' || workout.deleted_at) {
      athlete.excluded.push({ workoutId: workout.id, reason: workout.deleted_at ? 'deleted' : 'not_completed', status: workout.status })
      continue
    }
    athlete.completedWorkouts++
    const exercises: ExportRecord[] = []
    for (const exercise of exercisesByWorkout.get(workout.id) ?? []) {
      const confirmed: ExportRecord[] = []
      const excludedSets: ExportRecord[] = []
      for (const set of setsByExercise.get(exercise.id) ?? []) {
        const facts = Object.fromEntries(Object.entries(set).filter(([key]) => key.startsWith('fact_')))
        const hasMeasurement = ['fact_reps', 'fact_duration_sec', 'fact_duration_min', 'fact_distance_km']
          .some(key => facts[key] !== null && facts[key] !== undefined)
        if (!set.confirmed_at || !hasMeasurement) {
          excludedSets.push({ setId: set.id, reason: !set.confirmed_at ? 'not_confirmed' : 'no_recorded_measurement' })
          continue
        }
        confirmed.push({ id: set.id, position: set.position, confirmedAt: set.confirmed_at, facts })
      }
      if (confirmed.length) athlete.exercises.add(typeof exercise.exercise_name === 'string' ? exercise.exercise_name : '')
      exercises.push({ id: exercise.id, name: exercise.exercise_name, source: exercise.exercise_source,
        reference: exercise.exercise_ref, customExerciseId: exercise.custom_exercise_id,
        position: exercise.position, blockId: exercise.block_id, blockType: exercise.block_type,
        confirmedSets: confirmed, excludedSets })
    }
    if (!exercises.some(exercise => (exercise.confirmedSets as ExportRecord[]).length)) {
      athlete.excluded.push({ workoutId: workout.id, reason: 'no_confirmed_recorded_sets' })
      continue
    }
    // Preserve original dates and decimal strings, including zero. Never fill
    // missing timestamps with midnight or turn a plan value into a fact.
    athlete.candidates.push({ id: workout.id, title: workout.title, workoutDate: workout.workout_date,
      startedAt: workout.started_at, completedAt: workout.completed_at, startTime: workout.start_time,
      endTime: workout.end_time, timezone: snapshot.timezone, notes: workout.notes, exercises })
  }
  return {
    format: 'fit-hevy-readiness-v1', importFile: false, compatibilityVerified: false,
    snapshotAt: snapshot.exportedAt,
    limits: { workoutsPerImport: 3000, newCustomExercisesPerImport: 300, charactersPerFile: 6000000, activeImports: 1 },
    athletes: [...clients.values()].map(athlete => ({ ...athlete, exercises: [...athlete.exercises].sort(),
      exceedsWorkoutLimit: athlete.candidates.length > 3000,
      exerciseNamesRequireReview: true, characterLimitVerified: false })),
    retainedOnlyInFullArchive: ['plans', 'templates', 'goals_and_subgoals', 'measurements', 'finance', 'trainer_private_notes', 'unconfirmed_sets'],
    requiredBeforeImport: ['supported_english_strong_sample', 'explicit_exercise_name_mapping', 'units_and_dates_review', 'synthetic_hevy_import_and_readback'],
    warnings: [
      'Это отчёт подготовки, а не CSV для импорта в Hevy. Совместимость не подтверждена.',
      'Переносится отдельно каждый спортсмен. Общий архив тренера нельзя импортировать в личный профиль.',
      'Hevy официально поддерживает прямой английский экспорт Strong с весами в кг; конвертированные файлы официально не поддерживаются.',
      'Один активный импорт: замена требует отменить прежний импорт и удаляет ранее импортированные им данные. Части файла не обещают добавочный импорт.',
      'Routines и связи суперсетов автоматически не импортируются. Названия упражнений требуют отдельной проверки без угадывания соответствий.',
      'Все исключённые данные остаются в полном архиве Fit. Ничего не удаляется и не пересохраняется.',
    ],
    sources: ['https://help.hevyapp.com/hc/en-us/articles/35687878672663-Importing-Strong-Data-into-Hevy'],
  }
}
