<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Личная библиотека ссылок, заметок и файлов.</b><br>Сохраняй находки с клавиатуры, связывай на доске и собирай планы занятий.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/ru.html">Сайт</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Скачать</a> ·
  <a href="docs/GUIDE.md">Руководство</a> ·
  <a href="docs/MCP.md">Подключить агента</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Исходники</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <b>Русский</b> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Последний релиз" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/media/board.png">
  <img src="site/media/board-light.png" alt="Доска проекта о свете в Unreal Engine. Карточки из библиотеки связаны с заметками и заданиями.">
</picture>

Приложение, расширение и сайт Polka доступны на восьми языках. Язык приложения меняется в **Настройки → Основные → Язык**. Сайт берёт язык браузера и запоминает ручной выбор. Вернуться к автоматическому выбору можно через **Как в системе**.

## Попробовать за минуту

1. В пустой библиотеке нажми **Попробовать на примере Unreal Engine**. Появятся шесть карточек проекта «Свет и атмосфера» и три шага в списке **На сегодня**.
2. Вставь несколько ссылок через `Ctrl+V`. Polka найдёт повторы и загрузит доступные заголовки и обложки в фоне.
3. Выдели карточки и нажми **На доску**. Добавь стикер клавишей `N` и соедини два блока через `C`.
4. Перетащи карточку в **На сегодня**. Когда вернёшься к занятиям, откроется первый незавершённый шаг.

Правый клик или `Shift+F10` открывает команды для папки, выбранных карточек, шага занятия или элемента доски. На пустом месте полки можно вставить ссылку, на холсте поставить стикер.

