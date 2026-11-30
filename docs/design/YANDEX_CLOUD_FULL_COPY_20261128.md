# Полная копия Fit в Yandex Cloud — 28.11.2026

**Итог: standby подготовлен и принят.** Рабочий DNS остаётся на Cloud.ru;
cutover разрешается только отдельной командой владельца. Приёмка46154567520,
DataLens46154687472, после перезагрузки46155103326 — success.

Поручение владельца: полностью скопировать действующий Fit, включая БД,
архитектуру с ВМ и остальные сервисы, в каталог `b1gt7dfqg9sht9slnno5`.
Владелец отдельно подтвердил автономное выполнение всей задачи.

Источник: действующая Cloud.ru production, main/API/frontend
`2874d3dfbe7ed9f2bb6ee670d47c2df48192df83`. Исходные ресурсы не переключаются.
Операционный поток этой задачи выполняется из отдельной ветки; её dispatch
ограничен точным ref и не изменяет scheduled workflow на main.

## Итерация 1 — 28.11.2026 — Codex / OpenAI

Проверены текущие main, канонические контракты, штатные capacity/inventory runs.
Cloud.ru VM: 2 vCPU, 3915 MiB RAM, диск64GB; API, SpeechKit и четыре Jitsi
контейнера. Frontend опубликован на той же ревизии, что API. PostgreSQL17.10,
106714803bytes,113 прикладных таблиц; расширения pg_stat_statements,pgaudit,plpgsql.

Целевой каталог прочитан через консоль и CLI: до работы не было VM/PG;
существующие сеть, четыре подсети, старый media bucket и два аккаунта сохранены.
Квота SSD10GB мешала копии64GB. Заявка `atdag4ldlhk4birgjmk7` одобрена,
итог64GiB в ru-central1-a; support PD574812. Квота действительно позволила
создать VM, не только отмечена ответом ассистента.

Созданы отдельная SG, VM `fhm0ju8244ctffsq4lvd` /89.169.148.38 /10.128.0.11
(2CPU,4GB,64GBSSD), PG `c9q5ic9v0500c217e71n` (17,2CPU,4GB,20GBSSD,
private address, deletion protection), private bucket
`fit-copy-media-b1gt7dfqg9sht9slnno5`, runtime SA. SSH открыт только source
и оператору; public только необходимые web/media ports. Hostkey прочитан
из аутентифицированного serial output и закреплён для SSH.

Прямой SSH оператора недоступен; штатный self-hosted runner source успешно
подключился к target с закреплённым ключом и проверил bootstrap/62GB filesystem.
Новый временный операторский ключ и target credentials переданы через Actions
secrets; значения не публикуются и в git не хранятся.

Дальше: передать текущие runtime/site/images, получить согласованный snapshot
БД с числом строк каждой таблицы, восстановить и сверить target; скопировать
каждый media object с проверкой SHA256, настроить независимые origins/TLS,
проверить API/frontend/voice/Jitsi и фоновые службы. Копия не должна рассылать
уведомления по скопированным production push-подпискам или очередям.
OAuth callback и независимость внешних интеграций должны быть проверены отдельно.

## Уточнение владельца — 28.11.2026

Копия должна принять существующий fit-training.ru, но переключение допускается
ТОЛЬКО по отдельной команде владельца. Сейчас готовится standby: прежние
web/API domains, существующий OAuth client и его callbacks, тот же UI и данные.
DNS, source writes и боевой background не переключаются. Проверки target
выполняются с явным --resolve на IP target при проверке прежнего TLS hostname.
Перед будущим cutover обязательно обновить snapshot/media после согласованной
паузы единственного writer и сверить rollback checkpoint. Текущая standby-копия
не является непрерывной репликой изменяемой production-базы.

## Итерация 2 — 28.11.2026 — Codex / OpenAI

Runtime-файлы, Android OTA и все шесть действующих container images переданы
успешно46151620105. DB snapshot17:03:37МСК:113таблиц,134053строки;
SHA256dump source/target одинаковый1f6fbcdd4c839e9246f6be0c4f6fd542a92078840634cae11a782cd329036a08.
Restore46152733405 успешен. Первая сверка46152790732 подтвердила все таблицы
по числу строк и digest, затем остановилась на ошибочном ожидании прямого
UPDATE уfit_api. Миграция000008 явно оставляет толькоSELECT и защищённыеRPC.
Исправлено ожидание проверки; права в target не расширялись.

PG extensions pgaudit/pg_stat_statements включены через managed API, pgaudit
shared library подключена. Внешний IP89.169.148.38 зарезервирован и защищён.
AI/SpeechKit credentials созданы в target folder с двумя точными execute scopes;
прежний OAuth clientfdc7e12c472b475690fbb387d8698663 остаётся прежним.

## Итерация 3 — 28.11.2026 — Codex / OpenAI

Проверка46152984414 прошла:113таблиц/134053строки, общий digest
79a18af469458966db18bce19f72820193b39e2124d32b60fd302dc48fcf42c2,
RLS уprofiles/workouts/workout_sets, ownerfit_owner, SELECT уfit_api и отсутствие
прямого UPDATE сохранены. Media46152797288:2326objects/89311624bytes,
каждый object прочитан обратно и SHA256 совпал; общий manifest
7dbe3e5e1f5664dfdecc53bcd4d16c9ac10526d5821d9712d520e6ab70aab0a8.
У этого же combined run последующий source archive остановился на отсутствии
gh в production; media-этап успешен и не повторялся.

