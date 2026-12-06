import { DatabaseAccountDataExporter } from './account-data-export.js'
import { CorporateProfilesStore } from './corporate-profile.js'
import { CorporateDutiesStore } from './corporate-duties.js'
import { CorporatePersonalStore } from './corporate-personal.js'
import { DatabasePilotClientPhotos } from './client-profile-photo.js'
import { TrainerConnectionConfirmationStore } from './trainer-connection-confirmation.js'
import { CorporateInvitationsStore } from './corporate-invitations.js'
import { CorporateServicesStore } from './corporate-services.js'
import { DatabaseChatMeetings, readJitsiConfig } from './chat-meetings.js'
import { DatabaseCorporateAdminLoginObserver } from './corporate-admin-login.js'
import { DatabasePrivateAnalyticsLoginObserver } from './private-analytics-login.js'
import { PrivateAnalyticsStore } from './private-analytics.js'
import { CorporateAdminStore } from './corporate-admin.js'
import { buildApp } from './app.js'
import { DatabasePilotCustomExercisePhotos } from './custom-exercise-photo.js'
import { aiFunctionsEnabled } from './ai-functions-enabled.js'
import { DatabaseWorkoutHomeReader } from './workout-home-reader.js'
import { YandexIdentityClient } from './auth/yandex-identity.js'
import { YandexOAuthCodeClient } from './auth/yandex-oauth-code.js'
import { buildDatabaseConnectionConfig } from './db/connection-config.js'
import { PgDatabasePool } from './db/pg-pool.js'
import { DatabasePilotClientsReader } from './pilot-clients-reader.js'
import { DatabasePilotAppFeedbackWriter } from './pilot-app-feedback-writer.js'
import { DatabasePilotAssistantState } from './pilot-assistant-state.js'
import { DatabasePilotAssistantTurnRunner } from './pilot-assistant-turn.js'
import { DatabasePilotPushNotifications } from './pilot-push-notifications.js'
import { DatabasePilotChat } from './pilot-chat.js'
import {
  readMediaStorageConfig,
  YandexChatMediaStore,
  YandexMediaObjectStorage,
  YandexVitalMediaSigner,
} from './object-storage-media.js'
import { DatabasePilotConnectionsReader } from './pilot-connections-reader.js'
import { DatabasePilotConnectionsWriter } from './pilot-connections-writer.js'
import { DatabasePilotInvitationLinks } from './pilot-invitation-links.js'
import { DatabasePilotLegal } from './pilot-legal.js'
import { DatabasePilotDomainWriter } from './pilot-domain-writer.js'
import { DatabasePilotProfileReader } from './pilot-profile-reader.js'
import { DatabasePilotSessionIssuer } from './pilot-session.js'
import { DatabasePilotTrainingDataReader } from './pilot-training-data-reader.js'
import { DatabaseClientWorkoutStatsReader } from './client-workout-stats.js'
import { DatabasePilotTrainerWorkspace } from './pilot-trainer-workspace.js'
import { DatabasePilotWorkoutsWriter } from './pilot-workouts-writer.js'
import { DatabasePilotWorkoutTemplates } from './workout-templates.js'
import { DatabasePilotProgressData } from './progress-data.js'
import { DatabasePilotWorkoutParser } from './pilot-workout-parser.js'
import { DatabasePilotTrainingSummaries } from './training-summary.js'
import { YandexWorkoutParser } from './legacy-workout-parser.js'
import { DatabaseYandexNativeRegistrar } from './yandex-native-registration.js'
import { DatabaseYandexAuthHandoffService } from './yandex-auth-handoff.js'
import {
  DatabaseYandexAppSessionIssuer,
  DatabaseYandexAppSessionReader,
  DatabaseYandexAppSessionRevoker,
} from './yandex-app-session.js'
import { buildYandexAiAuthorization } from './yandex-ai-authorization.js'
import { DatabasePilotTrainerProfiles } from './trainer-profile.js'
import { DatabasePilotTrainerDiscovery } from './trainer-discovery.js'
import { DatabasePilotFavoriteWorkouts } from './favorite-workouts.js'
import { parseAllowedOrigins } from './cors-origins.js'
import { DatabaseTrainerScheduleV2Claimer } from './trainer-schedule-v2-claim.js'
import { DatabaseTrainerScheduleV2AutoActivator } from './trainer-schedule-v2-auto-activation.js'
import { DatabaseFitLimeAutoActivator } from './fit-lime-auto-activation.js'
import { DatabaseAssistantFeatureLinksAutoActivator } from './assistant-feature-links-auto-activation.js'
import { DatabasePilotTrainerFinance } from './trainer-finance.js'
import { DatabaseNutritionDiary } from './nutrition-diary.js'
import { createNutritionCatalog } from './nutrition-catalog.js'
import { DatabaseNutritionAutoActivator, readNativeNutritionPilot, readNutritionBarcodePilot } from './nutrition-pilot.js'

