import { AccountDataExportDeniedError, type AccountDataExporter } from './account-data-export.js'
import { buildAccountWorkbook } from './account-export-archive.js'
import { readProfileWriteContext, registerCorporateProfileRoutes, type CorporateProfilesStore } from './corporate-profile.js'
import { registerCorporateDutyRoutes, type CorporateDutiesService } from './corporate-duties.js'
import { registerCorporatePersonalRoutes, type CorporatePersonalService } from './corporate-personal.js'
import { ClientProfilePhotoError, readClientPhotoUpload, type PilotClientPhotos } from './client-profile-photo.js'
import { registerTrainerConnectionConfirmationRoutes, type TrainerConnectionConfirmationService } from './trainer-connection-confirmation.js'
import { registerCorporateInvitationRoutes, type CorporateInvitationsService } from './corporate-invitations.js'
import { registerCorporateServiceRoutes, type CorporateServicesService } from './corporate-services.js'
import { readWorkoutTitleRequest } from './workout-title-request.js'
import type { ChatMeetings, MeetingAction } from './chat-meetings.js'
import { registerCorporateAdminRoutes, type CorporateAdminService } from './corporate-admin.js'
import { registerPrivateAnalyticsRoutes, type PrivateAnalyticsService } from './private-analytics.js'
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify'
import { yandexAuthFailureDiagnostics, type YandexAuthStage } from './auth/yandex-auth-diagnostics.js'

import {
  readBearerToken,
  YandexIdentityRejectedError,
  type YandexIdentityProvider,
  type VerifiedYandexIdentity,
  YandexIdentityUnavailableError,
} from './auth/yandex-identity.js'
import {
  YandexOAuthCodeRejectedError,
  type YandexOAuthCodeProvider,
  YandexOAuthCodeUnavailableError,
} from './auth/yandex-oauth-code.js'
import {
  PilotAccessDeniedError,
  PilotSessionInvalidError,
} from './db/yandex-pilot-transaction.js'
import {
  YandexAppSessionDeniedError,
  YandexAppSessionInvalidError,
} from './db/yandex-app-transaction.js'
import { AppFeedbackCommandError } from './app-feedback-command.js'
import { readAppFeedbackRequest } from './app-feedback-request.js'
import { AssistantStateError } from './assistant-state.js'
import {
  readAssistantActionRequest,
  readAssistantConversationRequest,
  readAssistantTurnRequest,
  readAssistantVersionRequest,
} from './assistant-state-request.js'
import { PushNotificationCommandError } from './push-notifications-command.js'
import {
  readNotificationPreferenceRequest,
  readPushNotificationKind,
  readPushSubscriptionEndpointRequest,
  readPushSubscriptionRequest,
} from './push-notifications-request.js'
import { PilotConnectionCommandError } from './connection-commands.js'
import { PilotDomainCommandError } from './domain-commands.js'
import {
  readArchiveRequest,
  readCreateClientCardDraft,
  readClientPreferencesRequest,
  readCustomExerciseDraft,
  readProfileDraft,
  readQuickOwnClientRequest,
  readVersionedClientCardRequest,
  readVersionedCustomExerciseRequest,
} from './domain-request.js'
import type { DatabasePool } from './db/types.js'
import {
  inspectDatabaseReadiness,
  safeDatabaseErrorDiagnostics,
} from './db/database-readiness.js'
import type { PilotClientsReader } from './pilot-clients-reader.js'
import type { PilotAppFeedbackWriter } from './pilot-app-feedback-writer.js'
import type { PilotAssistantState } from './pilot-assistant-state.js'
import type { PilotAssistantTurnRunner } from './pilot-assistant-turn.js'
import type { PilotPushNotifications } from './pilot-push-notifications.js'
import { ChatCommandError, type ChatMessage, type PilotChat } from './pilot-chat.js'
import { readChatImageUpload, type ChatMediaStore } from './chat-media.js'
import type { PilotConnectionsReader } from './pilot-connections-reader.js'
import type { PilotConnectionsWriter } from './pilot-connections-writer.js'
import type { PilotInvitationLinks } from './pilot-invitation-links.js'
import type { PilotLegal } from './pilot-legal.js'
import type { PilotDomainWriter } from './pilot-domain-writer.js'
import { readAthleteSportProfile } from './athlete-sport-profile.js'
import { registerNutritionRoutes, type NutritionDiary } from './nutrition-routes.js'
import type { PilotProfileReader } from './pilot-profile-reader.js'
import type { PilotSessionIssuer } from './pilot-session.js'
import type {
  YandexAppSessionIssuer,
  YandexAppSessionReader,
  YandexAppSessionRevoker,
} from './yandex-app-session.js'
import {
  YandexAuthHandoffError,
  type YandexAuthHandoffService,
} from './yandex-auth-handoff.js'
import {
  YandexNativeRegistrationError,
  type YandexNativeRegistrar,
} from './yandex-native-registration.js'
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
} from './legal-document-versions.js'
import type { PilotTrainingDataReader } from './pilot-training-data-reader.js'
import type { ClientWorkoutStatsReader } from './client-workout-stats.js'
import type { WorkoutHomeReader } from './workout-home-reader.js'
import { TrainerWorkspaceUnavailableError, type PilotTrainerWorkspace } from './pilot-trainer-workspace.js'
import type { PilotProgressData } from './progress-data.js'
import type { PilotWorkoutsWriter } from './pilot-workouts-writer.js'
import type { PilotWorkoutParser } from './pilot-workout-parser.js'
import {
  PilotTrainingSummaryError,
  type PilotTrainingSummaryDiagnostic,
  type PilotTrainingSummaryGenerator,
  type PilotTrainingSummaryPublisher,
  type PilotTrainingSummaryReader,
} from './training-summary.js'
import {
  readLiveCommentRequest,
  readLiveExerciseRequest,
  readLiveOperationRequest,
  readFinishWorkoutRequest,
  readLiveSetRemovalRequest,
  readLivePauseRequest,
  readLiveReorderRequest,
  readLiveMoveRequest,
  readLiveMergeBlockRequest,
  readLiveSetRequest,
} from './live-workout-request.js'
import {
  readExpectedVersion,
  readFavoriteWorkoutExercises,
  readFavoriteWorkoutTitle,
  readSavePlannedWorkoutRequest,
} from './planned-workout-request.js'
import {
  readRescheduleWorkoutRequest,
  readWorkoutCommentRequest,
} from './workout-lifecycle-request.js'
import {
  readWorkoutFeedbackRequest,
  readWorkoutDurationRequest,
  readWorkoutQuestionRequest,
  readWorkoutTrainerResponseRequest,
} from './post-workout-request.js'
import { PilotWorkoutCommandError } from './workout-commands.js'
import {
  WorkoutTemplateError,
  readWorkoutTemplateRequest,
  readWorkoutTemplateVersion,
  type PilotWorkoutTemplates,
} from './workout-templates.js'
import { WorkoutParseError } from './legacy-workout-parser.js'
import { HttpError as SummaryModelError } from './training-summary-core.js'
import { readAssistantProgressRequest } from './assistant-progress-request.js'
import { readYandexActorSession } from './yandex-actor-session.js'
import {
  readVersionedGoalRequest,
  readVersionedGoalStageRequest,
  readVersionedMetricRequest,
  readVersionedProgressRequest,
} from './progress-request.js'
import {
  readVitalMediaBatchRequest,
  readVitalMediaRequest,
  type VitalMediaSigner,
} from './vital-media.js'
import { MAX_TRAINER_CATALOG_PAGE_SIZE, readTrainerProfileDraft, TrainerProfileError, type PilotTrainerProfiles, type TrainerCatalogFilters } from './trainer-profile.js'
import { readTrainerPhotoUpload } from './trainer-profile-media.js'
import { readCustomExercisePhoto } from './custom-exercise-media.js'
import { CustomExercisePhotoError, type PilotCustomExercisePhotos } from './custom-exercise-photo.js'
import {
  TrainerDiscoveryError,
  type PilotTrainerDiscovery,
} from './trainer-discovery.js'
import {
  FavoriteWorkoutsError,
  type PilotFavoriteWorkouts,
} from './favorite-workouts.js'
import {
  TrainerScheduleV2ClaimError,
  type TrainerScheduleV2Claimer,
} from './trainer-schedule-v2-claim.js'
import type { TrainerScheduleV2AutoActivator } from './trainer-schedule-v2-auto-activation.js'
import type { FitLimeAutoActivator } from './fit-lime-auto-activation.js'
import type { AssistantFeatureLinksAutoActivator } from './assistant-feature-links-auto-activation.js'
import { TrainerFinanceError, type PilotTrainerFinance } from './trainer-finance.js'
import {
  readTrainerFinanceManualSessionDraft,
  readTrainerFinancePackageDraft,
  readTrainerFinancePackageUpdate,
  readTrainerFinanceBalanceCorrection,
  readTrainerFinancePaymentDraft,
  readTrainerFinancePaymentUpdate,
  readTrainerFinanceVoidPayment,
  readTrainerFinanceSessionUpdate,
} from './trainer-finance-request.js'

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function readCompatibleYandexActorSession(
  headers: Parameters<typeof readYandexActorSession>[0],
) {
  const session = readYandexActorSession(headers)
  // Keep the legacy read-only credential shape for existing adapters and tests,
  // while allowing the read-write app session to reach the same domain contract.
  return session?.accessMode === 'read_only' ? session.token : session
}

