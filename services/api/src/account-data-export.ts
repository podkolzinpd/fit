import { readAccountExportFinance } from './account-export-finance.js'
import { buildAccountArchive } from './account-export-archive.js'
import type { MediaObjectStorage } from './object-storage-media.js'
import type { DatabaseClient, DatabasePool } from './db/types.js'
import { withYandexActorSession, type YandexActorSessionInput } from './yandex-actor-session.js'

export type ExportRecord = Record<string, unknown>
export interface AccountDataSnapshot {
  format: 'fit-account-data-v1'
  exportedAt: string
  timezone: string
  role: 'trainer' | 'client'
  clientId: string | null
  datasets: Record<string, ExportRecord[]>
  counts: Record<string, number>
  limitations: string[]
}
export interface ExportClientOption { id: string; name: string; archived: boolean; historical: boolean }
export interface AccountDataExporter {
  clientOptions?(session: YandexActorSessionInput): Promise<ExportClientOption[]>
  snapshot(session: YandexActorSessionInput, clientId?: string): Promise<AccountDataSnapshot>
  archive?(session: YandexActorSessionInput, clientId?: string): Promise<Buffer>
}
export class AccountDataExportDeniedError extends Error {}

// Deliberate field allowlists: future account/security columns never become
// downloadable just because they were added to a table. Numeric SQL values are
// decimal strings to preserve precision (including bigint versions).
const identity = 'id trainer_id client_id created_by created_at updated_at version'
const datasets = [
  ['profiles', 'id first_name last_name timezone account_role created_at updated_at', 'id = auth.uid()', null],
  ['clients', 'id trainer_id full_name gender age_years age_updated_at height_cm goal archived_at version created_at updated_at merged_into_client_id profile_photo', 'true', 'id'],
  ['client_trainers', 'client_id trainer_id alias note version joined_at attention_snoozed_until updated_at', 'trainer_id = auth.uid()', 'client_id'],
  ['workouts', `${identity} updated_by workout_date start_time end_time status title notes started_at completed_at deleted_at client_comment session_rpe wellbeing discomfort feedback_submitted_at trainer_reaction trainer_review trainer_review_author_id trainer_reviewed_at client_question client_question_asked_at client_question_resolved_at stage_id started_by completed_by active_calories_kcal calorie_estimate_version calorie_estimate_weight_kg calorie_estimate_duration_min calorie_estimated_at origin favorite_title training_format training_format_initialized actual_duration_sec planned_date planned_start_time planned_end_time prep_seconds execution_mode paused_at paused_seconds delivery_mode`, 'true', 'client_id'],
  ['workout_exercises', `${identity} updated_by workout_id position exercise_source exercise_ref custom_exercise_id exercise_name muscle_group input_kind block_id block_type block_preset block_rounds rest_between_exercises_sec rest_between_rounds_sec rest_between_sets_sec trainer_comment client_note`, 'true', 'client_id'],
  ['workout_sets', `${identity} updated_by workout_exercise_id position plan_weight_kg plan_reps plan_duration_min plan_duration_sec plan_distance_km plan_rpe fact_weight_kg fact_reps fact_duration_min fact_duration_sec fact_distance_km fact_rpe confirmed_at fact_duration_source fact_distance_source fact_rpe_source timer_confirmed`, 'true', 'client_id'],
  ['client_goals', `${identity} title target_date status archived_at`, 'true', 'client_id'],
  ['goal_stages', `${identity} goal_id title starts_on ends_on position`, 'true', 'client_id'],
  ['goal_criteria', `${identity} goal_id metric operation target_value range_min range_max unit confirmation_status confirmed_by confirmed_at position archived_at baseline_value baseline_recorded_on baseline_progress_id secondary_target_value secondary_unit exercise_source exercise_ref exercise_name custom_exercise_id custom_metric_id custom_metric_name regularity_period regularity_mode`, 'true', 'client_id'],
  ['client_progress', `${identity} updated_by recorded_on weight_kg chest_cm waist_cm hip_cm notes deleted_at`, 'true', 'client_id'],
  ['client_custom_metrics', `${identity} name unit archived_at`, 'true', 'client_id'],
  ['client_progress_custom', `${identity} progress_id metric_id value`, 'true', 'client_id'],
  ['custom_exercises', `${identity} name muscle_group input_kind archived_at primary_muscle_detail equipment description image_path image_mime_type image_width image_height image_size_bytes image_sha256`, 'true', null],
  ['workout_templates', 'id trainer_id name notes exercises archived_at version created_at updated_at', 'trainer_id = auth.uid()', null],
  ['favorite_workouts', 'id client_id title exercises created_at version', 'client_id = auth.uid()', null],
  ['athlete_sport_profiles', 'profile_id sports bio created_at updated_at', 'profile_id = auth.uid()', null],
  ['client_training_summaries', 'id trainer_id client_id period_start period_end summary trainer_summary client_summary display_metrics generated_at version created_at updated_at', 'trainer_id = auth.uid()', 'client_id'],
  ['client_published_training_summaries', 'id source_summary_id trainer_id client_id period_start period_end summary display_metrics generated_at published_at published_by created_at updated_at', 'true', 'client_id'],
] as const

function assertUnique(rows: ExportRecord[], key: string, dataset: string) {
  if (rows.some(row => typeof row[key] !== 'string')
    || new Set(rows.map(row => row[key])).size !== rows.length) {
    throw new Error(`Export identity mismatch: ${dataset}`)
  }
}

