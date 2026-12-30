# Сборка и выпуск Polka

Обычный запуск из исходников описан в [руководстве](GUIDE.md#разработка). Здесь собраны шаги для выпуска пакетов и обновления [публичного сайта](https://kuderr.github.io/polka/). Для проверки достаточно чистой копии репозитория. Библиотека, профиль и ключи пользователя не нужны.

## Что запускается в GitHub Actions

| Процесс | Когда работает | Результат |
| --- | --- | --- |
| [CI](../.github/workflows/ci.yml) | Запросы на слияние, изменения кода в `main`, ручной запуск | Проверки TypeScript, тесты Node и Rust, Clippy, Chromium, Firefox, WebKit, расширение, MCP и нагрузка на 10 000 карточках |
| [Release](../.github/workflows/release.yml) | Изменение сценария упаковки, ручной запуск, тег версии | Сборки на Windows, Debian и macOS, тест MCP в настольной сборке, архивы и SHA-256 |
| [Pages](../.github/workflows/pages.yml) | Изменения сайта, успешная сборка Release, ручной запуск | Проверка восьми языков, клавиатуры, ссылок, адаптивности и публикация `site/` |

Шаг `test:load` пишет сводку в GitHub Actions и сохраняет `benchmark-load.json` и `benchmark-load.md` в артефакте `load-test` на 14 дней. В проверку входят восемь одновременных клиентов записи, один клиент чтения, обработка дублей и откат пакета с ошибкой. Для пяти пачек по 40 ссылок отдельно измеряется время от отправки через модуль расширения до показа в открытом окне. Пороги в [тесте](../tests/benchmark.mjs) ловят большие замедления на общих машинах. Для точных сравнений повтори замеры несколько раз на одной машине.

**Только отправка тега версии публикует релиз.** Ручной запуск Release в [Actions](https://github.com/kuderr/polka/actions/workflows/release.yml) даёт пробные файлы в артефакте `downloads`. Сайт публикуется из `main` после проверки состава релиза. Пока текущая версия не выпущена, предыдущий сайт остаётся доступен.

После публикации отдельная задача с доступом на чтение сверяет все восемь HTML-страниц, стили и сценарий с текущим коммитом. Затем Chromium открывает публичный адрес на восьми языках и проверяет меню, галерею, анимацию, выбор загрузки, работу без JavaScript и отсутствие внешних запросов. Если проверка не прошла, проверь журнал задачи и сам сайт. Повторный запуск проверки доступен в Actions.

Во время Release каждая настольная сборка проходит проверку MCP. На чистом Windows-раннере `node tests/commands-windows.mjs` сначала передаёт команды подключения тестовому сценарию в Windows PowerShell и PowerShell 7. Проверяются точные аргументы npm-обёртки, пути и флаги обоих режимов доступа. Для проверки окна WebView2 сценарий `tests/desktop-windows.ps1` создаёт временного обычного пользователя на одноразовой машине GitHub и удаляет его по завершении. Так действуют настройки [изоляции профиля WebView2](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645). `node tests/desktop.mjs` проверяет переназначение сочетаний, смену языка, быстрый ввод, трей и подключение к другой библиотеке. Затем отдельный тест запускает установщик NSIS для текущего пользователя и по очереди открывает установленную и переносную программы. Для каждой Chromium открывает встроенный сайт, сохраняет заметки, перетаскивает карточку и создаёт доску. Установщик использует [стандартную загрузку WebView2 в Tauri](https://v2.tauri.app/distribute/windows-installer/). Тест проверяет наличие среды по [инструкции Microsoft](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). В macOS на Intel собираются универсальные приложение и сервер. Сценарий монтирует DMG, проверяет обе архитектуры с `lipo`, запускает приложение и подключает WebKit к его встроенному серверу через одноразовую ссылку. Linux-пакет собирается на Debian 12, затем устанавливается на отдельную Ubuntu 24.04. Под X11 тест открывает программу, вводит заметку и проверяет запись через API.

## Подготовка версии

1. Согласуй версии в `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` и `src-tauri/tauri.conf.json`. У расширения собственная версия. Обнови [историю](../CHANGELOG.md) и создай `docs/releases/vX.Y.Z.md`.
2. Выполни `npm ci`, `npm run site` и `python scripts/package.py check`. Нужен Python 3.11 или новее. Если изменились зависимости, обнови [уведомления](THIRD_PARTY.txt) через `python scripts/notices.py` после `cargo fetch --manifest-path src-tauri/Cargo.toml --locked`.
3. Проверь [приложение](GUIDE.md#проверки) и сайт. Для проверок на машине с Chrome используй `npm run test:site`. Для Chromium, установленного Playwright, задай `CHROME_CHANNEL=chromium`. Переменная `POLKA_SITE_BROWSER` выбирает движок лендинга, `POLKA_TEST_BROWSER` задаёт движок приложения. В Pages и CI проходят все три варианта — `chromium`, `firefox` и `webkit`. Для установки используй `npm exec -- playwright-core install chromium firefox webkit --no-shell`.
4. После отправки изменений в `main` проверь CI, Pages и пробный Release. Убедись, что в исходниках и снимках нет реальных данных пользователя. Для выпуска отправь аннотированный тег из проверенного коммита.

```sh
git tag -a vX.Y.Z -m "Polka X.Y.Z"
git push origin refs/tags/vX.Y.Z
```

5. Свежий [релиз](https://github.com/kuderr/polka/releases/latest) должен содержать файлы для трёх платформ, расширение, сервер, ZIP со снимком кода, уведомления и контрольные суммы. После выпуска выполни `node scripts/check-downloads.mjs` и `node tests/site.mjs --deployed`. В настройках Pages в качестве источника выбери GitHub Actions.

Проверяй файлы рядом со скачанным `SHA256SUMS.txt`. Для Linux можно выполнить `sha256sum -c SHA256SUMS.txt`, для macOS — `shasum -a 256 -c SHA256SUMS.txt`. В PowerShell команда `Get-FileHash .\Polka.exe -Algorithm SHA256` выведет хеш переносной версии. Архив ветки `main` меняется после каждого обновления. Для воспроизведения конкретной сборки нужен `Polka-Source.zip` из того же релиза.

Для локальной проверки упаковки есть `python scripts/package.py windows`, `macos` и `linux`. Каждую команду запускай на соответствующей ОС после установки [зависимостей Tauri](https://v2.tauri.app/start/prerequisites/). Для Mac добавь обе цели Rust из руководства. Сборка рабочего стола и отдельный сервер используют разные возможности Cargo. У команды `npm run server` уже есть параметры `--no-default-features --features server`.

## Сайт и иллюстрации

Страницы не требуют сервера приложения или ключей. Тексты восьми языков находятся в [scripts/site-languages.mjs](../scripts/site-languages.mjs), разметка в [scripts/site.mjs](../scripts/site.mjs). Команда `npm run site` обновляет все восемь HTML-страниц в `site/`. Стили и поведение находятся в `site/style.css` и `site/site.js`. Локальная проверка использует тот же префикс `/polka/`, что и GitHub Pages.

```sh
npm run site
npm run test:site
node tests/site.mjs --preview
node tests/site.mjs --social
```

Снимки для просмотра лежат в `tests/results/`. Только команда `--social` обновляет обложки для ссылок в `site/media/`. Для новых снимков приложения выполни `npm run server` и `npm run showcase` с установленным Chromium. Скрипт создаёт отдельную учебную библиотеку на каждом языке и обновляет галереи 1440 × 900. После этого снова запусти `npm run site`. Для проверки одной локали без записи в `site/` укажи `POLKA_SHOWCASE_LOCALE` и запусти `node tests/showcase.mjs`. В репозиторий попадают только демонстрационные снимки.

3D-папка построена из геометрии и иллюстраций примера Polka. Сцена создаётся в отдельном фоновом процессе Blender 5.3. Файлы уже отрендерены и включены в репозиторий. Для изменения сцены используй [scripts/site_art.py](../scripts/site_art.py).

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- preview
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- cover
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- motion
```

Шрифты [Inter](../site/fonts/Inter.txt) и [Lora](../site/fonts/Lora.txt) взяты из Fontsource 6.0.1. Значок GitHub взят из [Octicons](../site/media/Octicons.txt) 19.44.0. Сайт загружает шрифты, иллюстрации и сценарии со своего домена.
