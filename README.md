# Демо-приложение на Node.js для каталога решений МоегоСклада

Данное демо показывает основные способы взаимодействия решения с МоимСкладом по протоколу Vendor API.

В демо-приложении реализованы следующие функции:
- Активация и деактивация решения через Vendor API
- Генерация `descriptor.xml` для публикации в каталоге
- Отображение iframe-страницы настроек решения
- Окно чатов на том же протоколе контекста пользователя: состояние решения и журнал действий из сценариев
- Обработка действий из сценариев МоегоСклада (модуль `src/scenario/`, см. [README](src/scenario/README.md))
- Получение контекста пользователя в основном iframe через JS Widget SDK 1.3.0 с кешированием в сессии
- Сохранение настроек решения и обновление статуса во внешнем Vendor API
- Сохранение пользовательских настроек при приостановке и удалении решения с восстановлением при возобновлении и повторной установке
- Получение данных из JSON API 1.2 по токену установки
- Проверка обработки `X-Lognex-Retry-After` серией запросов к JSON API 1.2
- Встраивание виджетов в Заказ покупателя и Счет покупателю
- Кастомные кнопки в документе, списке Заказов покупателя и глобальном меню решений
- Открытие кастомного popup из виджета и кнопки
- Подключение минимального провайдера Loyalty API с настраиваемым поиском покупателей (вкладка основного iframe)

ВНИМАНИЕ! Проект является демонстрационным. Вопросы production-hardening (полноценный мониторинг, отказоустойчивость, строгая политика хранения секретов, rate-limit защита) не являются целью данного репозитория.
Состояние решения хранится в PostgreSQL 16: локально его поднимает `docker compose up -d postgres`, схему таблиц приложение создает само при старте. Локальный запуск и песочница работают на одной СУБД.

## Быстрый старт

Настройка локальной среды и запуск:

```bash
npm ci
cp .env.example .env
docker compose up -d postgres
npm run dev
```
Примечание: требуется node версии не ниже 24 

`docker compose up -d postgres` поднимает локальный PostgreSQL с параметрами из `.env.example` (`APP_DB_*`).
Если порт 5432 занят, задайте другой: `APP_DB_PORT=5433 docker compose up -d postgres` и то же значение в `.env`.

Либо запустите решение в Docker:

```bash
docker compose up --build
```

Проверка:

```bash
curl -sS http://localhost:3000/health
```

Сборка и запуск production-режима:

```bash
npm run build
npm start
```

## Конфигурация

Ключевые переменные окружения:
- `PORT` — порт, который слушает процесс внутри контейнера/локального процесса.
- `APP_BASE_URL` — публичный внешний URL приложения, который попадает в `descriptor.xml` (`iframes`, `widgets`, `popup`).
- `APP_ID`, `APP_UID`, `APP_SECRET_KEY` — идентификаторы и секрет приложения Marketplace.
- `APP_ENCRYPT_KEY` — ключ шифрования чувствительных полей в базе (ровно 64 hex-символа).
- `SESSION_SECRET` — секрет подписи server-side сессии.
- `APP_DB_HOST`, `APP_DB_PORT`, `APP_DB_NAME`, `APP_DB_USER`, `APP_DB_PASSWORD` — подключение к PostgreSQL с состоянием приложения, server-side сессиями и replay-маркерами JWT.
- `APP_DB_SCHEMA` — схема PostgreSQL, в которой решение хранит свои таблицы. Позволяет нескольким решениям делить одну базу.
- `TRUST_PROXY` — доверие заголовкам `X-Forwarded-*` (`0` локально без прокси, `1` за ingress/reverse proxy).