Certificates46153213773 переданы напрямую между VM, без вывода private keys.
Первый runtime46153251935 получил503ready из-за отсутствующей managed-service
permission наfit уfit_api. Это не SQL/RLS: разрешение подключения к точной БД
выдано черезYandex API, отдельно fit_datalens. Runtime46153532330 прошёл:
все семь units active, ready и meeting SDK проверены, чужой Origin получает403.
FrontendFilesRelocated=0: опубликованный frontend не переписывался.

Native backup вtarget завершён17:10:53МСК:backup
c9q5ic9v0500c217e71n:mdb58lm37q6sn0efqbu5,23602005bytes.
Долгий GitHub archive run46153291587 отменён только после готовности
проверенного альтернативного архива. Точный git archive исходногоmain
сохранён в отдельном приватном backup bucket:286845198bytes, SHA256
dbda11620ba3838319ed125c937aec6aded32d162a2935260b4b085a91632b3a.
Подписанный download URL и credentials не публикуются.

Source/target OAuthClientID, web/API hostnames сохраняются. Target certbot
renewal state копируется, но timer выключен доcutover, чтобы не выполнять
HTTP-01 challenges против DNS, который всё ещё указывает наsource.
DataLens proxy сохраняет точный allowlist, upstream меняется только наtargetPG;
действующие DataLens connections не переключаются.

## Итерация 4 — 28.11.2026 — Codex / OpenAI

Архив исходногоmain прочитан обратно из приватного Yandex Storage и извлечён
в target; его SHA256 совпал. Опубликованный frontend248/248 совпал побайтно,
source/target locale C/C, timezoneUTC. SQL data digest, RLS и grants прежние.

Полная приёмка46154567520 успешна:10/10 HTTPS-проверок с принудительным
targetIP при прежних hostnames; API release2874d3df,401 безсессии, ready200,
publiccatalog200, JitsiSDK200. SpeechKit upstream и authguard, targetAI,
TURN/TLS успешны. Source DNS всех трёх имён сохранился87.242.117.210.

Предыдущие два замечания приёмки исправлены по фактической конфигурации:
TURN слушает privateIP, поэтому проверка направлена на10.128.0.11 вместо
loopback. API получил исходные container flags APP_ENV,PORT,FIT_RELEASE_ID;
это параметры запуска исходного release workflow, не новое приложение.

DataLens46154687472: TLS через55432, fit_datalens, read-only запрос к
analytics.trainer_overview успешен; certbot timer выключен доcutover.

Перезагружена только targetVM. Смена bootID подтверждена46154832329;
независимая строгая проверка46155103326 подтвердила каждый из7units и6containers,
HTTPS/DB readiness/release и TURN/TLS. Проверка не полагается на агрегатный
systemctl is-active нескольких units, который успешен при любом активном.

Оригинальный source main и production release остались2874d3df. Existing media
bucket fit-chat-media-b1gt7dfq сохранён; оба новых bucket находятся в точном
folderb1gt7dfqg9sht9slnno5. Секретные значения в git/отчёты не включались.

Граница приёмки: реальные OAuth/device/media-call проверки после смены DNS
не выполнялись. Перед cutover нужны свежий snapshot, writer control и перенос
CI/CD/внешних подключений; source продолжает принимать новые данные.

## Итерация 5 — 28.11.2026 — Codex / OpenAI

Владелец дал отдельную команду пробовать production cutover, включая DNS и
приёмку основного адреса. Это заменяет прежний запрет переключения только для
данного перехода; исходная площадка и резервные копии сохраняются.

Preflight: origin/main и deployed target release остаются2874d3df; targetVM
RUNNING, PostgreSQL RUNNING/ALIVE, deletion protection включён. HTTPS с явным
targetIP возвращает ready и правильный release. Все три publicA пока87.242.117.210.
Повторная приёмка46171171077 подтвердила248frontendfiles, затем остановилась
на table_mismatch с исходным snapshot. После создания синтетической карточки
в UI точное совпадение с прежним snapshot не предполагается; причина полного
расхождения ещё не разобрана. Проверка не ослаблена. Перед cutover обязателен
свежий source snapshot и новая полная сверка, без переноса QA-данных обратно.

Блокер DNS: текущий браузер Cloud.ru перенаправлен на форму входа, активной
сессии нет. В GitHub нет выделенной DNS credential. До подтверждения доступа
к DNS source writes/background и publicDNS не меняются, downtime не начинается.
Следующий шаг: обычный вход владельца в Cloud.ru, проверка точной зоны,
подготовка синхронизации/единственного writer и production release маршрута.

## Итерация 6 — 28.11.2026 — Codex / OpenAI — production cutover

Владелец вошёл в Cloud.ru и подтвердил продолжение. Дополнительно уточнил:
нужно полностью отказаться от Cloud.ru, включая authoritative DNS, а смену NS
в Beget выполнит владелец регистрационного аккаунта по подготовленному тексту.
Решение YC-PROD-20261128 заменяет standby-only границу этой задачи.

