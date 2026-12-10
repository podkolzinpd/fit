export interface HevyMapping { name: string; inHevyCatalog: boolean }
export interface HevyOptions {
  athleteId?: string; timezone?: string; distanceUnit?: '' | 'm' | 'km'
  missingTime?: string; missingDurationSeconds?: string
  mapping?: Record<string, HevyMapping>; mappingConfirmed?: boolean; allowSubset?: boolean
  workoutOverrides?: Record<string, { date?: string; time?: string; durationSeconds?: string; title?: string }>
}
export interface HevyAthlete { id: string; name: string; workouts: number }
export interface HevyExercise { key: string; name: string; kind: string }
export interface HevyWorkoutReview { id: string; title: string; date: string; time: string; durationSeconds: string; dateConflict: boolean }
export interface HevyReport extends Record<string, unknown> {
  athleteId: string; compatibilityVerified: false; ready: boolean
  counts: { sourceWorkouts: number; sourceSets: number; includedWorkouts: number; includedSets: number; excludedSets: number; excludedRecords: number; newExercises: number; characters: number; utf8Bytes: number }
  errors: Array<{ reason: string } & Record<string, unknown>>
  excluded: Array<{ reason: string; requiresReview: boolean; workoutId: string } & Record<string, unknown>>
  sourceFile?: { bytes: number; sha256: string }
  output?: { filename: string; bytes: number; sha256: string }
}
export function convertFitToHevy(snapshot: unknown, options?: HevyOptions): {
  athletes: HevyAthlete[]; catalog: HevyExercise[]; workoutReview: HevyWorkoutReview[]
  ready: boolean; csv: string | null; report: HevyReport | null
}
