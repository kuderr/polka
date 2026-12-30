<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Личная библиотека ссылок, заметок и файлов.</b><br>Сохраняй находки с клавиатуры, связывай на доске и собирай планы занятий.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/">Сайт</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Скачать</a> ·
  <a href="docs/GUIDE.md">Руководство</a> ·
  <a href="docs/MCP.md">Подключить агента</a> ·
  <a href="README.en.md">English</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Последний релиз" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/media/board.png">
  <img src="site/media/board-light.png" alt="Доска проекта о свете в Unreal Engine. Карточки из библиотеки связаны с заметками и заданиями.">
</picture>

## Попробовать за минуту

1. Открой Polka и нажми **Попробовать на примере Unreal Engine**. В пустой библиотеке появится небольшой проект со ссылками, иллюстрациями, заметкой и тремя шагами на сегодня.
2. Вставь несколько URL через `Ctrl+V`. Polka разберёт пачку, найдёт повторы и загрузит доступные заголовки и обложки в фоне.
3. Выдели карточки, нажми **На доску**. Расставь их, добавь стикер клавишей `N` и соедини два блока через `C`. Карточки связаны с оригиналами на полке.
4. Перетащи нужные материалы в **На сегодня**. Когда вернёшься к занятиям, откроется первый незавершённый шаг.

## Скачать

| Платформа | Файлы |
| --- | --- |
| Windows x64 | [Переносная версия](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Установщик](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon и Intel | [Универсальный DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [Пакет DEB](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome и Edge | [Расширение](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) · [Как подключить](docs/GUIDE.md#расширение-chrome-и-edge) |
| Веб | [Сервер для трёх платформ](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) · [Настройка](docs/SERVER.md) |
| Код | [Исходники релиза](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Ветка main](https://github.com/kuderr/polka/archive/refs/heads/main.zip) · [Контрольные суммы релиза](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt) |

Сборки Windows без сертификата издателя. Для macOS нет нотариального заверения Apple. Система может запросить подтверждение или заблокировать запуск. Подробности и зависимости есть в [руководстве](docs/GUIDE.md).

## Один проект, разные способы работы

| Полка | Доска |
| --- | --- |
| ![Папки и сетка материалов](site/media/cards.png) | ![Связи на доске](site/media/board.png) |
| Раскладывай материалы по папкам, меняй порядок мышью или сортируй по дате. | Рисуй, добавляй подписи, выгружай схему в PNG. |

- **Из любой программы** · `Ctrl+Shift+Space` открывает быстрый ввод, пока Polka работает. Для серии ссылок включи сбор из буфера на пять минут и проверь черновики перед сохранением.
- **В браузере** · `Alt+Shift+L` сохраняет вкладку, `Alt+Shift+U` добавляет снимок. Можно сохранить цитату или выбрать несколько вкладок.
- **За клавиатурой** · `Ctrl+K` ищет по библиотеке. `Ctrl+B` переключает дерево, `Ctrl+1/2/3` — полку, список и доску в приложении. На Mac используй ⌘ вместо Ctrl.
- **На другом устройстве** · подключи клиенты к одному собственному серверу. Сайт проекта на GitHub Pages не получает материалы библиотеки.

## Polka и агенты

Открой **Настройки → Агенты · MCP**. Выбери Codex, Claude Code, VS Code, Cursor, Claude Desktop, Gemini CLI, Copilot CLI или OpenCode. Скопируй команду или JSON. Другим клиентам доступен формат `mcpServers`.

> Найди в Polka три материала о свете в Unreal Engine. Предложи порядок изучения. Для каждого дай одну задачу и ссылку на источник.

В клиентах с подсказками MCP доступны `today`, `sources`, `study` и `board`. Для записи отдельно попроси сохранить результат. Из десяти инструментов ни один не удаляет материалы. Можно разрешить только чтение или отключить доступ в настройках.

[Команды, примеры и права доступа](docs/MCP.md) · [Снимок панели](site/media/preferences.png)

## Где хранятся данные

Polka работает локально без аккаунта. Метаданные хранятся в SQLite, файлы лежат рядом. Для браузера открой **Настройки → Библиотека → Открыть сайт**. Для переноса используй **Настройки → Резервная копия → Сохранить ZIP**. Копия содержит сами материалы, храни её отдельно.

При включённых превью Polka запрашивает публичные страницы и изображения. Эту функцию можно отключить. Временный сбор буфера запускается вручную. Текст, запрошенный агентом через MCP, может попасть в контекст модели.

## Собрать из исходников

Понадобятся Node.js 24.13+, npm, Rust и [зависимости Tauri 2](https://v2.tauri.app/start/prerequisites/). Для отдельного веб-сервера графические библиотеки не нужны.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

```sh
npm run server     # сайт и сервер в src-tauri/target/release
npm test           # TypeScript, сборка, Node и Rust
npm run test:browser
```

В приложении и браузере используется один интерфейс на React, TypeScript и shadcn/ui. Tauri запускает настольные окна. Rust отвечает за библиотеку, Axum, SQLite и MCP.

[Разработка](docs/GUIDE.md#разработка) · [Сайт, CI и выпуск](docs/PUBLISHING.md) · [Проверки](docs/STATUS.md) · [История версий](CHANGELOG.md) · [Зависимости и лицензии](docs/THIRD_PARTY.txt)

## Лицензия

Код Polka доступен по [лицензии MIT](LICENSE). Можно использовать и изменять его, сохраняя текст лицензии и уведомление об авторстве. У сторонних компонентов [свои условия](docs/THIRD_PARTY.txt).