function parsePort(value: string | undefined): number {
  if (value === undefined) return 8080

  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535')
  }
  return port
}

const databaseConfig = buildDatabaseConnectionConfig('DATABASE')
const aiEnabled = aiFunctionsEnabled()
const databasePool =
  databaseConfig === undefined ? undefined : new PgDatabasePool(databaseConfig, 'api')
// Production food rollout is native-only; even an empty configuration never
// falls back to stale legacy UUID variables or another experiment's cohort.
const nutritionPilot = readNativeNutritionPilot(process.env.NUTRITION_ENABLED, process.env.NUTRITION_LOGIN_COHORT)
const nutritionBarcodePilot = readNutritionBarcodePilot(process.env.NUTRITION_BARCODE_ENABLED, process.env.NUTRITION_BARCODE_LOGIN_HASH)
const nutritionAutoActivator = databasePool === undefined ? undefined : new DatabaseNutritionAutoActivator(databasePool, nutritionPilot)
const defaultNutritionCatalog = createNutritionCatalog()
const barcodeNutritionCatalog = process.env.NUTRITION_PEREK_API_KEY === undefined || process.env.NUTRITION_PEREK_API_KEY === ''
  ? undefined
  : createNutritionCatalog(process.env.NUTRITION_PEREK_API_KEY)
const nutritionDiary = databasePool === undefined ? undefined : new DatabaseNutritionDiary(
  databasePool, defaultNutritionCatalog, nutritionPilot, nutritionBarcodePilot, barcodeNutritionCatalog,
)
const identityProvider =
  process.env.YANDEX_OAUTH_CLIENT_ID === undefined
    ? undefined
    : new YandexIdentityClient({
      ...(databasePool === undefined ? {} : { corporateAdminObserver: new DatabaseCorporateAdminLoginObserver(databasePool) }),
      ...(databasePool === undefined ? {} : { privateAnalyticsObserver: new DatabasePrivateAnalyticsLoginObserver(databasePool) }),
        expectedClientId: process.env.YANDEX_OAUTH_CLIENT_ID,
      })
const oauthCodeProvider =
  process.env.YANDEX_OAUTH_CLIENT_ID === undefined
    ? undefined
    : new YandexOAuthCodeClient({ clientId: process.env.YANDEX_OAUTH_CLIENT_ID })
const pilotProfileReader =
  databasePool === undefined
    ? undefined
    : new DatabasePilotProfileReader(databasePool)
const pilotSessionIssuer =
  databasePool === undefined
    ? undefined
    : new DatabasePilotSessionIssuer(databasePool)
const yandexAppSessionIssuer =
  databasePool === undefined
    ? undefined
    : new DatabaseYandexAppSessionIssuer(databasePool, undefined, nutritionPilot, nutritionBarcodePilot)
const yandexAppSessionReader =
  databasePool === undefined
    ? undefined
    : new DatabaseYandexAppSessionReader(databasePool, nutritionPilot, nutritionBarcodePilot)
const yandexAppSessionRevoker =
  databasePool === undefined
    ? undefined
    : new DatabaseYandexAppSessionRevoker(databasePool)