Автовыкладки Cloud.ru API/frontend/stage и Android OTA приостановлены точными
GitHub variables. Source background timer отключён, дополнительное условие
запрещает его запуск без ALLOW_SOURCE_WRITES. Source API явно остановлен при
прежнем unless-stopped, speech и source certbot timer остановлены. Старая БД
не удалялась, её credentials и исторические backups сохранены.

Свежий консистентный snapshot20:42МСК:113таблиц/134056строк, dumpSHA256
1075699cc504964a6fdaf37e9187cb3ba83b3c17dbbafc6484434b7e7d264617
совпал source/target. Standby до замены сохранён отдельным private dump.
Транзакционный clean restore и полная сверка всех таблиц успешны46171886752;
общий data digest1a8955d0b0d0abc16f401947cc9a4bd19c7f2538f1f868041c1f1f80e2766060.
RLS/owner/select-only fit_api и localeC/C сохранены. Media2326/89311624
повторно прочитаны с проверкой каждого SHA256, прежний общий manifest совпал.
Target API поднят после завершения переноса; QA-карточка из standby заменена
истинным source snapshot, её данные в production не переносились.

Неуспешные попытки:46171673358 остановился на неподдерживаемом Podman update
--restart до остановки API; команда удалена, используется прежний unless-stopped.
46171745093 остановился на DB preflight; точная причина первого DB исключения
не установлена. Добавлен drain сохранённых pool backends и безопасный SQLSTATE;
следующий run восстановил и сверил БД успешно. Проверки не отключались.

Source HTTPS ingress заменён только для Fit на TLS-verifying reverse proxy
к89.169.148.38, включая WebSocket/uploads. При первом включении обнаружена
недостаточная глубина проверки цепочки сертификата; verify_depth4 и ожидание
reload исправили маршрут.46172357279 успешно проверил старый IP с остановленным
source API. Обслуживание было временно прервано примерно20:40–20:48МСК.
После TARGET_WRITES_ENABLED обратный DNS switch без переноса новых данных
запрещён; это не обратимая смена старого snapshot на текущую production БД.

В Cloud.ru DNS zonec3700123-0613-4865-bb80-1c6b9affeb47 через UI изменены
три A-записи @/www/api на89.169.148.38 с прежнимTTL300. Read-back UI и прямые
ответы обоих Cloud.ru authority подтвердили изменение. Первоначальный
auto-review rejection из-за502/503 разрешён после успешной независимой проверки
обоих IP; смена DNS проведена только после восстановления доступности.

Public acceptance20:51МСК:10/10HTTPS/API/401/JitsiSDK и DNS трёх доменов
успешны. Native PG backup завершён20:47:19МСК:
c9q5ic9v0500c217e71n:mdbgc1e5ncmgja10he9i,25207923bytes.
46172570933 включил только target background и certbot, подтвердив source
API stopped и source timer disabled.46172750379 проверил8activeunits,
перевёл private target config в production и установил PRODUCTION_ACTIVE.
Старые standby export/restore/configure теперь fail-closed до любых remote
config writes, чтобы случайно не перезаписать действующую production.

Создана защищённая public DNS zone dnsanhiqgd4ljgoh8msg в точном target folder.
Все13recordsets из исходной зоны сохранены по назначению: новые authority
NS/SOA, триAна89.169.148.38, исходныеCNAME/MX/TXT и TTL. Прямые ответы
ns1.yandexcloud.net/ns2.yandexcloud.net и list-records проверены, почтовые
MX/SPF Beget сохранены. Делегация у Beget пока evo-cns01/evo-cns02.cloud.ru;
владельцу передан текст заменить их наns1.yandexcloud.net/ns2.yandexcloud.net.

Открыто: полный shutdown Cloud.ru НЕ выполнен. Текущий gh-доступ имеет push,
admin=false; управление repository runners возвращает403. Поэтому перенос
release/ops runner, scheduled host-monitor export и эксплуатационных jobs
ещё не завершён. Не менять архитектуру выпуска ради обхода GitHub ACL.
Нужен администратор podkolzinpd/fit для регистрации нового runner. Остаются
проверка внешних DataLens/старых IP consumers, сохранение нужных старых backup
archives, полная authenticated OAuth/workout/media/voice/AI приёмка и окно
отката. Cloud.ru compute/DB/storage/DNS нельзя удалять до закрытия этих пунктов.
Следующий шаг: смена NS владельцем Beget параллельно подготовке нового runner,
дальше перенос/проверка эксплуатационных jobs и контролируемый вывод source.

## Итерация 7 — 29.11.2026 — Codex / OpenAI — проверка делегации

По сообщению владельца проверена фактическая смена NS: родительский authority
a.dns.ripn.net и локальный resolver возвращают ns1.yandexcloud.net и
ns2.yandexcloud.net. Оба Yandex authority и три канонических A-записи указывают
на89.169.148.38. Public acceptance10/10HTTPS/API/401/JitsiSDK и DNS успешна.
Это подтверждает делегацию DNS в Yandex Cloud, но не завершение authenticated
пользовательской приёмки, переноса GitHub runner или всего вывода Cloud.ru.
Source proxy/rollback resources не отключались этой read-only проверкой.

## Итерация 8 — 29.11.2026 — Codex / OpenAI — прежний GitHub-hosted маршрут

