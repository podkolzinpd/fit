# InBody photo import

## Product contract

On `/me/progress`, an authenticated client can take or select a photo of a printed InBody sheet. The browser re-encodes it to JPEG (maximum 2 MiB and 2400 px edge), the recognition function authorizes access to that client through the existing Fit stage API, and Yandex Vision OCR returns a structured draft. The source image and raw OCR text are not persisted.

The client must review the draft before saving. Date, weight and circumferences remain editable. A recognition error stays inside the import block and offers a retry; it does not hide existing progress data.

## Stored schema

`client_progress.inbody_data` is a versioned JSON object (`schemaVersion: 1`, maximum 64 KiB). It covers body water and its components, protein, minerals, fat and lean mass, skeletal muscle, BMI/PBF, ECW/TBW, visceral fat, waist/hip ratio, phase angle, BMR, InBody score, weight-control recommendations, body-composition indices, and segmental values. Optional fields accommodate different InBody models without inventing absent measurements.

## Trust and infrastructure boundaries

- Public function: `fit-recognize-inbody` (`d4eerma5vk3fqtahbbea`) in the AI folder of cloud `brainbuster98`.
- Runtime identity: dedicated `fit-recognize-inbody` service account with only `ai.vision.user`; database access remains behind `fit-stage-api`.
- Client authorization: forwarded `x-fit-session`, verified by `GET /v1/clients/:clientId/progress` before OCR.
- OCR: `recognizeText`, `page-column-sort`, Russian and English, data logging disabled.
- Saving: existing atomic `POST /v1/progress` / `PUT /v1/progress/:id`; recognition never writes to PostgreSQL directly.
- Production frontend: uses the stable function URL; `VITE_INBODY_RECOGNITION_URL` remains an explicit override for isolated environments.

## Acceptance checks

- Camera/gallery input works at a 390 px mobile viewport and is keyboard-accessible.
- A clear sheet produces a reviewable draft; a partial/blurred sheet returns a useful retry state.
- No progress row is created until the client presses `Сохранить замер`.
- Saved InBody data is returned in the progress bundle and remains attached on edit.
- A user without access to the client cannot invoke OCR for that client.

## Вывод InBody — 29.11.2026

По прямому решению владельца InBody удаляется из Fit полностью. Прежний
контракт выше сохранён как история и больше не действует для интерфейса и OCR.
Перенос распознавания в новый каталог отменён; созданные при подготовке
функция d4e73kj1t19jn3k593ib и аккаунт ajei6j7qk5thj0fslbgg удалены.

Удалены импорт фотографий, распознавание, карточки и подробности InBody,
соответствующие стили и навигационные подсказки ассистента. Обычные замеры,
графики и история остаются. Хранимый `inbody_data`, его валидация и передача
при редактировании старой записи сохраняются без миграции и удаления данных.
Старая функция d4eerma5vk3fqtahbbea выводится после выпуска нового интерфейса.

Локальная проверка: регрессия редактирования замера сохраняет исторический
JSON; 3 теста ProgressPages и 112 тестов валидации/навигации/ассистента прошли.
Остальные проверки и фактический выпуск фиксируются ниже по результату.
Связанный журнал очистки: [перенос в Yandex Cloud](YANDEX_CLOUD_FULL_COPY_20261128.md).

Проверка браузером: Chromium Pixel 7 и WebKit iPhone 13, по два сценария
(обычное и Lime-оформление) — 4/4. Видны история и форма ручного замера,
отсутствуют импорт, карточка и подробности InBody. Frontend build прошёл;
полный frontend-набор — 356 файлов / 3205 тестов. API: 1584 теста прошли,
один тест сжатия архива превысил 5 секунд при параллельной нагрузке; отдельный
повтор всего файла — 9/9, сборка API прошла. Данные БД не менялись.

CI первой версии PR2140 выявил ожидаемые следствия снятия функции:
инвентаризация сценариев 766→762 (шесть InBody заменены двумя регрессиями
обычных замеров) и visual baseline client-measurements 430px с прежним импортом.
Фактический CI-снимок просмотрен: отсутствует блок InBody, обычные график,
история и кнопки сохранены; обновлён только этот эталон, допуски не менялись.
Полный lint frontend/API прошёл. Один WebKit job не дошёл до браузерных
проверок из-за недоступности публичных шрифтов и истёкшего старого artifact;
это не подтверждение регрессии интерфейса, требуется успешный повтор.

### Корректировка типографики — 30.11.2026

CI объединённой версии выявил детерминированную регрессию: при очистке CSS
по вхождению `inbody` был удалён общий селектор `:is(...)` с правилами 500
для остальных экранов Lime. Селектор восстановлен целиком, исключены лишь
две ветки InBody. Проверены все три изменённых CSS-файла: второй общий
селектор подробностей прогресса уже сохранялся, других общих правил не потеряно.

Повторены 8 WebKit-сценариев с включённым `VITE_CLIENT_LIME_ENABLED=true`:
завершённая тренировка (две темы и ширины), loading/error/retry/клавиатура/чат
и обе версии замеров — 8/8. Новые сценарии дополнительно проверяют реальное
включение/выключение Lime по классу оболочки; отдельный повтор — 2/2.
Прежние локальные прогоны без этого флага не считались доказательством Lime.
Выпуск ещё не выполнялся; Linux-эталон и полный CI проверяются повторно.
