# printable-bricks

Конструктор блоков для 3D-печати: нарисуйте форму на сетке, подвигайте ползунками,
посмотрите 3D-модель и скачайте STL (или готовый скрипт OpenSCAD). Всё считается
прямо в браузере — сервер не нужен, интернет после загрузки страницы не нужен.

Сейчас в проекте одна модель — блок в стиле Mega Bloks (шаг ячейки 31,5 мм) по
параметрическому скрипту `src/scad/MegaBloks_parametric.scad`. Движок OpenSCAD собран
в WebAssembly и выполняет скрипт прямо на странице.

## Запуск для разработки

Нужен Node.js 20+ и yarn 1.x (версия yarn закреплена полем `packageManager` в `package.json` —
тот же механизм Cloudflare использует на сборке).

```bash
yarn          # установить зависимости
yarn start    # dev-сервер Vite → http://localhost:5173/
yarn build    # production-сборка в dist/
yarn preview  # локальный просмотр собранной версии
yarn test     # автотест логики (46 проверок, включая прогон движка)
```

## Как это устроено

```
index.html                  разметка страницы
src/main.js                 состояние, связывание интерфейса, построение модели
src/styles.css              оформление
src/js/                     модули: 2D-редактор, 3D-вид (three.js), панель параметров,
                            воркер движка, анализ STL, скачивание файлов
src/scad/                   параметрический скрипт модели (импортируется как строка)
public/vendor/openscad/     движок OpenSCAD WASM (openscad.js + openscad.wasm), не бандлится
tools/                      автотест (Node) и утилита проверки STL-файлов (Python)
```

Ключевые факты о движке:

- Экземпляр OpenSCAD WASM одноразовый: одно построение = один новый веб-воркер,
  воркер завершается после результата. Новое построение стартует за 40–140 мс.
- Используется быстрый бэкенд Manifold (`--backend=Manifold`) и бинарный STL
  (`--export-format=binstl`). Блок 1×1 строится примерно за 0,13 с.
- Файлы движка не включаются в бандл: воркер загружает их по URL из `public/vendor/`.

## Деплой на Cloudflare (Workers Builds, Git-интеграция)

Сайт подключается к Cloudflare напрямую: **Workers & Pages → Create → Workers → Import an
existing repository** → выбрать репозиторий `saneksa/printable-bricks`, production-ветка `main`.

В настройках сборки проекта указать три команды:

| Поле | Команда |
|---|---|
| Build command | `yarn build` |
| Deploy command | `npx wrangler deploy` |
| Preview command | `npx wrangler versions upload` |

И переменную окружения в разделе Settings → Variables and Secrets:

| Переменная | Значение |
|---|---|
| `NODE_VERSION` | `24` |

Зависимости Cloudflare ставит сам по `yarn.lock` перед сборкой. Команды используют конфиг
`wrangler.jsonc` в корне (имя `printable-bricks`, ассеты из `dist/`).

Как это работает: push в `main` → прод-версия на
`https://printable-bricks.<ваш-аккаунт>.workers.dev`; pull request и любая непродакшн-ветка →
отдельная превью-версия со своим адресом. Проверить конфиг локально можно командой
`yarn build && yarn wrangler deploy --dry-run`.

> Секреты (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) при Git-интеграции не нужны —
> авторизация встроена. GitHub Actions workflow в репозитории нет сознательно: иначе каждый
> push деплоился бы дважды (Actions + Cloudflare).

## Структура новой модели (планы)

Движок и интерфейс не привязаны к конкретной модели: скрипт — это текст, параметры
читаются из комментариев скрипта. Для добавления другой модели понадобится описать
схему её параметров (см. `src/js/scad-params.js`, `PARAM_SCHEMA`) и добавить пресеты
формы (`src/js/presets.js`). Задел на это в структуре есть.

## Лицензии

- Код проекта и скрипт модели — [MIT](LICENSE).
- three.js — MIT, © 2010—2026 three.js authors.
- Движок OpenSCAD — GPL-2.0-or-later; файлы распространяются без изменений,
  источник и версия указаны в [public/THIRD_PARTY_NOTICES.md](public/THIRD_PARTY_NOTICES.md)
  и `public/vendor/openscad/NOTICE.txt`.