Владелец указал проверить прежний Yandex выпуск вместо обязательной регистрации
нового self-hosted runner. Проверка workflow подтвердила: deploy-yandex-stage,
deploy-yandex-frontend и prepare-yandex-frontend используют ubuntu-24.04,
то есть временные GitHub-hosted машины. Private migration runner в Terraform —
serverless SQL container, не GitHub Actions runner. Исторический выпуск
использовал scripts/yandex-github-oidc.sh и serviceaccountajed7vfl6dnd1k2h6gt8.
Старый deploy folderb1goqho12tlk9dibc3f3 недоступен текущему yc-пользователю;
существование иных VM в нём не утверждается. В целевом каталоге найдены прежние
fit-chat-media и fit-chat-media-migration serviceaccounts, OIDC federations нет.

Вывод о GitHub admin как обязательном блокере всей миграции был неверен:
403 относится к управлению self-hosted registrations, а GitHub-hosted Actions
уже доступны с существующими правами. Выбран прежний GitHub-hosted механизм;
это не изменение VM/DB архитектуры приложения. При этом старые serverless
deploy jobs нельзя направлять на VM одной заменой folder ID.

Безопасный hosted-yc-preflight46194876201 реально выполнился на GitHub,
без запуска copy job на Cloud.ru. Старый OIDC exchange вернул401 из рабочей
ветки. Это не доказывает отказ старой авторизации дляmain; причина401 полностью
не установлена. Live GitHub subject использует immutable owner/repository IDs.

В точном target folder созданы federationaje25gp11v4tmov7i8cg
fit-github-production и SAaje5pmd1qh3mjtdi2lav fit-github-deploy. У SA пока
толькоresource-manager.viewer для чтения метаданных каталога, без VM/network/
DB/storage/secrets write прав. Доверие ограничено точным GitHub issuer,
audiencehttps://github.com/podkolzinpd и immutable subject репозитория.
FIT_YC_DEPLOY_SA_ID добавлен отдельно: legacyYC_DEPLOY_SA_ID/folder не менялись.
Проверка46195166673 прошла: GitHub-hosted OIDC exchange и GET точного
folderb1gt7dfqg9sht9slnno5 вернули200. Никакие production service/config/data
не изменялись. Временная federated credential для рабочей ветки после проверки
удаляется; постоянное доверие остаётся толькоrefs/heads/main.

Следующий шаг: адаптировать VM release/backup/monitor jobs для hosted-маршрута,
подготовить минимальные cloud права и безопасный транспорт до VM, проверить
выпуск/откат и лишь затем отключать Cloud.ru. Registration token нового
self-hosted runner для выбранного пути не нужен. Реальный deployment в новом
маршруте ещё не выполнен; main/workloads/production release прежние.

## Итерация 9 — 29.11.2026 — Codex / OpenAI — подготовка hosted VM эксплуатации

После вопроса владельца «что делаем» выполняется перенос release/backup/monitor
на GitHub-hosted Actions. Рабочая веткаcodex/fit-yc-hosted-deploy-20261129
создана от текущегоmain2874d3df отдельно от временной copy operator ветки.
Публичная история плана перенесена в эту ветку как единственный канонический
документ; продолжение подготовки записывается здесь.

Deployer получил vpc.securityGroups.admin в точном folder для временного
SSH/32. На время операторской репетиции восстановлено доверие только точной
copy-ветке; удалить credentialajepm2p5eilig2u7cguj перед завершением репетиции.
Постоянное довериеmain сохраняется; DB/storage/Lockbox write grants не добавлялись.

Hosted connectivity46195558885 успешна без запуска Cloud.ru job: проверены
metadata exactVM,8activeunits, старый release2874d3df и56.9GB свободного диска.
Host Node отсутствует; public Node tool берётся из доверенного API image при
первом release. Временное SSH правило удалено. Три локальных transport-теста
проверяют child failure, unknown create outcome и отказ другого folder;
исправлена совместимость cleanup с локальным Bash3 без ослабления проверок.

Подготовлены новый exact-main CI-gated release, отдельные backup/monitor
workflows и reusable operation, VM/DB guards, API/frontend rollback. Код
приложения, схемы и пользовательские flags не меняются. Удалённый release
ещё не запускался. Public monitor переведён на фактическийIP89.169.148.38;
целевые transport/privacy/public-monitor тесты12/12 прошли, shell/JS/YAML
syntax и workflow docs проверены. Полный CI предстоит в PR.

Первая backup попытка46196198019 остановилась на Owner.ID в ACL. Фактический
Yandex S3 ответ имеет пустой Owner.ID и единственный CanonicalUser grant
backupSA. Проверка заменена более точной: разрешён только известный backupSA,
любые public/unknown grants отвергаются; это покрыто тремя privacy-тестами.
Anonymous read/list/config_read в bucket выключены, versioning включён.

46196394815 создал encrypted offsite backup и доказал readback/decryption:
113таблиц/134058строк,17133538encryptedbytes, SHA256
2487da746995b3a3cde2f2b1a445b86fbc8fa412e95afd3309a8c83e14101865.
Затем restore-image build остановился на неподдерживаемом --cpus; заменён
поддерживаемыми cpu-period/cpu-quota с той же квотой50%. Новая полная проверка
46196577027 выполняется. Работающий API не перезапускался, source shutdown
не выполнялся, successful backup restore пока не утверждается.