const trainerScheduleV2Claimer = databasePool === undefined
  ? undefined
  : new DatabaseTrainerScheduleV2Claimer(databasePool)
const trainerScheduleV2AutoActivator = databasePool === undefined
  ? undefined
  : new DatabaseTrainerScheduleV2AutoActivator(databasePool)
const fitLimeAutoActivator = databasePool === undefined
  ? undefined
  : new DatabaseFitLimeAutoActivator(databasePool)
const assistantFeatureLinksAutoActivator = databasePool === undefined
  ? undefined
  : new DatabaseAssistantFeatureLinksAutoActivator(databasePool)
const yandexNativeRegistrationEnabled =
  process.env.YANDEX_NATIVE_REGISTRATION_ENABLED === 'true'
const yandexOnlyAuthEnabled =
  process.env.YANDEX_ONLY_AUTH_ENABLED === 'true'
const yandexNativeRegistrar =
  databasePool === undefined || !yandexNativeRegistrationEnabled
    ? undefined
    : new DatabaseYandexNativeRegistrar(databasePool)
const yandexAuthHandoffService =
  databasePool === undefined || !yandexOnlyAuthEnabled
    ? undefined
    : new DatabaseYandexAuthHandoffService(databasePool)
const pilotClientsReader =
  databasePool === undefined
    ? undefined
    : new DatabasePilotClientsReader(databasePool)
const pilotAppFeedbackWriter =
  databasePool === undefined
    ? undefined
    : new DatabasePilotAppFeedbackWriter(databasePool)
const pilotAssistantState =
  databasePool === undefined
    ? undefined
    : new DatabasePilotAssistantState(databasePool)
const pilotAssistantTurnRunner =
  databasePool === undefined || !aiEnabled
    ? undefined
    : new DatabasePilotAssistantTurnRunner(databasePool)
const pilotPushNotifications =
  databasePool === undefined
    ? undefined
    : new DatabasePilotPushNotifications(databasePool)
const pilotConnectionsReader =
  databasePool === undefined
    ? undefined
    : new DatabasePilotConnectionsReader(databasePool)
const pilotConnectionsWriter =
  databasePool === undefined
    ? undefined
    : new DatabasePilotConnectionsWriter(databasePool)
const pilotInvitationLinks = databasePool === undefined
  ? undefined
  : new DatabasePilotInvitationLinks(databasePool)
const pilotLegal = databasePool === undefined
  ? undefined
  : new DatabasePilotLegal(databasePool)
const pilotDomainWriter =
  databasePool === undefined
    ? undefined
    : new DatabasePilotDomainWriter(databasePool)
const pilotTrainingDataReader =
  databasePool === undefined
    ? undefined
    : new DatabasePilotTrainingDataReader(databasePool)
const pilotTrainerWorkspace = databasePool === undefined
  ? undefined
  : new DatabasePilotTrainerWorkspace(databasePool)
const pilotTrainerDiscovery = databasePool === undefined
  ? undefined
  : new DatabasePilotTrainerDiscovery(databasePool)
const pilotFavoriteWorkouts = databasePool === undefined
  ? undefined
  : new DatabasePilotFavoriteWorkouts(databasePool)
const pilotTrainerFinance = databasePool === undefined
  ? undefined
  : new DatabasePilotTrainerFinance(databasePool)
const pilotWorkoutsWriter =
  databasePool === undefined
    ? undefined
    : new DatabasePilotWorkoutsWriter(databasePool)
const pilotWorkoutTemplates =
  databasePool === undefined
    ? undefined
    : new DatabasePilotWorkoutTemplates(databasePool)
const pilotProgressData =
  databasePool === undefined
    ? undefined
    : new DatabasePilotProgressData(databasePool)
const yandexAiAuthorization = aiEnabled ? buildYandexAiAuthorization() : undefined
const pilotWorkoutParser =
  !aiEnabled || databasePool === undefined
    || yandexAiAuthorization === undefined
    || process.env.YANDEX_CLOUD_FOLDER_ID === undefined
    ? undefined
    : new DatabasePilotWorkoutParser(
        databasePool,
        new YandexWorkoutParser(
          yandexAiAuthorization,
          process.env.YANDEX_CLOUD_FOLDER_ID,
          process.env.YANDEX_CLOUD_MODEL_ID,
        ),
      )