interface BuildAppOptions {
  corporateInvitations?: CorporateInvitationsService
  corporateDuties?: CorporateDutiesService
  corporatePersonal?: CorporatePersonalService
  corporateServices?: CorporateServicesService
  corporateProfiles?: CorporateProfilesStore
  corporateAdmin?: CorporateAdminService
  privateAnalytics?: PrivateAnalyticsService
  nutritionAutoActivator?: import('./nutrition-pilot.js').NutritionAutoActivator
  nutritionDiary?: NutritionDiary
  allowedOrigins?: readonly string[]
  trainerConnectionConfirmation?: TrainerConnectionConfirmationService
  databasePool?: DatabasePool
  identityProvider?: YandexIdentityProvider
  oauthCodeProvider?: YandexOAuthCodeProvider
  pilotAppFeedbackWriter?: PilotAppFeedbackWriter
  pilotAssistantState?: PilotAssistantState
  pilotAssistantTurnRunner?: PilotAssistantTurnRunner
  pilotPushNotifications?: PilotPushNotifications
  chatMeetings?: ChatMeetings
  pilotChat?: PilotChat
  chatMediaStore?: ChatMediaStore
  pilotClientPhotos?: PilotClientPhotos
  pilotCustomExercisePhotos?: PilotCustomExercisePhotos
  pilotClientsReader?: PilotClientsReader
  pilotConnectionsReader?: PilotConnectionsReader
  pilotConnectionsWriter?: PilotConnectionsWriter
  pilotInvitationLinks?: PilotInvitationLinks
  pilotLegal?: PilotLegal
  pilotDomainWriter?: PilotDomainWriter
  pilotProfileReader?: PilotProfileReader
  pilotSessionIssuer?: PilotSessionIssuer
  accountDataExporter?: AccountDataExporter
  pilotTrainingDataReader?: PilotTrainingDataReader
  clientWorkoutStatsReader?: ClientWorkoutStatsReader
  workoutHomeReader?: WorkoutHomeReader
  pilotTrainerWorkspace?: PilotTrainerWorkspace
  pilotProgressData?: PilotProgressData
  pilotWorkoutsWriter?: PilotWorkoutsWriter
  pilotWorkoutTemplates?: PilotWorkoutTemplates
  pilotWorkoutParser?: PilotWorkoutParser
  pilotTrainingSummaryGenerator?: PilotTrainingSummaryGenerator
  pilotTrainingSummaryDiagnostic?: PilotTrainingSummaryDiagnostic
  pilotTrainingSummaryPublisher?: PilotTrainingSummaryPublisher
  pilotTrainingSummaryReader?: PilotTrainingSummaryReader
  yandexAuthHandoffService?: YandexAuthHandoffService
  yandexOnlyAuthEnabled?: boolean
  yandexNativeRegistrar?: YandexNativeRegistrar
  yandexAppSessionIssuer?: YandexAppSessionIssuer
  yandexAppSessionReader?: YandexAppSessionReader
  yandexAppSessionRevoker?: YandexAppSessionRevoker
  vitalMediaSigner?: VitalMediaSigner
  pilotTrainerProfiles?: PilotTrainerProfiles
  pilotTrainerDiscovery?: PilotTrainerDiscovery
  pilotFavoriteWorkouts?: PilotFavoriteWorkouts
  trainerScheduleV2Claimer?: TrainerScheduleV2Claimer
  trainerScheduleV2AutoActivator?: TrainerScheduleV2AutoActivator
  fitLimeAutoActivator?: FitLimeAutoActivator
  assistantFeatureLinksAutoActivator?: AssistantFeatureLinksAutoActivator
  pilotTrainerFinance?: PilotTrainerFinance
  logger?: boolean
  releaseId?: string
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? true,
    // Provisioned Yandex Serverless Containers are suspended while idle and
    // may lose network connections during that suspension. Closing every
    // response socket explicitly is deterministic even when the suspended CPU
    // cannot run an idle timer; the shorter timeout remains a fallback.
    maxRequestsPerSocket: 1,
    keepAliveTimeout: 5_000,
    genReqId: (request) => {
      const supplied = request.headers['x-fit-request-id']
      return typeof supplied === 'string' && uuidPattern.test(supplied)
        ? supplied
        : crypto.randomUUID()
    },
  })
  registerTrainerConnectionConfirmationRoutes(app, options.trainerConnectionConfirmation)
  registerCorporateAdminRoutes(app, options.corporateAdmin)
  registerCorporateProfileRoutes(app, options.corporateProfiles)
  registerPrivateAnalyticsRoutes(app, options.privateAnalytics)
  registerCorporateInvitationRoutes(app, options.corporateInvitations)
  registerCorporateServiceRoutes(app, options.corporateServices)
  registerCorporatePersonalRoutes(app, options.corporatePersonal)
  registerCorporateDutyRoutes(app, options.corporateDuties)
  const allowedOrigins = new Set(options.allowedOrigins ?? [])
  const publicChatMessage = async (message: ChatMessage) => {
    if (!message.image) return { ...message, image: null }
    let url: string | null
    try { url = options.chatMediaStore ? await options.chatMediaStore.sign(message.image.path) : null } catch { url = null }
    return { ...message, image: { url, mimeType: message.image.mimeType, width: message.image.width,
      height: message.image.height, sizeBytes: message.image.sizeBytes } }
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-fit-request-id', request.id)
    if (options.releaseId !== undefined) {
      reply.header('x-fit-release-id', options.releaseId)
    }
    const origin = request.headers.origin
    if (origin !== undefined && !allowedOrigins.has(origin)) {
      return reply.code(403).send({ error: 'origin_not_allowed' })
    }
    if (origin !== undefined && allowedOrigins.has(origin)) {
      reply
        .header('access-control-allow-origin', origin)
        .header('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        .header(
          'access-control-allow-headers',
          'authorization, content-type, x-fit-pilot-session, x-fit-session, x-fit-request-id',
        )
        .header(
          'access-control-expose-headers',
          'x-fit-release-id, x-fit-error-category, x-fit-error-code, x-fit-request-id',
        )
        .header('vary', 'Origin')
    }
    if (request.method === 'OPTIONS') {
      if (origin === undefined) {
        return reply.code(403).send({ error: 'origin_not_allowed' })
      }
      return reply.code(204).send()
    }
  })

  app.get('/health', () => ({
    status: 'ok',
    ...(options.releaseId === undefined ? {} : { releaseId: options.releaseId }),
  }))

  // The Yandex timer calls this route once per minute so a provisioned
  // Serverless Container does not sit idle long enough for its inbound
  // connection to become stale. It deliberately performs no DB or network IO.
  app.post('/internal/warmup', (_request, reply) => reply.code(204).send())

  app.post('/v1/exercise-media/sign', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const command = readVitalMediaRequest(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (options.yandexAppSessionReader === undefined || options.vitalMediaSigner === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      await options.yandexAppSessionReader.read(session.token)
      const signedUrl = await options.vitalMediaSigner.sign(command.path)
      return reply.header('cache-control', 'no-store').send({ signedUrl })
    } catch (error) {
      if (error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/exercise-media/sign-batch', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const command = readVitalMediaBatchRequest(request.body)
    const sessionReader = options.yandexAppSessionReader
    const signer = options.vitalMediaSigner
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (sessionReader === undefined || signer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      await sessionReader.read(session.token)
      const signedUrls = await Promise.all(command.paths.map(async (path) => ({
        path,
        signedUrl: await signer.sign(path),
      })))
      return reply.header('cache-control', 'no-store').send({ signedUrls })
    } catch (error) {
      if (error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/assistant/yandex/parse-workout', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.pilotWorkoutParser === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      return reply.header('cache-control', 'no-store')
        .send(await options.pilotWorkoutParser.parse(session, request.body))
    } catch (error) {
      if (error instanceof PilotSessionInvalidError
        || error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof WorkoutParseError) {
        return reply.code(error.status).send({ error: error.code })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/assistant/yandex/suggest-goal-criteria', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.pilotWorkoutParser?.suggest === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      return reply.header('cache-control', 'no-store')
        .send(await options.pilotWorkoutParser.suggest(session, request.body))
    } catch (error) {
      if (error instanceof PilotSessionInvalidError
        || error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof WorkoutParseError) {
        return reply.code(error.status).send({ error: error.code })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.get('/v1/clients/:clientId/training-summaries', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainingSummaryReader === undefined) {
      return reply.header('x-fit-error-code', 'training_summary_reader_not_configured')
        .code(503).send({ error: 'service_unavailable' })
    }
    try {
      const summaries = await options.pilotTrainingSummaryReader.list(session, clientId)
      return reply.header('cache-control', 'no-store').send({ summaries })
    } catch (error) {
      return sendPilotSummaryError(error, reply)
    }
  })

  app.post('/v1/clients/:clientId/training-summaries/generate', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const command = readAssistantProgressRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)
      || command === undefined || command.clientId !== clientId) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainingSummaryGenerator === undefined) {
      return reply.header('x-fit-error-code', 'training_summary_generation_not_configured')
        .code(503).send({ error: 'service_unavailable' })
    }
    try {
      return reply.header('cache-control', 'no-store').send(
        await options.pilotTrainingSummaryGenerator.generate(session, command),
      )
    } catch (error) {
      return sendPilotSummaryError(error, reply)
    }
  })

  app.post('/v1/clients/:clientId/training-summaries/diagnostic', async (request, reply) => {
    const requestId = request.id
    reply.header('x-fit-request-id', requestId).header('cache-control', 'no-store')
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const command = readAssistantProgressRequest(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)
      || command === undefined || command.clientId !== clientId) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainingSummaryDiagnostic === undefined) {
      return reply.send({
        diagnostic: true, route: 'yandex-main', calls: 0, ready: false,
        code: 'training_summary_database_not_configured', request_id: requestId,
      })
    }
    if (options.pilotTrainingSummaryGenerator === undefined) {
      return reply.send({
        diagnostic: true, route: 'yandex-main', calls: 0, ready: false,
        code: 'training_summary_generation_not_configured', request_id: requestId,
      })
    }
    try {
      const result = await options.pilotTrainingSummaryDiagnostic.diagnose(session, command)
      return reply.send({ ...(result as object), request_id: requestId })
    } catch (error) {
      if (error instanceof PilotTrainingSummaryError) {
        return reply.header('x-fit-error-code', error.code)
          .code(error.status).send({ error: error.code, request_id: requestId })
      }
      if (error instanceof SummaryModelError) {
        return reply.header('x-fit-error-code', error.message)
          .code(error.status).send({ error: error.message, request_id: requestId })
      }
      request.log.error({ requestId, error }, 'training summary diagnostic failed')
      return reply.header('x-fit-error-code', 'diagnostic_internal_error')
        .code(500).send({ error: 'diagnostic_internal_error', request_id: requestId })
    }
  })

  app.post('/v1/training-summaries/:summaryId/publish', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { summaryId } = request.params as { summaryId?: unknown }
    const body = request.body as {
      clientSummary?: unknown
      expectedVersion?: unknown
    } | null
    const clientSummary = body?.clientSummary
    const expectedVersion = body?.expectedVersion
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') {
      return reply.code(403).send({ error: 'read_write_session_required' })
    }
    if (typeof summaryId !== 'string' || !uuidPattern.test(summaryId)
      || typeof clientSummary !== 'object' || clientSummary === null
      || Array.isArray(clientSummary)
      || !Number.isSafeInteger(expectedVersion) || Number(expectedVersion) < 1) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const publisher = options.pilotTrainingSummaryPublisher
    if (publisher === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    try {
      await publisher.publish(
        session,
        summaryId,
        clientSummary as Record<string, unknown>,
        Number(expectedVersion),
      )
      return reply.header('cache-control', 'no-store').code(204).send()
    } catch (error) {
      return sendPilotSummaryError(error, reply)
    }
  })

  app.post('/v1/training-summaries/:summaryId/unpublish', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { summaryId } = request.params as { summaryId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (session.accessMode !== 'read_write') {
      return reply.code(403).send({ error: 'read_write_session_required' })
    }
    if (typeof summaryId !== 'string' || !uuidPattern.test(summaryId)
      || expectedVersion === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const publisher = options.pilotTrainingSummaryPublisher
    if (publisher?.unpublish === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      await publisher.unpublish(session, summaryId, expectedVersion)
      return reply.header('cache-control', 'no-store').code(204).send()
    } catch (error) {
      if (error instanceof PilotSessionInvalidError
        || error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof YandexAppSessionDeniedError) {
        return reply.code(403).send({ error: 'action_not_allowed' })
      }
      if (error instanceof PilotTrainingSummaryError) {
        return reply.code(error.status).send({ error: error.code })
      }
      return sendSafeDatabaseFailure(reply, error, 'Training summary unpublish failed')
    }
  })

  function sendPilotSummaryError(error: unknown, reply: FastifyReply) {
    if (error instanceof PilotSessionInvalidError
      || error instanceof YandexAppSessionInvalidError) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (error instanceof PilotTrainingSummaryError) {
      return reply.header('x-fit-error-code', error.code)
        .code(error.status).send({ error: error.code })
    }
    if (error instanceof SummaryModelError) {
      return reply.header('x-fit-error-code', error.message)
        .code(error.status).send({ error: error.message })
    }
    const code = error instanceof Error ? error.message : 'service_unavailable'
    const modelCodes = new Set([
      'yandex_cloud_timeout', 'yandex_cloud_rate_limited',
      'yandex_cloud_unavailable', 'yandex_cloud_access_rejected',
      'yandex_cloud_request_rejected', 'yandex_cloud_invalid_json',
      'yandex_cloud_invalid_summary', 'yandex_cloud_empty_response',
      'yandex_cloud_quality_check_failed',
      'summary_generation_disabled', 'summary_model_input_too_large',
    ])
    if (modelCodes.has(code)) {
      return reply.header('x-fit-error-code', code).code(502).send({ error: code })
    }
    return reply.code(503).send({ error: 'service_unavailable' })
  }

  app.get('/ready', async (_request, reply) => {
    if (options.databasePool === undefined) {
      return reply.code(503).send({ status: 'not_ready' })
    }

    const readiness = await inspectDatabaseReadiness(options.databasePool)
    if (readiness.ready) return { status: 'ready' }

    app.log.warn(
      {
        databaseErrorCategory: readiness.category,
        databaseErrorCode: readiness.code,
      },
      'Database readiness check failed',
    )
    return reply.code(503).send({ status: 'not_ready' })
  })

  async function sendPilotProfile(token: string, reply: FastifyReply) {
    if (
      options.identityProvider === undefined ||
      options.pilotProfileReader === undefined
    ) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    let subjectHash: string
    try {
      const identity = await options.identityProvider.verifyAccessToken(token)
      subjectHash = identity.subjectHash
    } catch (error) {
      if (error instanceof YandexIdentityRejectedError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof YandexIdentityUnavailableError) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      throw error
    }

    try {
      const profile = await options.pilotProfileReader.readProfile(subjectHash)
      if (profile === undefined) {
        return reply.code(404).send({ error: 'profile_not_found' })
      }
      return reply.send(profile)
    } catch (error) {
      if (error instanceof PilotAccessDeniedError) {
        return reply.code(403).send({ error: 'pilot_access_denied' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  }

  function readYandexCodeRequest(body: unknown) {
    if (
      typeof body !== 'object' ||
      body === null ||
      !('code' in body) ||
      !('codeVerifier' in body)
    ) {
      return undefined
    }
    const code = body.code
    const codeVerifier = body.codeVerifier
    if (
      typeof code !== 'string' ||
      code.length === 0 ||
      code.length > 2_048 ||
      typeof codeVerifier !== 'string' ||
      !codeVerifierPattern.test(codeVerifier)
    ) {
      return undefined
    }
    return { code, codeVerifier }
  }

  function readYandexRegistrationRequest(body: unknown) {
    const command = readYandexCodeRequest(body)
    if (command === undefined || typeof body !== 'object' || body === null) {
      return undefined
    }
    const firstName = 'firstName' in body ? body.firstName : undefined
    const timezone = 'timezone' in body ? body.timezone : undefined
    const accountRole = 'accountRole' in body ? body.accountRole : undefined
    const termsVersion = 'termsVersion' in body ? body.termsVersion : undefined
    const privacyVersion = 'privacyVersion' in body ? body.privacyVersion : undefined
    const referralCode = 'referralCode' in body ? body.referralCode : null
    if (
      typeof firstName !== 'string'
      || firstName.trim().length < 2
      || firstName.trim().length > 120
      || typeof timezone !== 'string'
      || timezone.trim().length === 0
      || timezone.trim().length > 100
      || (accountRole !== 'trainer' && accountRole !== 'client')
      || typeof termsVersion !== 'string'
      || typeof privacyVersion !== 'string'
      || (referralCode !== null && (typeof referralCode !== 'string'
        || !/^[a-z0-9-]{3,64}$/i.test(referralCode)))
    ) return undefined
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone.trim() }).format()
    } catch {
      return undefined
    }
    const normalizedRole: 'trainer' | 'client' = accountRole
    return {
      ...command,
      firstName: firstName.trim(),
      timezone: timezone.trim(),
      accountRole: normalizedRole,
      termsVersion,
      privacyVersion,
      referralCode: typeof referralCode === 'string' ? referralCode.toLowerCase() : null,
    }
  }

  function readHandoffRegistrationRequest(body: unknown) {
    if (typeof body !== 'object' || body === null || !('handoffToken' in body)) return undefined
    const handoffToken = body.handoffToken
    const firstName = 'firstName' in body ? body.firstName : undefined
    const timezone = 'timezone' in body ? body.timezone : undefined
    const accountRole = 'accountRole' in body ? body.accountRole : undefined
    const termsVersion = 'termsVersion' in body ? body.termsVersion : undefined
    const privacyVersion = 'privacyVersion' in body ? body.privacyVersion : undefined
    const referralCode = 'referralCode' in body ? body.referralCode : null
    if (
      typeof handoffToken !== 'string'
      || !/^[A-Za-z0-9_-]{43}$/.test(handoffToken)
      || typeof firstName !== 'string'
      || firstName.trim().length < 2
      || firstName.trim().length > 120
      || typeof timezone !== 'string'
      || timezone.trim().length === 0
      || timezone.trim().length > 100
      || (accountRole !== 'trainer' && accountRole !== 'client')
      || typeof termsVersion !== 'string'
      || typeof privacyVersion !== 'string'
      || (referralCode !== null && (typeof referralCode !== 'string'
        || !/^[a-z0-9-]{3,64}$/i.test(referralCode)))
    ) return undefined
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone.trim() }).format()
    } catch {
      return undefined
    }
    const normalizedRole: 'trainer' | 'client' = accountRole
    return {
      handoffToken,
      firstName: firstName.trim(),
      timezone: timezone.trim(),
      accountRole: normalizedRole,
      termsVersion,
      privacyVersion,
      referralCode: typeof referralCode === 'string' ? referralCode.toLowerCase() : null,
    }
  }

  function sendHandoffFailure(reply: FastifyReply, error: unknown) {
    if (!(error instanceof YandexAuthHandoffError)) return undefined
    if (error.failure === 'expired') {
      return reply.code(401).send({ error: 'yandex_auth_handoff_expired' })
    }
    if (error.failure === 'not_found') {
      return reply.code(404).send({ error: 'migrated_profile_not_found' })
    }
    if (error.failure === 'not_ready') {
      return reply.code(403).send({ error: 'migrated_profile_not_ready' })
    }
    if (error.failure === 'conflict') {
      return reply.code(409).send({ error: 'yandex_identity_conflict' })
    }
    return reply.code(400).send({ error: 'invalid_request' })
  }

  async function readYandexIdentity(
    command: { code: string; codeVerifier: string },
    onStage?: (stage: YandexAuthStage) => void,
  ): Promise<VerifiedYandexIdentity | undefined> {
    if (
      options.oauthCodeProvider === undefined ||
      options.identityProvider === undefined
    ) {
      return undefined
    }

    onStage?.('oauth_code')
    const token = await options.oauthCodeProvider.exchangeCode(
      command.code,
      command.codeVerifier,
    )
    onStage?.('identity')
    const identity = await options.identityProvider.verifyAccessToken(token)
    return identity
  }

  async function readYandexSubjectHash(command: { code: string; codeVerifier: string }) {
    return (await readYandexIdentity(command))?.subjectHash
  }

  function sendYandexOAuthFailure(reply: FastifyReply, error: unknown) {
    if (
      error instanceof YandexOAuthCodeRejectedError ||
      error instanceof YandexIdentityRejectedError
    ) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      error instanceof YandexOAuthCodeUnavailableError ||
      error instanceof YandexIdentityUnavailableError
    ) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return undefined
  }

  app.get('/v1/profile', async (request, reply) => {
    const token = readBearerToken(request.headers.authorization)
    if (token === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    return sendPilotProfile(token, reply)
  })

  app.get('/v1/legal/acceptance', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const legal = options.pilotLegal
    if (legal === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => legal.acceptance(
        session,
        CURRENT_TERMS_VERSION,
        CURRENT_PRIVACY_VERSION,
      ),
      (status) => reply.header('cache-control', 'no-store').send({ applicable: true, ...status }),
    )
  })

  app.put('/v1/legal/acceptance', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const body = request.body as Record<string, unknown> | null
    const source = body?.source
    if (
      body === null
      || typeof body !== 'object'
      || (source !== 'registration' && source !== 'existing_user')
      || typeof body.termsVersion !== 'string'
      || typeof body.privacyVersion !== 'string'
    ) return reply.code(400).send({ error: 'invalid_request' })
    if (
      body.termsVersion !== CURRENT_TERMS_VERSION
      || body.privacyVersion !== CURRENT_PRIVACY_VERSION
    ) return reply.code(412).send({ error: 'legal_documents_changed' })
    const legal = options.pilotLegal
    if (legal === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => legal.accept(
        session,
        CURRENT_TERMS_VERSION,
        CURRENT_PRIVACY_VERSION,
        source,
      ),
      (acceptedAt) => reply.header('cache-control', 'no-store').send({ acceptedAt }),
    )
  })

  app.get('/v1/account-deletion-request', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const legal = options.pilotLegal
    if (legal === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => legal.deletionRequest(session),
      (deletionRequest) => reply
        .header('cache-control', 'no-store')
        .send({ supported: true, request: deletionRequest }),
    )
  })

  app.post('/v1/account-deletion-request', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const legal = options.pilotLegal
    if (legal === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => legal.requestDeletion(session),
      (requestId) => reply.header('cache-control', 'no-store').send({ requestId }),
    )
  })

  app.delete('/v1/account-deletion-request', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const legal = options.pilotLegal
    if (legal === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => legal.cancelDeletion(session),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.get('/v1/trainer-profile', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.getOwn(session),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.put('/v1/trainer-profile', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    const draft = readTrainerProfileDraft(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.saveDraft(session, draft, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.post('/v1/trainer-profile/photos', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    const body = request.body as { draft?: unknown; photo?: unknown; replaceLegacy?: unknown } | null
    const draft = readTrainerProfileDraft(body?.draft)
    const photo = readTrainerPhotoUpload(body?.photo)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (draft === undefined || photo === undefined
      || (body?.replaceLegacy !== undefined && typeof body.replaceLegacy !== 'boolean')) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerProfiles!.uploadPhoto(session, draft, photo, body?.replaceLegacy === true, profileContext),
      (profile) => reply.header('cache-control', 'no-store').code(201).send(profile))
  })

  app.patch('/v1/trainer-profile/photos/order', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    const body = request.body as { photoIds?: unknown } | null
    const photoIds = Array.isArray(body?.photoIds) && body.photoIds.length <= 3
      && body.photoIds.every((id) => typeof id === 'string' && uuidPattern.test(id))
      ? body.photoIds as string[] : undefined
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (photoIds === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.reorderPhotos(session, photoIds, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.delete('/v1/trainer-profile/photos/:photoId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    const { photoId } = request.params as { photoId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof photoId !== 'string' || !uuidPattern.test(photoId)) return reply.code(400).send({ error: 'invalid_request' })
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.deletePhoto(session, photoId, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.post('/v1/trainer-profile/publish', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.publish(session, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.post('/v1/trainer-profile/unpublish', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.unpublish(session, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.post('/v1/trainer-profile/catalog', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const profileContext = readProfileWriteContext(request.body)
    const body = request.body
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof body !== 'object' || body === null || !('listed' in body) || typeof body.listed !== 'boolean') {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const listed = body.listed
    if (profileContext === null) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotTrainerProfiles!.setCatalogListing(session, listed, profileContext),
      (profile) => reply.header('cache-control', 'no-store').send(profile))
  })

  app.get('/v1/trainers/catalog', async (request, reply) => {
    const query = request.query as Record<string, unknown>
    const textFilter = (value: unknown, max: number) =>
      typeof value === 'string' && value.trim().length <= max ? value.trim() : undefined
    const accepting = query.accepting === undefined ? true
      : query.accepting === 'true' ? true
        : query.accepting === 'false' ? false : undefined
    const brandTrainerOnly = query.brand === undefined ? false
      : query.brand === 'true' ? true
        : query.brand === 'false' ? false : undefined
    const mode = query.mode === undefined || query.mode === '' ? ''
      : query.mode === 'online' || query.mode === 'in_person' ? query.mode : undefined
    const metroValues = query.metro === undefined ? []
      : Array.isArray(query.metro) ? query.metro : [query.metro]
    const metroStation = (value: unknown) => {
      const parsed = textFilter(value, 100)
      return parsed !== undefined && parsed.length > 0 ? parsed : undefined
    }
    const metroStationIds = metroValues.length <= 20 && metroValues.every((value) => metroStation(value) !== undefined)
      ? metroValues.map((value) => metroStation(value)!) : undefined
    const specialtyValues = query.specialty === undefined ? []
      : Array.isArray(query.specialty) ? query.specialty : [query.specialty]
    const specialtyFilter = (value: unknown) => {
      // 100, not 60: matches the profile-draft specialty ceiling
      // (readTrainerProfileDraft) - expandSpecialtiesForCatalogSearch adds
      // the pre-split 76-char legacy string to search filters whenever a
      // client searches by either half of the split, so this must accept at
      // least that length or every such search 400s (2026-09-22 incident).
      const parsed = textFilter(value, 100)
      return parsed !== undefined && parsed.length > 0 ? parsed : undefined
    }
    const specialties = specialtyValues.length <= 20 && specialtyValues.every((value) => specialtyFilter(value) !== undefined)
      ? specialtyValues.map((value) => specialtyFilter(value)!) : undefined
    const readInteger = (value: unknown, fallback: number, min: number, max: number) => {
      if (value === undefined) return fallback
      if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined
      const parsed = Number(value)
      return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined
    }
    const offset = readInteger(query.offset, 0, 0, 2_147_483_647)
    const limit = readInteger(query.limit, MAX_TRAINER_CATALOG_PAGE_SIZE, 1, 50)
    const filters: TrainerCatalogFilters = {
      query: textFilter(query.query, 100) ?? '',
      specialties: specialties ?? [],
      city: textFilter(query.city, 100) ?? '',
      metroStationIds: metroStationIds ?? [],
      mode: mode ?? '',
      acceptingClients: accepting ?? true,
      brandTrainerOnly: brandTrainerOnly ?? false,
    }
    if ((query.query !== undefined && textFilter(query.query, 100) === undefined)
      || (query.city !== undefined && textFilter(query.city, 100) === undefined)
      || specialties === undefined || metroStationIds === undefined || mode === undefined || accepting === undefined
      || brandTrainerOnly === undefined || offset === undefined || limit === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    try {
      return reply.send(await options.pilotTrainerProfiles.listPublic(filters, {
        offset,
        limit: Math.min(limit, MAX_TRAINER_CATALOG_PAGE_SIZE),
      }))
    } catch (error) {
      return sendSafeDatabaseFailure(reply, error, 'Trainer catalog query failed')
    }
  })

  app.get('/v1/trainers/:publicId/public-profile', async (request, reply) => {
    reply.header('cache-control', 'no-store')
    const { publicId } = request.params as { publicId?: unknown }
    if (typeof publicId !== 'string' || !uuidPattern.test(publicId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerProfiles === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    try {
      const profile = await options.pilotTrainerProfiles.getPublic(publicId)
      return profile === null ? reply.code(404).send({ error: 'not_found' }) : reply.send(profile)
    } catch (error) {
      return sendSafeDatabaseFailure(reply, error, 'Public trainer profile query failed')
    }
  })

  app.get('/v1/trainer-discovery/prompt', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotTrainerDiscovery === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotTrainerDiscovery!.getPrompt(session),
      (prompt) => reply.header('cache-control', 'no-store').send(prompt),
    )
  })

  app.put('/v1/trainer-discovery/prompt', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const body = request.body
    const action = typeof body === 'object' && body !== null && 'action' in body
      ? body.action
      : undefined
    if (action !== 'snooze' && action !== 'dismiss') {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerDiscovery === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotTrainerDiscovery!.setPrompt(session, action),
      (prompt) => reply.header('cache-control', 'no-store').send(prompt),
    )
  })

  app.get('/v1/favorite-workouts', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotFavoriteWorkouts === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotFavoriteWorkouts!.list(session),
      (favorites) => reply.header('cache-control', 'no-store').send({ favorites }),
    )
  })

  app.post('/v1/favorite-workouts', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const body = request.body
    const input = typeof body === 'object' && body !== null ? body as Record<string, unknown> : undefined
    const title = input ? readFavoriteWorkoutTitle(input.title) : undefined
    const exercises = input ? readFavoriteWorkoutExercises(input.exercises) : undefined
    if (title === undefined || exercises === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotFavoriteWorkouts === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotFavoriteWorkouts!.save(session, title, exercises),
      (favorite) => reply.header('cache-control', 'no-store').code(201).send(favorite),
    )
  })

  app.put('/v1/favorite-workouts/:id', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const { id } = request.params as { id?: unknown }
    const input = typeof request.body === 'object' && request.body !== null ? request.body as Record<string, unknown> : undefined
    const title = input ? readFavoriteWorkoutTitle(input.title) : undefined
    const expectedVersion = input?.expectedVersion
    const exercises = input && 'exercises' in input ? readFavoriteWorkoutExercises(input.exercises) : undefined
    if (typeof id !== 'string' || !uuidPattern.test(id) || title === undefined
      || typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1
      || expectedVersion > 2_147_483_647
      || (input && 'exercises' in input && exercises === undefined)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotFavoriteWorkouts === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotFavoriteWorkouts!.update(session, id, expectedVersion, title, exercises),
      (favorite) => reply.header('cache-control', 'no-store').send(favorite))
  })

  app.delete('/v1/favorite-workouts/:id', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const { id } = request.params as { id?: unknown }
    if (typeof id !== 'string' || !uuidPattern.test(id)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotFavoriteWorkouts === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotFavoriteWorkouts!.remove(session, id),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.post('/v1/auth/yandex/pilot', async (request, reply) => {
    const body = request.body
    if (typeof body !== 'object' || body === null || !('code' in body) || !('codeVerifier' in body)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const code = body.code
    const codeVerifier = body.codeVerifier
    if (
      typeof code !== 'string' || code.length === 0 || code.length > 2_048 ||
      typeof codeVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (
      options.oauthCodeProvider === undefined
      || options.identityProvider === undefined
      || options.pilotSessionIssuer === undefined
    ) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    let token: string
    try {
      token = await options.oauthCodeProvider.exchangeCode(code, codeVerifier)
    } catch (error) {
      if (error instanceof YandexOAuthCodeRejectedError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof YandexOAuthCodeUnavailableError) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      throw error
    }
    let subjectHash: string
    try {
      const identity = await options.identityProvider.verifyAccessToken(token)
      subjectHash = identity.subjectHash
    } catch (error) {
      if (error instanceof YandexIdentityRejectedError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof YandexIdentityUnavailableError) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      throw error
    }

    try {
      const session = await options.pilotSessionIssuer.issue(subjectHash)
      if (session === undefined) {
        return reply.code(404).send({ error: 'profile_not_found' })
      }
      return reply.header('cache-control', 'no-store').send(session)
    } catch (error) {
      if (error instanceof PilotAccessDeniedError) {
        return reply.code(403).send({ error: 'pilot_access_denied' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/auth/yandex/session', async (request, reply) => {
    let authStage: YandexAuthStage = 'configuration'
    const command = readYandexCodeRequest(request.body)
    if (command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (
      options.oauthCodeProvider === undefined ||
      options.identityProvider === undefined ||
      options.yandexAppSessionIssuer === undefined
    ) {
      request.log.error(yandexAuthFailureDiagnostics(authStage), 'Yandex login unavailable')
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    let identity: VerifiedYandexIdentity
    try {
      const resolvedIdentity = await readYandexIdentity(command, (stage) => { authStage = stage })
      if (resolvedIdentity === undefined) {
        request.log.error(yandexAuthFailureDiagnostics(authStage), 'Yandex login unavailable')
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      identity = resolvedIdentity
    } catch (error) {
      request.log.warn(yandexAuthFailureDiagnostics(authStage, error), 'Yandex login provider failed')
      const response = sendYandexOAuthFailure(reply, error)
      if (response !== undefined) return response
      // Preserve 500 without forwarding a credential-bearing exception to the
      // generic logger/serializer. Its safe stage/code have already been logged.
      return reply.code(500).send({ statusCode: 500, error: 'Internal Server Error', message: 'Yandex login provider failed' })
    }

    try {
      if (
        options.trainerScheduleV2AutoActivator !== undefined
        && identity.loginHash !== undefined
      ) {
        authStage = 'trainer_activation'
        await options.trainerScheduleV2AutoActivator.activate(
          identity.subjectHash,
          identity.loginHash,
        )
      }
      if (options.fitLimeAutoActivator !== undefined && identity.loginHash !== undefined) {
        authStage = 'lime_activation'
        await options.fitLimeAutoActivator.bind(identity.subjectHash, identity.loginHash)
      }
      if (options.assistantFeatureLinksAutoActivator !== undefined && identity.loginHash !== undefined) {
        authStage = 'assistant_activation'
        await options.assistantFeatureLinksAutoActivator.bind(identity.subjectHash, identity.loginHash)
      }
      if (options.nutritionAutoActivator !== undefined && identity.nutritionLoginHash !== undefined) {
        authStage = 'nutrition_activation'
        await options.nutritionAutoActivator.bind(identity.subjectHash, identity.nutritionLoginHash)
      }
      authStage = 'session_issue'
      const session = await options.yandexAppSessionIssuer.issue(identity.subjectHash)
      if (session === undefined) {
        if (!options.yandexOnlyAuthEnabled || options.yandexAuthHandoffService === undefined) {
          return reply.code(403).send({ error: 'yandex_session_denied' })
        }
        authStage = 'handoff_issue'
        const handoff = await options.yandexAuthHandoffService.issue(identity.subjectHash)
        return handoff === undefined
          ? reply.code(403).send({ error: 'yandex_access_disabled' })
          : reply.header('cache-control', 'no-store').code(409).send({
              error: 'yandex_identity_unlinked',
              handoff,
            })
      }
      return reply.header('cache-control', 'no-store').send(session)
    } catch (error) {
      if (error instanceof YandexAppSessionDeniedError) {
        if (!options.yandexOnlyAuthEnabled || options.yandexAuthHandoffService === undefined) {
          return reply.code(403).send({ error: 'yandex_session_denied' })
        }
        try {
          authStage = 'handoff_issue'
          const handoff = await options.yandexAuthHandoffService.issue(identity.subjectHash)
          return handoff === undefined
            ? reply.code(403).send({ error: 'yandex_access_disabled' })
            : reply.header('cache-control', 'no-store').code(409).send({
                error: 'yandex_identity_unlinked',
                handoff,
              })
        } catch (handoffError) {
          request.log.error(yandexAuthFailureDiagnostics(authStage, handoffError), 'Yandex login handoff failed')
          const response = sendHandoffFailure(reply, handoffError)
          if (response !== undefined) return response
          return reply.code(503).send({ error: 'service_unavailable' })
        }
      }
      request.log.error(yandexAuthFailureDiagnostics(authStage, error), 'Yandex login session failed')
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/auth/yandex/complete-registration', async (request, reply) => {
    if (!options.yandexOnlyAuthEnabled) {
      return reply.code(404).send({ error: 'not_found' })
    }
    const command = readHandoffRegistrationRequest(request.body)
    if (command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    if (
      command.termsVersion !== CURRENT_TERMS_VERSION
      || command.privacyVersion !== CURRENT_PRIVACY_VERSION
    ) return reply.code(412).send({ error: 'legal_documents_changed' })
    if (
      options.yandexAuthHandoffService === undefined
      || options.yandexAppSessionIssuer === undefined
      || options.yandexNativeRegistrar === undefined
    ) return reply.code(503).send({ error: 'service_unavailable' })

    try {
      const completed = await options.yandexAuthHandoffService.register(command.handoffToken, {
        accountRole: command.accountRole,
        firstName: command.firstName,
        timezone: command.timezone,
        ...(command.referralCode === null ? {} : { referralCode: command.referralCode }),
      })
      const session = await options.yandexAppSessionIssuer.issue(completed.subjectHash)
      if (session === undefined || session.profile.id !== completed.profileId) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      request.log.info({ accountRole: command.accountRole }, 'Yandex handoff registration completed')
      return reply.header('cache-control', 'no-store').send(session)
    } catch (error) {
      const response = sendHandoffFailure(reply, error)
      if (response !== undefined) return response
      if (error instanceof YandexAppSessionDeniedError) {
        return reply.code(403).send({ error: 'yandex_session_denied' })
      }
      request.log.error({ failure: 'unexpected' }, 'Yandex handoff registration unavailable')
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/auth/yandex/register', async (request, reply) => {
    const command = readYandexRegistrationRequest(request.body)
    if (command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (
      command.termsVersion !== CURRENT_TERMS_VERSION
      || command.privacyVersion !== CURRENT_PRIVACY_VERSION
    ) {
      return reply.code(412).send({ error: 'legal_documents_changed' })
    }
    if (
      options.oauthCodeProvider === undefined
      || options.identityProvider === undefined
      || options.yandexNativeRegistrar === undefined
      || options.yandexAppSessionIssuer === undefined
    ) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    let subjectHash: string
    try {
      const resolvedSubjectHash = await readYandexSubjectHash(command)
      if (resolvedSubjectHash === undefined) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      subjectHash = resolvedSubjectHash
    } catch (error) {
      const response = sendYandexOAuthFailure(reply, error)
      if (response !== undefined) return response
      throw error
    }

    try {
      const registration = await options.yandexNativeRegistrar.register(subjectHash, {
        accountRole: command.accountRole,
        firstName: command.firstName,
        timezone: command.timezone,
        ...(command.referralCode === null ? {} : { referralCode: command.referralCode }),
      })
      const session = await options.yandexAppSessionIssuer.issue(subjectHash)
      if (session === undefined || session.profile.id !== registration.profileId) {
        request.log.error(
          { failure: 'session_profile_mismatch' },
          'Yandex native registration unavailable',
        )
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      request.log.info(
        { accountRole: command.accountRole },
        'Yandex native registration completed',
      )
      return reply.header('cache-control', 'no-store').send(session)
    } catch (error) {
      if (error instanceof YandexNativeRegistrationError) {
        request.log.warn(
          { failure: error.failure },
          'Yandex native registration rejected',
        )
        if (error.failure === 'conflict') {
          return reply.code(409).send({ error: 'yandex_identity_existing_account' })
        }
        return reply.code(400).send({ error: 'invalid_request' })
      }
      if (error instanceof YandexAppSessionDeniedError) {
        return reply.code(403).send({ error: 'yandex_session_denied' })
      }
      request.log.error(
        { failure: 'unexpected' },
        'Yandex native registration unavailable',
      )
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/referrals/:code/click', async (request, reply) => {
    const { code } = request.params as { code?: unknown }
    if (typeof code !== 'string' || !/^[a-z0-9-]{3,64}$/i.test(code)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const database = options.databasePool
    if (database === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    try {
      const connection = await database.connect()
      try {
        const rows = await connection.query<{ recorded: boolean }>(
          'select app_private.record_referral_click($1) as recorded',
          [code.toLowerCase()],
        )
        return reply.header('cache-control', 'no-store').code(202)
          .send({ recorded: rows[0]?.recorded === true })
      } finally {
        connection.release()
      }
    } catch (error) {
      return sendSafeDatabaseFailure(reply, error, 'Referral click recording failed')
    }
  })

  app.get('/v1/auth/yandex/session', async (request, reply) => {
    const sessionToken = request.headers['x-fit-session']
    if (typeof sessionToken !== 'string' || sessionToken.length === 0) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.yandexAppSessionReader === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    try {
      return reply.header('cache-control', 'no-store')
        .send(await options.yandexAppSessionReader.read(sessionToken))
    } catch (error) {
      if (error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.delete('/v1/auth/yandex/session', async (request, reply) => {
    const sessionToken = request.headers['x-fit-session']
    if (typeof sessionToken !== 'string' || sessionToken.length === 0) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.yandexAppSessionRevoker === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    try {
      await options.yandexAppSessionRevoker.revoke(sessionToken)
      return reply.code(204).send()
    } catch (error) {
      if (error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.post('/v1/experiments/trainer-schedule-v2/claim', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const token = (request.body as { token?: unknown } | null)?.token
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') {
      return reply.code(403).send({ error: 'action_not_allowed' })
    }
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.trainerScheduleV2Claimer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    try {
      const result = await options.trainerScheduleV2Claimer.claim(session, token)
      return reply.header('cache-control', 'no-store').send(result)
    } catch (error) {
      if (error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof TrainerScheduleV2ClaimError) {
        return reply.code(error.failure === 'profile_not_ready' ? 403 : 410).send({
          error: error.failure === 'profile_not_ready'
            ? 'trainer_profile_not_ready'
            : 'claim_unavailable',
        })
      }
      request.log.error({ failure: 'unexpected' }, 'Trainer Schedule V2 claim failed')
      return reply.code(503).send({ error: 'service_unavailable' })
    }
  })

  app.get('/v1/clients', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { archived: archivedQuery } = request.query as { archived?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.pilotClientsReader === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    if (archivedQuery !== undefined && archivedQuery !== 'true' && archivedQuery !== 'false') {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const archived = archivedQuery === 'true'

    try {
      return reply
        .header('cache-control', 'no-store')
        .send(await options.pilotClientsReader.readClients(sessionToken, archived))
    } catch (error) {
      if (error instanceof PilotSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return sendSafeDatabaseFailure(reply, error, 'Pilot clients query failed')
    }
  })

  app.get('/v1/connections', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.pilotConnectionsReader === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    try {
      return reply
        .header('cache-control', 'no-store')
        .send(await options.pilotConnectionsReader.readConnections(sessionToken))
    } catch (error) {
      if (error instanceof PilotSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return sendSafeDatabaseFailure(reply, error, 'Pilot connections query failed')
    }
  })

  app.get('/v1/data-export/clients', async (request, reply) => {
    reply.header('cache-control', 'no-store')
    const session = readYandexActorSession(request.headers)
    if (!session) return reply.code(401).send({ error: 'unauthorized' })
    if (Object.keys(request.query as object).length) return reply.code(400).send({ error: 'invalid_request' })
    const exporter = options.accountDataExporter
    if (!exporter?.clientOptions) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => exporter.clientOptions!(session), clients => reply.send({ clients }))
  })

  app.get('/v1/data-export', async (request, reply) => {
    reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff')
    const session = readYandexActorSession(request.headers)
    if (!session) return reply.code(401).send({ error: 'unauthorized' })
    const query = request.query as { clientId?: unknown; format?: unknown }
    if (Object.keys(query).some(key => key !== 'clientId' && key !== 'format')
      || (query.format !== undefined && query.format !== 'json' && query.format !== 'zip' && query.format !== 'xlsx')
      || (query.clientId !== undefined && (typeof query.clientId !== 'string' || !uuidPattern.test(query.clientId)))) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (!options.accountDataExporter) return reply.code(503).send({ error: 'service_unavailable' })
    if (query.format === 'zip') {
      const exporter = options.accountDataExporter
      if (!exporter.archive) return reply.code(503).send({ error: 'service_unavailable' })
      return sendPilotCommand(reply,
        () => exporter.archive!(session, query.clientId as string | undefined),
        result => reply.type('application/zip').header('content-disposition', 'attachment; filename="fit-data.zip"').send(result))
    }
    if (query.format === 'xlsx') {
      return sendPilotCommand(reply,
        async () => buildAccountWorkbook(await options.accountDataExporter!.snapshot(session, query.clientId as string | undefined)),
        result => reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', 'attachment; filename="fit-data.xlsx"').send(result))
    }
    return sendPilotCommand(reply,
      () => options.accountDataExporter!.snapshot(session, query.clientId as string | undefined),
      result => reply.header('content-disposition', 'attachment; filename="fit-data.json"').send(result))
  })

  app.get('/v1/training-data', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const query = request.query as {
      limit?: unknown; offset?: unknown; clientId?: unknown; workoutId?: unknown
      from?: unknown; to?: unknown; scope?: unknown
    }
    const limit = query.limit === undefined ? 100 : Number(query.limit)
    const offset = query.offset === undefined ? 0 : Number(query.offset)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (options.pilotTrainingDataReader === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100
      || !Number.isSafeInteger(offset) || offset < 0
      || (query.clientId !== undefined && (typeof query.clientId !== 'string' || !uuidPattern.test(query.clientId)))
      || (query.workoutId !== undefined && (typeof query.workoutId !== 'string' || !uuidPattern.test(query.workoutId)))
      || (query.from !== undefined && !validDate(query.from))
      || (query.to !== undefined && !validDate(query.to))
      || (typeof query.from === 'string' && typeof query.to === 'string' && query.from > query.to)
      || (query.scope !== undefined && query.scope !== 'workouts' && query.scope !== 'metadata')) {
      return reply.code(400).send({ error: 'invalid_request' })
    }

    try {
      return reply
        .header('cache-control', 'no-store')
        .send(await options.pilotTrainingDataReader.readTrainingData(session, {
          limit, offset,
          ...(typeof query.clientId === 'string' ? { clientId: query.clientId } : {}),
          ...(typeof query.workoutId === 'string' ? { workoutId: query.workoutId } : {}),
          ...(typeof query.from === 'string' ? { from: query.from } : {}),
          ...(typeof query.to === 'string' ? { to: query.to } : {}),
          ...(query.scope === 'workouts' || query.scope === 'metadata' ? { scope: query.scope } : {}),
        }))
    } catch (error) {
      if (error instanceof PilotSessionInvalidError
        || error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      return sendSafeDatabaseFailure(reply, error, 'Pilot training data query failed')
    }
  })

  app.get('/v1/workouts/home', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const { today } = request.query as { today?: unknown }
    if (!validDate(today)) return reply.code(400).send({ error: 'invalid_request' })
    const reader = options.workoutHomeReader
    if (reader === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => reader.home(session, today),
      (workouts) => reply.header('cache-control', 'no-store').send({ workouts }))
  })

  app.get('/v1/clients/:clientId/active-workout', {
    childLoggerFactory(logger, bindings, options) {
      return logger.child(bindings, { ...options, serializers: { ...options.serializers,
        req: () => ({ method: 'GET', url: '/v1/clients/:clientId/active-workout' }),
      } })
    },
  }, async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const { clientId } = request.params as { clientId?: unknown }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) return reply.code(400).send({ error: 'invalid_request' })
    const reader = options.workoutHomeReader
    if (reader === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => reader.active(session, clientId),
      (workout) => reply.header('cache-control', 'no-store').send({ workout }))
  })

  app.get('/v1/clients/:clientId/workout-stats', {
    childLoggerFactory(logger, bindings, options) {
      return logger.child(bindings, { ...options, serializers: { ...options.serializers,
        req: () => ({ method: 'GET', url: '/v1/clients/:clientId/workout-stats' }),
      } })
    },
  }, async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const { clientId } = request.params as { clientId?: unknown }
    const { today } = request.query as { today?: unknown }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || !validDate(today)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const reader = options.clientWorkoutStatsReader
    if (reader === undefined) return reply
      .header('x-fit-error-category', 'configuration')
      .header('x-fit-error-code', 'CLIENT_WORKOUT_STATS_UNAVAILABLE')
      .code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => reader.read(session, clientId, today),
      (stats) => reply.header('cache-control', 'no-store').send({ stats }))
  })

  app.get('/v1/workouts/:workoutId/personal-records', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => data.readWorkoutRecords(session, workoutId),
      (records) => reply.header('cache-control', 'no-store').send({ records }))
  })

  app.get('/v1/clients/:clientId/progress', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) {
      return reply
        .header('x-fit-error-category', 'configuration')
        .header('x-fit-error-code', 'PILOT_PROGRESS_DATA_UNAVAILABLE')
        .code(503)
        .send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(reply, () => data.readBundle(sessionToken, clientId),
      (result) => reply.header('cache-control', 'no-store').send(result))
  })

  app.get('/v1/clients/:clientId/progress/regularity', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => data.readRegularity(sessionToken, clientId),
      (result) => reply.header('cache-control', 'no-store').send({ regularity: result }))
  })

  app.get('/v1/clients/:clientId/progress/running', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const { from, to } = request.query as { from?: unknown; to?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)
      || !validDate(from) || !validDate(to) || from > to) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => data.readRunning(sessionToken, clientId, from, to),
      (result) => reply.header('cache-control', 'no-store').send({ sessions: result }))
  })

  function readProgressCursor(query: Record<string, unknown>) {
    const limitValue = query.limit === undefined ? 20 : Number(query.limit)
    const completedAt = query.beforeCompletedAt
    const workoutId = query.beforeWorkoutId
    const cursorAbsent = completedAt === undefined && workoutId === undefined
    const cursorValid = typeof completedAt === 'string'
      && Number.isFinite(Date.parse(completedAt))
      && typeof workoutId === 'string' && uuidPattern.test(workoutId)
    return Number.isSafeInteger(limitValue) && limitValue >= 1 && limitValue <= 50
      && (cursorAbsent || cursorValid)
      ? { limit: limitValue, cursor: cursorAbsent
        ? { completedAt: null, workoutId: null }
        : { completedAt: completedAt as string, workoutId: workoutId as string } }
      : undefined
  }

  app.get('/v1/clients/:clientId/progress/exercises/:exerciseRef', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId, exerciseRef } = request.params as { clientId?: unknown; exerciseRef?: unknown }
    const page = readProgressCursor(request.query as Record<string, unknown>)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)
      || typeof exerciseRef !== 'string' || exerciseRef.trim().length === 0
      || exerciseRef.length > 300 || page === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.readExercise(sessionToken, clientId, exerciseRef, page.limit, page.cursor),
      (result) => reply.header('cache-control', 'no-store').send(result))
  })

  app.get('/v1/clients/:clientId/workout-chronicle', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const page = readProgressCursor(request.query as Record<string, unknown>)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || page === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.readChronicle(sessionToken, clientId, page.limit, page.cursor),
      (result) => reply.header('cache-control', 'no-store').send(result))
  })

  const codeVerifierPattern = /^[A-Za-z0-9._~-]{43,128}$/
  const datePattern = /^\d{4}-\d{2}-\d{2}$/
  const validDate = (value: unknown): value is string => {
    if (typeof value !== 'string' || !datePattern.test(value)) return false
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }

  function sendSafeDatabaseFailure(
    reply: FastifyReply,
    error: unknown,
    message: string,
  ) {
    const diagnostics = safeDatabaseErrorDiagnostics(error)
    app.log.warn(
      {
        databaseErrorCategory: diagnostics.category,
        databaseErrorCode: diagnostics.code,
      },
      message,
    )
    return reply
      .header('x-fit-error-category', diagnostics.category)
      .header('x-fit-error-code', diagnostics.code)
      .code(503)
      .send({ error: 'service_unavailable' })
  }

  async function sendPilotCommand<Result>(
    reply: FastifyReply,
    work: () => Promise<Result>,
    send: (result: Result) => unknown,
  ) {
    try {
      return send(await work())
    } catch (error) {
      if (error instanceof PilotSessionInvalidError
        || error instanceof YandexAppSessionInvalidError) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (error instanceof YandexAppSessionDeniedError) {
        return reply.code(403).send({ error: 'action_not_allowed' })
      }
      if (error instanceof AccountDataExportDeniedError) {
        return reply.code(403).send({ error: 'action_not_allowed' })
      }
      if (error instanceof TrainerWorkspaceUnavailableError) {
        return reply.code(403).send({ error: 'action_not_allowed' })
      }
      if (error instanceof AppFeedbackCommandError) {
        return reply
          .code(error.failure === 'forbidden' ? 403 : 422)
          .send({ error: error.failure === 'forbidden'
            ? 'action_not_allowed'
            : 'invalid_feedback' })
      }
      const profileFailure = error instanceof Error ? error as Error & { code?: string } : undefined
      if (profileFailure?.message === 'trainer_profile_managed') return reply.code(403).send({ error: 'trainer_profile_managed' })
      if (profileFailure?.message === 'trainer_profile_refresh_required') return reply.code(409).send({ error: 'trainer_profile_refresh_required' })
      if (profileFailure?.message === 'corporate_profile_conflict') return reply.code(409).send({ error: 'version_conflict' })
      if (error instanceof TrainerProfileError) {
        if (error.failure === 'forbidden') return reply.code(403).send({ error: 'action_not_allowed' })
        if (error.failure === 'not_found') return reply.code(404).send({ error: 'resource_not_found' })
        if (error.failure === 'media_unavailable') return reply.code(503).send({ error: 'service_unavailable' })
        if (error.failure === 'limit_reached') return reply.code(422).send({ error: 'trainer_photo_limit_reached' })
        return reply.code(422).send({ error: 'invalid_trainer_profile' })
      }
      if (error instanceof TrainerDiscoveryError) {
        return reply.code(403).send({ error: 'action_not_allowed' })
      }
      if (error instanceof FavoriteWorkoutsError) {
        if (error.failure === 'forbidden') return reply.code(403).send({ error: 'action_not_allowed' })
        if (error.failure === 'not_found') return reply.code(404).send({ error: 'resource_not_found' })
        if (error.failure === 'conflict') return reply.code(409).send({ error: 'version_conflict' })
        if (error.failure === 'limit_reached') return reply.code(422).send({ error: 'favorite_workout_limit_reached' })
        return reply.code(422).send({ error: 'invalid_favorite_workout' })
      }
      if (error instanceof TrainerFinanceError) {
        if (error.failure === 'forbidden') return reply.code(403).send({ error: 'action_not_allowed' })
        if (error.failure === 'not_found') return reply.code(404).send({ error: 'resource_not_found' })
        if (error.failure === 'conflict') return reply.code(409).send({ error: 'version_conflict' })
        return reply.code(422).send({ error: 'invalid_trainer_finance' })
      }
      if (error instanceof AssistantStateError) {
        if (error.failure === 'forbidden') {
          return reply.code(403).send({ error: 'action_not_allowed' })
        }
        if (error.failure === 'not_found') {
          return reply.code(404).send({ error: 'resource_not_found' })
        }
        if (error.failure === 'conflict') {
          return reply.code(409).send({ error: 'version_conflict' })
        }
        return reply.code(422).send({ error: 'invalid_assistant_state' })
      }
      if (error instanceof PushNotificationCommandError) {
        if (error.failure === 'rate_limited') return reply.code(429).send({ error: 'push_test_rate_limited' })
        if (error.failure === 'not_subscribed') return reply.code(409).send({ error: 'push_subscription_missing' })
        return reply
          .code(error.failure === 'forbidden' ? 403 : 422)
          .send({ error: error.failure === 'forbidden'
            ? 'action_not_allowed'
            : 'invalid_push_notifications' })
      }
      if (error instanceof ChatCommandError) {
        if (error.failure === 'rate_limited') return reply.code(429).send({ error: 'too_many_requests' })
        if (error.failure === 'blocked') return reply.code(403).send({ error: 'chat_blocked' })
        if (error.failure === 'forbidden') return reply.code(403).send({ error: 'action_not_allowed' })
        if (error.failure === 'conflict') return reply.code(409).send({ error: 'message_conflict' })
        if (error.failure === 'trainer_switch_required') return reply.code(409).send({ error: 'trainer_switch_required' })
        if (error.failure === 'invitation_required') return reply.code(409).send({ error: 'chat_invitation_required' })
        return reply.code(422).send({ error: 'invalid_message' })
      }
      if (error instanceof PilotConnectionCommandError) {
        if (error.failure === 'invitation_connection_ended') {
          return reply.code(409).send({ error: error.failure })
        }
        if (error.failure === 'invitation_role_mismatch') {
          return reply.code(403).send({ error: error.failure })
        }
        if (error.failure === 'forbidden') {
          return reply.code(403).send({ error: 'action_not_allowed' })
        }
        if (error.failure === 'not_found') {
          return reply.code(404).send({ error: 'resource_not_found' })
        }
        if (error.failure === 'conflict') {
          return reply.code(409).send({ error: 'conflict' })
        }
        if (error.failure === 'trainer_disconnect_required') {
          return reply.code(409).send({ error: 'trainer_disconnect_required' })
        }
        if (error.failure === 'trainer_switch_required') {
          return reply.code(409).send({ error: 'trainer_switch_required' })
        }
        if (error.failure === 'client_merge_conflict') {
          return reply.code(409).send({ error: 'client_merge_conflict' })
        }
        return reply.code(422).send({ error: 'action_not_allowed' })
      }
      if (error instanceof PilotDomainCommandError) {
        if (error.failure === 'forbidden') {
          return reply.code(403).send({ error: 'action_not_allowed' })
        }
        if (error.failure === 'not_found') {
          return reply.code(404).send({ error: 'resource_not_found' })
        }
        if (error.failure === 'conflict') {
          return reply.code(409).send({ error: 'version_conflict' })
        }
        return reply.code(422).send({ error: 'invalid_domain_data' })
      }
      if (error instanceof ClientProfilePhotoError) {
        const status = { forbidden: 403, conflict: 409, unavailable: 503 }[error.failure]
        return reply.code(status).send({ error: error.failure === 'conflict' ? 'version_conflict' : error.failure })
      }
      if (error instanceof CustomExercisePhotoError) {
        const status = { forbidden: 403, not_found: 404, conflict: 409, unavailable: 503 }[error.failure]
        const code = { forbidden: 'action_not_allowed', not_found: 'resource_not_found', conflict: 'version_conflict', unavailable: 'service_unavailable' }[error.failure]
        return reply.code(status).send({ error: code })
      }
      if (error instanceof PilotWorkoutCommandError) {
        if (error.planSaveDiagnostic) {
          reply.request.log.warn({ planSaveStep: error.planSaveDiagnostic.step,
            planSaveReason: error.planSaveDiagnostic.reason }, 'Planned workout command rejected')
          reply.header('x-fit-error-category', `planned_workout_${error.planSaveDiagnostic.step}`)
            .header('x-fit-error-code', error.planSaveDiagnostic.reason)
        }
        if (error.failure === 'active') {
          return reply.code(409).send({ error: 'active_workout_exists' })
        }
        if (error.failure === 'forbidden') {
          return reply.code(403).send({ error: 'action_not_allowed' })
        }
        if (error.failure === 'not_found') {
          return reply.code(404).send({ error: 'resource_not_found' })
        }
        if (error.failure === 'conflict') {
          return reply.code(409).send({ error: 'version_conflict' })
        }
        return reply.code(422).send({ error: 'invalid_workout' })
      }
      if (error instanceof WorkoutTemplateError) {
        if (error.failure === 'forbidden') return reply.code(403).send({ error: 'action_not_allowed' })
        if (error.failure === 'not_found') return reply.code(404).send({ error: 'resource_not_found' })
        if (error.failure === 'conflict') return reply.code(409).send({ error: 'version_conflict' })
        return reply.code(422).send({ error: 'invalid_workout_template' })
      }
      return sendSafeDatabaseFailure(reply, error, 'Pilot command failed')
    }
  }

  app.get('/v1/finance/payments', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { month, clientId, offset } = request.query as { month?: unknown; clientId?: unknown; offset?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
      || (clientId !== undefined && (typeof clientId !== 'string' || !uuidPattern.test(clientId)))
      || (offset !== undefined && (typeof offset !== 'string' || !/^\d{1,7}$/.test(offset) || Number(offset) > 1000000))) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.listPayments(session, `${month}-01`, clientId, offset === undefined ? 0 : Number(offset)),
      (history) => reply.header('cache-control', 'no-store').send({ history }))
  })

  app.get('/v1/finance/overview', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { month } = request.query as { month?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.listOverview(session, `${month}-01`),
      (overview) => reply.header('cache-control', 'no-store').send({ overview }))
  })

  app.get('/v1/me/finance', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.listClientSelf(session),
      (finance) => reply.header('cache-control', 'no-store').send({ finance }))
  })

  app.get('/v1/clients/:clientId/finance', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.listClient(session, clientId),
      (finance) => reply.header('cache-control', 'no-store').send({ finance }))
  })

  for (const sessionPath of ['/v1/clients/:clientId/finance/sessions','/v1/clients/:clientId/finance/single-sessions']) {
  app.post(sessionPath, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const draft = readTrainerFinanceManualSessionDraft(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || draft === undefined
      || (sessionPath.endsWith('/single-sessions') && !draft?.singleService)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.createManualSession(session, clientId, draft),
      (financeSession) => reply.header('cache-control', 'no-store').code(201).send({ session: financeSession }))
  })

  }

  for (const servicePath of ['/v1/clients/:clientId/finance/packages', '/v1/clients/:clientId/finance/single-services']) {
  app.post(servicePath, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const draft = readTrainerFinancePackageDraft(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || draft === undefined
      || (servicePath.endsWith('/single-services') && draft.singleSession !== true)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.createPackage(session, clientId, draft),
      (financePackage) => reply.header('cache-control', 'no-store').code(201).send({ package: financePackage }))
  })

  }

  app.post('/v1/finance/packages/:packageId/balance-corrections', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { packageId } = request.params as { packageId?: unknown }
    const draft = readTrainerFinanceBalanceCorrection(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof packageId !== 'string' || !uuidPattern.test(packageId) || draft === undefined)
      return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.correctPackageBalance(session, packageId, draft),
      financePackage => reply.header('cache-control', 'no-store').send({ package: financePackage }))
  })

  app.put('/v1/finance/packages/:packageId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { packageId } = request.params as { packageId?: unknown }
    const draft = readTrainerFinancePackageUpdate(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof packageId !== 'string' || !uuidPattern.test(packageId) || draft === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.updatePackage(session, packageId, draft),
      (financePackage) => reply.header('cache-control', 'no-store').send({ package: financePackage }))
  })

  app.post('/v1/finance/packages/:packageId/payments', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { packageId } = request.params as { packageId?: unknown }
    const draft = readTrainerFinancePaymentDraft(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof packageId !== 'string' || !uuidPattern.test(packageId) || draft === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.addPayment(session, packageId, draft),
      (payment) => reply.header('cache-control', 'no-store').code(201).send({ payment }))
  })

  app.put('/v1/finance/payments/:paymentId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { paymentId } = request.params as { paymentId?: unknown }
    const draft = readTrainerFinancePaymentUpdate(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof paymentId !== 'string' || !uuidPattern.test(paymentId) || draft === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.updatePayment(session, paymentId, draft),
      (payment) => reply.header('cache-control', 'no-store').send({ payment }))
  })

  app.delete('/v1/finance/payments/:paymentId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { paymentId } = request.params as { paymentId?: unknown }
    const command = readTrainerFinanceVoidPayment(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof paymentId !== 'string' || !uuidPattern.test(paymentId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.voidPayment(session, paymentId, command.expectedVersion, command.reason),
      () => reply.code(204).send())
  })

  app.put('/v1/finance/sessions/:sessionId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { sessionId } = request.params as { sessionId?: unknown }
    const draft = readTrainerFinanceSessionUpdate(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof sessionId !== 'string' || !uuidPattern.test(sessionId) || draft === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (options.pilotTrainerFinance === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => options.pilotTrainerFinance!.updateSession(session, sessionId, draft),
      (financeSession) => reply.header('cache-control', 'no-store').send({ session: financeSession }))
  })

  app.post('/v1/app-feedback', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const draft = readAppFeedbackRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotAppFeedbackWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.submit(sessionToken, draft),
      (feedbackId) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ feedback: { id: feedbackId } }),
    )
  })

  app.get('/v1/assistant/conversations', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.listConversations(session),
      (conversations) => reply
        .header('cache-control', 'no-store')
        .send({ conversations }),
    )
  })

  app.post('/v1/assistant/conversations', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const draft = readAssistantConversationRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.createConversation(session, draft.title),
      (conversation) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ conversation }),
    )
  })

  app.post('/v1/assistant/turn', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const command = readAssistantTurnRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const runner = options.pilotAssistantTurnRunner
    if (runner === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => runner.runTurn(session, command),
      (result) => reply.header('cache-control', 'no-store').send(result),
    )
  })

  app.get('/v1/assistant/conversations/:conversationId/messages', async (
    request,
    reply,
  ) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.listMessages(session, conversationId),
      (messages) => reply.header('cache-control', 'no-store').send({ messages }),
    )
  })

  app.get('/v1/assistant/actions', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId: rawConversationId } = request.query as {
      conversationId?: unknown
    }
    const conversationId = rawConversationId === undefined
      ? null
      : rawConversationId
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (conversationId !== null
      && (typeof conversationId !== 'string' || !uuidPattern.test(conversationId))) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.listActions(session, conversationId),
      (actions) => reply.header('cache-control', 'no-store').send({ actions }),
    )
  })

  app.post('/v1/assistant/actions/:actionId/apply', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { actionId } = request.params as { actionId?: unknown }
    const command = readAssistantActionRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof actionId !== 'string' || !uuidPattern.test(actionId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.applyAction(
        session,
        actionId,
        command.input,
        command.expectedVersion,
      ),
      (result) => reply.header('cache-control', 'no-store').send({ result }),
    )
  })

  app.post('/v1/assistant/actions/:actionId/complete-summary', async (
    request,
    reply,
  ) => {
    const session = readYandexActorSession(request.headers)
    const { actionId } = request.params as { actionId?: unknown }
    const command = readAssistantVersionRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof actionId !== 'string' || !uuidPattern.test(actionId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.completeSummary(
        session,
        actionId,
        command.expectedVersion,
      ),
      (result) => reply.header('cache-control', 'no-store').send({ result }),
    )
  })

  app.post('/v1/assistant/actions/:actionId/cancel', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { actionId } = request.params as { actionId?: unknown }
    const command = readAssistantVersionRequest(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof actionId !== 'string' || !uuidPattern.test(actionId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const state = options.pilotAssistantState
    if (state === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => state.cancelAction(
        session,
        actionId,
        command.expectedVersion,
      ),
      (result) => reply.header('cache-control', 'no-store').send({ result }),
    )
  })

  app.get('/v1/chat/conversations/:conversationId/meeting', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const session = readYandexActorSession(request.headers)
    if (!session) return reply.code(401).send({ error: 'unauthorized' })
    const { conversationId } = request.params as { conversationId: string }
    if (!uuidPattern.test(conversationId)) return reply.code(422).send({ error: 'invalid_request' })
    if (!options.chatMeetings) return { available: false, meeting: null }
    return sendPilotCommand(reply, () => options.chatMeetings!.command(session, conversationId, 'read'), (state) => state)
  })
  app.post('/v1/chat/conversations/:conversationId/meeting', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (!session || session.accessMode !== 'read_write') return reply.code(401).send({ error: 'unauthorized' })
    const { conversationId } = request.params as { conversationId: string }
    const body = request.body as { action?: unknown; meetingId?: unknown; tabId?: unknown } | null
    if (!uuidPattern.test(conversationId) || !body || typeof body.action !== 'string'
      || !['prepare', 'joined', 'heartbeat', 'leave'].includes(body.action)
      || typeof body.tabId !== 'string' || !uuidPattern.test(body.tabId)
      || (body.action !== 'prepare' && (typeof body.meetingId !== 'string' || !uuidPattern.test(body.meetingId)))) {
      return reply.code(422).send({ error: 'invalid_request' })
    }
    reply.header('Cache-Control', 'no-store')
    if (!options.chatMeetings) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.chatMeetings!.command(session, conversationId,
      body.action as MeetingAction, typeof body.meetingId === 'string' ? body.meetingId : undefined, body.tabId as string), (state) => state)
  })

  app.get('/v1/chat/threads', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.listThreads(session),
      (threads) => reply.header('cache-control','no-store').send({ threads }))
  })

  app.get('/v1/trainer-workspace', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (options.pilotTrainerWorkspace === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => options.pilotTrainerWorkspace!.read(session),
      (workspace) => reply.header('cache-control', 'no-store').send(workspace),
    )
  })

  app.post('/v1/chat/conversations', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const body = request.body as { clientId?: unknown; trainerId?: unknown } | null
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof body?.clientId !== 'string' || !uuidPattern.test(body.clientId) || typeof body.trainerId !== 'string' || !uuidPattern.test(body.trainerId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.open(session, body.clientId as string, body.trainerId as string),
      (conversationId) => reply.header('cache-control','no-store').send({ conversationId }))
  })

  app.post('/v1/trainers/:publicProfileId/chat', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { publicProfileId } = request.params as { publicProfileId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof publicProfileId !== 'string' || !uuidPattern.test(publicProfileId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.openPublicTrainer(session, publicProfileId),
      (conversationId) => reply.header('cache-control','no-store').send({ conversationId }))
  })

  app.put('/v1/chat/conversations/:conversationId/block', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    const body = request.body as { blocked?: unknown } | null
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof body?.blocked !== 'boolean') return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.setBlocked(session, conversationId, body.blocked as boolean),
      (state) => reply.header('cache-control','no-store').send({ state }))
  })

  app.get('/v1/chat/conversations/:conversationId/connection', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.connectionState(session, conversationId),
      (state) => reply.header('cache-control','no-store').send({ state }))
  })

  app.post('/v1/chat/conversations/:conversationId/connection/invite', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.inviteToConnect(session, conversationId),
      (state) => reply.header('cache-control','no-store').send({ state }))
  })

  app.post('/v1/chat/conversations/:conversationId/connection/accept', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.acceptConnection(session, conversationId),
      (state) => reply.header('cache-control','no-store').send({ state }))
  })

  app.get('/v1/chat/conversations/:conversationId/messages', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    const query = request.query as { beforeCreatedAt?: unknown; beforeId?: unknown; limit?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const limit = query.limit === undefined ? 50 : Number(query.limit)
    const hasCursor = query.beforeCreatedAt !== undefined || query.beforeId !== undefined
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || !Number.isInteger(limit) || limit < 1 || limit > 100
      || (hasCursor && (typeof query.beforeCreatedAt !== 'string' || !Number.isFinite(Date.parse(query.beforeCreatedAt)) || typeof query.beforeId !== 'string' || !uuidPattern.test(query.beforeId)))) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    const cursor = hasCursor ? { createdAt: query.beforeCreatedAt as string, id: query.beforeId as string } : null
    return sendPilotCommand(reply, async () => {
      const result = await options.pilotChat!.listMessages(session, conversationId, cursor, limit)
      const messages = await Promise.all(result.messages.map(publicChatMessage))
      return { ...result, messages }
    }, (result) => reply.header('cache-control','no-store').send(result))
  })

  app.post('/v1/chat/conversations/:conversationId/messages', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    const body = request.body as { id?: unknown; body?: unknown; image?: unknown; replyToMessageId?: unknown } | null
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const image = body?.image === undefined || body.image === null ? null : readChatImageUpload(body.image)
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof body?.id !== 'string' || !uuidPattern.test(body.id)
      || typeof body.body !== 'string' || body.body.trim().length > 4000 || (body.body.trim().length < 1 && image === null)
      || (body.replyToMessageId !== undefined && body.replyToMessageId !== null
        && (typeof body.replyToMessageId !== 'string' || !uuidPattern.test(body.replyToMessageId)))
      || (body.image !== undefined && body.image !== null && image === undefined)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    if (image && options.chatMediaStore === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, async () => {
      const messageId = body.id as string
      await options.pilotChat!.authorize(session, conversationId)
      const storedImage = image ? { path: `${conversationId}/${messageId}.jpg`, mimeType: image.mimeType, width: image.width, height: image.height, sizeBytes: image.sizeBytes } : null
      if (image && storedImage) await options.chatMediaStore!.upload(storedImage.path, image)
      const message = await options.pilotChat!.send(session, conversationId, messageId, body.body as string, storedImage,
        body.replyToMessageId as string | null | undefined)
      return publicChatMessage(message)
    }, (message) => reply.header('cache-control','no-store').send({ message }))
  })

  app.patch('/v1/chat/conversations/:conversationId/messages/:messageId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId, messageId } = request.params as { conversationId?: unknown; messageId?: unknown }
    const body = request.body as { body?: unknown } | null
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof messageId !== 'string'
      || !uuidPattern.test(messageId) || typeof body?.body !== 'string' || body.body.trim().length < 1
      || body.body.trim().length > 4000) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      async () => publicChatMessage(await options.pilotChat!.edit(session, conversationId, messageId, body.body as string)),
      (message) => reply.header('cache-control','no-store').send({ message }))
  })

  app.get('/v1/chat/conversations/:conversationId/search', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    const { q } = request.query as { q?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof q !== 'string'
      || q.trim().length < 2 || q.trim().length > 100) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      async () => Promise.all((await options.pilotChat!.search(session, conversationId, q)).map(publicChatMessage)),
      (messages) => reply.header('cache-control','no-store').send({ messages }))
  })

  app.get('/v1/chat/conversations/:conversationId/messages/:messageId/window', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { conversationId, messageId } = request.params as { conversationId?: unknown; messageId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof messageId !== 'string'
      || !uuidPattern.test(messageId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      async () => Promise.all((await options.pilotChat!.window(session, conversationId, messageId)).map(publicChatMessage)),
      (messages) => reply.header('cache-control','no-store').send({ messages }))
  })

  app.get('/v1/chat/conversations/:conversationId/unread', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.unreadState(session, conversationId),
      (unread) => reply.header('cache-control','no-store').send({ unread }))
  })

  app.delete('/v1/chat/conversations/:conversationId/messages/:messageId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId, messageId } = request.params as { conversationId?: unknown; messageId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId)
      || typeof messageId !== 'string' || !uuidPattern.test(messageId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, async () => {
      const imagePath = await options.pilotChat!.remove(session, conversationId, messageId)
      if (imagePath && options.chatMediaStore) await options.chatMediaStore.remove(imagePath)
    }, () => reply.header('cache-control','no-store').code(204).send())
  })

  app.put('/v1/chat/conversations/:conversationId/read', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { conversationId } = request.params as { conversationId?: unknown }
    const body = request.body as { throughMessageId?: unknown } | null
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof conversationId !== 'string' || !uuidPattern.test(conversationId) || typeof body?.throughMessageId !== 'string'
      || !uuidPattern.test(body.throughMessageId)) return reply.code(400).send({ error: 'invalid_request' })
    if (options.pilotChat === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotChat!.markRead(session, conversationId, body.throughMessageId as string),
      () => reply.header('cache-control','no-store').code(204).send())
  })

  app.get('/v1/push-notifications/status', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const pushNotifications = options.pilotPushNotifications
    if (pushNotifications === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => pushNotifications.readStatus(sessionToken),
      (status) => reply.header('cache-control', 'no-store').send({ status }),
    )
  })

  app.put('/v1/push-notifications/subscription', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const draft = readPushSubscriptionRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const pushNotifications = options.pilotPushNotifications
    if (pushNotifications === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => pushNotifications.upsertSubscription(sessionToken, draft),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.post('/v1/push-notifications/subscription/status', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const subscription = readPushSubscriptionEndpointRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (subscription === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const pushNotifications = options.pilotPushNotifications
    if (pushNotifications === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => pushNotifications.hasSubscription(sessionToken, subscription.endpoint),
      (subscribed) => reply.header('cache-control', 'no-store').send({ subscribed }),
    )
  })

  app.post('/v1/push-notifications/test', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') {
      return reply.code(403).send({ error: 'read_write_session_required' })
    }
    const subscription = readPushSubscriptionEndpointRequest(request.body)
    if (subscription === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const push = options.pilotPushNotifications
    if (push === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply, () => push.requestTest(session, subscription.endpoint),
      () => reply.header('cache-control', 'no-store').code(202).send(),
    )
  })

  app.delete('/v1/push-notifications/subscription', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const subscription = readPushSubscriptionEndpointRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (subscription === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const pushNotifications = options.pilotPushNotifications
    if (pushNotifications === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => pushNotifications.deleteSubscription(sessionToken, subscription.endpoint),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.put('/v1/push-notifications/preferences/:kind', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { kind: rawKind } = request.params as { kind?: unknown }
    const kind = readPushNotificationKind(rawKind)
    const preference = readNotificationPreferenceRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (kind === undefined || preference === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const pushNotifications = options.pilotPushNotifications
    if (pushNotifications === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => pushNotifications.setPreference(sessionToken, kind, preference.enabled),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.put('/v1/profile', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const draft = readProfileDraft(request.body)
    if (session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (session.accessMode !== 'read_write') {
      return reply.code(403).send({ error: 'read_write_session_required' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.updateProfile(session, draft),
      () => reply.header('cache-control', 'no-store').code(204).send(),
    )
  })

  app.post('/v1/clients', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const draft = readCreateClientCardDraft(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.createClient(sessionToken, draft),
      (client) => reply.header('cache-control', 'no-store').code(201).send({ client }),
    )
  })

  app.post('/v1/clients/me/quick', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const command = readQuickOwnClientRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.createQuickOwnClient(sessionToken, command.fullName),
      (client) => reply.header('cache-control', 'no-store').send({ client }),
    )
  })

  app.get('/v1/me/sport-profile', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => writer.getOwnAthleteSportProfile(session),
      (sport) => reply.header('cache-control', 'no-store').send({ sport }))
  })

  app.put('/v1/me/client-profile', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const body = request.body
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const input = body as Record<string, unknown>
    const clientId = input.clientId === null ? null : typeof input.clientId === 'string' ? input.clientId : undefined
    const version = input.expectedVersion === null ? null : typeof input.expectedVersion === 'number' ? input.expectedVersion : undefined
    const draft = readCreateClientCardDraft(input.draft)
    const sport = readAthleteSportProfile(input.sport)
    if (clientId === undefined || version === undefined
      || (clientId !== null && !uuidPattern.test(clientId))
      || (clientId === null && version !== null)
      || (clientId !== null && (!Number.isSafeInteger(version) || version === null || version < 1))
      || draft === undefined || sport === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.saveOwnAthleteProfile(session, clientId, version, draft, sport),
      (client) => reply.header('cache-control', 'no-store').send({ client }))
  })

  app.get('/v1/clients/:clientId/photo', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId: string }
    if (!session) return reply.code(401).send({ error: 'unauthorized' })
    if (!uuidPattern.test(clientId)) return reply.code(400).send({ error: 'invalid_request' })
    if (!options.pilotClientPhotos) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotClientPhotos!.read(session, clientId),
      photo => reply.header('cache-control', 'no-store').send(photo))
  })
  app.put('/v1/clients/:clientId/photo', { bodyLimit: 250_000 }, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId: string }
    const body = request.body as { photo?: unknown; expectedVersion?: unknown } | null
    const photo = readClientPhotoUpload(body?.photo)
    const version = body?.expectedVersion
    if (!session) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (!uuidPattern.test(clientId) || !photo || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)
      return reply.code(400).send({ error: 'invalid_request' })
    if (!options.pilotClientPhotos) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotClientPhotos!.upload(session, clientId, version, photo),
      result => reply.header('cache-control', 'no-store').send(result))
  })

  app.put('/v1/clients/:clientId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const command = readVersionedClientCardRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.updateClient(
        sessionToken,
        clientId,
        command.draft,
        command.expectedVersion,
      ),
      (version) => reply.header('cache-control', 'no-store').send({ client: { id: clientId, version } }),
    )
  })

  app.put('/v1/clients/:clientId/archive', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const command = readArchiveRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.setClientArchived(
        sessionToken,
        clientId,
        command.archived,
        command.expectedVersion,
      ),
      (version) => reply.header('cache-control', 'no-store').send({ client: { id: clientId, version } }),
    )
  })

  app.put('/v1/clients/:clientId/preferences', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    const command = readClientPreferencesRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.updateClientPreferences(
        sessionToken,
        clientId,
        command.alias,
        command.note,
        command.expectedVersion,
      ),
      (membershipVersion) => reply
        .header('cache-control', 'no-store')
        .send({ client: { id: clientId, membershipVersion } }),
    )
  })

  app.post('/v1/custom-exercises/with-photo', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    const body = request.body as { id?: unknown; draft?: unknown; image?: unknown } | null
    const draft = readCustomExerciseDraft(body?.draft), image = readCustomExercisePhoto(body?.image)
    if (typeof body?.id !== 'string' || !uuidPattern.test(body.id) || !draft || !image) return reply.code(400).send({ error: 'invalid_request' })
    if (!options.pilotCustomExercisePhotos) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotCustomExercisePhotos!.create(session, body.id as string, draft, image),
      exercise => reply.header('cache-control', 'no-store').code(201).send({ exercise }))
  })

  app.get('/v1/custom-exercises/:exerciseId/photo', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { exerciseId } = request.params as { exerciseId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof exerciseId !== 'string' || !uuidPattern.test(exerciseId)) return reply.code(400).send({ error: 'invalid_request' })
    if (!options.pilotCustomExercisePhotos) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => options.pilotCustomExercisePhotos!.sign(session, exerciseId),
      result => reply.header('cache-control', 'no-store').send(result))
  })

  app.post('/v1/custom-exercises', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const draft = readCustomExerciseDraft(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (draft === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.createCustomExercise(sessionToken, draft),
      (exercise) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ exercise }),
    )
  })

  app.put('/v1/custom-exercises/:exerciseId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { exerciseId } = request.params as { exerciseId?: unknown }
    const command = readVersionedCustomExerciseRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof exerciseId !== 'string' || !uuidPattern.test(exerciseId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.updateCustomExercise(
        sessionToken,
        exerciseId,
        command.draft,
        command.expectedVersion,
      ),
      (exercise) => reply.header('cache-control', 'no-store').send({ exercise }),
    )
  })

  app.put('/v1/custom-exercises/:exerciseId/archive', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { exerciseId } = request.params as { exerciseId?: unknown }
    const command = readArchiveRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof exerciseId !== 'string' || !uuidPattern.test(exerciseId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotDomainWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.setCustomExerciseArchived(
        sessionToken,
        exerciseId,
        command.archived,
        command.expectedVersion,
      ),
      (exercise) => reply.header('cache-control', 'no-store').send({ exercise }),
    )
  })

  app.post('/v1/progress', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const command = readVersionedProgressRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined || command.draft.id !== null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveProgress(sessionToken, command.draft, command.expectedVersion),
      (progress) => reply.header('cache-control', 'no-store').code(201).send({ progress }))
  })

  app.put('/v1/progress/:progressId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { progressId } = request.params as { progressId?: unknown }
    const command = readVersionedProgressRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof progressId !== 'string' || !uuidPattern.test(progressId)
      || command === undefined || command.draft.id !== progressId
      || command.expectedVersion === null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveProgress(sessionToken, command.draft, command.expectedVersion),
      (progress) => reply.header('cache-control', 'no-store').send({ progress }))
  })

  app.delete('/v1/progress/:progressId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { progressId } = request.params as { progressId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof progressId !== 'string' || !uuidPattern.test(progressId)
      || expectedVersion === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.deleteProgress(sessionToken, progressId, expectedVersion),
      (version) => reply.header('cache-control', 'no-store').send({ progress: { id: progressId, version } }))
  })

  app.post('/v1/progress-metrics', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const command = readVersionedMetricRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined || command.draft.id !== null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveMetric(sessionToken, command.draft, command.expectedVersion),
      (metric) => reply.header('cache-control', 'no-store').code(201).send({ metric }))
  })

  app.put('/v1/progress-metrics/:metricId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { metricId } = request.params as { metricId?: unknown }
    const command = readVersionedMetricRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof metricId !== 'string' || !uuidPattern.test(metricId)
      || command === undefined || command.draft.id !== metricId
      || command.expectedVersion === null) return reply.code(400).send({ error: 'invalid_request' })
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveMetric(sessionToken, command.draft, command.expectedVersion),
      (metric) => reply.header('cache-control', 'no-store').send({ metric }))
  })

  app.put('/v1/progress-metrics/:metricId/archive', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { metricId } = request.params as { metricId?: unknown }
    const command = readArchiveRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof metricId !== 'string' || !uuidPattern.test(metricId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.setMetricArchived(sessionToken, metricId, command.archived, command.expectedVersion),
      (metric) => reply.header('cache-control', 'no-store').send({ metric }))
  })

  app.post('/v1/goals', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const command = readVersionedGoalRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined || command.draft.id !== null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveGoal(sessionToken, command.draft, command.expectedVersion),
      (goal) => reply.header('cache-control', 'no-store').code(201).send({ goal }))
  })

  app.put('/v1/goals/:goalId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { goalId } = request.params as { goalId?: unknown }
    const command = readVersionedGoalRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof goalId !== 'string' || !uuidPattern.test(goalId)
      || command === undefined || command.draft.id !== goalId
      || command.expectedVersion === null) return reply.code(400).send({ error: 'invalid_request' })
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveGoal(sessionToken, command.draft, command.expectedVersion),
      (goal) => reply.header('cache-control', 'no-store').send({ goal }))
  })

  app.put('/v1/goals/:goalId/archive', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { goalId } = request.params as { goalId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof goalId !== 'string' || !uuidPattern.test(goalId) || expectedVersion === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.archiveGoal(sessionToken, goalId, expectedVersion),
      (version) => reply.header('cache-control', 'no-store').send({ goal: { id: goalId, version } }))
  })

  app.post('/v1/goal-stages', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const command = readVersionedGoalStageRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (command === undefined || command.draft.id !== null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveStage(sessionToken, command.draft, command.expectedVersion),
      (stage) => reply.header('cache-control', 'no-store').code(201).send({ stage }))
  })

  app.put('/v1/goal-stages/:stageId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { stageId } = request.params as { stageId?: unknown }
    const command = readVersionedGoalStageRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof stageId !== 'string' || !uuidPattern.test(stageId)
      || command === undefined || command.draft.id !== stageId
      || command.expectedVersion === null) return reply.code(400).send({ error: 'invalid_request' })
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.saveStage(sessionToken, command.draft, command.expectedVersion),
      (stage) => reply.header('cache-control', 'no-store').send({ stage }))
  })

  app.delete('/v1/goal-stages/:stageId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { stageId } = request.params as { stageId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof stageId !== 'string' || !uuidPattern.test(stageId) || expectedVersion === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const data = options.pilotProgressData
    if (data === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => data.deleteStage(sessionToken, stageId, expectedVersion),
      () => reply.header('cache-control', 'no-store').send({ stage: { id: stageId, deleted: true } }))
  })

  app.get('/v1/workout-templates', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const templates = options.pilotWorkoutTemplates
    if (templates === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => templates.list(session), (items) => reply.header('cache-control', 'no-store').send({ templates: items }))
  })

  app.get('/v1/workout-templates/:templateId', async (request, reply) => {
    const session = readCompatibleYandexActorSession(request.headers)
    const { templateId } = request.params as { templateId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof templateId !== 'string' || !uuidPattern.test(templateId)) return reply.code(400).send({ error: 'invalid_request' })
    const templates = options.pilotWorkoutTemplates
    if (templates === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => templates.get(session, templateId), (template) => reply.header('cache-control', 'no-store').send({ template }))
  })

  app.post('/v1/workout-templates', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const command = readWorkoutTemplateRequest(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (command === undefined || command.expectedVersion !== null) return reply.code(400).send({ error: 'invalid_request' })
    const templates = options.pilotWorkoutTemplates
    if (templates === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => templates.save(session, command.draft, null), (template) => reply.header('cache-control', 'no-store').code(201).send({ template }))
  })

  app.put('/v1/workout-templates/:templateId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { templateId } = request.params as { templateId?: unknown }
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof templateId !== 'string' || !uuidPattern.test(templateId)) return reply.code(400).send({ error: 'invalid_request' })
    const command = readWorkoutTemplateRequest(request.body, templateId)
    if (command === undefined || command.expectedVersion === null) return reply.code(400).send({ error: 'invalid_request' })
    const templates = options.pilotWorkoutTemplates
    if (templates === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => templates.save(session, command.draft, command.expectedVersion), (template) => reply.header('cache-control', 'no-store').send({ template }))
  })

  app.delete('/v1/workout-templates/:templateId', async (request, reply) => {
    const session = readYandexActorSession(request.headers)
    const { templateId } = request.params as { templateId?: unknown }
    const version = readWorkoutTemplateVersion(request.body)
    if (session === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (session.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof templateId !== 'string' || !uuidPattern.test(templateId) || version === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const templates = options.pilotWorkoutTemplates
    if (templates === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => templates.archive(session, templateId, version), (nextVersion) => reply.header('cache-control', 'no-store').send({ template: { id: templateId, version: nextVersion } }))
  })

  app.post('/v1/workouts/quick-start', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send({ error: 'invalid_request' })
    const fields = body as Record<string, unknown>
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (typeof fields.operationId !== 'string' || !uuidPattern.test(fields.operationId)
      || (fields.clientId !== null && fields.clientId !== undefined
        && (typeof fields.clientId !== 'string' || !uuidPattern.test(fields.clientId)))) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    if (fields.trainingFormat !== undefined && fields.trainingFormat !== 'self' && fields.trainingFormat !== 'with_trainer' && fields.trainingFormat !== 'online' && fields.trainingFormat !== 'in_person') return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotWorkoutsWriter
    if (!writer) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => fields.trainingFormat === 'online' || fields.trainingFormat === 'in_person' ? writer.quickStart(sessionToken,(fields.clientId as string|null|undefined)??null,fields.operationId as string,'with_trainer',fields.trainingFormat) : writer.quickStart(sessionToken,(fields.clientId as string|null|undefined)??null,fields.operationId as string,fields.trainingFormat as 'self'|'with_trainer'|undefined),
      (started) => reply.header('cache-control', 'no-store').send({ workout: started }))
  })

  app.post('/v1/workouts/:workoutId/cancel-empty', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    const { workoutId } = request.params as { workoutId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId) || expectedVersion === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (!writer) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.cancelEmpty(sessionToken, workoutId, expectedVersion),
      (version) => reply.header('cache-control', 'no-store').send({ workout: { version } }))
  })

  app.post('/v1/workouts', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const command = readSavePlannedWorkoutRequest(request.body, null)
    if (command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.savePlanned(
        sessionToken,
        command.draft,
        command.expectedVersion,
      ),
      (saved) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ workout: saved }),
    )
  })

  app.post('/v1/workouts/completed', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const command = readSavePlannedWorkoutRequest(request.body, null)
    if (command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.saveCompleted(
        sessionToken,
        command.draft,
        command.expectedVersion,
      ),
      (saved) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ workout: saved }),
    )
  })

  app.put('/v1/workouts/:workoutId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const command = readSavePlannedWorkoutRequest(request.body, workoutId)
    if (command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.savePlanned(
        sessionToken,
        command.draft,
        command.expectedVersion,
      ),
      (saved) => reply
        .header('cache-control', 'no-store')
        .send({ workout: saved }),
    )
  })

  app.put('/v1/workouts/:workoutId/completed', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const command = readSavePlannedWorkoutRequest(request.body, workoutId)
    if (command === undefined || command.expectedVersion === null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const expectedVersion = command.expectedVersion
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.saveCompleted(
        sessionToken,
        command.draft,
        expectedVersion,
      ),
      (saved) => reply
        .header('cache-control', 'no-store')
        .send({ workout: saved }),
    )
  })

  app.post('/v1/workouts/:workoutId/result', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const command = readSavePlannedWorkoutRequest(request.body, workoutId)
    if (command === undefined || command.expectedVersion === null) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const expectedVersion = command.expectedVersion
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.recordPlannedResult(
        sessionToken,
        command.draft,
        expectedVersion,
      ),
      (saved) => reply
        .header('cache-control', 'no-store')
        .send({ workout: saved }),
    )
  })

  app.delete('/v1/workouts/:workoutId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const expectedVersion = readExpectedVersion(request.body)
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || expectedVersion === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.deleteWorkout(sessionToken, workoutId, expectedVersion),
      (version) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.post('/v1/workouts/:workoutId/cancel', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || expectedVersion === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.cancelPlanned(sessionToken, workoutId, expectedVersion),
      (version) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.post('/v1/workouts/:workoutId/reschedule', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readRescheduleWorkoutRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.reschedule(
        sessionToken,
        workoutId,
        command.workoutDate,
        command.startTime,
        command.expectedVersion,
        command.slot,
      ),
      (version) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/comment', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutCommentRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.setClientComment(
        sessionToken,
        workoutId,
        command.comment,
        command.expectedVersion,
      ),
      (version) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/title', async (request, reply) => {
    const sessionToken = readYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutTitleRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (sessionToken.accessMode !== 'read_write') return reply.code(403).send({ error: 'read_write_session_required' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.rename(sessionToken, workoutId, command.title, command.expectedVersion),
      version => reply.header('cache-control', 'no-store').send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/duration', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutDurationRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.setActualDuration(sessionToken, workoutId, command.actualDurationSec, command.expectedVersion),
      (version) => reply.header('cache-control', 'no-store').send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/feedback', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutFeedbackRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.submitFeedback(sessionToken, workoutId, command),
      (version) => reply.header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/review', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutTrainerResponseRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.setReview(sessionToken, workoutId, command),
      (version) => reply.header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/question', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutQuestionRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.askQuestion(
        sessionToken, workoutId, command.question, command.expectedVersion,
      ),
      (version) => reply.header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.put('/v1/workouts/:workoutId/question/answer', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readWorkoutTrainerResponseRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || command === undefined || command.review.length === 0) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.answerQuestion(sessionToken, workoutId, command),
      (version) => reply.header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.post('/v1/workouts/:workoutId/question/resolve', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const expectedVersion = readExpectedVersion(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || expectedVersion === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.resolveQuestion(sessionToken, workoutId, expectedVersion),
      (version) => reply.header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, version } }),
    )
  })

  app.post('/v1/clients/:clientId/attention/snooze', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(
      reply,
      () => writer.snoozeAttention(sessionToken, clientId),
      (snoozedUntil) => reply.header('cache-control', 'no-store')
        .send({ client: { id: clientId, snoozedUntil } }),
    )
  })

  app.post('/v1/workouts/:workoutId/start', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.startLive(
        sessionToken,
        workoutId,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, ...result } }),
    )
  })

  app.post('/v1/workouts/:workoutId/exercises', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readLiveExerciseRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.appendLiveExercise(
        sessionToken,
        workoutId,
        command.exercise,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({
          exercise: {
            id: result.resourceId,
            replayed: result.replayed,
            version: result.version,
          },
        }),
    )
  })

  app.post('/v1/workout-exercises/:exerciseId/sets', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { exerciseId } = request.params as { exerciseId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof exerciseId !== 'string'
      || !uuidPattern.test(exerciseId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.appendLiveSet(
        sessionToken,
        exerciseId,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({
          set: {
            id: result.resourceId,
            replayed: result.replayed,
            version: result.version,
          },
        }),
    )
  })

  app.post('/v1/workouts/:workoutId/blocks/:blockId/rounds', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, blockId } = request.params as { workoutId?: unknown; blockId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof blockId !== 'string' || !uuidPattern.test(blockId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.appendLiveRound(sessionToken, workoutId, blockId, command.expectedVersion, command.operationId),
      (result) => reply.header('cache-control', 'no-store').code(201).send({ block: {
        id: result.resourceId, replayed: result.replayed, version: result.version,
      } }),
    )
  })

  app.delete('/v1/workouts/:workoutId/blocks/:blockId/rounds/:position', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, blockId, position } = request.params as { workoutId?: unknown; blockId?: unknown; position?: unknown }
    const command = readLiveOperationRequest(request.body)
    const roundPosition = typeof position === 'string' && /^(0|[1-9][0-9]?)$/.test(position) ? Number(position) : NaN
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof blockId !== 'string' || !uuidPattern.test(blockId)
      || !Number.isInteger(roundPosition) || roundPosition < 1 || roundPosition > 19
      || command === undefined) return reply.code(400).send({ error: 'invalid_request' })
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.removeLastLiveRound(sessionToken, workoutId, blockId, roundPosition, command.expectedVersion, command.operationId),
      (result) => reply.header('cache-control', 'no-store').send({ block: {
        id: result.resourceId, replayed: result.replayed, version: result.version,
      } }),
    )
  })

  app.post('/v1/workouts/:workoutId/blocks/:blockId/split', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, blockId } = request.params as { workoutId?: unknown; blockId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof blockId !== 'string' || !uuidPattern.test(blockId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.splitLiveSuperset(sessionToken, workoutId, blockId, command.expectedVersion, command.operationId),
      (result) => reply.header('cache-control', 'no-store').send({ block: {
        id: result.resourceId, replayed: result.replayed, version: result.version,
      } }),
    )
  })

  app.delete('/v1/workout-sets/:setId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { setId } = request.params as { setId?: unknown }
    const command = readLiveSetRemovalRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof setId !== 'string'
      || !uuidPattern.test(setId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.removeLiveSet(
        sessionToken,
        setId,
        command.expectedVersion,
        command.operationId,
        command.expectedSetVersion,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({
          set: {
            id: result.resourceId,
            replayed: result.replayed,
            version: result.version,
          },
        }),
    )
  })

  app.delete('/v1/workouts/:workoutId/exercises/:exerciseId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, exerciseId } = request.params as { workoutId?: unknown; exerciseId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof exerciseId !== 'string' || !uuidPattern.test(exerciseId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.removeLiveExercise(sessionToken, workoutId, exerciseId, command.expectedVersion, command.operationId),
      (result) => reply.header('cache-control', 'no-store').send({ exercise: {
        id: result.resourceId, replayed: result.replayed, version: result.version,
      } }),
    )
  })

  app.post(
    '/v1/workouts/:workoutId/blocks/:blockId/reorder',
    async (request, reply) => {
      const sessionToken = readCompatibleYandexActorSession(request.headers)
      const { workoutId, blockId } = request.params as {
        blockId?: unknown
        workoutId?: unknown
      }
      const command = readLiveReorderRequest(request.body)
      if (sessionToken === undefined) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (
        typeof workoutId !== 'string'
        || !uuidPattern.test(workoutId)
        || typeof blockId !== 'string'
        || !uuidPattern.test(blockId)
        || command === undefined
      ) {
        return reply.code(400).send({ error: 'invalid_request' })
      }
      const writer = options.pilotWorkoutsWriter
      if (writer === undefined) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      return sendPilotCommand(
        reply,
        () => writer.reorderLiveBlock(
          sessionToken,
          workoutId,
          blockId,
          command.direction,
          command.expectedVersion,
          command.operationId,
        ),
        (result) => reply
          .header('cache-control', 'no-store')
          .send({
            block: {
              id: result.resourceId,
              replayed: result.replayed,
              version: result.version,
            },
          }),
      )
    },
  )

  app.post('/v1/workouts/:workoutId/blocks/:blockId/move', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, blockId } = request.params as { workoutId?: unknown; blockId?: unknown }
    const command = readLiveMoveRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof blockId !== 'string' || !uuidPattern.test(blockId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (!writer?.moveLiveBlock) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply, () => writer.moveLiveBlock!(sessionToken, workoutId, blockId,
      command.targetIndex, command.expectedVersion, command.operationId),
    (result) => reply.header('cache-control', 'no-store').send({
      block: { id: result.resourceId, replayed: result.replayed, version: result.version },
    }))
  })

  app.post('/v1/workouts/:workoutId/blocks/:blockId/merge-next', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId, blockId } = request.params as { workoutId?: unknown; blockId?: unknown }
    const command = readLiveMergeBlockRequest(request.body)
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (typeof workoutId !== 'string' || !uuidPattern.test(workoutId)
      || typeof blockId !== 'string' || !uuidPattern.test(blockId) || command === undefined) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    return sendPilotCommand(reply,
      () => writer.mergeLiveBlockWithNext(sessionToken, workoutId, blockId, command.preset,
        command.expectedVersion, command.operationId),
      (result) => reply.header('cache-control', 'no-store').send({ block: {
        id: result.resourceId, replayed: result.replayed, version: result.version,
      } }),
    )
  })

  app.put(
    '/v1/workouts/:workoutId/exercises/:exerciseId',
    async (request, reply) => {
      const sessionToken = readCompatibleYandexActorSession(request.headers)
      const { workoutId, exerciseId } = request.params as {
        exerciseId?: unknown
        workoutId?: unknown
      }
      const command = readLiveExerciseRequest(request.body)
      if (sessionToken === undefined) {
        return reply.code(401).send({ error: 'unauthorized' })
      }
      if (
        typeof workoutId !== 'string'
        || !uuidPattern.test(workoutId)
        || typeof exerciseId !== 'string'
        || !uuidPattern.test(exerciseId)
        || command === undefined
      ) {
        return reply.code(400).send({ error: 'invalid_request' })
      }
      const writer = options.pilotWorkoutsWriter
      if (writer === undefined) {
        return reply.code(503).send({ error: 'service_unavailable' })
      }
      return sendPilotCommand(
        reply,
        () => writer.replaceLiveExercise(
          sessionToken,
          workoutId,
          exerciseId,
          command.exercise,
          command.expectedVersion,
          command.operationId,
        ),
        (result) => reply
          .header('cache-control', 'no-store')
          .send({
            exercise: {
              id: result.resourceId,
              replayed: result.replayed,
              version: result.version,
            },
          }),
      )
    },
  )

  app.put('/v1/workout-exercises/:exerciseId/comment', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { exerciseId } = request.params as { exerciseId?: unknown }
    const command = readLiveCommentRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof exerciseId !== 'string'
      || !uuidPattern.test(exerciseId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.setLiveExerciseComment(
        sessionToken,
        exerciseId,
        command.comment,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({
          exercise: {
            id: result.resourceId,
            replayed: result.replayed,
            version: result.version,
          },
        }),
    )
  })

  app.put('/v1/workout-sets/:setId/draft', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { setId } = request.params as { setId?: unknown }
    const command = readLiveSetRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof setId !== 'string'
      || !uuidPattern.test(setId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.saveLiveSet(
        sessionToken,
        setId,
        command.draft,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ set: { id: setId, ...result } }),
    )
  })

  app.post('/v1/workout-sets/:setId/confirm', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { setId } = request.params as { setId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof setId !== 'string'
      || !uuidPattern.test(setId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.confirmLiveSet(
        sessionToken,
        setId,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ set: { id: setId, ...result } }),
    )
  })

  app.post('/v1/workout-sets/:setId/unconfirm', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { setId } = request.params as { setId?: unknown }
    const command = readLiveOperationRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof setId !== 'string'
      || !uuidPattern.test(setId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.unconfirmLiveSet(
        sessionToken,
        setId,
        command.expectedVersion,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ set: { id: setId, ...result } }),
    )
  })

  for (const finishPath of ['/v1/workouts/:workoutId/finish','/v1/workouts/:workoutId/finish-single']) {
  app.post(finishPath, async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readFinishWorkoutRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
      || (finishPath.endsWith('/finish-single') && !command?.attendance?.singleService)
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.finishLive(
        sessionToken,
        workoutId,
        command.expectedVersion,
        command.operationId,
        ...(command.attendance ? [command.attendance] : []),
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, ...result } }),
    )
  })

  }

  app.post('/v1/workouts/:workoutId/pause', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { workoutId } = request.params as { workoutId?: unknown }
    const command = readLivePauseRequest(request.body)
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof workoutId !== 'string'
      || !uuidPattern.test(workoutId)
      || command === undefined
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotWorkoutsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    return sendPilotCommand(
      reply,
      () => writer.setLivePause(
        sessionToken,
        workoutId,
        command.paused,
        command.operationId,
      ),
      (result) => reply
        .header('cache-control', 'no-store')
        .send({ workout: { id: workoutId, ...result } }),
    )
  })

  app.post('/v1/invitations', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const body = request.body
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof body !== 'object'
      || body === null
      || !('clientId' in body)
      || !('targetRole' in body)
      || typeof body.clientId !== 'string'
      || !uuidPattern.test(body.clientId)
      || (body.targetRole !== 'client' && body.targetRole !== 'trainer')
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotConnectionsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    const clientId = body.clientId
    const targetRole = body.targetRole

    return sendPilotCommand(
      reply,
      () => writer.createInvitation(sessionToken, clientId, targetRole),
      (invitation) => reply
        .header('cache-control', 'no-store')
        .code(201)
        .send({ invitation }),
    )
  })

  const invitationTokenPattern = /^[A-F0-9]{12}\.[0-9a-f]{64}$/

  app.post('/v1/invitation-links/preview', async (request, reply) => {
    const body = request.body
    if (
      typeof body !== 'object'
      || body === null
      || !('token' in body)
      || typeof body.token !== 'string'
      || !invitationTokenPattern.test(body.token.trim())
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const invitationLinks = options.pilotInvitationLinks
    if (invitationLinks === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    try {
      const invitation = await invitationLinks.preview(body.token.trim())
      if (invitation === null) return reply.code(404).send({ error: 'resource_not_found' })
      return reply.header('cache-control', 'no-store').send({ invitation })
    } catch (error) {
      return sendSafeDatabaseFailure(reply, error, 'Invitation preview failed')
    }
  })

  app.post('/v1/invitation-links', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const body = request.body
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (
      typeof body !== 'object'
      || body === null
      || !('clientId' in body)
      || !('targetRole' in body)
      || typeof body.clientId !== 'string'
      || !uuidPattern.test(body.clientId)
      || (body.targetRole !== 'client' && body.targetRole !== 'trainer')
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const invitationLinks = options.pilotInvitationLinks
    if (invitationLinks === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    const clientId = body.clientId
    const targetRole = body.targetRole
    return sendPilotCommand(
      reply,
      () => invitationLinks.create(sessionToken, clientId, targetRole),
      (invitation) => reply.header('cache-control', 'no-store').code(201).send({ invitation }),
    )
  })

  app.post('/v1/invitation-links/new-client', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const body = request.body
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (
      typeof body !== 'object'
      || body === null
      || !('fullName' in body)
      || !('operationId' in body)
      || typeof body.fullName !== 'string'
      || typeof body.operationId !== 'string'
      || !uuidPattern.test(body.operationId)
      || body.fullName.trim().length < 2
      || body.fullName.trim().length > 120
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const invitationLinks = options.pilotInvitationLinks
    if (invitationLinks === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    const fullName = body.fullName.trim()
    const operationId = body.operationId
    return sendPilotCommand(
      reply,
      () => invitationLinks.createForNewClient(sessionToken, fullName, operationId),
      (result) => reply.header('cache-control', 'no-store').code(201).send(result),
    )
  })

  app.post('/v1/invitation-links/claim', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const body = request.body
    if (sessionToken === undefined) return reply.code(401).send({ error: 'unauthorized' })
    if (
      typeof body !== 'object'
      || body === null
      || !('token' in body)
      || typeof body.token !== 'string'
      || !invitationTokenPattern.test(body.token.trim())
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const invitationLinks = options.pilotInvitationLinks
    if (invitationLinks === undefined) return reply.code(503).send({ error: 'service_unavailable' })
    const token = body.token.trim()
    return sendPilotCommand(
      reply,
      () => invitationLinks.claim(sessionToken, token),
      (clientId) => reply.header('cache-control', 'no-store').send({ clientId }),
    )
  })

  app.post('/v1/invitations/claim', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const body = request.body
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof body !== 'object'
      || body === null
      || !('code' in body)
      || typeof body.code !== 'string'
      || !/^[A-Za-z0-9]{12}$/.test(body.code.trim())
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotConnectionsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }
    const code = body.code.trim().toUpperCase()

    return sendPilotCommand(
      reply,
      () => writer.claimInvitation(sessionToken, code),
      (clientId) => reply
        .header('cache-control', 'no-store')
        .send({ clientId }),
    )
  })

  app.delete('/v1/invitations/:invitationId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { invitationId } = request.params as { invitationId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof invitationId !== 'string' || !uuidPattern.test(invitationId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotConnectionsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    return sendPilotCommand(
      reply,
      () => writer.revokeInvitation(sessionToken, invitationId),
      () => reply.code(204).send(),
    )
  })

  app.delete('/v1/clients/:clientId/trainers/:trainerId', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId, trainerId } = request.params as {
      clientId?: unknown
      trainerId?: unknown
    }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (
      typeof clientId !== 'string'
      || !uuidPattern.test(clientId)
      || typeof trainerId !== 'string'
      || !uuidPattern.test(trainerId)
    ) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotConnectionsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    return sendPilotCommand(
      reply,
      () => writer.removeTrainer(
        sessionToken,
        clientId,
        trainerId,
      ),
      () => reply.code(204).send(),
    )
  })

  app.delete('/v1/clients/:clientId/memberships/me', async (request, reply) => {
    const sessionToken = readCompatibleYandexActorSession(request.headers)
    const { clientId } = request.params as { clientId?: unknown }
    if (sessionToken === undefined) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    if (typeof clientId !== 'string' || !uuidPattern.test(clientId)) {
      return reply.code(400).send({ error: 'invalid_request' })
    }
    const writer = options.pilotConnectionsWriter
    if (writer === undefined) {
      return reply.code(503).send({ error: 'service_unavailable' })
    }

    return sendPilotCommand(
      reply,
      () => writer.leaveClient(sessionToken, clientId),
      () => reply.code(204).send(),
    )
  })

  registerNutritionRoutes(app, options.nutritionDiary)

  if (options.databasePool !== undefined) {
    app.addHook('onClose', async () => options.databasePool?.end())
  }

  return app
}