### Итерация 10 — 29.11.2026 — Codex / OpenAI

Задача: владелец смержил PR2138; продолжить автономный перенос эксплуатации.
Расхождения: vanilla PG17 отверг provider-specific `pg_attver` при CREATE.
Не стали удалять неизвестную метаинформацию из dump или ослаблять full-content
проверку. Rolcreatedb/rolcreaterole/rolsuper у fit_owner=false (46197995532).

Сделано: PR2138 merged как1ef3c78ed; mainCI46200467808 выполняется,
release ещё не запускался. Все8production units активны, release2874d3df.
Мониторинг install запущен46200535842. Для restore создан bounded hosted
controller: API создаёт отдельную `fit_restore_<run>_<attempt>` в текущем
кластере, восстанавливается downloaded/decrypted archive и сравниваются все
таблицы/строки/digest/RLS/grants. Только provider-installed extension TOC
пропускается; оригинальный dump не меняется. Cleanup сверяет точное имя,
кластер/owner и подтверждает отсутствие временной БД; mainfit не цель restore.

Решение YC-NATIVE-RESTORE-01: provider-native временная logical DB вместо
vanilla контейнера. Отдельный платный кластер не создаётся; deploySA получил
managed-postgresql.editor только на c9q5ic9v0500c217e71n, не на весь folder.
SQL owner credentials остаются root-only на VM. Цена — краткая нагрузка
restore на действующий кластер; работающая БД не изменяется.

Перенесён bounded build retention: минимум3 последних и7дней, current/rollback
и используемые images защищены; DB backups/media/secrets/publishedOTA исключены.
Restore safety tests6/6 и прежние transport/privacy/public tests12/12 PASS;
retention3/3 PASS. Remote native restore и новый CI ещё не завершены.
Незавершённый backuprun46200708773 отменён до исполнения для исправления
явного --dbname; новая репетиция должна использовать актуальный operatorhead.

Открыто: actual release/readback, native restore receipt, monitor export,
включение новых flags/отключение старых jobs, перенос historical archives,
source retirement и DNS-cache grace (старую NS-зону сохранять до03.12~01:00МСК).
Дальше: закончить remote acceptance и follow-up PR, затем source shutdown.


### Итерация 11 — 29.11.2026 — Codex / OpenAI


Задача: закончить actual restore/maintenance после merge2138.
Расхождения: API delete временной БД отклонён deletion_protection=ON; защиту
не отключали и не обходили. Native dump содержит provider-owned grants на
pg_catalog.pg_replication_origin_advance, public.pg_stat_statements_reset и
DEFAULT PRIVILEGES postgres, которыми fit_owner не вправе управлять.

Решение YC-NATIVE-RESTORE-01/v2 заменяет create/delete части итерации10:
уже созданная служебная fit_restore_46200779354_1 сохраняется пустой между
runs. Восстановление и full-content/constraint/RLS/grant проверка проходят
в одной транзакции psql ON_ERROR_STOP; затем ROLLBACK. Ошибка закрывает
соединение с rollback. Отдельное соединение проверяет ноль пользовательских
таблиц. Рабочая fit никогда не target; fit_api имеет permissions только fit.
Исходный encrypted dump не изменён; TOC исключает только provider-installed
extensions, их известные ACL, системные pg_catalog function ACL и postgres
DEFAULT ACL. Application schema/data/ACL/default privileges сохранены.
Native defaults провайдера не переопределяются непривилегированным owner.

managed-postgresql.editor на кластере отозван, read-back подтвердил только
managed-postgresql.viewer. Folder metadata и temporary SSH roles прежние.
Временная OIDC identity operator branch пока нужна для оставшихся проверок.

Проверка:46202466598 SUCCESS, encrypted S3 upload/download/decryption,
17133538bytes/SHA256 c6802056487abe33669fd907308b9e5294ad37e2b95cd9872095597fc0705350.
Full restore113таблиц/134058строк, content digest
059896a5fc43640ea83772b817c82e04a745b438da574abef84d11154bc6a10b,
3RLS и grants, validationDatabaseEmpty=true. BACKUP_VERIFIED_AT обновлён
29.11~02:38МСК только после доказанного rollback/read-back.

46202412110 retention не начал удаление: Go time template Podman несовместим
с ISO parser. Перешли на canonical image inspect JSON;46202546195 SUCCESS,
0directories/0images,56.4GBfree; current/front readiness сохранены. Local
native safety6/6, прежние transport/privacy/public12/12 и retention3/3 PASS.

Мониторинг46200535842 install/public SUCCESS;46201070680 SUCCESS доказал
host export: API/frontend/speech/background healthy, CPU5.2%, RAM77.1%free,
disk85.7%free. Backup warning был закономерен до полного restore выше.
FIT_YC_MONITOR_ENABLED=true, FIT_MONITOR_ENABLED=false; явный test delivery
не запускался. FIT_YC_VM_AUTODEPLOY_ENABLED=true, mainCI46200467808 ещё идёт.

Открыто: committed main backup workflow ещё содержит предыдущий restore
контейнер — нужен follow-up merge; actual hosted release2138 ещё не выполнен.
Source shutdown и historical archives не выполнены, DNS grace прежний.
Дальше: CI/main release/read-back, follow-up PR и permanent backup/maintenance
acceptance, затем отключение legacy jobs/source с сохранением данных.