const pilotTrainingSummaryReader =
  databasePool === undefined
    ? undefined
    : new DatabasePilotTrainingSummaries(databasePool, yandexAiAuthorization)
const pilotTrainingSummaryGenerator =
  !aiEnabled || databasePool === undefined
    || yandexAiAuthorization === undefined
    || process.env.YANDEX_CLOUD_FOLDER_ID === undefined
    ? undefined
    : pilotTrainingSummaryReader
const mediaStorageConfig = readMediaStorageConfig()
const yandexMediaStorage = mediaStorageConfig === undefined
  ? undefined
  : new YandexMediaObjectStorage(mediaStorageConfig)
const pilotClientPhotos = databasePool === undefined || yandexMediaStorage === undefined ? undefined : new DatabasePilotClientPhotos(databasePool, yandexMediaStorage)
const pilotTrainerProfiles = databasePool === undefined
  ? undefined
  : new DatabasePilotTrainerProfiles(databasePool, yandexMediaStorage)
const pilotCustomExercisePhotos = databasePool === undefined || yandexMediaStorage === undefined
  ? undefined
  : new DatabasePilotCustomExercisePhotos(databasePool, yandexMediaStorage)
const chatMediaStore = yandexMediaStorage === undefined
  ? undefined
  : new YandexChatMediaStore(yandexMediaStorage)
const chatMeetings = databasePool === undefined ? undefined : new DatabaseChatMeetings(databasePool, readJitsiConfig(process.env))
const pilotChat = databasePool === undefined ? undefined : new DatabasePilotChat(databasePool)
const vitalMediaSigner = yandexMediaStorage === undefined
  ? undefined
  : new YandexVitalMediaSigner(yandexMediaStorage)
