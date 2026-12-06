import { readAccountDataSnapshot, AccountDataExportDeniedError } from '../account-data-export.js'
import type { TrainerFinancePackage, TrainerFinanceClientBundle } from '../trainer-finance.js'
import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { DatabasePilotCustomExercisePhotos } from '../custom-exercise-photo.js'
import { YandexMediaObjectStorage } from '../object-storage-media.js'
import { DatabasePilotDomainWriter } from '../pilot-domain-writer.js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { DatabaseNutritionDiary, type NutritionDraft } from '../nutrition-diary.js'
import { parseCatalogFood, type NutritionCatalog } from '../nutrition-catalog.js'
import { DatabaseNutritionAutoActivator, nutritionProfileAllowed, type NutritionPilot } from '../nutrition-pilot.js'
import { inspectNutritionBindings } from '../cloudru-nutrition-bindings.js'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { runner } from 'node-pg-migrate'
import { Pool, type QueryResultRow } from 'pg'
import type { DatabaseClient } from './types.js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { hashPilotSessionToken } from '../auth/pilot-session-token.js'
import { buildApp } from '../app.js'
import { DatabasePilotFavoriteWorkouts } from '../favorite-workouts.js'
import { submitAppFeedback } from '../app-feedback-command.js'
import {
  claimAppFeedbackDeliveries,
  finalizeAppFeedbackDeliveries,
} from '../app-feedback-dispatcher-command.js'
import {
  applyAssistantAction,
  appendAssistantUserMessage,
  createAssistantConversation,
  listAssistantActions,
  listAssistantConversations,
  listAssistantMessages,
  persistAssistantResponse,
} from '../assistant-state.js'
import {
  deletePushSubscription,
  hasPushSubscription,
  readPushNotificationStatus,
  requestTestPushNotification,
  setNotificationPreference,
  upsertPushSubscription,
} from '../push-notifications-command.js'
import {
  claimPushNotifications,
  enqueueWorkoutReminders,
  finalizePushNotifications,
} from '../push-dispatcher-command.js'
import { readAccessibleClients } from '../clients.js'
import { readAccessibleConnections } from '../connections.js'
import { readAccessibleChatThreads } from '../pilot-chat.js'
import {
  claimClientInvitation,
  claimClientInvitationLink,
  createClientInvitation,
  createNewClientInvitationShare,
  leaveClientSpace,
  removeClientTrainer,
  revokeClientInvitation,
} from '../connection-commands.js'
import {
  createClientCard,
  createQuickOwnClientCard,
  createCustomExercise,
  setClientArchived,
  setCustomExerciseArchived,
  updateClientCard,
  updateClientPreferences,
  updateCustomExercise,
} from '../domain-commands.js'
import { DatabasePilotClientsReader } from '../pilot-clients-reader.js'
import { DatabaseSessionCleanup } from '../session-cleanup.js'
import { DatabasePilotConnectionsReader } from '../pilot-connections-reader.js'
import { DatabasePilotSessionIssuer } from '../pilot-session.js'
import { DatabasePilotTrainingDataReader } from '../pilot-training-data-reader.js'
import type { PlannedWorkoutDraft } from '../planned-workout-request.js'
import { DatabasePilotProgressData } from '../progress-data.js'
import { readAccessibleTrainingData, type PilotTrainingDataResponse } from '../training-data.js'
import { readClientWorkoutStats } from '../client-workout-stats.js'
import { readActiveWorkout, readWorkoutHome } from '../workout-home-reader.js'
import type { MediaObjectStorage } from '../object-storage-media.js'
import { DatabasePilotTrainerProfiles, type TrainerProfileDraft } from '../trainer-profile.js'
import { withYandexActorSession, type YandexActorSession } from '../yandex-actor-session.js'
import { DatabasePilotTrainingSummaries, type TrainingSummaryRequest } from '../training-summary.js'
import * as summaryCore from '../training-summary-core.js'
import { SUMMARY_ANALYSIS_VERSION } from '../legacy-summary/summary-contract.js'
import {
  appendLiveExercise,
  appendLiveRound,
  appendLiveSet,
  answerWorkoutQuestion,
  askWorkoutQuestion,
  cancelPlannedWorkout,
  confirmLiveSet,
  unconfirmLiveSet,
  finishLiveWorkout,
  setLiveWorkoutPause,
  mergeLiveBlockWithNext,
  recordPlannedWorkoutResult,
  removeLiveSet,
  removeLastLiveRound,
  splitLiveSuperset,
  removeLiveExercise,
  reorderLiveBlock,
  moveLiveBlock,
  rescheduleWorkout,
  replaceLiveExercise,
  saveCompletedWorkout,
  savePlannedWorkout,
  saveLiveSetDraft,
  setWorkoutReview,
  snoozeClientAttention,
  submitWorkoutFeedback,
  setWorkoutActualDuration,
  renameWorkout,
  resolveWorkoutQuestion,
  setClientWorkoutComment,
  setLiveExerciseComment,
  softDeletePlannedWorkout,
  softDeleteWorkout,
  startLiveWorkout,
  quickStartLiveWorkout,
  cancelEmptyLiveWorkout,
} from '../workout-commands.js'
import { withActorTransaction } from './actor-transaction.js'
import { getOwnAthleteSportProfile, saveOwnAthleteSportProfile } from '../athlete-sport-profile.js'
import { PgDatabasePool } from './pg-pool.js'
import {
  DatabaseStageWorkoutFixtureLoader,
  STAGE_SMOKE_PROFILE_ID,
  STAGE_TRAINER_PROFILE_SMOKE_PROFILE_ID,
  stageWorkoutFixtureIds,
} from './stage-workout-fixture.js'
import {
  DatabaseStageDatabaseReaderAccessManager,
  StageDatabaseReaderNotReadyError,
} from './stage-database-reader-access.js'
import { DatabaseStageRolloutAssignmentManager } from './stage-rollout-assignment.js'
import { DatabaseFitLimeCalendarManager, FitLimeCalendarNotReadyError } from './fit-lime-calendar-fixtures.js'
import { FIT_LIME_CALENDAR_LOGINS } from './fit-lime-calendar-plan.js'
import type { DatabasePool } from './types.js'
import {
  DatabasePilotEnroller,
  PilotEnrollmentConflictError,
} from './yandex-pilot-enrollment.js'
import {
  DatabaseYandexNativeRegistrar,
} from '../yandex-native-registration.js'
import { loadDatabaseProgramContext } from '../assistant-orchestrator/program/source.js'
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
} from '../legal-document-versions.js'
import {
  acceptLegalDocuments,
  cancelAccountDeletionRequest,
  readAccountDeletionRequest,
  readLegalAcceptance,
  requestAccountDeletion,
} from '../legal.js'
import {
  DatabaseYandexAppSessionIssuer,
  DatabaseYandexAppSessionReader,
  DatabaseYandexAppSessionRevoker,
} from '../yandex-app-session.js'
import {
  YandexAppSessionDeniedError,
  YandexAppSessionInvalidError,
  withYandexAppSessionTransaction,
} from './yandex-app-transaction.js'
import {
  PilotAccessDeniedError,
  PilotSessionInvalidError,
  withYandexPilotActorTransaction,
} from './yandex-pilot-transaction.js'

const ACTOR_ID = 'c9f75482-117d-4532-8f67-6c3d9b9f4a5e'
const OTHER_ACTOR_ID = '974f21af-f304-421f-81bd-050dbfabdd46'
const MEMBER_TRAINER_ID = '8ffdb87b-078c-42d4-b6db-af8bc60f80f2'
const OUTSIDE_TRAINER_ID = '3f520f21-0be4-4a38-bb2a-e25225e1e608'
const CLIENT_ID = 'b3942b20-52a2-4d5d-9895-b3b63cf61442'
const DOMAIN_CLIENT_ACTOR_ID = '32e33d28-312f-4a22-8789-459de8541199'
const ROOT_INVITATION_ID = '76978725-d10e-4c52-9538-b28411706d38'
const MEMBER_INVITATION_ID = '443850c1-ad40-4604-83c4-35e4111c7d88'
const EXPIRED_INVITATION_ID = '8f371423-5120-4cee-9e5e-004878bcc870'
const REVOKED_INVITATION_ID = '01587b1f-70ee-4541-b974-2e7a2b9344bb'
const CLAIMED_INVITATION_ID = 'f1ce4a50-6863-499c-afde-2e124eb11e2f'
const LIFECYCLE_CLIENT_ID = 'e94770f7-369f-4c0d-a9ad-e18466469483'
const LIFECYCLE_CLIENT_ACTOR_ID = '0237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_MERGE_CLIENT_ACTOR_ID = '1237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_CONFLICT_CLIENT_ACTOR_ID = '2237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_MERGE_CANONICAL_CLIENT_ID = '3237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_CONFLICT_CANONICAL_CLIENT_ID = '4237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_MERGE_WORKOUT_ID = '5237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_MERGE_OPERATION_ID = '6237c0bf-5dc5-46cd-ab26-951ddfb49949'
const LINK_CONFLICT_OPERATION_ID = '7237c0bf-5dc5-46cd-ab26-951ddfb49949'
const QUICK_OWN_RECOVERY_ACTOR_ID = '8237c0bf-5dc5-46cd-ab26-951ddfb49949'
const QUICK_OWN_RECOVERY_SOURCE_ID = '9237c0bf-5dc5-46cd-ab26-951ddfb49949'
const QUICK_OWN_RECOVERY_CANONICAL_ID = 'a237c0bf-5dc5-46cd-ab26-951ddfb49949'
const ROOT_CUSTOM_EXERCISE_ID = 'b27d65d0-6221-47cb-91a0-8dfcc0a2ceba'
const MEMBER_CUSTOM_EXERCISE_ID = '3127663e-4395-4100-8dd1-7b784d90917a'
const ROOT_WORKOUT_ID = '12acc6d6-7ca8-43cd-b124-b4224c917fae'
const QUICK_START_CLIENT_ID = '10a21ee8-718e-4f74-b4ed-d7bea41ac1a7'
const QUICK_START_ACTOR_ID = '20a21ee8-718e-4f74-b4ed-d7bea41ac1a7'
const QUICK_START_OPERATION_IDS = {
  trainer: '30a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
  client: '40a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
  second: '50a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
  finish: '60a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
  clientSecond: '70a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
  trainerSecond: '80a21ee8-718e-4f74-b4ed-d7bea41ac1a7',
} as const
const MEMBER_WORKOUT_ID = 'd3cff30a-7aa2-4407-b62d-0683167cf4c8'
const CLIENT_WORKOUT_ID = '6e2d8d63-7c3a-4301-b9ba-76d875210f1f'
const POST_WORKOUT_ID = 'cd691fd5-86ee-4740-838c-b37166df7e71'
const ASSISTANT_TURN_ID = 'a16c6f9e-86ee-4740-838c-b37166df7e71'
const ASSISTANT_ACTION_ID = 'ea691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_TURN_ID = 'a26c6f9e-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_ACTION_ID = 'eb691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_FORBIDDEN_TURN_ID = 'a36c6f9e-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_FORBIDDEN_ACTION_ID = 'ec691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_WORKOUT_REQUEST_ID = 'ed691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_PROGRAM_TURN_ID = 'a46c6f9e-86ee-4740-838c-b37166df7e71'
const CLIENT_ASSISTANT_PROGRAM_ACTION_ID = 'ee691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_PROGRAM_JOB_ID = 'f1691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_PROGRAM_JOB_LEASE_ID = 'f2691fd5-86ee-4740-838c-b37166df7e71'
const CLIENT_PROGRAM_JOB_OTHER_LEASE_ID = 'f3691fd5-86ee-4740-838c-b37166df7e71'
const PROGRESS_WORKOUT_EXERCISE_ID = '736e9f0c-634a-42e0-a13b-2c5b070fe5ef'
const PROGRESS_WORKOUT_SET_ID = '9a15f723-44cb-4cf1-9bcf-4659c43cc764'
const ROOT_WORKOUT_EXERCISE_ID = 'd40b742b-5d5b-41ab-91df-ed464414d034'
const ROOT_WORKOUT_SET_ID = 'ea8efab5-0530-4660-9798-79901fcddfeb'
const LIVE_OPERATION_IDS = {
  start: '8bdf6402-7530-4a28-8f45-2b127414c56a',
  startOther: 'f67041a0-baa2-45c8-9a92-2e7054f37afb',
  save: '16db9e7f-764b-454d-aa10-04370ab43149',
  staleSave: '315638e8-2052-4d13-9b3b-f4157102c9cb',
  confirm: '93c54052-ee01-409f-b782-b89231e233eb',
  finish: '609f7f16-c782-4bf3-8389-ef6b6f8ec8c5',
  outside: 'f6e49b82-ee88-46a5-8ccb-8abb00843336',
} as const
const LIVE_STRUCTURE_OPERATION_IDS = {
  appendExercise: 'd700203f-acf6-43a5-a938-107a4f4e57d5',
  appendSet: 'e40e8718-9b54-47af-9a4a-daf326d1cff4',
  clientComment: 'f447d74d-c821-46a4-bae5-a3b99864a56e',
  comment: '57b8b310-c604-46c9-8ef7-c29c772a8744',
  lastSet: 'c4c92d19-bacd-49e2-b979-cb12380f2a2e',
  outside: 'fbca8ce5-8b5f-4035-865c-cb6559566f40',
  removeSet: 'b49323e3-713d-4b3d-af04-8a6067c67c9d',
  reorder: '1b6079dc-4d73-4e4d-80f4-e3496d158d4e',
  replace: '29157073-e963-4e02-85c7-62299757d2d9',
  replaceStarted: '5da77812-96b8-4f06-9700-3dbcb47e28ae',
  staleComment: 'c05c98ae-efc3-4c10-b12b-11862c30bd48',
  start: '935d1c4f-f3bd-4d80-a76b-30dd4fe73814',
} as const
const PILOT_SUBJECT_HASH = 'b'.repeat(64)
const OUTSIDE_SUBJECT_HASH = 'c'.repeat(64)
const ENROLLMENT_SUBJECT_HASH = 'e'.repeat(64)
const APP_ACTOR_ID = '53ec8d8f-8d29-4a1d-9f40-1e00ba797da0'
const APP_SUBJECT_HASH = 'f'.repeat(64)
const LINK_ACTOR_ID = 'a6145f94-3889-47b3-8e63-b0f72df8f2ee'
const LINK_SUBJECT_HASH = '6'.repeat(64)
const OTHER_LINK_SUBJECT_HASH = '7'.repeat(64)
const BOOTSTRAP_LINK_ACTOR_ID = 'f3f04352-32ac-4a8c-86d1-46cc8e8a6b13'
const BOOTSTRAP_LINK_SUBJECT_HASH = '8'.repeat(64)
const NATIVE_TRAINER_SUBJECT_HASH = '9'.repeat(64)
const NATIVE_CLIENT_SUBJECT_HASH = '0'.repeat(64)
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface ExistingActorProfile {
  id: string
  firstName: string | null
  lastName: string | null
  timezone: string
  accountRole: 'trainer' | 'client'
  createdAt: string
  updatedAt: string
}

interface ExistingActorTrainer {
  profileId: string
  createdAt: string
  updatedAt: string
}

interface ExistingActor {
  profile: ExistingActorProfile
  trainer?: ExistingActorTrainer
}

interface YandexIdentityLink {
  profileId: string
}

interface YandexIdentityLinkStatus {
  linked: boolean
}

interface YandexAccountLinker {
  linkActor(actor: ExistingActor, subjectHash: string): Promise<YandexIdentityLink>
  readStatus(actor: ExistingActor): Promise<YandexIdentityLinkStatus>
}

type YandexAccountLinkFailure =
  | 'conflict'
  | 'forbidden'
  | 'invalid'
  | 'not_found'

class YandexAccountLinkError extends Error {
  constructor(readonly failure: YandexAccountLinkFailure) {
    super(`Yandex account link failed: ${failure}`)
    this.name = 'YandexAccountLinkError'
  }
}

interface LinkedIdentityRow extends QueryResultRow {
  profile_id: string
}

interface LinkedIdentityStatusRow extends QueryResultRow {
  linked: boolean
}

function mapYandexAccountLinkError(error: unknown): YandexAccountLinkError | undefined {
  if (typeof error !== 'object' || error === null || !('message' in error)) {
    return undefined
  }
  const message = error.message
  if (message === 'authentication_required') {
    return new YandexAccountLinkError('forbidden')
  }
  if (message === 'profile_not_found') {
    return new YandexAccountLinkError('not_found')
  }
  if (
    message === 'yandex_identity_already_linked'
    || message === 'yandex_profile_already_linked'
  ) {
    return new YandexAccountLinkError('conflict')
  }
  if (typeof message === 'string' && message.startsWith('yandex_')) {
    return new YandexAccountLinkError('invalid')
  }
  return undefined
}

async function linkYandexIdentity(
  client: DatabaseClient,
  actor: ExistingActor,
  subjectHash: string,
): Promise<YandexIdentityLink> {
  try {
    const rows = await client.query<LinkedIdentityRow>(
      `select public.bootstrap_and_link_yandex_identity(
         $1, $2, $3, $4, $5, $6, $7, $8, $9
       ) as profile_id`,
      [
        subjectHash,
        actor.profile.firstName,
        actor.profile.lastName,
        actor.profile.timezone,
        actor.profile.accountRole,
        actor.profile.createdAt,
        actor.profile.updatedAt,
        actor.trainer?.createdAt ?? null,
        actor.trainer?.updatedAt ?? null,
      ],
    )
    const profileId = rows[0]?.profile_id
    if (profileId === undefined || !UUID_PATTERN.test(profileId)) {
      throw new YandexAccountLinkError('not_found')
    }
    return { profileId }
  } catch (error) {
    throw mapYandexAccountLinkError(error) ?? error
  }
}

class FrozenIdentityLinkFixture implements YandexAccountLinker {
  constructor(private readonly pool: DatabasePool) {}

  linkActor(actor: ExistingActor, subjectHash: string): Promise<YandexIdentityLink> {
    return withActorTransaction(this.pool, actor.profile.id, (client) =>
      linkYandexIdentity(client, actor, subjectHash))
  }

  readStatus(actor: ExistingActor): Promise<YandexIdentityLinkStatus> {
    return withActorTransaction(this.pool, actor.profile.id, async (client) => {
      const rows = await client.query<LinkedIdentityStatusRow>(
        'select public.has_yandex_identity() as linked',
      )
      return { linked: rows[0]?.linked === true }
    })
  }
}

const LINK_ACTOR: ExistingActor = {
  profile: {
    id: LINK_ACTOR_ID,
    firstName: 'Link actor',
    lastName: null,
    timezone: 'Europe/Moscow',
    accountRole: 'client',
    createdAt: '2026-08-01T10:00:00.000Z',
    updatedAt: '2026-08-02T10:00:00.000Z',
  },
}
const BOOTSTRAP_LINK_ACTOR: ExistingActor = {
  profile: {
    id: BOOTSTRAP_LINK_ACTOR_ID,
    firstName: 'Bootstrap actor',
    lastName: null,
    timezone: 'Europe/Moscow',
    accountRole: 'trainer',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
  },
  trainer: {
    profileId: BOOTSTRAP_LINK_ACTOR_ID,
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-01T10:00:00.000Z',
  },
}
const RUNTIME_PASSWORD = 'fit-api-test-only'
const READER_ROLE = 'fit_ops_reader_test'
const READER_PASSWORD = 'fit-ops-reader-test-only'
const DATALENS_ROLE = 'fit_datalens'
const DATALENS_PASSWORD = 'fit-datalens-test-only'
const migrationsDirectory = fileURLToPath(
  new URL('../../db/migrations', import.meta.url),
)

interface ActorRow extends QueryResultRow {
  actor_id: string | null
}

interface ProfileRow extends QueryResultRow {
  first_name: string | null
  schedule_density?: 'comfortable' | 'compact'
}

interface EnrollmentProfileRow extends QueryResultRow {
  account_role: 'trainer' | 'client'
}

interface ClientRow extends QueryResultRow {
  id: string
}

interface SessionDigestRow extends QueryResultRow {
  token_sha256: string
}

interface InvitationSecretRow extends QueryResultRow {
  code_hash: string
  revoked_at: Date | null
}

interface CountRow extends QueryResultRow {
  count: number
}

interface AppFeedbackAuditRow extends QueryResultRow {
  account_role: string
  app_version: string
  display_mode: string
  kind: string
  message: string
  screen_path: string
  user_agent: string
  user_id: string
}

interface PushSubscriptionAuditRow extends QueryResultRow {
  auth_key: string
  endpoint: string
  p256dh: string
  user_id: string
}

interface JsonResultRow extends QueryResultRow {
  result: Record<string, unknown> | unknown[]
}

interface WorkoutAuditRow extends QueryResultRow {
  created_by: string | null
  deleted_at: Date | null
  notes: string | null
  updated_by: string | null
  version: string
}

interface WorkoutExecutionAuditRow extends QueryResultRow {
  started_by: string | null
  completed_by: string | null
}

interface ChildAuditRow extends QueryResultRow {
  updated_by: string | null
}

interface WorkoutPrivilegeRow extends QueryResultRow {
  direct_writes: boolean
  mutation_execute: boolean
  private_receipt_execute: boolean
  structure_execute: boolean
}

interface LiveSetAuditRow extends QueryResultRow {
  confirmed_at: Date | null
  fact_distance_km: string | null
  fact_duration_sec: number | null
  fact_rpe: string | null
  updated_by: string | null
  version: string
}

interface LiveOperationAuditRow extends QueryResultRow {
  count: number
  hashes_valid: boolean
}

interface LiveStructureAuditRow extends QueryResultRow {
  exercise_name: string
  input_kind: string
  position: number
  trainer_comment: string | null
  updated_by: string | null
}

interface LiveStructureReceiptRow extends QueryResultRow {
  count: number
  resource_ids_present: boolean
}

function requireLocalTestDatabaseUrl(): string {
  const value = process.env.TEST_DATABASE_URL
  if (value === undefined) throw new Error('TEST_DATABASE_URL is required')

  const url = new URL(value)
  const isLocalHost = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (!isLocalHost || url.pathname !== '/fit_actor_test') {
    throw new Error(
      'Integration tests require a local database named fit_actor_test',
    )
  }
  return value
}

async function readActor(pool: DatabasePool): Promise<string | null> {
  const connection = await pool.connect()
  try {
    const rows = await connection.query<ActorRow>(
      'select auth.uid() as actor_id',
    )
    return rows[0]?.actor_id ?? null
  } finally {
    connection.release()
  }
}

// Both real PostgreSQL transactions must observe the missing row before either
// can insert it. No sleeps or assumptions about the query scheduler are needed.
function synchronizeFirstProfileReads(pool: DatabasePool, participants: number): DatabasePool {
  let arrivals = 0
  let releaseBarrier = () => {}
  const barrier = new Promise<void>((resolve) => { releaseBarrier = resolve })
  return {
    connect: async () => {
      const connection = await pool.connect()
      return {
        query: async <Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]) => {
          // Synchronize request arrival before the shared corporate lock. Waiting
          // after SELECT FOR UPDATE would itself deadlock the serialized writers.
          if (text.includes('begin_corporate_profile_write') && arrivals < participants) {
            arrivals += 1
            if (arrivals === participants) releaseBarrier()
            await barrier
          }
          return connection.query<Row>(text, values)
        },
        release: () => connection.release(),
      }
    },
    end: () => pool.end(),
  }
}

describe.skipIf(process.env.TEST_DATABASE_URL === undefined)(
  'actor context PostgreSQL baseline',
  () => {
    let ownerPool: Pool | undefined
    let enrollmentPool: PgDatabasePool | undefined
    let runtimePool: PgDatabasePool | undefined

    it('exports complete history, archive, goals and exact decimals with real RLS in one immutable snapshot', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const athlete = randomUUID(), card = randomUUID(), foreignCard = randomUUID()
      const goal = randomUUID(), exercise = randomUUID(), set = randomUUID()
      const workoutIds = Array.from({ length: 103 }, () => randomUUID())
      await ownerPool.query("insert into public.profiles(id,account_role) values($1,'client')", [athlete])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name,archived_at) values($1,$2,$3,'Synthetic export',now()),($4,$5,null,'Foreign export',null)", [card, ACTOR_ID, athlete, foreignCard, OUTSIDE_TRAINER_ID])
      await ownerPool.query("insert into public.client_trainers(client_id,trainer_id,note) values($1,$2,'Private coach note')", [card, ACTOR_ID])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [card,ACTOR_ID,athlete])
      await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,completed_at) select id,$1,$2,$1,current_date,'done',now() from unnest($3::uuid[]) id", [ACTOR_ID,card,workoutIds])
      await ownerPool.query("insert into public.workout_exercises(id,trainer_id,client_id,workout_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind) values($1,$2,$3,$4,0,'system','synthetic','Synthetic lift','legs','strength')", [exercise,ACTOR_ID,card,workoutIds[0]])
      await ownerPool.query('insert into public.workout_sets(id,trainer_id,client_id,workout_exercise_id,position,plan_weight_kg,plan_reps,fact_weight_kg,fact_reps) values($1,$2,$3,$4,0,20.25,8,0,3)', [set,ACTOR_ID,card,exercise])
      await ownerPool.query("insert into public.client_goals(id,trainer_id,client_id,created_by,title) values($1,$2,$3,$2,'Goal')", [goal,ACTOR_ID,card])
      await ownerPool.query("insert into public.goal_stages(goal_id,trainer_id,client_id,created_by,title,starts_on,ends_on,position) select $1,$2,$3,$2,'Stage '||n,current_date,current_date+7,n from generate_series(0,1) n",[goal,ACTOR_ID,card])
      await ownerPool.query("insert into public.goal_criteria(goal_id,trainer_id,client_id,created_by,metric,operation,target_value,unit,position) select $1,$2,$3,$2,'weight','decrease_to',70.125,'кг',n from generate_series(0,1) n",[goal,ACTOR_ID,card])
      const connection = await runtimePool.connect()
      let released = false
      try {
        await connection.query('begin isolation level repeatable read read only')
        await connection.query("select set_config('request.jwt.claim.sub',$1,true)",[athlete])
        let changed = false
        const snapshot = await readAccountDataSnapshot({ query: async <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) => {
          const rows = await connection.query<Row>(sql,values)
          if (sql.includes('from public.workouts record') && !changed) {
            changed = true
            await ownerPool!.query('update public.workout_sets set fact_reps=9 where id=$1',[set])
          }
          return rows
        } }, card)
        await connection.query('commit')
        connection.release()
        released = true
        expect(changed).toBe(true)
        expect(snapshot.counts.workouts).toBe(103)
        expect(snapshot.counts.goal_stages).toBe(2)
        expect(snapshot.counts.goal_criteria).toBe(2)
        expect(snapshot.datasets.goal_criteria![0]).toMatchObject({ target_value: '70.125' })
        expect(snapshot.datasets.workout_sets![0]).toMatchObject({ plan_weight_kg: '20.25', plan_reps: '8', fact_weight_kg: '0.00', fact_reps: '3', confirmed_at: null })
        expect(snapshot.datasets.client_trainers).toEqual([])
        expect(JSON.stringify(snapshot)).not.toContain('Private coach note')
        expect(snapshot.datasets.clients!.map(row=>row.id)).toEqual([card])
        const trainer = await withActorTransaction(runtimePool, ACTOR_ID, db=>readAccountDataSnapshot(db,card))
        expect(trainer.counts.workouts).toBe(103)
        expect(trainer.datasets.client_trainers![0]).toMatchObject({ note: 'Private coach note' })
        await expect(withActorTransaction(runtimePool, athlete, db=>readAccountDataSnapshot(db,foreignCard))).rejects.toBeInstanceOf(AccountDataExportDeniedError)
        expect((await ownerPool.query<{ fact_reps: number }>('select fact_reps from public.workout_sets where id=$1',[set])).rows[0]?.fact_reps).toBe(9)
      } finally {
        if (!released) {
          try { await connection.query('rollback') } finally { connection.release() }
        }
        await ownerPool.query('delete from public.goal_criteria where goal_id=$1',[goal])
        await ownerPool.query('delete from public.goal_stages where goal_id=$1',[goal])
        await ownerPool.query('delete from public.client_goals where id=$1',[goal])
        await ownerPool.query('delete from public.workout_sets where id=$1',[set])
        await ownerPool.query('delete from public.workout_exercises where id=$1',[exercise])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainers where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=any($1::uuid[])',[[card,foreignCard]])
        await ownerPool.query('delete from public.profiles where id=$1',[athlete])
      }
    })

    it('corrects only opening finance balance with replay, ownership and preserved history', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const card = randomUUID(), athlete = randomUUID(), foreignTrainer = randomUUID(), operations = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
      const command = (sql: string, args: unknown[] = [], actor = ACTOR_ID) => withActorTransaction(runtimePool!, actor, db => db.query<{ result: TrainerFinancePackage }>(sql, args))
      await ownerPool.query("insert into public.profiles(id,account_role) values($1,'client')", [athlete])
      await ownerPool.query("insert into public.profiles(id,account_role) values($1,'trainer')", [foreignTrainer])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Synthetic balance')", [card,ACTOR_ID,athlete])
      await ownerPool.query('insert into public.client_trainers(client_id,trainer_id) values($1,$2)',[card,ACTOR_ID])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',[card,ACTOR_ID,athlete])
      try {
        const pack = (await command("select public.create_trainer_finance_service_v2($1,'session_pack','Opening balance',8,3,3200000,3200000,current_date,null,null,'Keep comment',current_date,$2) as result",[card,operations[0]]))[0]!.result
        for (let n=0;n<2;n++) await command("select public.create_trainer_finance_manual_session($1,$2,current_date,'charged',$3,null) as result",[card,randomUUID(),pack.id])
        const snapshot = async () => ({
          workouts: (await ownerPool!.query('select to_jsonb(w) as row from public.workouts w where client_id=$1 order by id',[card])).rows,
          sessions: (await ownerPool!.query('select to_jsonb(s) as row from public.trainer_finance_sessions s where client_id=$1 order by id',[card])).rows,
          payments: (await ownerPool!.query('select to_jsonb(p) as row from public.trainer_finance_payments p where client_id=$1 order by id',[card])).rows,
        })
        const before = await snapshot()
        const oldEvents = (await ownerPool.query('select * from public.trainer_finance_events where client_id=$1 order by id',[card])).rows
        const sql='select public.correct_trainer_finance_balance($1,$2,$3,$4,$5) as result'
        const args=[pack.id,pack.version,6,'Исправление переноса',operations[1]]
        const corrected=(await command(sql,args))[0]!.result
        expect(corrected).toMatchObject({sessionsTotal:8,sessionsUsed:2,sessionsRemaining:6,priceCents:3200000,paidCents:3200000,comment:'Keep comment'})
        expect((await command(sql,args))[0]!.result).toEqual(corrected)
        expect(await snapshot()).toEqual(before)
        const events=(await ownerPool.query('select * from public.trainer_finance_events where client_id=$1 order by id',[card])).rows
        expect(events.slice(0,oldEvents.length)).toEqual(oldEvents)
        expect(events).toHaveLength(oldEvents.length+1)
        expect(events.at(-1)).toMatchObject({actor_id:ACTOR_ID,previous_data:{opening_used_sessions:3},current_data:{opening_used_sessions:0,balanceCorrection:{previousRemaining:3,remainingSessions:6,reason:'Исправление переноса',requestId:operations[1]}}})
        await expect(command(sql,[...args.slice(0,2),5,args[3],args[4]])).rejects.toMatchObject({code:'PT409'})
        await expect(command(sql,[pack.id,pack.version,5,'Старая версия',randomUUID()])).rejects.toMatchObject({code:'PT409'})
        await expect(command(sql,[pack.id,corrected.version,7,'Нельзя скрывать списания',randomUUID()])).rejects.toMatchObject({code:'PT422'})
        await expect(command(sql,[pack.id,corrected.version,5,'Чужой блок',randomUUID()],foreignTrainer)).rejects.toMatchObject({code:'PT404'})
        await expect(command(sql,[pack.id,corrected.version,5,'Спортсмен',randomUUID()],athlete)).rejects.toMatchObject({code:'PT403'})
        const zero=(await command(sql,[pack.id,corrected.version,0,'Нулевой остаток',operations[2]]))[0]!.result
        expect(zero.sessionsRemaining).toBe(0)
        expect((await command(sql,args))[0]!.result).toEqual(corrected)
        expect((await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query<{result:TrainerFinanceClientBundle}>('select public.list_trainer_finance_client_v2($1) as result',[card])))[0]!.result.packages.find(p=>p.id===pack.id)?.sessionsRemaining).toBe(0)
        const restored=(await command(sql,[pack.id,zero.version,5,'Перепроверка переноса',operations[3]]))[0]!.result
        expect(restored).toMatchObject({sessionsTotal:8,sessionsRemaining:5,paidCents:3200000})
        const own=(await withActorTransaction(runtimePool,athlete,db=>db.query<{result:{trainers:Array<{packages:Array<{id:string;sessionsRemaining:number}>}>}}>('select public.list_client_finance_self_v2() as result')))[0]!.result
        expect(own.trainers.flatMap(t=>t.packages).find(p=>p.id===pack.id)?.sessionsRemaining).toBe(5)
        expect(await snapshot()).toEqual(before)
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainers where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from public.profiles where id=$1',[athlete])
        await ownerPool.query('delete from public.profiles where id=$1',[foreignTrainer])
      }
    })

    it('serializes balance correction with an actual session without hiding the new charge', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const pack=randomUUID(), operation=randomUUID(), sessionOperation=randomUUID()
      const peers=new Pool({connectionString:requireLocalTestDatabaseUrl(),max:2})
      const blocker=await peers.connect(), editor=await peers.connect()
      let pending: Promise<{error:unknown}> | undefined
      let recordedWorkout: string | undefined
      try {
        await ownerPool.query("insert into public.trainer_finance_packages(id,trainer_id,client_id,title,sessions_total,opening_used_sessions,price_cents,starts_on) values($1,$2,$3,'Concurrent opening',8,3,1000000,current_date)",[pack,ACTOR_ID,CLIENT_ID])
        await blocker.query('begin');await blocker.query("select set_config('request.jwt.claim.sub',$1,true)",[ACTOR_ID])
        await blocker.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[`${ACTOR_ID}:${CLIENT_ID}`])
        const blockerPid=(await blocker.query<{pid:number}>('select pg_backend_pid() as pid')).rows[0]!.pid
        await editor.query('begin');await editor.query('set local role fit_api')
        await editor.query("select set_config('request.jwt.claim.sub',$1,true)",[ACTOR_ID])
        const editorPid=(await editor.query<{pid:number}>('select pg_backend_pid() as pid')).rows[0]!.pid
        pending=editor.query("select public.correct_trainer_finance_balance($1,1,8,'Перенос',$2)",[pack,operation])
          .then(()=>({error:null}),(error:unknown)=>({error}))
        await vi.waitFor(async()=>expect((await ownerPool!.query<{blocked:boolean}>('select $1::int=any(pg_blocking_pids($2::int)) as blocked',[blockerPid,editorPid])).rows[0]!.blocked).toBe(true))
        await blocker.query('set local role fit_api')
        const written=(await blocker.query<{result:{workoutId:string}}>("select public.create_trainer_finance_manual_session($1,$2,current_date,'charged',$3,null) as result",[CLIENT_ID,sessionOperation,pack])).rows[0]!.result
        recordedWorkout=written.workoutId
        await blocker.query('commit')
        expect((await pending).error).toMatchObject({code:'PT422'})
        await editor.query('rollback')
        expect((await ownerPool.query('select opening_used_sessions,version from public.trainer_finance_packages where id=$1',[pack])).rows[0]).toMatchObject({opening_used_sessions:3})
        expect((await ownerPool.query<{count:number}>("select count(*)::integer as count from public.trainer_finance_sessions where package_id=$1 and disposition='charged' and voided_at is null",[pack])).rows[0]!.count).toBe(1)
        expect((await ownerPool.query<{count:number}>('select count(*)::integer as count from app_private.finance_payment_requests where actor_id=$1 and request_id=$2',[ACTOR_ID,operation])).rows[0]!.count).toBe(0)
      } finally {
        await blocker.query('rollback');await editor.query('rollback');await pending
        blocker.release();editor.release();await peers.end()
        const events=await ownerPool.query<{id:string;workout_id:string}>('select id,workout_id from public.trainer_finance_sessions where package_id=$1',[pack])
        await ownerPool.query("delete from public.trainer_finance_events where entity_id=$1 or (entity_type='session' and entity_id=any($2::uuid[]))",[pack,events.rows.map(row=>row.id)])
        await ownerPool.query('delete from public.trainer_finance_sessions where package_id=$1',[pack])
        await ownerPool.query('delete from public.trainer_finance_packages where id=$1',[pack])
        if(recordedWorkout) await ownerPool.query('delete from public.workouts where id=$1',[recordedWorkout])
      }
    })

    it('reconciles single money and online attendance across both roles, month history, corrections and archive',async()=>{
      if(!ownerPool||!runtimePool)throw new Error('Database not ready')
      const card=randomUUID(),athlete=randomUUID(),workout=randomUUID(),operation=randomUUID()
      const command=(sql:string,args:unknown[]=[],actor=ACTOR_ID)=>withActorTransaction(runtimePool!,actor,db=>db.query<JsonResultRow>(sql,args))
      await ownerPool.query("insert into public.profiles(id,account_role) values($1,'client')",[athlete])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Synthetic reconciled single')",[card,ACTOR_ID,athlete])
      await ownerPool.query('insert into public.client_trainers(client_id,trainer_id) values($1,$2)',[card,ACTOR_ID])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',[card,ACTOR_ID,athlete])
      await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format,delivery_mode) values($1,$2,$3,$2,current_date,'planned','with_trainer','online')",[workout,ACTOR_ID,card])
      const bundle=async()=>(await withActorTransaction(runtimePool!,ACTOR_ID,db=>db.query<{result:TrainerFinanceClientBundle}>('select public.list_trainer_finance_client_v2($1) as result',[card])))[0]!.result
      const overview=async(previous=false)=>(await command(`select public.list_trainer_finance_overview_v2((date_trunc('month',current_date)${previous?"-interval '1 month'":''})::date) as result`))[0]!.result as {clients:Array<{clientId:string;receivedCents:number;dueCents:number;completedSessions:number;lowSessions:boolean;activeClient:boolean}>}
      const history=async(previous=false)=>(await command(`select public.list_trainer_finance_payments((date_trunc('month',current_date)${previous?"-interval '1 month'":''})::date,$1,0) as result`,[card]))[0]!.result as {totalCents:number;payments:unknown[]}
      const self=async()=>(await command('select public.list_client_finance_self_v2() as result',[],athlete))[0]!.result as {trainers:Array<{packages:Array<{singleSession:boolean;dueCents:number;paidCents:number;sessionsUsed:number}>}>}
      try{
        await command("select public.finish_single_trainer_workout($1,1,$2,20000,5000,(date_trunc('month',current_date)-interval '1 day')::date) as result",[workout,operation])
        expect((await bundle()).packages[0]).toMatchObject({singleSession:true,dueCents:15000,paidCents:5000,sessionsUsed:1})
        expect((await self()).trainers[0]!.packages[0]).toMatchObject({singleSession:true,dueCents:15000,paidCents:5000,sessionsUsed:1})
        expect((await overview()).clients.find(c=>c.clientId===card)).toMatchObject({receivedCents:0,dueCents:15000,completedSessions:1,lowSessions:false})
        expect((await overview(true)).clients.find(c=>c.clientId===card)).toMatchObject({receivedCents:5000,dueCents:15000,completedSessions:0})
        expect((await history(true)).totalCents).toBe(5000)
        const payment=(await bundle()).payments[0]!
        await command('select public.update_trainer_finance_payment($1,$2,7000,current_date,null) as result',[payment.id,payment.version])
        expect((await bundle()).packages[0]).toMatchObject({dueCents:13000,paidCents:7000,sessionsUsed:1})
        expect((await self()).trainers[0]!.packages[0]).toMatchObject({dueCents:13000,paidCents:7000,sessionsUsed:1})
        expect((await history()).totalCents).toBe(7000);expect((await history(true)).totalCents).toBe(0)
        expect((await overview()).clients.find(c=>c.clientId===card)).toMatchObject({receivedCents:7000,dueCents:13000,completedSessions:1})
        const version=(await ownerPool.query<{version:string}>('select version from public.clients where id=$1',[card])).rows[0]!.version
        await command('select public.set_client_archived($1,true,$2) as result',[card,version])
        expect((await bundle()).packages[0]).toMatchObject({dueCents:13000,paidCents:7000,sessionsUsed:1})
        expect((await overview()).clients.find(c=>c.clientId===card)).toMatchObject({receivedCents:7000,dueCents:13000,completedSessions:1,activeClient:false})
        expect((await history()).totalCents).toBe(7000)
      }finally{
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where id=$1',[workout])
        await ownerPool.query('delete from public.client_trainers where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from public.profiles where id=$1',[athlete])
        await ownerPool.query('delete from app_private.finance_payment_requests where request_id=$1',[operation])
        await ownerPool.query('delete from app_private.live_workout_operations where resource_id=$1',[workout])
      }
    })

    it('keeps a prepaid unused single purchase out of low-subscription attention without losing the receipt', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const card=randomUUID(), request=randomUUID()
      await ownerPool.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Synthetic prepaid single')",[card,ACTOR_ID])
      try {
        await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query(`select public.create_trainer_finance_service_v3(
          $1,'session_pack','Single',1,0,200000,200000,current_date,null,null,null,current_date,$2,true)`,[card,request]))
        const overview=(await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query<{result:{clients: Array<{clientId:string;lowSessions:boolean;needsAttention:boolean;receivedCents:number;sessionsRemaining:number|null}>}}>(
          "select public.list_trainer_finance_overview_v2(date_trunc('month',current_date)::date) as result")))[0]!.result
        expect(overview.clients.find(x=>x.clientId===card)).toMatchObject({lowSessions:false,needsAttention:false,receivedCents:200000,sessionsRemaining:null})
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where package_id in (select id from public.trainer_finance_packages where client_id=$1)',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from app_private.finance_payment_requests where request_id=$1',[request])
      }
    })

    it('atomically creates one manual single and its receipt, rejects changed retries and foreign actors',async()=>{
      if(!ownerPool||!runtimePool)throw new Error('Database not ready')
      const card=randomUUID(),request=randomUUID()
      await ownerPool.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Synthetic manual single')",[card,ACTOR_ID])
      const run=(paid=5000,actor=ACTOR_ID)=>withActorTransaction(runtimePool!,actor,db=>db.query('select public.create_manual_single_finance_session($1,$2,current_date,20000,$3,current_date,null) as result',[card,request,paid]))
      try{
        await expect(run(5000,OUTSIDE_TRAINER_ID)).rejects.toThrow()
        const first=await run();expect(await run()).toEqual(first)
        await expect(run(6000)).rejects.toThrow()
        const bundle=(await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query<{result:TrainerFinanceClientBundle}>('select public.list_trainer_finance_client_v2($1) as result',[card])))[0]!.result
        expect(bundle.packages).toHaveLength(1);expect(bundle.payments).toHaveLength(1);expect(bundle.sessions).toHaveLength(1)
        expect(bundle.packages[0]).toMatchObject({singleSession:true,priceCents:20000,paidCents:5000,dueCents:15000,sessionsUsed:1,sessionsRemaining:0})
      }finally{
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where package_id in(select id from public.trainer_finance_packages where client_id=$1)',[card])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from app_private.finance_payment_requests where request_id=$1',[request])
        await ownerPool.query('delete from app_private.finance_manual_requests where request_id=$1',[request])
      }
    })
    it('keeps online delivery independent of presence, guarded by ownership and workout version',async()=>{
      if(!ownerPool||!runtimePool)throw new Error('Database not ready')
      const workout=randomUUID()
      await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format) values($1,$2,$3,$2,current_date,'planned','with_trainer')",[workout,ACTOR_ID,CLIENT_ID])
      const mode=(version:number,actor=ACTOR_ID)=>withActorTransaction(runtimePool!,actor,db=>db.query("select public.set_workout_delivery_mode($1,'online',$2) as version",[workout,version]))
      try{
        await expect(mode(1,OUTSIDE_TRAINER_ID)).rejects.toThrow()
        expect((await mode(1))[0]).toEqual({version:'2'})
        await expect(mode(1)).rejects.toThrow()
        expect((await mode(2))[0]).toEqual({version:'2'})
        expect((await ownerPool.query('select training_format,delivery_mode from public.workouts where id=$1',[workout])).rows[0]).toEqual({training_format:'with_trainer',delivery_mode:'online'})
        await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query("select public.set_workout_training_format($1,'self',2,false)",[workout]))
        expect((await ownerPool.query('select delivery_mode from public.workouts where id=$1',[workout])).rows[0]).toEqual({delivery_mode:'in_person'})
        await expect(mode(3)).rejects.toThrow()
        const saved=await withActorTransaction(runtimePool,ACTOR_ID,db=>savePlannedWorkout(db,{id:workout,clientId:CLIENT_ID,workoutDate:new Date().toISOString().slice(0,10),startTime:null,endTime:null,notes:null,trainingFormat:'with_trainer',deliveryMode:'online',exercises:[]},3))
        expect(saved.version).toBeGreaterThan(3)
        expect((await ownerPool.query('select training_format,delivery_mode from public.workouts where id=$1',[workout])).rows[0]).toEqual({training_format:'with_trainer',delivery_mode:'online'})
      }finally{await ownerPool.query('delete from public.workouts where id=$1',[workout])}
    })

    it('finishes a paid single from populated Live without confirming blank sets or duplicating a reopened request',async()=>{
      if(!ownerPool||!runtimePool)throw new Error('Database not ready')
      const card=randomUUID(),workout=randomUUID(),exercise=randomUUID(),set=randomUUID(),operation=randomUUID()
      await ownerPool.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Synthetic single Live')",[card,ACTOR_ID])
      await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,started_at,training_format) values($1,$2,$3,$2,current_date,'in_progress',now()-interval '10 minutes','with_trainer')",[workout,ACTOR_ID,card])
      await ownerPool.query("insert into public.workout_exercises(id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind) values($1,$2,$3,$4,0,'system','single-live-proof','Synthetic single exercise','legs','strength')",[exercise,workout,ACTOR_ID,card])
      await ownerPool.query('insert into public.workout_sets(id,workout_exercise_id,trainer_id,client_id,position,plan_reps) values($1,$2,$3,$4,0,10)',[set,exercise,ACTOR_ID,card])
      const draft={disposition:'unassigned' as const,packageId:null,singleService:{priceCents:20000,paidCents:5000,receivedOn:new Date().toISOString().slice(0,10)}}
      const run=(op=operation,version=1)=>withActorTransaction(runtimePool!,ACTOR_ID,db=>finishLiveWorkout(db,workout,version,op,draft))
      try{
        expect(await run()).toMatchObject({version:2,replayed:false})
        expect((await ownerPool.query('select confirmed_at,fact_reps from public.workout_sets where id=$1',[set])).rows[0]).toEqual({confirmed_at:null,fact_reps:null})
        expect(await run()).toMatchObject({version:2,replayed:true})
        await expect(run(randomUUID(),2)).rejects.toThrow()
        // Reopening a pending form must retain the committed path even after a later exercise edit.
        await ownerPool.query('delete from public.workout_exercises where id=$1',[exercise])
        expect(await run()).toMatchObject({version:2,replayed:true})
        const bundle=(await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query<{result:TrainerFinanceClientBundle}>('select public.list_trainer_finance_client_v2($1) as result',[card])))[0]!.result
        expect(bundle.packages).toHaveLength(1);expect(bundle.payments).toHaveLength(1);expect(bundle.sessions.filter(x=>x.voidedAt===null)).toHaveLength(1)
        expect(bundle.packages[0]).toMatchObject({singleSession:true,paidCents:5000,dueCents:15000,sessionsUsed:1,sessionsRemaining:0})
      }finally{
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where id=$1',[workout])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from app_private.finance_payment_requests where request_id=$1',[operation])
        await ownerPool.query('delete from app_private.live_workout_operations where resource_id=$1',[workout])
      }
    })

    it.each([[0,0],[20000,0],[20000,5000],[20000,20000]])('atomically records a single service at price %i paid %i with replay and rollback', async (price,paid) => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const card=randomUUID(), workout=randomUUID(), operation=randomUUID()
      const command=(id:string, cost:number, received:number, actor=ACTOR_ID, version=1) => withActorTransaction(runtimePool!,actor,
        db=>db.query('select * from public.finish_single_trainer_workout($1,$2,$3,$4,$5,current_date)',[workout,version,id,cost,received]))
      await ownerPool.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Synthetic single client')",[card,ACTOR_ID])
      await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format) values($1,$2,$3,$2,current_date,'planned','with_trainer')",[workout,ACTOR_ID,card])
      try {
        await expect(command(randomUUID(),price,paid,OUTSIDE_TRAINER_ID)).rejects.toThrow()
        await expect(command(randomUUID(),price,paid,ACTOR_ID,99)).rejects.toThrow()
        expect((await ownerPool.query('select id from public.trainer_finance_packages where client_id=$1',[card])).rows).toHaveLength(0)
        const first=await command(operation,price,paid)
        expect(first[0]).toMatchObject({replayed:false})
        expect((await command(operation,price,paid))[0]).toMatchObject({replayed:true})
        await expect(command(operation,price+1,paid)).rejects.toThrow()
        const bundle=(await withActorTransaction(runtimePool,ACTOR_ID,db=>db.query<{result:TrainerFinanceClientBundle}>(
          'select public.list_trainer_finance_client_v2($1) as result',[card])))[0]!.result
        expect(bundle.packages).toHaveLength(1)
        expect(bundle.packages[0]).toMatchObject({singleSession:true,priceCents:price,paidCents:paid,dueCents:price-paid,sessionsUsed:1,sessionsRemaining:0})
        expect(bundle.payments).toHaveLength(paid>0?1:0)
        expect(bundle.sessions.filter(x=>x.voidedAt===null)).toHaveLength(1)
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_payments where package_id in (select id from public.trainer_finance_packages where client_id=$1)',[card])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where id=$1',[workout])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from app_private.finance_payment_requests where request_id=$1',[operation])
        await ownerPool.query('delete from app_private.live_workout_operations where resource_id=$1',[workout])
      }
    })

    it('reschedules every coach lifecycle state with interval, replay, facts and charged finance intact', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const id = randomUUID(), exercise = randomUUID(), set = randomUUID(), operation = randomUUID(), packageId = randomUUID()
      await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,start_time,end_time,status,title,notes,training_format)
        values($1,$2,$3,$2,current_date,'10:00','11:00','planned','Synthetic slot','Keep note','with_trainer')`, [id,ACTOR_ID,CLIENT_ID])
      try {
        await ownerPool.query(`insert into public.workout_exercises(id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind)
          values($1,$2,$3,$4,0,'system','slot-test','Synthetic exercise','legs','strength')`, [exercise,id,ACTOR_ID,CLIENT_ID])
        await ownerPool.query(`insert into public.workout_sets(id,workout_exercise_id,trainer_id,client_id,position,plan_reps)
          values($1,$2,$3,$4,0,12)`, [set,exercise,ACTOR_ID,CLIENT_ID])
        const exercisesBefore = await ownerPool.query('select to_jsonb(e) as row from public.workout_exercises e where id=$1', [exercise])
        const children = await ownerPool.query('select to_jsonb(s) as row from public.workout_sets s where id=$1', [set])
        const finance = await ownerPool.query('select to_jsonb(s) as row from public.trainer_finance_sessions s where workout_id=$1', [id])
        const move = (version:number, endTime:string|null='12:30', op=operation, actor=ACTOR_ID) => withActorTransaction(runtimePool!,actor,
          client => rescheduleWorkout(client,id,'2099-01-01','11:30',version,{endTime,operationId:op}))
        await expect(move(1,'12:30',randomUUID(),OUTSIDE_TRAINER_ID)).rejects.toMatchObject({failure:'forbidden'})
        await expect(move(1,'12:30',randomUUID(),OTHER_ACTOR_ID)).rejects.toMatchObject({failure:'forbidden'})
        expect(await move(1)).toBe(2)
        expect(await move(1)).toBe(2)
        await expect(move(1,'13:00')).rejects.toThrow()
        await expect(move(1,'12:30',randomUUID())).rejects.toMatchObject({failure:'conflict'})
        const result = await ownerPool.query(`select workout_date::text,start_time::text,end_time::text,status,title,notes,version::integer from public.workouts where id=$1`,[id])
        expect(result.rows).toEqual([{workout_date:'2099-01-01',start_time:'11:30:00',end_time:'12:30:00',status:'planned',title:'Synthetic slot',notes:'Keep note',version:2}])
        expect((await ownerPool.query('select to_jsonb(e) as row from public.workout_exercises e where id=$1',[exercise])).rows).toEqual(exercisesBefore.rows)
        expect((await ownerPool.query('select to_jsonb(s) as row from public.workout_sets s where id=$1',[set])).rows).toEqual(children.rows)
        expect((await ownerPool.query('select to_jsonb(s) as row from public.trainer_finance_sessions s where workout_id=$1',[id])).rows).toEqual(finance.rows)
        expect(await move(2,null,randomUUID())).toBe(3)
        expect(await withActorTransaction(runtimePool,ACTOR_ID,client => rescheduleWorkout(client,id,'2099-01-01','23:00',3,{endTime:'01:00',operationId:randomUUID()}))).toBe(4)
        expect((await ownerPool.query('select start_time::text,end_time::text from public.workouts where id=$1',[id])).rows).toEqual([{start_time:'23:00:00',end_time:'01:00:00'}])
        await ownerPool.query('update public.workout_sets set fact_weight_kg=35,fact_reps=10,confirmed_at=now() where id=$1',[set])
        const snapshot = async () => (await ownerPool!.query<{
          root: unknown; exercises: unknown; sets: unknown; sessions: unknown[] | null; package: unknown[] | null; events: unknown
        }>(`select
          -- Existing calorie triggers refresh cache timestamps on a metadata update; values must stay identical.
          to_jsonb(w)-array['workout_date','start_time','end_time','version','updated_at','updated_by','calorie_v2_shadow_at','calorie_estimated_at'] as root,
          (select jsonb_agg(to_jsonb(e)) from public.workout_exercises e where e.workout_id=w.id) as exercises,
          (select jsonb_agg(to_jsonb(s)) from public.workout_sets s where s.workout_exercise_id=$2) as sets,
          (select jsonb_agg(to_jsonb(s)) from public.trainer_finance_sessions s where s.workout_id=w.id) as sessions,
          (select jsonb_agg(to_jsonb(p)) from public.trainer_finance_packages p where p.id=$3) as package,
          (select jsonb_agg(to_jsonb(e) order by e.id) from public.trainer_finance_events e where e.trainer_id=w.trainer_id and e.client_id=w.client_id) as events
          from public.workouts w where w.id=$1`,[id,exercise,packageId])).rows
        let version = 4
        for (const status of ['in_progress','done','cancelled']) {
          if (status === 'done') {
            await ownerPool.query(`insert into public.trainer_finance_packages(id,trainer_id,client_id,title,sessions_total,price_cents,starts_on)
              values($1,$2,$3,'Slot preservation',10,250000,current_date)`,[packageId,ACTOR_ID,CLIENT_ID])
          }
          // Seed the service before completion; the real accounting sync owns
          // the single active session, including clients without prior packs.
          await ownerPool.query("update public.workouts set status=$2,started_at=case when $2='cancelled' then null else coalesce(started_at,now()) end,completed_at=case when $2='done' then now() else null end where id=$1",[id,status])
          if (status === 'cancelled') await ownerPool.query("update public.trainer_finance_sessions set voided_at=now(),void_reason='Synthetic cancellation' where workout_id=$1",[id])
          const before = await snapshot(), op = randomUUID()
          if (status === 'done') {
            expect(before[0]?.sessions).toHaveLength(1)
            expect(before[0]?.package).toHaveLength(1)
          }
          expect(await move(version,null,op)).toBe(version+1)
          expect(await move(version,null,op)).toBe(version+1)
          expect(await snapshot()).toEqual(before)
          await expect(move(version,null,randomUUID())).rejects.toMatchObject({failure:'conflict'})
          await expect(move(version+1,null,randomUUID(),OUTSIDE_TRAINER_ID)).rejects.toMatchObject({failure:'forbidden'})
          await expect(move(version+1,null,randomUUID(),OTHER_ACTOR_ID)).rejects.toMatchObject({failure:'forbidden'})
          version++
        }
        await ownerPool.query('update public.clients set archived_at=now() where id=$1',[CLIENT_ID])
        await expect(move(version,null,randomUUID())).rejects.toMatchObject({failure:'forbidden'})
      } finally {
        await ownerPool.query('update public.clients set archived_at=null where id=$1',[CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_sessions where workout_id=$1',[id])
        await ownerPool.query('delete from public.trainer_finance_packages where id=$1',[packageId])
        await ownerPool.query('delete from public.workouts where id=$1',[id])
        await ownerPool.query("delete from app_private.live_workout_operations where resource_id=$1",[id])
      }
    })

    it('atomically checks the removed set version while preserving replay, ownership, facts and last-set guards', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const id = randomUUID(), exercise = randomUUID(), target = randomUUID(), sibling = randomUUID(), op = randomUUID()
      const operations = [op, randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()]
      await ownerPool.query(`insert into public.workouts (id,trainer_id,client_id,created_by,workout_date,status,started_at) values ($1,$2,$3,$2,current_date,'in_progress',now())`, [id, ACTOR_ID, CLIENT_ID])
      try {
        await ownerPool.query(`insert into public.workout_exercises (id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind,block_id,block_type,block_preset,block_rounds)
          values ($1,$2,$3,$4,0,'system','push-up','Отжимания','chest','reps',$5,'single','set',1)`, [exercise,id,ACTOR_ID,CLIENT_ID,randomUUID()])
        await ownerPool.query(`insert into public.workout_sets (id,workout_exercise_id,trainer_id,client_id,position,plan_reps,fact_reps,confirmed_at)
          values ($1,$3,$4,$5,0,10,12,now()),($2,$3,$4,$5,1,10,11,now())`, [target,sibling,exercise,ACTOR_ID,CLIENT_ID])
        const before = (await ownerPool.query('select fact_reps,confirmed_at,version from public.workout_sets where id=$1', [sibling])).rows
        const call = (actor: string, root: number, version: number, receipt = op, setId = target) => withActorTransaction(runtimePool!, actor, client => removeLiveSet(client,setId,root,receipt,version))
        // A normal fact save advances only set.version, not root.version.
        const runtimeUrl = new URL(requireLocalTestDatabaseUrl())
        runtimeUrl.username = 'fit_api'; runtimeUrl.password = RUNTIME_PASSWORD
        const parallelSaver = new PgDatabasePool({ connectionString: runtimeUrl.toString(), max: 1 })
        let allowCommit: () => void = () => undefined, saved: () => void = () => undefined
        const commitGate = new Promise<void>(resolve => { allowCommit = resolve })
        const savedGate = new Promise<void>(resolve => { saved = resolve })
        const saving = withActorTransaction(parallelSaver, OTHER_ACTOR_ID, async client => {
          await saveLiveSetDraft(client, target, { weightKg:null,reps:15,durationMin:null,durationSec:null,distanceKm:null,rpe:null }, 1, operations[1]!)
          saved(); await commitGate
        })
        let deleting: Promise<{ error?: unknown; deleted?: boolean }> | undefined
        try {
          await Promise.race([savedGate, saving])
          let deletingPid = 0
          deleting = withActorTransaction(runtimePool, OTHER_ACTOR_ID, async client => {
            deletingPid = (await client.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]!.pid
            return removeLiveSet(client,target,1,operations[2]!,1)
          }).then(() => ({ deleted: true }), (error: unknown) => ({ error }))
          // Observe the real PostgreSQL lock, rather than relying on a sleep:
          // deletion must wait for the uncommitted fact save on this parent.
          await expect.poll(async () => deletingPid === 0 ? 0 : Number((await ownerPool!.query<{ count: number }>('select cardinality(pg_blocking_pids($1)) as count',[deletingPid])).rows[0]!.count), { timeout: 5000 }).toBeGreaterThan(0)
        } finally {
          allowCommit()
          try { await saving } finally { await parallelSaver.end() }
        }
        expect(await deleting).toMatchObject({ error: { failure: 'conflict' } })
        expect(Number((await ownerPool.query<{ version: string }>('select version from public.workouts where id=$1',[id])).rows[0]!.version)).toBe(1)
        await expect(call(OTHER_ACTOR_ID,1,1,operations[2])).rejects.toMatchObject({ failure:'conflict' })
        expect((await ownerPool.query<{ fact_reps: number }>('select fact_reps from public.workout_sets where id=$1',[target])).rows[0]!.fact_reps).toBe(15)
        await expect(call(MEMBER_TRAINER_ID,1,2,operations[3])).rejects.toMatchObject({ failure:'forbidden' })
        await expect(call(OTHER_ACTOR_ID,2,2,operations[4])).rejects.toMatchObject({ failure:'conflict' })
        await ownerPool.query("update public.workout_exercises set block_type='group' where id=$1",[exercise])
        await expect(call(OTHER_ACTOR_ID,1,2,operations[5])).rejects.toMatchObject({ failure:'invalid' })
        await ownerPool.query("update public.workout_exercises set block_type='single' where id=$1",[exercise])
        await expect(call(OTHER_ACTOR_ID,1,2)).resolves.toEqual({ resourceId:target,version:2,replayed:false })
        await expect(call(OTHER_ACTOR_ID,1,2)).resolves.toEqual({ resourceId:target,version:2,replayed:true })
        await expect(call(OTHER_ACTOR_ID,1,3)).rejects.toMatchObject({ failure:'invalid' })
        expect((await ownerPool.query('select fact_reps,confirmed_at,version from public.workout_sets where id=$1',[sibling])).rows).toEqual(before)
        await expect(call(OTHER_ACTOR_ID,2,1,operations[5],sibling)).rejects.toMatchObject({ failure:'invalid' })
        expect(Number((await ownerPool.query<{ version: string }>('select version from public.workouts where id=$1',[id])).rows[0]!.version)).toBe(2)
        expect((await ownerPool.query('select id,position from public.workout_sets where workout_exercise_id=$1',[exercise])).rows).toEqual([{id:sibling,position:0}])
        expect((await ownerPool.query("select exists(select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid='public.remove_live_set(uuid,bigint,uuid,bigint)'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE') as public, has_function_privilege('fit_api','public.remove_live_set(uuid,bigint,uuid,bigint)','EXECUTE') as api")).rows[0]).toEqual({public:false,api:true})
      } finally {
        await ownerPool.query('delete from public.workouts where id=$1',[id])
        await ownerPool.query('delete from app_private.live_workout_operations where operation_id=any($1::uuid[])',[operations])
      }
    })

    it('persists favorite snapshots through HTTP and PostgreSQL with session, limit and ownership checks', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not initialized')
      const actors = [randomUUID(), randomUUID(), randomUUID()]
      const tokens = actors.map(() => randomBytes(32).toString('base64url'))
      const app = buildApp({ pilotFavoriteWorkouts: new DatabasePilotFavoriteWorkouts(runtimePool), logger: false })
      const request = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', actor: number, payload?: object, suffix = '') => app.inject({
        method, url: `/v1/favorite-workouts${suffix}`, headers: { 'x-fit-session': tokens[actor]! }, ...(payload ? { payload } : {}),
      })
      try {
        for (const [index, actor] of actors.entries()) {
          await ownerPool.query("insert into public.profiles(id,first_name,account_role) values($1,'Synthetic favorite check',$2)", [actor, index === 2 ? 'trainer' : 'client'])
          await ownerPool.query("insert into app_private.profile_rollout_assignments(profile_id,target_backend,access_mode,enabled) values($1,'yandex','read_write',true)", [actor])
          await ownerPool.query("insert into app_private.yandex_app_sessions(token_sha256,profile_id,expires_at) values($1,$2,now()+interval '1 hour')", [hashPilotSessionToken(tokens[index]!), actor])
        }
        const base: PlannedWorkoutDraft['exercises'][number] = {
          position: 0, source: 'system', ref: 'synthetic-strength', customExerciseId: null, name: 'Synthetic strength',
          muscleGroup: 'arms', inputKind: 'strength', blockId: randomUUID(), blockType: 'single', blockPreset: 'set',
          blockRounds: 1, restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 60, trainerComment: null,
          sets: [{ position: 0, weightKg: 35, reps: 10, durationMin: null, durationSec: null, distanceKm: null, rpe: null }],
        }
        const exercises: PlannedWorkoutDraft['exercises'] = [base, {
          ...base, position: 1, ref: 'synthetic-distance', name: 'Synthetic distance', inputKind: 'distance', muscleGroup: 'cardio', blockId: randomUUID(),
          sets: [{ ...base.sets[0]!, weightKg: null, reps: null, durationSec: 670, distanceKm: 1 }],
        }, { ...base, position: 2, ref: 'synthetic-partial', name: 'Synthetic partial', blockId: randomUUID(), sets: [] }]
        expect((await request('GET', 0)).json()).toEqual({ favorites: [] })
        // The completed snapshot carries actual metrics; a plan carries planned
        // metrics. Snapshot conversion is separately covered in workout-rules.
        const snapshots = [exercises, [{ ...base, sets: [{ ...base.sets[0]!, weightKg: 40, reps: 12 }] }]]
        let firstId = ''
        for (let index = 0; index < 9; index += 1) {
          const snapshot = snapshots[index % snapshots.length]!
          const saved = await request('POST', 0, { title: `Synthetic favorite ${index}`, exercises: snapshot })
          expect(saved.statusCode).toBe(201)
          const favorite: { id: string; exercises: unknown } = saved.json()
          if (index === 0) firstId = favorite.id
          expect(favorite.exercises).toEqual(snapshot)
        }
        // Different sessions: refreshing a single session must not serialize away the race.
        const otherSessionToken = randomBytes(32).toString('base64url')
        await ownerPool.query("insert into app_private.yandex_app_sessions(token_sha256,profile_id,expires_at) values($1,$2,now()+interval '1 hour')", [hashPilotSessionToken(otherSessionToken), actors[0]])
        const competing = await Promise.all([
          request('POST', 0, { title: 'Concurrent A', exercises }),
          app.inject({ method: 'POST', url: '/v1/favorite-workouts', headers: { 'x-fit-session': otherSessionToken }, payload: { title: 'Concurrent B', exercises } }),
        ])
        expect(competing.map((response) => response.statusCode).sort()).toEqual([201, 422])
        const limit = await request('POST', 0, { title: 'Over limit', exercises })
        expect(limit.statusCode).toBe(422)
        expect(limit.json()).toEqual({ error: 'favorite_workout_limit_reached' })
        const listed = await request('GET', 0)
        expect(listed.statusCode).toBe(200)
        expect(listed.json<{ favorites: unknown[] }>().favorites).toHaveLength(10)
        const before = await ownerPool.query('select to_jsonb(workout) as snapshot from public.workouts workout order by id')
        const exercisesBefore = await ownerPool.query('select to_jsonb(exercise) as snapshot from public.workout_exercises exercise order by id')
        const setsBefore = await ownerPool.query('select to_jsonb(workout_set) as snapshot from public.workout_sets workout_set order by id')
        const original = listed.json<{ favorites: { id: string; createdAt: string; version: number }[] }>().favorites.find((item) => item.id === firstId)!
        expect(original.version).toBe(1)
        const edited = exercises.map((exercise, index) => ({
          ...exercise, restBetweenSetsSec: 75,
          sets: exercise.sets.map((set) => index === 0 ? { ...set, weightKg: 40, reps: 12 } : { ...set, durationSec: 1800, distanceKm: 5 }),
        }))
        const changed = await request('PUT', 0, { title: 'Updated snapshot', expectedVersion: 1, exercises: edited }, `/${firstId}`)
        expect(changed.statusCode).toBe(200)
        expect(changed.json()).toMatchObject({ id: firstId, createdAt: original.createdAt, version: 2, exercises: edited })
        const renamed = await request('PUT', 0, { title: 'Renamed only', expectedVersion: 2 }, `/${firstId}`)
        expect(renamed.statusCode).toBe(200)
        expect(renamed.json()).toMatchObject({ version: 3, exercises: edited })
        const stale = await request('PUT', 0, { title: 'Must not overwrite', expectedVersion: 1, exercises }, `/${firstId}`)
        expect(stale.statusCode).toBe(409)
        expect(stale.json()).toEqual({ error: 'version_conflict' })
        expect((await request('PUT', 1, { title: 'Foreign', expectedVersion: 3 }, `/${firstId}`)).statusCode).toBe(404)
        expect((await request('PUT', 2, { title: 'Trainer', expectedVersion: 3 }, `/${firstId}`)).statusCode).toBe(403)
        expect((await request('GET', 0)).json<{ favorites: { id: string; title: string; version: number }[] }>().favorites.find((item) => item.id === firstId)).toMatchObject({ title: 'Renamed only', version: 3 })
        const concurrent = await Promise.all(['Concurrent A', 'Concurrent B'].map((title) => request('PUT', 0, { title, expectedVersion: 3 }, `/${firstId}`)))
        expect(concurrent.map((response) => response.statusCode).sort()).toEqual([200, 409])
        expect((await request('GET', 1)).json()).toEqual({ favorites: [] })
        expect((await request('DELETE', 1, undefined, `/${firstId}`)).statusCode).toBe(404)
        expect((await request('POST', 2, { title: 'Forbidden', exercises })).statusCode).toBe(403)
        expect((await request('POST', 0, { title: 'Invalid', exercises: [] })).statusCode).toBe(400)
        expect((await app.inject({ method: 'POST', url: '/v1/favorite-workouts', payload: { title: 'No session', exercises } })).statusCode).toBe(401)
        expect((await request('DELETE', 0, undefined, `/${firstId}`)).statusCode).toBe(204)
        expect((await request('PUT', 0, { title: 'Deleted', expectedVersion: 3 }, `/${firstId}`)).statusCode).toBe(404)
        expect((await ownerPool.query('select to_jsonb(workout) as snapshot from public.workouts workout order by id')).rows).toEqual(before.rows)
        expect((await ownerPool.query('select to_jsonb(exercise) as snapshot from public.workout_exercises exercise order by id')).rows).toEqual(exercisesBefore.rows)
        expect((await ownerPool.query('select to_jsonb(workout_set) as snapshot from public.workout_sets workout_set order by id')).rows).toEqual(setsBefore.rows)
        expect((await request('POST', 0, { title: 'Space available again', exercises })).statusCode).toBe(201)
        expect((await request('GET', 0)).json<{ favorites: unknown[] }>().favorites).toHaveLength(10)
        // Accounts affected by the former race retain every existing snapshot.
        const extra = randomUUID()
        await ownerPool.query('insert into public.favorite_workouts(id,client_id,title,exercises) values($1,$2,$3,$4)', [extra, actors[0], 'Historical extra', JSON.stringify(exercises)])
        expect((await request('GET', 0)).json<{ favorites: unknown[] }>().favorites).toHaveLength(11)
        expect((await request('PUT', 0, { title: 'Extra remains editable', expectedVersion: 1 }, `/${extra}`)).statusCode).toBe(200)
        expect((await request('POST', 0, { title: 'Still full', exercises })).statusCode).toBe(422)
        expect((await request('GET', 0)).json<{ favorites: unknown[] }>().favorites).toHaveLength(11)
        expect((await request('DELETE', 0, undefined, `/${extra}`)).statusCode).toBe(204)
      } finally {
        await app.close()
        await ownerPool.query('delete from public.profiles where id = any($1::uuid[])', [actors])
      }
    })

    it('saves maximum effort and discomfort without a note, with exact retry and actor/version validation', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not initialized')
      const id = randomUUID()
      await ownerPool.query(`insert into public.workouts
        (id, trainer_id, client_id, created_by, workout_date, status, completed_at)
        values ($1,$2,$3,$2,current_date,'done',now())`, [id, ACTOR_ID, CLIENT_ID])
      const call = (actor: string, sessionRpe: number, discomfort: boolean, expectedVersion: number, comment = '') =>
        withActorTransaction(runtimePool!, actor, (client) => submitWorkoutFeedback(client, id,
          { sessionRpe, wellbeing: 'good', discomfort, comment, expectedVersion }))
      try {
        await expect(call(ACTOR_ID, 9, false, 1)).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(call(DOMAIN_CLIENT_ACTOR_ID, 9, false, 1)).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(call(OTHER_ACTOR_ID, 9, false, 1)).resolves.toBe(2)
        await expect(call(OTHER_ACTOR_ID, 9, false, 1)).resolves.toBe(2)
        await expect(call(OTHER_ACTOR_ID, 10, false, 2)).resolves.toBe(3)
        await expect(call(OTHER_ACTOR_ID, 10, true, 3, '  ')).resolves.toBe(4)
        await expect(call(OTHER_ACTOR_ID, 10, true, 3, '  ')).resolves.toBe(4)
        const stored = (await ownerPool.query<{ session_rpe: number; discomfort: boolean; client_comment: string | null; version: string }>(
          'select session_rpe, discomfort, client_comment, version from public.workouts where id=$1', [id])).rows[0]
        expect(stored).toMatchObject({ session_rpe: 10, discomfort: true, client_comment: null })
        await expect(call(OTHER_ACTOR_ID, 8, false, 3)).rejects.toMatchObject({ failure: 'conflict' })
        await expect(call(OTHER_ACTOR_ID, 11, false, 4)).rejects.toMatchObject({ failure: 'invalid' })
        await expect(call(OTHER_ACTOR_ID, 8, false, 4, 'x'.repeat(501))).rejects.toMatchObject({ failure: 'invalid' })
        await expect(call(OTHER_ACTOR_ID, 8, false, 4, 'По плану')).resolves.toBe(5)
        await ownerPool.query("update public.workouts set status='planned', completed_at=null where id=$1", [id])
        await expect(call(OTHER_ACTOR_ID, 8, false, 5)).rejects.toMatchObject({ failure: 'invalid' })
      } finally { await ownerPool.query('delete from public.workouts where id=$1', [id]) }
    })

    it('atomically drags complete Live blocks without changing set facts; exact retry and actor/version checks', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not initialized')
      const id = randomUUID(), blockA = randomUUID(), blockB = randomUUID(), blockC = randomUUID(), op = randomUUID()
      const exercises = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
      await ownerPool.query(`insert into public.workouts (id, trainer_id, client_id, created_by, workout_date, status, started_at)
        values ($1,$2,$3,$2,current_date,'in_progress',now())`, [id, ACTOR_ID, CLIENT_ID])
      try {
        for (const [position, exerciseId] of exercises.entries()) {
          await ownerPool.query(`insert into public.workout_exercises
            (id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind,block_id,block_type,block_preset,block_rounds)
            values ($1,$2,$3,$4,$5,'system','push-up','Отжимания','chest','reps',$6,$7,'set',1)`,
          [exerciseId,id,ACTOR_ID,CLIENT_ID,position,position < 2 ? blockA : position === 2 ? blockB : blockC, position < 2 ? 'group' : 'single'])
          await ownerPool.query(`insert into public.workout_sets (workout_exercise_id,trainer_id,client_id,position,plan_reps,fact_reps,confirmed_at)
            values ($1,$2,$3,0,10,12,now())`, [exerciseId, ACTOR_ID, CLIENT_ID])
        }
        const before = (await ownerPool.query('select * from public.workout_sets where workout_exercise_id = any($1::uuid[]) order by id', [exercises])).rows
        const call = (actor: string, target: number, version = 1, receipt = op) => withActorTransaction(runtimePool!, actor,
          (client) => moveLiveBlock(client, id, blockA, target, version, receipt))
        await expect(call(MEMBER_TRAINER_ID, 2)).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(call(ACTOR_ID, 3)).rejects.toMatchObject({ failure: 'invalid' })
        await expect(call(ACTOR_ID, 2)).resolves.toEqual({ resourceId: blockA, version: 2, replayed: false })
        expect((await ownerPool.query<{ id: string }>('select id from public.workout_exercises where workout_id=$1 order by position', [id])).rows.map((row) => row.id))
          .toEqual([exercises[2], exercises[3], exercises[0], exercises[1]])
        expect((await ownerPool.query('select * from public.workout_sets where workout_exercise_id = any($1::uuid[]) order by id', [exercises])).rows).toEqual(before)
        await expect(call(ACTOR_ID, 2)).resolves.toEqual({ resourceId: blockA, version: 2, replayed: true })
        await expect(call(ACTOR_ID, 0)).rejects.toMatchObject({ failure: 'invalid' })
        await expect(call(ACTOR_ID, 0, 1, randomUUID())).rejects.toMatchObject({ failure: 'conflict' })
        await expect(call(OTHER_ACTOR_ID, 0, 2, randomUUID())).resolves.toMatchObject({ version: 3, replayed: false })
        expect((await ownerPool.query<{ id: string }>('select id from public.workout_exercises where workout_id=$1 order by position', [id])).rows.map((row) => row.id)).toEqual(exercises)
      } finally {
        await ownerPool.query('delete from public.workouts where id=$1', [id])
        await ownerPool.query('delete from app_private.live_workout_operations where resource_id = any($1::uuid[])', [[blockA, blockB, blockC]])
      }
    })

    beforeAll(async () => {
      const ownerUrl = requireLocalTestDatabaseUrl()
      ownerPool = new Pool({ connectionString: ownerUrl, max: 1 })
      enrollmentPool = new PgDatabasePool({
        connectionString: ownerUrl,
        max: 1,
      })
      await ownerPool.query(`
        do $$
        begin
          perform pg_advisory_xact_lock(193635, 1);
          if not exists (select 1 from pg_roles where rolname = 'fit_api') then
            create role fit_api login password '${RUNTIME_PASSWORD}';
          else
            alter role fit_api login password '${RUNTIME_PASSWORD}';
          end if;
        end
        $$;
      `)
      await ownerPool.query(`
        do $$
        begin
          if not exists (select 1 from pg_roles where rolname = '${DATALENS_ROLE}') then
            create role ${DATALENS_ROLE} login password '${DATALENS_PASSWORD}';
          else
            alter role ${DATALENS_ROLE} login password '${DATALENS_PASSWORD}';
          end if;
        end
        $$;
        alter role ${DATALENS_ROLE} set default_transaction_read_only = on;
      `)

      await runner({
        databaseUrl: ownerUrl,
        dir: migrationsDirectory,
        direction: 'up',
        migrationsTable: 'fit_migrations',
        migrationsSchema: 'app_private',
        createMigrationsSchema: true,
        verbose: false,
      })

      // The local PostgreSQL volume survives repeated verification runs. A
      // developer may therefore create fit_datalens after migration 000036 was
      // already recorded; restore the same narrow grants that a clean CI/stage
      // run receives from that migration.
      await ownerPool.query(`
        grant usage on schema analytics to ${DATALENS_ROLE};
        grant select on all tables in schema analytics to ${DATALENS_ROLE};
      `)

      // The local PostgreSQL container is persistent. Remove only rows carrying
      // the explicit synthetic marker so earlier assertions stay isolated
      // across repeated test runs; stage intentionally keeps these rows.
      await ownerPool.query(
        `delete from public.workouts
         where notes = 'Синтетическая проверка переноса Yandex stage'`,
      )
      await ownerPool.query(
        `delete from public.workouts
         where notes in (
           'Завершённая тренировка без Live',
           'Исправленный факт',
           'Прошлый план',
           'План для переноса'
         )`,
      )
      await ownerPool.query(
        `delete from public.client_goals where client_id in (
           select id from public.clients where full_name = 'Тестовый клиент Yandex stage'
         )`,
      )
      await ownerPool.query(
        `delete from public.client_progress where client_id in (
           select id from public.clients where full_name = 'Тестовый клиент Yandex stage'
         )`,
      )
      await ownerPool.query(
        `delete from public.client_custom_metrics where client_id in (
           select id from public.clients where full_name = 'Тестовый клиент Yandex stage'
         )`,
      )
      await ownerPool.query(
        `delete from public.custom_exercises
         where name = 'Тестовая тяга Yandex stage'`,
      )
      await ownerPool.query(
        `delete from public.client_trainer_relationships
         where client_id in (
           select id from public.clients where full_name = 'Тестовый клиент Yandex stage'
         )`,
      )
      await ownerPool.query(
        `delete from public.clients
         where full_name = 'Тестовый клиент Yandex stage'`,
      )
      await ownerPool.query(
        `delete from public.clients
         where trainer_id = $1 and full_name = 'Клиент из Assistant'`,
        [ACTOR_ID],
      )
      await ownerPool.query(
        'delete from public.profiles where id = $1',
        [stageWorkoutFixtureIds(STAGE_SMOKE_PROFILE_ID).clientActorId],
      )
      await ownerPool.query(
        'delete from public.trainers where profile_id = $1',
        [STAGE_SMOKE_PROFILE_ID],
      )
      await ownerPool.query(
        'delete from public.profiles where id = $1',
        [STAGE_SMOKE_PROFILE_ID],
      )
      await ownerPool.query(
        'delete from public.trainers where profile_id = $1',
        [STAGE_TRAINER_PROFILE_SMOKE_PROFILE_ID],
      )
      await ownerPool.query(
        'delete from public.profiles where id = $1',
        [STAGE_TRAINER_PROFILE_SMOKE_PROFILE_ID],
      )

      // Keep the persistent local Podman database deterministic across reruns.
      // The lifecycle scenario recreates these fixtures later in the suite.
      await ownerPool.query(
        'delete from public.client_trainer_relationships where client_id = $1',
        [LIFECYCLE_CLIENT_ID],
      )
      await ownerPool.query(
        'delete from public.clients where id = $1',
        [LIFECYCLE_CLIENT_ID],
      )
      await ownerPool.query(
        'delete from public.workouts where id = $1',
        [POST_WORKOUT_ID],
      )
      await ownerPool.query(
        'delete from public.profiles where id = $1',
        [LIFECYCLE_CLIENT_ACTOR_ID],
      )
      await ownerPool.query(
        'delete from app_private.yandex_app_sessions where profile_id = any($1::uuid[])',
        [[APP_ACTOR_ID, LINK_ACTOR_ID, BOOTSTRAP_LINK_ACTOR_ID]],
      )
      await ownerPool.query(
        `delete from public.trainers
         where profile_id in (
           select identity.profile_id
           from app_private.auth_identities identity
           where identity.provider = 'yandex'
             and identity.provider_subject_sha256 = any($1::text[])
         )`,
        [[NATIVE_TRAINER_SUBJECT_HASH, NATIVE_CLIENT_SUBJECT_HASH]],
      )
      await ownerPool.query(
        `delete from public.profiles
         where id in (
           select identity.profile_id
           from app_private.auth_identities identity
           where identity.provider = 'yandex'
             and identity.provider_subject_sha256 = any($1::text[])
         )`,
        [[NATIVE_TRAINER_SUBJECT_HASH, NATIVE_CLIENT_SUBJECT_HASH]],
      )
      await ownerPool.query(
        `
          delete from app_private.auth_identities
          where provider = 'yandex'
            and (
              provider_subject_sha256 = any($1::text[])
              or profile_id = any($2::uuid[])
            )
        `,
        [
          [
            APP_SUBJECT_HASH,
            LINK_SUBJECT_HASH,
            OTHER_LINK_SUBJECT_HASH,
            BOOTSTRAP_LINK_SUBJECT_HASH,
            NATIVE_TRAINER_SUBJECT_HASH,
            NATIVE_CLIENT_SUBJECT_HASH,
          ],
          [APP_ACTOR_ID, LINK_ACTOR_ID, BOOTSTRAP_LINK_ACTOR_ID],
        ],
      )
      await ownerPool.query(
        'delete from app_private.profile_rollout_assignments where profile_id = any($1::uuid[])',
        [[APP_ACTOR_ID, LINK_ACTOR_ID, BOOTSTRAP_LINK_ACTOR_ID]],
      )
      await ownerPool.query(
        'delete from public.trainers where profile_id = $1',
        [BOOTSTRAP_LINK_ACTOR_ID],
      )
      await ownerPool.query(
        'delete from public.profiles where id = any($1::uuid[])',
        [[APP_ACTOR_ID, LINK_ACTOR_ID, BOOTSTRAP_LINK_ACTOR_ID]],
      )

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Primary actor', 'trainer'), ($2, 'Other actor', 'client')
          on conflict (id) do update set
            first_name = excluded.first_name,
            account_role = excluded.account_role
        `,
        [ACTOR_ID, OTHER_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values
            ($1, 'App actor', 'trainer'),
            ($2, 'Link actor', 'client')
          on conflict (id) do update set
            first_name = excluded.first_name,
            account_role = excluded.account_role
        `,
        [APP_ACTOR_ID, LINK_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.trainers (profile_id)
          values ($1)
          on conflict (profile_id) do nothing
        `,
        [ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values
            ($1, 'Member trainer', 'trainer'),
            ($2, 'Outside trainer', 'trainer')
          on conflict (id) do update set
            first_name = excluded.first_name,
            account_role = excluded.account_role
        `,
        [MEMBER_TRAINER_ID, OUTSIDE_TRAINER_ID],
      )
      await ownerPool.query(
        `
          insert into public.trainers (profile_id)
          values ($1), ($2)
          on conflict (profile_id) do nothing
        `,
        [MEMBER_TRAINER_ID, OUTSIDE_TRAINER_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (
            id, trainer_id, auth_user_id, full_name, gender, age_years, height_cm
          ) values ($1, $2, $3, 'Shared client', 'female', 30, 170)
          on conflict (id) do nothing
        `,
        [CLIENT_ID, ACTOR_ID, OTHER_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.client_trainers (client_id, trainer_id, alias)
          values ($1, $2, 'Root alias'), ($1, $3, 'Member alias')
          on conflict (client_id, trainer_id) do nothing
        `,
        [CLIENT_ID, ACTOR_ID, MEMBER_TRAINER_ID],
      )
      // Membership metadata is not a coaching grant. This fixture has exactly
      // one explicitly active trainer; the other membership is deliberately stale.
      await ownerPool.query(`insert into public.client_trainer_relationships(client_id, trainer_id, connected_by)
        values ($1,$2,$3) on conflict (client_id) where status='active' do nothing`,
      [CLIENT_ID, ACTOR_ID, OTHER_ACTOR_ID])
      await ownerPool.query(
        'delete from public.workouts where id = any($1::uuid[])',
        [[ROOT_WORKOUT_ID, MEMBER_WORKOUT_ID, CLIENT_WORKOUT_ID]],
      )
      await ownerPool.query(
        `
          insert into public.custom_exercises (
            id, trainer_id, created_by, name, muscle_group, input_kind
          ) values
            ($1, $3, $3, 'Тяга саней', 'legs', 'strength'),
            ($2, $4, $4, 'Темповый бег', 'cardio', 'duration')
          on conflict (id) do update set
            trainer_id = excluded.trainer_id,
            created_by = excluded.created_by,
            name = excluded.name,
            muscle_group = excluded.muscle_group,
            input_kind = excluded.input_kind,
            archived_at = null
        `,
        [
          ROOT_CUSTOM_EXERCISE_ID,
          MEMBER_CUSTOM_EXERCISE_ID,
          ACTOR_ID,
          MEMBER_TRAINER_ID,
        ],
      )
      await ownerPool.query(
        `
          insert into public.workouts (
            id, trainer_id, client_id, created_by, workout_date, start_time,
            status, completed_at
          ) values
            ($1, $4, $5, $4, date '2026-08-20', time '10:00', 'planned', null),
            ($2, $4, $5, $6, date '2026-08-21', time '11:00', 'planned', null),
            ($3, $4, $5, $7, date '2026-08-19', null, 'done', timestamptz '2026-08-19 12:00:00+00')
        `,
        [
          ROOT_WORKOUT_ID,
          MEMBER_WORKOUT_ID,
          CLIENT_WORKOUT_ID,
          ACTOR_ID,
          CLIENT_ID,
          MEMBER_TRAINER_ID,
          OTHER_ACTOR_ID,
        ],
      )
      await ownerPool.query(
        `
          insert into public.workout_exercises (
            id, workout_id, trainer_id, client_id, position,
            exercise_source, exercise_ref, exercise_name, muscle_group,
            input_kind
          ) values ($1, $2, $3, $4, 0, 'system', 'running', 'Бег', 'cardio', 'distance')
        `,
        [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_ID, ACTOR_ID, CLIENT_ID],
      )
      await ownerPool.query(
        `
          insert into public.workout_sets (
            id, workout_exercise_id, trainer_id, client_id, position,
            plan_duration_sec, plan_distance_km, plan_rpe
          ) values ($1, $2, $3, $4, 0, 1800, 5, 7)
        `,
        [ROOT_WORKOUT_SET_ID, ROOT_WORKOUT_EXERCISE_ID, ACTOR_ID, CLIENT_ID],
      )
      await ownerPool.query(
        `
          insert into public.client_invitations (
            id, client_id, created_by, target_role, code_hash, expires_at,
            claimed_by, claimed_at, revoked_at, created_at
          ) values
            ($1, $6, $7, 'client', $10, now() + interval '7 days', null, null, null, now()),
            ($2, $6, $8, 'trainer', $11, now() + interval '7 days', null, null, null, now()),
            ($3, $6, $7, 'client', $12, now() - interval '1 hour', null, null, null, now() - interval '8 days'),
            ($4, $6, $7, 'client', $13, now() + interval '7 days', null, null, now(), now()),
            ($5, $6, $7, 'client', $14, now() + interval '7 days', $9, now(), null, now())
          on conflict (id) do update set
            client_id = excluded.client_id,
            created_by = excluded.created_by,
            target_role = excluded.target_role,
            code_hash = excluded.code_hash,
            expires_at = excluded.expires_at,
            claimed_by = excluded.claimed_by,
            claimed_at = excluded.claimed_at,
            revoked_at = excluded.revoked_at
        `,
        [
          ROOT_INVITATION_ID,
          MEMBER_INVITATION_ID,
          EXPIRED_INVITATION_ID,
          REVOKED_INVITATION_ID,
          CLAIMED_INVITATION_ID,
          CLIENT_ID,
          ACTOR_ID,
          MEMBER_TRAINER_ID,
          OTHER_ACTOR_ID,
          '1'.repeat(64),
          '2'.repeat(64),
          '3'.repeat(64),
          '4'.repeat(64),
          '5'.repeat(64),
        ],
      )
      await ownerPool.query(
        `
          insert into app_private.auth_identities (
            provider, provider_subject_sha256, profile_id
          ) values ('yandex', $1, $2)
          on conflict (provider, provider_subject_sha256) do update set
            profile_id = excluded.profile_id
        `,
        [PILOT_SUBJECT_HASH, ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into app_private.profile_rollout_assignments (
            profile_id, target_backend, access_mode, enabled
          ) values ($1, 'yandex', 'read_only', true)
          on conflict (profile_id) do update set
            target_backend = excluded.target_backend,
            access_mode = excluded.access_mode,
            enabled = excluded.enabled
        `,
        [ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into app_private.auth_identities (
            provider, provider_subject_sha256, profile_id
          ) values ('yandex', $1, $2)
          on conflict (provider, provider_subject_sha256) do update set
            profile_id = excluded.profile_id
        `,
        [APP_SUBJECT_HASH, APP_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into app_private.profile_rollout_assignments (
            profile_id, target_backend, access_mode, enabled
          ) values ($1, 'yandex', 'read_write', true)
          on conflict (profile_id) do update set
            target_backend = excluded.target_backend,
            access_mode = excluded.access_mode,
            enabled = excluded.enabled
        `,
        [APP_ACTOR_ID],
      )

      const runtimeUrl = new URL(ownerUrl)
      runtimeUrl.username = 'fit_api'
      runtimeUrl.password = RUNTIME_PASSWORD
      runtimePool = new PgDatabasePool({
        connectionString: runtimeUrl.toString(),
        max: 1,
      })
    })

    afterAll(async () => {
      await runtimePool?.end()
      await enrollmentPool?.end()
      await ownerPool?.end()
    })

    it('keeps athlete sport interests private from other clients and trainers', async () => {
      if (!runtimePool || !ownerPool) throw new Error('Database is not ready')
      await ownerPool.query('delete from public.athlete_sport_profiles where profile_id = $1', [OTHER_ACTOR_ID])
      try {
        const initial = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, getOwnAthleteSportProfile)
        expect(initial).toEqual({ sports: [], bio: null })
        await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          saveOwnAthleteSportProfile(client, { sports: ['running', 'yoga'], bio: 'Тестовый спортивный профиль' }))
        const own = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, getOwnAthleteSportProfile)
        expect(own).toEqual({ sports: ['running', 'yoga'], bio: 'Тестовый спортивный профиль' })
        for (const actor of [LINK_ACTOR_ID, ACTOR_ID]) {
          const hidden = await withActorTransaction(runtimePool, actor, (client) =>
            client.query('select sports, bio from public.athlete_sport_profiles where profile_id = $1', [OTHER_ACTOR_ID]))
          expect(hidden).toEqual([])
          await expect(withActorTransaction(runtimePool, actor, (client) =>
            client.query('update public.athlete_sport_profiles set bio = $1 where profile_id = $2',
              ['Чужая правка', OTHER_ACTOR_ID]))).resolves.toEqual([])
        }
        await expect(withActorTransaction(runtimePool, ACTOR_ID, getOwnAthleteSportProfile))
          .rejects.toThrow('forbidden')
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query('insert into public.athlete_sport_profiles (profile_id, sports) values ($1, $2)',
            [ACTOR_ID, ['running']]))).rejects.toThrow()
      } finally {
        await ownerPool.query('delete from public.athlete_sport_profiles where profile_id = $1', [OTHER_ACTOR_ID])
      }
    })

    describe('workout template save replay', () => {
      const templateIds: string[] = []
      function draft() {
        const id = randomUUID()
        templateIds.push(id)
        return { id, name: 'Повтор сохранения', notes: 'План, не факт', exercises: [{
          source: 'system', ref: 'squat', name: 'Приседания', muscleGroup: 'legs', inputKind: 'strength', position: 0,
          blockId: randomUUID(), blockType: 'single', blockRounds: 1, sets: [{ position: 0, weightKg: 50.5, reps: 8 }],
        }] }
      }
      async function save(value: ReturnType<typeof draft>, version: number | null = null, actor = ACTOR_ID, pool = runtimePool) {
        if (!pool) throw new Error('Runtime pool is not ready')
        return withActorTransaction(pool, actor, async (client) => {
          const rows = await client.query<{ id: string }>('select public.save_workout_template($1::jsonb,$2) as id', [JSON.stringify(value), version])
          return rows[0]?.id
        })
      }
      afterEach(async () => {
        await ownerPool?.query('delete from public.workout_templates where id=any($1::uuid[])', [templateIds.splice(0)])
      })
      it('preserves a 120-character workout name in a template without changing replay or owner rules', async () => {
        const value = { ...draft(), name: 'я'.repeat(120) }
        expect(await save(value)).toBe(value.id)
        expect(await save(value)).toBe(value.id)
        const saved = await ownerPool?.query('select name,version from public.workout_templates where id=$1', [value.id])
        expect(saved?.rows).toEqual([{ name: value.name, version: '1' }])
        await expect(save({ ...draft(), name: 'я'.repeat(121) })).rejects.toThrow('invalid_workout_template')
        await expect(save(value, null, OUTSIDE_TRAINER_ID)).rejects.toThrow('workout_template_conflict')
      })
      it('replays a committed create without another row or version bump', async () => {
        const value = draft()
        expect(await save(value)).toBe(value.id)
        expect(await save(value)).toBe(value.id)
        const result = await ownerPool?.query('select version,name from public.workout_templates where id=$1', [value.id])
        expect(result?.rows).toEqual([{ version: '1', name: value.name }])
        await expect(save({ ...value, name: 'Другой запрос' })).rejects.toThrow('workout_template_conflict')
      })
      it('replays a committed edit, but rejects a different stale edit and an older create', async () => {
        const value = draft()
        await save(value)
        const edit = { ...value, name: 'Изменённый шаблон' }
        await save(edit, 1)
        await save(edit, 1)
        await expect(save({ ...edit, notes: 'Устаревшая правка' }, 1)).rejects.toThrow('workout_template_conflict')
        await expect(save(value)).rejects.toThrow('workout_template_conflict')
        const result = await ownerPool?.query('select version,name from public.workout_templates where id=$1', [value.id])
        expect(result?.rows).toEqual([{ version: '2', name: edit.name }])
      })
      it('does not expose or overwrite another trainer and does not resurrect an archive', async () => {
        const value = draft()
        await save(value)
        await expect(save(value, null, OUTSIDE_TRAINER_ID)).rejects.toThrow('workout_template_conflict')
        await expect(save(value, 1, OUTSIDE_TRAINER_ID)).rejects.toThrow('workout_template_not_found')
        if (!runtimePool) throw new Error('Runtime pool is not ready')
        const hidden = await withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) => client.query('select id from public.workout_templates where id=$1', [value.id]))
        expect(hidden).toEqual([])
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select public.archive_workout_template($1,1)', [value.id]))
        await expect(save(value)).rejects.toThrow('workout_template_conflict')
        await expect(save(value, 1)).rejects.toThrow('workout_template_not_found')
      })
      it('retains validation and prevents direct access to the non-replay writer', async () => {
        const value = draft()
        const invalidExercise = { ...value.exercises[0]!, fact: {} }
        await expect(save({ ...value, exercises: [invalidExercise] })).rejects.toThrow('invalid_workout_template')
        await expect(save(value, null, DOMAIN_CLIENT_ACTOR_ID)).rejects.toThrow('trainer_not_initialized')
        if (!runtimePool) throw new Error('Runtime pool is not ready')
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select public.save_workout_template_once($1::jsonb,null)', [JSON.stringify(value)]))).rejects.toThrow('permission denied')
      })
      it('serializes concurrent equal creates and rejects a concurrent changed payload', async () => {
        const url = new URL(requireLocalTestDatabaseUrl())
        url.username = 'fit_api'
        url.password = RUNTIME_PASSWORD
        const pool = new PgDatabasePool({ connectionString: url.toString(), max: 4 })
        try {
          const value = draft()
          expect(await Promise.all([save(value, null, ACTOR_ID, pool), save(value, null, ACTOR_ID, pool)])).toEqual([value.id, value.id])
          const second = draft()
          const results = await Promise.allSettled([save(second, null, ACTOR_ID, pool), save({ ...second, name: 'Другой payload' }, null, ACTOR_ID, pool)])
          expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
          expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
        } finally { await pool.end() }
      })
    })

    describe('bounded app-session cleanup', () => {
      const prefix = 'c1ea'
      const expiredToken = `${prefix}a${'1'.padStart(59, '0')}`
      const revokedToken = `${prefix}b${'1'.padStart(59, '0')}`
      const activeToken = `${prefix}${'c'.repeat(60)}`
      const migrationUrl = new URL('../../db/migrations/000131_background_yandex_session_cleanup.sql', import.meta.url)

      afterEach(async () => {
        await ownerPool?.query('delete from app_private.yandex_app_sessions where token_sha256 like $1', [`${prefix}%`])
      })

      async function seed(expired: number, revoked: number) {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        await ownerPool.query(`
          insert into app_private.yandex_app_sessions (token_sha256, profile_id, created_at, expires_at, revoked_at)
          select $1 || 'a' || lpad(n::text, 59, '0'), $2::uuid, now() - interval '2 days', now() - interval '1 day', null
          from generate_series(1, $3::integer) n
          union all
          select $1 || 'b' || lpad(n::text, 59, '0'), $2, now(), now() + interval '1 day', now()
          from generate_series(1, $4::integer) n
          union all
          select $1 || repeat('c', 60), $2, now(), now() + interval '1 day', null
        `, [prefix, APP_ACTOR_ID, expired, revoked])
      }

      it('deletes at most 50 expired and 50 revoked rows, then drains the remainder without deleting active sessions', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('database pools are not ready')
        await seed(65, 65)
        const cleanup = new DatabaseSessionCleanup(runtimePool)
        await expect(cleanup.run()).resolves.toEqual({ deleted: 100 })
        const remaining = await ownerPool.query(`
          select count(*)::integer total,
            count(*) filter (where revoked_at is not null)::integer revoked,
            count(*) filter (where revoked_at is null and expires_at <= now())::integer expired
          from app_private.yandex_app_sessions where token_sha256 like $1
        `, [`${prefix}%`])
        expect(remaining.rows).toEqual([{ total: 31, revoked: 15, expired: 15 }])
        await expect(cleanup.run()).resolves.toEqual({ deleted: 30 })
        await expect(cleanup.run()).resolves.toEqual({ deleted: 0 })
        expect((await ownerPool.query('select token_sha256 from app_private.yandex_app_sessions where token_sha256 like $1', [`${prefix}%`])).rows)
          .toEqual([{ token_sha256: activeToken }])
      })

      it('skips a locked session and removes it on the next invocation after unlock', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('database pools are not ready')
        await seed(1, 1)
        const blockerPool = new Pool({ connectionString: requireLocalTestDatabaseUrl(), max: 1 })
        const blocker = await blockerPool.connect()
        try {
          await blocker.query('begin')
          await blocker.query('select token_sha256 from app_private.yandex_app_sessions where token_sha256 = $1 for update', [expiredToken])
          const cleanup = new DatabaseSessionCleanup(runtimePool)
          await expect(cleanup.run()).resolves.toEqual({ deleted: 1 })
          await blocker.query('rollback')
          await expect(cleanup.run()).resolves.toEqual({ deleted: 1 })
        } finally {
          await blocker.query('rollback')
          blocker.release()
          await blockerPool.end()
        }
      })

      it('keeps expired and revoked credentials invalid before their physical removal and does not clean them on login', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('database pools are not ready')
        await seed(1, 1)
        for (const token of [expiredToken, revokedToken]) {
          await expect(withYandexAppSessionTransaction(runtimePool, token, () => Promise.resolve(undefined)))
            .rejects.toBeInstanceOf(YandexAppSessionInvalidError)
        }
        const session = await new DatabaseYandexAppSessionIssuer(runtimePool).issue(APP_SUBJECT_HASH)
        expect(session?.profile.id).toBe(APP_ACTOR_ID)
        expect((await ownerPool.query('select count(*)::integer total from app_private.yandex_app_sessions where token_sha256 like $1', [`${prefix}%`])).rows)
          .toEqual([{ total: 3 }])
        if (session !== undefined) await ownerPool.query('delete from app_private.yandex_app_sessions where token_sha256 = $1', [hashPilotSessionToken(session.session.token)])
      })

      it('preserves login/recovery definitions and grants, and restores the old cleanup on rollback', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const [up, down] = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('migration sections are missing')
        const functions = [
          'app_private.create_yandex_app_session(text,text,timestamp with time zone)',
          'app_private.recover_migrated_yandex_account(text,uuid,text,text,timestamp with time zone)',
        ]
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          for (const signature of functions) {
            const current = (await connection.query<{ source: string }>('select prosrc source from pg_proc where oid = $1::regprocedure', [signature])).rows[0]?.source
            expect(current).toBeDefined()
            expect(current).not.toContain('delete from app_private.yandex_app_sessions')
            await connection.query(down)
            const previous = (await connection.query<{ source: string }>('select prosrc source from pg_proc where oid = $1::regprocedure', [signature])).rows[0]?.source
            expect(previous).toContain('delete from app_private.yandex_app_sessions')
            expect(previous?.replace('  delete from app_private.yandex_app_sessions\n  where expires_at <= now() or revoked_at is not null;\n\n', '')).toBe(current)
            expect((await connection.query("select to_regprocedure('app_private.cleanup_yandex_app_sessions()') helper")).rows).toEqual([{ helper: null }])
            await connection.query(up)
          }
          expect((await connection.query(`
            select has_function_privilege('fit_api', 'app_private.cleanup_yandex_app_sessions()', 'execute') runtime,
              has_function_privilege('fit_datalens', 'app_private.cleanup_yandex_app_sessions()', 'execute') reader,
              has_table_privilege('fit_api', 'app_private.yandex_app_sessions', 'delete') direct_delete
          `)).rows).toEqual([{ runtime: true, reader: false, direct_delete: false }])
          // The maintenance role can execute only the fixed, parameterless batch.
          expect((await connection.query<{ acl: string }>(`select proacl::text acl from pg_proc where oid = 'app_private.cleanup_yandex_app_sessions()'::regprocedure`)).rows[0]?.acl).not.toMatch(/(?:\{|,)=[X]/)
          await connection.query('set local enable_seqscan = off')
          for (const testCase of [
            { condition: 'revoked_at is null and expires_at <= now()', order: 'expires_at', index: 'yandex_app_sessions_cleanup_expired_idx' },
            { condition: 'revoked_at is not null', order: 'revoked_at', index: 'yandex_app_sessions_cleanup_revoked_idx' },
          ]) {
            const plan = await connection.query(`explain (format json) select token_sha256 from app_private.yandex_app_sessions where ${testCase.condition} order by ${testCase.order}, token_sha256 limit 50 for update skip locked`)
            expect(JSON.stringify(plan.rows)).toContain(testCase.index)
          }
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      })

      it('uses an inclusive database-time expiry boundary', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          await connection.query(`insert into app_private.yandex_app_sessions (token_sha256, profile_id, created_at, expires_at)
            values ($1, $2, now() - interval '1 second', now())`, [expiredToken, APP_ACTOR_ID])
          expect((await connection.query<{ deleted: number }>('select app_private.cleanup_yandex_app_sessions() deleted')).rows).toEqual([{ deleted: 1 }])
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      })

      it('safely shares candidates between overlapping invocations', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        await seed(65, 65)
        const runtimeUrl = new URL(requireLocalTestDatabaseUrl())
        runtimeUrl.username = 'fit_api'
        runtimeUrl.password = RUNTIME_PASSWORD
        const concurrentPool = new PgDatabasePool({ connectionString: runtimeUrl.toString(), max: 2 })
        try {
          const cleanup = new DatabaseSessionCleanup(concurrentPool)
          const results = await Promise.all([cleanup.run(), cleanup.run()])
          expect(results.every(({ deleted }) => deleted >= 0 && deleted <= 100)).toBe(true)
          expect(results.reduce((total, { deleted }) => total + deleted, 0)).toBe(130)
          await expect(cleanup.run()).resolves.toEqual({ deleted: 0 })
          expect((await ownerPool.query('select token_sha256 from app_private.yandex_app_sessions where token_sha256 like $1', [`${prefix}%`])).rows)
            .toEqual([{ token_sha256: activeToken }])
        } finally {
          await concurrentPool.end()
        }
      })
    })

    describe('workout position index migration', () => {
      const migrationUrl = new URL('../../db/migrations/000125_drop_duplicate_workout_position_indexes.sql', import.meta.url)

      it('removes only redundant indexes and retains deferrable unique constraints', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const result = await ownerPool.query(`
          select conname, condeferrable, condeferred, convalidated,
            index.indisunique, index.indisvalid, index.indisready
          from pg_constraint constraint_record
          join pg_index index on index.indexrelid = constraint_record.conindid
          where conname in ('workout_exercises_position_unique', 'workout_sets_position_unique')
            and connamespace = 'public'::regnamespace
          order by conname
        `)
        expect(result.rows).toEqual([
          { conname: 'workout_exercises_position_unique', condeferrable: true, condeferred: false,
            convalidated: true, indisunique: true, indisvalid: true, indisready: true },
          { conname: 'workout_sets_position_unique', condeferrable: true, condeferred: false,
            convalidated: true, indisunique: true, indisvalid: true, indisready: true },
        ])
        const indexes = await ownerPool.query(`
          select to_regclass('public.workout_exercises_workout_position_idx') exercises,
            to_regclass('public.workout_sets_exercise_position_idx') sets
        `)
        expect(indexes.rows).toEqual([{ exercises: null, sets: null }])
      })

      it('preserves ordered reads through unique indexes after a down and up roundtrip', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const [up, down] = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('migration sections are missing')
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          await connection.query(down)
          const cases = [
            { sql: 'select id, position from public.workout_exercises where workout_id = any($1::uuid[]) order by workout_id, position, id',
              parentId: ROOT_WORKOUT_ID, index: 'workout_exercises_position_unique' },
            { sql: 'select id, position from public.workout_sets where workout_exercise_id = any($1::uuid[]) order by workout_exercise_id, position, id',
              parentId: ROOT_WORKOUT_EXERCISE_ID, index: 'workout_sets_position_unique' },
          ]
          const before: QueryResultRow[][] = []
          for (const testCase of cases) {
            before.push((await connection.query<QueryResultRow>(testCase.sql, [[testCase.parentId]])).rows)
          }
          await connection.query(up)
          // Tiny fixtures normally prefer a sequential scan. This proves the
          // ordered index path remains available, not a production cost claim.
          await connection.query('set local enable_seqscan = off; set local enable_bitmapscan = off')
          for (const [index, testCase] of cases.entries()) {
            expect((await connection.query(testCase.sql, [[testCase.parentId]])).rows).toEqual(before[index])
            const plan = await connection.query(`explain (format json) ${testCase.sql}`, [[testCase.parentId]])
            expect(JSON.stringify(plan.rows)).toContain(testCase.index)
          }
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      })

      it('rejects catalog drift before dropping either index', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const [up, down] = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('migration sections are missing')
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          await connection.query(down)
          await connection.query(`
            drop index public.workout_sets_exercise_position_idx;
            create index workout_sets_exercise_position_idx
              on public.workout_sets (workout_exercise_id, position desc)
          `)
          await connection.query('savepoint guarded_migration')
          await expect(connection.query(up)).rejects.toMatchObject({
            message: 'workout_position_index_catalog_mismatch: workout_sets_exercise_position_idx',
          })
          await connection.query('rollback to savepoint guarded_migration')
          const remaining = await connection.query(`
            select to_regclass('public.workout_exercises_workout_position_idx') is not null exercises,
              to_regclass('public.workout_sets_exercise_position_idx') is not null sets
          `)
          expect(remaining.rows).toEqual([{ exercises: true, sets: true }])
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      })

      it('times out on an active reader without removing either index', async () => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const [up, down] = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('migration sections are missing')
        const blockerPool = new Pool({ connectionString: requireLocalTestDatabaseUrl(), max: 1 })
        const blocker = await blockerPool.connect()
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          await connection.query(down)
          await connection.query('commit')
          await blocker.query('begin; lock table public.workout_exercises in access share mode')
          await connection.query('begin')
          await expect(connection.query(up)).rejects.toMatchObject({ code: '55P03' })
          await connection.query('rollback')
          const remaining = await connection.query(`
            select to_regclass('public.workout_exercises_workout_position_idx') is not null exercises,
              to_regclass('public.workout_sets_exercise_position_idx') is not null sets
          `)
          expect(remaining.rows).toEqual([{ exercises: true, sets: true }])
        } finally {
          await blocker.query('rollback')
          blocker.release()
          await blockerPool.end()
          await connection.query('rollback')
          // Restore the schema expected by the other integration scenarios.
          await connection.query('begin')
          await connection.query(up)
          await connection.query('commit')
          connection.release()
        }
      }, 10_000)

      it.each([
        { table: 'workout_exercises', constraint: 'workout_exercises_position_unique',
          columns: 'id, workout_id, trainer_id, client_id, position, exercise_source, exercise_ref, exercise_name, muscle_group, input_kind',
          values: "$1, workout_id, trainer_id, client_id, 1, exercise_source, exercise_ref, exercise_name, muscle_group, input_kind",
          originalId: ROOT_WORKOUT_EXERCISE_ID },
        { table: 'workout_sets', constraint: 'workout_sets_position_unique',
          columns: 'id, workout_exercise_id, trainer_id, client_id, position',
          values: '$1, workout_exercise_id, trainer_id, client_id, 1',
          originalId: ROOT_WORKOUT_SET_ID },
      ])('keeps uniqueness and deferred reordering for $table', async (testCase) => {
        if (ownerPool === undefined) throw new Error('owner pool is not initialized')
        const connection = await ownerPool.connect()
        const extraId = randomUUID()
        try {
          await connection.query('begin')
          await connection.query(`insert into public.${testCase.table} (${testCase.columns})
            select ${testCase.values} from public.${testCase.table} where id = $2`, [extraId, testCase.originalId])
          await connection.query('savepoint duplicate_position')
          await expect(connection.query(`update public.${testCase.table} set position = 0 where id = $1`, [extraId]))
            .rejects.toMatchObject({ code: '23505', constraint: testCase.constraint })
          await connection.query('rollback to savepoint duplicate_position')
          await connection.query(`set constraints public.${testCase.constraint} deferred`)
          await connection.query(`update public.${testCase.table} set position = 1 where id = $1`, [testCase.originalId])
          await connection.query(`update public.${testCase.table} set position = 0 where id = $1`, [extraId])
          await connection.query(`set constraints public.${testCase.constraint} immediate`)
          const reordered = await connection.query(`select position from public.${testCase.table}
            where id = any($1::uuid[]) order by position`, [[extraId, testCase.originalId]])
          expect(reordered.rows).toEqual([{ position: 0 }, { position: 1 }])
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      })
    })

    it.each(['vital-walking-lunge-ex270', 'vital-lunge-forward-ex314', 'vital-reverse-lunge-ex322', 'vital-side-lunge-ex325', 'vital-curtsy-lunge-ex244', 'vital-stepup-ex332'])('updates only editable %s snapshots without changing their sets or history', async (exerciseRef) => {
      if (ownerPool === undefined) throw new Error('owner pool is not initialized')
      const migrationUrl = new URL('../../db/migrations/000128_exercise_load_fields.sql', import.meta.url)
      const up = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')[0]
      if (up === undefined) throw new Error('migration up section is missing')
      const workoutIds = [randomUUID(), randomUUID(), randomUUID()]
      const exerciseIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
      const setId = randomUUID()
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        await connection.query(`
          insert into public.workouts (
            id, trainer_id, client_id, created_by, workout_date, status, started_at, completed_at
          ) values
            ($1, $4, $5, $4, date '2026-10-01', 'planned', null, null),
            ($2, $4, $5, $4, date '2026-10-02', 'in_progress', now(), null),
            ($3, $4, $5, $4, date '2026-10-03', 'done', null, now())
        `, [...workoutIds, ACTOR_ID, CLIENT_ID])
        await connection.query(`
          insert into public.workout_exercises (
            id, workout_id, trainer_id, client_id, position,
            exercise_source, exercise_ref, exercise_name, muscle_group, input_kind
          ) values
            ($1, $5, $8, $9, 0, 'system', $10, 'Выпады', 'legs', 'reps'),
            ($2, $5, $8, $9, 1, 'system', $10, 'Выпады', 'legs', 'reps'),
            ($3, $6, $8, $9, 0, 'system', $10, 'Выпады', 'legs', 'reps'),
            ($4, $7, $8, $9, 0, 'system', $10, 'Выпады', 'legs', 'reps')
        `, [...exerciseIds, ...workoutIds, ACTOR_ID, CLIENT_ID, exerciseRef])
        await connection.query(`
          insert into public.workout_sets (
            id, workout_exercise_id, trainer_id, client_id, position, plan_reps, fact_reps
          ) values ($1, $2, $3, $4, 0, 10, 10)
        `, [setId, exerciseIds[2], ACTOR_ID, CLIENT_ID])

        await connection.query(up)
        const exercises = await connection.query<{ id: string; input_kind: string }>(`
          select id, input_kind from public.workout_exercises where id = any($1::uuid[])
        `, [exerciseIds])
        const kinds = new Map(exercises.rows.map((row) => [row.id, row.input_kind]))
        expect(exerciseIds.slice(0, 3).map((id) => kinds.get(id))).toEqual(['strength', 'strength', 'strength'])
        expect(kinds.get(exerciseIds[3] ?? '')).toBe('reps')
        const workouts = await connection.query<{ id: string; version: string }>(`
          select id, version::text from public.workouts where id = any($1::uuid[])
        `, [workoutIds])
        const versions = new Map(workouts.rows.map((row) => [row.id, row.version]))
        expect(workoutIds.map((id) => versions.get(id))).toEqual(['2', '2', '1'])
        const sets = await connection.query<{ plan_reps: number; fact_reps: number }>(`
          select plan_reps, fact_reps from public.workout_sets where id = $1
        `, [setId])
        expect(sets.rows).toEqual([{ plan_reps: 10, fact_reps: 10 }])
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('uses published trainer identity consistently in connections and chat without exposing drafts', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const db = await ownerPool.connect()
      const trainerId = randomUUID()
      const secondTrainerId = randomUUID()
      const clientUserId = randomUUID()
      const clientId = randomUUID()
      const reader: DatabaseClient = { query: async <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) =>
        (await db.query<Row>(sql, values ? [...values] : undefined)).rows }
      try {
        await db.query('begin')
        await db.query(`insert into public.profiles(id, first_name, account_role)
          values($1,null,'trainer'),($2,'Анна','trainer'),($3,'Synthetic athlete','client')`, [trainerId, secondTrainerId, clientUserId])
        await db.query('insert into public.trainers(profile_id) values($1),($2)', [trainerId, secondTrainerId])
        await db.query(`insert into public.clients(id,trainer_id,auth_user_id,full_name)
          values($1,$2,$3,'Synthetic trainer name test')`, [clientId, trainerId, clientUserId])
        await db.query('insert into public.client_trainers(client_id,trainer_id) values($1,$2)', [clientId, secondTrainerId])
        await db.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [clientId, trainerId, clientUserId])
        await db.query(`insert into public.trainer_professional_profiles(trainer_id,draft_data,published_data,published_at)
          values($1,'{"displayName":"Private draft name"}','{"displayName":"Татьяна"}',now()),
          ($2,'{"displayName":"Private unpublished name"}',null,null)`, [trainerId, secondTrainerId])
        await db.query('set local role fit_api')
        const actor = (id: string) => db.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
        const names = async () => {
          const connections = await readAccessibleConnections(reader)
          const threads = await readAccessibleChatThreads(reader)
          return { card: connections.memberships.find(row => row.trainerId === trainerId)?.displayName,
            chat: threads.find(row => row.trainerId === trainerId)?.partnerName,
            secondCard: connections.memberships.find(row => row.trainerId === secondTrainerId)?.displayName,
            secondChat: threads.find(row => row.trainerId === secondTrainerId)?.partnerName }
        }
        await actor(clientUserId)
        expect(await names()).toEqual({ card: 'Татьяна', chat: 'Татьяна', secondCard: undefined, secondChat: undefined })
        expect((await db.query('select trainer_id from public.trainer_professional_profiles where trainer_id=$1', [secondTrainerId])).rows).toEqual([])
        await actor(trainerId)
        await db.query(`update public.trainer_professional_profiles set draft_data='{"displayName":"Changed private name"}' where trainer_id=auth.uid()`)
        await actor(clientUserId)
        expect((await names()).card).toBe('Татьяна')
        await actor(trainerId)
        await db.query(`update public.trainer_professional_profiles set published_data='{"displayName":"Татьяна Александровна"}' where trainer_id=auth.uid()`)
        await actor(clientUserId)
        expect(await names()).toMatchObject({ card: 'Татьяна Александровна', chat: 'Татьяна Александровна' })
        await actor(trainerId)
        expect((await readAccessibleChatThreads(reader)).find(row => row.clientId === clientId)?.partnerName).toBe('Synthetic athlete')
        await db.query(`update public.trainer_professional_profiles set published_data=null, published_at=null where trainer_id=auth.uid()`)
        await actor(clientUserId)
        expect(await names()).toMatchObject({ card: 'Тренер', chat: 'Тренер' })
      } finally {
        await db.query('rollback')
        db.release()
      }
    })

    describe('trainer profile first-write concurrency', () => {
      let photoPool: PgDatabasePool
      let profileId: string
      let session: YandexActorSession
      const draft: TrainerProfileDraft = {
        displayName: 'Synthetic trainer', bio: '', specialties: [], city: '',
        metroStationIds: [], customLocations: [], trainingModes: [],
        experienceStartYear: null, education: '', formats: '', price: '',
        acceptingClients: false, avatarDataUrl: null, photos: [], certificates: [],
      }
      const image = {
        bytes: new Uint8Array([0xff, 0xd8, 0xff]), mimeType: 'image/jpeg' as const,
        width: 1, height: 1, sizeBytes: 3,
      }
      const upload = { image, thumbnail: image }

      function storage() {
        return {
          read: vi.fn().mockResolvedValue(undefined),
          stat: vi.fn().mockResolvedValue(undefined),
          write: vi.fn().mockResolvedValue(undefined),
          remove: vi.fn().mockResolvedValue(undefined),
          sign: vi.fn((_namespace, path: string) => Promise.resolve(`https://storage.example/${path}`)),
        } satisfies MediaObjectStorage
      }

      beforeAll(() => {
        const url = new URL(requireLocalTestDatabaseUrl())
        url.username = 'fit_api'
        url.password = RUNTIME_PASSWORD
        photoPool = new PgDatabasePool({ connectionString: url.toString(), max: 4 })
      })

      beforeEach(async () => {
        const subjectHash = 'ac'.repeat(32)
        const registration = await new DatabaseYandexNativeRegistrar(photoPool).register(subjectHash, {
          accountRole: 'trainer', firstName: 'Synthetic trainer', timezone: 'Europe/Moscow',
        })
        profileId = registration.profileId
        await ownerPool?.query('delete from public.trainer_professional_profiles where trainer_id = $1', [profileId])
        const issued = await new DatabaseYandexAppSessionIssuer(photoPool).issue(subjectHash)
        if (issued === undefined) throw new Error('Synthetic session was not issued')
        session = { accessMode: 'read_write', token: issued.session.token }
      })

      afterEach(async () => {
        await ownerPool?.query('delete from public.trainers where profile_id = $1', [profileId])
        await ownerPool?.query('delete from public.profiles where id = $1', [profileId])
      })

      afterAll(async () => { await photoPool.end() })

      it('preserves both simultaneous first uploads', async () => {
        const media = storage()
        const profiles = new DatabasePilotTrainerProfiles(synchronizeFirstProfileReads(photoPool, 2), media)
        const responses = await Promise.all([
          profiles.uploadPhoto(session, draft, upload, false),
          profiles.uploadPhoto(session, draft, upload, false),
        ])
        const saved = await profiles.getOwn(session)
        expect(saved?.draft.photos).toHaveLength(2)
        expect(saved?.version).toBe(2)
        expect(responses.map((response) => response.version).sort()).toEqual([1, 2])
        expect(new Set(saved?.draft.photos.map((photo) => photo.id)).size).toBe(2)
        expect(media.write).toHaveBeenCalledTimes(4)
        expect(media.remove).not.toHaveBeenCalled()
      })

      it('preserves a first upload when a draft is saved concurrently', async () => {
        const profiles = new DatabasePilotTrainerProfiles(synchronizeFirstProfileReads(photoPool, 2), storage())
        await Promise.all([
          profiles.uploadPhoto(session, draft, upload, false),
          profiles.saveDraft(session, { ...draft, bio: 'Concurrent draft' }),
        ])
        expect((await profiles.getOwn(session))?.draft.photos).toHaveLength(1)
      })

      it('enforces the three-photo limit across simultaneous first uploads', async () => {
        const media = storage()
        const profiles = new DatabasePilotTrainerProfiles(synchronizeFirstProfileReads(photoPool, 4), media)
        const results = await Promise.allSettled(Array.from({ length: 4 }, () => (
          profiles.uploadPhoto(session, draft, upload, false)
        )))
        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3)
        const rejected = results.filter((result) => result.status === 'rejected')
        expect(rejected).toHaveLength(1)
        expect(rejected[0]).toMatchObject({ reason: { failure: 'limit_reached' } })
        expect((await profiles.getOwn(session))?.draft.photos).toHaveLength(3)
        expect(media.remove).toHaveBeenCalledTimes(2)
      })

      it('rolls back a newly created profile and removes files when metadata update fails', async () => {
        const failingPool: DatabasePool = {
          connect: async () => {
            const connection = await photoPool.connect()
            return {
              query: <Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]) => {
                if (text.includes('update public.trainer_professional_profiles')) {
                  throw new Error('Synthetic metadata failure')
                }
                return connection.query<Row>(text, values)
              },
              release: () => connection.release(),
            }
          },
          end: () => photoPool.end(),
        }
        const media = storage()
        const profiles = new DatabasePilotTrainerProfiles(failingPool, media)
        await expect(profiles.uploadPhoto(session, draft, upload, false)).rejects.toThrow('Synthetic metadata failure')
        expect(await profiles.getOwn(session)).toBeNull()
        expect(media.write).toHaveBeenCalledTimes(2)
        expect(media.remove).toHaveBeenCalledTimes(2)
      })

      it('keeps the first draft version and ignores client-supplied photo references', async () => {
        const profiles = new DatabasePilotTrainerProfiles(photoPool, storage())
        const saved = await profiles.saveDraft(session, {
          ...draft,
          photos: [{
            id: '11111111-1111-4111-8111-111111111111', url: null,
            thumbnailUrl: 'https://untrusted.example/photo.jpg', mimeType: 'image/jpeg', width: 1, height: 1,
          }],
        })
        expect(saved.version).toBe(1)
        expect(saved.draft.photos).toEqual([])
        expect(saved.published).toBeNull()
      })
    })

    it('binds only the native Yandex login for the second Lime trainer', async () => {
      if (ownerPool === undefined) throw new Error('Owner pool is not ready')

      const emailHash = 'a2b96a2c9a67d0a1f70028b5466bf279aa2834149e9a4a0940882e7e1337703f'
      const loginHash = '1a13619899d89af007676a24b698ad3685b9e6a48cc27c84bad16927b7a2d581'
      const firstTrainerHash = '9efabf271d2433836f53f4efad98e31ae12e2283cae536eb9b1d800a2e734b71'
      const subjectHash = randomBytes(32).toString('hex')
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        for (const table of [
          'app_private.trainer_schedule_v2_allowlist',
          'app_private.fit_lime_pilot_allowlist',
        ]) {
          const result = await connection.query<{ login_sha256: string }>(
            `select login_sha256 from ${table} order by login_sha256`,
          )
          expect(result.rows.map((row) => row.login_sha256).sort())
            .toEqual([firstTrainerHash, loginHash].sort())
          expect(result.rows.some((row) => row.login_sha256 === emailHash)).toBe(false)
        }

        const profile = await connection.query<{ id: string }>(
          `insert into public.profiles (account_role)
           values ('trainer') returning id`,
        )
        const profileId = profile.rows[0]?.id
        if (profileId === undefined) throw new Error('Synthetic trainer was not created')
        await connection.query(
          'insert into public.trainers (profile_id) values ($1)',
          [profileId],
        )
        await connection.query(
          `insert into app_private.auth_identities
             (provider, provider_subject_sha256, profile_id)
           values ('yandex', $1, $2)`, [subjectHash, profileId],
        )

        const bind = async (functionName: string, hash: string) => {
          const result = await connection.query<{ bound: boolean }>(
            `select app_private.${functionName}($1, $2) as bound`,
            [subjectHash, hash],
          )
          return result.rows[0]?.bound
        }
        expect(await bind('activate_trainer_schedule_v2_for_yandex_login', emailHash)).toBe(false)
        expect(await bind('bind_fit_lime_for_yandex_login', emailHash)).toBe(false)
        expect(await bind('activate_trainer_schedule_v2_for_yandex_login', loginHash)).toBe(true)
        expect(await bind('bind_fit_lime_for_yandex_login', loginHash)).toBe(true)
        await connection.query(
          `select set_config('request.jwt.claim.sub', $1, true)`, [profileId],
        )
        const flags = await connection.query<{ schedule: boolean; lime: boolean }>(
          `select app_private.trainer_schedule_v2_enabled() as schedule,
                  app_private.fit_lime_enabled() as lime`,
        )
        expect(flags.rows[0]).toEqual({ schedule: true, lime: true })
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('binds all three reviewed trainers and isolates other identities, clients and a disabled Lime flag', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const connection = await ownerPool.connect()
      const logins = [
        '9efabf271d2433836f53f4efad98e31ae12e2283cae536eb9b1d800a2e734b71',
        '1a13619899d89af007676a24b698ad3685b9e6a48cc27c84bad16927b7a2d581',
        'd'.repeat(64),
      ]
      const profiles = Array.from({ length: 5 }, () => randomUUID())
      const subjects = Array.from({ length: 5 }, () => randomBytes(32).toString('hex'))
      const bind = async (functionName: string, subject: string, login: string) =>
        (await connection.query<{ bound: boolean }>(
          `select app_private.${functionName}($1, $2) as bound`, [subject, login],
        )).rows[0]?.bound
      const flags = async (profileId: string) => {
        await connection.query("select set_config('request.jwt.claim.sub', $1, true)", [profileId])
        return (await connection.query<{ schedule: boolean; lime: boolean }>(
          'select app_private.trainer_schedule_v2_enabled() as schedule, app_private.fit_lime_enabled() as lime',
        )).rows[0]
      }
      try {
        await connection.query('begin')
        await connection.query('savepoint runtime_cannot_extend')
        await connection.query('set local role fit_api')
        await expect(connection.query('select * from app_private.add_reviewed_trainer_lime_login($1)', [logins[2]]))
          .rejects.toMatchObject({ code: '42501' })
        await connection.query('rollback to savepoint runtime_cannot_extend')
        const enroll = () => connection.query<{ approved_rows: number; added: boolean }>('select * from app_private.add_reviewed_trainer_lime_login($1)', [logins[2]])
        expect((await enroll()).rows[0]).toEqual({ approved_rows: 3, added: true })
        expect((await enroll()).rows[0]).toEqual({ approved_rows: 3, added: false })
        await connection.query('savepoint fourth_trainer_blocked')
        await expect(connection.query('select * from app_private.add_reviewed_trainer_lime_login($1)', ['e'.repeat(64)]))
          .rejects.toMatchObject({ code: 'PT409' })
        await connection.query('rollback to savepoint fourth_trainer_blocked')
        for (const [index, profile] of profiles.entries()) {
          await connection.query('insert into public.profiles (id, account_role) values ($1, $2)', [profile, index === 4 ? 'client' : 'trainer'])
          if (index < 4) await connection.query('insert into public.trainers (profile_id) values ($1)', [profile])
          await connection.query("insert into app_private.auth_identities (provider, provider_subject_sha256, profile_id) values ('yandex', $1, $2)", [subjects[index], profile])
        }

        // A client's identity cannot occupy the third trainer's pilot row.
        for (const functionName of ['activate_trainer_schedule_v2_for_yandex_login', 'bind_fit_lime_for_yandex_login']) {
          expect(await bind(functionName, subjects[4]!, logins[2]!)).toBe(false)
          expect(await bind(functionName, subjects[2]!, 'e'.repeat(64))).toBe(false)
          expect(await bind(functionName, subjects[2]!, 'f'.repeat(64))).toBe(false)
        }
        for (const [index, login] of logins.entries()) {
          expect(await bind('activate_trainer_schedule_v2_for_yandex_login', subjects[index]!, login)).toBe(true)
          expect(await bind('bind_fit_lime_for_yandex_login', subjects[index]!, login)).toBe(true)
        }
        for (const profile of profiles.slice(0, 3)) expect(await flags(profile)).toEqual({ schedule: true, lime: true })
        for (const profile of profiles.slice(3)) expect(await flags(profile)).toEqual({ schedule: false, lime: false })
        const count = await connection.query<{ count: number }>("select count(*)::integer as count from app_private.user_experiment_assignments where experiment_key = 'trainer_schedule_v2' and enabled")
        expect(count.rows[0]?.count).toBe(3)

        // A different trainer cannot reuse a bound login or use an unknown key.
        for (const functionName of ['activate_trainer_schedule_v2_for_yandex_login', 'bind_fit_lime_for_yandex_login']) {
          expect(await bind(functionName, subjects[3]!, logins[2]!)).toBe(false)
          expect(await bind(functionName, subjects[3]!, randomBytes(32).toString('hex'))).toBe(false)
        }
        await connection.query('update app_private.fit_lime_pilot_allowlist set enabled = false where login_sha256 = $1', [logins[2]])
        expect((await enroll()).rows[0]).toEqual({ approved_rows: 3, added: false })
        expect(await bind('bind_fit_lime_for_yandex_login', subjects[2]!, logins[2]!)).toBe(true)
        expect(await flags(profiles[2]!)).toEqual({ schedule: true, lime: false })
        for (const profile of profiles.slice(0, 2)) expect(await flags(profile)).toEqual({ schedule: true, lime: true })
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('keeps Lime pilots on installation and provides role-scoped all/off controls with owner-only rollback', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const connection = await ownerPool.connect()
      const clientId = randomUUID()
      const trainerId = randomUUID()
      const newClientId = randomUUID()
      const readFlags = async (id: string) => {
        await connection.query("select set_config('request.jwt.claim.sub', $1, true)", [id])
        await connection.query('set local role fit_api')
        const result = (await connection.query<{ client: boolean; trainer: boolean; schedule: boolean }>('select app_private.client_lime_enabled() client, app_private.fit_lime_enabled() trainer, app_private.trainer_schedule_v2_enabled() schedule')).rows[0]
        await connection.query('reset role')
        return result
      }
      const setMode = async (target: string, mode: string, revision: number) =>
        (await connection.query<{ client_mode: string; trainer_mode: string; schedule_mode: string; revision: number }>('select * from app_private.set_lime_rollout_mode($1, $2, $3)', [target, mode, revision])).rows[0]
      try {
        await connection.query('begin')
        expect((await connection.query('select client_mode, trainer_mode, schedule_mode, revision from app_private.lime_rollout_controls')).rows[0])
          .toEqual({ client_mode: 'pilot', trainer_mode: 'pilot', schedule_mode: 'pilot', revision: 0 })
        await connection.query("insert into public.profiles (id, account_role) values ($1, 'client'), ($2, 'trainer')", [clientId, trainerId])
        expect(await readFlags(clientId)).toEqual({ client: false, trainer: false, schedule: false })
        expect(await readFlags(trainerId)).toEqual({ client: false, trainer: false, schedule: false })
        for (const sql of ['select * from app_private.lime_rollout_controls', "select * from app_private.set_lime_rollout_mode('client', 'all', 0)"] ) {
          await connection.query('savepoint forbidden')
          await connection.query('set local role fit_api')
          await expect(connection.query(sql)).rejects.toMatchObject({ code: '42501' })
          await connection.query('rollback to savepoint forbidden')
        }
        expect(await setMode('client', 'all', 0)).toEqual({ client_mode: 'all', trainer_mode: 'pilot', schedule_mode: 'pilot', revision: 1 })
        expect(await readFlags(clientId)).toEqual({ client: true, trainer: false, schedule: false })
        expect(await readFlags(trainerId)).toEqual({ client: false, trainer: false, schedule: false })
        await connection.query("insert into public.profiles (id, account_role) values ($1, 'client')", [newClientId])
        expect(await readFlags(newClientId)).toEqual({ client: true, trainer: false, schedule: false })
        expect(await readFlags(randomUUID())).toEqual({ client: false, trainer: false, schedule: false })
        await connection.query('savepoint stale')
        await expect(setMode('trainer', 'all', 0)).rejects.toMatchObject({ code: 'PT409' })
        await connection.query('rollback to savepoint stale')
        expect(await setMode('trainer', 'all', 1)).toEqual({ client_mode: 'all', trainer_mode: 'all', schedule_mode: 'all', revision: 2 })
        expect(await readFlags(trainerId)).toEqual({ client: false, trainer: true, schedule: true })
        expect(await readFlags(clientId)).toEqual({ client: true, trainer: false, schedule: false })
        await connection.query('savepoint dependency')
        await expect(setMode('trainer-schedule', 'off', 2)).rejects.toMatchObject({ code: 'PT409' })
        await connection.query('rollback to savepoint dependency')
        expect(await setMode('trainer', 'off', 2)).toEqual({ client_mode: 'all', trainer_mode: 'off', schedule_mode: 'all', revision: 3 })
        expect(await readFlags(trainerId)).toEqual({ client: false, trainer: false, schedule: true })
        await setMode('client', 'off', 3)
        expect(await readFlags(clientId)).toEqual({ client: false, trainer: false, schedule: false })
        // Re-entry cannot reset these controls: the login binder never writes this table.
        await connection.query("select set_config('request.jwt.claim.sub', $1, true)", [clientId])
        expect(await readFlags(clientId)).toEqual({ client: false, trainer: false, schedule: false })
        await setMode('client', 'pilot', 4)
        await setMode('trainer', 'pilot', 5)
        await setMode('trainer-schedule', 'pilot', 6)
        expect(await readFlags(trainerId)).toEqual({ client: false, trainer: false, schedule: false })
        await connection.query('delete from app_private.lime_rollout_controls')
        expect(await readFlags(clientId)).toEqual({ client: false, trainer: false, schedule: false })
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('binds Client Lime only to the verified native login and keeps rollback and trainer isolation', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const connection = await ownerPool.connect()
      const login = 'c04908d54f928f24a1d3d2d53b666a78546a4e0ab6306a250b48863fc463a488'
      const clientProfile = randomUUID()
      const otherProfile = randomUUID()
      const subject = randomBytes(32).toString('hex')
      const otherSubject = randomBytes(32).toString('hex')
      try {
        await connection.query('begin')
        await connection.query(`insert into public.profiles (id, account_role) values ($1, 'client'), ($2, 'client')`, [clientProfile, otherProfile])
        await connection.query(`insert into public.clients (trainer_id, auth_user_id, full_name) values ($1, $2, 'Client Lime fixture'), ($1, $3, 'Other fixture')`, [ACTOR_ID, clientProfile, otherProfile])
        await connection.query(`insert into app_private.auth_identities (provider, provider_subject_sha256, profile_id) values ('yandex', $1, $2), ('yandex', $3, $4)`, [subject, clientProfile, otherSubject, otherProfile])
        const bind = async (subjectHash: string, loginHash: string) => (await connection.query<{ bound: boolean }>(
          'select app_private.bind_client_lime_for_yandex_login($1, $2) bound', [subjectHash, loginHash],
        )).rows[0]?.bound
        expect(await bind(subject, 'a'.repeat(64))).toBe(false)
        expect(await bind(PILOT_SUBJECT_HASH, login)).toBe(false) // trainer role
        expect(await bind(subject, login)).toBe(true)
        expect(await bind(otherSubject, login)).toBe(false) // no reassignment
        await connection.query(`select set_config('request.jwt.claim.sub', $1, true)`, [clientProfile])
        await connection.query('set local role fit_api')
        const flags = await connection.query<{ client: boolean; trainer: boolean }>(
          'select app_private.client_lime_enabled() client, app_private.fit_lime_enabled() trainer',
        )
        expect(flags.rows[0]).toEqual({ client: true, trainer: false })
        await connection.query('reset role')
        await connection.query(`select set_config('request.jwt.claim.sub', $1, true)`, [otherProfile])
        expect((await connection.query<{ enabled: boolean }>('select app_private.client_lime_enabled() enabled')).rows[0]?.enabled).toBe(false)
        await connection.query('update app_private.client_lime_pilot_allowlist set enabled = false')
        expect(await bind(subject, login)).toBe(true)
        await connection.query(`select set_config('request.jwt.claim.sub', $1, true)`, [clientProfile])
        expect((await connection.query<{ enabled: boolean }>('select app_private.client_lime_enabled() enabled')).rows[0]?.enabled).toBe(false)
        expect((await connection.query<{ count: number }>('select count(*)::int count from app_private.client_lime_pilot_allowlist')).rows[0]?.count).toBe(1)
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('binds assistant feature links to only the reviewed Yandex login and supports an immediate kill switch', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const connection = await ownerPool.connect()
      const reviewedLogin = 'f0afe245c0ed9fd6c2447048feb3b620175e5a887c7a7c50283aba9408139904'
      const mistypedLogin = 'cb34df8e58e7ee2b8e26a5adf3244394f3a599616f5d7a607fd4a38b0ae754e3'
      const profileId = randomUUID()
      const otherProfileId = randomUUID()
      const subject = randomBytes(32).toString('hex')
      const otherSubject = randomBytes(32).toString('hex')
      try {
        await connection.query('begin')
        await connection.query(
          `insert into public.profiles (id, account_role)
           values ($1, 'client'), ($2, 'client')`,
          [profileId, otherProfileId],
        )
        await connection.query(
          `insert into app_private.auth_identities
             (provider, provider_subject_sha256, profile_id)
           values ('yandex', $1, $2), ('yandex', $3, $4)`,
          [subject, profileId, otherSubject, otherProfileId],
        )
        const bind = async (subjectHash: string, loginHash: string) => (await connection.query<{ bound: boolean }>(
          'select app_private.bind_assistant_feature_links_for_yandex_login($1, $2) bound',
          [subjectHash, loginHash],
        )).rows[0]?.bound

        expect(await bind(subject, mistypedLogin)).toBe(false)
        expect(await bind(subject, 'a'.repeat(64))).toBe(false)
        expect(await bind(subject, reviewedLogin)).toBe(true)
        expect(await bind(otherSubject, reviewedLogin)).toBe(false)

        await connection.query(`select set_config('request.jwt.claim.sub', $1, true)`, [profileId])
        await connection.query('set local role fit_api')
        expect((await connection.query<{ enabled: boolean }>(
          'select app_private.assistant_feature_links_enabled() enabled',
        )).rows[0]?.enabled).toBe(true)
        await connection.query('reset role')

        await connection.query('update app_private.assistant_feature_links_pilot_allowlist set enabled = false')
        await connection.query('set local role fit_api')
        expect((await connection.query<{ enabled: boolean }>(
          'select app_private.assistant_feature_links_enabled() enabled',
        )).rows[0]?.enabled).toBe(false)
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('seeds exactly two isolated calendars once, enforces actor RLS and protects edited fixtures', async () => {
      if (!ownerPool || !enrollmentPool || !runtimePool) throw new Error('Pools not ready')
      const pilotIds = [randomUUID(), randomUUID()]
      const tables = ['app_private.fit_lime_pilot_allowlist', 'app_private.trainer_schedule_v2_allowlist']
      const saved: Array<Array<{ login_sha256: string; profile_id: string | null; enabled: boolean }>> = []
      for (const table of tables) saved.push((await ownerPool.query<{ login_sha256: string; profile_id: string | null; enabled: boolean }>(`select login_sha256, profile_id, ${table.includes('fit_lime') ? 'enabled' : 'true as enabled'} from ${table}`)).rows)
      const manager = new DatabaseFitLimeCalendarManager(enrollmentPool)
      try {
        for (const table of tables) await ownerPool.query(`update ${table} set profile_id = null`)
        await expect(manager.apply('seed')).rejects.toBeInstanceOf(FitLimeCalendarNotReadyError)
        expect((await ownerPool.query<{ count: number }>('select count(*)::int count from app_private.fit_lime_calendar_batches')).rows[0]?.count).toBe(0)
        for (const [index, id] of pilotIds.entries()) {
          await ownerPool.query(`insert into public.profiles(id, first_name, account_role, timezone) values ($1, 'Calendar fixture owner', 'trainer', 'Europe/Moscow')`, [id])
          await ownerPool.query('insert into public.trainers(profile_id) values ($1)', [id])
          for (const table of tables) await ownerPool.query(`update ${table} set profile_id = $1${table.includes('fit_lime') ? ', enabled = true' : ''} where login_sha256 = $2`, [id, FIT_LIME_CALENDAR_LOGINS[index]])
          await ownerPool.query(`insert into app_private.user_experiment_assignments (profile_id, experiment_key, enabled) values ($1, 'trainer_schedule_v2', true)`, [id])
        }
        const metricsSql = `select to_jsonb(a) - 'refreshed_at' result from analytics.trainer_overview a where trainer_id = any($1::uuid[]) order by trainer_id`
        const beforeMetrics = (await ownerPool.query(metricsSql, [pilotIds])).rows
        const result = await manager.apply('seed')
        expect(result.created).toBe(true)
        expect(result.isolated).toBe(true)
        expect(result.trainers).toHaveLength(2)
        for (const item of result.trainers) expect(item).toMatchObject({ clients: 15, workouts: 60, visible: 60, active: 1, cleaned: false })
        expect((await ownerPool.query(metricsSql, [pilotIds])).rows).toEqual(beforeMetrics)
        expect((await manager.apply('seed')).created).toBe(false)
        const seedClients = (await ownerPool.query<{ client_id: string }>('select client_id from app_private.fit_lime_calendar_clients')).rows.map((item) => item.client_id)
        for (const id of pilotIds) {
          const roster = await withActorTransaction(runtimePool, id, readAccessibleClients)
          expect(roster.clients).toHaveLength(15)
          expect(roster.clients.every((item) => !item.hasAccount && !/демо|тест/i.test(item.fullName))).toBe(true)
          const data = await withActorTransaction(runtimePool, id, readAccessibleTrainingData)
          expect(data.workouts).toHaveLength(60)
          expect(data.workouts.every((item) => item.trainerId === id)).toBe(true)
          expect(data.workouts.some((item) => item.exercises.length > 0)).toBe(true)
          expect(data.workouts.some((item) => item.exercises.length === 0)).toBe(true)
        }
        const other = await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleClients)
        expect(other.clients.some((item) => seedClients.includes(item.id))).toBe(false)
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select * from app_private.fit_lime_calendar_clients'))).rejects.toThrow()
        await expect(ownerPool.query('update public.clients set auth_user_id = $1 where id = $2', [OTHER_ACTOR_ID, seedClients[0]])).rejects.toThrow('synthetic_client_identity_is_fixed')
        const seededWorkout = (await ownerPool.query<{ id: string; client_id: string; trainer_id: string }>(`select w.id, w.client_id, w.trainer_id from public.workouts w join app_private.fit_lime_calendar_workouts f on f.workout_id = w.id limit 1`)).rows[0]!
        await expect(ownerPool.query('update public.workouts set client_id = $1 where id = $2', [seedClients.find((id) => id !== seededWorkout.client_id), seededWorkout.id])).rejects.toThrow('synthetic_workout_partition_is_fixed')
        await ownerPool.query(`update public.workouts set title = 'Сохранённая пользовательская правка', version = version + 1 where id = $1`, [seededWorkout.id])
        expect((await manager.apply('seed')).created).toBe(false)
        expect((await ownerPool.query<{ title: string }>('select title from public.workouts where id = $1', [seededWorkout.id])).rows[0]?.title).toBe('Сохранённая пользовательская правка')
        await expect(manager.apply('cleanup')).rejects.toBeInstanceOf(FitLimeCalendarNotReadyError)
        expect((await manager.apply('inspect')).trainers.every((item) => item.visible === 60)).toBe(true)
        await ownerPool.query('update public.workouts set version = 1 where id = $1', [seededWorkout.id])
        expect((await manager.apply('cleanup')).trainers.every((item) => item.visible === 0 && item.cleaned)).toBe(true)
        expect((await manager.apply('cleanup')).trainers.every((item) => item.cleaned)).toBe(true)
        await expect(manager.apply('seed')).rejects.toBeInstanceOf(FitLimeCalendarNotReadyError)
      } finally {
        // Only this test's two newly generated owner IDs in a localhost-only DB.
        await ownerPool.query(`delete from app_private.fit_lime_calendar_workouts f using public.workouts w where w.id = f.workout_id and w.trainer_id = any($1::uuid[])`, [pilotIds])
        await ownerPool.query('delete from public.workouts where trainer_id = any($1::uuid[])', [pilotIds])
        await ownerPool.query('delete from app_private.fit_lime_calendar_clients where trainer_id = any($1::uuid[])', [pilotIds])
        await ownerPool.query('delete from app_private.fit_lime_calendar_batches where trainer_id = any($1::uuid[])', [pilotIds])
        await ownerPool.query('delete from public.client_trainer_relationships where trainer_id = any($1::uuid[])', [pilotIds])
        await ownerPool.query('delete from public.clients where trainer_id = any($1::uuid[])', [pilotIds])
        for (const [index, table] of tables.entries()) {
          await ownerPool.query(`update ${table} set profile_id = null`)
          for (const row of saved[index] ?? []) {
            if (table.includes('fit_lime')) await ownerPool.query(`update ${table} set profile_id = $1, enabled = $2 where login_sha256 = $3`, [row.profile_id, row.enabled, row.login_sha256])
            else await ownerPool.query(`update ${table} set profile_id = $1 where login_sha256 = $2`, [row.profile_id, row.login_sha256])
          }
        }
        await ownerPool.query('delete from public.trainers where profile_id = any($1::uuid[])', [pilotIds])
        await ownerPool.query('delete from public.profiles where id = any($1::uuid[])', [pilotIds])
      }
    })

    it('recovers after PostgreSQL terminates an idle pooled connection', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const pool = new PgDatabasePool({
        connectionString: requireLocalTestDatabaseUrl(),
        max: 1,
        idleTimeoutMillis: 0,
      })
      let reportError: (message: string) => void = () => undefined
      const idleError = new Promise<string>((resolve) => { reportError = resolve })
      const warn = vi.spyOn(console, 'warn').mockImplementation((message: unknown) => {
        if (typeof message === 'string') reportError(message)
      })
      try {
        const connection = await pool.connect()
        const rows = await connection.query<{ pid: number }>('select pg_backend_pid() as pid')
        connection.release()
        const pid = rows[0]?.pid
        if (pid === undefined) throw new Error('Missing backend PID')

        const terminated = await ownerPool.query<{ terminated: boolean }>(
          'select pg_terminate_backend($1) as terminated', [pid],
        )
        expect(terminated.rows[0]?.terminated).toBe(true)
        expect(JSON.parse(await idleError)).toMatchObject({
          event: 'database_pool_idle_error',
          databaseErrorCode: '57P01',
        })

        const recovered = await pool.connect()
        try {
          const result = await recovered.query<{ pid: number; value: number }>(
            'select pg_backend_pid() as pid, 1 as value',
          )
          expect(result[0]?.value).toBe(1)
          expect(result[0]?.pid).not.toBe(pid)
        } finally {
          recovered.release()
        }
      } finally {
        warn.mockRestore()
        await pool.end()
      }
    })

    it('grants only curated operational views and revokes them idempotently', async () => {
      if (ownerPool === undefined || enrollmentPool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(`
        do $$
        begin
          if not exists (
            select 1 from pg_catalog.pg_roles where rolname = '${READER_ROLE}'
          ) then
            create role ${READER_ROLE} login password '${READER_PASSWORD}';
          else
            alter role ${READER_ROLE} login password '${READER_PASSWORD}';
          end if;
        end
        $$;
      `)

      const manager = new DatabaseStageDatabaseReaderAccessManager(enrollmentPool)
      const readerUrl = new URL(requireLocalTestDatabaseUrl())
      readerUrl.username = READER_ROLE
      readerUrl.password = READER_PASSWORD
      const readerPool = new Pool({ connectionString: readerUrl.toString(), max: 1 })

      try {
        await manager.setAccess('grant', READER_ROLE)
        await manager.setAccess('grant', READER_ROLE)

        const visibleProfiles = await readerPool.query(
          'select id from ops_readonly.profiles where id = $1',
          [ACTOR_ID],
        )
        expect(visibleProfiles.rows).toEqual([{ id: ACTOR_ID }])
        await expect(readerPool.query(
          'select id from ops_readonly.app_feedback limit 0',
        )).resolves.toMatchObject({ rows: [] })

        const clientColumns = await readerPool.query<{ column_name: string }>(
          `
            select column_name
            from information_schema.columns
            where table_schema = 'ops_readonly' and table_name = 'clients'
            order by ordinal_position
          `,
        )
        expect(clientColumns.rows.map((row) => row.column_name)).toEqual([
          'id',
          'trainer_id',
          'auth_user_id',
          'archived_at',
          'version',
          'created_at',
          'updated_at',
        ])

        await expect(readerPool.query('select id from public.profiles'))
          .rejects.toMatchObject({ code: '42501' })
        await expect(readerPool.query(
          'select profile_id from app_private.auth_identities',
        )).rejects.toMatchObject({ code: '42501' })
        await expect(readerPool.query(
          `update ops_readonly.profiles set timezone = 'UTC' where id = $1`,
          [ACTOR_ID],
        )).rejects.toMatchObject({ code: '42501' })

        await manager.setAccess('revoke', READER_ROLE)
        await manager.setAccess('revoke', READER_ROLE)
        await expect(readerPool.query('select id from ops_readonly.profiles'))
          .rejects.toMatchObject({ code: '42501' })

        await ownerPool.query(`alter role ${READER_ROLE} bypassrls`)
        try {
          await expect(manager.setAccess('grant', READER_ROLE))
            .rejects.toBeInstanceOf(StageDatabaseReaderNotReadyError)
        } finally {
          await ownerPool.query(`alter role ${READER_ROLE} nobypassrls`)
        }
      } finally {
        await readerPool.end()
        await manager.setAccess('revoke', READER_ROLE)
        await ownerPool.query(`drop role if exists ${READER_ROLE}`)
      }
    })

    it('exposes the internal UUID through auth.uid only in one transaction', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      expect(await readActor(runtimePool)).toBeNull()

      const actorInsideTransaction = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        async (client) => {
          const rows = await client.query<ActorRow>(
            'select auth.uid() as actor_id',
          )
          return rows[0]?.actor_id ?? null
        },
      )

      expect(actorInsideTransaction).toBe(ACTOR_ID)
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('keeps legal acceptance and deletion requests idempotent and actor-scoped', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(
        'delete from public.account_deletion_requests where user_id = any($1::uuid[])',
        [[ACTOR_ID, OTHER_ACTOR_ID]],
      )
      await ownerPool.query(
        'delete from public.user_legal_acceptances where user_id = any($1::uuid[])',
        [[ACTOR_ID, OTHER_ACTOR_ID]],
      )

      try {
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          readLegalAcceptance(client, CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION)))
          .resolves.toEqual({ accepted: false, acceptedAt: null })

        const acceptedAt = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          acceptLegalDocuments(
            client,
            CURRENT_TERMS_VERSION,
            CURRENT_PRIVACY_VERSION,
            'existing_user',
          ))
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          acceptLegalDocuments(
            client,
            CURRENT_TERMS_VERSION,
            CURRENT_PRIVACY_VERSION,
            'existing_user',
          ))).resolves.toBe(acceptedAt)

        const acceptanceCount = await ownerPool.query<CountRow>(
          `select count(*)::integer count
           from public.user_legal_acceptances
           where user_id = $1 and terms_version = $2 and privacy_version = $3`,
          [ACTOR_ID, CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION],
        )
        expect(acceptanceCount.rows[0]?.count).toBe(1)
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          readLegalAcceptance(client, CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION)))
          .resolves.toEqual({ accepted: false, acceptedAt: null })
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          client.query(
            `insert into public.user_legal_acceptances (
               user_id, terms_version, privacy_version, source
             ) values ($1, $2, $3, 'existing_user')`,
            [ACTOR_ID, CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION],
          ))).rejects.toMatchObject({ code: '42501' })

        const deletionRequestId = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          requestAccountDeletion,
        )
        await expect(withActorTransaction(runtimePool, ACTOR_ID, requestAccountDeletion))
          .resolves.toBe(deletionRequestId)
        await expect(withActorTransaction(runtimePool, ACTOR_ID, readAccountDeletionRequest))
          .resolves.toMatchObject({ id: deletionRequestId, status: 'requested' })
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, readAccountDeletionRequest))
          .resolves.toBeNull()

        await withActorTransaction(runtimePool, ACTOR_ID, cancelAccountDeletionRequest)
        await expect(withActorTransaction(runtimePool, ACTOR_ID, readAccountDeletionRequest))
          .resolves.toBeNull()
        const cancelled = await ownerPool.query<{ status: string } & QueryResultRow>(
          'select status from public.account_deletion_requests where id = $1',
          [deletionRequestId],
        )
        expect(cancelled.rows).toEqual([{ status: 'cancelled' }])
      } finally {
        await ownerPool.query(
          'delete from public.account_deletion_requests where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
        await ownerPool.query(
          'delete from public.user_legal_acceptances where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
      }
    })

    it('maps only an allowlisted Yandex identity to the internal actor', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      const profiles = await withYandexPilotActorTransaction(
        runtimePool,
        PILOT_SUBJECT_HASH,
        async (client) =>
          client.query<ProfileRow>(
            'select first_name from public.profiles order by id',
          ),
      )
      expect(profiles).toEqual([{ first_name: 'Primary actor' }])
      expect(await readActor(runtimePool)).toBeNull()

      await expect(
        withYandexPilotActorTransaction(
          runtimePool,
          OUTSIDE_SUBJECT_HASH,
          () => Promise.resolve(undefined),
        ),
      ).rejects.toBeInstanceOf(PilotAccessDeniedError)
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('issues an opaque session and keeps its client list inside the pilot tenant', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const issuer = new DatabasePilotSessionIssuer(runtimePool)
      const clientsReader = new DatabasePilotClientsReader(runtimePool)
      const connectionsReader = new DatabasePilotConnectionsReader(runtimePool)
      const session = await issuer.issue(PILOT_SUBJECT_HASH)

      expect(session?.profile.id).toBe(ACTOR_ID)
      expect(session?.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      const sessionDigest = session === undefined
        ? undefined
        : hashPilotSessionToken(session.session.token)
      const storedSessions = await ownerPool.query<SessionDigestRow>(
        `
          select token_sha256
          from app_private.yandex_pilot_sessions
          where profile_id = $1 and expires_at > now()
          order by created_at desc
          limit 1
        `,
        [ACTOR_ID],
      )
      expect(storedSessions.rows).toEqual([{ token_sha256: sessionDigest }])
      expect(storedSessions.rows[0]?.token_sha256).not.toBe(session?.session.token)
      await expect(
        clientsReader.readClients(session?.session.token ?? ''),
      ).resolves.toMatchObject({
        accessMode: 'read_only',
        clients: [{ id: CLIENT_ID, fullName: 'Root alias' }],
      })
      await expect(
        connectionsReader.readConnections(session?.session.token ?? ''),
      ).resolves.toMatchObject({
        accessMode: 'read_only',
        memberships: [
          { clientId: CLIENT_ID, trainerId: ACTOR_ID, isRoot: true },
        ],
        invitations: [{ id: ROOT_INVITATION_ID, clientId: CLIENT_ID }],
      })
      expect(await readActor(runtimePool)).toBeNull()

      await ownerPool.query(
        'update app_private.profile_rollout_assignments set enabled = false where profile_id = $1',
        [ACTOR_ID],
      )
      await expect(
        clientsReader.readClients(session?.session.token ?? ''),
      ).rejects.toBeInstanceOf(PilotSessionInvalidError)
      await ownerPool.query(
        'update app_private.profile_rollout_assignments set enabled = true where profile_id = $1',
        [ACTOR_ID],
      )

      await expect(
        issuer.issue(OUTSIDE_SUBJECT_HASH),
      ).rejects.toBeInstanceOf(PilotAccessDeniedError)

      const expiredToken = 'x'.repeat(43)
      const expiredHash = hashPilotSessionToken(expiredToken)
      if (expiredHash === undefined) throw new Error('Expired fixture token is invalid')
      await ownerPool.query(
        `
          insert into app_private.yandex_pilot_sessions (
            token_sha256, profile_id, created_at, expires_at
          ) values ($1, $2, now() - interval '2 minutes', now() - interval '1 minute')
        `,
        [expiredHash, ACTOR_ID],
      )
      await expect(
        clientsReader.readClients(expiredToken),
      ).rejects.toBeInstanceOf(PilotSessionInvalidError)
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('issues and revokes a read-write Yandex app session only for enabled rollout', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const issuer = new DatabaseYandexAppSessionIssuer(runtimePool)
      const revoker = new DatabaseYandexAppSessionRevoker(runtimePool)
      const session = await issuer.issue(APP_SUBJECT_HASH)

      expect(session?.accessMode).toBe('read_write')
      expect(session?.profile.id).toBe(APP_ACTOR_ID)
      expect(session?.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      const sessionDigest = session === undefined
        ? undefined
        : hashPilotSessionToken(session.session.token)
      const storedSessions = await ownerPool.query<SessionDigestRow>(
        `
          select token_sha256
          from app_private.yandex_app_sessions
          where profile_id = $1 and expires_at > now()
          order by created_at desc
          limit 1
        `,
        [APP_ACTOR_ID],
      )
      expect(storedSessions.rows).toEqual([{ token_sha256: sessionDigest }])
      expect(storedSessions.rows[0]?.token_sha256).not.toBe(session?.session.token)

      const resolvedActor = await withYandexAppSessionTransaction(
        runtimePool,
        sessionDigest ?? '',
        async (client) => {
          const rows = await client.query<ActorRow>(
            'select auth.uid() as actor_id',
          )
          return rows[0]?.actor_id ?? null
        },
      )
      expect(resolvedActor).toBe(APP_ACTOR_ID)
      expect(await revoker.revoke(session?.session.token ?? '')).toBe(true)
      await expect(
        withYandexAppSessionTransaction(
          runtimePool,
          sessionDigest ?? '',
          () => Promise.resolve(undefined),
        ),
      ).rejects.toBeInstanceOf(YandexAppSessionInvalidError)

      await ownerPool.query(
        'update app_private.profile_rollout_assignments set enabled = false where profile_id = $1',
        [APP_ACTOR_ID],
      )
      await expect(
        issuer.issue(APP_SUBJECT_HASH),
      ).rejects.toBeInstanceOf(YandexAppSessionDeniedError)
      await ownerPool.query(
        'update app_private.profile_rollout_assignments set enabled = true where profile_id = $1',
        [APP_ACTOR_ID],
      )

      await expect(issuer.issue(PILOT_SUBJECT_HASH)).resolves.toMatchObject({
        accessMode: 'read_write',
        profile: { id: ACTOR_ID },
      })
      await ownerPool.query(
        `update app_private.profile_rollout_assignments
         set target_backend = 'yandex', access_mode = 'read_only', enabled = true
         where profile_id = $1`,
        [ACTOR_ID],
      )
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('registers native trainer and client accounts atomically and idempotently', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const registrar = new DatabaseYandexNativeRegistrar(runtimePool)
      const issuer = new DatabaseYandexAppSessionIssuer(runtimePool)
      const trainer = await registrar.register(NATIVE_TRAINER_SUBJECT_HASH, {
        accountRole: 'trainer',
        firstName: 'Нативный тренер',
        timezone: 'Europe/Moscow',
      })
      const repeated = await registrar.register(NATIVE_TRAINER_SUBJECT_HASH, {
        accountRole: 'client',
        firstName: 'Не перезаписывать',
        timezone: 'Asia/Yekaterinburg',
      })
      const client = await registrar.register(NATIVE_CLIENT_SUBJECT_HASH, {
        accountRole: 'client',
        firstName: 'Нативный клиент',
        timezone: 'Asia/Yekaterinburg',
      })

      expect(repeated).toEqual(trainer)
      expect(client.profileId).not.toBe(trainer.profileId)
      await expect(issuer.issue(NATIVE_TRAINER_SUBJECT_HASH)).resolves.toMatchObject({
        accessMode: 'read_write',
        profile: { id: trainer.profileId, accountRole: 'trainer' },
      })
      await expect(issuer.issue(NATIVE_CLIENT_SUBJECT_HASH)).resolves.toMatchObject({
        accessMode: 'read_write',
        profile: { id: client.profileId, accountRole: 'client', client: null },
      })

      const accounts = await ownerPool.query<{
        account_role: string
        first_name: string
        identity_origin: string
        rollout_access_mode: string
        rollout_enabled: boolean
        rollout_target_backend: string
        trainer_exists: boolean
        client_card_exists: boolean
        acceptance_count: number
        acceptance_privacy_version: string
        acceptance_terms_version: string
      } & QueryResultRow>(
        `select profile.account_role, profile.first_name,
           identity.identity_origin,
           rollout.access_mode rollout_access_mode,
           rollout.target_backend rollout_target_backend,
           rollout.enabled rollout_enabled,
           exists (
             select 1 from public.trainers trainer
             where trainer.profile_id = profile.id
           ) trainer_exists,
           exists (
             select 1 from public.clients client
             where client.auth_user_id = profile.id
           ) client_card_exists,
           (
             select count(*)::int
             from public.user_legal_acceptances acceptance
             where acceptance.user_id = profile.id
               and acceptance.source = 'registration'
           ) acceptance_count
           ,(
             select acceptance.terms_version
             from public.user_legal_acceptances acceptance
             where acceptance.user_id = profile.id
               and acceptance.source = 'registration'
             order by acceptance.accepted_at desc
             limit 1
           ) acceptance_terms_version
           ,(
             select acceptance.privacy_version
             from public.user_legal_acceptances acceptance
             where acceptance.user_id = profile.id
               and acceptance.source = 'registration'
             order by acceptance.accepted_at desc
             limit 1
           ) acceptance_privacy_version
         from public.profiles profile
         join app_private.auth_identities identity
           on identity.profile_id = profile.id and identity.provider = 'yandex'
         join app_private.profile_rollout_assignments rollout
           on rollout.profile_id = profile.id
         where profile.id = any($1::uuid[])
         order by profile.account_role desc`,
        [[trainer.profileId, client.profileId]],
      )
      expect(accounts.rows).toEqual([
        {
          account_role: 'trainer',
          first_name: 'Нативный тренер',
          identity_origin: 'native',
          rollout_access_mode: 'read_write',
          rollout_enabled: true,
          rollout_target_backend: 'yandex',
          trainer_exists: true,
          client_card_exists: false,
          acceptance_count: 1,
          acceptance_privacy_version: CURRENT_PRIVACY_VERSION,
          acceptance_terms_version: CURRENT_TERMS_VERSION,
        },
        {
          account_role: 'client',
          first_name: 'Нативный клиент',
          identity_origin: 'native',
          rollout_access_mode: 'read_write',
          rollout_enabled: true,
          rollout_target_backend: 'yandex',
          trainer_exists: false,
          client_card_exists: false,
          acceptance_count: 1,
          acceptance_privacy_version: CURRENT_PRIVACY_VERSION,
          acceptance_terms_version: CURRENT_TERMS_VERSION,
        },
      ])
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('does not turn an existing linked identity into a native account', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        'update app_private.profile_rollout_assignments set enabled = false where profile_id = $1',
        [APP_ACTOR_ID],
      )
      try {
        const registrar = new DatabaseYandexNativeRegistrar(runtimePool)
        await expect(registrar.register(APP_SUBJECT_HASH, {
          accountRole: 'trainer',
          firstName: 'Не менять',
          timezone: 'Europe/Moscow',
        })).rejects.toMatchObject({ failure: 'conflict' })
        const rollout = await ownerPool.query<{ enabled: boolean } & QueryResultRow>(
          'select enabled from app_private.profile_rollout_assignments where profile_id = $1',
          [APP_ACTOR_ID],
        )
        expect(rollout.rows).toEqual([{ enabled: false }])
      } finally {
        await ownerPool.query(
          'update app_private.profile_rollout_assignments set enabled = true where profile_id = $1',
          [APP_ACTOR_ID],
        )
      }
    })

    it('links Yandex ID to the current FIT actor without granting rollout access', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const linker = new FrozenIdentityLinkFixture(runtimePool)

      await expect(linker.readStatus(LINK_ACTOR)).resolves.toEqual({ linked: false })

      await expect(
        linker.linkActor(LINK_ACTOR, LINK_SUBJECT_HASH),
      ).resolves.toEqual({ profileId: LINK_ACTOR_ID })
      await expect(
        linker.linkActor(LINK_ACTOR, LINK_SUBJECT_HASH),
      ).resolves.toEqual({ profileId: LINK_ACTOR_ID })
      await expect(linker.readStatus(LINK_ACTOR)).resolves.toEqual({ linked: true })

      const linkedIdentities = await ownerPool.query<CountRow>(
        `
          select count(*)::int as count
          from app_private.auth_identities
          where provider = 'yandex'
            and provider_subject_sha256 = $1
            and profile_id = $2
        `,
        [LINK_SUBJECT_HASH, LINK_ACTOR_ID],
      )
      expect(linkedIdentities.rows).toEqual([{ count: 1 }])
      const rolloutRows = await ownerPool.query<CountRow>(
        `
          select count(*)::int as count
          from app_private.profile_rollout_assignments
          where profile_id = $1
        `,
        [LINK_ACTOR_ID],
      )
      expect(rolloutRows.rows).toEqual([{ count: 0 }])

      await expect(
        linker.linkActor({
          profile: {
            ...LINK_ACTOR.profile,
            id: OTHER_ACTOR_ID,
            accountRole: 'client',
          },
        }, LINK_SUBJECT_HASH),
      ).rejects.toBeInstanceOf(YandexAccountLinkError)
      await expect(
        linker.linkActor(LINK_ACTOR, OTHER_LINK_SUBJECT_HASH),
      ).rejects.toBeInstanceOf(YandexAccountLinkError)
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('promotes a linked profile to read-write while issuing its session', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const issuer = new DatabaseYandexAppSessionIssuer(runtimePool)
      await ownerPool.query(
        `insert into app_private.auth_identities (
           provider, provider_subject_sha256, profile_id, identity_origin
         ) values ('yandex', $1, $2, 'linked')
         on conflict (provider, provider_subject_sha256) do update set
           profile_id = excluded.profile_id,
           identity_origin = excluded.identity_origin`,
        [LINK_SUBJECT_HASH, LINK_ACTOR_ID],
      )
      await ownerPool.query(
        'delete from app_private.profile_rollout_assignments where profile_id = $1',
        [LINK_ACTOR_ID],
      )
      try {
        await expect(issuer.issue(LINK_SUBJECT_HASH)).resolves.toMatchObject({
          accessMode: 'read_write',
          profile: { id: LINK_ACTOR_ID, accountRole: 'client' },
        })
        const rollout = await ownerPool.query<{
          access_mode: string
          enabled: boolean
          target_backend: string
        } & QueryResultRow>(
          `select target_backend, access_mode, enabled
           from app_private.profile_rollout_assignments
           where profile_id = $1`,
          [LINK_ACTOR_ID],
        )
        expect(rollout.rows).toEqual([{
          access_mode: 'read_write',
          enabled: true,
          target_backend: 'yandex',
        }])

        await ownerPool.query(
          `update app_private.profile_rollout_assignments
           set target_backend = 'supabase', access_mode = 'read_only', enabled = true
           where profile_id = $1`,
          [LINK_ACTOR_ID],
        )
        await expect(issuer.issue(LINK_SUBJECT_HASH)).resolves.toMatchObject({
          accessMode: 'read_write',
          profile: { id: LINK_ACTOR_ID, accountRole: 'client' },
        })
        const repairedRollout = await ownerPool.query<{
          access_mode: string
          enabled: boolean
          target_backend: string
        } & QueryResultRow>(
          `select target_backend, access_mode, enabled
           from app_private.profile_rollout_assignments
           where profile_id = $1`,
          [LINK_ACTOR_ID],
        )
        expect(repairedRollout.rows).toEqual([{
          access_mode: 'read_write',
          enabled: true,
          target_backend: 'yandex',
        }])
      } finally {
        await ownerPool.query(
          'delete from app_private.yandex_app_sessions where profile_id = $1',
          [LINK_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from app_private.profile_rollout_assignments where profile_id = $1',
          [LINK_ACTOR_ID],
        )
      }
    })

    it('bootstraps the exact current FIT profile before linking Yandex ID', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const linker = new FrozenIdentityLinkFixture(runtimePool)
      await expect(
        linker.linkActor(BOOTSTRAP_LINK_ACTOR, BOOTSTRAP_LINK_SUBJECT_HASH),
      ).resolves.toEqual({ profileId: BOOTSTRAP_LINK_ACTOR_ID })

      const profiles = await ownerPool.query<{
        account_role: string
        created_at: Date
        first_name: string | null
        last_name: string | null
        timezone: string
        updated_at: Date
      } & QueryResultRow>(
        `select first_name, last_name, timezone, account_role, created_at, updated_at
         from public.profiles where id = $1`,
        [BOOTSTRAP_LINK_ACTOR_ID],
      )
      expect(profiles.rows).toHaveLength(1)
      expect(profiles.rows[0]).toMatchObject({
        first_name: BOOTSTRAP_LINK_ACTOR.profile.firstName,
        last_name: BOOTSTRAP_LINK_ACTOR.profile.lastName,
        timezone: BOOTSTRAP_LINK_ACTOR.profile.timezone,
        account_role: BOOTSTRAP_LINK_ACTOR.profile.accountRole,
      })
      expect(profiles.rows[0]?.created_at.toISOString())
        .toBe(BOOTSTRAP_LINK_ACTOR.profile.createdAt)
      expect(profiles.rows[0]?.updated_at.toISOString())
        .toBe(BOOTSTRAP_LINK_ACTOR.profile.updatedAt)

      const trainers = await ownerPool.query<{
        created_at: Date
        profile_id: string
        updated_at: Date
      } & QueryResultRow>(
        `select profile_id, created_at, updated_at
         from public.trainers where profile_id = $1`,
        [BOOTSTRAP_LINK_ACTOR_ID],
      )
      expect(trainers.rows).toHaveLength(1)
      expect(trainers.rows[0]?.profile_id).toBe(BOOTSTRAP_LINK_ACTOR_ID)
      expect(trainers.rows[0]?.created_at.toISOString())
        .toBe(BOOTSTRAP_LINK_ACTOR.trainer?.createdAt)
      expect(trainers.rows[0]?.updated_at.toISOString())
        .toBe(BOOTSTRAP_LINK_ACTOR.trainer?.updatedAt)

      const identities = await ownerPool.query<CountRow>(
        `select count(*)::int as count
         from app_private.auth_identities
         where provider = 'yandex'
           and provider_subject_sha256 = $1
           and profile_id = $2`,
        [BOOTSTRAP_LINK_SUBJECT_HASH, BOOTSTRAP_LINK_ACTOR_ID],
      )
      expect(identities.rows).toEqual([{ count: 1 }])
      expect(await readActor(runtimePool)).toBeNull()
    })

    it('enrolls a verified pilot identity once without allowing role changes', async () => {
      if (
        ownerPool === undefined
        || enrollmentPool === undefined
        || runtimePool === undefined
      ) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          delete from public.trainers
          where profile_id in (
            select profile_id
            from app_private.auth_identities
            where provider = 'yandex' and provider_subject_sha256 = $1
          )
        `,
        [ENROLLMENT_SUBJECT_HASH],
      )
      await ownerPool.query(
        `
          delete from public.profiles
          where id in (
            select profile_id
            from app_private.auth_identities
            where provider = 'yandex' and provider_subject_sha256 = $1
          )
        `,
        [ENROLLMENT_SUBJECT_HASH],
      )

      const enroller = new DatabasePilotEnroller(enrollmentPool)
      await expect(
        enroller.enroll(ENROLLMENT_SUBJECT_HASH, 'trainer'),
      ).resolves.toEqual({ created: true })
      await ownerPool.query(
        `
          delete from app_private.profile_rollout_assignments
          where profile_id = (
            select profile_id
            from app_private.auth_identities
            where provider = 'yandex' and provider_subject_sha256 = $1
          )
        `,
        [ENROLLMENT_SUBJECT_HASH],
      )
      await expect(
        enroller.enroll(ENROLLMENT_SUBJECT_HASH, 'trainer'),
      ).resolves.toEqual({ created: false })
      await expect(
        enroller.enroll(ENROLLMENT_SUBJECT_HASH, 'client'),
      ).rejects.toBeInstanceOf(PilotEnrollmentConflictError)

      const profiles = await withYandexPilotActorTransaction(
        runtimePool,
        ENROLLMENT_SUBJECT_HASH,
        (client) =>
          client.query<EnrollmentProfileRow>(
            'select account_role from public.profiles',
          ),
      )
      expect(profiles).toEqual([{ account_role: 'trainer' }])
    })

    it('keeps profile reads and updates inside the actor tenant', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const visibleProfiles = await client.query<ProfileRow>(
          'select first_name from public.profiles order by id',
        )
        expect(visibleProfiles).toEqual([{ first_name: 'Primary actor' }])

        const hiddenUpdate = await client.query<ProfileRow>(
          `
            update public.profiles
            set first_name = 'Changed by another actor'
            where id = $1
            returning first_name
          `,
          [OTHER_ACTOR_ID],
        )
        expect(hiddenUpdate).toEqual([])

        const ownUpdate = await client.query<ProfileRow>(
          `
            update public.profiles
            set first_name = 'Updated actor'
            where id = $1
            returning first_name
          `,
          [ACTOR_ID],
        )
        expect(ownUpdate).toEqual([{ first_name: 'Updated actor' }])

        const ownPreferenceUpdate = await client.query<ProfileRow>(
          `
            update public.profiles
            set schedule_density = 'compact'
            where id = $1
            returning schedule_density
          `,
          [ACTOR_ID],
        )
        expect(ownPreferenceUpdate).toEqual([{ schedule_density: 'compact' }])

        const hiddenPreferenceUpdate = await client.query<ProfileRow>(
          `
            update public.profiles
            set schedule_density = 'compact'
            where id = $1
            returning schedule_density
          `,
          [OTHER_ACTOR_ID],
        )
        expect(hiddenPreferenceUpdate).toEqual([])

        const visibleTrainers = await client.query(
          'select profile_id from public.trainers',
        )
        expect(visibleTrainers).toEqual([{ profile_id: ACTOR_ID }])
      })

      const otherProfile = await ownerPool?.query<ProfileRow>(
        'select first_name from public.profiles where id = $1',
        [OTHER_ACTOR_ID],
      )
      expect(otherProfile?.rows).toEqual([{ first_name: 'Other actor' }])
    })

    it('shares a client only with its owner and connected trainers', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      for (const actorId of [ACTOR_ID, OTHER_ACTOR_ID]) {
        const visibleClients = await withActorTransaction(
          runtimePool,
          actorId,
          async (client) =>
            client.query<ClientRow>('select id from public.clients'),
        )
        expect(visibleClients).toEqual([{ id: CLIENT_ID }])
      }

      const hiddenClients = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        async (client) => client.query<ClientRow>('select id from public.clients'),
      )
      expect(hiddenClients).toEqual([])

      const hiddenMemberships = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        async (client) =>
          client.query('select trainer_id from public.client_trainers'),
      )
      expect(hiddenMemberships).toEqual([])

      const visibleMemberships = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        async (client) =>
          client.query(
            'select trainer_id from public.client_trainers order by trainer_id',
          ),
      )
      expect(visibleMemberships).toEqual([]) // Private aliases/notes are not athlete data.
    })

    it('retries finance writes once, preserves receipt dates and recalculates both roles after corrections', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const runtime = runtimePool
      for (const table of ['trainer_finance_events', 'trainer_finance_payments', 'trainer_finance_sessions', 'trainer_finance_packages']) {
        await ownerPool.query(`delete from public.${table} where client_id = $1`, [CLIENT_ID])
      }
      const write = (actor: string, sql: string, args: unknown[]) => withActorTransaction(runtime, actor,
        (client) => client.query<JsonResultRow>(sql, args))
      const createSql = `select public.create_trainer_finance_service_v2($1, 'session_pack', 'Пакет',
        10, 0, 3000000, 1000000, date '2026-09-01', null, null, null, date '2026-08-27', $2) as result`
      const createArgs = [CLIENT_ID, randomUUID()]
      try {
        const first = await write(ACTOR_ID, createSql, createArgs)
        const repeated = await write(ACTOR_ID, createSql, createArgs)
        expect(repeated).toEqual(first)
        const packageId = (first[0]!.result as { id: string }).id
        const addSql = `select public.add_trainer_finance_payment_v2($1, $2, date '2026-09-02', null, $3) as result`
        const partialArgs = [packageId, 500000, randomUUID()]
        const partial = await write(ACTOR_ID, addSql, partialArgs)
        expect(await write(ACTOR_ID, addSql, partialArgs)).toEqual(partial)
        const partialId = (partial[0]!.result as { id: string }).id
        await expect(write(ACTOR_ID, addSql, [packageId, 600000, partialArgs[2]]))
          .rejects.toThrow('trainer_finance_conflict')
        await expect(write(MEMBER_TRAINER_ID, addSql, [packageId, 500000, randomUUID()]))
          .rejects.toThrow('trainer_finance_package_not_found')
        await expect(write(OUTSIDE_TRAINER_ID, createSql, [CLIENT_ID, randomUUID()]))
          .rejects.toThrow('trainer_finance_client_not_found')
        const read = () => write(ACTOR_ID, 'select public.list_trainer_finance_client_v2($1) as result', [CLIENT_ID])
        const state = (await read())[0]!.result as { packages: { id: string; paidCents: number; dueCents: number }[]; payments: { id: string; source: string; receivedOn: string }[] }
        expect(state.packages).toHaveLength(1)
        expect(state.packages[0]).toMatchObject({ paidCents: 1500000, dueCents: 1500000 })
        expect(state.payments).toHaveLength(2)
        const opening = state.payments.find((item) => item.source === 'opening')!
        expect(opening.receivedOn).toBe('2026-08-27')
        const august = await write(ACTOR_ID, `select public.list_trainer_finance_overview_v2(date '2026-08-01') as result`, [])
        expect(august[0]!.result).toMatchObject({ receivedCents: 1000000 })
        const full = await write(ACTOR_ID, addSql, [packageId, 1500000, randomUUID()])
        expect((await read())[0]!.result).toMatchObject({ packages: [expect.objectContaining({ paidCents: 3000000, dueCents: 0, paymentStatus: 'paid' })] })
        await write(ACTOR_ID, `select public.update_trainer_finance_payment($1, 1, 200000, date '2026-09-02', null) as result`, [partialId])
        await write(ACTOR_ID, `select public.void_trainer_finance_payment($1, 1, 'Ошибка') as result`, [(full[0]!.result as { id: string }).id])
        expect((await read())[0]!.result).toMatchObject({ packages: [expect.objectContaining({ paidCents: 1200000, dueCents: 1800000 })] })
        await write(ACTOR_ID, `select public.void_trainer_finance_payment($1, 1, 'Ошибка') as result`, [opening.id])
        expect((await read())[0]!.result).toMatchObject({ packages: [expect.objectContaining({ paidCents: 200000, dueCents: 2800000 })] })
        const clientState = await write(OTHER_ACTOR_ID, 'select public.list_client_finance_self_v2() as result', [])
        expect(clientState[0]!.result).toMatchObject({ trainers: [expect.objectContaining({ packages: [expect.objectContaining({ id: packageId, paidCents: 200000, dueCents: 2800000 })], payments: [expect.objectContaining({ amountCents: 200000 })] })] })
        expect(await write(LINK_ACTOR_ID, 'select public.list_client_finance_self_v2() as result', [])).toMatchObject([{ result: { trainers: [] } }])
        await expect(write(MEMBER_TRAINER_ID, `select public.void_trainer_finance_payment($1, 2, 'Ошибка') as result`, [partialId])).rejects.toThrow('trainer_finance_payment_not_found')
        await expect(write(ACTOR_ID, 'select payload as result from app_private.finance_payment_requests', [])).rejects.toThrow('permission denied')
      } finally {
        for (const table of ['trainer_finance_events', 'trainer_finance_payments', 'trainer_finance_sessions', 'trainer_finance_packages']) {
          await ownerPool.query(`delete from public.${table} where client_id = $1`, [CLIENT_ID])
        }
        await ownerPool.query('delete from app_private.finance_payment_requests where actor_id = $1', [ACTOR_ID])
      }
    })

    it('serializes finance service reductions against completion and preserves charged dates', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool
      const packageId = randomUUID(), first = randomUUID(), second = randomUUID()
      const peers = new Pool({ connectionString: requireLocalTestDatabaseUrl(), max: 3 })
      const blocker = await peers.connect(), editor = await peers.connect()
      const edit = (total: number, start = '2026-10-01', end = '2026-11-30', actor = ACTOR_ID, expected = 1) =>
        withActorTransaction(runtime, actor, client => client.query<JsonResultRow>(
          `select public.update_trainer_finance_service($1,$5,'session_pack','Integrity',
            $2,1000000,$3::date,$4::date,null,null) as result`, [packageId,total,start,end,expected]))
      let pending: Promise<{ error: unknown }> | undefined
      try {
        await owner.query(`insert into public.trainer_finance_packages
          (id,trainer_id,client_id,title,sessions_total,price_cents,starts_on,ends_on)
          values($1,$2,$3,'Integrity',2,1000000,'2026-10-01','2026-11-30')`, [packageId,ACTOR_ID,CLIENT_ID])
        await owner.query(`insert into public.trainer_finance_payments
          (package_id,trainer_id,client_id,amount_cents,received_on,source)
          values($1,$2,$3,1000000,'2026-10-01','manual')`, [packageId,ACTOR_ID,CLIENT_ID])
        await owner.query(`insert into public.workouts
          (id,trainer_id,client_id,created_by,workout_date,status,training_format)
          values($1,$3,$4,$3,'2026-11-01','planned','with_trainer'),
            ($2,$3,$4,$3,'2026-11-02','planned','with_trainer')`, [first,second,ACTOR_ID,CLIENT_ID])
        await withActorTransaction(runtime, ACTOR_ID, client => client.query(
          "select * from public.finish_live_workout($1,1,$2,true,'auto',null)", [first,randomUUID()]))
        await blocker.query('begin')
        await blocker.query("select set_config('request.jwt.claim.sub',$1,true)", [ACTOR_ID])
        await blocker.query('select id from public.trainer_finance_packages where id=$1 for update', [packageId])
        await blocker.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`${ACTOR_ID}:${CLIENT_ID}`])
        const blockerPid = (await blocker.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid
        await editor.query('begin')
        await editor.query('set local role fit_api')
        await editor.query("select set_config('request.jwt.claim.sub',$1,true)", [ACTOR_ID])
        const editorPid = (await editor.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid
        pending = editor.query(`select public.update_trainer_finance_service(
          $1,1,'session_pack','Integrity',1,1000000,'2026-10-01','2026-11-30',null,null)`, [packageId])
          .then(() => ({ error: null }), (error: unknown) => ({ error }))
        // Inspect real lock state, without relying on transaction timing.
        await vi.waitFor(async () => {
          const state = await owner.query<{ blocked: boolean }>('select $1::int=any(pg_blocking_pids($2::int)) as blocked', [blockerPid,editorPid])
          expect(state.rows[0]!.blocked).toBe(true)
        })
        await blocker.query('set local role fit_api')
        await blocker.query("select * from public.finish_live_workout($1,1,$2,true,'auto',null)", [second,randomUUID()])
        await blocker.query('commit')
        expect((await pending).error).toMatchObject({ code: 'PT422' })
        await editor.query('rollback')
        const read = await withActorTransaction(runtime, ACTOR_ID, client => client.query<JsonResultRow>(
          'select public.list_trainer_finance_client_v2($1) as result', [CLIENT_ID]))
        const balance = read[0]!.result as { packages: Array<{ id: string }> }
        expect(balance.packages.find(item => item.id === packageId)).toMatchObject({
          sessionsTotal: 2, sessionsUsed: 2, paidCents: 1000000, dueCents: 0,
        })
        await expect(edit(1)).rejects.toMatchObject({ code: 'PT422' })
        await expect(withActorTransaction(runtime, ACTOR_ID, client => client.query(
          `select public.update_trainer_finance_package($1,1,'Integrity',1,1000000,
            '2026-10-01','2026-11-30',null,null)`, [packageId]))).rejects.toMatchObject({ code: '42501' })
        await expect(edit(2,'2026-11-02')).rejects.toMatchObject({ code: 'PT422' })
        await expect(edit(2,'2026-10-01','2026-11-01')).rejects.toMatchObject({ code: 'PT422' })
        await expect(edit(2,'2026-10-01','2026-11-30',OUTSIDE_TRAINER_ID)).rejects.toMatchObject({ code: 'PT404' })
        await expect(edit(3)).resolves.toMatchObject([{ result: { sessionsTotal: 3, sessionsUsed: 2, version: 2 } }])
        await expect(edit(3)).rejects.toMatchObject({ code: 'PT409' })
        // A pre-existing out-of-period charge remains inspectable and must not
        // prevent editing a title/price with the service dates unchanged.
        await owner.query("update public.trainer_finance_packages set ends_on='2026-11-01' where id=$1", [packageId])
        await expect(edit(3,'2026-10-01','2026-11-01',ACTOR_ID,2)).resolves.toMatchObject([
          { result: { version: 3, sessionsUsed: 2, endsOn: '2026-11-01' } },
        ])
        await expect(edit(3,'2026-10-01','2026-10-31',ACTOR_ID,3)).rejects.toMatchObject({ code: 'PT422' })
        await expect(edit(3,'2026-10-01','2026-11-30',ACTOR_ID,3)).resolves.toMatchObject([
          { result: { version: 4, sessionsUsed: 2, endsOn: '2026-11-30' } },
        ])
        // Characterize a pre-existing inconsistent ledger without rewriting it.
        await owner.query('update public.trainer_finance_packages set sessions_total=1 where id=$1', [packageId])
        const actual = await withActorTransaction(runtime, ACTOR_ID, client => client.query<JsonResultRow>(
          'select public.list_trainer_finance_client_v2($1) as result', [CLIENT_ID]))
        const inconsistent = actual[0]!.result as { packages: Array<{ id: string }> }
        expect(inconsistent.packages.find(item => item.id === packageId)).toMatchObject({
          sessionsTotal: 1, sessionsUsed: 2, sessionsRemaining: 0,
        })
      } finally {
        await blocker.query('rollback')
        if (pending) await pending
        await editor.query('rollback')
        blocker.release(); editor.release(); await peers.end()
        await owner.query('delete from public.trainer_finance_events where client_id=$1', [CLIENT_ID])
        await owner.query('delete from public.trainer_finance_sessions where workout_id=any($1::uuid[])', [[first,second]])
        await owner.query('delete from public.trainer_finance_payments where package_id=$1', [packageId])
        await owner.query('delete from public.workouts where id=any($1::uuid[])', [[first,second]])
        await owner.query('delete from public.trainer_finance_packages where id=$1', [packageId])
      }
    })

    it('lists actor receipts across clients with exact totals, archive, pagination and safe corrections', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool
      const cards = [randomUUID(), randomUUID(), randomUUID()]
      const command = (sql: string, args: unknown[] = [], actor = ACTOR_ID) => withActorTransaction(runtime, actor,
        client => client.query<JsonResultRow>(sql, args))
      type History = { totalCents: number; totalCount: number; clients: Array<{ id: string; name: string }>; payments: Array<{ id: string; clientId: string; clientName: string; archivedAt: string | null; amountCents: number; version: number }> }
      const history = async (card: string | null = null, offset = 0, actor = ACTOR_ID) =>
        (await command("select public.list_trainer_finance_payments(date '2020-01-01',$1,$2) as result", [card,offset],actor))[0]!.result as History
      const overview = async () => (await command("select public.list_trainer_finance_overview_v2(date '2020-01-01') as result"))[0]!.result as { receivedCents: number }
      try {
        await owner.query("insert into public.clients(id,trainer_id,full_name) values($1,$4,'Receipt active fixture'),($2,$4,'Receipt archive fixture'),($3,$5,'Receipt outside fixture')", [...cards,ACTOR_ID,OUTSIDE_TRAINER_ID])
        const ids: string[] = []
        for (let index = 0; index < cards.length; index++) {
          const rows = await command(`select public.create_trainer_finance_service_v2(
            $1,'session_pack','Receipt service',10,0,100000, $2, date '2020-01-01', date '2030-12-31',
            null,null,date '2020-01-01',$3) as result`, [cards[index],(index+1)*1000,randomUUID()],index === 2 ? OUTSIDE_TRAINER_ID : ACTOR_ID)
          ids.push((rows[0]!.result as { id: string }).id)
        }
        await owner.query(`insert into public.trainer_finance_payments(package_id,trainer_id,client_id,amount_cents,received_on,source)
          select $1,$2,$3,100,date '2020-01-02','manual' from generate_series(1,52)`, [ids[0],ACTOR_ID,cards[0]])
        await owner.query('update public.clients set archived_at=now() where id=$1', [cards[1]])
        const all = await history()
        expect(all.totalCount).toBe(54)
        expect(all.totalCents).toBe(8200)
        expect(all.totalCents).toBe((await overview()).receivedCents)
        expect(all.payments).toHaveLength(50)
        const rest = await history(null,50)
        expect(rest.payments).toHaveLength(4)
        expect(new Set([...all.payments,...rest.payments].map(payment => payment.id)).size).toBe(54)
        expect([...all.payments,...rest.payments].reduce((sum,payment) => sum+payment.amountCents,0)).toBe(all.totalCents)
        expect(all.clients.map(client => client.id)).toContain(cards[1])
        expect(all.clients.map(client => client.id)).not.toContain(cards[2])
        const archive = await history(cards[1])
        expect(archive.totalCents).toBe(2000)
        expect(archive.payments[0]).toMatchObject({ clientId: cards[1], clientName: 'Receipt archive fixture' })
        expect(archive.payments[0]!.archivedAt).not.toBeNull()
        const payment = archive.payments[0]!
        await expect(command("select public.update_trainer_finance_payment($1,$2,1500,date '2020-01-01',null) as result",[payment.id,payment.version],OUTSIDE_TRAINER_ID)).rejects.toMatchObject({code:'PT404'})
        await command("select public.update_trainer_finance_payment($1,$2,1500,date '2020-02-01',null) as result",[payment.id,payment.version])
        expect((await history()).totalCents).toBe(6200)
        expect((await history()).totalCents).toBe((await overview()).receivedCents)
        const february = (await command("select public.list_trainer_finance_payments(date '2020-02-01',$1,0) as result",[cards[1]]))[0]!.result as History
        expect(february.totalCents).toBe(1500)
        await command("select public.void_trainer_finance_payment($1,$2,'Test correction') as result",[payment.id,payment.version+1])
        expect(((await command("select public.list_trainer_finance_payments(date '2020-02-01',$1,0) as result",[cards[1]]))[0]!.result as History).totalCents).toBe(0)
        expect((await history(cards[2])).payments).toEqual([])
        expect((await history(null,0,OUTSIDE_TRAINER_ID)).totalCents).toBe(3000)
        await expect(command("select public.list_trainer_finance_payments(date '2020-01-02',null,0) as result")).rejects.toMatchObject({code:'PT422'})
        await expect(command("select public.list_trainer_finance_payments(date '2020-01-01',null,-1) as result")).rejects.toMatchObject({code:'PT422'})
        await expect(command("select public.list_trainer_finance_payments(date '2020-01-01',null,0) as result",[],DOMAIN_CLIENT_ACTOR_ID)).rejects.toMatchObject({code:'PT403'})
      } finally {
        for (const table of ['trainer_finance_events','trainer_finance_payments','trainer_finance_packages']) {
          await owner.query(`delete from public.${table} where client_id=any($1::uuid[])`,[cards])
        }
        await owner.query("delete from app_private.finance_payment_requests where payload->>'clientId'=any($1::text[])",[cards])
        await owner.query('delete from public.clients where id=any($1::uuid[])',[cards])
      }
    })

    it('counts monthly trainer attendance independently of payments, consumption and current connection', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool, cards = [randomUUID(), randomUUID(), randomUUID()]
      const command = (sql: string, args: unknown[] = [], actor = ACTOR_ID) => withActorTransaction(runtime, actor,
        client => client.query<JsonResultRow>(sql, args))
      type Overview = { receivedCents: number; completedSessions: number; clients: Array<{
        clientId: string; receivedCents: number; completedSessions: number; activeClient: boolean }> }
      const overview = async (month = '2020-01-01', actor = ACTOR_ID) => (await command(
        'select public.list_trainer_finance_overview_v2($1::date) as result', [month], actor))[0]!.result as Overview
      const before = await overview()
      const ids: string[] = []
      const workout = async (card: string, date: string, options: { status?: string; format?: string; author?: string; deleted?: boolean } = {}) => {
        const id = randomUUID(); ids.push(id)
        await owner.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format,deleted_at,started_at,completed_at)
          values($1,$2,$3,$4,$5,$6,$7,case when $8 then now() else null end,
            case when $6 in ('in_progress','done') then now() else null end,case when $6='done' then now() else null end)`,
          [id,ACTOR_ID,card,options.author ?? ACTOR_ID,date,options.status ?? 'done',options.format ?? 'with_trainer',options.deleted ?? false])
        return id
      }
      try {
        await owner.query("insert into public.clients(id,trainer_id,full_name) values($1,$4,'Monthly active'),($2,$4,'Monthly online'),($3,$4,'Monthly historical')", [...cards,ACTOR_ID])
        await command(`select public.create_trainer_finance_service_v2($1,'session_pack','Monthly pack',10,0,
          100000,10001,date '2020-01-01',null,null,null,date '2020-01-01',$2) as result`, [cards[0],randomUUID()])
        await command(`select public.create_trainer_finance_service_v2($1,'session_pack','Second pack',10,0,
          100000,0,date '2020-01-01',null,null,null,null,$2) as result`, [cards[0],randomUUID()])
        await command(`select public.create_trainer_finance_service_v2($1,'online_coaching','Online only',0,0,
          100000,20002,date '2020-01-01',date '2020-02-28',null,null,date '2020-01-31',$2) as result`, [cards[1],randomUUID()])
        const first = await workout(cards[0]!, '2020-01-01')
        const last = await workout(cards[0]!, '2020-01-31')
        await workout(cards[1]!, '2020-01-15') // Online-only deliberately has no finance session.
        await workout(cards[0]!, '2019-12-31'); await workout(cards[0]!, '2020-02-01')
        await workout(cards[0]!, '2020-01-10', { format: 'self' })
        await workout(cards[0]!, '2020-01-10', { status: 'planned' })
        await workout(cards[0]!, '2020-01-10', { status: 'in_progress' })
        await workout(cards[0]!, '2020-01-10', { deleted: true })
        await workout(cards[0]!, '2020-01-10', { author: OTHER_ACTOR_ID })
        const historical = await workout(cards[2]!, '2020-01-20')
        await owner.query('delete from public.trainer_finance_sessions where workout_id=$1',[historical])
        await owner.query('update public.clients set archived_at=now() where id=$1',[cards[2]])
        await owner.query('delete from public.client_trainers where client_id=$1',[cards[2]])
        const historicBundle = (await command('select public.list_trainer_finance_client_v2($1) as result',[cards[2]]))[0]!.result
        expect(historicBundle).toMatchObject({ clientId: cards[2], canCreate: false, sessions: [], packages: [],
          attendedWorkouts: [{workoutId:historical,workoutDate:'2020-01-20',title:null}] })
        const attendance = (await command('select public.list_trainer_finance_client_v2($1) as result',[cards[0]]))[0]!.result as { attendedWorkouts:Array<{workoutId:string}> }
        expect(attendance.attendedWorkouts).toHaveLength(4)
        expect(new Set(attendance.attendedWorkouts.map(item=>item.workoutId)).size).toBe(4)
        await expect(command('select public.list_trainer_finance_client_v2($1) as result',[cards[2]],OUTSIDE_TRAINER_ID)).rejects.toMatchObject({code:'PT404'})
        let result = await overview()
        expect(result.completedSessions).toBe(before.completedSessions + 4)
        expect(result.receivedCents).toBe(before.receivedCents + 30003)
        expect(result.completedSessions).toBe(result.clients.reduce((n,c) => n+c.completedSessions,0))
        expect(result.receivedCents).toBe(result.clients.reduce((n,c) => n+c.receivedCents,0))
        expect(result.clients.find(c => c.clientId === cards[0])).toMatchObject({ completedSessions: 2, receivedCents: 10001 })
        expect(result.clients.find(c => c.clientId === cards[1])).toMatchObject({ completedSessions: 1, receivedCents: 20002 })
        expect((await owner.query('select id from public.trainer_finance_sessions where client_id=$1',[cards[1]])).rows).toEqual([])
        for (const disposition of ['free','trial','unassigned']) {
          await owner.query('update public.trainer_finance_sessions set disposition=$1,package_id=null where workout_id=$2',[disposition,first])
          expect((await overview()).completedSessions).toBe(result.completedSessions)
        }
        await owner.query("update public.workouts set status='planned',started_at=null,completed_at=null where id=$1",[first])
        await owner.query("update public.workouts set workout_date='2020-02-01' where id=$1",[last])
        expect((await overview()).completedSessions).toBe(before.completedSessions + 2)
        const version = (await owner.query<{ version: number }>('select version from public.clients where id=$1',[cards[1]])).rows[0]!.version
        await command('select public.set_client_archived($1,true,$2) as result',[cards[1],version])
        await owner.query('delete from public.client_trainers where client_id=$1',[cards[1]])
        result = await overview()
        expect(result.clients.find(c => c.clientId === cards[1])).toMatchObject({ activeClient: false, completedSessions: 1, receivedCents: 20002 })
        expect((await overview('2020-02-01')).clients.find(c => c.clientId === cards[0])).toMatchObject({ completedSessions: 2, receivedCents: 0 })
        expect((await overview('2020-01-01',OUTSIDE_TRAINER_ID)).clients.some(c => cards.some(id => id === c.clientId))).toBe(false)
        await expect(command("select public.list_trainer_finance_overview_v2(date '2020-01-01') as result",[],DOMAIN_CLIENT_ACTOR_ID)).rejects.toMatchObject({code:'PT403'})
        await expect(overview('2020-01-02')).rejects.toMatchObject({code:'PT422'})
      } finally {
        for (const table of ['trainer_finance_events','trainer_finance_sessions','trainer_finance_payments','trainer_finance_packages']) {
          await owner.query(`delete from public.${table} where client_id=any($1::uuid[])`,[cards])
        }
        await owner.query('delete from public.workouts where id=any($1::uuid[])',[ids])
        await owner.query("delete from app_private.finance_payment_requests where payload->>'clientId'=any($1::text[])",[cards])
        await owner.query('delete from public.clients where id=any($1::uuid[])',[cards])
      }
    })

    it('separates overdue cents from future debt across months and archive', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool, card = randomUUID()
      const command = (sql: string, args: unknown[] = [], actor = ACTOR_ID) => withActorTransaction(runtime, actor,
        client => client.query<JsonResultRow>(sql, args))
      const overview = async (month: string, actor = ACTOR_ID) => (await command(
        'select public.list_trainer_finance_overview_v2($1::date) as result', [month], actor))[0]!.result as {
          clients: Array<{ clientId: string; dueCents: number; overdueCents: number }>
        }
      try {
        await owner.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Mixed debt fixture')", [card,ACTOR_ID])
        await command(`select public.create_trainer_finance_service_v2($1,'session_pack','Expired unpaid',1,1,
          100001,0,current_date-30,current_date-1,current_date-1,null,null,$2) as result`, [card,randomUUID()])
        await command(`select public.create_trainer_finance_service_v2($1,'session_pack','Future unpaid',10,0,
          1000000,0,current_date+1,current_date+30,current_date+10,null,null,$2) as result`, [card,randomUUID()])
        for (const month of ['2020-01-01','2020-02-01']) {
          expect((await overview(month)).clients.find(item => item.clientId === card)).toMatchObject({ dueCents: 1100001, overdueCents: 100001, overdue: true })
        }
        const version = (await owner.query<{ version: number }>('select version from public.clients where id=$1',[card])).rows[0]!.version
        await command('select public.set_client_archived($1,true,$2) as result',[card,version])
        expect((await overview('2020-01-01')).clients.find(item => item.clientId === card)).toMatchObject({ activeClient: false, dueCents: 1100001, overdueCents: 100001 })
        expect((await overview('2020-01-01',OUTSIDE_TRAINER_ID)).clients.find(item => item.clientId === card)).toBeUndefined()
      } finally {
        await owner.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await owner.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await owner.query('delete from public.clients where id=$1',[card])
      }
    })

    it('flags real finance attention and preserves archived receipts without allowing new operations', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool, card = randomUUID(), empty = randomUUID(), workout = randomUUID()
      const command = (sql: string, args: unknown[] = [], actor = ACTOR_ID) => withActorTransaction(runtime, actor,
        client => client.query<JsonResultRow>(sql, args))
      const overview = async () => (await command("select public.list_trainer_finance_overview_v2(date_trunc('month',current_date)::date) as result"))[0]!.result as {
        receivedCents: number; dueCents: number; clients: Array<{ clientId: string; dueCents: number }>
      }
      const bundle = async () => (await command('select public.list_trainer_finance_client_v2($1) as result', [card]))[0]!.result as {
        payments: Array<{ id: string; version: number }>; sessions: Array<{ id: string; version: number }>
      }
      const create = () => command(`select public.create_trainer_finance_service_v2(
        $1,'session_pack','Paid pack',10,0,1000000,1000000,current_date,current_date+30,
        current_date-1,null,current_date,$2) as result`, [card,randomUUID()])
      try {
        const before = await overview()
        await owner.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Archive finance fixture')", [card,ACTOR_ID])
        await create(); await create()
        let state = await overview()
        expect(state.clients.find(item => item.clientId === card)).toMatchObject({
          activeClient: true, activePackageCount: 2, dueCents: 0, lowSessions: false, unassignedSessions: 0, needsAttention: false,
        })
        expect(state.receivedCents).toBe(before.receivedCents + 2000000)
        await owner.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format)
          values($1,$2,$3,$2,current_date,'planned','with_trainer')`, [workout,ACTOR_ID,card])
        await withActorTransaction(runtime,ACTOR_ID,client => finishLiveWorkout(client,workout,1,randomUUID(),{disposition:'auto',packageId:null}))
        state = await overview()
        expect(state.clients.find(item => item.clientId === card)).toMatchObject({ unassignedSessions: 1, needsAttention: true, dueCents: 0 })
        const session = (await bundle()).sessions[0]!
        await command("select public.update_trainer_finance_session_details_v2($1,$2,'free',null,null,current_date) as result", [session.id,session.version])
        expect((await overview()).clients.find(item => item.clientId === card)).toMatchObject({ unassignedSessions: 0, needsAttention: false })
        const version = (await owner.query<{ version: number }>('select version from public.clients where id=$1',[card])).rows[0]!.version
        await command('select public.set_client_archived($1,true,$2) as result', [card,version])
        expect((await overview()).clients.find(item => item.clientId === card)).toMatchObject({ activeClient: false, needsAttention: false })
        expect((await command('select public.list_trainer_finance_client_v2($1) as result',[card]))[0]!.result).toMatchObject({ canCreate: false })
        await expect(create()).rejects.toMatchObject({ code: 'PT404' })
        await expect(command("select public.create_trainer_finance_manual_session($1,$2,current_date,'free',null,null) as result", [card,randomUUID()]))
          .rejects.toMatchObject({ code: 'PT404' })
        const payment = (await bundle()).payments[0]!
        await command('select public.update_trainer_finance_payment($1,$2,900000,current_date,null) as result', [payment.id,payment.version])
        state = await overview()
        expect(state.receivedCents).toBe(before.receivedCents + 1900000)
        expect(state.dueCents).toBe(before.dueCents + 100000)
        expect(state.clients.find(item => item.clientId === card)).toMatchObject({ activeClient: false, dueCents: 100000, overdue: true, needsAttention: true })
        await owner.query("insert into public.clients(id,trainer_id,full_name,archived_at) values($1,$2,'Empty archive fixture',now())", [empty,ACTOR_ID])
        expect((await command('select public.list_trainer_finance_client_v2($1) as result',[empty]))[0]!.result)
          .toMatchObject({ clientName: 'Empty archive fixture', canCreate: false, packages: [], payments: [], sessions: [] })
        await expect(command('select public.list_trainer_finance_client_v2($1) as result',[card],OUTSIDE_TRAINER_ID)).rejects.toMatchObject({ code:'PT404' })
      } finally {
        await owner.query('delete from public.trainer_finance_events where client_id=any($1::uuid[])', [[card,empty]])
        await owner.query('delete from public.trainer_finance_sessions where client_id=$1', [card])
        await owner.query('delete from public.workouts where client_id=$1', [card])
        await owner.query('delete from public.trainer_finance_payments where client_id=$1', [card])
        await owner.query('delete from public.trainer_finance_packages where client_id=$1', [card])
        await owner.query("delete from app_private.finance_payment_requests where actor_id=$1 and payload->>'clientId'=$2", [ACTOR_ID,card])
        await owner.query('delete from public.clients where id=any($1::uuid[])', [[card,empty]])
      }
    })

    it('aggregates payment deadlines only from unpaid open services of the current trainer', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const owner = ownerPool, runtime = runtimePool
      const cleanup = async () => {
        for (const table of ['trainer_finance_events', 'trainer_finance_payments', 'trainer_finance_sessions', 'trainer_finance_packages']) {
          await owner.query(`delete from public.${table} where client_id = $1`, [CLIENT_ID])
        }
      }
      const command = (actor: string, sql: string, args: unknown[]) => withActorTransaction(runtime, actor,
        (client) => client.query<JsonResultRow>(sql, args))
      const create = async (actor: string, price: number, paid: number, deadline: string | null, kind = 'session_pack') => {
        const result = await command(actor, `select public.create_trainer_finance_service(
          $1, $2, 'Тест срока', $6, 0, $3, $4, date '2026-09-01', date '2030-12-31', $5::date, null
        ) as result`, [CLIENT_ID, kind, price, paid, deadline, kind === 'session_pack' ? 10 : 0])
        return (result[0]!.result as { id: string }).id
      }
      const overview = async (actor = ACTOR_ID) => {
        const result = await command(actor, "select public.list_trainer_finance_overview_v2(date '2026-10-01') as result", [])
        const clients = (result[0]!.result as { clients: Array<{ clientId: string; dueCents: number; nearestPaymentDueOn: string | null; unpaidPackageCount: number }> }).clients
        return clients.find((client) => client.clientId === CLIENT_ID)
      }
      const pay = (id: string, amount: number) => command(ACTOR_ID,
        "select public.add_trainer_finance_payment($1, $2, date '2026-10-08', null) as result", [id, amount])
      await cleanup()
      try {
        await expect(create(MEMBER_TRAINER_ID, 100000, 0, '2001-01-01')).rejects.toThrow('trainer_finance_client_not_found')
        // A former trainer's financial history is not a current coaching grant.
        await owner.query(`insert into public.trainer_finance_packages(trainer_id,client_id,title,sessions_total,price_cents,starts_on,ends_on,payment_due_on)
          values($1,$2,'Historical other service',10,100000,'2026-09-01','2030-12-31','2001-01-01')`, [MEMBER_TRAINER_ID, CLIENT_ID])
        const closed = await create(ACTOR_ID, 100000, 0, '2002-01-01')
        await owner.query('update public.trainer_finance_packages set closed_at = now() where id = $1', [closed])
        await create(ACTOR_ID, 100000, 100000, '2003-01-01')
        expect(await overview()).toMatchObject({ dueCents: 0, nearestPaymentDueOn: null, unpaidPackageCount: 0 })
        const first = await create(ACTOR_ID, 200000, 0, '2030-10-08')
        expect(await overview()).toMatchObject({ dueCents: 200000, nearestPaymentDueOn: '2030-10-08', unpaidPackageCount: 1 })
        await pay(first, 50000)
        expect(await overview()).toMatchObject({ dueCents: 150000, nearestPaymentDueOn: '2030-10-08', unpaidPackageCount: 1 })
        const second = await create(ACTOR_ID, 300000, 0, '2030-10-10', 'online_coaching')
        expect(await overview()).toMatchObject({ dueCents: 450000, nearestPaymentDueOn: '2030-10-08', unpaidPackageCount: 2 })
        const undated = await create(ACTOR_ID, 50000, 0, null)
        expect(await overview()).toMatchObject({ dueCents: 500000, nearestPaymentDueOn: '2030-10-08', unpaidPackageCount: 3 })
        await pay(first, 150000)
        expect(await overview()).toMatchObject({ dueCents: 350000, nearestPaymentDueOn: '2030-10-10', unpaidPackageCount: 2 })
        await pay(second, 300000)
        expect(await overview()).toMatchObject({ dueCents: 50000, nearestPaymentDueOn: null, unpaidPackageCount: 1 })
        await pay(undated, 50000)
        expect(await overview()).toMatchObject({ dueCents: 0, nearestPaymentDueOn: null, unpaidPackageCount: 0 })
        expect(await overview(MEMBER_TRAINER_ID)).toMatchObject({ dueCents: 100000, nearestPaymentDueOn: '2001-01-01', unpaidPackageCount: 1 })
        await expect(overview(OTHER_ACTOR_ID)).rejects.toThrow('trainer_finance_forbidden')
      } finally { await cleanup() }
    })

    it('isolates trainer finance and derives balances from active payments', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
      try {
        const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.create_trainer_finance_service(
              $1, 'session_pack', 'Персональные тренировки', 10, 2, 2500000, 1000000,
              date '2026-09-01', greatest(date '2026-11-30', current_date + 30), date '2026-09-10', 'Внутренняя заметка'
            ) as result`,
            [CLIENT_ID],
          ))
        expect(created[0]?.result).toMatchObject({
          clientId: CLIENT_ID,
          trainerId: ACTOR_ID,
          kind: 'session_pack',
          sessionsTotal: 10,
          sessionsUsed: 2,
          sessionsRemaining: 8,
          priceCents: 2500000,
          paidCents: 1000000,
          dueCents: 1500000,
          paymentStatus: 'overdue',
        })
        const packageId = (created[0]?.result as { id?: unknown }).id
        expect(typeof packageId).toBe('string')

        const payment = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.add_trainer_finance_payment(
              $1, 1500000, date '2026-09-02', 'Доплата'
            ) as result`,
            [packageId],
          ))
        expect(payment[0]?.result).toMatchObject({ amountCents: 1500000, source: 'manual' })

        const bundle = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            'select public.list_trainer_finance_client_v2($1) as result',
            [CLIENT_ID],
          ))
        expect(bundle[0]?.result).toMatchObject({
          clientId: CLIENT_ID,
          packages: [expect.objectContaining({ paidCents: 2500000, dueCents: 0, paymentStatus: 'paid' })],
        })

        const clientFinance = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          client.query<JsonResultRow>('select public.list_client_finance_self_v2() as result'))
        expect(clientFinance[0]?.result).toMatchObject({
          trainers: [{
            trainerId: ACTOR_ID,
            trainerName: 'Updated actor',
            packages: [expect.objectContaining({
              id: packageId,
              title: 'Персональные тренировки',
              sessionsRemaining: 8,
              paidCents: 2500000,
              dueCents: 0,
            })],
          }],
        })
        const serializedClientFinance = JSON.stringify(clientFinance[0]?.result)
        expect(serializedClientFinance).toContain('"amountCents":1000000')
        expect(serializedClientFinance).toContain('"amountCents":1500000')
        expect(serializedClientFinance).not.toContain('Внутренняя заметка')
        expect(serializedClientFinance).not.toContain('Доплата')
        const trainerExport = await withActorTransaction(runtimePool, ACTOR_ID, db => readAccountDataSnapshot(db, CLIENT_ID))
        expect(trainerExport.datasets.finance_package_balances).toContainEqual(expect.objectContaining({ id: packageId, sessionsRemaining: 8, paidCents: 2500000, dueCents: 0 }))
        expect(trainerExport.datasets.trainer_finance_payments).toHaveLength(2)
        const athleteExport = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, db => readAccountDataSnapshot(db, CLIENT_ID))
        expect(athleteExport.datasets.trainer_finance_payments).toBeUndefined()
        expect(JSON.stringify(athleteExport)).not.toContain('Внутренняя заметка')
        expect(JSON.stringify(athleteExport)).not.toContain('Доплата')


        const unrelatedClient = await withActorTransaction(runtimePool, LINK_ACTOR_ID, (client) =>
          client.query<JsonResultRow>('select public.list_client_finance_self_v2() as result'))
        expect(unrelatedClient[0]?.result).toEqual({ trainers: [] })

        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query('select public.list_client_finance_self_v2()')))
          .rejects.toThrow('trainer_finance_forbidden')

        const overview = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.list_trainer_finance_overview_v2(date '2026-09-01') as result`,
          ))
        expect(overview[0]?.result).toMatchObject({
          month: '2026-09', receivedCents: 2500000, dueCents: 0,
          attentionCount: 0,
        })
        const overviewClients = (overview[0]?.result as { clients?: unknown[] }).clients
        expect(overviewClients).toContainEqual(expect.objectContaining({
          clientId: CLIENT_ID, fullName: 'Shared client', activePackageCount: 1, upcomingPackageCount: 0,
          sessionsRemaining: 8, overdue: false, unassignedSessions: 0,
        }))

        const events = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<{ entity_type: string; event_type: string }>(
            `select entity_type, event_type
             from public.trainer_finance_events
             order by id`,
          ))
        expect(events).toEqual([
          { entity_type: 'package', event_type: 'created' },
          { entity_type: 'payment', event_type: 'created' },
          { entity_type: 'payment', event_type: 'created' },
        ])

        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          client.query(
            `select public.create_trainer_finance_service(
              $1, 'session_pack', 'Чужой пакет', 1, 0, 1000, 0,
              date '2026-09-01', null, null, null
            )`,
            [CLIENT_ID],
          ))).rejects.toThrow('trainer_finance_client_not_found')
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          client.query('select public.list_trainer_finance_client_v2($1)', [CLIENT_ID])))
          .rejects.toThrow('trainer_finance_forbidden')

        const hidden = await withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) =>
          client.query('select id from public.trainer_finance_packages'))
        expect(hidden).toEqual([])
        const hiddenEvents = await withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) =>
          client.query('select id from public.trainer_finance_events'))
        expect(hiddenEvents).toEqual([])
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
      }
    })

    it('keeps online coaching period-based and never consumes it on workout completion', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      let workoutId: string | undefined
      await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
      try {
        const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.create_trainer_finance_service(
              $1, 'online_coaching', 'Онлайн-сопровождение', 0, 0, 1200000, 0,
              date '2026-10-01', date '2026-10-31', null, null
            ) as result`,
            [CLIENT_ID],
          ))
        expect(created[0]?.result).toMatchObject({
          clientId: CLIENT_ID, trainerId: ACTOR_ID, kind: 'online_coaching',
          sessionsTotal: 0, sessionsUsed: 0, sessionsRemaining: 0,
          startsOn: '2026-10-01', endsOn: '2026-10-31',
        })

        const clientFinance = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          client.query<JsonResultRow>('select public.list_client_finance_self_v2() as result'))
        expect(clientFinance[0]?.result).toMatchObject({ trainers: [{
          trainerId: ACTOR_ID,
          packages: [expect.objectContaining({ kind: 'online_coaching', title: 'Онлайн-сопровождение' })],
        }] })

        const workout = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (
             trainer_id, client_id, created_by, workout_date, status, completed_at, notes, training_format
           ) values ($1, $2, $1, date '2026-10-15', 'done', now(), 'Онлайн без списания', 'with_trainer')
           returning id`,
          [ACTOR_ID, CLIENT_ID],
        )
        workoutId = workout.rows[0]!.id
        const sessionCount = await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1',
          [workoutId],
        )
        expect(sessionCount.rows[0]?.count).toBe('0')

        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          client.query('select public.list_trainer_finance_client_v2($1)', [CLIENT_ID])))
          .rejects.toThrow('trainer_finance_client_not_found')
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
        if (workoutId) await ownerPool.query('delete from public.workouts where id = $1', [workoutId])
      }
    })

    it('charges the author service across client-owned partitions and stops after disconnect', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const clientId = randomUUID()
      const clientOwner = randomUUID()
      await ownerPool.query("insert into public.profiles(id,account_role) values($1,'client')", [clientOwner])
      await ownerPool.query(`insert into public.clients (id, trainer_id, auth_user_id, full_name)
        values ($1, $2, $2, 'Finance author fixture')`, [clientId, clientOwner])
      await ownerPool.query(`insert into public.client_trainers (client_id, trainer_id)
        values ($1, $2), ($1, $3)`, [clientId, ACTOR_ID, MEMBER_TRAINER_ID])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [clientId, ACTOR_ID, clientOwner])
      try {
        for (const actor of [ACTOR_ID]) {
          await withActorTransaction(runtimePool, actor, (client) => client.query(
            `select public.create_trainer_finance_service($1, 'session_pack', 'Author package',
              5, 0, 100000, 0, date '2026-10-01', date '2026-10-31', null, null)`, [clientId]))
        }
        await ownerPool.query(`insert into public.trainer_finance_packages(trainer_id,client_id,title,sessions_total,price_cents,starts_on,ends_on)
          values($1,$2,'Historical other package',5,100000,'2026-10-01','2026-10-31')`, [MEMBER_TRAINER_ID, clientId])
        const draft: PlannedWorkoutDraft = { id: null, requestId: randomUUID(), clientId,
          workoutDate: '2026-10-02', startTime: null, endTime: null, notes: null, exercises: [] }
        const saved = await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveCompletedWorkout(client, draft, null))
        const sessions = await ownerPool.query<{id: string; trainer_id: string; package_trainer: string}>(
          `select session.id, session.trainer_id, package.trainer_id as package_trainer
           from public.trainer_finance_sessions session join public.trainer_finance_packages package
           on package.id=session.package_id where session.workout_id=$1 and session.voided_at is null`, [saved.id])
        expect(sessions.rows).toHaveLength(1)
        expect(sessions.rows[0]?.trainer_id).toBe(ACTOR_ID)
        expect(sessions.rows[0]?.package_trainer).toBe(ACTOR_ID)
        await expect(withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) => client.query(
          `select public.update_trainer_finance_session_details_v2($1,1,'free',null,null,date '2026-10-02')`,
          [sessions.rows[0]!.id]))).rejects.toThrow('trainer_finance_session_not_found')
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query(
          `select public.update_trainer_finance_session_details_v2($1,1,'free',null,null,date '2026-10-02')`,
          [sessions.rows[0]!.id]))
        const self = await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveCompletedWorkout(client,
          {...draft, requestId: randomUUID(), trainingFormat: 'self'}, null))
        expect((await ownerPool.query('select id from public.trainer_finance_sessions where workout_id=$1 and voided_at is null', [self.id])).rowCount).toBe(0)
        const planned = await withActorTransaction(runtimePool, ACTOR_ID, (client) => savePlannedWorkout(client,
          {...draft, requestId: randomUUID(), trainingFormat: 'with_trainer'}, null))
        await withActorTransaction(runtimePool, ACTOR_ID, client => leaveClientSpace(client, clientId))
        await ownerPool.query("update public.workouts set status='done', completed_at=now() where id=$1",[planned.id])
        expect((await ownerPool.query('select id from public.trainer_finance_sessions where workout_id=$1', [planned.id])).rowCount).toBe(0)
        expect((await ownerPool.query('select id from public.trainer_finance_sessions where workout_id=$1', [saved.id])).rowCount).toBe(1)
        const canReadCard = await withActorTransaction(runtimePool, ACTOR_ID, client => client.query<{ allowed: boolean }>(
          'select public.can_access_client($1) as allowed', [clientId]))
        expect(canReadCard[0]!.allowed).toBe(false)
        const history = () => withActorTransaction(runtimePool!, ACTOR_ID, client => client.query<JsonResultRow>(
          'select public.list_trainer_finance_client_v2($1) as result', [clientId]))
        expect((await history())[0]!.result).toMatchObject({ clientName: 'Finance author fixture', canCreate: false,
          packages: [{ title: 'Author package' }], sessions: [{ disposition: 'free' }] })
        // A session-only historical ledger is authorized by its own trainer,
        // without restoring the former relationship or exposing the other pack.
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1 and trainer_id=$2', [clientId, ACTOR_ID])
        expect((await history())[0]!.result).toMatchObject({ clientName: 'Finance author fixture', canCreate: false, packages: [], sessions: [{ disposition: 'free' }] })
        const historicalOverview = (await withActorTransaction(runtimePool,ACTOR_ID,client => client.query<JsonResultRow>(
          "select public.list_trainer_finance_overview_v2(date_trunc('month',current_date)::date) as result")))[0]!.result as { clients: Array<{ clientId: string }> }
        expect(historicalOverview.clients.find(item => item.clientId === clientId)).toMatchObject({ activeClient: false, dueCents: 0 })
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, client => client.query(
          'select public.list_trainer_finance_client_v2($1)', [clientId]))).rejects.toMatchObject({ code: 'PT404' })
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[clientId])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[clientId])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id=$1',[clientId])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[clientId])
        await ownerPool.query('delete from public.workouts where client_id=$1',[clientId])
        await ownerPool.query('delete from public.client_trainers where client_id=$1',[clientId])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[clientId])
        await ownerPool.query('delete from public.clients where id=$1',[clientId])
        await ownerPool.query('delete from public.profiles where id=$1',[clientOwner])
      }
    })

    it('saves manual accounting atomically and replays without losing the last slot', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const clientId = randomUUID()
      await ownerPool.query(`insert into public.clients(id,trainer_id,full_name) values($1,$2,'Manual finance fixture')`, [clientId, ACTOR_ID])
      const call = (requestId: string, disposition: string, packageId: string | null, actor = ACTOR_ID) =>
        withActorTransaction(runtimePool!, actor, (client) => client.query<{ session: { id: string; workoutId: string; disposition: string; comment: string; source: string } }>(
          `select public.create_trainer_finance_manual_session($1,$2,date '2026-10-02',$3,$4,'Занятие вне Fit') as session`,
          [clientId,requestId,disposition,packageId]))
      try {
        const requestId = randomUUID()
        const [first, replay] = await Promise.all([call(requestId,'unassigned',null),call(requestId,'unassigned',null)])
        expect(first).toEqual(replay)
        expect(first[0]?.session).toMatchObject({disposition:'unassigned',comment:'Занятие вне Fit',source:'manual'})
        await expect(call(requestId,'free',null)).rejects.toThrow('trainer_finance_conflict')
        await expect(call(randomUUID(),'free',null,OTHER_ACTOR_ID)).rejects.toThrow()
        await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query(
          `select public.create_trainer_finance_service($1,'online_coaching','Онлайн',0,0,10000,0,date '2026-10-01',date '2026-10-31',null,null)`,[clientId]))
        for (const disposition of ['free','trial','unassigned']) {
          expect((await call(randomUUID(),disposition,null))[0]?.session.disposition).toBe(disposition)
        }
        const before = await ownerPool.query('select id from public.workouts where client_id=$1',[clientId])
        const failedRequest = randomUUID()
        await expect(call(failedRequest,'charged',randomUUID())).rejects.toThrow('trainer_finance_invalid')
        expect((await ownerPool.query('select id from public.workouts where client_id=$1',[clientId])).rowCount).toBe(before.rowCount)
        expect((await ownerPool.query('select * from app_private.finance_manual_requests where request_id=$1',[failedRequest])).rowCount).toBe(0)
        const pack = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query<{item:{id:string}}>(
          `select public.create_trainer_finance_service($1,'session_pack','Последнее занятие',1,0,10000,0,date '2026-10-01',date '2026-10-31',null,null) as item`,[clientId]))
        const chargedId = randomUUID()
        const charged = await call(chargedId,'charged',pack[0]!.item.id)
        expect((await call(chargedId,'charged',pack[0]!.item.id))).toEqual(charged)
        expect(charged[0]?.session.disposition).toBe('charged')
        // A regular completed-workout retry must preserve a defaulted last slot too.
        await ownerPool.query('update public.trainer_finance_packages set closed_at=now() where client_id=$1',[clientId])
        await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query(
          `select public.create_trainer_finance_service($1,'session_pack','Один',1,0,10000,0,date '2026-10-01',date '2026-10-31',null,null)`,[clientId]))
        const draft: PlannedWorkoutDraft = {id:null,requestId:randomUUID(),clientId,workoutDate:'2026-10-02',startTime:null,endTime:null,notes:null,actualDurationSec:3000,exercises:[]}
        const saved = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>saveCompletedWorkout(client,draft,null))
        const repeated = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>saveCompletedWorkout(client,draft,null))
        expect(repeated).toEqual(saved)
        expect((await ownerPool.query<{actual_duration_sec:number;training_format:string}>(
          'select actual_duration_sec,training_format from public.workouts where id=$1',[saved.id])).rows).toEqual([{actual_duration_sec:3000,training_format:'with_trainer'}])
        expect((await ownerPool.query("select disposition from public.trainer_finance_sessions where workout_id=$1 and voided_at is null",[saved.id])).rows).toEqual([{disposition:'charged'}])
      } finally {
        await ownerPool.query("delete from app_private.finance_manual_requests where payload->>'clientId'=$1",[clientId])
        for (const table of ['trainer_finance_events','trainer_finance_sessions','trainer_finance_payments','trainer_finance_packages','workouts']) {
          await ownerPool.query(`delete from public.${table} where client_id=$1`,[clientId])
        }
        await ownerPool.query('delete from public.clients where id=$1',[clientId])
      }
    })

    it('revalidates completed dates without choosing another package or charging a plan', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const clientId = randomUUID()
      await ownerPool.query(`insert into public.clients(id,trainer_id,full_name) values($1,$2,'Finance dates fixture')`,[clientId,ACTOR_ID])
      try {
        const packs: string[] = []
        for (const [starts,ends] of [['2026-10-01','2026-10-31'],['2026-11-01','2026-11-30']]) {
          const rows = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query<{item:{id:string}}>(
            `select public.create_trainer_finance_service($1,'session_pack','Пакет',5,0,10000,0,$2,$3,null,null) as item`,[clientId,starts,ends]))
          packs.push(rows[0]!.item.id)
        }
        const created = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query<{s:{id:string;workoutId:string;version:number}}>(
          `select public.create_trainer_finance_manual_session($1,$2,date '2026-10-02','charged',$3,'Комментарий') as s`,[clientId,randomUUID(),packs[0]]))
        const session = created[0]!.s
        await ownerPool.query("update public.workouts set workout_date=date '2026-10-03' where id=$1",[session.workoutId])
        expect((await ownerPool.query('select package_id,version from public.trainer_finance_sessions where id=$1',[session.id])).rows[0]).toEqual({package_id:packs[0],version:String(session.version)})
        await ownerPool.query("update public.workouts set workout_date=date '2026-11-01' where id=$1",[session.workoutId])
        expect((await ownerPool.query('select package_id,disposition,comment from public.trainer_finance_sessions where id=$1',[session.id])).rows[0]).toEqual({package_id:null,disposition:'unassigned',comment:'Комментарий'})
        const details = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query<{s:{disposition:string;packageId:string}}>(
          `select public.update_trainer_finance_session_details_v2($1,$2,'charged',$3,'Комментарий',date '2026-11-02') as s`,[session.id,session.version+1,packs[1]]))
        expect(details[0]?.s).toMatchObject({disposition:'charged',packageId:packs[1]})
        const dateEdit = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>client.query<{s:{disposition:string;packageId:null}}>(
          `select public.update_trainer_finance_session_details_v2($1,$2,'charged',$3,'Комментарий',date '2026-12-02') as s`,[session.id,session.version+2,packs[1]]))
        expect(dateEdit[0]?.s).toMatchObject({disposition:'unassigned',packageId:null})
        const planned = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>savePlannedWorkout(client,{
          id:null,clientId,workoutDate:'2026-10-02',trainingFormat:'with_trainer',startTime:null,endTime:null,notes:null,exercises:[],
        },null))
        await ownerPool.query("update public.workouts set workout_date=date '2026-11-03' where id=$1",[planned.id])
        expect((await ownerPool.query('select id from public.trainer_finance_sessions where workout_id=$1',[planned.id])).rowCount).toBe(0)
      } finally {
        await ownerPool.query("delete from app_private.finance_manual_requests where payload->>'clientId'=$1",[clientId])
        for (const table of ['trainer_finance_events','trainer_finance_sessions','trainer_finance_payments','trainer_finance_packages','workouts']) {
          await ownerPool.query(`delete from public.${table} where client_id=$1`,[clientId])
        }
        await ownerPool.query('delete from public.clients where id=$1',[clientId])
      }
    })

    it('defaults the workout format from services and reverses finance on format changes', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const workoutIds: string[] = []
      await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
      try {
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query(
          `select public.create_trainer_finance_service(
            $1, 'session_pack', 'Абонемент', 5, 0, 500000, 0,
            date '2026-10-01', date '2026-10-31', null, null
          )`, [CLIENT_ID]))
        const workout = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (trainer_id, client_id, created_by, workout_date, status)
           values ($1, $2, $1, date '2026-10-10', 'planned') returning id`,
          [ACTOR_ID, CLIENT_ID],
        )
        const workoutId = workout.rows[0]!.id
        workoutIds.push(workoutId)
        const defaulted = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<{ version: string }>(
            `select public.set_workout_training_format($1, null, 1, true) as version`,
            [workoutId],
          ))
        expect(defaulted[0]?.version).toBe('2')
        expect((await ownerPool.query<{ training_format: string }>(
          'select training_format from public.workouts where id = $1', [workoutId],
        )).rows[0]?.training_format).toBe('with_trainer')

        await ownerPool.query(`update public.workouts set status = 'done', completed_at = now() where id = $1`, [workoutId])
        expect((await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1 and voided_at is null', [workoutId],
        )).rows[0]?.count).toBe('1')
        const selfVersion = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<{ version: string }>(
            `select public.set_workout_training_format($1, 'self', 2, false) as version`, [workoutId],
          ))
        expect(selfVersion[0]?.version).toBe('3')
        expect((await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1 and voided_at is null', [workoutId],
        )).rows[0]?.count).toBe('0')
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query(
          `select public.set_workout_training_format($1, 'with_trainer', 3, false)`, [workoutId],
        ))
        expect((await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1 and voided_at is null', [workoutId],
        )).rows[0]?.count).toBe('1')

        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query(
          `select public.create_trainer_finance_service(
            $1, 'online_coaching', 'Онлайн', 0, 0, 500000, 0,
            date '2026-10-01', date '2026-10-31', null, null
          )`, [CLIENT_ID]))
        const onlineWorkout = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (trainer_id, client_id, created_by, workout_date, status)
           values ($1, $2, $1, date '2026-10-11', 'planned') returning id`,
          [ACTOR_ID, CLIENT_ID],
        )
        workoutIds.push(onlineWorkout.rows[0]!.id)
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query(
          `select public.set_workout_training_format($1, null, 1, true)`, [onlineWorkout.rows[0]!.id],
        ))
        expect((await ownerPool.query<{ training_format: string }>(
          'select training_format from public.workouts where id = $1', [onlineWorkout.rows[0]!.id],
        )).rows[0]?.training_format).toBe('self')

        const clientWorkout = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (trainer_id, client_id, created_by, workout_date, status)
           values ($1, $2, $3, date '2026-10-12', 'planned') returning id`,
          [ACTOR_ID, CLIENT_ID, OTHER_ACTOR_ID],
        )
        workoutIds.push(clientWorkout.rows[0]!.id)
        await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) => client.query(
          `select public.set_workout_training_format($1, 'with_trainer', 1, false)`, [clientWorkout.rows[0]!.id],
        ))
        expect((await ownerPool.query<{ training_format: string }>(
          'select training_format from public.workouts where id = $1', [clientWorkout.rows[0]!.id],
        )).rows[0]?.training_format).toBe('self')
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
        if (workoutIds.length > 0) await ownerPool.query('delete from public.workouts where id = any($1::uuid[])', [workoutIds])
      }
    })

    it('consumes completed trainer workouts once and leaves ambiguous sessions for review', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const workoutIds: string[] = []
      await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
      try {
        const firstPackage = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.create_trainer_finance_service(
              $1, 'session_pack', 'Абонемент 1', 2, 0, 1000000, 0,
              date '2026-09-01', date '2026-09-30', null, null
            ) as result`,
            [CLIENT_ID],
          ))
        const firstPackageId = (firstPackage[0]?.result as { id: string }).id

        const completed = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (
             trainer_id, client_id, created_by, workout_date, status,
             completed_at, notes, training_format
           ) values ($1, $2, $1, date '2026-09-15', 'done', now(), 'Финансы: автосписание', 'with_trainer')
           returning id`,
          [ACTOR_ID, CLIENT_ID],
        )
        const completedId = completed.rows[0]!.id
        workoutIds.push(completedId)
        const charged = await ownerPool.query<{
          disposition: string
          package_id: string | null
          source: string
          version: string
        }>(
          `select disposition, package_id, source, version
           from public.trainer_finance_sessions where workout_id = $1`,
          [completedId],
        )
        expect(charged.rows).toEqual([{
          disposition: 'charged', package_id: firstPackageId,
          source: 'automatic', version: '1',
        }])

        await ownerPool.query(
          `update public.workouts set status = 'done' where id = $1`,
          [completedId],
        )
        const idempotent = await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1 and voided_at is null',
          [completedId],
        )
        expect(idempotent.rows[0]?.count).toBe('1')

        const selfLed = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (
             trainer_id, client_id, created_by, workout_date, status,
             completed_at, notes
           ) values ($1, $2, $3, date '2026-09-16', 'done', now(), 'Финансы: самостоятельная')
           returning id`,
          [ACTOR_ID, CLIENT_ID, OTHER_ACTOR_ID],
        )
        workoutIds.push(selfLed.rows[0]!.id)
        const selfLedCount = await ownerPool.query<{ count: string }>(
          'select count(*) from public.trainer_finance_sessions where workout_id = $1',
          [selfLed.rows[0]!.id],
        )
        expect(selfLedCount.rows[0]?.count).toBe('0')

        await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query(
            `select public.create_trainer_finance_service(
              $1, 'session_pack', 'Абонемент 2', 2, 0, 1000000, 0,
              date '2026-09-01', date '2026-09-30', null, null
            )`,
            [CLIENT_ID],
          ))
        const ambiguous = await ownerPool.query<{ id: string }>(
          `insert into public.workouts (
             trainer_id, client_id, created_by, workout_date, status,
             completed_at, notes, training_format
           ) values ($1, $2, $1, date '2026-09-17', 'done', now(), 'Финансы: неоднозначное', 'with_trainer')
           returning id`,
          [ACTOR_ID, CLIENT_ID],
        )
        const ambiguousId = ambiguous.rows[0]!.id
        workoutIds.push(ambiguousId)
        const pending = await ownerPool.query<{
          id: string
          disposition: string
          package_id: string | null
          version: string
        }>(
          `select id, disposition, package_id, version
           from public.trainer_finance_sessions where workout_id = $1`,
          [ambiguousId],
        )
        expect(pending.rows[0]).toMatchObject({
          disposition: 'unassigned', package_id: null, version: '1',
        })

        const corrected = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          client.query<JsonResultRow>(
            `select public.update_trainer_finance_session(
              $1, 1, 'charged', $2, null
            ) as result`,
            [pending.rows[0]!.id, firstPackageId],
          ))
        expect(corrected[0]?.result).toMatchObject({
          disposition: 'charged', packageId: firstPackageId, version: 2,
        })

        await ownerPool.query(
          'update public.workouts set deleted_at = now() where id = $1',
          [completedId],
        )
        const voided = await ownerPool.query<{ void_reason: string | null }>(
          'select void_reason from public.trainer_finance_sessions where workout_id = $1',
          [completedId],
        )
        expect(voided.rows[0]?.void_reason).toBe('Тренировка больше не завершена')
      } finally {
        await ownerPool.query('delete from public.trainer_finance_events where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_payments where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id = $1', [CLIENT_ID])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id = $1', [CLIENT_ID])
        if (workoutIds.length > 0) {
          await ownerPool.query('delete from public.workouts where id = any($1::uuid[])', [workoutIds])
        }
      }
    })

    it('serializes video meeting joins, deduplicates chat notices and enforces actor, lease and block boundaries', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database not ready')
      const trainer=randomUUID(), athlete=randomUUID(), stranger=randomUUID(), card=randomUUID(), conversation=randomUUID()
      const tab1=randomUUID(),tab2=randomUUID(),tab3=randomUUID()
      const owner=ownerPool
      const runtimeUrl=new URL(requireLocalTestDatabaseUrl()); runtimeUrl.username='fit_api'; runtimeUrl.password=RUNTIME_PASSWORD
      const runtime=new PgDatabasePool({ connectionString:runtimeUrl.toString(),max:2 })
      type State = { available:boolean; meeting:{ id:string; participantCount:number } | null }
      const command = (actor:string, action:string, tab?:string, meeting?:string) => withActorTransaction(runtime,actor,async client => {
        const rows=await client.query<QueryResultRow & { state:State }>('select public.chat_meeting_command($1,$2,$3,$4) as state',[conversation,action,meeting??null,tab??null])
        return rows[0]!.state
      })
      try {
        await owner.query(`insert into public.profiles(id,first_name,account_role) values ($1,'Meeting trainer','trainer'),($2,'Meeting athlete','client'),($3,'Meeting outsider','trainer')`,[trainer,athlete,stranger])
        await owner.query('insert into public.trainers(profile_id) values($1),($2)',[trainer,stranger])
        await owner.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Synthetic meeting client')",[card,trainer,athlete])
        await owner.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',[card,trainer,athlete])
        await owner.query('insert into public.chat_conversations(id,client_id,client_user_id,trainer_id) values($1,$2,$3,$4)',[conversation,card,athlete,trainer])
        await expect(command(stranger,'read')).rejects.toThrow('chat_forbidden')
        let unlock=()=>{}, ready=()=>{}, secondPid=0
        const held=new Promise<void>(resolve=>{ready=resolve})
        const release=new Promise<void>(resolve=>{unlock=resolve})
        const firstPreparing=withActorTransaction(runtime,trainer,async client=>{
          const rows=await client.query<QueryResultRow & { state:State }>('select public.chat_meeting_command($1,$2,$3,$4) as state',[conversation,'prepare',null,tab1])
          ready(); await release; return rows[0]!.state
        })
        let secondPreparing:Promise<State> | undefined
        try {
          await Promise.race([held,firstPreparing])
          secondPreparing=withActorTransaction(runtime,athlete,async client=>{
            secondPid=(await client.query<QueryResultRow & { pid:number }>('select pg_backend_pid() as pid'))[0]!.pid
            const rows=await client.query<QueryResultRow & { state:State }>('select public.chat_meeting_command($1,$2,$3,$4) as state',[conversation,'prepare',null,tab2])
            return rows[0]!.state
          })
          // Prove actual PostgreSQL blocking, not serialization in a one-slot pool.
          await expect.poll(async()=>secondPid===0?0:Number((await owner.query<{ count:number }>('select cardinality(pg_blocking_pids($1)) as count',[secondPid])).rows[0]!.count),{timeout:5000}).toBeGreaterThan(0)
        } finally { unlock() }
        const [first,second]=await Promise.all([firstPreparing,secondPreparing])
        const meeting=first.meeting!.id
        expect(second.meeting!.id).toBe(meeting)
        expect((await owner.query('select * from public.chat_messages where conversation_id=$1',[conversation])).rows).toHaveLength(0)
        await command(trainer,'joined',tab1,meeting)
        await command(trainer,'joined',tab1,meeting)
        await command(trainer,'heartbeat',tab1,meeting)
        await expect(command(athlete,'joined',tab1,meeting)).rejects.toThrow('chat_message_conflict')
        await command(athlete,'joined',tab2,meeting)
        expect((await command(athlete,'read')).meeting?.participantCount).toBe(2)
        const notices=(await owner.query('select * from public.chat_meeting_notices where meeting_id=$1',[meeting])).rows
        expect(notices).toHaveLength(2)
        expect((await withActorTransaction(runtime,stranger,client=>client.query('select id from public.chat_meetings where id=$1',[meeting])))).toEqual([])
        // Same participant reconnects from a fresh tab: no duplicate event.
        await command(trainer,'prepare',tab3)
        await command(trainer,'joined',tab3,meeting)
        expect((await owner.query('select * from public.chat_meeting_notices where meeting_id=$1',[meeting])).rows).toHaveLength(2)
        await command(trainer,'leave',tab1,meeting)
        expect((await command(athlete,'read')).meeting?.participantCount).toBe(2)
        await command(trainer,'leave',tab3,meeting)
        expect((await command(athlete,'read')).meeting?.participantCount).toBe(1)
        await owner.query('update public.chat_conversations set trainer_blocked_at=now() where id=$1',[conversation])
        await expect(command(athlete,'heartbeat',tab2,meeting)).rejects.toThrow('chat_forbidden')
        expect(await command(athlete,'read')).toMatchObject({ available:false,meeting:null })
        await owner.query('update public.chat_conversations set trainer_blocked_at=null where id=$1',[conversation])
        const fresh=await command(trainer,'prepare',randomUUID())
        expect(fresh.meeting?.id).not.toBe(meeting)
        await owner.query("update public.chat_meeting_sessions set expires_at=now()-interval '1 second' where meeting_id=$1",[fresh.meeting!.id])
        expect((await command(trainer,'read')).meeting).toBeNull()
        const lastTab=randomUUID(),last=(await command(trainer,'prepare',lastTab)).meeting!.id
        await command(trainer,'joined',lastTab,last)
        expect((await command(trainer,'leave',lastTab,last)).meeting).toBeNull()
      } finally {
        await runtime.end()
        await owner.query('delete from public.chat_conversations where id=$1',[conversation])
        await owner.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await owner.query('delete from public.clients where id=$1',[card])
        await owner.query('delete from public.trainers where profile_id=any($1::uuid[])',[[trainer,stranger]])
        await owner.query('delete from public.profiles where id=any($1::uuid[])',[[trainer,athlete,stranger]])
      }
    })

    it('preserves original chat participants and history through unbinding, merge and reassignment', async () => {
      if (!ownerPool) throw new Error('Owner pool is not ready')
      const db = await ownerPool.connect()
      const trainer = randomUUID(), athlete = randomUUID(), replacement = randomUUID(), stranger = randomUUID()
      const oldCard = randomUUID(), canonical = randomUUID(), conversation = randomUUID()
      const secondConversation = randomUUID()
      const readMessage = randomUUID(), photoMessage = randomUUID()
      const reader: DatabaseClient = { query: async <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) =>
        (await db.query<Row>(sql, values ? [...values] : undefined)).rows }
      const asActor = async <T>(id: string, work: () => Promise<T>) => {
        await db.query('savepoint chat_history_actor')
        try {
          await db.query('set local role fit_api')
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
          return await work()
        } finally {
          await db.query('rollback to savepoint chat_history_actor')
          await db.query('release savepoint chat_history_actor')
        }
      }
      const threads = (id: string) => asActor(id, () => readAccessibleChatThreads(reader))
      const messages = () => reader.query('select * from public.list_chat_messages_v3($1,null,null,50)', [conversation])
      const open = () => reader.query<{ id: string }>('select public.open_chat($1,$2) as id', [oldCard, trainer])
      try {
        await db.query('begin')
        await db.query(`insert into public.profiles(id,first_name,account_role) values
          ($1,'Synthetic trainer','trainer'),($2,'Original athlete','client'),
          ($3,'Different athlete','client'),($4,'Stranger','trainer')`, [trainer, athlete, replacement, stranger])
        await db.query('insert into public.trainers(profile_id) values($1),($2)', [trainer, stranger])
        await db.query(`insert into public.clients(id,trainer_id,auth_user_id,full_name) values
          ($1,$3,$4,'Synthetic old chat card'),($2,$3,null,'Synthetic canonical card')`,
        [oldCard, canonical, trainer, athlete])
        await db.query('insert into public.chat_conversations(id,client_id,client_user_id,trainer_id) values($1,$2,$3,$4)',
          [conversation, oldCard, athlete, trainer])
        await db.query(`insert into public.chat_messages(id,conversation_id,sender_id,body,created_at)
          values($1,$2,$3,'Read message','2026-10-01T10:00:00Z')`, [readMessage, conversation, athlete])
        await db.query(`insert into public.chat_messages(id,conversation_id,sender_id,body,created_at,
          image_path,image_mime_type,image_width,image_height,image_size_bytes)
          values($1,$2,$3,'','2026-10-01T10:01:00Z','chat-media/synthetic-history.jpg','image/jpeg',100,100,200)`,
        [photoMessage, conversation, athlete])
        await db.query(`update public.chat_conversations set trainer_last_read_at='2026-10-01T10:00:00Z',
          trainer_last_read_message_id=$2 where id=$1`, [conversation, readMessage])
        const storedBefore = (await db.query('select * from public.chat_conversations where id=$1', [conversation])).rows
        const messagesBefore = (await db.query('select * from public.chat_messages where conversation_id=$1 order by id', [conversation])).rows
        expect((await threads(trainer)).find(row => row.conversationId === conversation)).toMatchObject({
          clientId: oldCard, partnerUserId: athlete, partnerName: 'Original athlete', unreadCount: 1, lastMessageBody: 'Фото',
        })

        await db.query('update public.clients set auth_user_id=null,archived_at=now() where id=$1', [oldCard])
        for (const actor of [trainer, athlete]) {
          expect((await threads(actor)).find(row => row.conversationId === conversation)).toBeDefined()
          expect(await asActor(actor, messages)).toHaveLength(2)
          expect(await asActor(actor, open)).toEqual([{ id: conversation }])
        }

        await db.query('update public.clients set auth_user_id=$2 where id=$1', [canonical, athlete])
        await db.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [canonical, trainer, athlete])
        await db.query('update public.clients set merged_into_client_id=$2 where id=$1', [oldCard, canonical])
        for (const actor of [trainer, athlete]) {
          const mergedThreads = await threads(actor)
          expect(mergedThreads.find(row => row.conversationId === conversation)).toMatchObject({
            clientId: canonical, partnerUserId: actor === trainer ? athlete : trainer,
          })
          expect(mergedThreads.filter(row => row.clientId === canonical && row.trainerId === trainer)).toHaveLength(1)
        }
        // Real separate conversations stay separate; only an empty connection
        // candidate for the same canonical pair is suppressed.
        await db.query('insert into public.chat_conversations(id,client_id,client_user_id,trainer_id) values($1,$2,$3,$4)',
          [secondConversation, canonical, athlete, trainer])
        for (const actor of [trainer, athlete]) {
          expect((await threads(actor)).filter(row => row.clientId === canonical).map(row => row.conversationId).sort())
            .toEqual([conversation, secondConversation].sort())
        }

        // Exact Down reproduces the dropped history; Up repairs it without data writes.
        const migration = await readFile(new URL('../../db/migrations/000145_chat_original_participant_history.sql', import.meta.url), 'utf8')
        const [up, down] = migration.split('-- Down Migration')
        if (!up || !down) throw new Error('Chat history migration sections missing')
        await db.query(down)
        expect((await threads(trainer)).find(row => row.conversationId === conversation)).toBeUndefined()
        await db.query(up)
        expect((await threads(trainer)).find(row => row.conversationId === conversation)?.clientId).toBe(canonical)

        // A different canonical owner must not inherit this conversation or its preview.
        await db.query('update public.clients set auth_user_id=$2 where id=$1', [canonical, replacement])
        expect((await threads(trainer)).find(row => row.conversationId === conversation)?.clientId).toBe(oldCard)
        await db.query('update public.clients set auth_user_id=null where id=$1', [canonical])
        await db.query('update public.clients set auth_user_id=$2 where id=$1', [oldCard, replacement])
        expect((await threads(trainer)).find(row => row.conversationId === conversation)).toMatchObject({
          clientId: oldCard, partnerUserId: athlete, partnerName: 'Original athlete', unreadCount: 1,
        })
        expect((await threads(athlete)).find(row => row.conversationId === conversation)).toBeDefined()
        for (const outsider of [replacement, stranger]) {
          expect((await threads(outsider)).find(row => row.conversationId === conversation)).toBeUndefined()
          expect(await asActor(outsider, () => reader.query('select id from public.chat_conversations where id=$1', [conversation]))).toEqual([])
          expect(await asActor(outsider, () => reader.query('select id from public.chat_messages where conversation_id=$1', [conversation]))).toEqual([])
          await expect(asActor(outsider, messages)).rejects.toMatchObject({ code: 'PT403' })
          await expect(asActor(outsider, open)).rejects.toMatchObject({ code: 'PT403' })
        }
        for (const actor of [trainer, athlete]) expect(await asActor(actor, messages)).toHaveLength(2)
        expect((await db.query('select * from public.chat_conversations where id=$1', [conversation])).rows).toEqual(storedBefore)
        expect((await db.query('select * from public.chat_messages where conversation_id=$1 order by id', [conversation])).rows).toEqual(messagesBefore)
        expect((await db.query(`select
          has_function_privilege('fit_api','public.list_chat_threads()','execute') allowed,
          has_function_privilege('public','public.list_chat_threads()','execute') public_allowed`)).rows)
          .toEqual([{ allowed: true, public_allowed: false }])
      } finally {
        await db.query('rollback')
        db.release()
      }
    })

    it('uses the active relationship for trainer and chat lists', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      try {
        const connections = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          readAccessibleConnections,
        )
        expect(connections.memberships).toEqual([
          expect.objectContaining({ clientId: CLIENT_ID, trainerId: ACTOR_ID }),
        ])

        const threads = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => client.query<{
            trainer_id: string
            active_connection: boolean
            conversation_id: string | null
          }>('select trainer_id, active_connection, conversation_id from public.list_chat_threads()'),
        )
        expect(threads).toEqual([{
          trainer_id: ACTOR_ID,
          active_connection: true,
          conversation_id: null,
        }])
      } finally {
        expect((await ownerPool.query('select trainer_id from public.client_trainer_relationships where client_id=$1 and status=\'active\'', [CLIENT_ID])).rows)
          .toEqual([{ trainer_id: ACTOR_ID }])
      }
    })

    it.each([
      ['read_only', 'from public.workouts workout'],
      ['read_write', 'from public.workouts workout'],
      ['read_only', 'from public.workout_exercises'],
      ['read_write', 'from public.workout_exercises'],
    ] as const)('keeps one training snapshot for %s after %s', async (accessMode, boundary) => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const db = runtimePool
      const url = new URL(requireLocalTestDatabaseUrl())
      url.username = 'fit_api'
      url.password = RUNTIME_PASSWORD
      const snapshotPool = new PgDatabasePool({ connectionString: url.toString(), max: 1 })
      const draft: PlannedWorkoutDraft = {
        id: null, clientId: CLIENT_ID, workoutDate: '2026-10-05',
        startTime: '10:00', endTime: '11:00', notes: 'Snapshot before',
        exercises: [{
          position: 0, source: 'system', ref: 'running', customExerciseId: null,
          name: 'Snapshot before', muscleGroup: 'cardio', inputKind: 'distance',
          blockId: randomUUID(), blockType: 'single', blockPreset: 'set', blockRounds: 1,
          restBetweenExercisesSec: 0, restBetweenRoundsSec: 90, restBetweenSetsSec: 90,
          trainerComment: null,
          sets: [{ position: 0, weightKg: null, reps: null, durationMin: 30,
            durationSec: 1800, distanceKm: 5, rpe: 7 }],
        }],
      }
      const created = await withActorTransaction(db, ACTOR_ID,
        (client) => savePlannedWorkout(client, draft, null))
      let tokenHash: string | undefined
      let saved = false
      try {
        await ownerPool.query(
          'update app_private.profile_rollout_assignments set access_mode = $2 where profile_id = $1',
          [ACTOR_ID, accessMode],
        )
        const issued = accessMode === 'read_write'
          ? await new DatabaseYandexAppSessionIssuer(db).issue(PILOT_SUBJECT_HASH)
          : await new DatabasePilotSessionIssuer(db).issue(PILOT_SUBJECT_HASH)
        if (issued === undefined) throw new Error('Fixture session was not issued')
        tokenHash = hashPilotSessionToken(issued.session.token)
        const pool: DatabasePool = {
          async connect() {
            const connection = await snapshotPool.connect()
            return {
              async query<Row extends QueryResultRow = QueryResultRow>(text: string, values?: readonly unknown[]) {
                const rows = await connection.query<Row>(text, values)
                if (!saved && text.includes(boundary)) {
                  saved = true
                  const exercise = draft.exercises[0]
                  const set = exercise?.sets[0]
                  if (exercise === undefined || set === undefined) throw new Error('Missing fixture exercise')
                  // Commit an actual aggregate replacement between the reader's SELECTs.
                  await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, {
                    ...draft, id: created.id, notes: 'Snapshot after',
                    exercises: [{ ...exercise, name: 'Snapshot after', sets: [{ ...set, distanceKm: 8 }] }],
                  }, created.version))
                }
                return rows
              },
              release() { connection.release() },
            }
          },
          end: () => snapshotPool.end(),
        }
        const session: YandexActorSession = { accessMode, token: issued.session.token }
        const reader = new DatabasePilotTrainingDataReader(pool)
        const during = await reader.readTrainingData(session)
        expect(saved).toBe(true)
        expect(during.workouts.find((item) => item.id === created.id)).toMatchObject({
          version: 1, notes: 'Snapshot before',
          exercises: [{ name: 'Snapshot before', sets: [{ plan: { distanceKm: 5 } }] }],
        })
        expect(during.workouts.some((item) => item.id === MEMBER_WORKOUT_ID)).toBe(false)
        const after = await reader.readTrainingData(session)
        expect(after.workouts.find((item) => item.id === created.id)).toMatchObject({
          version: 2, notes: 'Snapshot after',
          exercises: [{ name: 'Snapshot after', sets: [{ plan: { distanceKm: 8 } }] }],
        })
        expect(await readActor(snapshotPool)).toBeNull()
        const connection = await snapshotPool.connect()
        try {
          const settings = await connection.query<{
            isolation: string
            read_only: string
          }>(`select current_setting('transaction_isolation') as isolation,
            current_setting('transaction_read_only') as read_only`)
          expect(settings).toEqual([{ isolation: 'read committed', read_only: 'off' }])
        } finally {
          connection.release()
        }
      } finally {
        await snapshotPool.end()
        await ownerPool.query('delete from public.workouts where id = $1', [created.id])
        if (tokenHash !== undefined) {
          await ownerPool.query('delete from app_private.yandex_app_sessions where token_sha256 = $1', [tokenHash])
          await ownerPool.query('delete from app_private.yandex_pilot_sessions where token_sha256 = $1', [tokenHash])
        }
        await ownerPool.query(
          "update app_private.profile_rollout_assignments set access_mode = 'read_only' where profile_id = $1",
          [ACTOR_ID],
        )
      }
    })

    it('reads bounded home roots and an old active session beyond 100 history rows', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const db = runtimePool
      const target = 'c8100000-0000-4000-8000-000000000001'
      const active = 'c8100000-0000-4000-8000-000000000002'
      await ownerPool.query(`insert into public.clients (id, trainer_id, full_name)
        values ($1, $2, 'Home fixture')`, [target, ACTOR_ID])
      await ownerPool.query('insert into public.client_trainers (client_id, trainer_id) values ($1, $2)', [target, ACTOR_ID])
      try {
        expect(await withActorTransaction(db, ACTOR_ID, (client) => readActiveWorkout(client, target))).toBeNull()
        await ownerPool.query(`insert into public.workouts (trainer_id, client_id, created_by, workout_date, status, completed_at)
          select $1,$2,$1,date '2026-09-01' + i,'done', '2026-09-01T10:00:00Z'::timestamptz + i * interval '1 day'
          from generate_series(0,120) i`, [ACTOR_ID, target])
        await ownerPool.query(`insert into public.workouts (id, trainer_id, client_id, created_by, workout_date, status, started_at)
          values ($1,$2,$3,$2,'2025-01-01','in_progress','2025-01-01T10:00:00Z')`, [active, ACTOR_ID, target])
        await ownerPool.query(`insert into public.workout_exercises (workout_id, trainer_id, client_id, position,
          exercise_source, exercise_ref, exercise_name, muscle_group, input_kind)
          select $1,$2,$3,i,'system','running','Preview ' || i,'cardio','distance'
          from generate_series(0,2) i`, [active, ACTOR_ID, target])
        await ownerPool.query(`insert into public.workouts (trainer_id, client_id, created_by, workout_date, status)
          values ($1,$2,$1,'2026-10-07','planned'),($1,$2,$1,'2026-10-08','planned'),
            ($1,$2,$1,'2026-10-08','planned'),($1,$2,$1,'2026-10-09','planned'),
            ($1,$2,$1,'2026-10-10','planned'),($1,$2,$1,'2027-01-01','cancelled')`, [ACTOR_ID, target])
        const statements: string[] = []
        const read = await withActorTransaction(db, ACTOR_ID, (client) => readWorkoutHome({
          query(text, values) { statements.push(text); return client.query(text, values) },
        }, '2026-10-08'))
        const home = read.filter((item) => item.clientId === target)
        expect(home).toHaveLength(6)
        expect(home.filter((item) => item.status === 'in_progress').map((item) => item.id)).toEqual([active])
        expect(home.filter((item) => item.status === 'planned').map((item) => item.workoutDate).sort())
          .toEqual(['2026-10-07', '2026-10-08', '2026-10-08'])
        expect(home.find((item) => item.status === 'done')?.workoutDate).toBe('2026-12-30')
        expect(home.find((item) => item.id === active)).toMatchObject({ exerciseCount: 3, exerciseNames: ['Preview 0', 'Preview 1'] })
        expect(home.filter((item) => item.id !== active).every((item) => item.exerciseCount === 0 && item.exerciseNames.length === 0)).toBe(true)
        expect(JSON.stringify(home)).not.toMatch(/"sets"|"exercises"/)
        expect(statements).toHaveLength(1)
        expect(statements[0]).not.toMatch(/workout_sets|personal_record/)
        expect(await withActorTransaction(db, ACTOR_ID, (client) => readActiveWorkout(client, target)))
          .toEqual({ id: active, workoutDate: '2025-01-01', status: 'in_progress' })
        await ownerPool.query('update public.workouts set deleted_at = now() where id = $1', [active])
        expect(await withActorTransaction(db, ACTOR_ID, (client) => readActiveWorkout(client, target))).toBeNull()
        expect((await withActorTransaction(db, OUTSIDE_TRAINER_ID, (client) => readWorkoutHome(client, '2026-10-08')))
          .filter((item) => item.clientId === target)).toEqual([])
        await expect(withActorTransaction(db, OUTSIDE_TRAINER_ID, (client) => readActiveWorkout(client, target)))
          .rejects.toMatchObject({ failure: 'not_found' })
      } finally {
        await ownerPool.query('delete from public.workouts where client_id = $1', [target])
        await ownerPool.query('delete from public.client_trainers where client_id = $1', [target])
        await ownerPool.query('delete from public.clients where id = $1', [target])
      }
    })

    it('keeps timed and untimed representatives without changing existing context tie choices', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const db = runtimePool
      const target = 'c8200000-0000-4000-8000-000000000001'
      await ownerPool.query(`insert into public.clients (id, trainer_id, full_name) values ($1,$2,'Tie fixture')`, [target, ACTOR_ID])
      await ownerPool.query('insert into public.client_trainers (client_id, trainer_id) values ($1,$2)', [target, ACTOR_ID])
      try {
        await ownerPool.query(`insert into public.workouts (id, trainer_id, client_id, created_by, workout_date, start_time, status, completed_at)
          values ('10000000-0000-4000-8000-000000000101',$1,$2,$1,'2026-10-07','10:00','done',now()),
            ('10000000-0000-4000-8000-000000000102',$1,$2,$1,'2026-10-07',null,'done',now()),
            ('10000000-0000-4000-8000-000000000103',$1,$2,$1,'2026-10-09','10:00','planned',null),
            ('10000000-0000-4000-8000-000000000104',$1,$2,$1,'2026-10-09',null,'planned',null)`, [ACTOR_ID, target])
        const roots = await withActorTransaction(db, ACTOR_ID, (client) => client.query<{ id: string; date: string; time: string | null; status: string }>(`
          select id, workout_date::text date, start_time::text time, status from public.workouts where client_id=$1
          order by workout_date desc, start_time desc nulls last, created_at desc, id`, [target]))
        const home = (await withActorTransaction(db, ACTOR_ID, (client) => readWorkoutHome(client, '2026-10-08'))).filter((item) => item.clientId === target)
        expect(home).toHaveLength(4)
        const expectedDone = roots.filter((item) => item.status === 'done').sort((a,b) => `${b.date}${b.time ?? ''}${b.id}`.localeCompare(`${a.date}${a.time ?? ''}${a.id}`))[0]?.id
        const expectedPlan = roots.filter((item) => item.status === 'planned').sort((a,b) => `${a.date}${a.time ?? ''}${a.id}`.localeCompare(`${b.date}${b.time ?? ''}${b.id}`))[0]?.id
        expect(home.filter((item) => item.status === 'done').sort((a,b) => `${b.workoutDate}${b.startTime ?? ''}${b.id}`.localeCompare(`${a.workoutDate}${a.startTime ?? ''}${a.id}`))[0]?.id).toBe(expectedDone)
        expect(home.filter((item) => item.status === 'planned').sort((a,b) => `${a.workoutDate}${a.startTime ?? ''}${a.id}`.localeCompare(`${b.workoutDate}${b.startTime ?? ''}${b.id}`))[0]?.id).toBe(expectedPlan)
      } finally {
        await ownerPool.query('delete from public.workouts where client_id=$1', [target])
        await ownerPool.query('delete from public.client_trainers where client_id=$1', [target])
        await ownerPool.query('delete from public.clients where id=$1', [target])
      }
    })

    it('keeps home and active reads scoped to client and workout-author RLS for each role', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')
      const db = runtimePool
      for (const actorId of [ACTOR_ID, MEMBER_TRAINER_ID, OTHER_ACTOR_ID, OUTSIDE_TRAINER_ID]) {
        const roots = await withActorTransaction(db, actorId, (client) => client.query<{ id: string; client_id: string }>(
          'select id, client_id from public.workouts where deleted_at is null'))
        const home = await withActorTransaction(db, actorId, (client) => readWorkoutHome(client, '2026-10-08'))
        expect(home.every((item) => roots.some((root) => root.id === item.id && root.client_id === item.clientId))).toBe(true)
        const visible = await withActorTransaction(db, actorId, (client) => client.query<{ id: string }>(
          'select id from public.clients where id = $1', [CLIENT_ID]))
        if (visible.length === 0) {
          await expect(withActorTransaction(db, actorId, (client) => readActiveWorkout(client, CLIENT_ID)))
            .rejects.toMatchObject({ failure: 'not_found' })
        } else {
          const active = await withActorTransaction(db, actorId, (client) => readActiveWorkout(client, CLIENT_ID))
          const expected = await withActorTransaction(db, actorId, (client) => client.query<{ id: string }>(`
            select id from public.workouts where client_id = $1 and deleted_at is null and status = 'in_progress'
            order by workout_date desc, start_time desc nulls last, created_at desc, id limit 1`, [CLIENT_ID]))
          expect(active?.id ?? null).toBe(expected[0]?.id ?? null)
        }
      }
    })

    it('aggregates client stats over more than 100 roots without reading exercises or sets', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const fixtureClientId = 'c8000000-0000-4000-8000-000000000001'
      const db = runtimePool
      await ownerPool.query(`insert into public.clients (id, trainer_id, full_name)
        values ($1, $2, 'Stats fixture')`, [fixtureClientId, ACTOR_ID])
      await ownerPool.query(`insert into public.client_trainers (client_id, trainer_id) values ($1, $2)`, [fixtureClientId, ACTOR_ID])
      const read = (today: string) => withActorTransaction(db, ACTOR_ID,
        (client) => readClientWorkoutStats(client, fixtureClientId, today))
      try {
        expect(await read('2026-10-06')).toEqual({ doneCount: 0, completionPercent: null, lastWorkoutDate: null, daysInWork: null, needsAttention: false })
        await ownerPool.query(`insert into public.workouts (trainer_id, client_id, created_by, workout_date, status)
          values ($1,$2,$1,'2026-10-07','planned')`, [ACTOR_ID, fixtureClientId])
        expect(await read('2026-10-06')).toEqual({ doneCount: 0, completionPercent: null, lastWorkoutDate: null, daysInWork: 0, needsAttention: false })
        await ownerPool.query(`insert into public.workouts (trainer_id, client_id, created_by, workout_date, status, completed_at)
          select $1, $2, $1, date '2026-09-01', 'done', '2026-09-01T10:00:00Z'::timestamptz
          from generate_series(1, 120)`, [ACTOR_ID, fixtureClientId])
        await ownerPool.query(`insert into public.workouts (trainer_id, client_id, created_by, workout_date, status, deleted_at, started_at, completed_at)
          values ($1,$2,$1,'2026-09-02','planned',null,null,null),
            ($1,$2,$1,'2026-10-06','planned',null,null,null), ($1,$2,$1,'2026-10-07','planned',null,null,null),
            ($1,$2,$1,'2026-10-07','cancelled',null,null,null),
            ($1,$2,$1,'2026-09-03','in_progress',null,'2026-09-03T10:00:00Z',null),
            ($1,$2,$1,'2020-01-01','done',now(),null,'2020-01-01T10:00:00Z')`, [ACTOR_ID, fixtureClientId])
        const statements: string[] = []
        const stats = await withActorTransaction(db, ACTOR_ID, (client) => readClientWorkoutStats({
          query(text, values) {
            statements.push(text)
            return client.query(text, values)
          },
        }, fixtureClientId, '2026-10-06'))
        expect(stats).toEqual({ doneCount: 120, completionPercent: 98, lastWorkoutDate: '2026-09-01', daysInWork: 35, needsAttention: true })
        expect(statements).toHaveLength(1)
        expect(statements[0]).not.toMatch(/workout_exercises|workout_sets/)
        expect(await read('2026-09-14')).toMatchObject({ needsAttention: false })
        expect(await read('2026-09-15')).toMatchObject({ needsAttention: true })
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID,
          (client) => readClientWorkoutStats(client, fixtureClientId, '2026-10-06'))).rejects.toMatchObject({ failure: 'not_found' })
      } finally {
        await ownerPool.query('delete from public.workouts where client_id = $1', [fixtureClientId])
        await ownerPool.query('delete from public.client_trainers where client_id = $1', [fixtureClientId])
        await ownerPool.query('delete from public.clients where id = $1', [fixtureClientId])
      }
    })

    it('keeps client stats scoped to workout author and client RLS', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')
      const db = runtimePool
      await expect(withActorTransaction(db, MEMBER_TRAINER_ID, client => readClientWorkoutStats(client, CLIENT_ID, '2026-10-06'))).rejects.toMatchObject({ failure: 'not_found' })
      for (const actorId of [ACTOR_ID, OTHER_ACTOR_ID]) {
        const summaries = await withActorTransaction(db, actorId, (client) => client.query<{ workout_date: string; status: string } & QueryResultRow>(`
          select workout_date::text, status from public.workouts where client_id = $1 and deleted_at is null`, [CLIENT_ID]))
        const expectedDone = summaries.filter((item) => item.status === 'done')
        const expectedMissed = summaries.filter((item) => item.status === 'cancelled' || (item.status === 'planned' && item.workout_date < '2026-10-06'))
        const stats = await withActorTransaction(db, actorId, (client) => readClientWorkoutStats(client, CLIENT_ID, '2026-10-06'))
        expect(stats.doneCount).toBe(expectedDone.length)
        expect(stats.completionPercent).toBe(expectedDone.length + expectedMissed.length === 0 ? null
          : Math.round(expectedDone.length / (expectedDone.length + expectedMissed.length) * 100))
      }
    })

    it('pages filtered workout history beyond 100 rows without loading metadata or deleted roots', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const ids = Array.from({ length: 103 }, (_, index) =>
        `c5000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`)
      const otherClientId = 'c7000000-0000-4000-8000-000000000001'
      const otherWorkoutId = 'c7000000-0000-4000-8000-000000000002'
      await ownerPool.query(`
        insert into public.clients (id, trainer_id, full_name)
        values ($1, $2, 'Pagination fixture')
      `, [otherClientId, ACTOR_ID])
      await ownerPool.query(`insert into public.client_trainers (client_id, trainer_id) values ($1, $2)`,
        [otherClientId, ACTOR_ID])
      await ownerPool.query(`
        insert into public.workouts (id, trainer_id, client_id, created_by, workout_date, status)
        values ($1, $2, $3, $2, date '2026-02-01', 'planned')
      `, [otherWorkoutId, ACTOR_ID, otherClientId])
      await ownerPool.query(`
        insert into public.workouts (id, trainer_id, client_id, created_by, workout_date, status, deleted_at)
        select id, $2::uuid, $3::uuid, $2::uuid, date '2026-01-01' + (position::int - 1),
          'planned', case when position = 103 then now() else null end
        from unnest($1::uuid[]) with ordinality as fixture(id, position)
      `, [ids, ACTOR_ID, CLIENT_ID])
      try {
        const db = runtimePool
        const otherDetail = await withActorTransaction(db, ACTOR_ID,
          (client) => readAccessibleTrainingData(client, { limit: 1, offset: 0, workoutId: otherWorkoutId }))
        expect(otherDetail.workouts.map((item) => item.id)).toEqual([otherWorkoutId])
        const readPage = (offset: number) => withActorTransaction(db, ACTOR_ID,
          (client) => readAccessibleTrainingData(client, {
            limit: 20, offset, clientId: CLIENT_ID, from: '2026-01-01', to: '2026-04-30', scope: 'workouts',
          }))
        const first = await readPage(0)
        const second = await readPage(20)
        const last = await readPage(100)
        const beyond = await readPage(120)
        expect(first.workouts.map((item) => item.id)).toEqual(ids.slice(82, 102).reverse())
        expect(second.workouts.map((item) => item.id)).toEqual(ids.slice(62, 82).reverse())
        expect(first).toMatchObject({
          totalWorkouts: 102, hasMoreWorkouts: true, customExercises: [], attention: [], attentionPreferences: [],
        })
        expect(last.workouts.map((item) => item.id)).toEqual(ids.slice(0, 2).reverse())
        expect(last).toMatchObject({ totalWorkouts: 102, hasMoreWorkouts: false })
        expect(beyond).toMatchObject({ workouts: [], totalWorkouts: 102, hasMoreWorkouts: false })
        const old = await withActorTransaction(db, ACTOR_ID, (client) => readAccessibleTrainingData(client, {
          limit: 1, offset: 0, workoutId: ids[0]!, scope: 'workouts',
        }))
        expect(old.workouts.map((item) => item.id)).toEqual([ids[0]])
        const sameDay = await withActorTransaction(db, ACTOR_ID, (client) => readAccessibleTrainingData(client, {
          limit: 20, offset: 0, clientId: CLIENT_ID, from: '2026-01-01', to: '2026-01-01', scope: 'workouts',
        }))
        expect(sameDay.workouts.map((item) => item.id)).toEqual([ids[0]])
        const deleted = await withActorTransaction(db, ACTOR_ID, (client) => readAccessibleTrainingData(client, {
          limit: 1, offset: 0, workoutId: ids[102]!, scope: 'workouts',
        }))
        expect(deleted.workouts).toEqual([])
      } finally {
        await ownerPool.query('delete from public.workouts where id = any($1::uuid[])', [ids])
        await ownerPool.query('delete from public.workouts where id = $1', [otherWorkoutId])
        await ownerPool.query('delete from public.client_trainers where client_id = $1', [otherClientId])
        await ownerPool.query('delete from public.clients where id = $1', [otherClientId])
      }
    })

    it('preserves author and tenant RLS for filtered lists and direct workout IDs', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')
      for (const actorId of [MEMBER_TRAINER_ID, OUTSIDE_TRAINER_ID]) {
        const detail = await withActorTransaction(runtimePool, actorId,
          (client) => readAccessibleTrainingData(client, {
            limit: 1, offset: 0, clientId: CLIENT_ID, workoutId: ROOT_WORKOUT_ID, scope: 'workouts',
          }))
        expect(detail).toMatchObject({ workouts: [], totalWorkouts: 0, hasMoreWorkouts: false })
      }
      const clientDetail = await withActorTransaction(runtimePool, OTHER_ACTOR_ID,
        (client) => readAccessibleTrainingData(client, {
          limit: 1, offset: 0, workoutId: ROOT_WORKOUT_ID, scope: 'workouts',
        }))
      expect(clientDetail.workouts[0]).toMatchObject({
        id: ROOT_WORKOUT_ID, exercises: [{ ref: 'running', sets: [{ plan: { distanceKm: 5 } }] }],
      })
    })

    it('reads metadata without selecting workout roots or their children', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')
      const statements: string[] = []
      const metadata = await withActorTransaction(runtimePool, ACTOR_ID, (client) => readAccessibleTrainingData({
        query: <Row extends QueryResultRow>(text: string, values?: readonly unknown[]) => {
          statements.push(text)
          return client.query<Row>(text, values)
        },
      }, { limit: 1, offset: 0, scope: 'metadata' }))
      expect(metadata.workouts).toEqual([])
      expect(metadata.customExercises).toMatchObject([{ id: ROOT_CUSTOM_EXERCISE_ID }])
      expect(statements.some((text) => text.includes('from public.workouts workout')
        || text.includes('from public.workout_exercises') || text.includes('from public.workout_sets'))).toBe(false)
    })

    it('keeps exercise catalogs and workout aggregates inside author-scoped access', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      const rootData = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        readAccessibleTrainingData,
      )
      expect(rootData.customExercises).toMatchObject([
        { id: ROOT_CUSTOM_EXERCISE_ID, name: 'Тяга саней' },
      ])
      expect(rootData.workouts.map((workout) => workout.id)).toEqual([
        ROOT_WORKOUT_ID,
        CLIENT_WORKOUT_ID,
      ])
      expect(rootData.workouts[0]?.exercises[0]).toMatchObject({
        ref: 'running',
        sets: [{ plan: { durationSec: 1800, distanceKm: 5, rpe: 7 } }],
      })

      const memberData = await withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        readAccessibleTrainingData,
      )
      expect(memberData.customExercises).toMatchObject([
        { id: MEMBER_CUSTOM_EXERCISE_ID, name: 'Темповый бег' },
      ])
      expect(memberData.workouts).toEqual([])

      const clientData = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        readAccessibleTrainingData,
      )
      expect(clientData.customExercises).toMatchObject([
        {
          id: ROOT_CUSTOM_EXERCISE_ID,
          name: 'Тяга саней',
          createdBy: ACTOR_ID,
        },
      ])
      expect(clientData.workouts.map((workout) => workout.id)).toEqual([
        MEMBER_WORKOUT_ID,
        ROOT_WORKOUT_ID,
        CLIENT_WORKOUT_ID,
      ])

      const outsideData = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        readAccessibleTrainingData,
      )
      expect(outsideData).toEqual({
        accessMode: 'read_only',
        customExercises: [],
        workouts: [],
        attention: [],
        attentionPreferences: [],
        hasMoreWorkouts: false,
        totalWorkouts: 0,
      })
    })

    it.skipIf(!process.env.TEST_CUSTOM_PHOTO_S3_ENDPOINT)('persists custom photos through the real local API, PostgreSQL and S3 with safe retries', async () => {
      const endpoint = process.env.TEST_CUSTOM_PHOTO_S3_ENDPOINT!
      if (new URL(endpoint).hostname !== '127.0.0.1' || new URL(endpoint).protocol !== 'http:') throw new Error('Only owned local S3 is allowed')
      const bucket = process.env.TEST_CUSTOM_PHOTO_S3_BUCKET ?? 'fit-custom-photos-test'
      const url = new URL(requireLocalTestDatabaseUrl()); url.username = 'fit_api'; url.password = RUNTIME_PASSWORD
      const pool = new PgDatabasePool({ connectionString: url.toString(), max: 4 })
      const s3 = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'fit-local-media', secretAccessKey: 'fit-local-media-test-only' } })
      const media = new YandexMediaObjectStorage({ provider: 'cloudru', bucket, accessKeyId: 'fit-local-media', secretAccessKey: 'fit-local-media-test-only' })
      // Existing storage test seam; all actual SDK requests stay on local S3.
      Object.assign(media, { client: s3 })
      const writes = vi.spyOn(media, 'write'), removes = vi.spyOn(media, 'remove')
      const profiles: string[] = [], ids: string[] = []
      const subject = randomBytes(32).toString('hex')
      const registration = await new DatabaseYandexNativeRegistrar(pool).register(subject, { accountRole: 'client', firstName: 'Synthetic photo', timezone: 'Europe/Moscow' })
      profiles.push(registration.profileId)
      const issued = await new DatabaseYandexAppSessionIssuer(pool).issue(subject)
      if (!issued) throw new Error('Synthetic session not issued')
      const headers = { 'x-fit-session': issued.session.token }
      await new DatabasePilotDomainWriter(pool).createQuickOwnClient({ accessMode: 'read_write', token: issued.session.token }, 'Synthetic photo')
      let loseCommit = true
      const uncertainPool: DatabasePool = {
        connect: async () => {
          const connection = await pool.connect(); let inserted = false
          return { query: async <Row extends QueryResultRow>(sql: string, values?: readonly unknown[]) => {
            const rows = await connection.query<Row>(sql, values)
            if (sql.includes('create_custom_exercise_with_photo(')) inserted = true
            if (sql.trim().toLowerCase() === 'commit' && inserted && loseCommit) { loseCommit = false; throw new Error('synthetic_lost_commit_reply') }
            return rows
          }, release: () => connection.release() }
        }, end: () => Promise.resolve(),
      }
      const photos = new DatabasePilotCustomExercisePhotos(uncertainPool, media)
      const app = buildApp({ pilotCustomExercisePhotos: photos, pilotTrainingDataReader: new DatabasePilotTrainingDataReader(pool), pilotDomainWriter: new DatabasePilotDomainWriter(pool), logger: false })
      const dataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACAAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAQEBAQEBAgEBAgMCAgIDBQMDAwMFBgUFBQUFBgcGBgYGBgYHBwcHBwcHBwgICAgICAoKCgoKCwsLCwsLCwsLC//bAEMBAgICAwMDBQMDBQwIBggMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDP/dAAQAAf/aAAwDAQACEQMRAD8A/p4ooor/ADTPz8//2Q=="
      const bytes = Buffer.from(dataUrl.split(',')[1]!, 'base64'), sha = createHash('sha256').update(bytes).digest('hex')
      const image = { dataUrl, mimeType: 'image/jpeg', width: 8, height: 8, sizeBytes: bytes.length }
      const makePayload = () => { const id = randomUUID(); ids.push(id); return { id, draft: { name: `PhotoAPI ${id}`, muscleGroup: 'chest', inputKind: 'strength' }, image } }
      const post = (payload: ReturnType<typeof makePayload>) => app.inject({ method: 'POST', url: '/v1/custom-exercises/with-photo', headers, payload })
      const signed = async (id: string) => {
        const response = await app.inject({ method: 'GET', url: `/v1/custom-exercises/${id}/photo`, headers })
        expect(response.statusCode).toBe(200)
        const file = await fetch(response.json<{ url: string }>().url)
        expect(file.status).toBe(200); expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes)
      }
      try {
        const lost = makePayload(), first = await post(lost)
        expect(first.statusCode).toBe(503)
        expect(writes).toHaveBeenCalledTimes(1); expect(removes).not.toHaveBeenCalled()
        const retry = await post(lost)
        expect(retry.statusCode).toBe(201); expect(writes).toHaveBeenCalledTimes(1)
        expect((await ownerPool!.query<{ count: string }>('select count(*) from public.custom_exercises where id=$1', [lost.id])).rows[0]?.count).toBe('1')
        await signed(lost.id)
        vi.spyOn(media, 'sign').mockRejectedValueOnce(new Error('synthetic_signing_failure'))
        expect((await app.inject({ method: 'GET', url: `/v1/custom-exercises/${lost.id}/photo`, headers })).statusCode).toBe(503)
        expect(removes).not.toHaveBeenCalled(); await signed(lost.id)
        const failed = makePayload(); writes.mockRejectedValueOnce(new Error('synthetic_storage_failure'))
        expect((await post(failed)).statusCode).toBe(503)
        expect((await ownerPool!.query('select id from public.custom_exercises where id=$1', [failed.id])).rows).toHaveLength(0)
        expect((await post(failed)).statusCode).toBe(201); await signed(failed.id)
        const concurrent = makePayload(), replies = await Promise.all([post(concurrent), post(concurrent)])
        expect(replies.map(r => r.statusCode)).toEqual([201, 201]); await signed(concurrent.id)
        const edited = await app.inject({ method: 'PUT', url: `/v1/custom-exercises/${lost.id}`, headers, payload: { draft: { ...lost.draft, description: 'Photo retained' }, expectedVersion: 1 } })
        expect(edited.statusCode).toBe(200)
        const loaded = await app.inject({ method: 'GET', url: '/v1/training-data?scope=metadata', headers })
        expect(loaded.statusCode).toBe(200)
        const exercise = loaded.json<PilotTrainingDataResponse>().customExercises.find(item => item.id === lost.id)
        expect(exercise).toMatchObject({ version: 2, image: { path: `${registration.profileId}/${lost.id}/${sha}.jpg`, sha256: sha, sizeBytes: bytes.length } })
        const outsideSubject = randomBytes(32).toString('hex')
        const outside = await new DatabaseYandexNativeRegistrar(pool).register(outsideSubject, { accountRole: 'client', firstName: 'Other synthetic photo', timezone: 'Europe/Moscow' }); profiles.push(outside.profileId)
        const outsideSession = await new DatabaseYandexAppSessionIssuer(pool).issue(outsideSubject)
        if (!outsideSession) throw new Error('Other synthetic session not issued')
        expect((await app.inject({ method: 'GET', url: `/v1/custom-exercises/${lost.id}/photo`, headers: { 'x-fit-session': outsideSession.session.token } })).statusCode).toBe(404)
        const plain = await app.inject({ method: 'POST', url: '/v1/custom-exercises', headers, payload: { ...lost.draft, name: `Plain ${lost.id}` } })
        expect(plain.statusCode).toBe(201); ids.push(plain.json<{ exercise: { id: string } }>().exercise.id)
        expect(plain.json<{ exercise: { image?: unknown } }>().exercise.image).toBeUndefined()
        expect(removes).not.toHaveBeenCalled()
      } finally {
        await app.close()
        for (const id of ids) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: `custom-exercise-media/${registration.profileId}/${id}/${sha}.jpg` }))
        await ownerPool!.query('delete from public.custom_exercises where id=any($1::uuid[])', [ids])
        await ownerPool!.query('delete from public.clients where auth_user_id=any($1::uuid[])', [profiles])
        await ownerPool!.query('delete from public.profiles where id=any($1::uuid[])', [profiles])
        await pool.end(); s3.destroy()
      }
    })

    describe('custom exercise photo metadata', () => {
      const ids: string[] = []
      const nextId = () => { const id = randomUUID(); ids.push(id); return id }
      const image = (id: string, actor = OTHER_ACTOR_ID) => ({ path: `${actor}/${id}/${'a'.repeat(64)}.jpg`, mimeType: 'image/jpeg', width: 8, height: 8, sizeBytes: 4, sha256: 'a'.repeat(64) })
      const draft = (id: string) => ({ name: `Photo ${id}`, muscleGroup: 'back', inputKind: 'strength' })
      function call(actor: string, id: string, value: object = draft(id), photo: object = image(id, actor)) {
        if (!runtimePool) throw new Error('Runtime pool not ready')
        return withActorTransaction(runtimePool, actor, client => client.query<{ id: string; created_by: string; trainer_id: string; version: string; image_path: string }>(
          'select * from public.create_custom_exercise_with_photo($1, $2::jsonb, $3::jsonb)', [id, JSON.stringify(value), JSON.stringify(photo)]))
      }
      afterEach(async () => { if (ownerPool && ids.length) await ownerPool.query('delete from public.custom_exercises where id = any($1::uuid[])', [ids.splice(0)]) })
      it('keeps the author, metadata and one stable row across retries', async () => {
        const id = nextId(), photo = image(id)
        const first = await call(OTHER_ACTOR_ID, id), second = await call(OTHER_ACTOR_ID, id)
        expect(first).toEqual(second); expect(first[0]).toMatchObject({ id, created_by: OTHER_ACTOR_ID, trainer_id: ACTOR_ID, version: '1', image_path: photo.path })
        const data = await withActorTransaction(runtimePool!, OTHER_ACTOR_ID, readAccessibleTrainingData)
        expect(data.customExercises.find(item => item.id === id)?.image).toEqual(photo)
        expect((await ownerPool!.query<{ count: string }>('select count(*) from public.custom_exercises where id=$1', [id])).rows[0]?.count).toBe('1')
      })
      it('preserves legacy image metadata without requiring a new hash or path', async () => {
        const id = nextId()
        await ownerPool!.query(`insert into public.custom_exercises
          (id, trainer_id, created_by, name, muscle_group, input_kind, image_path, image_mime_type, image_width, image_height, image_size_bytes)
          values ($1,$2,$3,'Legacy photo','back','strength','legacy/original.jpg','image/jpeg',2048,2048,1024)`, [id, ACTOR_ID, OTHER_ACTOR_ID])
        await withActorTransaction(runtimePool!, OTHER_ACTOR_ID, client => updateCustomExercise(client, id, { ...draft(id), muscleGroup: 'back', inputKind: 'strength' }, 1))
        const stored = await ownerPool!.query('select image_path, image_width, image_sha256 from public.custom_exercises where id=$1', [id])
        expect(stored.rows).toEqual([{ image_path: 'legacy/original.jpg', image_width: 2048, image_sha256: null }])
        const data = await withActorTransaction(runtimePool!, OTHER_ACTOR_ID, readAccessibleTrainingData)
        expect(data.customExercises.find(item => item.id === id)).not.toHaveProperty('image')
      })
      it('serializes simultaneous retries without a second row or version bump', async () => {
        const id = nextId()
        const [first, second] = await Promise.all([call(OTHER_ACTOR_ID, id), call(OTHER_ACTOR_ID, id)])
        expect(first).toEqual(second); expect(first[0]?.version).toBe('1')
      })
      it('denies another owner and keeps cross-tenant photo metadata invisible', async () => {
        const id = nextId(); await call(OTHER_ACTOR_ID, id)
        await expect(call(OUTSIDE_TRAINER_ID, id)).rejects.toThrow('custom_exercise_forbidden')
        const outside = await withActorTransaction(runtimePool!, OUTSIDE_TRAINER_ID, readAccessibleTrainingData)
        expect(outside.customExercises.find(item => item.id === id)).toBeUndefined()
        const trainer = await withActorTransaction(runtimePool!, ACTOR_ID, readAccessibleTrainingData)
        expect(trainer.customExercises.find(item => item.id === id)?.image?.path).toBe(image(id).path)
      })
      it('rejects a changed replay and preserves the image during normal metadata edits', async () => {
        const id = nextId(); await call(OTHER_ACTOR_ID, id)
        await expect(call(OTHER_ACTOR_ID, id, { ...draft(id), name: 'Changed replay' })).rejects.toThrow('custom_exercise_conflict')
        await withActorTransaction(runtimePool!, OTHER_ACTOR_ID, client => updateCustomExercise(client, id, { ...draft(id), muscleGroup: 'back', inputKind: 'strength', description: 'Edited description' }, 1))
        const data = await withActorTransaction(runtimePool!, OTHER_ACTOR_ID, readAccessibleTrainingData)
        expect(data.customExercises.find(item => item.id === id)).toMatchObject({ image: image(id), description: 'Edited description', version: 2 })
      })
      it('enforces metadata limits and owner-bound paths at the database boundary', async () => {
        for (const patch of [{ mimeType: null }, { mimeType: 'image/png' }, { width: 1601 }, { height: 0 }, { sizeBytes: 2097153 }, { sha256: 'bad' }, { path: '../other.jpg' }]) {
          const id = nextId(); await expect(call(OTHER_ACTOR_ID, id, draft(id), { ...image(id), ...patch })).rejects.toThrow('custom_exercise_invalid')
        }
      })
    })

    it('preserves client ownership for custom exercises in a shared partition', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const draft = {
        name: 'Клиентская тяга блока',
        muscleGroup: 'back' as const,
        inputKind: 'strength' as const,
      }
      const exercise = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => createCustomExercise(client, draft),
      )
      try {
        const stored = await ownerPool.query<{
          created_by: string
          trainer_id: string
        } & QueryResultRow>(
          'select created_by, trainer_id from public.custom_exercises where id = $1',
          [exercise.id],
        )
        expect(stored.rows).toEqual([{
          created_by: OTHER_ACTOR_ID,
          trainer_id: ACTOR_ID,
        }])

        const updated = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => updateCustomExercise(
            client,
            exercise.id,
            { ...draft, name: 'Клиентская тяга блока с паузой' },
            1,
          ),
        )
        expect(updated).toMatchObject({
          name: 'Клиентская тяга блока с паузой',
          version: 2,
        })

        for (const actorId of [ACTOR_ID, OTHER_ACTOR_ID]) {
          const data = await withActorTransaction(
            runtimePool,
            actorId,
            readAccessibleTrainingData,
          )
          expect(data.customExercises).toEqual(expect.arrayContaining([
            expect.objectContaining({
              id: exercise.id,
              createdBy: OTHER_ACTOR_ID,
            }),
          ]))
        }
        const outside = await withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          readAccessibleTrainingData,
        )
        expect(outside.customExercises.some((item) => item.id === exercise.id)).toBe(false)
        await expect(withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          (client) => updateCustomExercise(client, exercise.id, draft, 2),
        )).rejects.toMatchObject({ failure: 'forbidden' })

        const archived = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => setCustomExerciseArchived(client, exercise.id, true, 2),
        )
        expect(archived).toMatchObject({ version: 3 })
        expect(archived.archivedAt).not.toBeNull()
      } finally {
        await ownerPool.query(
          'delete from public.custom_exercises where id = $1',
          [exercise.id],
        )
      }
    })

    it('shows memberships to the client cohort and active invitations only to their creator', async () => {
      if (runtimePool === undefined) throw new Error('Runtime pool is not ready')

      const clientConnections = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        readAccessibleConnections,
      )
      expect(clientConnections.memberships).toHaveLength(1)
      expect(clientConnections.invitations).toEqual([])

      const memberConnections = await withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        readAccessibleConnections,
      )
      expect(memberConnections.memberships).toEqual([])
      expect(memberConnections.invitations).toEqual([])

      const outsideConnections = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        readAccessibleConnections,
      )
      expect(outsideConnections).toEqual({
        accessMode: 'read_only',
        memberships: [],
        invitations: [],
      })
    })

    it('restores an archived card without membership rows while preserving its data and permissions', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const snapshot = () => ownerPool!.query(`select
        to_jsonb(client) - 'version' - 'updated_at' - 'archived_at' as card,
        (select jsonb_agg(to_jsonb(w) order by w.id) from public.workouts w where w.client_id=client.id) as workouts,
        (select jsonb_agg(to_jsonb(e) order by e.id) from public.workout_exercises e join public.workouts w on w.id=e.workout_id where w.client_id=client.id) as exercises,
        (select jsonb_agg(to_jsonb(s) order by s.id) from public.workout_sets s join public.workout_exercises e on e.id=s.workout_exercise_id join public.workouts w on w.id=e.workout_id where w.client_id=client.id) as sets,
        (select jsonb_agg(to_jsonb(m) order by m.trainer_id) from public.client_trainers m where m.client_id=client.id) as memberships,
        (select jsonb_agg(to_jsonb(r) order by r.trainer_id) from public.client_trainer_relationships r where r.client_id=client.id) as relationships
        from public.clients client where client.id=$1`, [CLIENT_ID])
      const before = (await snapshot()).rows
      const initial = (await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleClients)).clients.find((client) => client.id === CLIENT_ID)!
      const archivedVersion = await withActorTransaction(runtimePool, ACTOR_ID, (client) => setClientArchived(client, CLIENT_ID, true, initial.version))
      const archived = (await withActorTransaction(runtimePool, ACTOR_ID, (client) => readAccessibleClients(client, true))).clients.find((client) => client.id === CLIENT_ID)!
      expect(archived).toMatchObject({ canArchive: true, version: archivedVersion })
      expect(archived.archivedAt).not.toBeNull()
      expect((await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleConnections)).memberships).toEqual([])
      for (const actorId of [MEMBER_TRAINER_ID, OUTSIDE_TRAINER_ID]) {
        await expect(withActorTransaction(runtimePool, actorId, (client) => setClientArchived(client, CLIENT_ID, false, archivedVersion))).rejects.toMatchObject({ failure: 'forbidden' })
      }
      const version = await withActorTransaction(runtimePool, ACTOR_ID, (client) => setClientArchived(client, CLIENT_ID, false, archivedVersion))
      const restored = (await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleClients)).clients.find((client) => client.id === CLIENT_ID)!
      expect(restored).toMatchObject({ archivedAt: null, canArchive: true, version })
      expect((await snapshot()).rows).toEqual(before)
    })

    it('hides memberships and invitations for archived clients', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        'update public.clients set archived_at = now() where id = $1',
        [CLIENT_ID],
      )
      try {
        await expect(
          withActorTransaction(runtimePool, ACTOR_ID, readAccessibleConnections),
        ).resolves.toEqual({
          accessMode: 'read_only',
          memberships: [],
          invitations: [],
        })
      } finally {
        await ownerPool.query(
          'update public.clients set archived_at = null where id = $1',
          [CLIENT_ID],
        )
      }
    })

    it.each(['membership', 'relationship', 'both'] as const)(
      'disconnects selected trainer atomically for %s access and preserves client data',
      async (source) => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        const connection = await ownerPool.connect()
        const athlete = randomUUID(), clientId = randomUUID(), workoutId = randomUUID()
        const db = { query: async <Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]) =>
          (await connection.query<Row>(sql, values ? [...values] : undefined)).rows }
        try {
          await db.query('begin')
          await db.query("insert into public.profiles(id, account_role) values($1, 'client')", [athlete])
          await db.query("insert into public.clients(id, trainer_id, auth_user_id, full_name) values($1,$2,$2,'Disconnect fixture')", [clientId, athlete])
          await db.query("insert into public.workouts(id, trainer_id, created_by, client_id, workout_date, status, notes) values($1,$2,$3,$4,'2026-10-07','planned','Keep client history')", [workoutId, athlete, ACTOR_ID, clientId])
          if (source !== 'membership') {
            await db.query('insert into public.client_trainer_relationships(client_id, trainer_id, connected_by) values($1,$2,$3)', [clientId, ACTOR_ID, athlete])
          }
          if (source !== 'relationship') {
            await db.query('insert into public.client_trainers(client_id, trainer_id) values($1,$2)', [clientId, ACTOR_ID])
          }
          await db.query('insert into public.client_trainers(client_id, trainer_id) values($1,$2)', [clientId, OUTSIDE_TRAINER_ID])
          await db.query('set local role fit_api')
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [ACTOR_ID])
          expect(await db.query('select id from public.workouts where id=$1', [workoutId])).toHaveLength(source === 'membership' ? 0 : 1)
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [athlete])
          await removeClientTrainer(db, clientId, ACTOR_ID)
          await expect(removeClientTrainer(db, clientId, ACTOR_ID)).resolves.toBeUndefined()
          expect((await readAccessibleConnections(db)).memberships).toEqual([])
          expect(await db.query('select id, notes from public.workouts where id=$1', [workoutId])).toEqual([{ id: workoutId, notes: 'Keep client history' }])
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [ACTOR_ID])
          expect(await db.query('select id from public.workouts where id=$1', [workoutId])).toEqual(source === 'membership' ? [] : [{ id: workoutId }])
          expect(await db.query('select id from public.clients where id=$1', [clientId])).toEqual([])
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [OUTSIDE_TRAINER_ID])
          expect(await db.query('select id from public.clients where id=$1', [clientId])).toHaveLength(0)
          await db.query('reset role')
          const relationships = await db.query('select status, disconnected_by from public.client_trainer_relationships where client_id=$1', [clientId])
          expect(relationships).toEqual(source === 'membership' ? [] : [{ status: 'disconnected', disconnected_by: athlete }])
          expect(await db.query('select trainer_id, auth_user_id from public.clients where id=$1', [clientId])).toEqual([{ trainer_id: athlete, auth_user_id: athlete }])
        } finally {
          await connection.query('rollback')
          connection.release()
        }
      },
    )

    it('denies trainer or foreign client use of the athlete disconnect command and preserves the partition', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const connection = await ownerPool.connect()
      const athlete = randomUUID(), foreignAthlete = randomUUID(), clientId = randomUUID()
      const db = { query: async <Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]) =>
        (await connection.query<Row>(sql, values ? [...values] : undefined)).rows }
      try {
        await db.query('begin')
        await db.query("insert into public.profiles(id, account_role) values($1,'client'),($2,'client')", [athlete, foreignAthlete])
        await db.query("insert into public.clients(id, trainer_id, auth_user_id, full_name) values($1,$2,$3,'Legacy protected fixture')", [clientId, ACTOR_ID, athlete])
        await db.query('insert into public.client_trainer_relationships(client_id, trainer_id, connected_by) values($1,$2,$3)', [clientId, ACTOR_ID, athlete])
        await db.query('insert into public.client_trainers(client_id, trainer_id) values($1,$2)', [clientId, ACTOR_ID])
        await db.query('set local role fit_api')
        for (const [actor, failure] of [[ACTOR_ID, 'forbidden'], [foreignAthlete, 'forbidden']] as const) {
          await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor])
          await db.query('savepoint denied_disconnect')
          await expect(removeClientTrainer(db, clientId, ACTOR_ID)).rejects.toMatchObject({ failure })
          await db.query('rollback to savepoint denied_disconnect')
        }
        await db.query('reset role')
        expect(await db.query('select status from public.client_trainer_relationships where client_id=$1', [clientId])).toEqual([{ status: 'active' }])
        expect(await db.query('select trainer_id from public.client_trainers where client_id=$1', [clientId])).toEqual([{ trainer_id: ACTOR_ID }])
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('exposes only the safe selected-trainer writer to runtime', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const grants = await ownerPool.query(`select
        has_function_privilege('fit_api','public.remove_client_trainer(uuid,uuid)','execute') as safe,
        has_function_privilege('fit_api','public.remove_client_trainer_before_disconnect(uuid,uuid)','execute') as legacy,
        (select prosecdef from pg_proc where oid='public.remove_client_trainer(uuid,uuid)'::regprocedure) as definer`)
      expect(grants.rows).toEqual([{ safe: true, legacy: false, definer: true }])
    })

    it('runs the invitation lifecycle through guarded database commands', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Lifecycle client', 'client')
          on conflict (id) do update set
            first_name = excluded.first_name,
            account_role = excluded.account_role
        `,
        [LIFECYCLE_CLIENT_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (id, trainer_id, full_name)
          values ($1, $2, 'Lifecycle card')
          on conflict (id) do update set
            trainer_id = excluded.trainer_id,
            auth_user_id = null,
            archived_at = null
        `,
        [LIFECYCLE_CLIENT_ID, ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.client_trainers (client_id, trainer_id)
          values ($1, $2)
          on conflict (client_id, trainer_id) do nothing
        `,
        [LIFECYCLE_CLIENT_ID, ACTOR_ID],
      )

      const firstInvitation = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => createClientInvitation(client, LIFECYCLE_CLIENT_ID, 'client'),
      )
      const secondInvitation = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => createClientInvitation(client, LIFECYCLE_CLIENT_ID, 'client'),
      )

      expect(firstInvitation.code).toMatch(/^[A-F0-9]{12}$/)
      expect(secondInvitation.code).toMatch(/^[A-F0-9]{12}$/)
      const storedInvitations = await ownerPool.query<InvitationSecretRow>(
        `
          select code_hash, revoked_at
          from public.client_invitations
          where id in ($1, $2)
          order by created_at, id
        `,
        [firstInvitation.id, secondInvitation.id],
      )
      expect(storedInvitations.rows).toHaveLength(2)
      expect(storedInvitations.rows.every((row) => /^[0-9a-f]{64}$/.test(row.code_hash))).toBe(true)
      expect(storedInvitations.rows.some((row) => row.code_hash === firstInvitation.code)).toBe(false)
      expect(storedInvitations.rows.filter((row) => row.revoked_at !== null)).toHaveLength(1)

      await expect(
        withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) =>
          claimClientInvitation(client, secondInvitation.code)),
      ).rejects.toMatchObject({ failure: 'invitation_role_mismatch' })

      await expect(
        withActorTransaction(runtimePool, LIFECYCLE_CLIENT_ACTOR_ID, (client) =>
          claimClientInvitation(client, secondInvitation.code)),
      ).resolves.toBe(LIFECYCLE_CLIENT_ID)
      await expect(
        withActorTransaction(runtimePool, LIFECYCLE_CLIENT_ACTOR_ID, (client) =>
          claimClientInvitation(client, secondInvitation.code)),
      ).resolves.toBe(LIFECYCLE_CLIENT_ID)

      await withActorTransaction(runtimePool, LIFECYCLE_CLIENT_ACTOR_ID,
        client => removeClientTrainer(client, LIFECYCLE_CLIENT_ID, ACTOR_ID))
      const trainerInvitation = await withActorTransaction(
        runtimePool,
        LIFECYCLE_CLIENT_ACTOR_ID,
        (client) => createClientInvitation(client, LIFECYCLE_CLIENT_ID, 'trainer'),
      )
      await expect(
        withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          revokeClientInvitation(client, trainerInvitation.id)),
      ).rejects.toMatchObject({ failure: 'not_found' })
      await expect(
        withActorTransaction(runtimePool, LIFECYCLE_CLIENT_ACTOR_ID, (client) =>
          revokeClientInvitation(client, trainerInvitation.id)),
      ).resolves.toBeUndefined()
      await expect(
        withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          claimClientInvitation(client, trainerInvitation.code)),
      ).rejects.toMatchObject({ failure: 'not_found' })

      const claimableTrainerInvitation = await withActorTransaction(
        runtimePool,
        LIFECYCLE_CLIENT_ACTOR_ID,
        (client) => createClientInvitation(client, LIFECYCLE_CLIENT_ID, 'trainer'),
      )
      await expect(
        withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          claimClientInvitation(client, claimableTrainerInvitation.code)),
      ).resolves.toBe(LIFECYCLE_CLIENT_ID)

      await expect(
        withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          removeClientTrainer(client, LIFECYCLE_CLIENT_ID, OUTSIDE_TRAINER_ID)),
      ).rejects.toMatchObject({ failure: 'forbidden' })
      await expect(
        withActorTransaction(runtimePool, LIFECYCLE_CLIENT_ACTOR_ID, (client) =>
          removeClientTrainer(client, LIFECYCLE_CLIENT_ID, ACTOR_ID)),
      ).resolves.toBeUndefined()
      await expect(
        withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          leaveClientSpace(client, LIFECYCLE_CLIENT_ID)),
      ).resolves.toBeUndefined()
      await expect(
        withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          leaveClientSpace(client, LIFECYCLE_CLIENT_ID)),
      ).resolves.toBeUndefined()

      const outsideAccess = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => client.query('select id from public.clients where id = $1', [LIFECYCLE_CLIENT_ID]),
      )
      expect(outsideAccess).toEqual([])
    })

    it('recovers the canonical own client instead of returning a create conflict', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Quick own recovery', 'client')
        `,
        [QUICK_OWN_RECOVERY_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (id, trainer_id, full_name)
          values ($1, $2, 'Canonical own client')
        `,
        [QUICK_OWN_RECOVERY_CANONICAL_ID, ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (
            id, trainer_id, auth_user_id, full_name, archived_at, merged_into_client_id
          ) values ($1, $2, $2, 'Stale merged own client', now(), $3)
        `,
        [
          QUICK_OWN_RECOVERY_SOURCE_ID,
          QUICK_OWN_RECOVERY_ACTOR_ID,
          QUICK_OWN_RECOVERY_CANONICAL_ID,
        ],
      )

      try {
        const recovered = await withActorTransaction(
          runtimePool,
          QUICK_OWN_RECOVERY_ACTOR_ID,
          (client) => createQuickOwnClientCard(client, 'Quick own recovery'),
        )
        expect(recovered).toEqual({
          id: QUICK_OWN_RECOVERY_CANONICAL_ID,
          version: 2,
          membershipVersion: 1,
        })

        await expect(withActorTransaction(
          runtimePool,
          QUICK_OWN_RECOVERY_ACTOR_ID,
          (client) => createQuickOwnClientCard(client, 'Ignored retry name'),
        )).resolves.toEqual(recovered)

        const linked = await ownerPool.query<{
          id: string
          auth_user_id: string | null
          archived_at: Date | null
        }>(
          `
            select id, auth_user_id, archived_at
            from public.clients
            where id in ($1, $2)
            order by id
          `,
          [QUICK_OWN_RECOVERY_SOURCE_ID, QUICK_OWN_RECOVERY_CANONICAL_ID],
        )
        expect(linked.rows).toEqual(expect.arrayContaining([
          expect.objectContaining({
            id: QUICK_OWN_RECOVERY_SOURCE_ID,
            auth_user_id: null,
          }),
          expect.objectContaining({
            id: QUICK_OWN_RECOVERY_CANONICAL_ID,
            auth_user_id: QUICK_OWN_RECOVERY_ACTOR_ID,
            archived_at: null,
          }),
        ]))

        await ownerPool.query(
          'update public.clients set archived_at = now() where id = $1',
          [QUICK_OWN_RECOVERY_CANONICAL_ID],
        )
        await expect(withActorTransaction(
          runtimePool,
          QUICK_OWN_RECOVERY_ACTOR_ID,
          (client) => createQuickOwnClientCard(client, 'Restore own client'),
        )).resolves.toMatchObject({
          id: QUICK_OWN_RECOVERY_CANONICAL_ID,
          version: 3,
        })

        const accessible = await withActorTransaction(
          runtimePool,
          QUICK_OWN_RECOVERY_ACTOR_ID,
          (client) => readAccessibleClients(client),
        )
        expect(accessible.clients.map((client) => client.id))
          .toEqual([QUICK_OWN_RECOVERY_CANONICAL_ID])
      } finally {
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [QUICK_OWN_RECOVERY_SOURCE_ID],
        )
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [QUICK_OWN_RECOVERY_CANONICAL_ID],
        )
        await ownerPool.query(
          'delete from public.profiles where id = $1',
          [QUICK_OWN_RECOVERY_ACTOR_ID],
        )
      }
    })

    it('creates and claims a client link atomically through the Yandex database', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Link merge client', 'client')
          on conflict (id) do update set account_role = excluded.account_role
        `,
        [LINK_MERGE_CLIENT_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (id, trainer_id, auth_user_id, full_name)
          values ($1, $2, $2, 'Canonical link client')
          on conflict (id) do update set
            trainer_id = excluded.trainer_id,
            auth_user_id = excluded.auth_user_id,
            archived_at = null,
            merged_into_client_id = null
        `,
        [LINK_MERGE_CANONICAL_CLIENT_ID, LINK_MERGE_CLIENT_ACTOR_ID],
      )

      let sourceClientId: string | undefined
      try {
        const created = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => createNewClientInvitationShare(
            client,
            'Карточка от тренера',
            LINK_MERGE_OPERATION_ID,
          ),
        )
        sourceClientId = created.clientId

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => createNewClientInvitationShare(
            client,
            'Карточка от тренера',
            LINK_MERGE_OPERATION_ID,
          ),
        )).resolves.toEqual(created)

        const cardAndInvitation = await ownerPool.query<{
          card_count: string
          invitation_count: string
        }>(
          `
            select
              (select count(*) from public.clients where id = $1)::text as card_count,
              (select count(*) from public.client_invitations
               where client_id = $1 and link_token_hash is not null)::text as invitation_count
          `,
          [sourceClientId],
        )
        expect(cardAndInvitation.rows[0]).toEqual({ card_count: '1', invitation_count: '1' })

        await ownerPool.query(
          `
            insert into public.workouts (
              id, trainer_id, client_id, created_by, workout_date, status
            ) values ($1, $2, $3, $2, date '2026-10-01', 'planned')
          `,
          [LINK_MERGE_WORKOUT_ID, ACTOR_ID, sourceClientId],
        )

        await expect(withActorTransaction(
          runtimePool,
          LINK_MERGE_CLIENT_ACTOR_ID,
          (client) => claimClientInvitationLink(client, created.share.token),
        )).resolves.toBe(LINK_MERGE_CANONICAL_CLIENT_ID)
        await expect(withActorTransaction(
          runtimePool,
          LINK_MERGE_CLIENT_ACTOR_ID,
          (client) => claimClientInvitationLink(client, created.share.token),
        )).resolves.toBe(LINK_MERGE_CANONICAL_CLIENT_ID)

        const merged = await ownerPool.query<{
          archived_at: Date | null
          merged_into_client_id: string | null
        }>('select archived_at, merged_into_client_id from public.clients where id = $1', [sourceClientId])
        expect(merged.rows[0]?.archived_at).not.toBeNull()
        expect(merged.rows[0]?.merged_into_client_id).toBe(LINK_MERGE_CANONICAL_CLIENT_ID)

        const workout = await ownerPool.query<{ client_id: string }>(
          'select client_id from public.workouts where id = $1',
          [LINK_MERGE_WORKOUT_ID],
        )
        expect(workout.rows[0]?.client_id).toBe(LINK_MERGE_CANONICAL_CLIENT_ID)
      } finally {
        await ownerPool.query('delete from public.workouts where id = $1', [LINK_MERGE_WORKOUT_ID])
        await ownerPool.query(
          'delete from public.client_merge_operations where actor_id = $1',
          [LINK_MERGE_CLIENT_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from public.client_trainer_relationships where client_id = $1',
          [LINK_MERGE_CANONICAL_CLIENT_ID],
        )
        await ownerPool.query(
          'delete from public.client_trainers where client_id = any($1::uuid[])',
          [[LINK_MERGE_CANONICAL_CLIENT_ID, sourceClientId].filter(Boolean)],
        )
        if (sourceClientId !== undefined) {
          await ownerPool.query('delete from public.clients where id = $1', [sourceClientId])
        }
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [LINK_MERGE_CANONICAL_CLIENT_ID],
        )
        await ownerPool.query(
          'delete from public.profiles where id = $1',
          [LINK_MERGE_CLIENT_ACTOR_ID],
        )
      }
    })

    it('keeps the link untouched when the client must disconnect a trainer first', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Link conflict client', 'client')
          on conflict (id) do update set account_role = excluded.account_role
        `,
        [LINK_CONFLICT_CLIENT_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.clients (id, trainer_id, auth_user_id, full_name)
          values ($1, $2, $2, 'Conflict link client')
          on conflict (id) do update set
            trainer_id = excluded.trainer_id,
            auth_user_id = excluded.auth_user_id,
            archived_at = null,
            merged_into_client_id = null
        `,
        [LINK_CONFLICT_CANONICAL_CLIENT_ID, LINK_CONFLICT_CLIENT_ACTOR_ID],
      )
      await ownerPool.query(
        `
          insert into public.client_trainer_relationships (
            client_id, trainer_id, connected_by
          ) values ($1, $2, $3)
        `,
        [LINK_CONFLICT_CANONICAL_CLIENT_ID, OUTSIDE_TRAINER_ID, LINK_CONFLICT_CLIENT_ACTOR_ID],
      )

      let sourceClientId: string | undefined
      try {
        const created = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => createNewClientInvitationShare(
            client,
            'Новая карточка без потерь',
            LINK_CONFLICT_OPERATION_ID,
          ),
        )
        sourceClientId = created.clientId

        await expect(withActorTransaction(
          runtimePool,
          LINK_CONFLICT_CLIENT_ACTOR_ID,
          (client) => claimClientInvitationLink(client, created.share.token),
        )).rejects.toMatchObject({ failure: 'trainer_disconnect_required' })

        const unchanged = await ownerPool.query<{
          archived_at: Date | null
          claimed_at: Date | null
        }>(
          `
            select client.archived_at, invitation.claimed_at
            from public.clients client
            join public.client_invitations invitation on invitation.client_id = client.id
            where client.id = $1 and invitation.id = $2
          `,
          [sourceClientId, created.share.id],
        )
        expect(unchanged.rows[0]).toEqual({ archived_at: null, claimed_at: null })
      } finally {
        await ownerPool.query(
          'delete from public.client_trainer_relationships where client_id = $1',
          [LINK_CONFLICT_CANONICAL_CLIENT_ID],
        )
        if (sourceClientId !== undefined) {
          await ownerPool.query('delete from public.clients where id = $1', [sourceClientId])
        }
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [LINK_CONFLICT_CANONICAL_CLIENT_ID],
        )
        await ownerPool.query(
          'delete from public.profiles where id = $1',
          [LINK_CONFLICT_CLIENT_ACTOR_ID],
        )
      }
    })

    it('enforces relationship foreign keys and keeps runtime writes closed', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await expect(
        ownerPool.query(
          `
            insert into public.client_trainers (client_id, trainer_id)
            values ($1, $2)
          `,
          ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ACTOR_ID],
        ),
      ).rejects.toMatchObject({ code: '23503' })

      await expect(
        withActorTransaction(runtimePool, ACTOR_ID, async (client) =>
          client.query(
            `
              insert into public.clients (trainer_id, full_name)
              values ($1, 'Not allowed')
            `,
            [ACTOR_ID],
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' })

      await expect(
        withActorTransaction(runtimePool, ACTOR_ID, async (client) =>
          client.query(
            `
              insert into public.custom_exercises (
                trainer_id, name, muscle_group, input_kind
              ) values ($1, 'Not allowed', 'other', 'reps')
            `,
            [ACTOR_ID],
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' })

      await expect(
        ownerPool.query(
          `
            insert into public.workout_sets (
              workout_exercise_id, trainer_id, client_id, position
            ) values ($1, $2, $3, 0)
          `,
          ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ACTOR_ID, CLIENT_ID],
        ),
      ).rejects.toMatchObject({ code: '23503' })

      await expect(
        withActorTransaction(runtimePool, ACTOR_ID, async (client) =>
          client.query(
            `
              insert into public.client_invitations (
                client_id, created_by, target_role, code_hash, expires_at
              ) values ($1, $2, 'client', $3, now() + interval '7 days')
            `,
            [CLIENT_ID, ACTOR_ID, 'f'.repeat(64)],
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' })
    })

    it('loads the synthetic stage workout fixture idempotently and reads it through RLS', async () => {
      if (
        ownerPool === undefined
        || enrollmentPool === undefined
        || runtimePool === undefined
      ) {
        throw new Error('Database pools are not ready')
      }

      const now = new Date()
      const expectedExpiry = new Date(now.getTime() + 15 * 60 * 1_000)
      const loader = new DatabaseStageWorkoutFixtureLoader(
        enrollmentPool,
        () => now,
      )
      const reader = new DatabasePilotTrainingDataReader(runtimePool)

      const first = await loader.load()
      expect(first.seededTrainerCount).toBeGreaterThanOrEqual(2)
      expect(first.clientId).toBe(
        stageWorkoutFixtureIds(STAGE_SMOKE_PROFILE_ID).clientId,
      )
      expect(first.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(first.sessionExpiresAt).toBe(expectedExpiry.toISOString())
      expect(first.clientSessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(first.clientSessionExpiresAt).toBe(expectedExpiry.toISOString())
      expect(first.trainerProfileSessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(first.trainerProfileSessionExpiresAt).toBe(expectedExpiry.toISOString())

      const smokeData = await reader.readTrainingData(first.sessionToken)
      const smokeIds = stageWorkoutFixtureIds(STAGE_SMOKE_PROFILE_ID)
      const progressData = new DatabasePilotProgressData(runtimePool)
      const progressBundle = await progressData.readBundle(
        first.sessionToken,
        first.clientId,
      )
      expect(progressBundle).toMatchObject({
        entries: [{ id: smokeIds.progressId, clientId: smokeIds.clientId }],
        customMetrics: [{ id: smokeIds.progressMetricId }],
        goal: { id: smokeIds.goalId },
      })
      expect(JSON.stringify(progressBundle).length).toBeGreaterThan(0)
      expect(smokeData).toEqual({
        accessMode: 'read_only',
        customExercises: [
          {
            id: smokeIds.customExerciseId,
            name: 'Тестовая тяга Yandex stage',
            muscleGroup: 'back',
            inputKind: 'strength',
            primaryMuscleDetail: 'Широчайшие',
            equipment: 'Сани',
            description: 'Сохраняйте нейтральное положение спины.',
            archivedAt: null,
            version: 1,
            createdBy: STAGE_SMOKE_PROFILE_ID,
          },
        ],
        workouts: [
          {
            id: smokeIds.workoutId,
            trainerId: STAGE_SMOKE_PROFILE_ID,
            clientId: smokeIds.clientId,
            clientName: 'Тестовый клиент Yandex stage',
            createdBy: STAGE_SMOKE_PROFILE_ID,
            origin: 'manual',
            favoriteTitle: null,
            title: null,
            trainingFormat: 'self',
            startedBy: null,
            completedBy: null,
            workoutDate: '2026-08-22',
            startTime: '10:00:00',
            endTime: '11:00:00',
            notes: 'Синтетическая проверка переноса Yandex stage',
            clientComment: null,
            sessionRpe: null,
            wellbeing: null,
            discomfort: null,
            feedbackSubmittedAt: null,
            trainerReaction: null,
            trainerReview: null,
            trainerReviewAuthorId: null,
            trainerReviewedAt: null,
            clientQuestion: null,
            clientQuestionAskedAt: null,
            clientQuestionResolvedAt: null,
            status: 'done',
            startedAt: '2026-08-22T07:00:00.000Z',
            completedAt: '2026-08-22T08:00:00.000Z',
            actualDurationSec: null,
            activeCaloriesKcal: null,
            calorieEstimateVersion: null,
            calorieEstimateBasis: null,
            calorieEstimateNotice: 'Для оценки нужен вес на дату тренировки.',
            version: 1,
            stageId: null,
            stageTitle: null,
            hasPr: false,
            exercises: [
              {
                id: smokeIds.strengthExerciseId,
                position: 0,
                source: 'custom',
                ref: `custom:${smokeIds.customExerciseId}`,
                customExerciseId: smokeIds.customExerciseId,
                name: 'Тестовая тяга Yandex stage',
                muscleGroup: 'back',
                inputKind: 'strength',
                blockId: smokeIds.strengthBlockId,
                blockType: 'single',
                blockPreset: 'set',
                blockRounds: 1,
                restBetweenExercisesSec: 0,
                restBetweenRoundsSec: 90,
                restBetweenSetsSec: 90,
                trainerComment: 'Проверка весов и повторов',
                clientNote: null,
                sets: [
                  {
                    id: smokeIds.strengthSetId,
                    position: 0,
                    metricSources: { duration: 'unknown', distance: 'unknown', rpe: 'unknown' },
                    plan: {
                      weightKg: 40,
                      reps: 10,
                      durationMin: null,
                      durationSec: null,
                      distanceKm: null,
                      rpe: 7,
                    },
                    fact: {
                      weightKg: 42.5,
                      reps: 10,
                      durationMin: null,
                      durationSec: null,
                      distanceKm: null,
                      rpe: 8,
                    },
                    confirmedAt: '2026-08-22T07:30:00.000Z',
                    version: 1,
                  },
                ],
              },
              {
                id: smokeIds.runningExerciseId,
                position: 1,
                source: 'system',
                ref: 'running',
                customExerciseId: null,
                name: 'Бег',
                muscleGroup: 'cardio',
                inputKind: 'distance',
                blockId: smokeIds.runningBlockId,
                blockType: 'single',
                blockPreset: 'interval',
                blockRounds: 1,
                restBetweenExercisesSec: 0,
                restBetweenRoundsSec: 90,
                restBetweenSetsSec: 60,
                trainerComment: 'Проверка времени и дистанции',
                clientNote: null,
                sets: [
                  {
                    id: smokeIds.runningSetId,
                    position: 0,
                    metricSources: { duration: 'unknown', distance: 'unknown', rpe: 'unknown' },
                    plan: {
                      weightKg: null,
                      reps: null,
                      durationMin: null,
                      durationSec: 1800,
                      distanceKm: 5,
                      rpe: 7,
                    },
                    fact: {
                      weightKg: null,
                      reps: null,
                      durationMin: null,
                      durationSec: 1740,
                      distanceKm: 5.2,
                      rpe: 8,
                    },
                    confirmedAt: '2026-08-22T08:00:00.000Z',
                    version: 1,
                  },
                ],
              },
            ],
          },
        ],
        attention: [],
        attentionPreferences: [{
          clientId: smokeIds.clientId,
          snoozedUntil: null,
        }],
        hasMoreWorkouts: false,
        totalWorkouts: 1,
      })

      const clientSmokeData = await reader.readTrainingData(
        first.clientSessionToken,
      )
      expect(clientSmokeData.workouts.map((workout) => workout.id)).toEqual([
        smokeIds.workoutId,
      ])
      expect(clientSmokeData.attention).toEqual([])

      const actorIds = stageWorkoutFixtureIds(ACTOR_ID)
      const actorData = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        readAccessibleTrainingData,
      )
      expect(actorData.workouts.some(
        (workout) => workout.id === actorIds.workoutId,
      )).toBe(true)
      expect(actorData.workouts.some(
        (workout) => workout.id === smokeIds.workoutId,
      )).toBe(false)

      const outsiderData = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        readAccessibleTrainingData,
      )
      expect(outsiderData.workouts.some(
        (workout) => workout.id === smokeIds.workoutId,
      )).toBe(false)
      expect(outsiderData.workouts.some(
        (workout) => workout.id === actorIds.workoutId,
      )).toBe(false)

      const second = await loader.load()
      expect(second.seededTrainerCount).toBe(first.seededTrainerCount)
      expect(second.sessionToken).not.toBe(first.sessionToken)
      expect(second.clientSessionToken).not.toBe(first.clientSessionToken)

      for (const [table, id] of [
        ['clients', smokeIds.clientId],
        ['custom_exercises', smokeIds.customExerciseId],
        ['workouts', smokeIds.workoutId],
        ['workout_exercises', smokeIds.strengthExerciseId],
        ['workout_exercises', smokeIds.runningExerciseId],
        ['workout_sets', smokeIds.strengthSetId],
        ['workout_sets', smokeIds.runningSetId],
      ] as const) {
        const rows = await ownerPool.query<CountRow>(
          `select count(*)::integer as count from public.${table} where id = $1`,
          [id],
        )
        expect(rows.rows).toEqual([{ count: 1 }])
      }
    })

    it('keeps original pilot plans while anchoring new executions and retries to actual start dates', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const db = runtimePool
      const pilotHash = '2'.repeat(64)
      const exercises: PlannedWorkoutDraft['exercises'] = [{
        position: 0, source: 'custom', ref: `custom:${ROOT_CUSTOM_EXERCISE_ID}`, customExerciseId: ROOT_CUSTOM_EXERCISE_ID,
        name: 'Тяга саней', muscleGroup: 'legs', inputKind: 'strength', blockId: randomUUID(),
        blockType: 'single', blockPreset: 'set', blockRounds: 1, restBetweenExercisesSec: 0,
        restBetweenRoundsSec: 0, restBetweenSetsSec: 0, trainerComment: null,
        sets: [{ position: 0, weightKg: 20, reps: 10, durationMin: null, durationSec: null, distanceKm: null, rpe: null }],
      }]
      await ownerPool.query('insert into app_private.fit_lime_pilot_allowlist (login_sha256, profile_id, enabled) values ($1,$2,true)', [pilotHash, ACTOR_ID])
      const ids: string[] = []
      try {
        const dates = await ownerPool.query<{ today: string; past: string; future: string }>(
          "select app_private.client_today($1)::text as today, (app_private.client_today($1)-2)::text as past, (app_private.client_today($1)+2)::text as future", [CLIENT_ID])
        const datesRow = dates.rows[0]!
        for (const planDate of [datesRow.past, datesRow.today, datesRow.future]) {
          const saved = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, {
            id: null, requestId: randomUUID(), clientId: CLIENT_ID, title: 'Проверка даты',
            workoutDate: planDate, startTime: '12:00', endTime: '13:00', notes: null, exercises,
          }, null))
          ids.push(saved.id)
          const operation = randomUUID()
          await expect(withActorTransaction(db, OUTSIDE_TRAINER_ID, (client) => startLiveWorkout(client, saved.id, saved.version, randomUUID()))).rejects.toThrow()
          const started = await withActorTransaction(db, ACTOR_ID, (client) => startLiveWorkout(client, saved.id, saved.version, operation))
          await expect(withActorTransaction(db, ACTOR_ID, (client) => startLiveWorkout(client, saved.id, saved.version, operation))).resolves.toEqual({ ...started, replayed: true })
          await withActorTransaction(db, ACTOR_ID, (client) => finishLiveWorkout(client, saved.id, started.version, randomUUID()))
          const read = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
          expect(read.workouts.find((item) => item.id === saved.id)).toMatchObject({
            status: 'done', workoutDate: datesRow.today, plannedDate: planDate,
            plannedStartTime: '12:00:00', plannedEndTime: '13:00:00', endTime: null,
          })
          const regularity = await withActorTransaction(db, ACTOR_ID, (client) =>
            client.query<{ result: Array<{ periodStart: string; periodEnd: string; completedCount: number }> }>('select public.get_workout_regularity($1) result', [CLIENT_ID]))
          for (const period of regularity[0]!.result) {
            expect(period.completedCount).toBe(read.workouts.filter((item) => item.clientId === CLIENT_ID
              && item.status === 'done' && item.workoutDate >= period.periodStart && item.workoutDate <= period.periodEnd).length)
          }
        }
        // Same date rule either side of Moscow midnight; completion cannot
        // overwrite the start-day anchor.
        const midnight = await ownerPool.query<{ before: string; after: string }>(
          "select app_private.workout_client_local_time($1,'2026-10-03 20:59:59Z')::date::text as before, app_private.workout_client_local_time($1,'2026-10-03 21:00:01Z')::date::text as after", [CLIENT_ID])
        expect(midnight.rows[0]).toEqual({ before: '2026-10-03', after: '2026-10-04' })
        const late = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, {
          id: null, requestId: randomUUID(), clientId: CLIENT_ID, title: 'Через полночь',
          workoutDate: datesRow.future, startTime: '12:00', endTime: '13:00', notes: null, exercises,
        }, null))
        ids.push(late.id)
        // Owner-only synthetic clock fixture, never a production clock override.
        await ownerPool.query('begin')
        try {
          await ownerPool.query("select set_config('request.jwt.claim.sub',$1,true)", [ACTOR_ID])
          await ownerPool.query("update public.workouts set status='in_progress', started_at='2026-10-03 20:59:59Z', started_by=$2, version=version+1 where id=$1", [late.id, ACTOR_ID])
          await ownerPool.query("update public.workouts set status='done', completed_at='2026-10-03 21:10:00Z', completed_by=$2, version=version+1 where id=$1", [late.id, ACTOR_ID])
          await ownerPool.query('commit')
        } catch (cause) { await ownerPool.query('rollback'); throw cause }
        const lateRead = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(lateRead.workouts.find((item) => item.id === late.id)).toMatchObject({
          workoutDate: '2026-10-03', startTime: '23:59:59', plannedDate: datesRow.future,
          completedAt: '2026-10-03T21:10:00.000Z', status: 'done',
        })
        // Вне пилота будущий план при раннем старте тоже переезжает на
        // фактический день, иначе выполненная тренировка выпадает из истории.
        const control = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, {
          id: null, requestId: randomUUID(), clientId: CLIENT_ID, title: 'Контроль без флага',
          workoutDate: datesRow.future, startTime: '12:00', endTime: '13:00', notes: null, exercises,
        }, null))
        ids.push(control.id)
        await ownerPool.query('update app_private.fit_lime_pilot_allowlist set enabled=false where login_sha256=$1', [pilotHash])
        const started = await withActorTransaction(db, ACTOR_ID, (client) => startLiveWorkout(client, control.id, control.version, randomUUID()))
        await withActorTransaction(db, ACTOR_ID, (client) => finishLiveWorkout(client, control.id, started.version, randomUUID()))
        const legacy = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(legacy.workouts.find((item) => item.id === control.id)).toMatchObject({
          workoutDate: datesRow.today, plannedDate: datesRow.future,
          plannedStartTime: '12:00:00', plannedEndTime: '13:00:00', endTime: null,
        })
      } finally {
        await ownerPool.query('delete from public.workouts where id=any($1::uuid[])', [ids])
        await ownerPool.query('delete from app_private.fit_lime_pilot_allowlist where login_sha256=$1', [pilotHash])
      }
    })

    it('keeps public plan titles and retry receipts actor-scoped without widening Lime', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const db = runtimePool
      const pilotHash = '1'.repeat(64)
      await ownerPool.query(`insert into app_private.fit_lime_pilot_allowlist
        (login_sha256, profile_id, enabled) values ($1, $2, true)`, [pilotHash, ACTOR_ID])
      const draft: PlannedWorkoutDraft = {
        id: null, requestId: randomUUID(), clientId: CLIENT_ID, title: 'Всё тело',
        workoutDate: '2026-09-24', startTime: '12:00', endTime: null,
        notes: null, exercises: [],
      }
      let savedId: string | undefined
      let publicSavedId: string | undefined
      try {
        const saved = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, draft, null))
        savedId = saved.id
        const read = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(read.workouts.find((item) => item.id === saved.id)).toMatchObject({ title: 'Всё тело', status: 'planned', exercises: [] })
        const edited = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, { ...draft, id: saved.id, title: 'Ноги' }, saved.version))
        const replay = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, draft, null))
        expect(replay).toEqual(edited)
        const afterRetry = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(afterRetry.workouts.find((item) => item.id === saved.id)?.title).toBe('Ноги')
        const oldClientDraft = { ...draft }
        delete oldClientDraft.title
        const preserved = await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, { ...oldClientDraft, id: saved.id }, edited.version))
        const readPreserved = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(readPreserved.workouts.find((item) => item.id === saved.id)?.title).toBe('Ноги')
        await expect(withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, { ...draft, id: saved.id }, saved.version))).rejects.toThrow()
        await expect(withActorTransaction(db, OTHER_ACTOR_ID, (client) => savePlannedWorkout(client, { ...draft, id: saved.id }, preserved.version))).rejects.toThrow()
        await withActorTransaction(db, ACTOR_ID, (client) => savePlannedWorkout(client, { ...draft, id: saved.id, title: null }, preserved.version))
        const cleared = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(cleared.workouts.find((item) => item.id === saved.id)?.title).toBeNull()
        await ownerPool.query('update app_private.fit_lime_pilot_allowlist set enabled=false where login_sha256=$1', [pilotHash])
        expect(await withActorTransaction(db, ACTOR_ID, client => client.query('select app_private.fit_lime_enabled() as allowed'))).toEqual([{ allowed: false }])
        const publicSaved = await withActorTransaction(db, ACTOR_ID, client => savePlannedWorkout(client, { ...draft, requestId: randomUUID() }, null))
        publicSavedId = publicSaved.id
        const publicRead = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(publicRead.workouts.find(item => item.id === publicSaved.id)?.title).toBe('Всё тело')
      } finally {
        if (publicSavedId) await ownerPool.query('delete from public.workouts where id=$1', [publicSavedId])
        if (savedId) await ownerPool.query('delete from public.workouts where id=$1', [savedId])
        await ownerPool.query('delete from app_private.fit_lime_pilot_allowlist where login_sha256=$1', [pilotHash])
      }
    })

    // Two distinct payloads: copying unchanged and replacing a strength exercise.
    it.each([false, true])('persists copied plan and replay without changing its source (replacement=%s)', async (replacement) => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const db = runtimePool
      const pilotHash = 'd'.repeat(64)
      const savedIds: string[] = []
      await ownerPool.query(`insert into app_private.fit_lime_pilot_allowlist
        (login_sha256, profile_id, enabled) values ($1, $2, true)`, [pilotHash, ACTOR_ID])
      const source: PlannedWorkoutDraft = {
        id: null, requestId: randomUUID(), clientId: CLIENT_ID, title: 'План',
        workoutDate: '2026-10-19', startTime: '10:00', endTime: '11:00',
        notes: null, trainingFormat: 'with_trainer', exercises: [
          { ref: 'walking', name: 'Ходьба на дорожке', muscleGroup: 'cardio' as const, inputKind: 'distance' as const,
            sets: [{ position: 0, weightKg: null, reps: null, durationMin: null, durationSec: 690, distanceKm: 1, rpe: null }] },
          { ref: 'wrist-curl', name: 'Сгибание кистей с гантелями', muscleGroup: 'arms' as const, inputKind: 'strength' as const,
            sets: Array.from({ length: 3 }, (_, position) => ({ position, weightKg: 12.5, reps: 10, durationMin: null, durationSec: null, distanceKm: null, rpe: null })) },
          { ref: 'cable-crunch', name: 'Скручивания в блоке', muscleGroup: 'core' as const, inputKind: 'strength' as const,
            sets: Array.from({ length: 2 }, (_, position) => ({ position, weightKg: 26, reps: 20, durationMin: null, durationSec: null, distanceKm: null, rpe: null })) },
        ].map((exercise, position) => ({ ...exercise, position, source: 'system', customExerciseId: null,
          blockId: randomUUID(), blockType: 'single', blockPreset: 'set', blockRounds: 1,
          restBetweenExercisesSec: 0, restBetweenRoundsSec: 90, restBetweenSetsSec: 90, trainerComment: null })),
      }
      try {
        const original = await withActorTransaction(db, ACTOR_ID, client => savePlannedWorkout(client, source, null))
        savedIds.push(original.id)
        const before = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        const sourceBefore = before.workouts.find(item => item.id === original.id)!
        const copy: PlannedWorkoutDraft = { ...source, requestId: randomUUID(),
          exercises: source.exercises.map((exercise, position) => ({ ...exercise, blockId: randomUUID(),
            ...(replacement && position === 1 ? { ref: 'bench-press', name: 'Жим штанги лёжа' } : {}) })) }
        const created = await withActorTransaction(db, ACTOR_ID, client => savePlannedWorkout(client, copy, null))
        savedIds.push(created.id)
        expect(await withActorTransaction(db, ACTOR_ID, client => savePlannedWorkout(client, copy, null))).toEqual(created)
        const after = await withActorTransaction(db, ACTOR_ID, readAccessibleTrainingData)
        expect(after.workouts).toHaveLength(before.workouts.length + 1)
        expect(after.workouts.find(item => item.id === original.id)).toEqual(sourceBefore)
        const savedCopy = after.workouts.find(item => item.id === created.id)!
        expect(savedCopy).toMatchObject({ status: 'planned', trainingFormat: 'with_trainer', exercises: [
          { ref: 'walking', sets: [{ plan: { durationSec: 690, distanceKm: 1 } }] },
          { ref: replacement ? 'bench-press' : 'wrist-curl', sets: Array.from({ length: 3 }, () => ({ plan: { weightKg: 12.5, reps: 10 } })) },
          { ref: 'cable-crunch', sets: Array.from({ length: 2 }, () => ({ plan: { weightKg: 26, reps: 20 } })) },
        ] })
        expect(savedCopy.exercises.map(item => item.id)).not.toEqual(sourceBefore.exercises.map(item => item.id))
        const receipts = await ownerPool.query<{ count: number }>('select count(*)::int as count from app_private.lime_plan_create_requests where actor_id=$1 and request_id=$2', [ACTOR_ID, copy.requestId])
        expect(receipts.rows).toEqual([{ count: 1 }])
        await expect(withActorTransaction(db, OUTSIDE_TRAINER_ID, client => savePlannedWorkout(client, copy, null))).rejects.toMatchObject({ failure: 'forbidden' })
      } finally {
        await ownerPool.query('delete from public.workouts where id=any($1::uuid[])', [savedIds])
        await ownerPool.query('delete from app_private.fit_lime_pilot_allowlist where login_sha256=$1', [pilotHash])
      }
    })

    it('saves planned aggregates atomically with versions and actor attribution', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const draft: PlannedWorkoutDraft = {
        id: null,
        clientId: CLIENT_ID,
        workoutDate: '2026-08-25',
        startTime: '10:00',
        endTime: '11:00',
        notes: 'Первый versioned план',
        exercises: [{
          position: 0,
          source: 'custom',
          ref: `custom:${ROOT_CUSTOM_EXERCISE_ID}`,
          customExerciseId: ROOT_CUSTOM_EXERCISE_ID,
          name: 'Тяга саней',
          muscleGroup: 'legs',
          inputKind: 'strength',
          blockId: 'ad2c5ddb-5dc8-4cdb-b463-8b0f03f8f2cb',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: 'Контроль техники',
          sets: [{
            position: 0,
            weightKg: 40,
            reps: 10,
            durationMin: null,
            durationSec: null,
            distanceKm: null,
            rpe: 7,
          }],
        }],
      }

      const privileges = await ownerPool.query<WorkoutPrivilegeRow>(`
        select
          has_table_privilege(
            'fit_api',
            'public.workouts',
            'INSERT, UPDATE, DELETE'
          ) as direct_writes,
          has_function_privilege(
            'fit_api',
            'public.save_planned_workout(jsonb,bigint)',
            'EXECUTE'
          ) as mutation_execute,
          has_function_privilege(
            'fit_api',
            'public.append_live_exercise(uuid,jsonb,bigint,uuid)',
            'EXECUTE'
          ) as structure_execute,
          has_function_privilege(
            'fit_api',
            'app_private.complete_live_workout_operation(uuid,bigint,uuid)',
            'EXECUTE'
          ) as private_receipt_execute
      `)
      expect(privileges.rows).toEqual([{
        direct_writes: false,
        mutation_execute: true,
        private_receipt_execute: false,
        structure_execute: true,
      }])

      const created = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, draft, null),
      )
      expect(created.version).toBe(1)

      const updatedDraft: PlannedWorkoutDraft = {
        ...draft,
        id: created.id,
        notes: 'Обновлённый versioned план',
        exercises: [{
          ...draft.exercises[0]!,
          sets: [{ ...draft.exercises[0]!.sets[0]!, weightKg: 42.5 }],
        }],
      }
      const updated = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, updatedDraft, created.version),
      )
      expect(updated).toEqual({ id: created.id, version: 2 })

      const invalidDraft: PlannedWorkoutDraft = {
        ...updatedDraft,
        notes: 'Эта запись должна откатиться',
        exercises: [{
          ...updatedDraft.exercises[0]!,
          customExerciseId: OUTSIDE_TRAINER_ID,
        }],
      }
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, invalidDraft, updated.version),
      )).rejects.toMatchObject({ failure: 'invalid' })

      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(
          client,
          { ...updatedDraft, notes: 'Устаревшая запись' },
          created.version,
        ),
      )).rejects.toMatchObject({ failure: 'conflict' })

      await expect(withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => savePlannedWorkout(client, updatedDraft, updated.version),
      )).rejects.toMatchObject({ failure: 'forbidden' })
      await expect(withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => savePlannedWorkout(client, updatedDraft, updated.version),
      // Private membership no longer grants current coaching access: reject
      // at the client authorization boundary, before locating the workout.
      )).rejects.toMatchObject({ failure: 'forbidden' })

      const workoutRows = await ownerPool.query<WorkoutAuditRow>(
        `
          select created_by, deleted_at, notes, updated_by, version
          from public.workouts
          where id = $1
        `,
        [created.id],
      )
      expect(workoutRows.rows).toEqual([{
        created_by: ACTOR_ID,
        deleted_at: null,
        notes: 'Обновлённый versioned план',
        updated_by: ACTOR_ID,
        version: '2',
      }])

      const exerciseRows = await ownerPool.query<ChildAuditRow>(
        'select updated_by from public.workout_exercises where workout_id = $1',
        [created.id],
      )
      expect(exerciseRows.rows).toEqual([{ updated_by: ACTOR_ID }])
      const setRows = await ownerPool.query<ChildAuditRow>(
        `
          select workout_set.updated_by
          from public.workout_sets workout_set
          join public.workout_exercises exercise
            on exercise.id = workout_set.workout_exercise_id
          where exercise.workout_id = $1
        `,
        [created.id],
      )
      expect(setRows.rows).toEqual([{ updated_by: ACTOR_ID }])

      const deletedVersion = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => softDeletePlannedWorkout(client, created.id, updated.version),
      )
      expect(deletedVersion).toBe(3)

      const actorData = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        readAccessibleTrainingData,
      )
      expect(actorData.workouts.some((workout) => workout.id === created.id)).toBe(false)
      await ownerPool.query('delete from public.workouts where id = $1', [created.id])
    })

    it('snapshots a favorite title at creation and never touches it again', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const draft: PlannedWorkoutDraft = {
        id: null,
        clientId: CLIENT_ID,
        workoutDate: '2026-08-26',
        startTime: null,
        endTime: null,
        notes: null,
        favoriteTitle: ' Ноги и спина ',
        exercises: [{
          position: 0,
          source: 'custom',
          ref: `custom:${ROOT_CUSTOM_EXERCISE_ID}`,
          customExerciseId: ROOT_CUSTOM_EXERCISE_ID,
          name: 'Тяга саней',
          muscleGroup: 'legs',
          inputKind: 'strength',
          blockId: 'bd2c5ddb-5dc8-4cdb-b463-8b0f03f8f2cc',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: null,
          sets: [{
            position: 0, weightKg: 40, reps: 10, durationMin: null, durationSec: null, distanceKm: null, rpe: 7,
          }],
        }],
      }

      const created = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, draft, null),
      )

      const afterCreate = await ownerPool.query<{ favorite_title: string | null } & QueryResultRow>(
        'select favorite_title from public.workouts where id = $1',
        [created.id],
      )
      expect(afterCreate.rows).toEqual([{ favorite_title: 'Ноги и спина' }])

      // A later edit of the same workout must not change the snapshot - the
      // request does not even carry favoriteTitle for an update.
      const updated = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, { ...draft, id: created.id, notes: 'Правка плана' }, created.version),
      )
      expect(updated.version).toBe(2)
      const afterUpdate = await ownerPool.query<{ favorite_title: string | null } & QueryResultRow>(
        'select favorite_title from public.workouts where id = $1',
        [created.id],
      )
      expect(afterUpdate.rows).toEqual([{ favorite_title: 'Ноги и спина' }])

      await ownerPool.query('delete from public.workouts where id = $1', [created.id])
    })

    it('renames only metadata across lifecycle states and preserves author permissions and concurrent writes', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const athleteId = randomUUID(), cardId = randomUUID()
      await ownerPool.query("insert into public.profiles(id,first_name,account_role) values($1,'Title athlete','client')", [athleteId])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Title fixture')", [cardId, ACTOR_ID, athleteId])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [cardId, ACTOR_ID, athleteId])
      const ids: string[] = []
      try {
        for (const status of ['planned', 'in_progress', 'done']) {
          const id = randomUUID(); ids.push(id)
          await ownerPool.query(`insert into public.workouts(id,client_id,trainer_id,created_by,workout_date,status,notes,started_at,completed_at)
            values($1,$2,$3,$3,'2026-10-29',$4,'Unchanged note',case when $4<>'planned' then now() end,case when $4='done' then now() end)`, [id, cardId, ACTOR_ID, status])
          const exercise = randomUUID()
          await ownerPool.query(`insert into public.workout_exercises(id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind)
            values($1,$2,$3,$4,0,'system','title-fixture','Unchanged exercise','legs','strength')`, [exercise, id, ACTOR_ID, cardId])
          await ownerPool.query(`insert into public.workout_sets(workout_exercise_id,trainer_id,client_id,position,plan_weight_kg,plan_reps,fact_weight_kg,fact_reps,confirmed_at)
            values($1,$2,$3,0,30,10,35,8,now())`, [exercise, ACTOR_ID, cardId])
          const snapshot = async () => (await ownerPool!.query<{ root: unknown; exercises: unknown; sets: unknown }>(`select to_jsonb(w)-array['title','version','updated_at','updated_by'] as root,
            (select jsonb_agg(to_jsonb(e)) from public.workout_exercises e where e.workout_id=w.id) as exercises,
            (select jsonb_agg(to_jsonb(s)) from public.workout_sets s join public.workout_exercises e on e.id=s.workout_exercise_id where e.workout_id=w.id) as sets
            from public.workouts w where id=$1`, [id])).rows[0]
          const before = await snapshot()
          const rename = (actorId: string, title: string, version: number) => withActorTransaction(runtimePool!, actorId, client => renameWorkout(client, id, title, version))
          await expect(rename(OUTSIDE_TRAINER_ID, 'Forbidden', 1)).rejects.toMatchObject({ failure: 'forbidden' })
          // The athlete reads a trainer plan, but cannot rename someone else's work.
          await expect(rename(athleteId, 'Forbidden', 1)).rejects.toMatchObject({ failure: 'forbidden' })
          expect(await rename(ACTOR_ID, '  Ноги и спина  ', 1)).toBe(2)
          expect(await rename(ACTOR_ID, 'Ноги и спина', 1)).toBe(2)
          await expect(rename(ACTOR_ID, 'Stale title', 1)).rejects.toMatchObject({ failure: 'conflict' })
          await expect(rename(ACTOR_ID, '  ', 2)).rejects.toMatchObject({ failure: 'invalid' })
          expect(await snapshot()).toEqual(before)
          const read = await withActorTransaction(runtimePool, athleteId, client => client.query('select title from public.workouts where id=$1', [id]))
          expect(read).toEqual([{ title: 'Ноги и спина' }])
          await ownerPool.query('update public.workouts set created_by=$2 where id=$1', [id, athleteId])
          await expect(rename(ACTOR_ID, 'Not author', 2)).rejects.toMatchObject({ failure: 'forbidden' })
          expect(await rename(athleteId, 'Своя тренировка', 2)).toBe(3)
          const results = await Promise.allSettled([rename(athleteId, 'Первый вариант', 3), rename(athleteId, 'Второй вариант', 3)])
          expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
          expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
          await ownerPool.query('update public.workouts set deleted_at=now() where id=$1', [id])
          await expect(rename(athleteId, 'Deleted', 4)).rejects.toMatchObject({ failure: 'forbidden' })
        }
        const draft: PlannedWorkoutDraft = { id: null, requestId: randomUUID(), clientId: cardId, workoutDate: '2026-10-30', startTime: null, endTime: null, notes: null, title: 'Именной план спортсмена', exercises: [{
          position: 0, source: 'system', ref: 'squat', customExerciseId: null, name: 'Присед', muscleGroup: 'legs', inputKind: 'strength', blockId: randomUUID(), blockType: 'single', blockPreset: 'set', blockRounds: 1,
          restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 90, trainerComment: null,
          sets: [{ position: 0, weightKg: 30, reps: 10, durationSec: null, durationMin: null, distanceKm: null, rpe: null }],
        }] }
        const eligibility = await withActorTransaction(runtimePool, athleteId, client => client.query('select app_private.fit_lime_enabled() as allowed'))
        expect(eligibility).toEqual([{ allowed: false }])
        const planned = await withActorTransaction(runtimePool, athleteId, client => savePlannedWorkout(client, draft, null)); ids.push(planned.id)
        const completed = await withActorTransaction(runtimePool, athleteId, client => saveCompletedWorkout(client, { ...draft, requestId: randomUUID(), title: 'Именной результат' }, null)); ids.push(completed.id)
        const edited = await withActorTransaction(runtimePool, athleteId, client => saveCompletedWorkout(client, { ...draft, id: completed.id, title: 'Изменённый результат' }, completed.version))
        expect(edited.version).toBeGreaterThan(completed.version)
        const recorded = await withActorTransaction(runtimePool, athleteId, client => recordPlannedWorkoutResult(client, { ...draft, id: planned.id, title: 'Записанный план' }, planned.version))
        expect(recorded.id).toBe(planned.id)
        const titles = await ownerPool.query('select id,title from public.workouts where id=any($1::uuid[]) order by title', [[planned.id, completed.id]])
        expect(titles.rows).toEqual([{ id: planned.id, title: 'Записанный план' }, { id: completed.id, title: 'Изменённый результат' }])

      } finally {
        await ownerPool.query('delete from public.workouts where id=any($1::uuid[])', [ids])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [cardId])
        await ownerPool.query('delete from public.clients where id=$1', [cardId])
        await ownerPool.query('delete from public.profiles where id=$1', [athleteId])
      }
    })

    it('corrects only duration for the athlete and accessible trainer history without rewriting the plan', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const athleteId = randomUUID()
      const clientId = randomUUID()
      await ownerPool.query("insert into public.profiles(id,first_name,account_role) values($1,'Duration athlete','client')", [athleteId])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Duration fixture')", [clientId, ACTOR_ID, athleteId])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [clientId, ACTOR_ID, athleteId])
      const draft: PlannedWorkoutDraft = {
        id: null, clientId, workoutDate: '2026-10-02', startTime: '23:30', endTime: '00:30', notes: 'Unchanged plan',
        exercises: [{
          position: 0, source: 'system', ref: 'stationary-bike', customExerciseId: null,
          name: 'Велотренажёр', muscleGroup: 'cardio', inputKind: 'duration',
          blockId: randomUUID(), blockType: 'single', blockPreset: 'set', blockRounds: 1,
          restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 0, trainerComment: 'Unchanged instruction',
          sets: [{ position: 0, weightKg: null, reps: null, durationSec: 1200, durationMin: null,
            distanceKm: 8, rpe: 6, metricSources: { duration: 'entered', distance: 'entered', rpe: 'entered' } }],
        }],
      }
      const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveCompletedWorkout(client, draft, null))
      try {
        const snapshot = async () => (await ownerPool!.query<Record<string, unknown>>(`select workout_date,start_time,end_time,started_at,completed_at,
          notes,created_by,training_format,(select jsonb_agg(to_jsonb(e) order by e.position) from public.workout_exercises e where e.workout_id=w.id) as exercises,
          (select jsonb_agg(to_jsonb(s) order by s.position) from public.workout_sets s join public.workout_exercises e on e.id=s.workout_exercise_id where e.workout_id=w.id) as sets
          from public.workouts w where id=$1`, [created.id])).rows[0]
        const before = await snapshot()
        const correction = (actorId: string, seconds: number | null, version: number) =>
          withActorTransaction(runtimePool!, actorId, (client) => setWorkoutActualDuration(client, created.id, seconds, version))
        await expect(correction(OUTSIDE_TRAINER_ID, 3000, created.version)).rejects.toMatchObject({ failure: 'forbidden' })
        const version = await correction(athleteId, 3000, created.version)
        expect(version).toBe(created.version + 1)
        await expect(correction(athleteId, 3000, created.version)).resolves.toBe(version)
        await expect(correction(ACTOR_ID, 2400, created.version)).rejects.toMatchObject({ failure: 'conflict' })
        await expect(correction(athleteId, 0, version)).rejects.toMatchObject({ failure: 'invalid' })
        await expect(withActorTransaction(runtimePool, athleteId,
          (client) => saveCompletedWorkout(client, { ...draft, id: created.id, notes: 'Not allowed' }, version))).rejects.toMatchObject({ failure: 'forbidden' })
        expect(await snapshot()).toEqual(before)
        const calories = await ownerPool.query<{ actual_duration_sec: number | null; calorie_v2_shadow_details: unknown }>('select actual_duration_sec,calorie_v2_shadow_details from public.workouts where id=$1', [created.id])
        expect(calories.rows[0]).toMatchObject({ actual_duration_sec: 3000, calorie_v2_shadow_details: { elapsedSeconds: 3000 } })
        const cleared = await correction(ACTOR_ID, null, version)
        expect(await snapshot()).toEqual(before)
        expect((await ownerPool.query<{ actual_duration_sec: number | null }>('select actual_duration_sec from public.workouts where id=$1', [created.id])).rows[0]?.actual_duration_sec).toBeNull()
        // A trainer may correct visible athlete-authored history, not another trainer's assignment.
        await ownerPool.query('update public.workouts set created_by=$2 where id=$1', [created.id, athleteId])
        await ownerPool.query('insert into public.client_trainers(client_id,trainer_id) values($1,$2)', [clientId, OUTSIDE_TRAINER_ID])
        await withActorTransaction(runtimePool, athleteId, client => removeClientTrainer(client, clientId, ACTOR_ID))
        await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [clientId, OUTSIDE_TRAINER_ID, athleteId])
        const historyVersion = await correction(OUTSIDE_TRAINER_ID, 3600, cleared)
        await withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, client => leaveClientSpace(client, clientId))
        await expect(correction(OUTSIDE_TRAINER_ID, 3500, historyVersion)).rejects.toMatchObject({ failure: 'forbidden' })
        await ownerPool.query("update public.workouts set status='planned',started_at=null,completed_at=null where id=$1", [created.id])
        await expect(correction(athleteId, 3500, historyVersion)).rejects.toMatchObject({ failure: 'invalid' })
        await ownerPool.query('update public.workouts set deleted_at=now() where id=$1', [created.id])
        await expect(correction(athleteId, 3500, historyVersion)).rejects.toMatchObject({ failure: 'forbidden' })
      } finally {
        await ownerPool.query('delete from public.workouts where id=$1', [created.id])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [clientId])
        await ownerPool.query('delete from public.client_trainers where client_id=$1', [clientId])
        await ownerPool.query('delete from public.clients where id=$1', [clientId])
        await ownerPool.query('delete from public.profiles where id=$1', [athleteId])
      }
    })

    it('persists actual duration with authorization, replay safety, clearing and calorie recalculation', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const draft: PlannedWorkoutDraft = {
        id: null, requestId: 'f6477000-0000-4000-8000-000000000001',
        clientId: CLIENT_ID, workoutDate: '2026-08-20', startTime: '10:00', endTime: null,
        actualDurationSec: 3000, notes: null,
        exercises: [{
          position: 0, source: 'system', ref: 'stationary-bike', customExerciseId: null,
          name: 'Велотренажёр', muscleGroup: 'cardio', inputKind: 'duration',
          blockId: 'f6477000-0000-4000-8000-000000000002', blockType: 'single', blockPreset: 'set', blockRounds: 1,
          restBetweenExercisesSec: 0, restBetweenRoundsSec: 0, restBetweenSetsSec: 0, trainerComment: null,
          sets: [{ position: 0, weightKg: null, reps: null, durationMin: null, durationSec: 3000,
            distanceKm: 22.16, rpe: null, metricSources: { duration: 'entered', distance: 'entered', rpe: 'unknown' } }],
        }],
      }
      const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveCompletedWorkout(client, draft, null))
      try {
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => saveCompletedWorkout(client, { ...draft, actualDurationSec: 600 }, null))).resolves.toEqual(created)
        const stored = await ownerPool.query<{ actual_duration_sec: number | null; started_at: Date | null; completed_at: Date | null }>(
          'select actual_duration_sec, started_at, completed_at from public.workouts where id=$1', [created.id])
        expect(stored.rows[0]).toMatchObject({ actual_duration_sec: 3000, started_at: null })
        const distance = await ownerPool.query<{ fact_distance_km: string | null }>(
          'select fact_distance_km from public.workout_sets where workout_exercise_id in (select id from public.workout_exercises where workout_id=$1)', [created.id])
        expect(Number(distance.rows[0]?.fact_distance_km)).toBe(22.16)
        const edited: PlannedWorkoutDraft = { ...draft, id: created.id, actualDurationSec: 3600 }
        delete edited.requestId
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID,
          (client) => saveCompletedWorkout(client, edited, created.version))).rejects.toMatchObject({ failure: 'forbidden' })
        const corrected = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => saveCompletedWorkout(client, edited, created.version))
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => saveCompletedWorkout(client, { ...edited, actualDurationSec: 1200 }, created.version))).rejects.toMatchObject({ failure: 'conflict' })
        const omittedDuration = { ...edited }
        delete omittedDuration.actualDurationSec
        const preserved = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => saveCompletedWorkout(client, omittedDuration, corrected.version))
        const afterEdit = await ownerPool.query<{ actual_duration_sec: number | null; completed_at: Date | null; calorie_v2_shadow_details: unknown }>(
          'select actual_duration_sec, completed_at, calorie_v2_shadow_details from public.workouts where id=$1', [created.id])
        expect(afterEdit.rows[0]?.actual_duration_sec).toBe(3600)
        expect(afterEdit.rows[0]?.calorie_v2_shadow_details).toMatchObject({ elapsedSeconds: 3600 })
        expect(afterEdit.rows[0]?.completed_at).toEqual(stored.rows[0]?.completed_at)
        const cleared = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => saveCompletedWorkout(client, { ...edited, actualDurationSec: null }, preserved.version))
        expect(cleared.version).toBeGreaterThan(preserved.version)
        expect((await ownerPool.query<{ actual_duration_sec: number | null }>('select actual_duration_sec from public.workouts where id=$1', [created.id])).rows[0]?.actual_duration_sec).toBeNull()
      } finally {
        await ownerPool.query('delete from app_private.workout_create_requests where request_id=$1', [draft.requestId])
        await ownerPool.query('delete from public.workouts where id=$1', [created.id])
      }
    })

    it('saves and corrects completed facts idempotently without rewriting the plan', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const requestId = 'b081807b-5fe5-4b26-8e72-dfe3b9eb054a'
      const draft: PlannedWorkoutDraft = {
        id: null,
        requestId,
        clientId: CLIENT_ID,
        workoutDate: '2026-08-20',
        startTime: null,
        endTime: null,
        notes: 'Завершённая тренировка без Live',
        exercises: [{
          position: 0,
          source: 'system',
          ref: 'barbell-squat',
          customExerciseId: null,
          name: 'Приседания со штангой',
          muscleGroup: 'legs',
          inputKind: 'strength',
          blockId: 'cbf26086-1e3b-4fba-a46c-d3ff6ee9f5ad',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: 'Контроль глубины',
          sets: [{
            position: 0,
            weightKg: 40,
            reps: 10,
            durationMin: null,
            durationSec: null,
            distanceKm: null,
            rpe: 7,
          }],
        }],
      }

      const created = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => saveCompletedWorkout(client, draft, null),
      )
      expect(created.version).toBe(2)
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => saveCompletedWorkout(client, draft, null),
      )).resolves.toEqual(created)

      const aggregate = await ownerPool.query<QueryResultRow & {
        completed_at: Date
        exercise_id: string
        fact_weight_kg: string
        fact_rpe_source: string
        plan_weight_kg: string
        set_id: string
        status: string
      }>(
        `
          select
            workout.status,
            workout.completed_at,
            exercise.id as exercise_id,
            workout_set.id as set_id,
            workout_set.plan_weight_kg,
            workout_set.fact_weight_kg,
            workout_set.fact_rpe_source
          from public.workouts workout
          join public.workout_exercises exercise
            on exercise.workout_id = workout.id
          join public.workout_sets workout_set
            on workout_set.workout_exercise_id = exercise.id
          where workout.id = $1
        `,
        [created.id],
      )
      expect(aggregate.rows[0]).toMatchObject({
        fact_weight_kg: '40.00',
        plan_weight_kg: '40.00',
        fact_rpe_source: 'planned',
        status: 'done',
      })
      const originalCompletedAt = aggregate.rows[0]!.completed_at.toISOString()
      const correctedDraft: PlannedWorkoutDraft = {
        ...draft,
        id: created.id,
        notes: 'Исправленный факт',
        exercises: [{
          ...draft.exercises[0]!,
          sourceExerciseId: aggregate.rows[0]!.exercise_id,
          sets: [{
            ...draft.exercises[0]!.sets[0]!,
            sourceSetId: aggregate.rows[0]!.set_id,
            weightKg: 45,
          }],
        }],
      }
      delete correctedDraft.requestId
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => saveCompletedWorkout(
          client,
          { ...correctedDraft, clientId: LIFECYCLE_CLIENT_ID },
          created.version,
        ),
      )).rejects.toMatchObject({ failure: 'invalid' })

      const corrected = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => saveCompletedWorkout(client, correctedDraft, created.version),
      )
      expect(corrected.version).toBe(3)

      const correctedRows = await ownerPool.query<QueryResultRow & {
        completed_at: Date
        fact_weight_kg: string
        plan_weight_kg: string
      }>(
        `
          select workout.completed_at,
            workout_set.plan_weight_kg,
            workout_set.fact_weight_kg
          from public.workouts workout
          join public.workout_exercises exercise
            on exercise.workout_id = workout.id
          join public.workout_sets workout_set
            on workout_set.workout_exercise_id = exercise.id
          where workout.id = $1 and workout_set.id = $2
        `,
        [created.id, aggregate.rows[0]!.set_id],
      )
      expect(correctedRows.rows).toEqual([{
        completed_at: new Date(originalCompletedAt),
        fact_weight_kg: '45.00',
        plan_weight_kg: '40.00',
      }])

      await expect(withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => saveCompletedWorkout(
          client,
          correctedDraft,
          corrected.version,
        ),
      )).rejects.toMatchObject({ failure: 'forbidden' })

      const deletedVersion = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => softDeleteWorkout(client, created.id, corrected.version),
      )
      expect(deletedVersion).toBe(4)
      await ownerPool.query('delete from public.workouts where id = $1', [created.id])
    })

    it('snapshots an accessible custom exercise across workout partitions', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const standaloneActorId = 'bee10000-0000-4000-8000-000000000001'
      const standaloneClientId = 'bee20000-0000-4000-8000-000000000002'
      const requestId = 'bee30000-0000-4000-8000-000000000003'
      const missingExerciseId = 'bee90000-0000-4000-8000-000000000009'
      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Standalone client', 'client')
        `,
        [standaloneActorId],
      )
      await ownerPool.query(
        `
          insert into public.clients (
            id, trainer_id, auth_user_id, full_name, gender, age_years,
            height_cm
          ) values ($1, $2, $2, 'Standalone client', 'female', 30, 170)
        `,
        [standaloneClientId, standaloneActorId],
      )
      await ownerPool.query(
        `
          insert into public.client_trainers (client_id, trainer_id)
          values ($1, $2)
        `,
        [standaloneClientId, ACTOR_ID],
      )
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [standaloneClientId, ACTOR_ID, standaloneActorId])

      const draft: PlannedWorkoutDraft = {
        id: null,
        requestId,
        clientId: standaloneClientId,
        workoutDate: '2026-08-22',
        startTime: null,
        endTime: null,
        notes: 'Завершённая тренировка со своим упражнением',
        exercises: [{
          position: 0,
          source: 'custom',
          ref: ROOT_CUSTOM_EXERCISE_ID,
          customExerciseId: ROOT_CUSTOM_EXERCISE_ID,
          name: 'Подменённое название',
          muscleGroup: 'other',
          inputKind: 'reps',
          blockId: 'bee40000-0000-4000-8000-000000000004',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: null,
          sets: [{
            position: 0,
            weightKg: 20,
            reps: 10,
            durationMin: null,
            durationSec: null,
            distanceKm: null,
            rpe: null,
          }],
        }],
      }

      try {
        const created = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => saveCompletedWorkout(client, draft, null),
        )
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => saveCompletedWorkout(client, draft, null),
        )).resolves.toEqual(created)

        const stored = await ownerPool.query<QueryResultRow & {
          custom_exercise_id: string | null
          exercise_name: string
          exercise_ref: string
          exercise_source: string
          input_kind: string
          muscle_group: string
          status: string
        }>(
          `
            select
              workout.status,
              exercise.exercise_source,
              exercise.exercise_ref,
              exercise.custom_exercise_id,
              exercise.exercise_name,
              exercise.muscle_group,
              exercise.input_kind
            from public.workouts workout
            join public.workout_exercises exercise
              on exercise.workout_id = workout.id
            where workout.id = $1
          `,
          [created.id],
        )
        expect(stored.rows).toEqual([{
          status: 'done',
          exercise_source: 'system',
          exercise_ref: `snapshot:custom:${ROOT_CUSTOM_EXERCISE_ID}`,
          custom_exercise_id: null,
          exercise_name: 'Тяга саней',
          muscle_group: 'legs',
          input_kind: 'strength',
        }])

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => saveCompletedWorkout(client, {
            ...draft,
            requestId: 'bee50000-0000-4000-8000-000000000005',
            exercises: [{
              ...draft.exercises[0]!,
              ref: missingExerciseId,
              customExerciseId: missingExerciseId,
            }],
          }, null),
        )).rejects.toMatchObject({ failure: 'not_found' })

        const workouts = await ownerPool.query<QueryResultRow & { count: string }>(
          'select count(*) from public.workouts where client_id = $1',
          [standaloneClientId],
        )
        expect(workouts.rows).toEqual([{ count: '1' }])
      } finally {
        await ownerPool.query(
          'delete from public.workouts where client_id = $1',
          [standaloneClientId],
        )
        await ownerPool.query(
          'delete from public.client_trainers where client_id = $1',
          [standaloneClientId],
        )
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [standaloneClientId])
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [standaloneClientId],
        )
        await ownerPool.query(
          'delete from public.profiles where id = $1',
          [standaloneActorId],
        )
      }
    })

    it('adds and replaces an accessible cross-partition custom exercise in Live', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const standaloneActorId = 'bef10000-0000-4000-8000-000000000001'
      const standaloneClientId = 'bef20000-0000-4000-8000-000000000002'
      const requestId = 'bef30000-0000-4000-8000-000000000003'
      const startOperationId = 'bef40000-0000-4000-8000-000000000004'
      const appendOperationId = 'bef50000-0000-4000-8000-000000000005'
      const replaceOperationId = 'bef60000-0000-4000-8000-000000000006'
      let workoutId: string | undefined
      let customExerciseId: string | undefined

      await ownerPool.query(
        `
          insert into public.profiles (id, first_name, account_role)
          values ($1, 'Live standalone client', 'client')
        `,
        [standaloneActorId],
      )
      await ownerPool.query(
        `
          insert into public.clients (
            id, trainer_id, auth_user_id, full_name, gender, age_years,
            height_cm
          ) values ($1, $2, $2, 'Live standalone client', 'female', 30, 170)
        `,
        [standaloneClientId, standaloneActorId],
      )
      await ownerPool.query(
        `
          insert into public.client_trainers (client_id, trainer_id)
          values ($1, $2)
        `,
        [standaloneClientId, ACTOR_ID],
      )
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [standaloneClientId, ACTOR_ID, standaloneActorId])

      const draft: PlannedWorkoutDraft = {
        id: null,
        requestId,
        clientId: standaloneClientId,
        workoutDate: '2026-08-23',
        startTime: null,
        endTime: null,
        notes: 'Live с упражнением из другого раздела данных',
        exercises: [{
          position: 0,
          source: 'system',
          ref: 'running',
          customExerciseId: null,
          name: 'Бег',
          muscleGroup: 'cardio',
          inputKind: 'distance',
          blockId: 'bef70000-0000-4000-8000-000000000007',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: null,
          sets: [{
            position: 0,
            weightKg: null,
            reps: null,
            durationMin: 10,
            durationSec: 600,
            distanceKm: 2,
            rpe: null,
          }],
        }],
      }

      try {
        const planned = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => savePlannedWorkout(client, draft, null),
        )
        workoutId = planned.id

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            planned.id,
            planned.version,
            startOperationId,
          ),
        )).resolves.toEqual({ version: 2, replayed: false })

        const createdCustomExercise = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => createCustomExercise(client, {
            name: 'Halo',
            muscleGroup: 'shoulders',
            inputKind: 'reps',
          }),
        )
        customExerciseId = createdCustomExercise.id
        const customExercise = {
          source: 'custom' as const,
          ref: `custom:${createdCustomExercise.id}`,
          customExerciseId: createdCustomExercise.id,
          name: 'Подменённое название',
          muscleGroup: 'other' as const,
          inputKind: 'reps' as const,
        }
        const appended = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => appendLiveExercise(
            client,
            planned.id,
            customExercise,
            2,
            appendOperationId,
          ),
        )
        expect(appended).toMatchObject({ version: 3, replayed: false })

        const originalExercise = await ownerPool.query<{ id: string }>(
          `
            select id
            from public.workout_exercises
            where workout_id = $1 and id <> $2
          `,
          [planned.id, appended.resourceId],
        )
        const originalExerciseId = originalExercise.rows[0]?.id
        if (originalExerciseId === undefined) {
          throw new Error('Original Live exercise is missing')
        }

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => replaceLiveExercise(
            client,
            planned.id,
            originalExerciseId,
            customExercise,
            3,
            replaceOperationId,
          ),
        )).resolves.toEqual({
          resourceId: originalExerciseId,
          version: 4,
          replayed: false,
        })

        const stored = await ownerPool.query<QueryResultRow & {
          custom_exercise_id: string | null
          exercise_name: string
          exercise_ref: string
          exercise_source: string
          input_kind: string
          muscle_group: string
        }>(
          `
            select
              exercise_source,
              exercise_ref,
              custom_exercise_id,
              exercise_name,
              muscle_group,
              input_kind
            from public.workout_exercises
            where workout_id = $1
            order by position
          `,
          [planned.id],
        )
        expect(stored.rows).toEqual(Array.from({ length: 2 }, () => ({
          exercise_source: 'system',
          exercise_ref: `snapshot:custom:${createdCustomExercise.id}`,
          custom_exercise_id: null,
          exercise_name: 'Halo',
          muscle_group: 'shoulders',
          input_kind: 'reps',
        })))
      } finally {
        await ownerPool.query(
          `
            delete from app_private.live_workout_operations
            where actor_id = $1 and operation_id = any($2::uuid[])
          `,
          [ACTOR_ID, [startOperationId, appendOperationId, replaceOperationId]],
        )
        if (workoutId !== undefined) {
          await ownerPool.query(
            'delete from public.workouts where id = $1',
            [workoutId],
          )
        }
        if (customExerciseId !== undefined) {
          await ownerPool.query(
            'delete from public.custom_exercises where id = $1',
            [customExerciseId],
          )
        }
        await ownerPool.query(
          'delete from public.client_trainers where client_id = $1',
          [standaloneClientId],
        )
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [standaloneClientId])
        await ownerPool.query(
          'delete from public.clients where id = $1',
          [standaloneClientId],
        )
        await ownerPool.query(
          'delete from public.profiles where id = $1',
          [standaloneActorId],
        )
      }
    })

    it('records a past plan atomically and resolves cancel, reschedule and comment actions', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const plan: PlannedWorkoutDraft = {
        id: null,
        clientId: CLIENT_ID,
        workoutDate: '2000-01-01',
        startTime: '10:00',
        endTime: null,
        notes: 'Прошлый план',
        exercises: [{
          position: 0,
          source: 'system',
          ref: 'running',
          customExerciseId: null,
          name: 'Бег',
          muscleGroup: 'cardio',
          inputKind: 'distance',
          blockId: '3a802aee-86c7-49aa-9e9b-404a4bc53058',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 60,
          trainerComment: null,
          sets: [{
            position: 0,
            weightKg: null,
            reps: null,
            durationMin: null,
            durationSec: 1800,
            distanceKm: 5.01225,
            rpe: 7,
          }],
        }],
      }
      const created = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, plan, null),
      )
      const sourceRows = await ownerPool.query<QueryResultRow & {
        exercise_id: string
        set_id: string
      }>(
        `
          select exercise.id as exercise_id, workout_set.id as set_id
          from public.workout_exercises exercise
          join public.workout_sets workout_set
            on workout_set.workout_exercise_id = exercise.id
          where exercise.workout_id = $1
        `,
        [created.id],
      )
      const resultDraft: PlannedWorkoutDraft = {
        ...plan,
        id: created.id,
        exercises: [{
          ...plan.exercises[0]!,
          sourceExerciseId: sourceRows.rows[0]!.exercise_id,
          sets: [{
            ...plan.exercises[0]!.sets[0]!,
            sourceSetId: sourceRows.rows[0]!.set_id,
            durationSec: 1740,
            distanceKm: 5.21234,
            rpe: 8,
            metricSources: { duration: 'entered', distance: 'entered', rpe: 'entered' },
          }],
        }],
      }
      const recorded = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => recordPlannedWorkoutResult(
          client,
          resultDraft,
          created.version,
        ),
      )
      expect(recorded).toEqual({ id: created.id, version: 3 })
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => recordPlannedWorkoutResult(
          client,
          resultDraft,
          created.version,
        ),
      )).rejects.toMatchObject({ failure: 'conflict' })
      await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => setClientWorkoutComment(
          client,
          created.id,
          '  Темп был комфортным  ',
          recorded.version,
        ),
      )
      const recordedRows = await ownerPool.query<QueryResultRow & {
        client_comment: string
        fact_distance_km: string
        plan_distance_km: string
        fact_duration_source: string
        fact_distance_source: string
        fact_rpe_source: string
        status: string
      }>(
        `
          select workout.status, workout.client_comment,
            workout_set.plan_distance_km, workout_set.fact_distance_km,
            workout_set.fact_duration_source, workout_set.fact_distance_source,
            workout_set.fact_rpe_source
          from public.workouts workout
          join public.workout_exercises exercise
            on exercise.workout_id = workout.id
          join public.workout_sets workout_set
            on workout_set.workout_exercise_id = exercise.id
          where workout.id = $1
        `,
        [created.id],
      )
      expect(recordedRows.rows).toEqual([{
        client_comment: 'Темп был комфортным',
        fact_distance_km: '5.21234',
        plan_distance_km: '5.01225',
        fact_duration_source: 'entered',
        fact_distance_source: 'entered',
        fact_rpe_source: 'entered',
        status: 'done',
      }])

      const missed = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => savePlannedWorkout(client, {
          ...plan,
          notes: 'План для переноса',
          exercises: [],
        }, null),
      )
      await expect(withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => cancelPlannedWorkout(client, missed.id, missed.version),
      )).rejects.toMatchObject({ failure: 'forbidden' })
      const cancelledVersion = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => cancelPlannedWorkout(client, missed.id, missed.version),
      )
      expect(cancelledVersion).toBe(2)
      const rescheduledVersion = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => rescheduleWorkout(
          client,
          missed.id,
          '2099-01-01',
          '12:30',
          cancelledVersion,
        ),
      )
      expect(rescheduledVersion).toBe(3)
      const rescheduledRows = await ownerPool.query<QueryResultRow & {
        end_time: string | null
        start_time: string
        status: string
        workout_date: string
      }>(
        `select status, workout_date::text, start_time, end_time
         from public.workouts where id = $1`,
        [missed.id],
      )
      expect(rescheduledRows.rows).toEqual([{
        end_time: null,
        start_time: '12:30:00',
        status: 'planned',
        workout_date: '2099-01-01',
      }])

      await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => softDeleteWorkout(client, created.id, recorded.version + 1),
      )
      await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => softDeleteWorkout(client, missed.id, rescheduledVersion),
      )
      await ownerPool.query(
        'delete from public.workouts where id = any($1::uuid[])',
        [[created.id, missed.id]],
      )
    })

    it('stores the execution mode and the timer confirmation marker until a person saves the set', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const today = (await ownerPool.query<{ today: string }>(
        'select app_private.client_today($1)::text as today', [CLIENT_ID],
      )).rows[0]!.today
      const plan: PlannedWorkoutDraft = {
        id: null, clientId: CLIENT_ID, workoutDate: today, startTime: null, endTime: null,
        notes: 'Проверка режима таймера', executionMode: 'timer',
        exercises: [{
          position: 0, source: 'system', ref: 'plank', customExerciseId: null, name: 'Планка',
          muscleGroup: 'core', inputKind: 'duration', blockId: randomUUID(), blockType: 'single',
          blockPreset: 'set', blockRounds: 1, restBetweenExercisesSec: 0, restBetweenRoundsSec: 90,
          restBetweenSetsSec: 30, trainerComment: null,
          sets: [{ position: 0, weightKg: null, reps: null, durationMin: null, durationSec: 45, distanceKm: null, rpe: null }],
        }],
      }
      const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) => savePlannedWorkout(client, plan, null))
      try {
        const setId = (await ownerPool.query<{ id: string }>(
          `select workout_set.id from public.workout_sets workout_set
           join public.workout_exercises exercise on exercise.id = workout_set.workout_exercise_id
           where exercise.workout_id = $1`, [created.id],
        )).rows[0]!.id
        const started = await withActorTransaction(runtimePool, ACTOR_ID, (client) => startLiveWorkout(client, created.id, created.version, randomUUID()))
        const personDraft = {
          weightKg: null, reps: null, durationMin: null, durationSec: 45, distanceKm: null, rpe: null,
          metricSources: { duration: 'planned' as const, distance: 'unknown' as const, rpe: 'unknown' as const },
        }
        const timerDraft = { ...personDraft, timerConfirmed: true as const }
        const saved = await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveLiveSetDraft(client, setId, timerDraft, 1, randomUUID()))
        const confirmed = await withActorTransaction(runtimePool, ACTOR_ID, (client) => confirmLiveSet(client, setId, saved.version, randomUUID()))
        const marked = await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleTrainingData)
        expect(marked.workouts.find((workout) => workout.id === created.id)).toMatchObject({
          executionMode: 'timer',
          exercises: [{ sets: [{ fact: { durationSec: 45 }, timerConfirmed: true }] }],
        })
        // «Всё верно» или ручная правка — обычное сохранение без признака снимает пометку.
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => saveLiveSetDraft(
          client, setId, { ...personDraft, durationSec: 38, metricSources: { ...personDraft.metricSources, duration: 'entered' } }, confirmed.version, randomUUID(),
        ))
        const cleared = await ownerPool.query<{ timer_confirmed: boolean; fact_duration_sec: number }>(
          'select timer_confirmed, fact_duration_sec from public.workout_sets where id = $1', [setId],
        )
        expect(cleared.rows).toEqual([{ timer_confirmed: false, fact_duration_sec: 38 }])
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => finishLiveWorkout(client, created.id, started.version, randomUUID()))
      } finally {
        await ownerPool.query('delete from public.workouts where id = $1', [created.id])
      }
    })

    // YAFIT-627: паузы копятся и вычитаются из длительности; незакрытую паузу закрывает завершение.
    it('subtracts finished and open Live pauses from the workout duration on finish', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      const today = (await ownerPool.query<{ today: string }>(
        'select app_private.client_today($1)::text as today', [CLIENT_ID],
      )).rows[0]!.today
      const plan: PlannedWorkoutDraft = {
        id: null, clientId: CLIENT_ID, workoutDate: today, startTime: null, endTime: null, notes: 'Проверка паузы',
        exercises: [{
          position: 0, source: 'system', ref: 'plank', customExerciseId: null, name: 'Планка',
          muscleGroup: 'core', inputKind: 'duration', blockId: randomUUID(), blockType: 'single',
          blockPreset: 'set', blockRounds: 1, restBetweenExercisesSec: 0, restBetweenRoundsSec: 90,
          restBetweenSetsSec: 30, trainerComment: null,
          sets: [{ position: 0, weightKg: null, reps: null, durationMin: null, durationSec: 45, distanceKm: null, rpe: null }],
        }],
      }
      const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) => savePlannedWorkout(client, plan, null))
      try {
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => startLiveWorkout(client, created.id, created.version, randomUUID()))
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => setLiveWorkoutPause(client, created.id, true, randomUUID()))
        await ownerPool.query("update public.workouts set paused_at = paused_at - interval '120 seconds' where id = $1", [created.id])
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => setLiveWorkoutPause(client, created.id, false, randomUUID()))
        const pausedAgain = await withActorTransaction(runtimePool, ACTOR_ID, (client) => setLiveWorkoutPause(client, created.id, true, randomUUID()))
        const reading = await withActorTransaction(runtimePool, ACTOR_ID, readAccessibleTrainingData)
        const pausedReading = reading.workouts.find((workout) => workout.id === created.id)
        expect(pausedReading?.pausedSeconds).toBe(120)
        expect(typeof pausedReading?.pausedAt).toBe('string')
        await ownerPool.query(
          "update public.workouts set paused_at = paused_at - interval '60 seconds', started_at = started_at - interval '600 seconds' where id = $1",
          [created.id],
        )
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => finishLiveWorkout(client, created.id, pausedAgain.version, randomUUID()))
        const finished = await ownerPool.query<{ paused_at: Date | null; paused_seconds: number; actual_duration_sec: number }>(
          'select paused_at, paused_seconds, actual_duration_sec from public.workouts where id = $1', [created.id],
        )
        expect(finished.rows[0]).toMatchObject({ paused_at: null, paused_seconds: 180 })
        expect(Math.abs(finished.rows[0]!.actual_duration_sec - 420)).toBeLessThanOrEqual(2)
      } finally {
        await ownerPool.query('delete from public.workouts where id = $1', [created.id])
      }
    })

    it('keeps post-workout feedback, questions and attention tenant-safe and idempotent', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query('delete from public.workouts where id = $1', [POST_WORKOUT_ID])
      await ownerPool.query(
        `
          insert into public.workouts (
            id, trainer_id, client_id, created_by, workout_date,
            status, completed_at, notes
          ) values ($1, $2, $3, $2, '2026-08-24', 'done', now(),
            'Post-workout contract')
        `,
        [POST_WORKOUT_ID, ACTOR_ID, CLIENT_ID],
      )

      const feedback = {
        sessionRpe: 8,
        wellbeing: 'normal' as const,
        discomfort: true,
        comment: '  Тянуло плечо  ',
        expectedVersion: 1,
      }
      await expect(withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => submitWorkoutFeedback(client, POST_WORKOUT_ID, feedback),
      )).resolves.toBe(2)
      await expect(withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => submitWorkoutFeedback(client, POST_WORKOUT_ID, feedback),
      )).resolves.toBe(2)
      await expect(withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => submitWorkoutFeedback(client, POST_WORKOUT_ID, feedback),
      )).rejects.toMatchObject({ failure: 'forbidden' })

      const attentionAfterFeedback = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => client.query<QueryResultRow & { workout_id: string }>(
          `select workout_id from public.list_trainer_attention_workouts()
           where workout_id = $1`,
          [POST_WORKOUT_ID],
        ),
      )
      expect(attentionAfterFeedback).toEqual([{ workout_id: POST_WORKOUT_ID }])
      await expect(withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => client.query(
          `select workout_id from public.list_trainer_attention_workouts()
           where workout_id = $1`,
          [POST_WORKOUT_ID],
        ),
      )).resolves.toEqual([])

      const reviewed = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => setWorkoutReview(client, POST_WORKOUT_ID, {
          reaction: 'strong',
          review: 'Снизим нагрузку на плечо',
          expectedVersion: 2,
        }),
      )
      expect(reviewed).toBe(3)
      await expect(withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => setWorkoutReview(client, POST_WORKOUT_ID, {
          reaction: 'fire',
          review: 'Чужой ответ',
          expectedVersion: reviewed,
        }),
      )).rejects.toMatchObject({ failure: 'forbidden' })

      const asked = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => askWorkoutQuestion(
          client, POST_WORKOUT_ID, 'Можно заменить упражнение?', reviewed,
        ),
      )
      expect(asked).toBe(4)
      await expect(withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => askWorkoutQuestion(
          client, POST_WORKOUT_ID, 'Можно заменить упражнение?', reviewed,
        ),
      )).resolves.toBe(asked)
      await expect(withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => answerWorkoutQuestion(client, POST_WORKOUT_ID, {
          reaction: null,
          review: 'Ответ подключённого тренера',
          expectedVersion: asked,
        }),
      )).rejects.toMatchObject({ failure: 'forbidden' })

      const answered = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => answerWorkoutQuestion(client, POST_WORKOUT_ID, {
          reaction: null,
          review: 'Да, заменим в следующем плане',
          expectedVersion: asked,
        }),
      )
      expect(answered).toBe(5)
      const noAttention = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => client.query(
          `select workout_id from public.list_trainer_attention_workouts()
           where workout_id = $1`,
          [POST_WORKOUT_ID],
        ),
      )
      expect(noAttention).toEqual([])

      const askedAgain = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => askWorkoutQuestion(
          client, POST_WORKOUT_ID, 'А какой именно вариант?', answered,
        ),
      )
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => resolveWorkoutQuestion(client, POST_WORKOUT_ID, askedAgain),
      )).resolves.toBe(7)

      const snoozedUntil = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => snoozeClientAttention(client, CLIENT_ID),
      )
      expect(new Date(snoozedUntil).getTime()).toBeGreaterThan(Date.now())
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => snoozeClientAttention(client, CLIENT_ID),
      )).resolves.toBe(snoozedUntil)
      const readModel = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        readAccessibleTrainingData,
      )
      expect(readModel.workouts.find((workout) => workout.id === POST_WORKOUT_ID))
        .toMatchObject({
          sessionRpe: 8,
          wellbeing: 'normal',
          discomfort: true,
          clientComment: 'Тянуло плечо',
          trainerReaction: null,
          trainerReview: 'Да, заменим в следующем плане',
          clientQuestion: 'А какой именно вариант?',
          version: 7,
        })
      expect(readModel.attention.some(
        (attention) => attention.workoutId === POST_WORKOUT_ID,
      )).toBe(false)
      expect(readModel.attentionPreferences).toContainEqual({
        clientId: CLIENT_ID,
        snoozedUntil: snoozedUntil,
      })

      await ownerPool.query('delete from public.workouts where id = $1', [POST_WORKOUT_ID])
    })

    it('guards new future completion atomically while retaining done rescheduling and local dates', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const card=randomUUID(), athlete=randomUUID(), pack=randomUUID()
      // The import fast path can only accept dates before every supported local today.
      expect((await ownerPool.query<{safe:boolean}>("select ((now() at time zone 'UTC')::date - 2) < min((now() at time zone name)::date) as safe from pg_catalog.pg_timezone_names")).rows).toEqual([{safe:true}])
      await ownerPool.query("insert into public.profiles(id,first_name,account_role,timezone) values($1,'Completion date fixture','client','Pacific/Kiritimati')",[athlete])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Date fixture')",[card,ACTOR_ID,athlete])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',[card,ACTOR_ID,athlete])
      await ownerPool.query("insert into public.trainer_finance_packages(id,trainer_id,client_id,title,sessions_total,price_cents,starts_on) values($1,$2,$3,'Date package',10,0,current_date-2)",[pack,ACTOR_ID,card])
      try {
        const id=randomUUID(), op=randomUUID()
        await ownerPool.query("insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format) values($1,$2,$3,$2,current_date+3,'planned','with_trainer')",[id,ACTOR_ID,card])
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,op,{disposition:'auto',packageId:null}))).rejects.toMatchObject({failure:'invalid'})
        expect((await ownerPool.query('select status,version::int from public.workouts where id=$1',[id])).rows).toEqual([{status:'planned',version:1}])
        expect((await ownerPool.query('select count(*)::int n from public.trainer_finance_sessions where workout_id=$1',[id])).rows).toEqual([{n:0}])
        const today=(await ownerPool.query<{day:string}>("select (now() at time zone coalesce((select timezone from public.profiles where id=$1),'Europe/Moscow'))::date::text as day",[ACTOR_ID])).rows[0]!.day
        const moved=await withActorTransaction(runtimePool,ACTOR_ID,c=>rescheduleWorkout(c,id,today,null,1,{endTime:null,operationId:randomUUID()}))
        const finish=()=>withActorTransaction(runtimePool!,ACTOR_ID,c=>finishLiveWorkout(c,id,moved,op,{disposition:'auto',packageId:null}))
        expect((await finish()).replayed).toBe(false);expect((await finish()).replayed).toBe(true)
        const finance=(await ownerPool.query('select to_jsonb(s) row from public.trainer_finance_sessions s where workout_id=$1',[id])).rows
        expect(finance).toHaveLength(1)
        await withActorTransaction(runtimePool,ACTOR_ID,c=>rescheduleWorkout(c,id,'2099-01-01',null,moved+1,{endTime:null,operationId:randomUUID()}))
        expect((await ownerPool.query('select to_jsonb(s) row from public.trainer_finance_sessions s where workout_id=$1',[id])).rows).toEqual(finance)
        const day=(await ownerPool.query<{day:string}>("select (now() at time zone 'Pacific/Kiritimati')::date::text as day")).rows[0]!.day
        const draft:PlannedWorkoutDraft={id:null,requestId:randomUUID(),clientId:card,workoutDate:'2099-01-01',startTime:null,endTime:null,notes:null,trainingFormat:'self',exercises:[{position:0,source:'system',ref:'squat',customExerciseId:null,name:'Присед',muscleGroup:'legs',inputKind:'strength',blockId:randomUUID(),blockType:'single',blockPreset:'set',blockRounds:1,restBetweenExercisesSec:0,restBetweenRoundsSec:0,restBetweenSetsSec:90,trainerComment:null,sets:[{position:0,weightKg:30,reps:10,durationSec:null,durationMin:null,distanceKm:null,rpe:null}]}]}
        await expect(withActorTransaction(runtimePool,athlete,c=>saveCompletedWorkout(c,draft,null))).rejects.toMatchObject({failure:'invalid'})
        const saved=await withActorTransaction(runtimePool,athlete,c=>saveCompletedWorkout(c,{...draft,workoutDate:day,requestId:randomUUID()},null))
        expect((await ownerPool.query('select status,workout_date::text as day from public.workouts where id=$1',[saved.id])).rows).toEqual([{status:'done',day}])
      } finally {
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from public.profiles where id=$1',[athlete])
      }
    })

    it('confirms the same empty appointment atomically with existing package accounting and replay', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const card = randomUUID(), pack = randomUUID()
      await ownerPool.query(`insert into public.clients(id,trainer_id,full_name) values($1,$2,'Attendance fixture')`, [card, ACTOR_ID])
      await ownerPool.query(`insert into public.trainer_finance_packages(id,trainer_id,client_id,title,sessions_total,price_cents,starts_on)
        values($1,$2,$3,'Attendance package',20,10000,current_date-1)`, [pack, ACTOR_ID, card])
      try {
        for (const disposition of ['auto','charged','unassigned','trial','free'] as const) {
          const id = randomUUID(), operation = randomUUID()
          await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,start_time,status,title,training_format)
            values($1,$2,$3,$2,current_date,'10:15','planned','Unchanged title','with_trainer')`, [id, ACTOR_ID, card])
          const intent = { disposition, packageId: disposition === 'charged' ? pack : null }
          const finish = () => withActorTransaction(runtimePool!, ACTOR_ID, c => finishLiveWorkout(c,id,1,operation,intent))
          expect(await finish()).toEqual({ version: 2, replayed: false })
          expect(await finish()).toEqual({ version: 2, replayed: true })
          expect((await ownerPool.query(`select id,status,title,start_time::text,started_at from public.workouts where id=$1`,[id])).rows)
            .toEqual([{id,status:'done',title:'Unchanged title',start_time:'10:15:00',started_at:null}])
          expect((await ownerPool.query(`select disposition,package_id from public.trainer_finance_sessions where workout_id=$1 and voided_at is null`,[id])).rows)
            .toEqual([{disposition:disposition==='auto'?'charged':disposition,package_id:['auto','charged'].includes(disposition)?pack:null}])
          const accounting = (await ownerPool.query('select id,disposition,package_id,version from public.trainer_finance_sessions where workout_id=$1',[id])).rows
          const draft: PlannedWorkoutDraft = { id, clientId:card, title:'Unchanged title',
            workoutDate:new Date().toISOString().slice(0,10), startTime:'10:15', endTime:null, notes:null, trainingFormat:'with_trainer',
            exercises:[{position:0,source:'system',ref:'barbell-squat',customExerciseId:null,name:'Приседания со штангой',
              muscleGroup:'legs',inputKind:'strength',blockId:randomUUID(),blockType:'single',blockPreset:'set',blockRounds:1,
              restBetweenExercisesSec:0,restBetweenRoundsSec:90,restBetweenSetsSec:90,trainerComment:null,
              sets:[{position:0,weightKg:40,reps:10,durationMin:null,durationSec:null,distanceKm:null,rpe:null}]}] }
          expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>saveCompletedWorkout(c,draft,2))).toEqual({id,version:3})
          expect((await ownerPool.query('select id,disposition,package_id,version from public.trainer_finance_sessions where workout_id=$1',[id])).rows).toEqual(accounting)
          expect((await ownerPool.query('select count(*)::int n from public.workout_exercises where workout_id=$1',[id])).rows).toEqual([{n:1}])

        }
        const id = randomUUID()
        await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format)
          values($1,$2,$3,$2,current_date,'planned','with_trainer')`,[id,ACTOR_ID,card])
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,randomUUID(),{disposition:'charged',packageId:randomUUID()})))
          .rejects.toMatchObject({failure:'invalid'})
        expect((await ownerPool.query('select status,version from public.workouts where id=$1',[id])).rows).toEqual([{status:'planned',version:'1'}])
        expect((await ownerPool.query('select count(*)::int n from public.trainer_finance_sessions where workout_id=$1',[id])).rows).toEqual([{n:0}])
        await expect(withActorTransaction(runtimePool,OUTSIDE_TRAINER_ID,c=>finishLiveWorkout(c,id,1,randomUUID(),{disposition:'auto',packageId:null})))
          .rejects.toMatchObject({failure:'forbidden'})
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,2,randomUUID(),{disposition:'auto',packageId:null})))
          .rejects.toMatchObject({failure:'conflict'})
      } finally {
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
      }
    })

    it('conducts trainer plans and partial Live without fabricating or replacing exercise facts', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const card=randomUUID(),pack=randomUUID()
      await ownerPool.query("insert into public.clients(id,trainer_id,full_name) values($1,$2,'Quick completion fixture')",[card,ACTOR_ID])
      await ownerPool.query("insert into public.trainer_finance_packages(id,trainer_id,client_id,title,sessions_total,price_cents,starts_on) values($1,$2,$3,'Sessions',10,10000,current_date-1)",[pack,ACTOR_ID,card])
      try {
        for(const status of ['planned','in_progress'] as const) {
          const draft: PlannedWorkoutDraft={id:null,requestId:randomUUID(),clientId:card,workoutDate:new Date().toISOString().slice(0,10),startTime:'10:15',endTime:'11:15',notes:'Keep this plan',title:'History plan',trainingFormat:'with_trainer',
            exercises:[{position:0,source:'system',ref:'barbell-squat',customExerciseId:null,name:'Приседания',muscleGroup:'legs',inputKind:'strength',blockId:randomUUID(),blockType:'single',blockPreset:'set',blockRounds:1,restBetweenExercisesSec:0,restBetweenRoundsSec:90,restBetweenSetsSec:90,trainerComment:'Keep note',
              sets:[0,1].map(position=>({position,weightKg:40,reps:10,durationMin:null,durationSec:null,distanceKm:null,rpe:null}))}]}
          const saved=await withActorTransaction(runtimePool,ACTOR_ID,c=>savePlannedWorkout(c,draft,null))
          if(status==='in_progress') {
            await ownerPool.query("update public.workouts set status='in_progress',started_at=now()-interval '10 minutes' where id=$1",[saved.id])
            await ownerPool.query("update public.workout_sets set confirmed_at=now(),fact_weight_kg=35,fact_reps=8 where position=0 and workout_exercise_id in(select id from public.workout_exercises where workout_id=$1)",[saved.id])
          }
          const facts=()=>ownerPool!.query('select s.* from public.workout_sets s join public.workout_exercises e on e.id=s.workout_exercise_id where e.workout_id=$1 order by s.position',[saved.id])
          const before=(await facts()).rows
          const operation=randomUUID(),intent={disposition:'auto' as const,packageId:null}
          await expect(withActorTransaction(runtimePool,DOMAIN_CLIENT_ACTOR_ID,c=>finishLiveWorkout(c,saved.id,saved.version,randomUUID(),intent))).rejects.toMatchObject({failure:'forbidden'})
          expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,saved.id,saved.version,operation,intent))).toEqual({version:saved.version+1,replayed:false})
          expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,saved.id,saved.version,operation,intent))).toEqual({version:saved.version+1,replayed:true})
          expect((await facts()).rows).toEqual(before)
          expect((await ownerPool.query("select status,title,start_time::text,end_time::text,notes from public.workouts where id=$1",[saved.id])).rows).toEqual([{status:'done',title:'History plan',start_time:'10:15:00',end_time:'11:15:00',notes:'Keep this plan'}])
          expect((await ownerPool.query('select disposition,package_id from public.trainer_finance_sessions where workout_id=$1 and voided_at is null',[saved.id])).rows).toEqual([{disposition:'charged',package_id:pack}])
        }
      } finally {
        await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
        await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
      }
    })

    it('keeps attendance accounting safe with no, multiple, expired and online packages', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      for(const scenario of ['none','multiple','expired','online'] as const) {
        const card=randomUUID(), id=randomUUID()
        await ownerPool.query(`insert into public.clients(id,trainer_id,full_name) values($1,$2,'Accounting fixture')`,[card,ACTOR_ID])
        try {
          for(let n=0;n<(scenario==='none'?0:scenario==='multiple'?2:1);n++) {
            await ownerPool.query(`insert into public.trainer_finance_packages(trainer_id,client_id,title,sessions_total,price_cents,starts_on,ends_on,kind)
              values($1,$2,'Fixture package',case when $4='online_coaching' then 0 else 10 end,0,current_date-10,case when $3 then current_date-1 else current_date+10 end,$4)`,
            [ACTOR_ID,card,scenario==='expired',scenario==='online'?'online_coaching':'session_pack'])
          }
          await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,training_format)
            values($1,$2,$3,$2,current_date,'planned',$4)`,[id,ACTOR_ID,card,scenario==='online'?'self':'with_trainer'])
          const operation = randomUUID()
          await withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,operation,{disposition:'auto',packageId:null}))
          expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,operation,{disposition:'auto',packageId:null})))
            .toEqual({version:2,replayed:true})
          const sessions=await ownerPool.query<{disposition:string;package_id:string|null}>(`select disposition,package_id from public.trainer_finance_sessions where workout_id=$1 and voided_at is null`,[id])
          expect(sessions.rows).toEqual(scenario !== 'online' ? [{disposition:'unassigned',package_id:null}] : [])
          const finance = await withActorTransaction(runtimePool,ACTOR_ID,c=>c.query<JsonResultRow>(
            "select public.list_trainer_finance_overview_v2(date_trunc('month',current_date)::date) as result"))
          const overview = finance[0]!.result as { clients: Array<{ clientId: string }> }
          expect(overview.clients.find(item => item.clientId === card)).toMatchObject({
            dueCents: 0, unassignedSessions: scenario === 'online' ? 0 : 1,
          })
          expect((await ownerPool.query('select status from public.workouts where id=$1',[id])).rows).toEqual([{status:'done'}])
        } finally {
          await ownerPool.query('delete from public.trainer_finance_sessions where client_id=$1',[card])
          await ownerPool.query('delete from public.workouts where client_id=$1',[card])
          await ownerPool.query('delete from public.trainer_finance_packages where client_id=$1',[card])
          await ownerPool.query('delete from public.trainer_finance_events where client_id=$1',[card])
          await ownerPool.query('delete from public.clients where id=$1',[card])
        }
      }
    })

    it('finishes empty Live only on explicit trainer intent and keeps pause duration accounting', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const id=randomUUID()
      await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,status,started_at,paused_at,training_format)
        values($1,$2,$3,$2,current_date,'in_progress',now()-interval '10 minutes',now()-interval '2 minutes','self')`,[id,ACTOR_ID,CLIENT_ID])
      try {
        await expect(withActorTransaction(runtimePool,OTHER_ACTOR_ID,c=>finishLiveWorkout(c,id,1,randomUUID(),{disposition:'auto',packageId:null})))
          .rejects.toMatchObject({failure:'forbidden'})
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,randomUUID())))
          .rejects.toMatchObject({failure:'invalid'})
        expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>finishLiveWorkout(c,id,1,randomUUID(),{disposition:'auto',packageId:null})))
          .toEqual({version:2,replayed:false})
        const row=(await ownerPool.query<{paused_at:Date|null;paused_seconds:number;actual_duration_sec:number}>('select paused_at,paused_seconds,actual_duration_sec from public.workouts where id=$1',[id])).rows[0]!
        expect(row.paused_at).toBeNull();expect(row.paused_seconds).toBeGreaterThanOrEqual(120)
        expect(row.actual_duration_sec).toBeGreaterThanOrEqual(480);expect(row.actual_duration_sec).toBeLessThan(485)
      } finally { await ownerPool.query('delete from public.workouts where id=$1',[id]) }
    })

    it('cancels a trainer Live with facts and pause without charging or losing its plan', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const card=randomUUID(), athlete=randomUUID()
      await ownerPool.query("insert into public.profiles(id,first_name,account_role) values($1,'Live cancel fixture','client')",[athlete])
      await ownerPool.query("insert into public.clients(id,trainer_id,auth_user_id,full_name) values($1,$2,$3,'Live cancellation fixture')",[card,ACTOR_ID,athlete])
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',[card,ACTOR_ID,athlete])
      try {
        const draft: PlannedWorkoutDraft={id:null,requestId:randomUUID(),clientId:card,workoutDate:new Date().toISOString().slice(0,10),startTime:'10:15',endTime:'11:15',title:'Keep Live',notes:null,trainingFormat:'with_trainer',
          exercises:[{position:0,source:'system',ref:'barbell-squat',customExerciseId:null,name:'Приседания',muscleGroup:'legs',inputKind:'strength',blockId:randomUUID(),blockType:'single',blockPreset:'set',blockRounds:1,restBetweenExercisesSec:0,restBetweenRoundsSec:90,restBetweenSetsSec:90,trainerComment:'Keep note',
            sets:[0,1].map(position=>({position,weightKg:40,reps:10,durationMin:null,durationSec:null,distanceKm:null,rpe:null}))}]}
        const saved=await withActorTransaction(runtimePool,ACTOR_ID,c=>savePlannedWorkout(c,draft,null))
        await ownerPool.query("update public.workouts set status='in_progress',started_at=now()-interval '10 minutes',paused_at=now()-interval '2 minutes' where id=$1",[saved.id])
        await ownerPool.query("update public.workout_sets set confirmed_at=now(),fact_weight_kg=35,fact_reps=8 where position=0 and workout_exercise_id in(select id from public.workout_exercises where workout_id=$1)",[saved.id])
        const facts=()=>ownerPool!.query('select s.* from public.workout_sets s join public.workout_exercises e on e.id=s.workout_exercise_id where e.workout_id=$1 order by s.position',[saved.id])
        const before=(await facts()).rows
        await expect(withActorTransaction(runtimePool,athlete,c=>cancelPlannedWorkout(c,saved.id,saved.version))).rejects.toMatchObject({failure:'invalid'})
        await expect(withActorTransaction(runtimePool,OUTSIDE_TRAINER_ID,c=>cancelPlannedWorkout(c,saved.id,saved.version))).rejects.toMatchObject({failure:'forbidden'})
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>cancelPlannedWorkout(c,saved.id,saved.version+1))).rejects.toMatchObject({failure:'conflict'})
        expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>cancelPlannedWorkout(c,saved.id,saved.version))).toBe(saved.version+1)
        expect((await facts()).rows).toEqual(before)
        const row=(await ownerPool.query<{status:string;title:string;start_time:string;paused_at:Date|null;paused_seconds:number;started_at:Date|null;completed_at:Date|null}>('select status,title,start_time::text,paused_at,paused_seconds,started_at,completed_at from public.workouts where id=$1',[saved.id])).rows[0]!
        expect(row).toMatchObject({status:'cancelled',title:'Keep Live',start_time:'10:15:00',paused_at:null,completed_at:null})
        expect(row.started_at).toBeNull();expect(row.paused_seconds).toBeGreaterThanOrEqual(120)
        expect((await ownerPool.query('select count(*)::int n from public.trainer_finance_sessions where workout_id=$1',[saved.id])).rows).toEqual([{n:0}])
        await expect(withActorTransaction(runtimePool,ACTOR_ID,c=>cancelPlannedWorkout(c,saved.id,saved.version))).rejects.toMatchObject({failure:'invalid'})
        const next=await withActorTransaction(runtimePool,ACTOR_ID,c=>quickStartLiveWorkout(c,card,randomUUID()))
        expect(next.id).not.toBe(saved.id);expect(next.resumed).toBe(false)
        await withActorTransaction(runtimePool,ACTOR_ID,c=>cancelEmptyLiveWorkout(c,next.id,1))
      } finally {
        await ownerPool.query('delete from public.workouts where client_id=$1',[card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1',[card])
        await ownerPool.query('delete from public.clients where id=$1',[card])
        await ownerPool.query('delete from public.profiles where id=$1',[athlete])
      }
    })

    it('marks current and future trainer plans as not held without losing exercises or charging a package', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      for(const offset of [0,2]) {
        const id=randomUUID(), exercise=randomUUID()
        await ownerPool.query(`insert into public.workouts(id,trainer_id,client_id,created_by,workout_date,start_time,status,title,training_format)
          values($1,$2,$3,$2,current_date+$4::integer,'11:30','planned','Keep cancelled plan','with_trainer')`,[id,ACTOR_ID,CLIENT_ID,offset])
        try {
          await ownerPool.query(`insert into public.workout_exercises(id,workout_id,trainer_id,client_id,position,exercise_source,exercise_ref,exercise_name,muscle_group,input_kind)
            values($1,$2,$3,$4,0,'system','test','Retained exercise','legs','reps')`,[exercise,id,ACTOR_ID,CLIENT_ID])
          await expect(withActorTransaction(runtimePool,OUTSIDE_TRAINER_ID,c=>cancelPlannedWorkout(c,id,1))).rejects.toMatchObject({failure:'forbidden'})
          expect(await withActorTransaction(runtimePool,ACTOR_ID,c=>cancelPlannedWorkout(c,id,1))).toBe(2)
          expect((await ownerPool.query('select status,title,start_time::text from public.workouts where id=$1',[id])).rows)
            .toEqual([{status:'cancelled',title:'Keep cancelled plan',start_time:'11:30:00'}])
          expect((await ownerPool.query('select id from public.workout_exercises where workout_id=$1',[id])).rows).toEqual([{id:exercise}])
          expect((await ownerPool.query('select count(*)::int n from public.trainer_finance_sessions where workout_id=$1 and voided_at is null',[id])).rows).toEqual([{n:0}])
        } finally { await ownerPool.query('delete from public.workouts where id=$1',[id]) }
      }
    })

    it('records quick-start calendar time from the same instant for both roles and preserves it on replay', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const athlete = randomUUID(), card = randomUUID()
      await ownerPool.query(`insert into public.profiles(id,first_name,account_role,timezone)
        values($1,'Clock fixture','client','Pacific/Kiritimati')`, [athlete])
      await ownerPool.query(`insert into public.clients(id,trainer_id,auth_user_id,full_name)
        values($1,$2,$3,'Clock fixture')`, [card, ACTOR_ID, athlete])
      await ownerPool.query(`insert into public.client_trainer_relationships(client_id,trainer_id,connected_by)
        values($1,$2,$3)`, [card, ACTOR_ID, athlete])
      try {
        for (const [actor, zone] of [[ACTOR_ID, 'Pacific/Kiritimati'], [athlete, 'America/Adak']] as const) {
          await ownerPool.query('update public.profiles set timezone=$2 where id=$1', [athlete, zone])
          const operation = randomUUID()
          const first = await withActorTransaction(runtimePool, actor, client => quickStartLiveWorkout(client, card, operation))
          const snapshot = async () => (await ownerPool!.query<{
            workout_date: string; start_time: string | null; started_at: string; version: string
            same_date: boolean; same_time: boolean
          }>(`select workout_date::text,start_time::text,started_at::text,version,
            workout_date=(started_at at time zone $2)::date as same_date,
            start_time=(started_at at time zone $2)::time as same_time
            from public.workouts where id=$1`, [first.id, zone])).rows[0]!
          const before = await snapshot()
          expect(before).toMatchObject({ same_date: true, same_time: true })
          expect(before.start_time).not.toBeNull()
          expect(await withActorTransaction(runtimePool, actor, client => quickStartLiveWorkout(client, card, operation)))
            .toEqual({ id: first.id, resumed: true })
          expect(await withActorTransaction(runtimePool, actor, client => quickStartLiveWorkout(client, card, randomUUID())))
            .toEqual({ id: first.id, resumed: true })
          expect(await snapshot()).toEqual(before)
          await withActorTransaction(runtimePool, actor, client => cancelEmptyLiveWorkout(client, first.id, Number(before.version)))
        }
      } finally {
        await ownerPool.query('delete from public.workouts where client_id=$1', [card])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [card])
        await ownerPool.query('delete from public.clients where id=$1', [card])
        await ownerPool.query('delete from public.profiles where id=$1', [athlete])
      }
    })

    it('keeps the selected quick-start format across replay and resume', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const clientId = randomUUID()
      await ownerPool.query(`insert into public.clients(id,trainer_id,full_name) values($1,$2,'Quick format fixture')`,[clientId,ACTOR_ID])
      try {
        for (const format of ['with_trainer','self'] as const) {
          const operationId = randomUUID()
          const first = await withActorTransaction(runtimePool,ACTOR_ID,(client)=>quickStartLiveWorkout(client,clientId,operationId,format))
          const opposite = format === 'self' ? 'with_trainer' : 'self'
          expect(await withActorTransaction(runtimePool,ACTOR_ID,(client)=>quickStartLiveWorkout(client,clientId,operationId,opposite))).toEqual({id:first.id,resumed:true})
          const row = (await ownerPool.query<{training_format:string;version:string}>('select training_format,version from public.workouts where id=$1',[first.id])).rows[0]!
          expect(row.training_format).toBe(format)
          await withActorTransaction(runtimePool,ACTOR_ID,(client)=>cancelEmptyLiveWorkout(client,first.id,Number(row.version)))
        }
      } finally {
        await ownerPool.query('delete from public.workouts where client_id=$1',[clientId])
        await ownerPool.query('delete from public.clients where id=$1',[clientId])
      }
    })

    it('quick-starts atomically, resumes by trainer and client, and rejects empty completion', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      await ownerPool.query('delete from public.workouts where client_id = $1', [QUICK_START_CLIENT_ID])
      await ownerPool.query('delete from public.clients where id = $1', [QUICK_START_CLIENT_ID])
      await ownerPool.query('delete from public.profiles where id = $1', [QUICK_START_ACTOR_ID])
      await ownerPool.query(
        `insert into public.profiles (id, first_name, account_role)
         values ($1, 'Quick start client', 'client')`, [QUICK_START_ACTOR_ID],
      )
      await ownerPool.query(
        `insert into public.clients (id, trainer_id, auth_user_id, full_name)
         values ($1, $2, $3, 'Quick start fixture')`,
        [QUICK_START_CLIENT_ID, ACTOR_ID, QUICK_START_ACTOR_ID],
      )
      await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [QUICK_START_CLIENT_ID, ACTOR_ID, QUICK_START_ACTOR_ID])
      try {
        const first = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.trainer))
        expect(first.id).toMatch(/^[0-9a-f-]{36}$/)
        expect(first.resumed).toBe(false)
        const replay = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.trainer))
        expect(replay).toEqual({ id: first.id, resumed: true })
        const resumed = await withActorTransaction(runtimePool, QUICK_START_ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, null, QUICK_START_OPERATION_IDS.client))
        expect(resumed).toEqual({ id: first.id, resumed: true })
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.second)))
          .rejects.toMatchObject({ failure: 'forbidden' })
        await ownerPool.query(
          'insert into public.client_trainers (client_id, trainer_id) values ($1, $2)',
          [QUICK_START_CLIENT_ID, OUTSIDE_TRAINER_ID],
        )
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.second)))
          .rejects.toMatchObject({ failure: 'forbidden' })
        const otherTrainerView = await withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          client.query<{ id: string }>('select id from public.workouts where id = $1', [first.id]))
        expect(otherTrainerView).toEqual([])
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          finishLiveWorkout(client, first.id, 1, QUICK_START_OPERATION_IDS.finish)))
          .rejects.toMatchObject({ failure: 'invalid' })
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => cancelEmptyLiveWorkout(client, first.id, 1))
        const second = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.second))
        expect(second.resumed).toBe(false)
        expect(second.id).not.toBe(first.id)
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => cancelEmptyLiveWorkout(client, second.id, 1))
        const clientStarted = await withActorTransaction(runtimePool, QUICK_START_ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, null, QUICK_START_OPERATION_IDS.clientSecond, 'with_trainer'))
        expect((await ownerPool.query<{training_format:string}>('select training_format from public.workouts where id=$1',[clientStarted.id])).rows[0]?.training_format).toBe('self')
        const connectedTrainerView = await withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          client.query<{ id: string }>('select id from public.workouts where id = $1', [clientStarted.id]))
        expect(connectedTrainerView).toEqual([])
        const trainerResumed = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.trainerSecond))
        expect(trainerResumed).toEqual({ id: clientStarted.id, resumed: true })
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
          quickStartLiveWorkout(client, QUICK_START_CLIENT_ID, QUICK_START_OPERATION_IDS.second))).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          finishLiveWorkout(client, clientStarted.id, 1, QUICK_START_OPERATION_IDS.finish)))
          .rejects.toMatchObject({ failure: 'invalid' })
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          cancelEmptyLiveWorkout(client, clientStarted.id, 1)))
          .resolves.toBe(2)
      } finally {
        await ownerPool.query('delete from public.workouts where client_id = $1', [QUICK_START_CLIENT_ID])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id = $1', [QUICK_START_CLIENT_ID])
        await ownerPool.query('delete from public.clients where id = $1', [QUICK_START_CLIENT_ID])
        await ownerPool.query('delete from public.profiles where id = $1', [QUICK_START_ACTOR_ID])
      }
    })

    it('unconfirms Live facts for either permitted role with safe replay, versions and active-only access', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      const runtime = runtimePool
      await ownerPool.query("update public.workouts set status='planned',completed_at=null where client_id=$1 and status='in_progress'", [CLIENT_ID])
      await ownerPool.query("update public.workouts set status='in_progress',completed_at=null,started_at=now(),version=2 where id=$1", [ROOT_WORKOUT_ID])
      const operation = randomUUID()
      const operationIds = [operation]
      try {
        await ownerPool.query(`update public.workout_sets set confirmed_at=now(),timer_confirmed=true,
          fact_weight_kg=25,fact_reps=10,fact_duration_sec=45,fact_distance_km=1.2,fact_rpe=6,
          fact_duration_source='entered',fact_distance_source='entered',fact_rpe_source='entered',version=7 where id=$1`, [ROOT_WORKOUT_SET_ID])
        const run = (actor: string, version: number, id = randomUUID()) => {
          operationIds.push(id)
          return withActorTransaction(runtime, actor, client => unconfirmLiveSet(client, ROOT_WORKOUT_SET_ID, version, id))
        }
        await expect(run(OUTSIDE_TRAINER_ID, 7)).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(run(OTHER_ACTOR_ID, 6)).rejects.toMatchObject({ failure: 'conflict' })
        await expect(run(OTHER_ACTOR_ID, 7, operation)).resolves.toEqual({ version: 8, replayed: false })
        await expect(run(OTHER_ACTOR_ID, 7, operation)).resolves.toEqual({ version: 8, replayed: true })
        await expect(run(OTHER_ACTOR_ID, 8, operation)).rejects.toMatchObject({ failure: 'invalid' })
        const read = await ownerPool.query(`select confirmed_at,timer_confirmed,fact_weight_kg,fact_reps,
          fact_duration_sec,fact_distance_km,fact_rpe,fact_duration_source,version
          from public.workout_sets where id=$1`, [ROOT_WORKOUT_SET_ID])
        expect(read.rows[0]).toMatchObject({ confirmed_at: null,timer_confirmed: false,
          fact_weight_kg: '25.00',fact_reps: 10,fact_duration_sec: 45,fact_distance_km: '1.20000',fact_rpe: '6.0',
          fact_duration_source: 'entered',version: '8' })
        const confirmOperation = randomUUID()
        operationIds.push(confirmOperation)
        const confirmed = await withActorTransaction(runtime, ACTOR_ID, client => confirmLiveSet(client, ROOT_WORKOUT_SET_ID, 8, confirmOperation))
        await expect(run(ACTOR_ID, confirmed.version)).resolves.toEqual({ version: 10, replayed: false })
        await ownerPool.query("update public.workouts set status='done',completed_at=now() where id=$1", [ROOT_WORKOUT_ID])
        await expect(run(OTHER_ACTOR_ID, 10)).rejects.toMatchObject({ failure: 'conflict' })
        await expect(run(OTHER_ACTOR_ID, 7, operation)).rejects.toMatchObject({ failure: 'conflict' })
      } finally {
        await ownerPool.query('delete from app_private.live_workout_operations where operation_id = any($1::uuid[])', [operationIds])
        await ownerPool.query("update public.workouts set status='planned',started_at=null,completed_at=null,version=1 where id=$1", [ROOT_WORKOUT_ID])
        await ownerPool.query(`update public.workout_sets set confirmed_at=null,timer_confirmed=false,
          fact_weight_kg=null,fact_reps=null,fact_duration_sec=null,fact_distance_km=null,fact_rpe=null,
          fact_duration_source='unknown',fact_distance_source='unknown',fact_rpe_source='unknown',version=1 where id=$1`, [ROOT_WORKOUT_SET_ID])
      }
    })

    it('runs the idempotent live core lifecycle with conflicts and actor attribution', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      await ownerPool.query(
        `
          delete from app_private.live_workout_operations
          where actor_id in ($1, $2)
            and operation_id = any($3::uuid[])
        `,
        [OTHER_ACTOR_ID, OUTSIDE_TRAINER_ID, Object.values(LIVE_OPERATION_IDS)],
      )
      await ownerPool.query(
        `
          update public.workouts
          set
            status = 'planned',
            started_at = null,
            started_by = null,
            completed_at = null,
            completed_by = null,
            updated_by = null,
            version = 1
          where client_id = $1 and status = 'in_progress'
        `,
        [CLIENT_ID],
      )
      await ownerPool.query(
        `
          update public.workouts
          set
            status = 'planned',
            started_at = null,
            started_by = null,
            completed_at = null,
            completed_by = null,
            updated_by = null,
            version = 1
          where id in ($1, $2)
        `,
        [ROOT_WORKOUT_ID, MEMBER_WORKOUT_ID],
      )
      await ownerPool.query(
        `
          update public.workout_sets
          set
            fact_weight_kg = null,
            fact_reps = null,
            fact_duration_min = null,
            fact_duration_sec = null,
            fact_distance_km = null,
            fact_rpe = null,
            confirmed_at = null,
            updated_by = null,
            version = 1
          where id = $1
        `,
        [ROOT_WORKOUT_SET_ID],
      )

      try {
        const started = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            1,
            LIVE_OPERATION_IDS.start,
          ),
        )
        expect(started).toEqual({ version: 2, replayed: false })

        const startedActors = await ownerPool.query<WorkoutExecutionAuditRow>(
          'select started_by, completed_by from public.workouts where id = $1',
          [ROOT_WORKOUT_ID],
        )
        expect(startedActors.rows).toEqual([{
          started_by: OTHER_ACTOR_ID,
          completed_by: null,
        }])

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            1,
            LIVE_OPERATION_IDS.start,
          ),
        )).resolves.toEqual({ version: 2, replayed: true })

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            2,
            LIVE_OPERATION_IDS.start,
          ),
        )).rejects.toMatchObject({ failure: 'invalid' })

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            MEMBER_WORKOUT_ID,
            1,
            LIVE_OPERATION_IDS.startOther,
          ),
        )).rejects.toMatchObject({ failure: 'active' })

        await expect(withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          (client) => startLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            2,
            LIVE_OPERATION_IDS.outside,
          ),
        )).rejects.toMatchObject({ failure: 'forbidden' })

        const draft = {
          weightKg: null,
          reps: null,
          durationMin: null,
          durationSec: 1_650,
          distanceKm: 5.25001,
          rpe: 7.5,
          metricSources: { duration: 'entered' as const, distance: 'entered' as const, rpe: 'entered' as const },
        }
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => saveLiveSetDraft(
            client,
            ROOT_WORKOUT_SET_ID,
            draft,
            1,
            LIVE_OPERATION_IDS.save,
          ),
        )).resolves.toEqual({ version: 2, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => saveLiveSetDraft(
            client,
            ROOT_WORKOUT_SET_ID,
            draft,
            1,
            LIVE_OPERATION_IDS.save,
          ),
        )).resolves.toEqual({ version: 2, replayed: true })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => saveLiveSetDraft(
            client,
            ROOT_WORKOUT_SET_ID,
            { ...draft, distanceKm: 6 },
            1,
            LIVE_OPERATION_IDS.staleSave,
          ),
        )).rejects.toMatchObject({ failure: 'conflict' })

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => confirmLiveSet(
            client,
            ROOT_WORKOUT_SET_ID,
            2,
            LIVE_OPERATION_IDS.confirm,
          ),
        )).resolves.toEqual({ version: 3, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => confirmLiveSet(
            client,
            ROOT_WORKOUT_SET_ID,
            2,
            LIVE_OPERATION_IDS.confirm,
          ),
        )).resolves.toEqual({ version: 3, replayed: true })

        const setRows = await ownerPool.query<LiveSetAuditRow>(
          `
            select
              confirmed_at, fact_distance_km, fact_duration_sec, fact_rpe,
              fact_duration_source, fact_distance_source, fact_rpe_source,
              updated_by, version
            from public.workout_sets
            where id = $1
          `,
          [ROOT_WORKOUT_SET_ID],
        )
        expect(setRows.rows).toMatchObject([{
          fact_distance_km: '5.25001',
          fact_duration_sec: 1650,
          fact_rpe: '7.5',
          fact_duration_source: 'entered',
          fact_distance_source: 'entered',
          fact_rpe_source: 'entered',
          updated_by: OTHER_ACTOR_ID,
          version: '3',
        }])
        expect(setRows.rows[0]?.confirmed_at).toBeInstanceOf(Date)

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => finishLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            2,
            LIVE_OPERATION_IDS.finish,
          ),
        )).resolves.toEqual({ version: 3, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => finishLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            2,
            LIVE_OPERATION_IDS.finish,
          ),
        )).resolves.toEqual({ version: 3, replayed: true })

        const completed = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          readAccessibleTrainingData,
        )
        expect(completed.workouts.find(
          (workout) => workout.id === ROOT_WORKOUT_ID,
        )).toMatchObject({
          status: 'done',
          startedBy: OTHER_ACTOR_ID,
          completedBy: OTHER_ACTOR_ID,
          version: 3,
          exercises: [{
            sets: [{
              fact: { durationSec: 1650, distanceKm: 5.25001, rpe: 7.5 },
              version: 3,
            }],
          }],
        })

        const completedActors = await ownerPool.query<WorkoutExecutionAuditRow>(
          'select started_by, completed_by from public.workouts where id = $1',
          [ROOT_WORKOUT_ID],
        )
        expect(completedActors.rows).toEqual([{
          started_by: OTHER_ACTOR_ID,
          completed_by: OTHER_ACTOR_ID,
        }])

        const operationRows = await ownerPool.query<LiveOperationAuditRow>(
          `
            select
              count(*)::integer as count,
              bool_and(request_sha256 ~ '^[0-9a-f]{64}$') as hashes_valid
            from app_private.live_workout_operations
            where actor_id = $1 and result_version is not null
          `,
          [OTHER_ACTOR_ID],
        )
        expect(operationRows.rows).toEqual([{ count: 4, hashes_valid: true }])

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => client.query(
            'select operation_id from app_private.live_workout_operations',
          ),
        )).rejects.toMatchObject({ code: '42501' })
      } finally {
        await ownerPool.query(
          `
            delete from app_private.live_workout_operations
            where actor_id in ($1, $2)
              and operation_id = any($3::uuid[])
          `,
          [OTHER_ACTOR_ID, OUTSIDE_TRAINER_ID, Object.values(LIVE_OPERATION_IDS)],
        )
        await ownerPool.query(
          `
            update public.workouts
            set
              status = 'planned',
              started_at = null,
              started_by = null,
              completed_at = null,
              completed_by = null,
              updated_by = null,
              version = 1
            where id in ($1, $2)
          `,
          [ROOT_WORKOUT_ID, MEMBER_WORKOUT_ID],
        )
        await ownerPool.query(
          `
            update public.workout_sets
            set
              fact_weight_kg = null,
              fact_reps = null,
              fact_duration_min = null,
              fact_duration_sec = null,
              fact_distance_km = null,
              fact_rpe = null,
              confirmed_at = null,
              updated_by = null,
              version = 1
            where id = $1
          `,
          [ROOT_WORKOUT_SET_ID],
        )
      }
    })

    it('applies idempotent live structural edits through the workout root', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const operationIds = Object.values(LIVE_STRUCTURE_OPERATION_IDS)
      await ownerPool.query(
        `
          delete from app_private.live_workout_operations
          where actor_id = any($1::uuid[])
            and operation_id = any($2::uuid[])
        `,
        [[ACTOR_ID, OTHER_ACTOR_ID, OUTSIDE_TRAINER_ID], operationIds],
      )
      await ownerPool.query(
        `
          delete from public.workout_exercises
          where workout_id = $1 and id <> $2
        `,
        [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID],
      )
      await ownerPool.query(
        `
          update public.workout_exercises
          set
            position = 0,
            exercise_source = 'system',
            exercise_ref = 'running',
            custom_exercise_id = null,
            exercise_name = 'Бег',
            muscle_group = 'cardio',
            input_kind = 'distance',
            trainer_comment = null,
            updated_by = null
          where id = $1
        `,
        [ROOT_WORKOUT_EXERCISE_ID],
      )
      await ownerPool.query(
        `
          delete from public.workout_sets
          where workout_exercise_id = $1 and id <> $2
        `,
        [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID],
      )
      await ownerPool.query(
        `
          update public.workout_sets
          set
            position = 0,
            plan_weight_kg = null,
            plan_reps = null,
            plan_duration_min = null,
            plan_duration_sec = 1800,
            plan_distance_km = 5,
            plan_rpe = 7,
            fact_weight_kg = null,
            fact_reps = null,
            fact_duration_min = null,
            fact_duration_sec = null,
            fact_distance_km = null,
            fact_rpe = null,
            confirmed_at = null,
            updated_by = null,
            version = 1
          where id = $1
        `,
        [ROOT_WORKOUT_SET_ID],
      )
      await ownerPool.query(
        `
          update public.workouts
          set
            status = 'planned',
            started_at = null,
            completed_at = null,
            updated_by = null,
            version = 1
          where id = $1
        `,
        [ROOT_WORKOUT_ID],
      )

      let appendedExerciseId: string | undefined
      try {
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => startLiveWorkout(
            client,
            ROOT_WORKOUT_ID,
            1,
            LIVE_STRUCTURE_OPERATION_IDS.start,
          ),
        )).resolves.toEqual({ version: 2, replayed: false })

        const exercise = {
          source: 'system' as const,
          ref: 'push-up',
          customExerciseId: null,
          name: 'Отжимания',
          muscleGroup: 'chest' as const,
          inputKind: 'reps' as const,
        }
        const appendedExercise = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => appendLiveExercise(
            client,
            ROOT_WORKOUT_ID,
            exercise,
            2,
            LIVE_STRUCTURE_OPERATION_IDS.appendExercise,
          ),
        )
        appendedExerciseId = appendedExercise.resourceId
        expect(appendedExercise).toMatchObject({ version: 3, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => appendLiveExercise(
            client,
            ROOT_WORKOUT_ID,
            exercise,
            2,
            LIVE_STRUCTURE_OPERATION_IDS.appendExercise,
          ),
        )).resolves.toEqual({ ...appendedExercise, replayed: true })

        const appendedSet = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => appendLiveSet(
            client,
            ROOT_WORKOUT_EXERCISE_ID,
            3,
            LIVE_STRUCTURE_OPERATION_IDS.appendSet,
          ),
        )
        expect(appendedSet).toMatchObject({ version: 4, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => removeLiveSet(
            client,
            appendedSet.resourceId,
            4,
            LIVE_STRUCTURE_OPERATION_IDS.removeSet,
          ),
        )).resolves.toEqual({
          resourceId: appendedSet.resourceId,
          version: 5,
          replayed: false,
        })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => removeLiveSet(
            client,
            appendedSet.resourceId,
            4,
            LIVE_STRUCTURE_OPERATION_IDS.removeSet,
          ),
        )).resolves.toEqual({
          resourceId: appendedSet.resourceId,
          version: 5,
          replayed: true,
        })

        const replacement = {
          source: 'system' as const,
          ref: 'deadlift',
          customExerciseId: null,
          name: 'Становая тяга',
          muscleGroup: 'back' as const,
          inputKind: 'strength' as const,
        }
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => replaceLiveExercise(
            client,
            ROOT_WORKOUT_ID,
            ROOT_WORKOUT_EXERCISE_ID,
            replacement,
            5,
            LIVE_STRUCTURE_OPERATION_IDS.replace,
          ),
        )).resolves.toEqual({
          resourceId: ROOT_WORKOUT_EXERCISE_ID,
          version: 6,
          replayed: false,
        })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => setLiveExerciseComment(
            client,
            ROOT_WORKOUT_EXERCISE_ID,
            'Клиент не меняет комментарий тренера',
            6,
            LIVE_STRUCTURE_OPERATION_IDS.clientComment,
          ),
        )).resolves.toEqual({ resourceId: ROOT_WORKOUT_EXERCISE_ID, version: 7, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setLiveExerciseComment(
            client,
            ROOT_WORKOUT_EXERCISE_ID,
            'Держи спину прямо',
            7,
            LIVE_STRUCTURE_OPERATION_IDS.comment,
          ),
        )).resolves.toEqual({
          resourceId: ROOT_WORKOUT_EXERCISE_ID,
          version: 8,
          replayed: false,
        })

        const noteRows = await ownerPool.query<{ client_note: string; trainer_comment: string }>(
          'select client_note, trainer_comment from public.workout_exercises where id = $1', [ROOT_WORKOUT_EXERCISE_ID],
        )
        expect(noteRows.rows[0]).toEqual({ client_note: 'Клиент не меняет комментарий тренера', trainer_comment: 'Держи спину прямо' })

        const appendedBlockRows = await ownerPool.query<{ block_id: string }>(
          'select block_id from public.workout_exercises where id = $1',
          [appendedExerciseId],
        )
        const appendedBlockId = appendedBlockRows.rows[0]?.block_id
        if (appendedBlockId === undefined) {
          throw new Error('Appended Live exercise block was not created')
        }
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => reorderLiveBlock(
            client,
            ROOT_WORKOUT_ID,
            appendedBlockId,
            -1,
            8,
            LIVE_STRUCTURE_OPERATION_IDS.reorder,
          ),
        )).resolves.toEqual({
          resourceId: appendedBlockId,
          version: 9,
          replayed: false,
        })
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => reorderLiveBlock(
            client,
            ROOT_WORKOUT_ID,
            appendedBlockId,
            -1,
            8,
            LIVE_STRUCTURE_OPERATION_IDS.reorder,
          ),
        )).resolves.toEqual({
          resourceId: appendedBlockId,
          version: 9,
          replayed: true,
        })

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setLiveExerciseComment(
            client,
            ROOT_WORKOUT_EXERCISE_ID,
            'Устаревшая правка',
            7,
            LIVE_STRUCTURE_OPERATION_IDS.staleComment,
          ),
        )).rejects.toMatchObject({ failure: 'conflict' })
        await ownerPool.query(
          `
            update public.workout_sets
            set confirmed_at = now()
            where id = $1
          `,
          [ROOT_WORKOUT_SET_ID],
        )
        const startedReplacement = {
          source: 'system' as const,
          ref: 'squat',
          customExerciseId: null,
          name: 'Присед',
          muscleGroup: 'legs' as const,
          inputKind: 'strength' as const,
        }
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => replaceLiveExercise(
            client,
            ROOT_WORKOUT_ID,
            ROOT_WORKOUT_EXERCISE_ID,
            startedReplacement,
            9,
            LIVE_STRUCTURE_OPERATION_IDS.replaceStarted,
          ),
        )).resolves.toEqual({ resourceId: ROOT_WORKOUT_EXERCISE_ID, version: 10, replayed: false })
        await expect(withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          (client) => appendLiveSet(
            client,
            ROOT_WORKOUT_EXERCISE_ID,
            10,
            LIVE_STRUCTURE_OPERATION_IDS.outside,
          ),
        )).rejects.toMatchObject({ failure: 'forbidden' })
        const appendedSetRows = await ownerPool.query<{ id: string }>(
          `
            select id
            from public.workout_sets
            where workout_exercise_id = $1
          `,
          [appendedExerciseId],
        )
        const onlyAppendedSetId = appendedSetRows.rows[0]?.id
        if (onlyAppendedSetId === undefined) {
          throw new Error('Appended Live exercise set was not created')
        }
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => removeLiveSet(
            client,
            onlyAppendedSetId,
            10,
            LIVE_STRUCTURE_OPERATION_IDS.lastSet,
          ),
        )).rejects.toMatchObject({ failure: 'invalid' })

        const structureRows = await ownerPool.query<LiveStructureAuditRow>(
          `
            select
              exercise_name, input_kind, position, trainer_comment, updated_by
            from public.workout_exercises
            where workout_id = $1
            order by position
          `,
          [ROOT_WORKOUT_ID],
        )
        expect(structureRows.rows).toEqual([
          {
            exercise_name: 'Отжимания',
            input_kind: 'reps',
            position: 0,
            trainer_comment: null,
            updated_by: OTHER_ACTOR_ID,
          },
          {
            exercise_name: 'Становая тяга',
            input_kind: 'strength',
            position: 1,
            trainer_comment: 'Держи спину прямо',
            updated_by: OTHER_ACTOR_ID,
          },
          {
            exercise_name: 'Присед',
            input_kind: 'strength',
            position: 2,
            trainer_comment: null,
            updated_by: OTHER_ACTOR_ID,
          },
        ])
        const rootSetRows = await ownerPool.query<LiveSetAuditRow>(
          `
            select
              confirmed_at, fact_distance_km, fact_duration_sec, fact_rpe,
              updated_by, version
            from public.workout_sets
            where workout_exercise_id = $1
          `,
          [ROOT_WORKOUT_EXERCISE_ID],
        )
        expect(rootSetRows.rows).toEqual([{
          confirmed_at: null,
          fact_distance_km: null,
          fact_duration_sec: null,
          fact_rpe: null,
          updated_by: OTHER_ACTOR_ID,
          version: '1',
        }])

        const receiptRows = await ownerPool.query<LiveStructureReceiptRow>(
          `
            select
              count(*)::integer as count,
              bool_and(result_resource_id is not null) as resource_ids_present
            from app_private.live_workout_operations
            where actor_id = any($1::uuid[])
              and operation_id = any($2::uuid[])
              and result_version is not null
              and action <> 'start'
          `,
          [[ACTOR_ID, OTHER_ACTOR_ID], operationIds],
        )
        expect(receiptRows.rows).toEqual([{
          count: 8,
          resource_ids_present: true,
        }])
        const deleteOperation = 'd6740000-0000-4000-8000-000000000001'
        const removalId = appendedExerciseId
        if (removalId === undefined) throw new Error('Live exercise fixture is missing')
        await ownerPool.query(
          `update public.workouts set status='done',completed_at=now() where id=$1`,
          [ROOT_WORKOUT_ID],
        )
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID,
          (client) => removeLiveExercise(client, ROOT_WORKOUT_ID, removalId, 9, deleteOperation),
        )).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID,
          (client) => removeLiveExercise(client, ROOT_WORKOUT_ID, removalId, 8, deleteOperation),
        )).rejects.toMatchObject({ failure: 'conflict' })
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID,
          (client) => removeLiveExercise(client, ROOT_WORKOUT_ID, removalId, 10, deleteOperation),
        )).resolves.toEqual({ resourceId: appendedExerciseId, version: 11, replayed: false })
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID,
          (client) => removeLiveExercise(client, ROOT_WORKOUT_ID, removalId, 10, deleteOperation),
        )).resolves.toEqual({ resourceId: appendedExerciseId, version: 11, replayed: true })
        const remaining = await ownerPool.query<{ exercise_name: string }>(
          'select exercise_name from public.workout_exercises where workout_id=$1 order by position', [ROOT_WORKOUT_ID],
        )
        expect(remaining.rows).toEqual([{ exercise_name: 'Становая тяга' }, { exercise_name: 'Присед' }])
        await ownerPool.query('delete from app_private.live_workout_operations where operation_id=$1', [deleteOperation])
      } finally {
        await ownerPool.query(
          `
            delete from app_private.live_workout_operations
            where actor_id = any($1::uuid[])
              and operation_id = any($2::uuid[])
          `,
          [[ACTOR_ID, OTHER_ACTOR_ID, OUTSIDE_TRAINER_ID], operationIds],
        )
        await ownerPool.query(
          `
            delete from public.workout_exercises
            where workout_id = $1 and id <> $2
          `,
          [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID],
        )
        await ownerPool.query(
          `
            update public.workout_exercises
            set
              position = 0,
              exercise_source = 'system',
              exercise_ref = 'running',
              custom_exercise_id = null,
              exercise_name = 'Бег',
              muscle_group = 'cardio',
              input_kind = 'distance',
              trainer_comment = null,
              updated_by = null
            where id = $1
          `,
          [ROOT_WORKOUT_EXERCISE_ID],
        )
        await ownerPool.query(
          `
            delete from public.workout_sets
            where workout_exercise_id = $1 and id <> $2
          `,
          [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID],
        )
        await ownerPool.query(
          `
            update public.workout_sets
            set
              position = 0,
              plan_weight_kg = null,
              plan_reps = null,
              plan_duration_min = null,
              plan_duration_sec = 1800,
              plan_distance_km = 5,
              plan_rpe = 7,
              fact_weight_kg = null,
              fact_reps = null,
              fact_duration_min = null,
              fact_duration_sec = null,
              fact_distance_km = null,
              fact_rpe = null,
              confirmed_at = null,
              updated_by = null,
              version = 1
            where id = $1
          `,
          [ROOT_WORKOUT_SET_ID],
        )
        await ownerPool.query(
          `
            update public.workouts
            set
              status = 'planned',
              started_at = null,
              completed_at = null,
              updated_by = null,
              version = 1
            where id = $1
          `,
          [ROOT_WORKOUT_ID],
        )
      }
    })

    it('groups unfinished adjacent Live exercises without changing recorded sets', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const operationIds = [
        'a6945b50-5eb0-4ee4-99d1-39534eb1c001',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c002',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c003',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c004',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c005',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c006',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c007',
      ]
      const rootBlock = await ownerPool.query<{ block_id: string }>(
        'select block_id from public.workout_exercises where id=$1', [ROOT_WORKOUT_EXERCISE_ID],
      )
      const blockId = rootBlock.rows[0]?.block_id
      if (!blockId) throw new Error('Root Live block is missing')
      try {
        await ownerPool.query('delete from public.workout_exercises where workout_id=$1 and id<>$2',
          [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query('delete from public.workout_sets where workout_exercise_id=$1 and id<>$2',
          [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID])
        await ownerPool.query(`insert into public.workout_sets
          (id,workout_exercise_id,trainer_id,client_id,position,plan_duration_sec)
          values ($1,$2,$3,$4,0,1800) on conflict (id) do nothing`,
          [ROOT_WORKOUT_SET_ID, ROOT_WORKOUT_EXERCISE_ID, ACTOR_ID, CLIENT_ID])
        await ownerPool.query('update public.workout_sets set confirmed_at=null where id=$1', [ROOT_WORKOUT_SET_ID])
        await ownerPool.query(`update public.workout_exercises set position=0,block_type='single',
          block_preset='set',block_rounds=1,rest_between_exercises_sec=0,
          rest_between_rounds_sec=90 where id=$1`, [ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query("update public.workouts set status='planned',started_at=null,version=1 where id=$1", [ROOT_WORKOUT_ID])
        await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => startLiveWorkout(client, ROOT_WORKOUT_ID, 1, operationIds[0]!))
        const snapshot = { source: 'system' as const, ref: 'push-up', customExerciseId: null,
          name: 'Отжимания', muscleGroup: 'chest' as const, inputKind: 'reps' as const }
        const appended = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveExercise(client, ROOT_WORKOUT_ID, snapshot, 2, operationIds[1]!))
        await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveSet(client, ROOT_WORKOUT_EXERCISE_ID, 3, operationIds[2]!))
        const merged = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => mergeLiveBlockWithNext(client, ROOT_WORKOUT_ID, blockId, 'circuit', 4, operationIds[3]!))
        expect(merged).toEqual({ resourceId: blockId, version: 5, replayed: false })
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => mergeLiveBlockWithNext(client, ROOT_WORKOUT_ID, blockId, 'circuit', 4, operationIds[3]!),
        )).resolves.toEqual({ ...merged, replayed: true })
        const grouped = await ownerPool.query<{ block_id: string; block_type: string; block_preset: string; block_rounds: number; rest_between_exercises_sec: number; rest_between_rounds_sec: number; set_count: string }>(`
          select exercise.block_id, exercise.block_type, exercise.block_preset,
            exercise.block_rounds, exercise.rest_between_exercises_sec,
            exercise.rest_between_rounds_sec, count(workout_set.id)::text as set_count
          from public.workout_exercises exercise
          join public.workout_sets workout_set on workout_set.workout_exercise_id=exercise.id
          where exercise.workout_id=$1
          group by exercise.id order by exercise.position`, [ROOT_WORKOUT_ID])
        expect(grouped.rows).toHaveLength(2)
        for (const row of grouped.rows) expect(row).toMatchObject({
          block_id: blockId, block_type: 'group', block_preset: 'circuit',
          block_rounds: 2, rest_between_exercises_sec: 15,
          rest_between_rounds_sec: 60, set_count: '2',
        })
        const originalSet = await ownerPool.query<{ confirmed_at: string | null }>(
          'select confirmed_at from public.workout_sets where id=$1', [ROOT_WORKOUT_SET_ID])
        expect(originalSet.rows[0]?.confirmed_at).toBeNull()
        await ownerPool.query(`update public.workout_exercises
          set rest_between_exercises_sec=23,rest_between_rounds_sec=77
          where workout_id=$1 and block_id=$2`, [ROOT_WORKOUT_ID, blockId])
        const third = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveExercise(client, ROOT_WORKOUT_ID, snapshot, 5, operationIds[4]!))
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => mergeLiveBlockWithNext(client, ROOT_WORKOUT_ID, blockId, 'circuit', 6, operationIds[5]!),
        )).resolves.toMatchObject({ resourceId: blockId, version: 7 })
        const extended = await ownerPool.query<{ block_id: string; rest_between_exercises_sec: number; rest_between_rounds_sec: number }>(
          'select block_id,rest_between_exercises_sec,rest_between_rounds_sec from public.workout_exercises where id=$1',
          [third.resourceId])
        expect(extended.rows[0]).toEqual({ block_id: blockId,
          rest_between_exercises_sec: 23, rest_between_rounds_sec: 77 })
        await ownerPool.query('update public.workout_sets set confirmed_at=now() where id=$1', [ROOT_WORKOUT_SET_ID])
        const fourth = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveExercise(client, ROOT_WORKOUT_ID, snapshot, 7, operationIds[6]!))
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => mergeLiveBlockWithNext(client, ROOT_WORKOUT_ID, blockId, 'circuit', 8,
            'a6945b50-5eb0-4ee4-99d1-39534eb1c008'),
        )).rejects.toMatchObject({ failure: 'invalid' })
        const unaffected = await ownerPool.query<{ block_id: string }>(
          'select block_id from public.workout_exercises where id=$1', [fourth.resourceId])
        expect(unaffected.rows[0]?.block_id).not.toBe(blockId)
        expect(appended.resourceId).not.toBe(ROOT_WORKOUT_EXERCISE_ID)
      } finally {
        await ownerPool.query('delete from app_private.live_workout_operations where operation_id=any($1::uuid[])', [operationIds])
        await ownerPool.query('delete from public.workout_exercises where workout_id=$1 and id<>$2', [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query('delete from public.workout_sets where workout_exercise_id=$1 and id<>$2', [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID])
        await ownerPool.query("update public.workout_sets set confirmed_at=null where id=$1", [ROOT_WORKOUT_SET_ID])
        await ownerPool.query("update public.workout_exercises set block_id=$2,block_type='single',block_preset='set',block_rounds=1,rest_between_exercises_sec=0,rest_between_rounds_sec=90 where id=$1", [ROOT_WORKOUT_EXERCISE_ID, blockId])
        await ownerPool.query("update public.workouts set status='planned',started_at=null,version=1 where id=$1", [ROOT_WORKOUT_ID])
      }
    })

    it('atomically adds one set per superset exercise, replays retries, and protects completed rounds', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
      const operationIds = [
        'a6945b50-5eb0-4ee4-99d1-39534eb1c101',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c102',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c103',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c104',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c105',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c106',
        'a6945b50-5eb0-4ee4-99d1-39534eb1c107',
      ]
      const blockId = (await ownerPool.query<{ block_id: string }>(
        'select block_id from public.workout_exercises where id=$1', [ROOT_WORKOUT_EXERCISE_ID],
      )).rows[0]?.block_id
      if (!blockId) throw new Error('Root Live block is missing')
      try {
        await ownerPool.query('delete from public.workout_exercises where workout_id=$1 and id<>$2',
          [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query('delete from public.workout_sets where workout_exercise_id=$1 and id<>$2',
          [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID])
        await ownerPool.query('update public.workout_sets set confirmed_at=null,fact_reps=null,plan_reps=12 where id=$1',
          [ROOT_WORKOUT_SET_ID])
        await ownerPool.query("update public.workout_exercises set position=0,block_type='single',block_preset='set',block_rounds=1 where id=$1",
          [ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query("update public.workouts set status='planned',started_at=null,version=1 where id=$1", [ROOT_WORKOUT_ID])
        await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => startLiveWorkout(client, ROOT_WORKOUT_ID, 1, operationIds[0]!))
        const second = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveExercise(client, ROOT_WORKOUT_ID,
            { source: 'system', ref: 'push-up', customExerciseId: null,
              name: 'Отжимания', muscleGroup: 'chest', inputKind: 'reps' },
            2, operationIds[1]!))
        await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => mergeLiveBlockWithNext(client, ROOT_WORKOUT_ID, blockId, 'set', 3, operationIds[2]!))
        const added = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveRound(client, ROOT_WORKOUT_ID, blockId, 4, operationIds[3]!))
        expect(added).toEqual({ resourceId: blockId, version: 5, replayed: false })
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => appendLiveRound(client, ROOT_WORKOUT_ID, blockId, 4, operationIds[3]!),
        )).resolves.toEqual({ ...added, replayed: true })
        const rounds = await ownerPool.query<{ exercise_id: string; position: number; plan_reps: number | null }>(`
          select exercise.id as exercise_id, workout_set.position, workout_set.plan_reps
          from public.workout_exercises exercise
          join public.workout_sets workout_set on workout_set.workout_exercise_id=exercise.id
          where exercise.workout_id=$1 and exercise.block_id=$2
          order by exercise.position, workout_set.position`, [ROOT_WORKOUT_ID, blockId])
        expect(rounds.rows).toHaveLength(4)
        expect(rounds.rows.filter((row) => row.position === 1)).toHaveLength(2)
        expect(rounds.rows.find((row) => row.exercise_id === ROOT_WORKOUT_EXERCISE_ID && row.position === 1)?.plan_reps).toBe(12)
        await ownerPool.query(`update public.workout_sets set confirmed_at=now()
          where workout_exercise_id=$1 and position=1`, [second.resourceId])
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => removeLastLiveRound(client, ROOT_WORKOUT_ID, blockId, 1, 5, operationIds[4]!),
        )).rejects.toMatchObject({ failure: 'invalid' })
        expect((await ownerPool.query<{ version: string }>('select version::text as version from public.workouts where id=$1',
          [ROOT_WORKOUT_ID])).rows[0]?.version).toBe('5')
        await ownerPool.query(`update public.workout_sets set confirmed_at=null
          where workout_exercise_id=$1 and position=1`, [second.resourceId])
        const removed = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => removeLastLiveRound(client, ROOT_WORKOUT_ID, blockId, 1, 5, operationIds[4]!))
        expect(removed).toEqual({ resourceId: blockId, version: 6, replayed: false })
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => removeLastLiveRound(client, ROOT_WORKOUT_ID, blockId, 1, 5, operationIds[4]!),
        )).resolves.toEqual({ ...removed, replayed: true })
        expect((await ownerPool.query<{ count: string }>(`
          select count(*)::text as count from public.workout_sets workout_set
          join public.workout_exercises exercise on exercise.id=workout_set.workout_exercise_id
          where exercise.workout_id=$1 and exercise.block_id=$2 and workout_set.position=1`,
          [ROOT_WORKOUT_ID, blockId])).rows[0]?.count).toBe('0')
        await ownerPool.query('update public.workout_sets set fact_reps=11,confirmed_at=now() where id=$1', [ROOT_WORKOUT_SET_ID])
        await ownerPool.query('update public.workout_exercises set rest_between_sets_sec=55 where id=$1', [ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query('update public.workout_exercises set rest_between_sets_sec=70 where id=$1', [second.resourceId])
        const before = await ownerPool.query<{ id: string; workout_exercise_id: string; position: number; fact_reps: number | null; confirmed_at: Date | null }>(`
          select workout_set.id,workout_set.workout_exercise_id,workout_set.position,
            workout_set.fact_reps,workout_set.confirmed_at
          from public.workout_sets workout_set
          join public.workout_exercises exercise on exercise.id=workout_set.workout_exercise_id
          where exercise.workout_id=$1 order by workout_set.id`, [ROOT_WORKOUT_ID])
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID,
          (client) => splitLiveSuperset(client, ROOT_WORKOUT_ID, blockId, 6, operationIds[6]!),
        )).rejects.toMatchObject({ failure: 'forbidden' })
        const split = await withActorTransaction(runtimePool, ACTOR_ID,
          (client) => splitLiveSuperset(client, ROOT_WORKOUT_ID, blockId, 6, operationIds[5]!))
        expect(split).toEqual({ resourceId: blockId, version: 7, replayed: false })
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          (client) => splitLiveSuperset(client, ROOT_WORKOUT_ID, blockId, 6, operationIds[5]!),
        )).resolves.toEqual({ ...split, replayed: true })
        const after = await ownerPool.query<{ id: string; workout_exercise_id: string; position: number; fact_reps: number | null; confirmed_at: Date | null }>(`
          select workout_set.id,workout_set.workout_exercise_id,workout_set.position,
            workout_set.fact_reps,workout_set.confirmed_at
          from public.workout_sets workout_set
          join public.workout_exercises exercise on exercise.id=workout_set.workout_exercise_id
          where exercise.workout_id=$1 order by workout_set.id`, [ROOT_WORKOUT_ID])
        expect(after.rows).toEqual(before.rows)
        const members = await ownerPool.query<{ id: string; block_id: string; block_type: string; rest_between_sets_sec: number }>(`
          select id,block_id,block_type,rest_between_sets_sec from public.workout_exercises
          where workout_id=$1 order by position`, [ROOT_WORKOUT_ID])
        expect(members.rows.map((row) => row.block_type)).toEqual(['single', 'single'])
        expect(new Set(members.rows.map((row) => row.block_id)).size).toBe(2)
        expect(members.rows.map((row) => row.rest_between_sets_sec)).toEqual([55, 70])
      } finally {
        await ownerPool.query('delete from app_private.live_workout_operations where operation_id=any($1::uuid[])', [operationIds])
        await ownerPool.query('delete from public.workout_exercises where workout_id=$1 and id<>$2', [ROOT_WORKOUT_ID, ROOT_WORKOUT_EXERCISE_ID])
        await ownerPool.query('delete from public.workout_sets where workout_exercise_id=$1 and id<>$2', [ROOT_WORKOUT_EXERCISE_ID, ROOT_WORKOUT_SET_ID])
        await ownerPool.query('update public.workout_sets set confirmed_at=null,fact_reps=null where id=$1', [ROOT_WORKOUT_SET_ID])
        await ownerPool.query("update public.workout_exercises set block_id=$2,block_type='single',block_preset='set',block_rounds=1,rest_between_sets_sec=90 where id=$1",
          [ROOT_WORKOUT_EXERCISE_ID, blockId])
        await ownerPool.query("update public.workouts set status='planned',started_at=null,version=1 where id=$1", [ROOT_WORKOUT_ID])
      }
    })

    it('attributes a self-managed client write and strips trainer-only comments', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const created = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => savePlannedWorkout(client, {
          id: null,
          clientId: CLIENT_ID,
          workoutDate: '2026-08-26',
          startTime: null,
          endTime: null,
          notes: 'Самостоятельная тренировка',
          exercises: [{
            position: 0,
            source: 'system',
            ref: 'running',
            customExerciseId: null,
            name: 'Бег',
            muscleGroup: 'cardio',
            inputKind: 'distance',
            blockId: 'bd3c6eec-6ed9-4dec-8348-48c43c6acb48',
            blockType: 'single',
            blockPreset: 'set',
            blockRounds: 1,
            restBetweenExercisesSec: 0,
            restBetweenRoundsSec: 90,
            restBetweenSetsSec: 60,
            trainerComment: 'Клиент не может назначить комментарий тренера',
            sets: [],
          }],
        }, null),
      )

      const workoutRows = await ownerPool.query<WorkoutAuditRow & {
        trainer_id: string
      }>(
        `
          select created_by, deleted_at, notes, trainer_id, updated_by, version
          from public.workouts
          where id = $1
        `,
        [created.id],
      )
      expect(workoutRows.rows).toEqual([{
        created_by: OTHER_ACTOR_ID,
        deleted_at: null,
        notes: 'Самостоятельная тренировка',
        trainer_id: ACTOR_ID,
        updated_by: OTHER_ACTOR_ID,
        version: '1',
      }])
      const comments = await ownerPool.query<QueryResultRow & {
        trainer_comment: string | null
      }>(
        'select trainer_comment from public.workout_exercises where workout_id = $1',
        [created.id],
      )
      expect(comments.rows).toEqual([{ trainer_comment: null }])
      await ownerPool.query('delete from public.workouts where id = $1', [created.id])
    })

    it('stores app feedback under the transaction actor and keeps runtime reads closed', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const draft = {
        kind: 'problem' as const,
        message: 'Не открывается завершённая тренировка',
        screenPath: '/workouts/test',
        appVersion: '0.1.0',
        displayMode: 'browser' as const,
        userAgent: 'Fit integration test',
      }
      const createdIds: string[] = []

      try {
        await ownerPool.query(
          'delete from public.app_feedback where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
        const actorFeedbackId = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => submitAppFeedback(client, draft),
        )
        createdIds.push(actorFeedbackId)
        const otherFeedbackId = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => submitAppFeedback(client, {
            ...draft,
            kind: 'suggestion',
            message: 'Добавьте быстрый повтор тренировки',
          }),
        )
        createdIds.push(otherFeedbackId)

        const stored = await ownerPool.query<AppFeedbackAuditRow>(
          `select user_id, account_role, kind, message, screen_path,
                  app_version, display_mode, user_agent
           from public.app_feedback
           where id = $1`,
          [actorFeedbackId],
        )
        expect(stored.rows).toEqual([{
          user_id: ACTOR_ID,
          account_role: 'trainer',
          kind: 'problem',
          message: draft.message,
          screen_path: draft.screenPath,
          app_version: draft.appVersion,
          display_mode: draft.displayMode,
          user_agent: draft.userAgent,
        }])

        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => client.query(
            'select id from public.app_feedback where id = $1',
            [actorFeedbackId],
          ),
        )).rejects.toMatchObject({ code: '42501' })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => client.query(
            `select public.submit_app_feedback(
              'other', 'Некорректный тип', '/', '0.1.0', 'browser', 'test'
            )`,
          ),
        )).rejects.toMatchObject({ message: 'app_feedback_invalid', code: 'PT422' })

        const authors = await ownerPool.query<{ id: string; user_id: string } & QueryResultRow>(
          'select id, user_id from public.app_feedback where id = any($1::uuid[])',
          [createdIds],
        )
        expect(authors.rows).toEqual(expect.arrayContaining([
          { id: actorFeedbackId, user_id: ACTOR_ID },
          { id: otherFeedbackId, user_id: OTHER_ACTOR_ID },
        ]))

        const dispatchTime = new Date('2026-09-04T12:01:00.000Z')
        const batch = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => claimAppFeedbackDeliveries(client, dispatchTime),
        )
        if (batch === null) throw new Error('App feedback batch was not claimed')
        expect(batch.deliveries).toHaveLength(2)
        expect(batch.deliveries.every(
          (delivery) => delivery.sendTracker && delivery.sendTelegram,
        )).toBe(true)

        const results = batch.deliveries.map((delivery, index) => ({
          id: delivery.id,
          tracker: index === 0
            ? { ok: true as const, issueKey: 'YAFIT-42' }
            : { ok: false as const, error: 'tracker_http_503' },
          telegram: { ok: true as const },
        }))
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => finalizeAppFeedbackDeliveries(
            client,
            batch.dispatchToken,
            results.slice(0, 1),
            dispatchTime,
          ),
        )).rejects.toMatchObject({ code: 'PT422' })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => finalizeAppFeedbackDeliveries(
            client,
            batch.dispatchToken,
            results,
            dispatchTime,
          ),
        )).resolves.toEqual({
          trackerSucceeded: 1,
          trackerFailed: 1,
          trackerDiscarded: 0,
          telegramSucceeded: 2,
          telegramFailed: 0,
          telegramDiscarded: 0,
        })

        const retryBatch = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => claimAppFeedbackDeliveries(
            client,
            new Date('2026-09-04T12:02:00.000Z'),
          ),
        )
        if (retryBatch === null) throw new Error('Tracker retry was not claimed')
        expect(retryBatch.deliveries).toEqual([expect.objectContaining({
          id: otherFeedbackId,
          sendTracker: true,
          sendTelegram: false,
        })])
        await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => finalizeAppFeedbackDeliveries(
            client,
            retryBatch.dispatchToken,
            [{
              id: otherFeedbackId,
              tracker: { ok: true, issueKey: 'YAFIT-43' },
            }],
            new Date('2026-09-04T12:02:00.000Z'),
          ),
        )

        const dataLensUrl = new URL(requireLocalTestDatabaseUrl())
        dataLensUrl.username = DATALENS_ROLE
        dataLensUrl.password = DATALENS_PASSWORD
        const dataLensPool = new Pool({
          connectionString: dataLensUrl.toString(),
          max: 1,
        })
        try {
          await expect(dataLensPool.query(
            'select tracker_issue_key from analytics.app_feedback where id = $1',
            [actorFeedbackId],
          )).resolves.toMatchObject({
            rows: [{ tracker_issue_key: 'YAFIT-42' }],
          })
          await expect(dataLensPool.query('show transaction_read_only'))
            .resolves.toMatchObject({ rows: [{ transaction_read_only: 'on' }] })
          await expect(dataLensPool.query('select id from public.app_feedback'))
            .rejects.toMatchObject({ code: '42501' })
          await expect(dataLensPool.query(
            "update analytics.app_feedback set kind = 'suggestion' where id = $1",
            [actorFeedbackId],
          )).rejects.toMatchObject({ code: '55000' })
        } finally {
          await dataLensPool.end()
        }
      } finally {
        await ownerPool.query(
          'delete from public.app_feedback where id = any($1::uuid[])',
          [createdIds],
        )
      }
    })

    it('stores actor-scoped push state while keeping secrets and the outbox private', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      try {
        await ownerPool.query(
          'delete from public.notification_preferences where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
        await ownerPool.query(
          'delete from public.push_subscriptions where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )

        const initial = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          readPushNotificationStatus,
        )
        expect(initial).toEqual({
          subscribed: false,
          preferences: {
            workout_reminder: true,
            workout_scheduled: true,
            chat_message: true,
          },
        })

        await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          upsertPushSubscription(client, {
            endpoint: 'https://push.example/actor',
            p256dh: 'actor-public-key',
            authKey: 'actor-auth-secret',
          }))
        await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          upsertPushSubscription(client, {
            endpoint: 'https://push.example/actor-tablet',
            p256dh: 'actor-tablet-public-key',
            authKey: 'actor-tablet-auth-secret',
          }))
        expect((await ownerPool.query(
          `select enabled from public.notification_preferences
           where user_id = $1 and kind = 'workout_reminder'`,
          [ACTOR_ID],
        )).rows).toEqual([{ enabled: true }])
        await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
          setNotificationPreference(client, 'workout_reminder', false))
        await withActorTransaction(runtimePool, ACTOR_ID, client =>
          upsertPushSubscription(client, {
            endpoint: 'https://push.example/actor',
            p256dh: 'actor-public-key', authKey: 'actor-auth-secret',
          }))

        const actorStatus = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          readPushNotificationStatus,
        )
        expect(actorStatus).toEqual({
          subscribed: true,
          preferences: {
            workout_reminder: false,
            workout_scheduled: true,
            chat_message: true,
          },
        })
        const otherStatus = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          readPushNotificationStatus,
        )
        expect(otherStatus).toEqual({
          subscribed: false,
          preferences: {
            workout_reminder: true,
            workout_scheduled: true,
            chat_message: true,
          },
        })

        const stored = await ownerPool.query<PushSubscriptionAuditRow>(
          `select user_id, endpoint, p256dh, auth_key
           from public.push_subscriptions
           order by endpoint`,
        )
        expect(stored.rows).toEqual([
          {
            user_id: ACTOR_ID,
            endpoint: 'https://push.example/actor',
            p256dh: 'actor-public-key',
            auth_key: 'actor-auth-secret',
          },
          {
            user_id: ACTOR_ID,
            endpoint: 'https://push.example/actor-tablet',
            p256dh: 'actor-tablet-public-key',
            auth_key: 'actor-tablet-auth-secret',
          },
        ])
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => hasPushSubscription(client, 'https://push.example/actor'),
        )).resolves.toBe(true)
        await expect(withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => hasPushSubscription(client, 'https://push.example/actor'),
        )).resolves.toBe(false)

        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => client.query('select endpoint from public.push_subscriptions'),
        )).rejects.toMatchObject({ code: '42501' })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => client.query('select id from app_private.push_notifications_outbox'),
        )).rejects.toMatchObject({ code: '42501' })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => client.query(
            "select public.upsert_push_subscription('http://invalid', 'key', 'secret')",
          ),
        )).rejects.toMatchObject({
          message: 'push_notifications_invalid',
          code: 'PT422',
        })

        expect((await ownerPool.query(
          `select id from app_private.push_notifications_outbox
           where user_id = any($1::uuid[])`,
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )).rows).toEqual([])

        await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => deletePushSubscription(client, 'https://push.example/actor'),
        )
        await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => deletePushSubscription(client, 'https://push.example/actor'),
        )
        expect((await ownerPool.query(
          `select endpoint from public.push_subscriptions
           where user_id = $1 order by endpoint`,
          [ACTOR_ID],
        )).rows).toEqual([{ endpoint: 'https://push.example/actor-tablet' }])
        expect((await ownerPool.query(
          `select enabled from public.notification_preferences
           where user_id = $1 and kind = 'workout_reminder'`,
          [ACTOR_ID],
        )).rows).toEqual([{ enabled: false }])
        await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => deletePushSubscription(
            client,
            'https://push.example/actor-tablet',
          ),
        )
        expect((await ownerPool.query(
          'select user_id from public.push_subscriptions where user_id = $1',
          [ACTOR_ID],
        )).rows).toEqual([])
      } finally {
        await ownerPool.query(
          'delete from public.notification_preferences where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
        await ownerPool.query(
          'delete from public.push_subscriptions where user_id = any($1::uuid[])',
          [[ACTOR_ID, OTHER_ACTOR_ID]],
        )
      }
    })

    it('enqueues an explicit test for one owned device, preserves opt-outs and bounds repeat requests', async () => {
      if (!ownerPool || !runtimePool) throw new Error('Database pools are not ready')
      try {
        await ownerPool.query('delete from app_private.push_notifications_outbox where user_id = $1', [ACTOR_ID])
        for (const endpoint of ['https://push.example/test-phone', 'https://push.example/test-tablet']) {
          await withActorTransaction(runtimePool, ACTOR_ID, client => upsertPushSubscription(client, { endpoint, p256dh: 'p', authKey: 'a' }))
        }
        await withActorTransaction(runtimePool, ACTOR_ID, client => setNotificationPreference(client, 'workout_reminder', false))
        await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, client =>
          requestTestPushNotification(client, 'https://push.example/test-phone'))).rejects.toMatchObject({ failure: 'not_subscribed' })
        await expect(withActorTransaction(runtimePool, ACTOR_ID, client =>
          requestTestPushNotification(client, 'http://invalid'))).rejects.toMatchObject({ failure: 'invalid' })
        await withActorTransaction(runtimePool, ACTOR_ID, client => requestTestPushNotification(client, 'https://push.example/test-phone'))
        await expect(withActorTransaction(runtimePool, ACTOR_ID, client =>
          requestTestPushNotification(client, 'https://push.example/test-tablet'))).rejects.toMatchObject({ failure: 'rate_limited' })
        const rows = await ownerPool.query(
          `select notification.kind, notification.data, subscription.endpoint
           from app_private.push_notifications_outbox notification
           join public.push_subscriptions subscription on subscription.id = notification.subscription_id
           where notification.user_id = $1`, [ACTOR_ID],
        )
        expect(rows.rows).toHaveLength(1)
        expect(rows.rows[0]).toMatchObject({ kind: 'test', endpoint: 'https://push.example/test-phone', data: { test: true, url: '/profile/settings' } })
        const status = await withActorTransaction(runtimePool, ACTOR_ID, readPushNotificationStatus)
        expect(status.preferences.workout_reminder).toBe(false)
        await ownerPool.query("update app_private.push_notifications_outbox set created_at = now() - interval '2 minutes' where user_id = $1", [ACTOR_ID])
        await withActorTransaction(runtimePool, ACTOR_ID, client => requestTestPushNotification(client, 'https://push.example/test-tablet'))
        expect((await ownerPool.query('select id from app_private.push_notifications_outbox where user_id = $1', [ACTOR_ID])).rowCount).toBe(2)
      } finally {
        await ownerPool.query('delete from app_private.push_notifications_outbox where user_id = $1', [ACTOR_ID])
        await ownerPool.query('delete from public.push_subscriptions where user_id = $1', [ACTOR_ID])
        await ownerPool.query('delete from public.notification_preferences where user_id = $1', [ACTOR_ID])
      }
    })

    it('produces, leases and finalizes Yandex push notifications without direct table grants', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const workoutIds: string[] = []
      const timezoneRows = await ownerPool.query<{ timezone: string } & QueryResultRow>(
        'select timezone from public.profiles where id = $1',
        [OTHER_ACTOR_ID],
      )
      const originalTimezone = timezoneRows.rows[0]?.timezone
      if (originalTimezone === undefined) throw new Error('Client timezone is missing')
      const actorRows = await ownerPool.query<{ full_name: string } & QueryResultRow>(
        `select btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))
           as full_name
         from public.profiles
         where id = $1`,
        [ACTOR_ID],
      )
      const actorName = actorRows.rows[0]?.full_name
      if (actorName === undefined || actorName === '') {
        throw new Error('Trainer name is missing')
      }

      try {
        await ownerPool.query(
          'delete from app_private.push_notifications_outbox where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from public.notification_preferences where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from public.push_subscriptions where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        await ownerPool.query(
          "update public.profiles set timezone = 'UTC' where id = $1",
          [OTHER_ACTOR_ID],
        )

        await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          upsertPushSubscription(client, {
            endpoint: 'https://push.example/yandex-pipeline-phone',
            p256dh: 'pipeline-phone-public-key',
            authKey: 'pipeline-phone-auth-key',
          }))
        await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
          upsertPushSubscription(client, {
            endpoint: 'https://push.example/yandex-pipeline-tablet',
            p256dh: 'pipeline-tablet-public-key',
            authKey: 'pipeline-tablet-auth-key',
          }))

        const trainerWorkout = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => savePlannedWorkout(client, {
            id: null,
            clientId: CLIENT_ID,
            workoutDate: '2099-01-01',
            startTime: '18:30',
            endTime: null,
            notes: 'Yandex push pipeline trainer plan',
            exercises: [],
          }, null),
        )
        workoutIds.push(trainerWorkout.id)

        await ownerPool.query(
          `delete from app_private.push_notifications_outbox
           where kind = 'workout_scheduled'
             and data->>'workout_id' = $1::text`,
          [trainerWorkout.id],
        )
        const outsideEnqueued = await withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          async (client) => {
            const rows = await client.query<{ enqueued: boolean } & QueryResultRow>(
              `select app_private.enqueue_workout_scheduled_notification($1)
                 as enqueued`,
              [trainerWorkout.id],
            )
            return rows[0]?.enqueued
          },
        )
        expect(outsideEnqueued).toBe(false)
        const ownerEnqueued = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          async (client) => {
            const rows = await client.query<{ enqueued: boolean } & QueryResultRow>(
              `select app_private.enqueue_workout_scheduled_notification($1)
                 as enqueued`,
              [trainerWorkout.id],
            )
            return rows[0]?.enqueued
          },
        )
        expect(ownerEnqueued).toBe(true)

        const clientWorkout = await withActorTransaction(
          runtimePool,
          OTHER_ACTOR_ID,
          (client) => savePlannedWorkout(client, {
            id: null,
            clientId: CLIENT_ID,
            workoutDate: '2099-01-02',
            startTime: null,
            endTime: null,
            notes: 'Yandex push pipeline self plan',
            exercises: [],
          }, null),
        )
        workoutIds.push(clientWorkout.id)

        const scheduled = await ownerPool.query<{
          body: string
          kind: string
          title: string
        } & QueryResultRow>(
          `select kind, title, body
           from app_private.push_notifications_outbox
           where user_id = $1`,
          [OTHER_ACTOR_ID],
        )
        expect(scheduled.rows).toHaveLength(2)
        for (const notification of scheduled.rows) {
          expect(notification).toMatchObject({
            kind: 'workout_scheduled',
            title: 'Новая тренировка',
          })
          expect(notification.body).toContain(actorName)
        }

        await ownerPool.query(
          `insert into app_private.push_notifications_outbox (
             kind, user_id, title, body, data, attempts, subscription_id
           )
           select
             'retry_limit_test', $1, 'Retry limit', 'Retry limit', $2::jsonb,
             9, subscription.id
           from public.push_subscriptions subscription
           where subscription.user_id = $1
             and subscription.endpoint = 'https://push.example/yandex-pipeline-tablet'`,
          [OTHER_ACTOR_ID, JSON.stringify({ test: 'retry-limit' })],
        )

        const dispatchTime = new Date('2099-01-01T09:02:00.000Z')
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => enqueueWorkoutReminders(client, dispatchTime),
        )).resolves.toBe(2)
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => enqueueWorkoutReminders(client, dispatchTime),
        )).resolves.toBe(0)

        // The fixture dispatch clock is2099; align its queue creation clock and
        // explicitly activate fresh delivery rather than bypassing the guard.
        await ownerPool.query(`update app_private.push_notifications_outbox
          set created_at=$1 where user_id=$2`, [dispatchTime, OTHER_ACTOR_ID])
        await ownerPool.query(`update app_private.push_delivery_control
          set delivery_enabled=true,fresh_after=$1,activated_at=$1`, [dispatchTime])

        const batch = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => claimPushNotifications(client, dispatchTime),
        )
        expect(batch?.notifications).toHaveLength(5)
        if (batch === null) throw new Error('Push batch was not claimed')
        const results = batch.notifications.map((notification) =>
          notification.title === 'Retry limit'
            ? {
                id: notification.id,
                ok: false as const,
                status: 503,
                error: 'web_push_503',
              }
            : notification.title === 'Тренировка сегодня'
              && notification.subscription.endpoint.endsWith('-phone')
              ? {
                id: notification.id,
                ok: false as const,
                status: 410,
                error: 'web_push_410',
                }
              : { id: notification.id, ok: true as const })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => finalizePushNotifications(
            client,
            batch.dispatchToken,
            results.slice(0, 1),
            dispatchTime,
          ),
        )).rejects.toMatchObject({ code: 'PT422' })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => finalizePushNotifications(
            client,
            batch.dispatchToken,
            results,
            dispatchTime,
          ),
        )).resolves.toEqual({ succeeded: 3, failed: 2, discarded: 2 })

        const finalized = await ownerPool.query<{
          attempts: number
          discarded: boolean
          kind: string
          sent: boolean
        } & QueryResultRow>(
          `select
             kind,
             sent_at is not null as sent,
             discarded_at is not null as discarded,
             attempts
           from app_private.push_notifications_outbox
           where user_id = $1
           order by kind, sent, discarded`,
          [OTHER_ACTOR_ID],
        )
        expect(finalized.rows).toEqual([
          { kind: 'retry_limit_test', sent: false, discarded: true, attempts: 10 },
          { kind: 'workout_reminder', sent: false, discarded: true, attempts: 1 },
          { kind: 'workout_reminder', sent: true, discarded: false, attempts: 0 },
          { kind: 'workout_scheduled', sent: true, discarded: false, attempts: 0 },
          { kind: 'workout_scheduled', sent: true, discarded: false, attempts: 0 },
        ])
        expect((await ownerPool.query(
          `select endpoint from public.push_subscriptions
           where user_id = $1 order by endpoint`,
          [OTHER_ACTOR_ID],
        )).rows).toEqual([{
          endpoint: 'https://push.example/yandex-pipeline-tablet',
        }])
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => claimPushNotifications(
            client,
            new Date('2099-01-01T09:03:00.000Z'),
          ),
        )).resolves.toBeNull()
      } finally {
        await ownerPool.query(`update app_private.push_delivery_control
          set delivery_enabled=false,fresh_after=null,activated_at=null`)
        await ownerPool.query(
          'delete from app_private.push_notifications_outbox where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from public.notification_preferences where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        await ownerPool.query(
          'delete from public.push_subscriptions where user_id = $1',
          [OTHER_ACTOR_ID],
        )
        if (workoutIds.length > 0) {
          await ownerPool.query(
            'delete from public.workouts where id = any($1::uuid[])',
            [workoutIds],
          )
        }
        await ownerPool.query(
          'update public.profiles set timezone = $2 where id = $1',
          [OTHER_ACTOR_ID, originalTimezone],
        )
      }
    })

    it('enforces the client card, private preferences and custom exercise mutation contract', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }

      const draft = {
        fullName: 'Контрактный клиент',
        gender: 'female' as const,
        ageYears: 32,
        ageUpdatedAt: '2026-08-24',
        heightCm: 169,
        goal: 'Подготовиться к соревнованию',
        note: 'Приватная заметка корневого тренера',
      }
      const exerciseDraft = {
        name: 'Контрактная тяга саней',
        muscleGroup: 'legs' as const,
        inputKind: 'strength' as const,
        primaryMuscleDetail: 'Квадрицепс',
        equipment: 'Сани',
        description: 'Толкайте сани с устойчивым корпусом.',
      }
      const created = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => createClientCard(client, draft),
      )
      let exerciseId: string | undefined

      try {
        expect(created).toMatchObject({ version: 1, membershipVersion: 1 })
        await ownerPool.query(
          `insert into public.client_trainers (client_id, trainer_id, alias)
           values ($1, $2, 'Подключённый псевдоним')`,
          [created.id, MEMBER_TRAINER_ID],
        )

        await expect(withActorTransaction(
          runtimePool,
          MEMBER_TRAINER_ID,
          (client) => updateClientCard(client, created.id, draft, 1),
        )).rejects.toMatchObject({ failure: 'forbidden' })
        await expect(withActorTransaction(runtimePool, ACTOR_ID,
          client => updateClientCard(client, created.id, draft, 1))).resolves.toBe(2)

        await expect(withActorTransaction(runtimePool, MEMBER_TRAINER_ID, client =>
          updateClientPreferences(client, created.id, 'No access', 'No access', 1))).rejects.toMatchObject({ failure: 'forbidden' })
        const membershipVersion = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => updateClientPreferences(
            client,
            created.id,
            'Личный псевдоним',
            'Приватно для подключённого тренера',
            1,
          ),
        )
        expect(membershipVersion).toBe(2)

        const updatedVersion = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => updateClientCard(
            client,
            created.id,
            { ...draft, fullName: 'Обновлённый клиент' },
            2,
          ),
        )
        expect(updatedVersion).toBe(3)
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => updateClientCard(client, created.id, draft, 2),
        )).rejects.toMatchObject({ failure: 'conflict' })

        const archivedVersion = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setClientArchived(client, created.id, true, 3),
        )
        expect(archivedVersion).toBe(4)
        const archivedClients = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => readAccessibleClients(client, true),
        )
        expect(archivedClients.clients).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: created.id, version: 4, canArchive: true }),
        ]))
        const restoredVersion = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setClientArchived(client, created.id, false, 4),
        )
        expect(restoredVersion).toBe(5)

        const preferences = await ownerPool.query<{
          alias: string | null
          note: string | null
          version: string
        }>(
          `select alias, note, version
           from public.client_trainers
           where client_id = $1 and trainer_id = $2`,
          [created.id, ACTOR_ID],
        )
        expect(preferences.rows).toEqual([{
          alias: 'Личный псевдоним',
          note: 'Приватно для подключённого тренера',
          version: '2',
        }])

        const exercise = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => createCustomExercise(client, exerciseDraft),
        )
        exerciseId = exercise.id
        expect(exercise).toMatchObject({ ...exerciseDraft, version: 1 })

        const catalogAfterCreate = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          readAccessibleTrainingData,
        )
        expect(catalogAfterCreate.customExercises).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: exercise.id, ...exerciseDraft }),
        ]))

        await expect(withActorTransaction(
          runtimePool,
          OUTSIDE_TRAINER_ID,
          (client) => updateCustomExercise(client, exercise.id, exerciseDraft, 1),
        )).rejects.toMatchObject({ failure: 'forbidden' })

        const updatedExercise = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => updateCustomExercise(
            client,
            exercise.id,
            {
              ...exerciseDraft,
              name: 'Обновлённая тяга саней',
              equipment: 'Нагруженные сани',
              description: 'Сохраняйте нейтральное положение спины.',
            },
            1,
          ),
        )
        expect(updatedExercise).toMatchObject({
          name: 'Обновлённая тяга саней',
          primaryMuscleDetail: 'Квадрицепс',
          equipment: 'Нагруженные сани',
          description: 'Сохраняйте нейтральное положение спины.',
          version: 2,
        })
        await expect(withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => updateCustomExercise(client, exercise.id, exerciseDraft, 1),
        )).rejects.toMatchObject({ failure: 'conflict' })

        const archivedExercise = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setCustomExerciseArchived(client, exercise.id, true, 2),
        )
        expect(archivedExercise.version).toBe(3)
        expect(archivedExercise.archivedAt).not.toBeNull()
        const restoredExercise = await withActorTransaction(
          runtimePool,
          ACTOR_ID,
          (client) => setCustomExerciseArchived(client, exercise.id, false, 3),
        )
        expect(restoredExercise.version).toBe(4)
        expect(restoredExercise.archivedAt).toBeNull()
      } finally {
        if (exerciseId !== undefined) {
          await ownerPool.query('delete from public.custom_exercises where id = $1', [exerciseId])
        }
        await ownerPool.query('delete from public.clients where id = $1', [created.id])
      }
    })

    it('lets a client create and maintain exactly one self-managed card', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(
        `insert into public.profiles (id, first_name, account_role)
         values ($1, 'Self managed domain actor', 'client')
         on conflict (id) do update set account_role = excluded.account_role`,
        [DOMAIN_CLIENT_ACTOR_ID],
      )
      let clientId: string | undefined
      let exerciseId: string | undefined
      try {
        const draft = {
          fullName: 'Самостоятельный клиент',
          gender: null,
          ageYears: null,
          ageUpdatedAt: null,
          heightCm: null,
          goal: null,
          note: null,
        }
        const created = await withActorTransaction(
          runtimePool,
          DOMAIN_CLIENT_ACTOR_ID,
          (client) => createClientCard(client, draft),
        )
        clientId = created.id
        await expect(withActorTransaction(
          runtimePool,
          DOMAIN_CLIENT_ACTOR_ID,
          (client) => createClientCard(client, draft),
        )).rejects.toMatchObject({ failure: 'conflict' })
        const version = await withActorTransaction(
          runtimePool,
          DOMAIN_CLIENT_ACTOR_ID,
          (client) => updateClientCard(
            client,
            created.id,
            { ...draft, goal: 'Тренироваться самостоятельно' },
            1,
          ),
        )
        expect(version).toBe(2)

        const goal = await withActorTransaction(
          runtimePool,
          DOMAIN_CLIENT_ACTOR_ID,
          async (client) => {
            const rows = await client.query<{
              goal_id: string
              version: string
            } & QueryResultRow>(
              'select goal_id, version from public.save_client_goal($1::jsonb, null)',
              [JSON.stringify({
                id: null,
                clientId: created.id,
                title: 'Самостоятельно сформулированная цель',
                targetDate: null,
              })],
            )
            return rows[0]
          },
        )
        expect(goal).toMatchObject({ version: '1' })
        const storedGoal = await ownerPool.query<{ created_by: string; trainer_id: string } & QueryResultRow>(
          'select created_by, trainer_id from public.client_goals where id = $1',
          [goal?.goal_id],
        )
        expect(storedGoal.rows[0]).toEqual({
          created_by: DOMAIN_CLIENT_ACTOR_ID,
          trainer_id: DOMAIN_CLIENT_ACTOR_ID,
        })

        const exercise = await withActorTransaction(
          runtimePool,
          DOMAIN_CLIENT_ACTOR_ID,
          (client) => createCustomExercise(client, {
            name: 'Самостоятельная планка',
            muscleGroup: 'core',
            inputKind: 'duration',
          }),
        )
        exerciseId = exercise.id
        const storedExercise = await ownerPool.query<{
          created_by: string
          trainer_id: string
        } & QueryResultRow>(
          'select created_by, trainer_id from public.custom_exercises where id = $1',
          [exercise.id],
        )
        expect(storedExercise.rows).toEqual([{
          created_by: DOMAIN_CLIENT_ACTOR_ID,
          trainer_id: DOMAIN_CLIENT_ACTOR_ID,
        }])
      } finally {
        if (exerciseId !== undefined) {
          await ownerPool.query(
            'delete from public.custom_exercises where id = $1',
            [exerciseId],
          )
        }
        if (clientId !== undefined) {
          await ownerPool.query('delete from public.clients where id = $1', [clientId])
        }
        await ownerPool.query('delete from public.profiles where id = $1', [DOMAIN_CLIENT_ACTOR_ID])
      }
    })

    describe('selected goal stage deletion ownership and version', () => {
      let clientId: string
      let stageId: string
      let siblingId: string

      beforeEach(async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
        const created = await withActorTransaction(runtimePool, ACTOR_ID, (client) => createClientCard(client, {
          fullName: 'Synthetic stage client', gender: null, ageYears: null, ageUpdatedAt: null,
          heightCm: null, goal: null, note: null,
        }))
        clientId = created.id
        const goalId = randomUUID()
        stageId = randomUUID()
        siblingId = randomUUID()
        await ownerPool.query(`insert into public.client_goals (id, client_id, trainer_id, created_by, title)
          values ($1, $2, $3, $3, 'Synthetic goal')`, [goalId, clientId, ACTOR_ID])
        await ownerPool.query(`insert into public.goal_stages
          (id, goal_id, client_id, trainer_id, created_by, title, starts_on, ends_on, position, version)
          values ($1, $3, $4, $5, $5, 'Selected stage', '2026-10-01', '2026-10-31', 0, 7),
                 ($2, $3, $4, $5, $5, 'Sibling stage', '2026-11-01', '2026-11-30', 1, 1)`,
        [stageId, siblingId, goalId, clientId, ACTOR_ID])
      })

      afterEach(async () => { await ownerPool?.query('delete from public.clients where id = $1', [clientId]) })

      it('removes only the owned selected version and leaves the sibling intact', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
        await withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select public.delete_goal_stage($1, $2)', [stageId, 7]))
        const remaining = await ownerPool.query<{ id: string }>('select id from public.goal_stages where client_id = $1', [clientId])
        expect(remaining.rows).toEqual([{ id: siblingId }])
      })

      it('preserves a newer stage when deletion uses its previously displayed version', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
        await ownerPool.query("update public.goal_stages set version = 8, title = 'Changed stage' where id = $1", [stageId])
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select public.delete_goal_stage($1, $2)', [stageId, 7])))
          .rejects.toMatchObject({ code: 'PT409', message: 'stage_conflict' })
        const remaining = await ownerPool.query<{ title: string; version: string }>('select title, version from public.goal_stages where id = $1', [stageId])
        expect(remaining.rows).toEqual([{ title: 'Changed stage', version: '8' }])
      })

      it('denies cross-tenant deletion even when the exact version is supplied', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools are not ready')
        await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) => client.query('select public.delete_goal_stage($1, $2)', [stageId, 7])))
          .rejects.toMatchObject({ code: 'PT409', message: 'stage_conflict' })
        const remaining = await ownerPool.query<{ id: string }>('select id from public.goal_stages where id = $1', [stageId])
        expect(remaining.rows).toEqual([{ id: stageId }])
      })

      it('does not report successful deletion for a missing stage', async () => {
        if (runtimePool === undefined) throw new Error('Database pool is not ready')
        await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) => client.query('select public.delete_goal_stage($1, $2)', [randomUUID(), 7])))
          .rejects.toMatchObject({ code: 'PT409', message: 'stage_conflict' })
      })
    })

    it('keeps progress and goals author-scoped while sharing confirmed derived facts', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query('delete from public.client_goals where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.client_progress where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.client_custom_metrics where client_id = $1', [CLIENT_ID])
      await ownerPool.query('delete from public.workout_sets where id = $1', [PROGRESS_WORKOUT_SET_ID])
      await ownerPool.query('delete from public.workout_exercises where id = $1', [PROGRESS_WORKOUT_EXERCISE_ID])
      await ownerPool.query(
        `insert into public.workout_exercises (
           id, workout_id, trainer_id, client_id, position, exercise_source,
           exercise_ref, exercise_name, muscle_group, input_kind
         ) values ($1, $2, $3, $4, 0, 'system', 'push-up', 'Отжимания', 'chest', 'reps')`,
        [PROGRESS_WORKOUT_EXERCISE_ID, CLIENT_WORKOUT_ID, ACTOR_ID, CLIENT_ID],
      )
      await ownerPool.query(
        `insert into public.workout_sets (
           id, workout_exercise_id, trainer_id, client_id, position,
           fact_reps, confirmed_at
         ) values ($1, $2, $3, $4, 0, 15, timestamptz '2026-08-19 12:10:00+00')`,
        [PROGRESS_WORKOUT_SET_ID, PROGRESS_WORKOUT_EXERCISE_ID, ACTOR_ID, CLIENT_ID],
      )

      const metric = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<{ metric_id: string; version: string } & QueryResultRow>(
          `select metric_id, version from public.save_client_metric($1::jsonb, null)`,
          [JSON.stringify({ id: null, clientId: CLIENT_ID, name: 'Процент жира', unit: '%' })],
        )
        return rows[0]
      })
      expect(metric?.version).toBe('1')
      await expect(withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        client.query('select * from public.save_client_metric($1::jsonb, null)', [JSON.stringify({
          id: null, clientId: CLIENT_ID, name: 'Клиентская метрика', unit: null,
        })]))).rejects.toMatchObject({ message: 'metric_forbidden' })

      const progress = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<{ progress_id: string; version: string } & QueryResultRow>(
          `select progress_id, version from public.save_client_progress($1::jsonb, null)`,
          [JSON.stringify({
            id: null, clientId: CLIENT_ID, recordedOn: '2026-08-20', weightKg: 70,
            chestCm: null, waistCm: 75, hipCm: null, notes: 'Первый замер',
            customMetrics: [{ metricId: metric?.metric_id, value: 20.5 }],
          })],
        )
        return rows[0]
      })
      expect(progress?.version).toBe('1')

      const goal = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<{ goal_id: string; version: string } & QueryResultRow>(
          `select goal_id, version from public.save_client_goal($1::jsonb, null)`,
          [JSON.stringify({
            id: null, clientId: CLIENT_ID, title: 'Снизить вес на 3 кг', targetDate: '2026-12-31',
            criteria: [{
              id: null, version: null, metric: 'weight', operation: 'change_by',
              targetValue: -3, rangeMin: null, rangeMax: null, unit: 'кг',
              confirmationStatus: 'confirmed', position: 0,
            }, {
              id: null, version: null, metric: 'exercise_reps', operation: 'increase_to',
              targetValue: 20, rangeMin: null, rangeMax: null, unit: 'повт.',
              exerciseSource: 'system', exerciseRef: 'push-up', exerciseName: 'Отжимания',
              confirmationStatus: 'confirmed', position: 1,
            }, {
              id: null, version: null, metric: 'custom', operation: 'decrease_to',
              targetValue: 18, rangeMin: null, rangeMax: null, unit: '%',
              customMetricId: metric?.metric_id, customMetricName: 'Процент жира',
              confirmationStatus: 'confirmed', position: 2,
            }],
          })],
        )
        return rows[0]
      })
      await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        client.query(
          `select stage_id from public.save_goal_stage($1::jsonb, null)`,
          [JSON.stringify({ id: null, goalId: goal?.goal_id, title: 'Первые пять', startsOn: '2026-08-20', endsOn: '2026-10-01', position: 0 })],
        ))

      await expect(withActorTransaction(runtimePool, MEMBER_TRAINER_ID,
        client => client.query('select public.get_client_progress_bundle($1)', [CLIENT_ID])))
        .rejects.toMatchObject({ message: 'progress_forbidden' })
      const shared = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<JsonResultRow>(
          'select public.get_client_progress_bundle($1) result', [CLIENT_ID])
        return rows[0]?.result as {
          entries: unknown[]
          customMetrics: unknown[]
          goal: { criteria: Array<{
            metric: string; confirmationStatus: string
            baselineValue: number; baselineRecordedOn: string
          }> } | null
        }
      })
      expect(shared.entries).toHaveLength(1)
      expect(shared.customMetrics).toHaveLength(1)
      expect(shared.goal).not.toBeNull()
      expect(shared.goal?.criteria).toEqual([
        expect.objectContaining({
          metric: 'weight', confirmationStatus: 'confirmed',
          baselineValue: 70, baselineRecordedOn: '2026-08-20',
        }),
        expect.objectContaining({
          metric: 'exercise_reps', exerciseRef: 'push-up',
          exerciseName: 'Отжимания', confirmationStatus: 'confirmed',
        }),
        expect.objectContaining({
          metric: 'custom', customMetricId: metric?.metric_id,
          customMetricName: 'Процент жира', confirmationStatus: 'confirmed',
        }),
      ])

      const memberOverview = await withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => readAccessibleClients(client),
      )
      expect(memberOverview.clients.find((client) => client.id === CLIENT_ID)).toBeUndefined()

      const outsiderOverview = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => readAccessibleClients(client),
      )
      expect(outsiderOverview.clients.some((client) => client.id === CLIENT_ID)).toBe(false)

      await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        client.query(
          `insert into public.client_progress (
             trainer_id, client_id, created_by, recorded_on
           ) values ($1, $2, $1, date '2026-08-21')`,
          [ACTOR_ID, CLIENT_ID],
        ))).rejects.toMatchObject({ code: '42501' })

      await expect(withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) =>
        client.query('select * from public.save_client_progress($1::jsonb, $2)', [JSON.stringify({
          id: progress?.progress_id, clientId: CLIENT_ID, recordedOn: '2026-08-20',
          weightKg: 69, customMetrics: [],
        }), 1]))).rejects.toMatchObject({ message: 'progress_forbidden' })

      await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
        client.query('select public.get_client_progress_bundle($1)', [CLIENT_ID])))
        .rejects.toMatchObject({ message: 'progress_forbidden' })

      await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        client.query('select * from public.save_client_progress($1::jsonb, null)', [JSON.stringify({
          id: null, clientId: CLIENT_ID, recordedOn: '2099-01-01',
          weightKg: 70, customMetrics: [],
        })]))).rejects.toMatchObject({ message: 'progress_invalid' })

      const exercisePage = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<JsonResultRow>(
          `select public.list_exercise_progress($1, 'push-up', 20, null, null) result`, [CLIENT_ID])
        return rows[0]?.result as { items: unknown[]; totalCount: number }
      })
      expect(exercisePage.items).toHaveLength(1)
      expect(exercisePage.totalCount).toBe(1)

      const chronicle = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
        const rows = await client.query<JsonResultRow>(
          'select public.list_workout_chronicle($1, 20, null, null) result', [CLIENT_ID])
        return rows[0]?.result as { items: unknown[]; totalCount: number }
      })
      expect(chronicle.items).toHaveLength(1)
      expect(chronicle.totalCount).toBe(1)

      const trainerSummary = {
        headline: 'Внутренний вывод только для тренеров',
        progress: ['Отжимания: 15 повторений'],
        consistency: 'Одна завершённая тренировка',
        attention: ['Проверить: доступна 1 тренировка'],
      }
      const clientSummary = {
        headline: 'Отжимания: подтверждено 15 повторений',
        achievements: ['Выполнено 15 повторений'],
        consistency: 'За период завершена 1 тренировка',
        encouragement: 'Первый результат уже зафиксирован.',
        goalAlignment: 'Это начальная точка для цели «Подтянуться 10 раз».',
        nextSteps: ['Собрать данные следующей тренировки'],
      }
      const saveSummary = (actorId: string, fingerprint: string) =>
        withActorTransaction(runtimePool!, actorId, (client) => client.query<JsonResultRow>(`
          select public.save_generated_training_summary(
            $1, date '2026-08-01', date '2026-08-26', $2,
            $3::jsonb, $4::jsonb, $5::jsonb, 'gpt://folder/yandexgpt/latest',
            'training-progress-v6', $6, $7::jsonb, $8::jsonb,
            timestamptz '2026-08-26 12:00:00+00'
          ) result
        `, [
          CLIENT_ID, trainerSummary.headline, JSON.stringify(trainerSummary),
          JSON.stringify(clientSummary), JSON.stringify({ completed_workouts: 1 }),
          fingerprint, JSON.stringify({ workouts: 1, exercises: 1, sets: 1 }),
          JSON.stringify({ inputTextTokens: '100' }),
        ]))

      await saveSummary(ACTOR_ID, 'a'.repeat(64))
      const memberInternal = await withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        (client) => client.query<QueryResultRow & { trainer_summary: unknown }>(
          'select trainer_summary from public.client_training_summaries where client_id = $1',
          [CLIENT_ID],
        ),
      )
      expect(memberInternal).toEqual([])

      const sourceSummary = await ownerPool.query<QueryResultRow & {
        id: string
        version: number
      }>(
        `select id, version
         from public.client_training_summaries
         where trainer_id = $1 and client_id = $2
           and period_start = date '2026-08-01'
           and period_end = date '2026-08-26'`,
        [ACTOR_ID, CLIENT_ID],
      )
      const source = sourceSummary.rows[0]
      if (source === undefined) throw new Error('Training summary fixture is missing')
      const publishedClientSummary = {
        ...clientSummary,
        encouragement: 'Опубликовано через read-write Assistant contract.',
      }
      const publication = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => client.query<QueryResultRow & {
          published_id: string
          next_version: number
        }>(
          'select * from public.publish_training_summary($1, $2::jsonb, $3)',
          [source.id, JSON.stringify(publishedClientSummary), source.version],
        ),
      )
      expect(publication).toHaveLength(1)
      expect(publication[0]?.published_id).toMatch(/^[0-9a-f-]{36}$/)
      expect(Number(publication[0]?.next_version)).toBe(Number(source.version) + 1)
      await expect(withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => client.query(
          'select * from public.publish_training_summary($1, $2::jsonb, $3)',
          [source.id, JSON.stringify(clientSummary), source.version],
        ),
      )).rejects.toMatchObject({ code: 'PT409' })

      const publishedThroughAssistant = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => client.query<QueryResultRow & { summary: unknown }>(
          'select summary from public.client_published_training_summaries where client_id = $1',
          [CLIENT_ID],
        ),
      )
      expect(publishedThroughAssistant[0]?.summary).toEqual(publishedClientSummary)

      const clientInternal = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => client.query(
          'select trainer_summary from public.client_training_summaries where client_id = $1',
          [CLIENT_ID],
        ),
      )
      expect(clientInternal).toEqual([])

      await saveSummary(OTHER_ACTOR_ID, 'b'.repeat(64))
      const clientVisible = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => client.query<QueryResultRow & { summary: unknown }>(
          'select summary from public.client_published_training_summaries where client_id = $1',
          [CLIENT_ID],
        ),
      )
      expect(clientVisible).toHaveLength(1)
      expect(clientVisible[0]?.summary).toEqual(clientSummary)
      expect(JSON.stringify(clientVisible)).not.toContain('Внутренний вывод')

      await expect(saveSummary(OUTSIDE_TRAINER_ID, 'c'.repeat(64)))
        .rejects.toMatchObject({ message: 'training_summary_forbidden' })
      const outsiderVisible = await withActorTransaction(
        runtimePool,
        OUTSIDE_TRAINER_ID,
        (client) => client.query(
          'select summary from public.client_published_training_summaries where client_id = $1',
          [CLIENT_ID],
        ),
      )
      expect(outsiderVisible).toEqual([])
      await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        client.query(`insert into public.client_training_summaries (
          trainer_id, client_id, period_start, period_end, summary,
          trainer_summary, client_summary, model_uri, prompt_version, input_fingerprint
        ) values ($1, $2, current_date, current_date, 'x', '{}'::jsonb, '{}'::jsonb,
          'model', 'prompt', 'fingerprint')`, [ACTOR_ID, CLIENT_ID])))
        .rejects.toMatchObject({ code: '42501' })
    })

    describe('native training summary access, source and cache', () => {
      type Actor = { id: string; session: YandexActorSession }
      let pool: PgDatabasePool
      let summaries: DatabasePilotTrainingSummaries
      let athlete: Actor, trainer: Actor, connected: Actor, outsider: Actor
      let clientId: string
      const profileIds: string[] = []
      const request = (force = false): TrainingSummaryRequest => ({
        clientId, periodStart: '2026-08-10', periodEnd: '2026-08-12',
        force, triggerReason: 'manual_refresh',
      })
      const clientText = { headline: 'Synthetic client result', achievements: [], consistency: 'Synthetic',
        encouragement: 'Synthetic', goalAlignment: 'Synthetic', nextSteps: [],
        missingContext: [], analysisVersion: SUMMARY_ANALYSIS_VERSION }
      const trainerText = { headline: 'Synthetic private trainer result', progress: [], consistency: 'Synthetic', attention: [] }

      async function register(accountRole: 'trainer' | 'client'): Promise<Actor> {
        const subject = randomBytes(32).toString('hex')
        const result = await new DatabaseYandexNativeRegistrar(pool).register(subject, {
          accountRole, firstName: 'Synthetic summary', timezone: 'Europe/Moscow',
        })
        profileIds.push(result.profileId)
        const issued = await new DatabaseYandexAppSessionIssuer(pool).issue(subject)
        if (!issued) throw new Error('Synthetic summary session not issued')
        return { id: result.profileId, session: { accessMode: 'read_write', token: issued.session.token } }
      }
      async function workout(date: string, status = 'done', deleted = false): Promise<string> {
        const id = randomUUID()
        await ownerPool!.query(`insert into public.workouts(id,client_id,trainer_id,created_by,workout_date,status,completed_at,deleted_at)
          values($1,$2,$3,$4,$5,$6,case when $6='done' then now() else null end,case when $7 then now() else null end)`,
        [id, clientId, trainer.id, athlete.id, date, status, deleted])
        return id
      }
      beforeEach(async () => {
        const url = new URL(requireLocalTestDatabaseUrl())
        url.username = 'fit_api'; url.password = RUNTIME_PASSWORD
        pool = new PgDatabasePool({ connectionString: url.toString(), max: 4 })
        summaries = new DatabasePilotTrainingSummaries(pool)
        vi.spyOn(summaryCore, 'requestYandexSummary').mockResolvedValue({
          summary: { trainer: trainerText, client: clientText },
          modelUri: 'synthetic-model', modelVersion: 'synthetic', usage: { inputTextTokens: '1' },
        })
        vi.stubEnv('FIT_AI_SUMMARY_GENERATION_DISABLED', 'false')
        clientId = randomUUID()
        trainer = await register('trainer'); athlete = await register('client')
        connected = await register('trainer'); outsider = await register('client')
        await ownerPool!.query(`insert into public.clients(id,trainer_id,auth_user_id,full_name)
          values($1,$2,$3,'Synthetic summary client')`, [clientId, trainer.id, athlete.id])
        await ownerPool!.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',
          [clientId, trainer.id, athlete.id])
      })
      afterEach(async () => {
        try {
          await ownerPool!.query('delete from public.workouts where client_id=$1', [clientId])
          await ownerPool!.query('delete from public.client_trainer_relationships where client_id=$1', [clientId])
          await ownerPool!.query('delete from public.clients where id=$1', [clientId])
          await ownerPool!.query('delete from public.trainers where profile_id=any($1::uuid[])', [profileIds])
          await ownerPool!.query('delete from public.profiles where id=any($1::uuid[])', [profileIds])
        } finally {
          profileIds.length = 0
          vi.restoreAllMocks(); vi.unstubAllEnvs()
          await pool.end()
        }
      })

      it('filters actual SQL source at both period boundaries and rejects an empty current period', async () => {
        await workout('2026-08-07'); await workout('2026-08-09')
        const current = [await workout('2026-08-10'), await workout('2026-08-12')]
        await workout('2026-08-11', 'planned'); await workout('2026-08-11', 'done', true)
        await workout('2026-08-06'); await workout('2026-08-13')
        expect(await summaries.generate(athlete.session, request())).toMatchObject({ cached: false })
        expect(summaryCore.requestYandexSummary).toHaveBeenCalledOnce()
        expect(vi.mocked(summaryCore.requestYandexSummary).mock.calls[0]?.[0]).toMatchObject({
          period: { start: '2026-08-10', end: '2026-08-12' },
          consistency: { completed_workouts: 2, first_workout_date: '2026-08-10', last_workout_date: '2026-08-12' },
          previous_period: {
            period: { start: '2026-08-07', end: '2026-08-09' },
            consistency: { completed_workouts: 2, first_workout_date: '2026-08-07', last_workout_date: '2026-08-09' },
          },
        })
        expect((await ownerPool!.query('select input_stats from public.client_training_summaries where client_id=$1',
          [clientId])).rows).toMatchObject([{ input_stats: { workouts: 4 } }])
        await ownerPool!.query('delete from public.workouts where id=any($1::uuid[])', [current])
        await expect(summaries.generate(athlete.session, request()))
          .rejects.toMatchObject({ status: 422, code: 'no_completed_workouts' })
        expect(summaryCore.requestYandexSummary).toHaveBeenCalledOnce()
      })

      it('keeps native client and current trainer responses private and rejects foreign or missing clients', async () => {
        await workout('2026-08-11')
        await summaries.generate(athlete.session, request())
        const visible = await summaries.list(athlete.session, clientId)
        expect(visible).toHaveLength(1)
        expect(visible[0]).toMatchObject({ client_id: clientId, summary: clientText })
        for (const field of ['trainer_summary', 'input_fingerprint', 'token_usage']) expect(visible[0]).not.toHaveProperty(field)
        expect(JSON.stringify(visible)).not.toContain(trainerText.headline)
        expect((await summaries.list(trainer.session, clientId))[0]).toMatchObject({ trainer_summary: trainerText })
        for (const [actor, target] of [[outsider, clientId], [athlete, randomUUID()]] as const) {
          await expect(summaries.list(actor.session, target)).rejects.toMatchObject({ status: 404, code: 'client_not_found' })
          await expect(summaries.generate(actor.session, { ...request(), clientId: target }))
            .rejects.toMatchObject({ status: 404, code: 'client_not_found' })
        }
        await ownerPool!.query(`update public.client_trainer_relationships set status='disconnected',disconnected_at=now(),disconnected_by=$2
          where client_id=$1 and status='active'`, [clientId, athlete.id])
        await ownerPool!.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)',
          [clientId, connected.id, athlete.id])
        expect((await summaries.list(connected.session, clientId))[0]).toMatchObject({ trainer_summary: trainerText })
        expect(await summaries.generate(connected.session, request())).toMatchObject({ cached: true, data: { trainer_summary: trainerText } })
        await expect(summaries.list(trainer.session, clientId)).rejects.toMatchObject({ code: 'client_not_found' })
        expect(summaryCore.requestYandexSummary).toHaveBeenCalledOnce()
      })

      it('reuses the real fingerprint cache even with force and leaves a cache miss behind the disabled-model gate', async () => {
        await workout('2026-08-11')
        vi.stubEnv('FIT_AI_SUMMARY_GENERATION_DISABLED', 'true')
        await expect(summaries.generate(athlete.session, request()))
          .rejects.toMatchObject({ status: 503, message: 'summary_generation_disabled' })
        expect(summaryCore.requestYandexSummary).not.toHaveBeenCalled()
        vi.stubEnv('FIT_AI_SUMMARY_GENERATION_DISABLED', 'false')
        expect(await summaries.generate(athlete.session, request())).toMatchObject({ cached: false })
        vi.stubEnv('FIT_AI_SUMMARY_GENERATION_DISABLED', 'true')
        const first = await summaries.generate(athlete.session, request(false)) as { cached: boolean; data: Record<string, unknown> }
        expect(first).toMatchObject({ cached: true, data: { summary: clientText } })
        expect(await summaries.generate(athlete.session, request(true))).toEqual(first)
        for (const field of ['trainer_summary', 'input_fingerprint', 'token_usage']) expect(first.data).not.toHaveProperty(field)
        expect((await ownerPool!.query('select id from public.client_training_summaries where client_id=$1', [clientId])).rows).toHaveLength(1)
        expect((await ownerPool!.query('select status,model_calls_today from app_private.training_summary_generation_guards where client_id=$1',
          [clientId])).rows).toEqual([{ status: 'succeeded', model_calls_today: 1 }])
        expect(summaryCore.requestYandexSummary).toHaveBeenCalledOnce()
      })

      it('serializes simultaneous native generation claims into one paid-work reservation', async () => {
        let entered = 0
        let release!: () => void
        const bothEntered = new Promise<void>(resolve => { release = resolve })
        const claim = (actor: Actor) => withYandexActorSession(pool, actor.session, async client => {
          entered += 1
          if (entered === 2) release()
          await bothEntered
          const rows = await client.query<QueryResultRow & { result: { decision: string } }>(`
            select public.claim_training_summary_generation($1,$2::date,$3::date,$4,$5,100,100) result`,
          [clientId, request().periodStart, request().periodEnd, 'a'.repeat(64), randomUUID()])
          return rows[0]!.result.decision
        })
        expect((await Promise.all([claim(athlete), claim(trainer)])).sort()).toEqual(['claimed', 'in_progress'])
        expect((await ownerPool!.query('select status,model_calls_today from app_private.training_summary_generation_guards where client_id=$1',
          [clientId])).rows).toEqual([{ status: 'pending', model_calls_today: 1 }])
        expect(summaryCore.requestYandexSummary).not.toHaveBeenCalled()
      })
    })

    it('keeps Assistant history and actions durable, idempotent and actor-scoped', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(
        'delete from public.assistant_conversations where owner_id = any($1::uuid[])',
        [[ACTOR_ID, MEMBER_TRAINER_ID]],
      )
      await ownerPool.query(
        `delete from public.clients where trainer_id = $1
          and full_name = 'Клиент из Assistant'`,
        [ACTOR_ID],
      )

      const conversation = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => createAssistantConversation(client, 'Проверка Assistant'),
      )
      await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Добавь клиента',
        ))
      await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Добавь клиента',
        ))
      await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Другой текст',
        ))).rejects.toMatchObject({ failure: 'conflict' })

      const responseAction = {
        id: ASSISTANT_ACTION_ID,
        tool: 'create_client_draft',
        status: 'proposed',
        title: 'Новый клиент',
        description: 'Проверьте имя',
        payload: { step: 'confirm' },
      }
      const persisted = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Готов черновик клиента',
          responseAction,
        ))
      const repeated = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Этот текст не заменит сохранённый',
          responseAction,
        ))
      expect(persisted.deduplicated).toBe(false)
      expect(repeated).toMatchObject({
        deduplicated: true,
        content: 'Готов черновик клиента',
      })

      const applied = await withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        applyAssistantAction(
          client,
          ASSISTANT_ACTION_ID,
          { fullName: 'Клиент из Assistant' },
          1,
        ))
      const appliedAgain = await withActorTransaction(
        runtimePool,
        ACTOR_ID,
        (client) => applyAssistantAction(client, ASSISTANT_ACTION_ID, {}, 2),
      )
      expect(applied).toMatchObject({ status: 'applied', version: 2 })
      expect(appliedAgain).toMatchObject({ status: 'applied', version: 2 })
      const createdCount = await ownerPool.query<CountRow>(
        `select count(*)::integer count from public.clients
          where trainer_id = $1 and full_name = 'Клиент из Assistant'`,
        [ACTOR_ID],
      )
      expect(createdCount.rows[0]?.count).toBe(1)

      const ownState = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => ({
        conversations: await listAssistantConversations(client),
        messages: await listAssistantMessages(client, conversation.id),
        actions: await listAssistantActions(client, conversation.id),
      }))
      expect(ownState.conversations).toHaveLength(1)
      expect(ownState.messages).toHaveLength(2)
      expect(ownState.actions).toMatchObject([{
        id: ASSISTANT_ACTION_ID,
        status: 'applied',
        version: 2,
      }])

      const foreignState = await withActorTransaction(
        runtimePool,
        MEMBER_TRAINER_ID,
        async (client) => ({
          conversations: await listAssistantConversations(client),
          messages: await listAssistantMessages(client, conversation.id),
          actions: await listAssistantActions(client, conversation.id),
        }),
      )
      expect(foreignState).toEqual({
        conversations: [],
        messages: [],
        actions: [],
      })
      await expect(withActorTransaction(runtimePool, MEMBER_TRAINER_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          ASSISTANT_TURN_ID,
          'Чужой ответ',
          null,
        ))).rejects.toMatchObject({ failure: 'not_found' })
      await expect(withActorTransaction(runtimePool, '42e33d28-312f-4a22-8789-459de8541199', (client) =>
        createAssistantConversation(client, null)))
        .rejects.toMatchObject({ failure: 'forbidden' })
      await expect(withActorTransaction(runtimePool, ACTOR_ID, (client) =>
        client.query(
          `insert into public.assistant_conversations (owner_id)
            values ($1)`,
          [ACTOR_ID],
        ))).rejects.toMatchObject({ code: '42501' })
    })

    it('lets a client use Assistant only for their own workout and validated program', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(
        'delete from public.assistant_conversations where owner_id = $1',
        [OTHER_ACTOR_ID],
      )
      await ownerPool.query(
        `delete from public.workouts
         where created_by = $1 and notes = 'Клиентская запись из Assistant'`,
        [OTHER_ACTOR_ID],
      )

      const conversation = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => createAssistantConversation(client, 'Моя тренировка'),
      )
      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          CLIENT_ASSISTANT_TURN_ID,
          'Запиши мою тренировку',
        ))
      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          CLIENT_ASSISTANT_TURN_ID,
          'Проверьте тренировку',
          {
            id: CLIENT_ASSISTANT_ACTION_ID,
            tool: 'record_workout',
            status: 'proposed',
            title: 'Моя тренировка',
            description: 'Подтвердите сохранение',
            payload: { clientId: CLIENT_ID, step: 'confirm' },
          },
        ))

      const workout = {
        id: null,
        requestId: CLIENT_ASSISTANT_WORKOUT_REQUEST_ID,
        clientId: CLIENT_ID,
        workoutDate: '2026-09-17',
        startTime: null,
        endTime: null,
        notes: 'Клиентская запись из Assistant',
        exercises: [{
          position: 0,
          source: 'system',
          ref: 'barbell-squat',
          customExerciseId: null,
          name: 'Приседания со штангой',
          muscleGroup: 'legs',
          inputKind: 'strength',
          blockId: 'cdf26086-1e3b-4fba-a46c-d3ff6ee9f5ad',
          blockType: 'single',
          blockPreset: 'set',
          blockRounds: 1,
          restBetweenExercisesSec: 0,
          restBetweenRoundsSec: 90,
          restBetweenSetsSec: 90,
          trainerComment: null,
          sets: [{
            position: 0,
            weightKg: 40,
            reps: 10,
            durationMin: null,
            durationSec: null,
            distanceKm: null,
            rpe: 7,
          }],
        }],
      }
      const applied = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => applyAssistantAction(
          client,
          CLIENT_ASSISTANT_ACTION_ID,
          { workout },
          1,
        ),
      )
      expect(applied).toMatchObject({ status: 'applied', version: 2 })
      const stored = await ownerPool.query<{
        client_id: string
        created_by: string
      } & QueryResultRow>(
        `select client_id, created_by from public.workouts
         where id = $1`,
        [applied.workoutId],
      )
      expect(stored.rows).toEqual([{
        client_id: CLIENT_ID,
        created_by: OTHER_ACTOR_ID,
      }])
      const storedOrigin = await ownerPool.query<{ origin: string } & QueryResultRow>(
        `select origin from public.workouts where id = $1`,
        [applied.workoutId],
      )
      // record_workout dictates an already-done workout, not an AI-authored
      // plan - origin stays manual (see design doc part 1).
      expect(storedOrigin.rows).toEqual([{ origin: 'manual' }])

      // Six sessions is a valid two-week, three-times-per-week program. It
      // guards the flexible generator contract rather than only the legacy
      // 4/8/12-session shapes.
      const programWorkouts = Array.from({ length: 6 }, (_, index) => ({
        ...workout,
        requestId: `ef691fd5-86ee-4740-838c-b37166df7e7${index}`,
        workoutDate: new Date(Date.UTC(2026, 8, 21 + index * 3))
          .toISOString().slice(0, 10),
        notes: 'Клиентская программа из Assistant',
      }))
      // PostgreSQL and the Node test process can differ by a few milliseconds.
      // Keep the synthetic capture safely after the committed workout above.
      const programSourceCapturedAt = new Date(Date.now() + 1_000).toISOString()
      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          CLIENT_ASSISTANT_PROGRAM_TURN_ID,
          'Составь мою программу',
        ))
      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          CLIENT_ASSISTANT_PROGRAM_TURN_ID,
          'Рекомендованный черновик программы',
          {
            id: CLIENT_ASSISTANT_PROGRAM_ACTION_ID,
            tool: 'create_program_draft',
            status: 'proposed',
            title: 'Программа на четыре недели',
            description: 'Проверьте назначения',
            payload: {
              schemaVersion: 'program-v1',
              clientId: CLIENT_ID,
              sourceCapturedAt: programSourceCapturedAt,
              canonicalWorkouts: programWorkouts,
              step: 'confirm',
            },
          },
        ))
      const programApplied = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => applyAssistantAction(
          client,
          CLIENT_ASSISTANT_PROGRAM_ACTION_ID,
          { workouts: programWorkouts },
          1,
        ),
      )
      const programAppliedAgain = await withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => applyAssistantAction(
          client,
          CLIENT_ASSISTANT_PROGRAM_ACTION_ID,
          {},
          2,
        ),
      )
      expect(programApplied).toMatchObject({ status: 'applied', version: 2 })
      expect(programApplied.workoutIds).toHaveLength(6)
      expect(programAppliedAgain).toMatchObject({ status: 'applied', version: 2 })
      const storedProgram = await ownerPool.query<CountRow>(
        `select count(*)::integer count from public.workouts
         where notes = 'Клиентская программа из Assistant'
           and client_id = $1 and created_by = $2`,
        [CLIENT_ID, OTHER_ACTOR_ID],
      )
      expect(storedProgram.rows[0]?.count).toBe(6)
      const storedProgramOrigin = await ownerPool.query<CountRow>(
        `select count(*)::integer count from public.workouts
         where notes = 'Клиентская программа из Assistant' and origin = 'ai'`,
      )
      expect(storedProgramOrigin.rows[0]?.count).toBe(6)

      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        appendAssistantUserMessage(
          client,
          conversation.id,
          CLIENT_ASSISTANT_FORBIDDEN_TURN_ID,
          'Создай клиента',
        ))
      await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        persistAssistantResponse(
          client,
          conversation.id,
          CLIENT_ASSISTANT_FORBIDDEN_TURN_ID,
          'Запрещённое действие',
          {
            id: CLIENT_ASSISTANT_FORBIDDEN_ACTION_ID,
            tool: 'create_client_draft',
            status: 'proposed',
            title: 'Новый клиент',
            description: 'Не должно примениться',
            payload: { step: 'confirm' },
          },
        ))
      await expect(withActorTransaction(
        runtimePool,
        OTHER_ACTOR_ID,
        (client) => applyAssistantAction(
          client,
          CLIENT_ASSISTANT_FORBIDDEN_ACTION_ID,
          { fullName: 'Чужой клиент' },
          1,
        ),
      )).rejects.toMatchObject({ failure: 'forbidden' })

      await ownerPool.query('delete from public.workouts where id = $1', [applied.workoutId])
      await ownerPool.query(
        `delete from public.workouts
         where notes = 'Клиентская программа из Assistant'
           and created_by = $1`,
        [OTHER_ACTOR_ID],
      )
      await ownerPool.query('delete from public.assistant_conversations where id = $1', [conversation.id])
    })

    it('loads client program context and scopes generation leases to the actor', async () => {
      if (ownerPool === undefined || runtimePool === undefined) {
        throw new Error('Database pools are not ready')
      }
      await ownerPool.query(
        'delete from private.assistant_program_generations where id = $1',
        [CLIENT_PROGRAM_JOB_ID],
      )

      const context = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, (client) =>
        loadDatabaseProgramContext(client, {
          id: CLIENT_ID,
          ageYears: 30,
          goal: null,
        }, '2026-09-19'))
      expect(context.context.periodEnd).toBe('2026-09-19')
      expect(context.fingerprint).toMatch(/^[0-9a-f]{64}$/u)

      const claim = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, async (client) => {
        const rows = await client.query<{ result: Record<string, unknown> } & QueryResultRow>(
          'select public.assistant_program_generation_job($1, $2, $3, null) result',
          [CLIENT_PROGRAM_JOB_ID, CLIENT_ID, CLIENT_PROGRAM_JOB_LEASE_ID],
        )
        return rows[0]?.result
      })
      expect(claim).toEqual({ status: 'claimed' })

      const busy = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, async (client) => {
        const rows = await client.query<{ result: Record<string, unknown> } & QueryResultRow>(
          'select public.assistant_program_generation_job($1, $2, $3, null) result',
          [CLIENT_PROGRAM_JOB_ID, CLIENT_ID, CLIENT_PROGRAM_JOB_OTHER_LEASE_ID],
        )
        return rows[0]?.result
      })
      expect(busy).toEqual({ status: 'busy' })

      await expect(withActorTransaction(runtimePool, OUTSIDE_TRAINER_ID, (client) =>
        client.query(
          'select public.assistant_program_generation_job($1, $2, $3, null)',
          [CLIENT_PROGRAM_JOB_ID, CLIENT_ID, CLIENT_PROGRAM_JOB_OTHER_LEASE_ID],
        ))).rejects.toMatchObject({ code: 'PT403' })

      const complete = await withActorTransaction(runtimePool, OTHER_ACTOR_ID, async (client) => {
        const rows = await client.query<{ result: Record<string, unknown> } & QueryResultRow>(
          'select public.assistant_program_generation_job($1, $2, $3, $4::jsonb) result',
          [CLIENT_PROGRAM_JOB_ID, CLIENT_ID, CLIENT_PROGRAM_JOB_LEASE_ID, JSON.stringify({ template: { sessions: [] } })],
        )
        return rows[0]?.result
      })
      expect(complete).toEqual({ status: 'complete', result: { template: { sessions: [] } } })

      await ownerPool.query(
        'delete from private.assistant_program_generations where id = $1',
        [CLIENT_PROGRAM_JOB_ID],
      )
    })

    it('preserves client source timestamps only during a tenant migration restore', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const connection = await ownerPool.connect()
      const migrationClientId = 'fe000000-0000-4000-8000-000000000077'
      try {
        await connection.query('begin')
        await connection.query(
          `insert into public.clients (
             id, trainer_id, full_name, updated_at
           ) values ($1, $2, 'Migration fixture', timestamptz '2026-01-01 00:00:00+00')`,
          [migrationClientId, ACTOR_ID],
        )
        await connection.query(
          "select set_config('fit.tenant_migration_restore', 'on', true)",
        )
        await connection.query(
          `insert into public.client_progress (
             trainer_id, client_id, created_by, recorded_on, weight_kg
           ) values ($1, $2, $1, date '2026-01-01', 70)`,
          [ACTOR_ID, migrationClientId],
        )
        const preserved = await connection.query<{ preserved: boolean } & QueryResultRow>(
          `select updated_at = timestamptz '2026-01-01 00:00:00+00' preserved
           from public.clients where id = $1`,
          [migrationClientId],
        )
        expect(preserved.rows[0]?.preserved).toBe(true)

        await connection.query(
          "select set_config('fit.tenant_migration_restore', 'off', true)",
        )
        await connection.query(
          `insert into public.client_progress (
             trainer_id, client_id, created_by, recorded_on, weight_kg
           ) values ($1, $2, $1, date '2026-01-02', 69)`,
          [ACTOR_ID, migrationClientId],
        )
        const advanced = await connection.query<{ advanced: boolean } & QueryResultRow>(
          `select updated_at > timestamptz '2026-01-01 00:00:00+00' advanced
           from public.clients where id = $1`,
          [migrationClientId],
        )
        expect(advanced.rows[0]?.advanced).toBe(true)
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('manages linked domain-ready rollout assignments as one private batch', async () => {
      if (enrollmentPool === undefined) throw new Error('Database pool is not ready')
      const manager = new DatabaseStageRolloutAssignmentManager(enrollmentPool)

      const inspected = await manager.applyLinkedProfiles('inspect')
      expect(inspected.domainReadyProfiles).toBeGreaterThan(0)
      expect(inspected.linkedProfiles).toBeGreaterThan(0)

      const enabled = await manager.applyLinkedProfiles('enable')
      expect(enabled.rolloutEnabledProfiles).toBe(enabled.linkedProfiles)

      const disabled = await manager.applyLinkedProfiles('disable')
      expect(disabled.rolloutEnabledProfiles).toBe(0)
    })

    it('uses one canonical duration and validates long or overnight workout clocks', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const result = await ownerPool.query<{
        canonical: number; consistent: boolean; contradictory: boolean
        overnight: number; four_hours: number; plausible: boolean; implausible: boolean
        consistent_total: string; contradictory_total: string
      }>(`select
        app_private.canonical_set_duration_seconds(1800, 30) canonical,
        app_private.set_duration_is_consistent(1800, 30) consistent,
        app_private.set_duration_is_consistent(1800, 20) contradictory,
        app_private.workout_elapsed_seconds(null, null, time '23:30', time '00:30') overnight,
        app_private.workout_elapsed_seconds(null, null, time '10:00', time '14:00') four_hours,
        app_private.workout_elapsed_is_plausible(14400) plausible,
        app_private.workout_elapsed_is_plausible(50000) implausible,
        app_private.workout_time_quality(3600, 3500) consistent_total,
        app_private.workout_time_quality(3600, 4000) contradictory_total`)
      expect(result.rows[0]).toMatchObject({
        canonical: 1800, consistent: true, contradictory: false,
        overnight: 3600, four_hours: 14400, plausible: true, implausible: false,
        consistent_total: 'consistent', contradictory_total: 'contradictory',
      })
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        const saved = await connection.query<{ start_time: string; end_time: string }>(`
          update public.workouts set start_time = time '23:30', end_time = time '00:30'
          where id = $1 returning start_time::text, end_time::text`, [ROOT_WORKOUT_ID])
        expect(saved.rows[0]).toMatchObject({ start_time: '23:30:00', end_time: '00:30:00' })
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('never uses a future weight measurement for an earlier workout', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        await connection.query(`insert into public.client_progress
          (trainer_id, client_id, created_by, recorded_on, weight_kg)
          values ($1, $2, $1, date '1900-01-01', 70),
            ($1, $2, $1, date '1900-01-03', 85)`, [ACTOR_ID, CLIENT_ID])
        const result = await connection.query<{ weight: string }>(`
          select app_private.workout_weight_on_date($1, date '1900-01-02')::text weight`, [CLIENT_ID])
        expect(result.rows[0]?.weight).toBe('70.00')
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    it('calculates shadow calories from entered work without changing published v1', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        await connection.query(`insert into public.client_progress
          (trainer_id, client_id, created_by, recorded_on, weight_kg)
          values ($1, $2, $1, date '2026-08-20', 70)
          on conflict (client_id, recorded_on) where deleted_at is null
          do update set weight_kg = excluded.weight_kg`, [ACTOR_ID, CLIENT_ID])
        await connection.query(`update public.workouts set status = 'done',
          start_time = time '10:00', end_time = time '11:00',
          completed_at = timestamptz '2026-08-20 11:00:00+00'
          where id = $1`, [ROOT_WORKOUT_ID])
        await connection.query(`update public.workout_sets set
          fact_duration_sec = 3600, fact_duration_source = 'entered',
          fact_distance_km = 10, fact_distance_source = 'entered',
          fact_rpe = 9, fact_rpe_source = 'planned',
          confirmed_at = timestamptz '2026-08-20 11:00:00+00'
          where id = $1`, [ROOT_WORKOUT_SET_ID])
        const read = async () => {
          const result = await connection.query<{
            active_calories_kcal: number | null
            calorie_v2_shadow_kcal: number | null
            calorie_v2_shadow_reason: string | null
            calorie_v2_shadow_details: { segments: Array<{ met: number }> }
          }>(`select active_calories_kcal, calorie_v2_shadow_kcal,
              calorie_v2_shadow_reason, calorie_v2_shadow_details
            from public.workouts where id = $1`, [ROOT_WORKOUT_ID])
          return result.rows[0]!
        }
        const running = await read()
        expect(running.calorie_v2_shadow_reason).toBeNull()
        expect(running.calorie_v2_shadow_kcal).toBe(610)
        expect(running.calorie_v2_shadow_details.segments[0]?.met).toBe(9.3)
        const publishedV1 = running.active_calories_kcal
        expect(publishedV1).toBeGreaterThan(0)

        await connection.query(`update public.workout_exercises
          set exercise_ref = 'stationary-bike', exercise_name = 'Велотренажёр'
          where id = $1`, [ROOT_WORKOUT_EXERCISE_ID])
        const bike = await read()
        expect(bike.calorie_v2_shadow_kcal).toBe(425)
        expect(bike.calorie_v2_shadow_details.segments[0]?.met).toBe(6.8)
        // Changing bike distance alone cannot change the intensity estimate.
        await connection.query(`update public.workout_sets set fact_distance_km = 30
          where id = $1`, [ROOT_WORKOUT_SET_ID])
        expect((await read()).calorie_v2_shadow_kcal).toBe(425)
        expect((await read()).active_calories_kcal).toBe(publishedV1)

        await connection.query(`update public.workout_sets set fact_duration_source = 'planned'
          where id = $1`, [ROOT_WORKOUT_SET_ID])
        const missing = await read()
        expect(missing.calorie_v2_shadow_kcal).toBeNull()
        expect(missing.calorie_v2_shadow_reason).toBe('missing_activity_duration')

        // Confirming the same numeric time as an actual result must restore
        // the estimate without making the person change their 60-minute plan.
        await connection.query(`update public.workout_sets set fact_duration_source = 'entered'
          where id = $1`, [ROOT_WORKOUT_SET_ID])
        const reentered = await read()
        expect(reentered.calorie_v2_shadow_reason).toBeNull()
        expect(reentered.calorie_v2_shadow_kcal).toBe(425)
        expect(reentered.active_calories_kcal).toBe(publishedV1)
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })

    describe('workout-scoped personal records', () => {
      let recordClientId: string
      let recordClientActorId: string
      const read = (actorId: string, workoutId: string) => {
        if (runtimePool === undefined) throw new Error('Database pool is not ready')
        return withActorTransaction(runtimePool, actorId, async (client) => {
          const rows = await client.query<JsonResultRow>(
            'select public.list_workout_personal_records($1) result', [workoutId])
          return rows[0]?.result
        })
      }
      const seed = async (day: number, inputKind: string, ref: string,
        sets: Array<{ weight?: number; reps?: number; seconds?: number; distance?: number; confirmed?: boolean }>,
        author = ACTOR_ID, deleted = false) => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        const id = randomUUID()
        await ownerPool.query(`insert into public.workouts
          (id, trainer_id, client_id, created_by, workout_date, status, completed_at, deleted_at)
          values ($1, $2, $3, $4, date '2020-01-01' + $5::integer, 'done',
            timestamptz '2020-01-01 12:00:00Z' + $5::integer * interval '1 day',
            case when $6 then timestamptz '2020-06-01 12:00:00Z' else null end)`,
        [id, ACTOR_ID, recordClientId, author, day, deleted])
        for (const [position, set] of sets.entries()) {
          const exerciseId = randomUUID()
          // Deliberately repeat the ref in multiple exercise rows.
          await ownerPool.query(`insert into public.workout_exercises
            (id, workout_id, trainer_id, client_id, position, exercise_source,
              exercise_ref, exercise_name, muscle_group, input_kind)
            values ($1, $2, $3, $4, $5, 'system', $6, 'Record exercise', 'other', $7)`,
          [exerciseId, id, ACTOR_ID, recordClientId, position, ref, inputKind])
          await ownerPool.query(`insert into public.workout_sets
            (workout_exercise_id, trainer_id, client_id, position, fact_weight_kg,
              fact_reps, fact_duration_sec, fact_distance_km, confirmed_at)
            values ($1, $2, $3, 0, $4, $5, $6, $7,
              case when $8 then timestamptz '2020-01-01 12:00:00Z' else null end)`,
          [exerciseId, ACTOR_ID, recordClientId, set.weight ?? null, set.reps ?? null,
            set.seconds ?? null, set.distance ?? null, set.confirmed !== false])
        }
        return id
      }
      beforeEach(async () => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        recordClientId = randomUUID()
        recordClientActorId = randomUUID()
        await ownerPool.query("insert into public.profiles (id, account_role) values ($1, 'client')", [recordClientActorId])
        await ownerPool.query(`insert into public.clients
          (id, trainer_id, auth_user_id, full_name, gender, age_years, height_cm)
          values ($1, $2, $3, 'Record fixture', 'female', 30, 170)`,
        [recordClientId, ACTOR_ID, recordClientActorId])
        await ownerPool.query(`insert into public.client_trainers (client_id, trainer_id)
          values ($1, $2), ($1, $3)`, [recordClientId, ACTOR_ID, MEMBER_TRAINER_ID])
        await ownerPool.query('insert into public.client_trainer_relationships(client_id,trainer_id,connected_by) values($1,$2,$3)', [recordClientId, ACTOR_ID, recordClientActorId])
      })
      afterEach(async () => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        await ownerPool.query('delete from public.workouts where client_id = $1', [recordClientId])
        await ownerPool.query('delete from public.client_trainers where client_id = $1', [recordClientId])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id = $1', [recordClientId])
        await ownerPool.query('delete from public.clients where id = $1', [recordClientId])
        await ownerPool.query('delete from public.profiles where id = $1', [recordClientActorId])
      })

      it('returns an old record after more than twenty newer results, using the correct volume set', async () => {
        if (runtimePool === undefined) throw new Error('Database pool is not ready')
        await seed(0, 'strength', 'record-strength', [{ weight: 50, reps: 5 }])
        const id = await seed(1, 'strength', 'record-strength', [
          { weight: 80, reps: 3 }, { weight: 60, reps: 10 }, { weight: 200, reps: 20, confirmed: false },
        ])
        for (let day = 2; day <= 22; day++) await seed(day, 'strength', 'record-strength', [{ weight: 90, reps: 10 }])
        const page = await withActorTransaction(runtimePool, ACTOR_ID, async (client) => {
          const rows = await client.query<JsonResultRow>(
            'select public.list_exercise_progress($1, $2, 20, null, null) result',
            [recordClientId, 'record-strength'])
          return rows[0]?.result as { items: Array<{ workoutId: string }>; nextCursor: unknown; totalCount: number }
        })
        expect(page.totalCount).toBe(23)
        expect(page.items).toHaveLength(20)
        expect(page.items.some((item) => item.workoutId === id)).toBe(false)
        expect(page.nextCursor).not.toBeNull()
        expect(await read(ACTOR_ID, id)).toEqual([
          { exerciseRef: 'record-strength', exerciseName: 'Record exercise', inputKind: 'strength', metric: 'weight', primaryValue: 80, weightKg: 80, reps: 3 },
          { exerciseRef: 'record-strength', exerciseName: 'Record exercise', inputKind: 'strength', metric: 'weight_reps', primaryValue: 600, weightKg: 60, reps: 10 },
        ])
      })

      it.each([
        ['reps', { reps: 10 }, { reps: 12 }, 12],
        ['duration', { seconds: 60 }, { seconds: 90 }, 90],
        ['distance', { distance: 1.5 }, { distance: 2.5 }, 2.5],
      ] as const)('preserves first-result, tie, deleted-history and confirmed %s semantics', async (kind, baseline, improved, value) => {
        const first = await seed(0, kind, 'record-primary', [baseline])
        expect(await read(ACTOR_ID, first)).toEqual([])
        const tie = await seed(1, kind, 'record-primary', [baseline])
        expect(await read(ACTOR_ID, tie)).toEqual([])
        await seed(2, kind, 'record-primary', [{ reps: 100, seconds: 1000, distance: 100 }], ACTOR_ID, true)
        const better = await seed(3, kind, 'record-primary', [improved])
        expect(await read(ACTOR_ID, better)).toEqual([
          { exerciseRef: 'record-primary', exerciseName: 'Record exercise', inputKind: kind,
            metric: 'primary', primaryValue: value, weightKg: null, reps: null },
        ])
        const unconfirmed = await seed(4, kind, 'record-primary', [{ ...improved, confirmed: false }])
        expect(await read(ACTOR_ID, unconfirmed)).toEqual([])
      })

      it('enforces workout author/client/tenant access while comparing shared history', async () => {
        await seed(0, 'reps', 'record-access', [{ reps: 5 }], MEMBER_TRAINER_ID)
        const id = await seed(1, 'reps', 'record-access', [{ reps: 10 }])
        expect(await read(recordClientActorId, id)).toEqual(await read(ACTOR_ID, id))
        expect(await read(ACTOR_ID, id)).toHaveLength(1)
        await expect(read(MEMBER_TRAINER_ID, id)).rejects.toMatchObject({ message: 'workout_forbidden' })
        await expect(read(OUTSIDE_TRAINER_ID, id)).rejects.toMatchObject({ message: 'workout_forbidden' })
        const clientAuthored = await seed(2, 'reps', 'record-access', [{ reps: 15 }], recordClientActorId)
        await expect(read(MEMBER_TRAINER_ID, clientAuthored)).rejects.toMatchObject({ message: 'workout_forbidden' })
        expect(await read(ACTOR_ID, clientAuthored)).toHaveLength(1)
        await expect(read(ACTOR_ID, randomUUID())).rejects.toMatchObject({ message: 'workout_forbidden' })
        const deleted = await seed(3, 'reps', 'record-access', [{ reps: 20 }], ACTOR_ID, true)
        await expect(read(ACTOR_ID, deleted)).rejects.toMatchObject({ message: 'workout_forbidden' })
      })

      it('grants runtime execution without PUBLIC or reader access', async () => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        const result = await ownerPool.query<{ runtime: boolean; reader: boolean; public_grant: boolean; definer: boolean; config: string[] }>(`
          select has_function_privilege('fit_api', oid, 'EXECUTE') runtime,
            has_function_privilege('fit_datalens', oid, 'EXECUTE') reader,
            exists (select 1 from aclexplode(proacl) where grantee = 0) public_grant,
            prosecdef definer, proconfig config
          from pg_proc where oid = 'public.list_workout_personal_records(uuid)'::regprocedure`)
        expect(result.rows[0]).toEqual({ runtime: true, reader: false, public_grant: false,
          definer: true, config: ['search_path=""'] })
      })

      it('reads records through a real app session and rejects the revoked session', async () => {
        if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pool is not ready')
        await seed(0, 'reps', 'record-session', [{ reps: 5 }])
        const id = await seed(1, 'reps', 'record-session', [{ reps: 10 }])
        const token = randomBytes(32).toString('base64url')
        const hash = hashPilotSessionToken(token)
        await ownerPool.query(`insert into app_private.profile_rollout_assignments
          (profile_id, target_backend, access_mode, enabled) values ($1, 'yandex', 'read_write', true)`, [recordClientActorId])
        await ownerPool.query(`insert into app_private.yandex_app_sessions
          (token_sha256, profile_id, access_mode, expires_at)
          values ($1, $2, 'read_write', now() + interval '1 hour')`, [hash, recordClientActorId])
        const reader = new DatabasePilotProgressData(runtimePool)
        const session = { accessMode: 'read_write' as const, token }
        expect(await reader.readWorkoutRecords(session, id)).toEqual(await read(recordClientActorId, id))
        await expect(reader.readWorkoutRecords(session, randomUUID())).rejects.toMatchObject({ failure: 'forbidden' })
        await ownerPool.query('update app_private.yandex_app_sessions set revoked_at = now() where token_sha256 = $1', [hash])
        await expect(reader.readWorkoutRecords(session, id)).rejects.toBeInstanceOf(YandexAppSessionInvalidError)
      })

      it('uses completed-at then UUID ordering and excludes planned targets', async () => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        const ids = [await seed(0, 'reps', 'record-order', [{ reps: 1 }]),
          await seed(0, 'reps', 'record-order', [{ reps: 1 }]),
          await seed(0, 'reps', 'record-order', [{ reps: 1 }])].sort()
        const [before, target, after] = ids
        if (before === undefined || target === undefined || after === undefined) throw new Error('Missing fixture')
        for (const [id, reps] of [[before, 5], [target, 10], [after, 100]] as const) {
          await ownerPool.query(`update public.workout_sets set fact_reps = $2
            where workout_exercise_id in (select id from public.workout_exercises where workout_id = $1)`, [id, reps])
        }
        expect(await read(ACTOR_ID, before)).toEqual([])
        expect(await read(ACTOR_ID, target)).toEqual([expect.objectContaining({ primaryValue: 10 })])
        await ownerPool.query("update public.workouts set status = 'planned', completed_at = null where id = $1", [target])
        expect(await read(ACTOR_ID, target)).toEqual([])
      })

      it('rolls back and reapplies the additive read function without modifying facts', async () => {
        if (ownerPool === undefined) throw new Error('Database pool is not ready')
        const id = await seed(0, 'reps', 'record-rollback', [{ reps: 10 }])
        const [up, down] = (await readFile(new URL('../../db/migrations/000136_workout_personal_records.sql', import.meta.url), 'utf8'))
          .split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('Incomplete migration')
        const connection = await ownerPool.connect()
        try {
          await connection.query('begin')
          await connection.query(down)
          expect((await connection.query<{ result: string | null }>("select to_regprocedure('public.list_workout_personal_records(uuid)') result")).rows[0]?.result).toBeNull()
          await connection.query(up)
          expect((await connection.query<{ count: number }>('select count(*)::integer count from public.workouts where id = $1', [id])).rows[0]?.count).toBe(1)
        } finally {
          await connection.query('rollback')
          connection.release()
        }
        expect(await read(ACTOR_ID, id)).toEqual([])
      })
    })

    it('uses bounded activity MET bands and never infers bike intensity from distance', async () => {
      if (ownerPool === undefined) throw new Error('Database pool is not ready')
      const values = await ownerPool.query<{
        walk_slow: string; walk_fast: string; row_moderate: string
        row_fast: string; bike: string; bike_rpe: string
        recovery: string; custom: string
      }>(`select
        app_private.calorie_v2_met('walking', 3, null)::text walk_slow,
        app_private.calorie_v2_met('walking', 6, null)::text walk_fast,
        app_private.calorie_v2_met('rowing-machine', 6, null)::text row_moderate,
        app_private.calorie_v2_met('rowing-machine', 10, null)::text row_fast,
        app_private.calorie_v2_met('stationary-bike', 100, null)::text bike,
        app_private.calorie_v2_met('stationary-bike', null, 9)::text bike_rpe,
        app_private.calorie_v2_met('recovery', null, null)::text recovery,
        app_private.calorie_v2_met(
          app_private.calorie_v2_activity('custom', 'stationary-bike', 'cardio', 'set'),
          null, null)::text custom`)
      expect(values.rows[0]).toEqual({
        walk_slow: '2.30', walk_fast: '4.80', row_moderate: '5.00',
        row_fast: '7.30', bike: '6.80', bike_rpe: '7.34',
        recovery: '2.30', custom: '4.00',
      })
    })
    it('nutrition: migration down/up restores RLS and least-privilege grants without changing committed test data', async () => {
      if (ownerPool === undefined) throw new Error('Database pool not ready')
      const [analyticsUp, analyticsDown] = (await readFile(new URL('../../db/migrations/000199_private_analytics_explorer.sql', import.meta.url), 'utf8')).split('-- Down Migration')
      if (analyticsUp === undefined || analyticsDown === undefined) throw new Error('analytics migration sections missing')
      const migrationUrl = new URL('../../db/migrations/000142_nutrition_diary.sql', import.meta.url)
      const [up, down] = (await readFile(migrationUrl, 'utf8')).split('-- Down Migration')
      if (up === undefined || down === undefined) throw new Error('migration sections are missing')
      const connection = await ownerPool.connect()
      try {
        await connection.query('begin')
        // Roll back dependent analytics views before the diary they reference.
        await connection.query(analyticsDown)
        await connection.query(down)
        expect((await connection.query("select to_regclass('public.nutrition_entries') entries")).rows).toEqual([{ entries: null }])
        await connection.query(up)
        await connection.query(analyticsUp)
        expect((await connection.query(`select
          (select bool_and(relrowsecurity) from pg_class where oid in
            ('public.nutrition_entries'::regclass, 'public.nutrition_consents'::regclass, 'app_private.nutrition_food_catalog'::regclass)) rls,
          has_table_privilege('fit_api', 'public.nutrition_entries', 'DELETE') hard_delete,
          has_column_privilege('fit_api', 'public.nutrition_entries', 'owner_id', 'UPDATE') change_owner,
          has_column_privilege('fit_api', 'public.nutrition_entries', 'calories', 'UPDATE') edit_values,
          has_table_privilege('fit_api', 'app_private.nutrition_food_catalog', 'UPDATE,DELETE') change_catalog`)).rows)
          .toEqual([{ rls: true, hard_delete: false, change_owner: false, edit_values: true, change_catalog: false }])
      } finally {
        await connection.query('rollback')
        connection.release()
      }
    })
    it('nutrition native migration down/up retains protected functions and denies direct binding table privileges', async () => {
      if (ownerPool === undefined) throw new Error('Database pool not ready')
      const [up, down] = (await readFile(new URL('../../db/migrations/000143_nutrition_native_cohort.sql', import.meta.url), 'utf8')).split('-- Down Migration')
      if (up === undefined || down === undefined) throw new Error('migration sections are missing')
      const client = await ownerPool.connect()
      try {
        await client.query('begin')
        await client.query(down)
        expect((await client.query("select to_regclass('app_private.nutrition_native_bindings') bindings")).rows).toEqual([{ bindings: null }])
        await client.query(up)
        expect((await client.query(`select
          has_table_privilege('fit_api', 'app_private.nutrition_native_bindings', 'SELECT,INSERT,UPDATE,DELETE') direct,
          has_function_privilege('fit_api', 'app_private.bind_nutrition_for_yandex_login(text,text,text)', 'EXECUTE') bind,
          has_function_privilege('fit_api', 'app_private.nutrition_login_for_profile(uuid,text)', 'EXECUTE') decision,
          has_function_privilege('public', 'app_private.bind_nutrition_for_yandex_login(text,text,text)', 'EXECUTE') public_bind`)).rows)
          .toEqual([{ direct: false, bind: true, decision: true, public_bind: false }])
      } finally { await client.query('rollback'); client.release() }
    })

    it('nutrition fourth-client migration down/up keeps bindings, function identity and restricted privileges', async () => {
      if (ownerPool === undefined) throw new Error('Database pool not ready')
      const [up, down] = (await readFile(new URL('../../db/migrations/000144_nutrition_fourth_client.sql', import.meta.url), 'utf8')).split('-- Down Migration')
      if (up === undefined || down === undefined) throw new Error('migration sections are missing')
      const client = await ownerPool.connect()
      const inspect = `select p.oid, p.prosecdef protected, pg_get_functiondef(p.oid) definition,
        has_function_privilege('fit_api', p.oid, 'EXECUTE') runtime,
        has_function_privilege('public', p.oid, 'EXECUTE') public_bind
        from pg_proc p where p.oid='app_private.bind_nutrition_for_yandex_login(text,text,text)'::regprocedure`
      try {
        await client.query('begin')
        // Historical144 is tested against its own Up, not the newest cap5.
        await client.query(up)
        const before = (await client.query<{ oid: number; protected: boolean; definition: string; runtime: boolean; public_bind: boolean }>(inspect)).rows[0]!
        expect(before.definition).toContain('then 4 else 2 end')
        await client.query(down)
        const restored = (await client.query<{ oid: number; definition: string }>(inspect)).rows[0]!
        expect(restored.oid).toBe(before.oid)
        expect(restored.definition).toContain('then 3 else 2 end')
        await client.query(up)
        expect((await client.query(inspect)).rows).toEqual([before])
        expect(before.protected).toBe(true)
        expect(before.runtime).toBe(true)
        expect(before.public_bind).toBe(false)
      } finally { await client.query('rollback'); client.release() }
    })

    it('nutrition native bindings: verified subject, immutable role, exact seven bounds, no consent or identity mutations', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools not ready')
      const ids = Array.from({ length: 9 }, () => randomUUID())
      const subjects = ids.map(() => randomBytes(32).toString('hex'))
      const logins = ids.map(() => randomBytes(32).toString('hex'))
      const clientCards = ids.map(() => randomUUID())
      const pilot: NutritionPilot = { clients: logins.slice(0, 5), trainers: logins.slice(5, 7), native: true }
      const binder = new DatabaseNutritionAutoActivator(runtimePool, pilot)
      const token = randomBytes(32).toString('base64url')
      try {
        for (const [index, id] of ids.entries()) {
          const role = index === 5 || index === 6 || index === 8 ? 'trainer' : 'client'
          await ownerPool.query('insert into public.profiles (id, first_name, account_role) values ($1, $2, $3)', [id, 'Nutrition native synthetic', role])
          if (role === 'trainer') await ownerPool.query('insert into public.trainers (profile_id) values ($1)', [id])
          else await ownerPool.query('insert into public.clients (id, trainer_id, auth_user_id, full_name) values ($1, $2, $2, $3)', [clientCards[index], id, 'Nutrition native synthetic'])
          await ownerPool.query("insert into app_private.auth_identities (provider, provider_subject_sha256, profile_id) values ('yandex', $1, $2)", [subjects[index], id])
          await ownerPool.query("insert into app_private.profile_rollout_assignments (profile_id, target_backend, access_mode, enabled) values ($1, 'yandex', 'read_write', true)", [id])
        }
        expect(await binder.bind(subjects[8]!, logins[0]!)).toEqual({ bound: false })
        expect(await binder.bind(subjects[0]!, logins[5]!)).toEqual({ bound: false })
        expect(await binder.bind(subjects[7]!, logins[7]!)).toEqual({ bound: false })
        const priorSix = { ...pilot, clients: pilot.clients.slice(0, 4) }
        expect(await new DatabaseNutritionAutoActivator(runtimePool, priorSix).bind(subjects[4]!, logins[4]!)).toEqual({ bound: false })
        for (let i = 0; i < 7; i++) expect(await binder.bind(subjects[i]!, logins[i]!)).toEqual({ bound: true })
        expect(await binder.bind(subjects[0]!, logins[0]!)).toEqual({ bound: true })
        expect(await binder.bind(subjects[1]!, logins[0]!)).toEqual({ bound: false })
        expect(await binder.bind(subjects[0]!, logins[1]!)).toEqual({ bound: false })
        const connection = await runtimePool.connect()
        try {
          expect(await connection.query('select app_private.bind_nutrition_for_yandex_login($1, $2, $3) bound',
            [subjects[7], logins[7], 'client'])).toEqual([{ bound: false }])
          expect(await connection.query('select app_private.bind_nutrition_for_yandex_login($1, $2, $3) bound',
            [subjects[8], logins[8], 'trainer'])).toEqual([{ bound: false }])
          await expect(connection.query('select * from app_private.nutrition_native_bindings')).rejects.toThrow(/permission denied/)
        } finally { connection.release() }
        expect((await ownerPool.query('select count(*)::int count from app_private.nutrition_native_bindings where profile_id=any($1::uuid[])', [ids])).rows).toEqual([{ count: 7 }])
        const auditConnection = await ownerPool.connect()
        const auditClient: DatabaseClient = { query: async <Row extends QueryResultRow>(sql: string, values: readonly unknown[] = []) =>
          (await auditConnection.query<Row>(sql, [...values])).rows }
        try {
          expect(await inspectNutritionBindings(auditClient, pilot.clients, pilot.trainers))
            .toEqual({ boundClients: 5, boundTrainers: 2, outside: 0 })
          // A replaced login cannot silently consume the fifth slot: audit
          // refuses it and leaves all bindings and user records untouched.
          await expect(inspectNutritionBindings(auditClient, [...pilot.clients.slice(0, 4), logins[7]!], pilot.trainers))
            .rejects.toThrow('nutrition_binding_capacity_conflict')
        } finally { auditConnection.release() }
        expect((await ownerPool.query('select count(*)::int count from public.nutrition_consents where owner_id=any($1::uuid[])', [ids])).rows).toEqual([{ count: 0 }])
        expect((await ownerPool.query("select count(*)::int count from app_private.auth_identities where profile_id=any($1::uuid[]) and provider='yandex'", [ids])).rows).toEqual([{ count: 9 }])
        expect((await ownerPool.query<{ id: string; account_role: string }>('select id, account_role from public.profiles where id=any($1::uuid[])', [ids])).rows)
          .toEqual(expect.arrayContaining(ids.map((id, index) => ({ id, account_role: [5, 6, 8].includes(index) ? 'trainer' : 'client' }))))
        // Actual populated bindings survive cap5 -> cap4 -> cap5 with the same
        // function OID and grants. Production rollback uses config only, not Down.
        const [up, down] = (await readFile(new URL('../../db/migrations/000146_nutrition_fifth_client.sql', import.meta.url), 'utf8')).split('-- Down Migration')
        if (up === undefined || down === undefined) throw new Error('migration sections are missing')
        const migrationClient = await ownerPool.connect()
        try {
          await migrationClient.query('begin')
          const inspect = `select p.oid, p.prosecdef protected, pg_get_functiondef(p.oid) definition,
            has_function_privilege('fit_api', p.oid, 'EXECUTE') runtime,
            has_function_privilege('public', p.oid, 'EXECUTE') public_bind
            from pg_proc p where p.oid='app_private.bind_nutrition_for_yandex_login(text,text,text)'::regprocedure`
          const before = (await migrationClient.query<{ oid: number; definition: string; protected: boolean; runtime: boolean; public_bind: boolean }>(inspect)).rows[0]!
          expect(before).toMatchObject({ protected: true, runtime: true, public_bind: false })
          expect(before.definition).toContain('then 5 else 2 end')
          await migrationClient.query(down)
          const lower = (await migrationClient.query<{ oid: number; definition: string }>(inspect)).rows[0]!
          expect(lower.oid).toBe(before.oid)
          expect(lower.definition).toContain('then 4 else 2 end')
          expect((await migrationClient.query('select count(*)::int count from app_private.nutrition_native_bindings where profile_id=any($1::uuid[])', [ids])).rows).toEqual([{ count: 7 }])
          expect((await migrationClient.query('select app_private.bind_nutrition_for_yandex_login($1, $2, $3) bound', [subjects[4], logins[4], 'client'])).rows).toEqual([{ bound: true }])
          await migrationClient.query(up)
          expect((await migrationClient.query(inspect)).rows).toEqual([before])
        } finally { await migrationClient.query('rollback'); migrationClient.release() }
        const fourthIssued = await new DatabaseYandexAppSessionIssuer(runtimePool, undefined, pilot).issue(subjects[3]!)
        expect(fourthIssued?.profile.experiments.nutrition).toBe(true)
        if (fourthIssued === undefined) throw new Error('Fourth synthetic client session was not issued')
        expect((await new DatabaseYandexAppSessionReader(runtimePool, { ...pilot, clients: pilot.clients.slice(0, 3) }).read(fourthIssued.session.token)).profile.experiments.nutrition).toBe(false)
        const fifthIssued = await new DatabaseYandexAppSessionIssuer(runtimePool, undefined, pilot).issue(subjects[4]!)
        if (fifthIssued === undefined) throw new Error('Fifth synthetic client session was not issued')
        expect(fifthIssued.profile.experiments.nutrition).toBe(true)
        expect((await new DatabaseYandexAppSessionReader(runtimePool, priorSix).read(fifthIssued.session.token)).profile.experiments.nutrition).toBe(false)
        const issued = await new DatabaseYandexAppSessionIssuer(runtimePool, undefined, pilot).issue(subjects[0]!)
        expect(issued?.profile.experiments.nutrition).toBe(true)
        if (issued === undefined) throw new Error('Synthetic native session was not issued')
        expect((await new DatabaseYandexAppSessionReader(runtimePool, pilot).read(issued.session.token)).profile.experiments.nutrition).toBe(true)
        expect((await new DatabaseYandexAppSessionReader(runtimePool).read(issued.session.token)).profile.experiments.nutrition).toBeUndefined()
        await ownerPool.query("insert into app_private.yandex_app_sessions (token_sha256, profile_id, expires_at) values ($1, $2, now() + interval '1 hour')", [hashPilotSessionToken(token), ids[0]])
        await withYandexAppSessionTransaction(runtimePool, hashPilotSessionToken(token)!, async client => {
          expect(await nutritionProfileAllowed(client, pilot, ids[0]!, 'client')).toBe(true)
          expect(await nutritionProfileAllowed(client, pilot, ids[0]!, 'trainer')).toBe(false)
          expect(await nutritionProfileAllowed(client, null, ids[0]!, 'client')).toBe(false)
        })
        await ownerPool.query('delete from app_private.auth_identities where profile_id=$1', [ids[0]])
        const check = await ownerPool.query('select app_private.nutrition_login_for_profile($1, $2) login_hash', [ids[0], 'client'])
        expect(check.rows).toEqual([{ login_hash: null }])
      } finally {
        await ownerPool.query('delete from public.clients where id=any($1::uuid[])', [clientCards])
        await ownerPool.query('delete from public.trainers where profile_id=any($1::uuid[])', [ids])
        await ownerPool.query('delete from public.profiles where id=any($1::uuid[])', [ids])
      }
    })

    it('nutrition: snapshots, replay, cross-role RLS, per-connection consent and independent pilot', async () => {
      if (ownerPool === undefined || runtimePool === undefined) throw new Error('Database pools not ready')
      const ids = Array.from({ length: 6 }, () => randomUUID())
      const ownerId = ids[0]!, trainerId = ids[3]!, secondTrainerId = ids[4]!
      const clientId = randomUUID()
      const tokens = ids.map(() => randomBytes(32).toString('base64url'))
      const session = (index: number): YandexActorSession => ({ accessMode: 'read_write', token: tokens[index]! })
      const food = parseCatalogFood({ id: 120063, name: 'Курица с рисом', properties: [{
        name: 'Пищевая и энергетическая ценность в 100 г', value: 'белки 9.8 г, жиры 4.2 г, углеводы 18.8 г; 152.2 ккал',
      }] })!
      const catalog: NutritionCatalog = { search: vi.fn().mockResolvedValue({ foods: [food], hasMore: false }), details: vi.fn().mockResolvedValue(food) }
      const diary = new DatabaseNutritionDiary(runtimePool, catalog, { clients: ids.slice(0, 3), trainers: ids.slice(3, 5) })
      const draft: NutritionDraft = { id: randomUUID(), expectedVersion: 0, day: '2026-10-10', meal: 'lunch', grams: 150,
        food: { kind: 'catalog', id: food.id } }
      try {
        for (const [index, id] of ids.entries()) {
          const role = index === 3 || index === 4 ? 'trainer' : 'client'
          await ownerPool.query('insert into public.profiles (id, first_name, account_role) values ($1, $2, $3)', [id, 'Nutrition synthetic', role])
          if (role === 'trainer') await ownerPool.query('insert into public.trainers (profile_id) values ($1)', [id])
          await ownerPool.query("insert into app_private.profile_rollout_assignments (profile_id, target_backend, access_mode, enabled) values ($1, 'yandex', 'read_write', true)", [id])
          await ownerPool.query("insert into app_private.yandex_app_sessions (token_sha256, profile_id, expires_at) values ($1, $2, now() + interval '1 hour')", [hashPilotSessionToken(tokens[index]!), id])
        }
        await diary.search(session(0), 'курица', 1)
        const saved = await diary.save(session(0), draft)
        expect(saved.entry.totals).toEqual({ calories: 228.3, protein: 14.7, fat: 6.3, carbs: 28.2 })
        expect((await diary.save(session(0), draft)).entry).toEqual(saved.entry)
        expect((await diary.day(session(0), draft.day)).entries).toHaveLength(1)
        expect((await diary.day(session(0), '2026-10-11')).lastRecordedDay).toBe(draft.day)
        expect((await diary.day(session(1), draft.day)).entries).toEqual([])
        expect((await diary.day(session(1), draft.day)).lastRecordedDay).toBeNull()
        await expect(diary.save(session(1), { ...draft, id: randomUUID(), food: { kind: 'recent', entryId: draft.id } })).rejects.toThrow('not_found')
        await expect(diary.save(session(3), draft)).rejects.toThrow('forbidden')
        await expect(diary.recent(session(5))).rejects.toThrow('forbidden')
        await expect(new DatabaseNutritionDiary(runtimePool, catalog, null).recent(session(0))).rejects.toThrow('forbidden')
        await expect(diary.save(session(0), { ...draft, grams: 200 })).rejects.toThrow('conflict')
        const edited = await diary.save(session(0), { ...draft, expectedVersion: saved.entry.version, grams: 200 })
        expect(edited.entry.totals.calories).toBe(304.4)
        const removed = await diary.setDeleted(session(0), draft.id, edited.entry.version, true)
        expect((await diary.day(session(0), draft.day)).entries).toEqual([])
        await diary.setDeleted(session(0), draft.id, removed.entry.version, false)
        await ownerPool.query('insert into public.clients (id, trainer_id, auth_user_id, full_name) values ($1, $2, $2, $3)', [clientId, ownerId, 'Nutrition synthetic'])
        await ownerPool.query("insert into public.client_trainer_relationships (client_id, trainer_id, connected_by, connected_at) values ($1, $2, $3, '2026-10-09T10:00Z')", [clientId, trainerId, ownerId])
        await ownerPool.query("insert into public.client_trainers (client_id, trainer_id, joined_at) values ($1, $2, '2026-10-09T10:00Z'), ($1, $3, '2026-10-09T10:00Z')", [clientId, trainerId, secondTrainerId])
        expect((await diary.day(session(3), draft.day, clientId)).access).toBe('locked')
        const connections = await diary.consents(session(0))
        const connection = connections.connections.find((item) => item.trainerId === trainerId)!
        expect(connection.granted).toBe(false)
        await diary.setConsent(session(0), clientId, trainerId, connection.connectionStartedAt, true)
        expect((await diary.day(session(3), draft.day, clientId)).entries).toHaveLength(1)
        await expect(diary.day(session(4), draft.day, clientId)).rejects.toThrow('forbidden')
        await expect(diary.setConsent(session(3), clientId, trainerId, connection.connectionStartedAt, true)).rejects.toThrow('forbidden')
        await withYandexAppSessionTransaction(runtimePool, hashPilotSessionToken(tokens[3]!)!, async (client) => {
          expect(await client.query('select id from public.nutrition_entries where id=$1', [draft.id])).toHaveLength(1)
          expect(await client.query('update public.nutrition_entries set calories=999 where id=$1 returning id', [draft.id])).toEqual([])
        })
        await diary.setConsent(session(0), clientId, trainerId, connection.connectionStartedAt, false)
        expect((await diary.day(session(3), draft.day, clientId)).access).toBe('locked')
        await diary.setConsent(session(0), clientId, trainerId, connection.connectionStartedAt, true)
        await ownerPool.query("update public.client_trainer_relationships set status='disconnected', disconnected_at=now(), disconnected_by=$2 where client_id=$1 and trainer_id=$3", [clientId, ownerId, trainerId])
        await ownerPool.query('delete from public.client_trainers where client_id=$1 and trainer_id=$2', [clientId, trainerId])
        await withYandexAppSessionTransaction(runtimePool, hashPilotSessionToken(tokens[3]!)!, async (client) => {
          expect(await client.query('select id from public.nutrition_entries where id=$1', [draft.id])).toEqual([])
        })
        await ownerPool.query('insert into public.client_trainer_relationships (client_id, trainer_id, connected_by) values ($1, $2, $3)', [clientId, trainerId, ownerId])
        await ownerPool.query('insert into public.client_trainers (client_id, trainer_id) values ($1, $2)', [clientId, trainerId])
        expect((await diary.day(session(3), draft.day, clientId)).access).toBe('locked')
        await expect(diary.setConsent(session(0), clientId, trainerId, connection.connectionStartedAt, true)).rejects.toThrow('conflict')
      } finally {
        await ownerPool.query('delete from public.nutrition_consents where owner_id = $1', [ownerId])
        await ownerPool.query('delete from public.client_trainer_relationships where client_id=$1', [clientId])
        await ownerPool.query('delete from public.clients where id=$1', [clientId])
        await ownerPool.query('delete from public.nutrition_entries where owner_id=any($1::uuid[])', [ids])
        await ownerPool.query('delete from public.trainers where profile_id=any($1::uuid[])', [ids])
        await ownerPool.query('delete from public.profiles where id=any($1::uuid[])', [ids])
      }
    })
  },
)