## Итерация12 — 2026-11-29: остановка Cloud.ru, DNS до 3 декабря

Пользователь сообщил, что отключил DataLens: старое BI-подключение больше не
является условием сохранения source PG. Затем разрешил автономно отключить
остальные ресурсы Cloud.ru, сохранив старую DNS-зону до3декабря.

Фактически доставлено до остановки source: PR2138 merged1ef3c78ed18eb48019fc6d6541ef3ea0a7df0684,
mainCI46200467808 и automatic hosted release46203998404 успешны. PR2139
mergeda6aa20e5bb9a4f48e29088588ae55b0362007bff; новый mainCI46291183898
на момент этой записи ещё выполняется. Это не утверждение о его rollout.
Постоянные main backup46291183897 и maintenance46291186355 успешны.
Свежий backup:113таблиц/134346строк, полный native restore в отдельную
validationDB, content/security readback и проверка пустой БД послеROLLBACK.

SourcePG5f76c9c1-f0fe-4cff-86cf-7d39040c55e1 остановлен. SourceVM
650e61a7-e99b-4399-95db-4ee78def36bd остановлена: терминальный UI-статус
«Остановлена», доступно «Включить». Старый87.242.117.210:443 не отвечает.
После остановки VM: публичные проверки Fit3/3DNS и8/8HTTPS/API успешны,
release1ef3c78ed18eb48019fc6d6541ef3ea0a7df0684. Старые backup/monitor/
maintenance и доступные source-only deploy/configuration workflows отключены;
PR validation Jitsi и публичные проверки не отключались.

Архив старых59encrypted DB backup объектов:822956156байт,
run46203521362, manifestSHA256
e95dcfe030da7c891c5a2f894b83edbb3378238fb698f9f69894daf98bdcd14e.
Все объекты прочитаны обратно из private Yandex backup bucket и проверены.
Дополнительно через текущую owner-сессию Cloud.ru UI скачаны все10версий
fit/stage/terraform.tfstate:9877949байт. Каждая версия зашифрованаFITBKP01,
помещена в private Yandex bucket, прочитана обратно, расшифрована и сверена.
ManifestSHA256e6c41fa8f9cdaf19d3e1173d454cc6d3cfdbd060671963f015c02a976af8110c.
Ключ для этого отдельного архива сохранён в GitHub secret
FIT_LEGACY_STATE_ENCRYPTION_KEY. Не удалять его и
CLOUDRU_BACKUP_ENCRYPTION_KEY: последний нужен для действующих новых backup.

Текущие2326медиа ранее перенесены и побайтно сверены. Дополнительный экспорт
истории media не завершён: run46294036662 подтвердил private ACL с известным
app principal по существующей policy, но ListObjectVersions вернул403 на
source_inventory. ACL/права не расширяли. Source UI показывает2379объектов;
разница с текущей копией не классифицирована полностью и не объявляется
сохранённой историей. Source buckets не удалялись.

Необратимое удаление sourceVM через UI остановлено automatic approval review:
команда «отключай» не сочтена отдельным разрешением на permanent delete.
Обхода отказа не было. Для удаления VM/64GiBдиска/старогоPG/3bucket/registry/
публичногоIP требуется конкретное подтверждение удаления; исторические
media-версии, которые не экспортированы, также требуют явного решения.
Пока остаются начисления за storage, registry и IP; PG может автоматически
возобновиться спустя30дней. Это НЕ полное прекращение расходов Cloud.ru.
DNSzonec3700123-0613-4865-bb80-1c6b9affeb47 сохранена до3декабря; её старые
NS продолжают отвечать новым IP89.169.148.38. DNS не требует старойVM/PG.

## Итерация13 — 2026-11-29: удаление source и старый личный каталог Яндекса

Пользователь после раскрытия неопределённости с53дополнительными объектами
ответил: «тогда забей, оставляй только днс». Это явное подтверждение удаления
перечисленных sourceресурсов, включая неархивированную историю media.

Cloud.ruUI: удалены VM650e61a7-e99b-4399-95db-4ee78def36bd,
bootdisk6b72fd94-ff92-47ce-8116-6a6740c755b7 и floatingIP
726f75a7-e8bd-42c5-b39d-8829dcaac30a; readback показывает пустые списки VM,
дисков и публичныхIP в точном projectc2ad3760-941d-450d-8cf3-eb23f1b151bb.
PG5f76c9c1-f0fe-4cff-86cf-7d39040c55e1 сначала получил «Удаляется», затем
исчез из списка кластеров. Удалены все3sourcebucket: backups, stage-media,
tfstate; ObjectStorage перенаправляет на empty-state/start «Создайте ваш бакет».
Registryc5b442cd-fa28-4b09-96e4-c93d0cffcbb5 fit-stage удалён вместе с образами;
readback/getting-started «Создайте ваш реестр артефактов». Созданные для Fit
subnetc642cb35-cc8a-421d-b959-79715ca53c2d иSG8443dcbc-ad73-4b62-a8c7-3425c1ec2599,
10577ec8-ec4c-41ee-a84f-1777c9b2d2e4 удалены: история Compute подтверждает
«Завершена» для всех3операций. Предустановленные Default subnet/SSHgroups и
организационные учётные записи не удалялись. SNAT gateways и LoadBalancer
показывают empty-state: отдельных шлюзов/балансировщиков не осталось.