Полный список переменных окружения (runtime):
- `APP_ID` (`required`) — без значения приложение не стартует.
- `APP_UID` (`required`) — без значения приложение не стартует.
- `APP_SECRET_KEY` (`required`) — без значения приложение не стартует.
- `APP_ENCRYPT_KEY` (`required`) — ровно 64 hex-символа, иначе приложение не стартует.
- `APP_BASE_URL` (`required`) — без значения приложение не стартует.
- `SESSION_SECRET` (`required`) — без значения приложение не стартует.
- `PORT` (`optional`, default: `3000`) — порт HTTP-сервера.
- `LOG_LEVEL` (`optional`, default: `DEBUG`) — уровень логирования (`DEBUG|INFO|WARN|ERROR`).
  При `LOG_LEVEL=DEBUG` логгер использует pretty-формат, при остальных уровнях — JSON.
- `MOYSKLAD_VENDOR_API_ENDPOINT_URL` (`optional`, default: `https://apps-api.moysklad.ru/api/vendor/1.0`) — endpoint Vendor API.
- `MOYSKLAD_JSON_API_ENDPOINT_URL` (`optional`, default: `https://api.moysklad.ru/api/remap/1.2`) — endpoint JSON API 1.2.
- `SESSION_COOKIE_SECURE` (`optional`, default: `true`) — флаг `Secure` для cookie сессии.
- `SESSION_COOKIE_SAME_SITE` (`optional`, default: `none`) — значение `SameSite` (`lax|strict|none`).
- `SESSION_NAME` (`optional`, default: `connect.sid`) — имя cookie server-side сессии.
- `TRUST_PROXY` (`optional`, default: `1`) — значение для `app.set("trust proxy", ...)`.
- `APP_DB_HOST` (`required`)
- `APP_DB_PORT` (`optional`, default: `5432`)
- `APP_DB_NAME` (`required`)
- `APP_DB_USER` (`required`)
- `APP_DB_PASSWORD` (`optional`, default: пусто)
- `APP_DB_SCHEMA` (`optional`, default: `public`; строчные буквы, цифры и подчеркивания)

Локальная разработка по умолчанию:
- `PORT=3000`
- `APP_BASE_URL=http://localhost:3000`

Docker-сценарий:
- приложение внутри контейнера слушает `PORT=3000`
- внешний URL остается `APP_BASE_URL=http://localhost:8085`, если контейнер опубликован как `-p 8085:3000`
- для production/OKD: собирайте образ локально и публикуйте в registry (`docker build`, `docker push`)

## Reverse Proxy и HTTPS

Для браузерной сессии с `SameSite=None` cookie должна быть `Secure`, а внешний трафик должен идти по HTTPS:
- выставляйте `SESSION_COOKIE_SECURE=true` для стендов за HTTPS;
- за ingress/reverse proxy используйте `TRUST_PROXY=1`, чтобы Express корректно определял `req.secure`.

## CLI утилиты

- `npm run cli:generate-descriptor` — выводит `descriptor.xml` в stdout.
- `npm run cli:generate-jwt` — выводит service JWT для вызовов Vendor API.

## Технологии

- `Node.js 24` — runtime для серверного приложения.
- `TypeScript` — статическая типизация и более безопасный рефакторинг.
- `Express 5` — HTTP-сервер, маршрутизация и middleware-цепочка.
- `EJS` — серверная HTML-оболочка iframe/widget/popup страниц: в нее сервер кладет данные страницы.
- `React 18` + `@moysklad/uikit` — интерфейс всех страниц на компонентах UI Kit МоегоСклада (см. раздел «UI Kit»).
- `esbuild` — сборка браузерных бандлов (`scripts/build-client-assets.mjs`).
- `express-session` — server-side сессии для хранения user context между запросами.
- `pg` + PostgreSQL 16 — хранение состояния приложения, сессий и replay-маркеров JWT; схема создается SQL-миграциями при старте.
- `axios` — HTTP-клиент для вызовов Vendor API и JSON API.

## UI Kit