const app = buildApp(
  {
    allowedOrigins: parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS),
    ...(process.env.FIT_RELEASE_ID === undefined
      ? {}
      : { releaseId: process.env.FIT_RELEASE_ID }),
    ...(databasePool === undefined ? {} : { databasePool }),
    ...(nutritionDiary === undefined ? {} : { nutritionDiary }),
    ...(nutritionAutoActivator === undefined ? {} : { nutritionAutoActivator }),
    ...(identityProvider === undefined ? {} : { identityProvider }),
    ...(oauthCodeProvider === undefined ? {} : { oauthCodeProvider }),
    ...(pilotAppFeedbackWriter === undefined ? {} : { pilotAppFeedbackWriter }),
    ...(pilotAssistantState === undefined ? {} : { pilotAssistantState }),
    ...(pilotAssistantTurnRunner === undefined ? {} : { pilotAssistantTurnRunner }),
    ...(pilotPushNotifications === undefined ? {} : { pilotPushNotifications }),
    ...(chatMeetings === undefined ? {} : { chatMeetings }),
    ...(pilotChat === undefined ? {} : { pilotChat }),
    ...(chatMediaStore === undefined ? {} : { chatMediaStore }),
    ...(pilotCustomExercisePhotos === undefined ? {} : { pilotCustomExercisePhotos }),
    ...(pilotClientsReader === undefined ? {} : { pilotClientsReader }),
    ...(pilotConnectionsReader === undefined ? {} : { pilotConnectionsReader }),
    ...(pilotConnectionsWriter === undefined ? {} : { pilotConnectionsWriter }),
    ...(databasePool === undefined ? {} : { trainerConnectionConfirmation: new TrainerConnectionConfirmationStore(databasePool) }),
    ...(pilotInvitationLinks === undefined ? {} : { pilotInvitationLinks }),
    ...(pilotLegal === undefined ? {} : { pilotLegal }),
    ...(pilotDomainWriter === undefined ? {} : { pilotDomainWriter }),
    ...(pilotProfileReader === undefined ? {} : { pilotProfileReader }),
    ...(pilotSessionIssuer === undefined ? {} : { pilotSessionIssuer }),
    ...(yandexAppSessionIssuer === undefined ? {} : { yandexAppSessionIssuer }),
    ...(yandexAppSessionReader === undefined ? {} : { yandexAppSessionReader }),
    ...(yandexAppSessionRevoker === undefined ? {} : { yandexAppSessionRevoker }),
    ...(trainerScheduleV2Claimer === undefined ? {} : { trainerScheduleV2Claimer }),
    ...(trainerScheduleV2AutoActivator === undefined
      ? {}
      : { trainerScheduleV2AutoActivator }),
    ...(fitLimeAutoActivator === undefined ? {} : { fitLimeAutoActivator }),
    ...(assistantFeatureLinksAutoActivator === undefined
      ? {}
      : { assistantFeatureLinksAutoActivator }),
    ...(vitalMediaSigner === undefined ? {} : { vitalMediaSigner }),
    ...(yandexNativeRegistrar === undefined ? {} : { yandexNativeRegistrar }),
    ...(yandexAuthHandoffService === undefined ? {} : { yandexAuthHandoffService }),
    yandexOnlyAuthEnabled,
    ...(databasePool === undefined ? {} : { accountDataExporter: new DatabaseAccountDataExporter(databasePool, yandexMediaStorage) }),
    ...(pilotTrainingDataReader === undefined ? {} : { pilotTrainingDataReader }),
    ...(databasePool === undefined ? {} : { clientWorkoutStatsReader: new DatabaseClientWorkoutStatsReader(databasePool) }),
    ...(databasePool === undefined ? {} : { workoutHomeReader: new DatabaseWorkoutHomeReader(databasePool) }),
    ...(pilotTrainerWorkspace === undefined ? {} : { pilotTrainerWorkspace }),
    ...(pilotClientPhotos === undefined ? {} : { pilotClientPhotos }),
    ...(pilotTrainerProfiles === undefined ? {} : { pilotTrainerProfiles }),
    ...(pilotTrainerDiscovery === undefined ? {} : { pilotTrainerDiscovery }),
    ...(pilotFavoriteWorkouts === undefined ? {} : { pilotFavoriteWorkouts }),
    ...(databasePool === undefined ? {} : { corporateProfiles: new CorporateProfilesStore(databasePool, new DatabasePilotTrainerProfiles(databasePool, yandexMediaStorage)), corporateAdmin: new CorporateAdminStore(databasePool, yandexMediaStorage), corporateInvitations: new CorporateInvitationsStore(databasePool), corporateServices: new CorporateServicesStore(databasePool), corporatePersonal: new CorporatePersonalStore(databasePool), corporateDuties: new CorporateDutiesStore(databasePool) }),
    ...(databasePool === undefined ? {} : { privateAnalytics: new PrivateAnalyticsStore(databasePool) }),
    ...(pilotTrainerFinance === undefined ? {} : { pilotTrainerFinance }),
    ...(pilotWorkoutsWriter === undefined ? {} : { pilotWorkoutsWriter }),
    ...(pilotWorkoutTemplates === undefined ? {} : { pilotWorkoutTemplates }),
    ...(pilotProgressData === undefined ? {} : { pilotProgressData }),
    ...(pilotWorkoutParser === undefined ? {} : { pilotWorkoutParser }),
    ...(pilotTrainingSummaryGenerator === undefined
      ? {}
      : { pilotTrainingSummaryGenerator }),
    ...(pilotTrainingSummaryReader === undefined
      ? {}
      : { pilotTrainingSummaryDiagnostic: pilotTrainingSummaryReader }),
    ...(pilotTrainingSummaryReader === undefined ? {} : { pilotTrainingSummaryReader }),
    ...(pilotTrainingSummaryReader === undefined
      ? {}
      : { pilotTrainingSummaryPublisher: pilotTrainingSummaryReader }),
  },
)

try {
  await app.listen({ host: '0.0.0.0', port: parsePort(process.env.PORT) })
} catch (error) {
  app.log.error({ err: error }, 'API startup failed')
  process.exitCode = 1
}