DNSzonec3700123-0613-4865-bb80-1c6b9affeb47 fit-training-public сохранена:
«Активен», root/www/apiA89.169.148.38, TTL300, почтовые записи неизменны.
Сохранение до3декабря. Полное удаление проекта не выполнялось: оно затронуло
бы сохранённую DNS. Не заявляем сверку итогового счёта/отсутствие всех возможных
начислений организации: подтверждено удаление перечисленных ресурсов Fit.
После фактического удаления source новая publicпроверка:3/3DNS и8/8HTTPS/API,
productionrelease1ef3c78ed18eb48019fc6d6541ef3ea0a7df0684. Receipt:
fit-yc-copy-20261128-report/after-cloudru-deletion-public-20261129.json.
MainCI2139/run46291183898 завершилсяSUCCESS; rollouta6aa отдельно не утверждаем.

Параллельно пользователь спросил про личный Yandexfolderb1g6sd1kdaiqd1frauk4.
Сначала текущая учётная запись получила явный no-access. Пользователь сам вошёл
в brnbstr; после этого разрешённый readonlyUI просмотр показал:
-7Fitfunctions: push, temporary summary diagnostic, InBody OCR, workoutparser,
 assistantorchestrator, trainingsummary, programgenerator; ещё3functions
 orders/returns/cardsstats. Их runtimeusage по одному Active не подтверждён.
-2VMStopped: fit-speechkit-relay-vm-static/fhm324it2qro0li9epf7,
 genericcompute-vm-2-2-20-ssd-1776250247531/fv4k8ujo58l4ocr3pa8l;
 каждая20GiB, публичныеIP89.169.132.80 и178.154.235.80.
-legacyserverlesscontainer fit-speechkit-relay/bbaqt2khfpvuq21u82i3 Active.
-YDBrubashechki/etnbtqr1g4bpmrk4boqj Stopped: назначение не приравниваем кFit.
-Dashboard «Облако заблокировано», DNSсчётчик2, но actualzone-list показал
 emptysearch-state; не утверждаем фактические2зоны по устаревшему счётчику.
GitHubvariableYC_SUMMARY_FOLDER_ID до сих порb1g6sd1kdaiqd1frauk4:
проектные workflows развертывали там прежние внешние функции Fit. Source
configure-cloudru-ai.mjs удаляет YANDEX_LLM_FUNCTION_URL; migrationruntime
меняет model/folder/api-key иSpeechKit на targetb1gt7dfqg9sht9slnno5.
Это свидетельство истории/конфигурации, не полный runtimedependencyaudit.
В личном старом Yandexfolder ничего не меняли/не удаляли; разрешение на вывод
Cloud.ru не распространяется на удаление других Yandex/неFitресурсов.

## Итерация14 — 29.11.2026 — Codex / OpenAI — очистка старого каталога

Владелец отдельно разрешил удалить старый Fit и «Рубашечки» в точном каталоге
b1g6sd1kdaiqd1frauk4, затем подтвердил удаление неизвестной остановленной ВМ
fv4k8ujo58l4ocr3pa8l вместе с диском и IP178.154.235.80 без восстановления.
Удалены YDB rubashechki etnbtqr1g4bpmrk4boqj, функции orders/returns/cardsstats
и все три их таймера; конечные списки YDB и триггеров пусты, в списке функций
остались только семь старых функций Fit. Остальная очистка ещё не завершена.

Уточнение предыдущего аудита DNS: после включения показа сервисных зон видны
две автоматические внутренние зоны (internal и 10.in-addr.arpa), связанные
со старой сетью. Это не публичная зона fit-training.ru; пустой список с
выключенным фильтром не доказывал отсутствие зон.