Все страницы решения (iframe, окно чатов, popup, виджеты) построены на [`@moysklad/uikit`](https://www.npmjs.com/package/@moysklad/uikit) —
React-библиотеке компонентов МоегоСклада. Собственных стилей у решения почти нет: `src/features/entry/ui/theme.css`
содержит только сетку страницы и карточку на токенах кита.

Правила использования:

- Компоненты импортируются точечно: `import { Button } from "@moysklad/uikit/components/Button"`.
  Импорт из корня пакета тянет в бандл всю библиотеку (~1,8 МБ).
- `@moysklad/uikit/colorVariables.css` подключается один раз — в `theme.css`, до стилей компонентов.
- Результат действия показывайте на странице (`Banner`), как в форме настроек. Оверлеи кита рисуются внутри iframe: `position: fixed` считается от всего iframe, затемнение ограничено его рамкой, на странице длиннее экрана окно уезжает за экран. Полноценные диалоги — попапы через `sdk.showPopup()`; `Modal` кита допустим для легких подтверждений на короткой странице главного iframe; `Snackbar` и `Sidepage` внутри iframe лучше не использовать (см. вкладку «Примеры UI Kit»).

Вкладка «Примеры UI Kit» в основном iframe (модуль `src/uikit-examples/`) показывает компоненты кита
в работе с фрагментами кода под копирование, в том числе как они ведут себя в ширине виджета (400px).

Дропдауны кита ставят `autoFocus` на поле поиска, и браузер скроллит к нему страницу МоегоСклада.
`src/features/entry/ui/prevent-focus-scroll.ts` отключает прокрутку по фокусу для всей страницы; подключается
первым импортом в бандлах `iframe` и `chat`.

## Окно чатов

После перехода решения в статус `Activated` МойСклад показывает его окно в разделе «Чаты». В дескрипторе окно
описано как `<iframe type="chat" sourceUrl=".../entry/iframe-chat" useContextKey="false">` с `<uses><user-context/></uses>`
внутри `<iframes>`: контекст пользователя оно получает так же, как основной iframe, а другие сервисы хост-окна
(попапы, навигация, стандартные диалоги) в чатах недоступны.

Отличия от основного iframe, которые учитывает страница (`src/features/entry/chat/`):
- ширина не больше 1096px, горизонтального скролла быть не должно;
- хост не подстраивает высоту окна: `autoResizeIframe()` не вызывается, страница скроллится сама;
- окно видно всем пользователям аккаунта, поэтому на нем только чтение: состояние решения и журнал действий из сценариев.

## Действия в сценариях

Блок `<scenario>` дескриптора объявляет действия, которые администратор аккаунта может выбрать на странице
сценариев МоегоСклада. При срабатывании сценария МойСклад вызывает `POST .../apps/:appId/:accountId/scenario`
под service JWT и передает `actionName`, `actionType` (`ADD`, `MODIFY`, `CHANGE_STATUS`, `OVERDUE`,
`CHANGE_PRODUCTION_STATE`), `objectId` и `objectType`.

Демо-действия и ответы решения:
- `log-event` — записывает срабатывание в журнал и отвечает `200`;
- `fetch-object` — запрашивает объект через JSON API по `objectType`/`objectId`, сохраняет его название; если объект получить не удалось, отвечает `502`, и МойСклад повторит действие по политике retry;
- `reject` — отвечает `400` с объектом `error`: сообщение `errorMessage` пользователь увидит в истории выполнения сценария.

Ответить нужно быстрее 10 секунд: иначе МойСклад считает попытку неуспешной и повторяет запрос. Журнал последних
срабатываний показывает окно чатов (`POST /utils/scenario-events`, авторизация по `contextNonce`). Код собран в модуль
`src/scenario/`, места подключения к общему коду помечены `feature:scenario`; подробности в
[src/scenario/README.md](src/scenario/README.md).

### Шрифт

UI Kit жестко ссылается на семейство `ALS Hauss` — коммерческий шрифт МоегоСклада, который нельзя распространять
в составе демо-решения. Поэтому под этим именем подключен свободный шрифт [Onest](https://github.com/simpals/onest)
(SIL OFL 1.1, метрически ближайший к ALS Hauss): `src/features/entry/ui/fonts.css` объявляет `@font-face` с
`font-family: "ALS Hauss"` и файлом `public/assets/fonts/onest/onest-2.001-variable.woff2` — variable-шрифт
Onest версии 2.001 с весами 100–900, только начертание normal (лицензия — рядом, `OFL.txt`).

Если у вас есть лицензия на ALS Hauss, замените файл шрифта и путь в `fonts.css` — код компонентов менять не нужно.

## Виджеты

Решение встраивает виджеты на следующие экраны:
- `document.customerorder.edit`
- `document.invoiceout.edit`

Виджеты демонстрируют:
- Получение контекста пользователя через `requestUserContextToken()` и `POST /entry/user-context`
- Получение данных открытого объекта через `/utils/get-object` с проверкой `contextNonce`
- Работу с SDK и протоколами виджетов: `open-feedback`, `dirty-state`, `save-handler`, `update-provider`, `validation-feedback`
- Использование `good-folder-selector`, `standard-dialogs`, `navigation-service`
- Открытие popup и логирование обмена сообщениями

## Кастомные кнопки

| Кнопка | Где доступна | Действие |
| --- | --- | --- |
| `show-notification` | Заказ покупателя, список заказов, глобальное меню решений | Показывает уведомление |
| `navigate-to` | Заказ покупателя, глобальное меню решений | Открывает WhatsApp из заказа или сайт МоегоСклада из меню |
| `show-popup` | Заказ покупателя, глобальное меню решений | Открывает окно `some-popup` |
| `global-async` | Глобальное меню решений | Запускает фоновую операцию |

Чтобы добавить кнопку в глобальное меню решений, укажите `<global.application.menu/>` в её `locations`
в дескрипторе. Обработчик определяет глобальный клик по `extensionPoint`. Идентификатор документа
и выделенные объекты для него не нужны.

При нажатии `global-async` решение сразу возвращает уведомление о запуске, `async: true` и
`params.asyncProcessId`. Перейдите на другую страницу. Через 15 секунд решение отправит
тот же идентификатор и уведомление о завершении в Vendor API (`POST /apps/{appId}/button/complete`).
При перезапуске приложения работа может прерваться. Если запрос завершится ошибкой, решение
запишет её в лог без повторной отправки.

## Кастомные popup окна

В дескрипторе зарегистрирован popup:
- `some-popup` (`/entry/popup`)

Popup можно открыть:
- из виджета (через SDK)
- из кнопки `show-popup`

## Сессии

В проекте используется server-side сессия (`express-session`) с PostgreSQL store:
- При первом запросе создается `sid`, а данные сессии сохраняются в таблицу `sessions` базы `APP_DB_NAME`.
- В сессии хранится один активный `userContext`: `uid`, `accountId`, `fio`, `isAdmin`, `contextNonce`, `createdAt`, `expiresAt`.
- Одноразовый токен из SDK в сессии не хранится: после обмена backend-запросы авторизуются по `contextNonce`.
- `expiresAt` обновляется после успешной проверки `contextNonce`; устаревший активный контекст удаляется при чтении.
- В `postgres-session-store` при `set/touch` периодически запускается очистка истекших записей с ограничением по количеству строк за проход.

## Хранение состояния

Runtime-состояние хранится в PostgreSQL (`APP_DB_*`) в схеме `APP_DB_SCHEMA` в таблицах:
- Таблица `account_application` содержит состояние установки по паре `appId`/`accountId`: сообщение настроек, выбранный склад, access token, статус и дату обновления.
- Таблица `sessions` содержит server-side сессии Express.
- Таблица `jwt` содержит replay-маркеры service JWT `jti` до истечения `exp`.
- Таблица `loyalty_installation` содержит режим поиска, зашифрованные действующий и ожидающий токены подключения Loyalty API и отметку о передаче настроек в МойСклад.
- Таблица `scenario_event` содержит последние 50 срабатываний действий из сценариев на аккаунт: действие, тип события, объект и ответ решения.
- Access token и session payload сохраняются в базе в зашифрованном виде через `APP_ENCRYPT_KEY`.

Схему создает само приложение при старте (`src/lib/db/migrations.ts`): SQL-файлы из `src/lib/db/migrations/` применяются по порядку имен, примененные версии записываются в таблицу `schema_migrations`. Запуск идет под advisory lock PostgreSQL, поэтому несколько одновременно стартующих экземпляров не мешают друг другу. Чтобы изменить схему, добавьте следующий по номеру файл `000N_<что_меняется>.sql`; уже примененные файлы не редактируются. Пока база недоступна, приложение повторяет попытку подключения до 30 раз с паузой в секунду.

- Ключ `APP_ENCRYPT_KEY` должен быть стабильным для окружения. При смене ключа уже сохраненные данные не смогут расшифроваться.

## Сохранение пользовательских настроек

Демо сохраняет настройки установки (`infoMessage`, `store`) и при приостановке решения, и при его удалении с аккаунта — чтобы пользователю не приходилось настраивать решение заново.

| Событие Vendor API | Что делает демо | Статус установки |
|---|---|---|
| `DELETE cause=Suspend` | останавливает работу решения, стирает access token, настройки оставляет | `SUSPENDED` |
| `PUT cause=Resume` | сохраняет новый access token и продолжает работу с прежней конфигурацией | `ACTIVATED`, если настройки на месте, иначе `SETTINGS_REQUIRED` |
| `DELETE cause=Uninstall` | помечает установку удаленной, стирает access token, настройки оставляет | `UNINSTALLED` |
| `PUT cause=Install` | восстанавливает сохраненные настройки предыдущей установки | `ACTIVATED`, если настройки на месте, иначе `SETTINGS_REQUIRED` |

Приостановка (`Suspend`) — временное состояние, не равнозначное удалению, поэтому статус `SettingsRequired` при возобновлении возвращается только тогда, когда пользователю действительно нужно перенастроить решение.

Сохранение настроек при удалении (`Uninstall`) — рекомендация, а не требование. Если политика хранения данных требует удалять данные установки при отключении решения, вызовите в обработчике `Uninstall` метод `app.delete()` вместо `app.uninstall()` — он полностью удаляет строку установки (`src/api/vendor-endpoint.ts`, `src/lib/domain/app-instance.ts`).

Повторный `DELETE` для уже удаленной или приостановленной установки возвращает `204 No Content`, как требует Vendor API.

## Основные HTTP routes

Service routes:
- `GET /health` — liveness-check: процесс запущен и отвечает HTTP.

Entry routes:
- `GET /entry/iframe` — основной iframe; контекст автоматически запрашивается в браузере через SDK, вкладки `Основное` и `Программа лояльности`
- `GET /entry/iframe-chat` — окно чатов; контекст запрашивается так же, данные страницы приходят на `page: "chat"`
- `GET /entry/iframe-mobile?contextKey=...` — мобильное окно; контекст по `contextKey` из URL, см. «Мобильное окно»
- `GET /entry/widget-customerorder`
- `GET /entry/widget-invoiceout`
- `GET /entry/popup`
- `POST /entry/user-context` — принимает одноразовый токен только в JSON body и поднимает server-side сессию; с `page: "iframe"` или `page: "chat"` возвращает данные страницы

Backend utility routes:
- `POST /utils/update-settings` — параметры формы, включая `contextNonce`
- `POST /utils/get-object?entity=...` — JSON body с `contextNonce` и `objectId`
- `POST /utils/stores` — один запрос списка складов с количеством ретраев; iframe вызывает endpoint от 1 до 1000 раз, требуется право администратора и `contextNonce`
- `POST /utils/connect-loyalty` — JSON body с `contextNonce`, `providerUrl`, `providerToken` и `externalSearch`
- `POST /utils/scenario-events` — журнал действий из сценариев для окна чатов, JSON body с `contextNonce`

Vendor endpoint routes:
- `PUT /vendor-endpoint/api/moysklad/vendor/1.0/apps/:appId/:accountId`
- `DELETE /vendor-endpoint/api/moysklad/vendor/1.0/apps/:appId/:accountId`
- `PUT /vendor-endpoint/api/moysklad/vendor/1.0/apps/:appId/:accountId/event`
- `POST /vendor-endpoint/api/moysklad/vendor/1.0/apps/:appId/:accountId/button`
- `POST /vendor-endpoint/api/moysklad/vendor/1.0/apps/:appId/:accountId/scenario`

Loyalty API routes:

- `POST /loyalty/counterparty`
- `GET /loyalty/counterparty`
- `POST /loyalty/counterparty/detail`
- `POST /loyalty/retaildemand/recalc`
- `POST /loyalty/retaildemand`
- `POST /loyalty/retailsalesreturn`

## Vendor API примеры

Пример установки/обновления состояния:

```bash
curl -X PUT "http://localhost:3000/vendor-endpoint/api/moysklad/vendor/1.0/apps/<APP_ID>/<ACCOUNT_ID>" \
  -H "Authorization: Bearer <JWT_FROM_cli:generate-jwt>" \
  -H "Content-Type: application/json" \
  -d '{
    "appUid": "<APP_UID>",
    "cause": "Install",
    "access": [{"access_token": "<MS_ACCESS_TOKEN>"}]
  }'
```

Пример деактивации:

```bash
curl -X DELETE "http://localhost:3000/vendor-endpoint/api/moysklad/vendor/1.0/apps/<APP_ID>/<ACCOUNT_ID>" \
  -H "Authorization: Bearer <JWT_FROM_cli:generate-jwt>" \
  -H "Content-Type: application/json" \
  -d '{
    "appUid": "<APP_UID>",
    "cause": "Suspend"
  }'
```

## Мобильное окно

Мобильное приложение МоегоСклада открывает решение в WebView по ссылке из Mobile iframe API. В дескрипторе окно
описано как `<iframe type="mobile" sourceUrl=".../entry/iframe-mobile"/>`: протокол `user-context` мобильный хост
не поддерживает, поэтому контекст приходит старым способом — `contextKey` в URL. `GET /entry/iframe-mobile` меняет его
на сотрудника через `POST /context/{contextKey}` Vendor API и поднимает ту же server-side сессию с `contextNonce`.
Без `contextKey` или с устаревшим ключом страница отвечает `401` с HTML-пояснением, что решение нужно открыть заново.

Страница — набор ручных проверок WebView (клавиатура и буфер обмена, изображения, видео и файлы, камера, микрофон,
геолокация). Метка карточки показывает итог последней проверки: «Не проверено», «Работает», «Ошибка» или «Нет API».
Внизу — параметры окружения (userAgent, размеры окна и видимой области, safe area, защищённый контекст) и кнопка
«Скопировать отчёт». React и UI Kit здесь не используются: HTML отдаёт `src/features/entry/mobile/page.ts`,
логика и стили — `public/assets/mobile/iframe-mobile.{js,css}` без сборки.

## Работа с контекстом пользователя

Основной iframe, окно чатов и виджеты используют протокол `user-context`: в дескрипторе у них указаны
`<uses><user-context/></uses>` и атрибут `useContextKey="false"`, поэтому МойСклад не передает `contextKey` в URL.

Последовательность работы:
- После загрузки браузер вызывает `requestUserContextToken()` из `@moysklad/js-widget-sdk`.
- Одноразовый opaque-токен немедленно помещается в JSON body `{ "token": "..." }` запроса `POST /entry/user-context`. В интерфейсе нет поля для токена; токен не отображается и браузерная переменная очищается сразу после создания запроса.
- Backend вызывает только `POST {MOYSKLAD_VENDOR_API_ENDPOINT_URL}/context/user` под service JWT (`vendorJWT`). Тело `/entry/user-context` в логи не пишется.
- Zeus возвращает `{accountId,userId,userUid,role}`. Известные роли: `admin`, `cashier`, `worker`, `individual`. Неизвестная роль не роняет обмен: пользователь считается не-админом.
- Backend сохраняет безопасные производные данные в существующей server-side сессии и возвращает UI контекст пользователя, `contextNonce` и данные страницы для основного iframe (`"page": "iframe"` в запросе) или окна чатов (`"page": "chat"`). Opaque-токен не сохраняется и не возвращается.
- Последующие запросы (`POST /utils/update-settings`, `POST /utils/get-object`, `POST /utils/stores`, `POST /utils/scenario-events`) используют существующий `contextNonce`.

`isAdmin` равен `true` только для роли `admin`. Остальные известные роли и неизвестная роль отображаются без прав администратора.

Логирование входящих и исходящих запросов редактирует поля `token` и другие секреты во всех форматах логов. Ошибки Zeus передаются в UI безопасно: сохраняется HTTP-статус и, если он присутствует, код ошибки, но не тело ответа и не токен. `401` от Zeus (битый vendorJWT) отдаётся клиенту как `502`, чтобы не смешивать ошибку вендора с ошибкой пользователя.

Виджет, получивший `Open` до завершения обмена, откладывает запрос объекта до появления `contextNonce`.

Когда меняется `contextNonce`:
- Если повторно открыть iframe/виджет для того же `uid`, `accountId` и `isAdmin`, то `contextNonce` переиспользуется.
- Если изменился пользователь, аккаунт или признак администратора, `contextNonce` обновляется.

Когда завершается сессия:
- Исходное время жизни сессии (TTL) равно 2 часам (`USER_CONTEXT_SESSION_TTL_SECONDS`).
- TTL скользящий: пока iframe/виджет делает backend-запросы, сессия продлевается, но запись в базе обновляется не чаще раза в 5 минут. Если пользователь не совершает никаких действий в течение TTL, сессия завершается.

## Структура проекта

Основные entrypoints:
- `src/server.ts` — запуск HTTP-сервера
- `src/app.ts` — создание Express-приложения и регистрация middleware/routes

API и интеграции:
- `src/api/vendor-endpoint.ts` — обработка lifecycle событий, button callbacks и действий из сценариев
- `src/scenario/` — модуль действий в сценариях: обработчик, журнал, его показ в окне чатов, см. [README](src/scenario/README.md)
- `src/api/button.ts` — формирование action-ответов для кнопок
- `src/lib/integrations/vendor-api.ts` — клиент Vendor API (context/status)
- `src/lib/integrations/json-api.ts` — клиент JSON API 1.2

UI и entry:
- `src/entry/router.ts` — `iframe/iframe-chat/iframe-mobile/widget/popup` routes: собирает данные страницы и отдает оболочку
- `src/features/entry/mobile/page.ts` — серверный HTML мобильного окна и страница ошибки контекста
- `src/lib/http/send-page.ts` — HTML-оболочка страницы: `<div id="root">`, `<script id="page-data">` с данными и бандл
- `src/features/entry/<page>/page-data.ts` — тип данных страницы, общий для сервера и клиента (только типы)
- `src/features/entry/<page>/client/` — браузерный код страницы: `main.tsx` монтирует React-страницу на компонентах `@moysklad/uikit`
- `src/features/entry/chat/` — окно чатов: состояние решения и журнал действий из сценариев
- `src/features/entry/ui/` — общий клиентский код: `mount.tsx`, `theme.css` (шрифт + переменные кита + карточка/сетка), `sdk.ts`, `log.ts`, `prevent-focus-scroll.ts`
- `public/assets/entry/*` — собранные бандлы (в git не хранятся); `public/assets/fonts/` — шрифт

Runtime paths:
- В production приложение отдает статику из `dist/public/assets`.
- В dev-режиме (`npm run dev`) используются `src/features` и `public/assets`; бандлы пересобираются при изменении клиентского кода (`npm run dev:assets`).

Состояние и безопасность:
- `src/lib/domain/app-instance.ts` — модель состояния установки приложения
- `src/lib/db/pool.ts`, `src/lib/db/migrations.ts`, `src/lib/db/migrations/*.sql` — подключение к PostgreSQL и миграции схемы
- `src/lib/domain/app-instance-postgres-repository.ts` — хранение состояния установки приложения
- `src/lib/session/postgres-session-store.ts` — хранение server-side сессий
- `src/lib/session/user-context.ts` — хранение user context в сессии и проверка backend-запросов по `contextNonce`
- `src/lib/security/security.ts` — утилиты шифрования чувствительных данных
- `src/lib/security/jwt-replay-repository.ts` — хранение replay-маркеров JWT `jti`

Модули функционала (принцип описан в `AGENTS.md`):
- `src/loyalty/` — модуль «Программа лояльности»: заглушка провайдера Loyalty API, подключение через Vendor API, вкладка основного iframe. Описание модуля — `src/loyalty/README.md`.
- `src/uikit-examples/` — модуль «Примеры UI Kit»: вкладка основного iframe с живыми примерами компонентов кита и фрагментами кода. Описание — `src/uikit-examples/README.md`.

Утилиты:
- `src/utils/descriptor.ts` — генерация `descriptor.xml`
- `src/utils/router.ts` — backend endpoints настроек, чтения объектов и проверки ретраев

CLI-утилиты (запускаются только вручную через npm scripts):
- `src/cli-utils/generate-jwt.ts` — генерация service JWT для вызовов Vendor API.
- `src/cli-utils/generate-descriptor.ts` — генерация `descriptor.xml` в stdout.

## Каркас Loyalty API

Решение демонстрирует точку встраивания «Программа лояльности» (подключается по желанию): вкладку в основном iframe, передачу настроек через `PUT /apps/{appId}/{accountId}/loyalty` Vendor API и заглушку провайдера Loyalty API с демонстрационным внешним поиском покупателей. Это заглушки, реализующие контракт Loyalty API, а не готовая бонусная система.

Весь код собран в модуль `src/loyalty/`, а общий код он трогает только в помеченных местах — их можно перечислить командой `grep -rn "feature:loyalty" src/ scripts/`. Карта файлов, платформенные особенности (что на самом деле включает `<loyaltyApi/>`, что происходит с настройками при удалении решения, побочный эффект первого `PUT .../loyalty`), список реализованных и необязательных методов и чеклист «как взять за основу» — в описании модуля [src/loyalty/README.md](src/loyalty/README.md).

## Создание черновика решения в личном кабинете

Перейдите в личный кабинет в раздел Решения https://apps.moysklad.ru/cabinet/application

Нажмите кнопку `Создать решение` и заполните необходимые поля. В качестве дескриптора можно использовать заглушку вида:

```xml
<ServerApplication xsi:schemaLocation="https://apps-api.moysklad.ru/xml/ns/appstore/app/v2 https://apps-api.moysklad.ru/xml/ns/appstore/app/v2/application-v2.xsd" xmlns="https://apps-api.moysklad.ru/xml/ns/appstore/app/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <access>
        <resource>https://online.moysklad.ru/api/remap/1.2</resource>
        <scope>admin</scope>
    </access>
    <vendorApi>
        <endpointBase>https://example.com/vendor</endpointBase>
    </vendorApi>
    <loyaltyApi/>
</ServerApplication>
```

Сохраните черновик и скопируйте значения `APP_ID`, `APP_UID`, `APP_SECRET_KEY` с вкладки Учетные данные в .env файл.

## Отладка черновика через cloudflared

Скачайте и установите последнюю версию клиента https://github.com/cloudflare/cloudflared

Создайте Quick Tunnel, выполнив в отдельном терминале

```bash
cloudflared tunnel --protocol http2 --edge-ip-version 4 --url http://localhost:3000
```

Сохраните выданный временный адрес в переменной `APP_BASE_URL` в .env файле. Пример:

```
APP_BASE_URL=https://gateway-mazda-titled-easy.trycloudflare.com 
```

Сгенерируйте дескриптор через `npm run cli:generate-descriptor` и сохраните его в личном кабинете в карточке черновика.

После этого можно устанавливать и отлаживать решение в каталоге МоегоСклада, перейдя по адресу `https://online.moysklad.ru/app/#apps?id=<APP_ID>`.