[Настроить общую папку](https://kuderr.github.io/polka/ru.html#sync) · [Подключить агента](https://kuderr.github.io/polka/ru.html#connect) · [Сравнить скорость на 10–100 тысячах карточек](https://kuderr.github.io/polka/ru.html#speed)

## Скачать

Для одного компьютера достаточно приложения. Оно уже включает библиотеку, веб-интерфейс и MCP.

| Платформа | Файлы |
| --- | --- |
| Windows x64 · WebView2 | [Переносная версия](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Установщик](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon и Intel | [Универсальный DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [Пакет DEB](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome и Edge | [Расширение](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) · [Как подключить](docs/GUIDE.md#chrome-and-edge-extension) |
| Свой сервер | [Сборки для трёх платформ](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) · [Настройка](docs/SERVER.md) |
| Код | [Исходники релиза](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Ветка main](https://github.com/kuderr/polka/archive/refs/heads/main.zip) · [Контрольные суммы релиза](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt) |

Сборки Windows без сертификата издателя. Для macOS нет нотариального заверения Apple. Система может запросить подтверждение или заблокировать запуск. Подробности и зависимости есть в [руководстве](docs/GUIDE.md).

## Один проект, разные способы работы

| Полка | Список изучения |
| --- | --- |
| ![Папки и сетка материалов](site/media/cards.png) | ![План на сегодня с открытым уроком](site/media/study.png) |
| Перетаскивай карточки между папками или сортируй по дате. | Меняй порядок шагов и отмечай пройденное. |

- В меню карточки нажми **Где используется**. Отсюда можно перейти в папку, к шагу в списке или к карточке на доске.
- Выбери **Скопировать как Markdown** в меню папки или списка. В буфер попадут названия, ссылки и отметки о выполнении шагов. Для заметок и файлов копируются только названия. Чтобы скопировать часть подборки, выдели карточки и нажми `Shift+M`.
- **Быстрый ввод** открывается из любой программы по `Ctrl+Shift+Space`, пока Polka работает. Для серии ссылок включи сбор из буфера на пять минут и проверь черновики перед сохранением.
- **Поиск** открывается по `Ctrl+K`. `Ctrl+B` переключает дерево, `Ctrl+1/2/3` — полку, список и доску в приложении. На Mac используй `⌘` вместо `Ctrl`. Для переназначения открой **Настройки → Горячие клавиши**.

### Расширение Chrome и Edge

После [подключения](https://kuderr.github.io/polka/ru.html#clipper) нажми `Alt+Shift+L`, чтобы сохранить вкладку, или `Alt+Shift+U`, чтобы добавить снимок. Можно сохранить цитату или выбрать несколько вкладок. Расширение пропускает адреса, в которых распознало данные для входа. Перед отправкой проверь выбор.

**`Alt+Shift+V`** сохраняет ссылку на текущую секунду видео. Работает на YouTube, в совместимых плеерах Vimeo и для видеофайлов, открытых прямо в браузере. На Mac замени `Alt` на `Option`. Клавиши расширения меняются в браузере.

## Polka и агенты

Открой **Настройки → Агенты · MCP** и выбери агента из списка. Появятся два блока со значками копирования.

- Для ручного подключения скопируй **команду** и выполни её в терминале. Если в блоке показана конфигурация, добавь запись в настройки клиента.
- Чтобы агент сам настроил подключение, скопируй текст из блока **Промпт для агента** и отправь его в чат.

После подключения можно попросить агента собрать подборку.

> Найди в Polka три материала о свете в Unreal Engine. Предложи порядок изучения. Для каждого дай одну задачу и ссылку на источник.

По умолчанию агент может читать и добавлять материалы. Удалять их через MCP нельзя. В совместимых клиентах доступны подсказки `today`, `sources`, `study` и `board`.

[Команды для Codex, Claude Code, Cursor и других клиентов](docs/MCP.md) · [Снимок панели](site/media/preferences.png)

## Где хранятся данные

Polka работает локально без аккаунта. Чтобы открыть ту же библиотеку в браузере, выбери **Настройки → Библиотека → Открыть сайт**. Материалы из расширения и MCP появляются в открытом окне автоматически. Сайт на GitHub Pages не получает материалы библиотеки.

- **Для синхронизации без сервера** открой **Настройки → Библиотека → Выбрать папку** на обоих компьютерах. Выбери папку в iCloud Drive, OneDrive, Dropbox или другом облаке. Дождись полной загрузки с первого устройства и [подключи эту же папку](docs/FOLDERS.md) на втором. Polka хранит в ней каталог и вложения. Файлы переносит клиент облака. У каждого компьютера своя локальная база SQLite. При конфликте Polka сохранит обе версии и предложит выбрать основную.
- **Для разового переноса** выбери **Настройки → Резервная копия → Сохранить ZIP**. Импортируй архив в пустую библиотеку, например на новом Mac. Храни ZIP в защищённом месте. Внутри лежат все материалы без шифрования.
- **Для общей базы на нескольких устройствах** можно [настроить свой сервер](docs/SERVER.md). Подключи его через **Настройки → Библиотека → Подключиться к другой библиотеке**.

При включённых превью Polka запрашивает публичные страницы и изображения. После восстановления ZIP можно отдельно найти недостающие обложки в **Настройки → Основные**. Загрузку превью можно отключить. Временный сбор буфера запускается вручную. Текст, запрошенный агентом через MCP, может попасть в контекст модели.

## Собрать из исходников

Понадобятся Node.js 24.13+, npm, Rust и [зависимости Tauri 2](https://v2.tauri.app/start/prerequisites/). Для отдельного веб-сервера графические библиотеки не нужны.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

Для сборки сервера и проверок из корня проекта пригодятся команды ниже.

```sh
npm run server     # сайт и сервер в src-tauri/target/release
npm test           # TypeScript, сборка, Node и Rust
npm run test:browser
npm run test:load
```

Для браузерных тестов установи Chrome или загрузи Chromium через `npm exec -- playwright-core install chromium --no-shell` и задай `CHROME_CHANNEL=chromium`.

В приложении и браузере используется один интерфейс на React, TypeScript и shadcn/ui. Tauri запускает настольные окна. Rust отвечает за библиотеку, Axum, SQLite и MCP.

[Разработка](docs/GUIDE.md#development) · [Сайт, CI и выпуск](docs/PUBLISHING.md) · [Проверки](docs/STATUS.md) · [История версий](CHANGELOG.md) · [Зависимости и лицензии](docs/THIRD_PARTY.txt)

## Лицензия

Код Polka доступен по [лицензии MIT](LICENSE). Можно использовать и изменять его, сохраняя текст лицензии и уведомление об авторстве. У сторонних компонентов [свои условия](docs/THIRD_PARTY.txt).