export async function readAccountDataSnapshot(
  client: DatabaseClient, clientId?: string,
): Promise<AccountDataSnapshot> {
  const [actor] = await client.query<{ role: string; timezone: string; exported_at: string }>(
    `select account_role as role, timezone, current_timestamp::text as exported_at
      from public.profiles where id = auth.uid()`,
  )
  if (!actor || (actor.role !== 'trainer' && actor.role !== 'client')) throw new AccountDataExportDeniedError()
  if (clientId) {
    // Historical own workouts may outlive access to the current client card.
    // Both branches use the existing RLS; no owner or security-definer reader.
    const [accessible] = await client.query<{ allowed: boolean }>(
      `select exists(select 1 from public.clients where id = $1::uuid)
        or exists(select 1 from public.workouts where client_id = $1::uuid)
        or exists(select 1 from public.trainer_finance_packages where client_id = $1::uuid and trainer_id = auth.uid())
        or exists(select 1 from public.trainer_finance_sessions where client_id = $1::uuid and trainer_id = auth.uid()) as allowed`, [clientId],
    )
    if (!accessible?.allowed) throw new AccountDataExportDeniedError()
  }
  const result: AccountDataSnapshot = {
    format: 'fit-account-data-v1', exportedAt: actor.exported_at, timezone: actor.timezone,
    role: actor.role, clientId: clientId ?? null, datasets: {}, counts: {},
    limitations: ['Только данные, доступные вашей текущей учётной записи по действующим правам. Удалённые данные и неподтверждённые прежние учётные записи не восстанавливаются.'],
  }
  for (const [table, fields, ownership, clientColumn] of datasets) {
    if (table === 'favorite_workouts') {
      const [row] = await client.query<{ favorites: ExportRecord[] }>('select public.list_favorite_workouts() as favorites')
      if (!Array.isArray(row?.favorites)) throw new Error('Export favorites are incomplete')
      assertUnique(row.favorites, 'id', table)
      result.datasets[table] = row.favorites
      result.counts[table] = row.favorites.length
      continue
    }
    const rows = await client.query<{ data: ExportRecord; total: string }>(
      `select (select jsonb_object_agg(k, case when jsonb_typeof(v) = 'number'
          then to_jsonb(v #>> '{}') else v end)
        from jsonb_each(to_jsonb(record)) as field(k,v) where k = any($1::text[])) as data,
        count(*) over()::text as total
       from public.${table} record where ${ownership}
        ${clientColumn ? `and ($2::uuid is null or ${clientColumn} = $2::uuid)` : ''}
       order by ${table === 'athlete_sport_profiles' ? 'profile_id' : table === 'client_trainers' ? 'client_id' : 'id'}`,
      clientColumn ? [fields.split(' '), clientId ?? null] : [fields.split(' ')],
    )
    if (rows.length !== Number(rows[0]?.total ?? 0)) throw new Error(`Export count mismatch: ${table}`)
    const data = rows.map(row => row.data)
    assertUnique(data, table === 'athlete_sport_profiles' ? 'profile_id' : table === 'client_trainers' ? 'client_id' : 'id', table)
    result.datasets[table] = data
    result.counts[table] = data.length
  }
  // Detect incomplete joins without requiring access to the current card:
  // a former trainer can still read their own historical workouts via RLS.
  const workoutIds = new Set(result.datasets.workouts!.map(row => row.id))
  const exerciseIds = new Set(result.datasets.workout_exercises!.map(row => row.id))
  if (result.datasets.workout_exercises!.some(row => !workoutIds.has(row.workout_id))
    || result.datasets.workout_sets!.some(row => !exerciseIds.has(row.workout_exercise_id))) {
    throw new Error('Export workout hierarchy is incomplete')
  }
  const finance = await readAccountExportFinance(client, actor.role, clientId)
  for (const [name, rows] of Object.entries(finance)) {
    result.datasets[name] = rows
    result.counts[name] = rows.length
  }
  return result
}

export async function readExportClientOptions(client: DatabaseClient): Promise<ExportClientOption[]> {
  const [actor] = await client.query<{ role: string }>('select account_role as role from public.profiles where id = auth.uid()')
  if (actor?.role !== 'trainer') throw new AccountDataExportDeniedError()
  const roster = await client.query<ExportClientOption>(`select id, full_name as name, false as archived, false as historical
    from public.list_client_overviews(false)
    union all select id, full_name as name, true as archived, false as historical
    from public.list_client_overviews(true)`)
  const result = new Map(roster.map(row => [row.id, row]))
  const historical = await client.query<{ client_id: string }>(`select client_id from public.trainer_finance_packages where trainer_id = auth.uid()
    union select client_id from public.trainer_finance_sessions where trainer_id = auth.uid()`)
  for (const { client_id: id } of historical) {
    if (result.has(id)) continue
    const [row] = await client.query<{ result: ExportRecord }>('select public.list_trainer_finance_client_v2($1) as result', [id])
    if (row?.result?.clientId !== id) throw new Error('Export client history incomplete')
    result.set(id, { id, name: typeof row.result.clientName === 'string' ? row.result.clientName : 'Историческая карточка', archived: true, historical: true })
  }
  return [...result.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id))
}

export class DatabaseAccountDataExporter implements AccountDataExporter {
  constructor(private readonly pool: DatabasePool, private readonly media?: MediaObjectStorage) {}
  clientOptions(session: YandexActorSessionInput): Promise<ExportClientOption[]> {
    return withYandexActorSession(this.pool, session, readExportClientOptions, 'read-only-snapshot')
  }
  async archive(session: YandexActorSessionInput, clientId?: string): Promise<Buffer> {
    return buildAccountArchive(await this.snapshot(session, clientId), this.media)
  }
  snapshot(session: YandexActorSessionInput, clientId?: string): Promise<AccountDataSnapshot> {
    return withYandexActorSession(this.pool, session,
      client => readAccountDataSnapshot(client, clientId), 'read-only-snapshot')
  }
}