Прежний frontend всё ещё вызывал старую InBody OCR функцию. Подготовленный
перенос отменён прямой командой владельца «вообще выпилить инбади».
Созданные при подготовке новая функция и отдельный Vision-аккаунт уже удалены.
Удаление продуктовой функции и сохранение истории описаны в
[INBODY-RETIRE-01](INBODY_PHOTO_IMPORT_2026-10-02.md#вывод-inbody--29112026).
Старый OCR выводится после фактического выпуска нового интерфейса.

Открыто: автоматический выпуск a6aa20e5b / run46296339273 отменён по таймауту
30 минут во время SCP, до подтверждения продвижения версии. Production остаётся
на1ef3c78ed; требуется отдельная диагностика передачи и проверка нового выпуска.

## YC-RELEASE-TRANSFER-01 — 29.11.2026 — Codex / OpenAI

Выпуск a6aa20e5b/run46296339273 отменён после 30 минут SCP: на ВМ остались
112803840 байт первого source.tar.gz, продвижение не запускалось. Все 8 units
активны, RUNNING_SHA=1ef3c78ed. Контрольный run46305512989: передача 4 МиБ
SFTP за 6 секунд и SCP legacy за 4 секунды, временное SSH-правило удалено.
Постоянная причина замедления не установлена; отказ SFTP не подтверждён.

Пакет исходников ограничен семью транзитивными runtime helpers (8334 байта
вместо286768750), API и миграции остаются в exact-SHA image, frontend в bundle.
SCP передаёт каждый файл с лимитом 600 секунд и одним повтором; SHA256 сверяется
на ВМ до переименования partial и до исполнения promote. Права, main/CI guards,
таймаут job и rollback не ослаблены. Новых сервисов или зависимостей нет.
Проверка архива извлекает и импортирует зависимости frontend helpers и
проверяет синтаксис; отдельный тест включён в существующий CI quality step.
Открыто: нужен успешный выпуск на действующей ВМ и readback SHA.

### Дополнение — 30.11.2026 — неполный runtime archive

Main4fdd03a / CI46373437805 прошёл полностью, Android debug46373437796 после
повтора HTTP429 Maven также SUCCESS. Выпуск46379143825 передал и проверил все
три файла: source8354 байта, frontend44994904, API91743219. Миграций0;
candidate API и frontend loopback прошли. Активация frontend остановилась:
архив не содержал infra/cloudru/fit-frontend-stage.service, который shell-helper
читает через install. Это ошибка состава пакета, а не отказ передачи.

Откат восстановил прежние frontend и API; публичная проверка08:16UTC
подтвердила release1ef3c78ed и прежний интерфейс. Добавлен прежний systemd unit
без изменения содержимого; archive-test теперь проверяет также литеральные
infra-пути shell helpers, а не только JS imports. Ограничение64KiB сохранено.
Отвергнуты ручная подмена файла на production и ослабление проверок: исправление
проходит обычный PR/CI, затем повторяется полный выпуск с новым exact-main SHA.
Локально:22/22 archive/prepare/promote/release теста, workflow docs links,
budgets и archive integrity прошли. Открыто: CI исправления, web/Android OTA
readback и окончательное снятие OCR.

## Итерация15 — 30.11.2026 — Codex / OpenAI — web/OTA и внешний readback

PR2142/main584c730, CI46385770898 SUCCESS,34 успешных job и штатный skip миграций.
Повторный web release46394522271 SUCCESS; публичный readback10:00UTC подтвердил
точный SHA584c7304e5dc6f8561304daff73b8c610fdfce3b,3/3DNS и8/8HTTPS/API.
Добавленный systemd unit устранил сбой активации; старые helper paths Cloud.ru
не означают зависимости от удалённых ресурсов Cloud.ru.

Android OTA46395755155 фактически опубликован на той же584c730. Внешне проверены
подпись манифеста, подписанный ZIP18 019 636 байт, SHA256, native10 и отсутствие
InBody в24 assets. Продуктовый результат/ограничения — в
[журнале InBody](INBODY_PHOTO_IMPORT_2026-10-02.md#проверенный-продуктовый-выпуск--30112026).
Последний hosted readback job упал: CLI использовал fetchLocalPublicHttps и
обращался к127.0.0.1 GitHub runner вместо публичного Fit. Публикация на VM
включала собственную успешную loopback/TLS проверку и не откатывалась.

YC-OTA-HOSTED-READBACK-01: отдельный CLI readback использует штатный public fetch;
publish() на VM сохраняет loopback с каноническим Host/SNI и проверкой сертификата.
Запрет редиректов явно передаётся для манифеста, ZIP и неизвестного пути404;
CLI-регрессия проверяет его во всех трёх публичных запросах.
Нет переключения по окружению, fallback или снятия проверок. Новая регрессия
запускает настоящий CLI с подписанной фикстурой: до исправления тот же ECONNREFUSED,
после — успех и отказ для неправильного публичного cache header. Локально16 PASS,
1 skip реального Nginx (обязателен в release build); реальный публичный readback
исправленным CLI прошёл против скачанного exact584c730 artifact.
Открыто: нормальный PR/CI и подтверждение следующего hosted workflow.

Очистка cloud-brainbuster98 по отдельным подтверждениям: обе старые ВМ и их
диски/IP удалены; контейнер SpeechKit и шесть прежних функций Fit удалены,
кроме ещё выводимого InBody OCR. Удалены девять старых сервисных аккаунтов,
два Lockbox secret без чтения payload, старая GitHub federation и все10images
fit-relay-registry. Пустой registry остаётся: UI удаления упирается в billing.
Удалены3подсети, teamspeak-sg,3пустые Backup policy и inactive snapshot schedule
fd8n3l9msl05r53ju8v4; конечные списки подсетей/политик/расписаний пусты.

Удаление сети enpvi5rn54h90hr277pa отдельно разрешено, но API вернул
NetworkNotEmpty / HTTP400 (request4eca8cfc-1dc4-4db2-b8f9-168d90370068).
Квоты всего облака:0подсетей, пользовательских SG, маршрутов, шлюзов/NAT,
private endpoints и публичных IP;1сеть. Default SG не имеет привязок или
отдельной команды удаления. Причина отказа не подтверждена. Cloud DNS показывает
пустой экран без фильтра сервисных зон: отдельное удаление прежних автоматических
зон не утверждаем. Подготовлен локальный текст для поддержки, не отправлен.

Открыто: индивидуальные подтверждения OCR/его Vision SA и временной operator
привязки ajepm2p5eilig2u7cguj. Штатная main привязка aje9r6f7l94bg1d4jf41
сохраняется. Общие AI Studio dashboard и datalens-ai-studio-monitoring сохранены.
DNS Cloud.ru остаётся до3декабря; суммарный billing организации не сверялся.
