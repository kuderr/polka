<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>リンク、メモ、ファイルを手元に保存できる無料のライブラリです。</b><br>集めた資料をボードでつなげて、学習プランを作れます。アカウントは不要です。</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/ja.html">公式サイト</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">ダウンロード</a> ·
  <a href="docs/GUIDE.md">ユーザーガイド</a> ·
  <a href="docs/MCP.md">エージェントを接続</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">ソースコード（ZIP）</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <b>日本語</b> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="最新リリース" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/ja/board.png" alt="Unreal Engine のライティングを学ぶボード。参考資料とメモ、練習課題を線でつないだ例です。">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-ja.html"><b>機能</b></a> · 日本語の画面で見る操作動画<br>
  <a href="https://kuderr.github.io/polka/server-ja.html"><b>サーバーで起動</b></a> · Linux、systemd、SSH トンネル
</p>

アプリ、ブラウザ拡張機能、[公式サイト](https://kuderr.github.io/polka/ja.html)は 8 言語に対応しています。アプリの表示言語は「**設定 → 一般 → 言語**」で変更できます。サイトのトップページはブラウザの言語で開きます。言語を手動で選ぶと、次回からその言語で表示されます。自動選択に戻すには「**システム設定に従う**」を選びます。

## サンプルで試す

1. 空のライブラリで「**Unreal Engine のサンプルを試す**」を選びます。6 枚のカードが追加され、「**今日の予定**」に 3 ステップの学習プランが表示されます。
2. 複数のリンクをまとめて貼り付けます。Polka が重複を確認し、取得できるタイトルとプレビューをバックグラウンドで読み込みます。
3. カードを選んで「**ボードに追加**」をクリックします。`N` で付箋を置き、`C` で 2 つのブロックをつなぎます。`Shift+1` でボード全体を表示できます。
4. 本棚に戻り、カードをプロジェクトパネルの「**今日の予定**」にドラッグします。次にリストを開くと、まだ終わっていない最初のステップから再開できます。

講座のフォルダをコピーするには「[**追加 → フォルダ**](docs/FOLDER_IMPORT.md)」を選びます。ツリーでファイルにチェックを入れ、「**マップ**」で選択内容を確認します。「**スキップしたファイル**」には、重複などの理由が表示されます。

フォルダ、選択中のカード、学習ステップ、ボード上の要素を右クリックすると、使える操作が表示されます。キーボードの場合は対象にフォーカスを移して `Shift+F10` を押します。何もないところを右クリックすると、本棚ではリンクを貼り付けられ、ボードではその位置に付箋を置けます。

[フォルダ同期を設定する](https://kuderr.github.io/polka/ja.html#sync) · [エージェントを接続する](https://kuderr.github.io/polka/ja.html#connect) · [カード 1 万〜10 万枚での応答時間を比較する](https://kuderr.github.io/polka/ja.html#speed)

## インストール

パソコン 1 台で使うなら、デスクトップアプリだけで始められます。ライブラリ、ウェブ版、MCP サーバーが含まれています。

デスクトップアプリは標準で毎日変更を確認し、1 日分の[バックアップ](docs/BACKUPS.md)を保持します。カードやボードは [`.polka` ファイル](docs/EXCHANGE.md)で共有できます。

| プラットフォーム | ダウンロード |
| --- | --- |
| Windows x64 · WebView2 | [ポータブル版 EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [インストーラー](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple シリコンと Intel | [ユニバーサル版 DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB パッケージ](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome と Edge | [拡張機能 ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| セルフホスティング | [3 つの OS に対応したサーバー（任意）](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| ソースコード | [リリース版 ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [最新の main ブランチ](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Windows 版は未署名で、macOS 版は Apple の公証を受けていません。OS によっては起動がブロックされることがあります。ダウンロードしたファイルを [SHA-256 チェックサム](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt)と照合してください。Debian では、ダウンロード先のディレクトリで `sudo apt install ./Polka-linux-amd64.deb` を実行します。

デスクトップのライブラリをブラウザで開くには「**設定 → ライブラリ → ウェブ版を開く**」を選びます。拡張機能や MCP から追加した資料は、開いている画面に自動で表示されます。GitHub Pages で公開しているのは製品の紹介サイトだけです。

## 資料を整理して学習する

| 本棚 | 学習リスト |
| --- | --- |
| ![フォルダと 6 枚の資料カードが並ぶプロジェクト](site/media/ja/cards.png) | ![ライティングのレッスンと今日の 3 ステップ](site/media/ja/study.png) |
| カードをフォルダにドラッグしたり、手動や日付順で並べ替えたりできます。 | ステップの順序を変え、終わったものにチェックを入れます。 |

サブフォルダの資料を含めるかどうかをフォルダごとに選べます。「**ギャラリー**」では画像全体を表示できます。タスクやリンクを含む Markdown メモのプレビューも可能です。ボードでカードを選択し、「**フォーカス → つながっているすべての項目**」を選ぶと、つながり全体を確認できます。進捗はボードまたは選んだ学習リストに記録できます。

- サイドバーの「[**スマートコレクション**](docs/GUIDE.md#smart-collections)」の横にある **+** を押します。フォルダ、タグ、種類、日付で条件を設定すると、一致する新しい資料が自動で加わります。
- カード内の大きな[文書のプレビュー](docs/PREVIEW.md#document-thumbnails)をクリックすると文書が開きます。`Z` で全画面表示に切り替え、カード内では `I` で詳細パネルの表示と非表示を切り替えられます。
- カードのメニューで「**使用箇所**」を開くと、保存先のフォルダ、学習リストの該当ステップ、ボード上の配置場所に移動できます。
- フォルダやリストのメニューで「**Markdown でコピー**」を選ぶと、タイトルとリンクをコピーできます。学習リストには進捗を示すチェックボックスも付きます。メモやファイルはタイトルだけが入ります。選択したカードだけをコピーするには `Shift+M` を押します。
- Polka の起動中は、どのアプリからでも `Ctrl+Shift+Space` で「**クイック入力**」を開けます。リンクをまとめて集めたいときは、クリップボードからの収集を 5 分間有効にし、内容を確認してから保存します。
- デスクトップアプリのメニューで「[**参照ウィンドウ**](docs/REFERENCE.md)」を選ぶと、ボードを手前に表示できます。ショートカットが使える場合は、Mac では `⌥⇧R`、Windows と Linux では `Alt+Shift+R` で表示を切り替えます。「**ボードのロックを解除**」を選ぶと、カードの移動やドラッグによる画像の追加ができます。
- `Ctrl+K` で「**検索**」を開き、`Ctrl+B` でサイドバーの表示を切り替えます。デスクトップアプリでは `Ctrl+1` から `Ctrl+8` で左から順にタブを選び、`Ctrl+9` で最後のタブに移動できます。`Alt+1` で本棚、`Alt+2` でギャラリー、`Alt+3` でリスト、`Alt+4` でボードを開きます。macOS では `Ctrl` の代わりに `⌘`、`Alt` の代わりに `⌥` を使います。表示を切り替えるキーは「**設定 → ショートカット**」で変更できます。
- 「**設定 → 一般 → テーマ**」で「**ライト**」か「**ダーク**」を選べます。「**システム**」を選ぶと、端末の設定に合わせて切り替わります。

### Chrome と Edge

[展開した拡張機能を接続](https://kuderr.github.io/polka/ja.html#clipper)。このパソコンで Polka を開き、拡張機能で「接続」をクリックします。6 桁の数字が一致したら、Polka で接続を承認します。

**既定のショートカット** · `Alt+Shift+H` ページまたは選択したタブを保存 · `Alt+Shift+J` タグ付きで保存 · `Alt+Shift+K` スクリーンショット付きで保存 · `Alt+Shift+L` 動画の再生位置を保存。

Mac では `Alt` の代わりに `Option` を使います。

## エージェントを接続する

デスクトップアプリで「**設定 → エージェント · MCP**」を開き、一覧からエージェントを選びます。コピーアイコンの付いた欄が 2 つ表示されます。

- 手動で設定するには、「**接続コマンド**」をコピーしてターミナルで実行します。設定用のコードが表示された場合は、クライアントの設定に追加します。
- エージェントに接続を任せるには、「**エージェントへの指示**」をコピーしてチャットで送ります。

接続できたら、学習プランを頼んでみましょう。

> 保存した資料から Unreal Engine のライティングに関するものを 3 件探して、各資料につき 1 つずつ実践課題を提案してください。保存する前にプランを見せてください。

初期設定では、エージェントは資料の読み取りと追加ができます。カードをゴミ箱に移すには「**フルアクセス**」が必要です。MCP ではゴミ箱を空にできません。対応クライアントでは `today`、`sources`、`study`、`board` のプロンプトを使えます。[接続画面](site/media/ja/preferences.png)と [Codex、Claude Code、Cursor などの設定例](docs/MCP.md)もご覧ください。

### MCP サーバーの単体インストール（任意）

ライブラリを保存しているパソコンで、次のコマンドのいずれかを実行します。スクリプトが ZIP ファイルの SHA-256 チェックサムを確認し、サーバーだけをインストールします。クライアントの設定は変わりません。

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

表示されたパスをコマンドに、`--mcp` を引数に指定します。Codex に登録する場合は `-Client codex` または `--client codex` を使います。[初回起動と設定例](docs/MCP.md#standalone-installation)をご覧ください。

## データの保存と同期

Polka はライブラリをパソコンに保存します。リンクのプレビューを有効にすると、リンク先の公開サイトからタイトルやカバー画像を取得します。エージェントは、読み取ったテキストをモデルの提供元に送信することがあります。

- **サーバーを使わずに同期する場合**は、両方のパソコンで「**設定 → ライブラリ → フォルダを選択**」を開きます。1 台目で iCloud Drive、OneDrive、Dropbox などのローカルフォルダを選び、アップロードが完了してから、2 台目で同じフォルダを選びます。Polka はファイルとライブラリのカタログをそこに保存し、クラウドサービスのアプリがファイルを転送します。作業用の SQLite データベースは各パソコンに残ります。編集は 1 台ずつ行ってください。変更が競合すると、Polka は両方のバージョンを保存し、どちらを使うか確認します。同期フォルダは暗号化されません。[フォルダの設定と復旧方法](docs/FOLDERS.md)
- **一度だけデータを移す場合**は、「**設定 → バックアップ → ZIP を保存**」を選びます。移行先のパソコン（新しい Mac など）で、空のライブラリに ZIP を読み込みます。ZIP 内の資料は暗号化されていないため、安全な場所に保管してください。
- **複数の端末で同じデータベースを使う場合**は、[Linux サーバーで Polka を起動](docs/SERVER.md)し、SSH トンネルまたはプライベートネットワーク内の HTTPS で接続します。デスクトップアプリで「**設定 → ライブラリ → 別のライブラリに接続**」を開きます。

## 開発

Node.js 24.13 以上、Rust、[Tauri 2 の前提となるツールとライブラリ](https://v2.tauri.app/start/prerequisites/)をインストールします。サーバーだけをビルドする場合、デスクトップ用のライブラリは不要です。

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

プロジェクトのディレクトリで、スタンドアロンサーバーをビルドし、テストを実行します。

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

ブラウザテストには Chrome をインストールするか、`npm exec -- playwright-core install chromium --no-shell` を実行して `CHROME_CHANNEL=chromium` を設定します。デスクトップアプリは Tauri 2 上で動作します。画面は React と shadcn/ui で構築し、SQLite、ローカル HTTP サーバー、MCP の処理には Rust を使っています。

[ビルドガイド](docs/GUIDE.md#development) · [動作検証と性能](docs/STATUS.md) · [サイトとリリース](docs/PUBLISHING.md) · [変更履歴](CHANGELOG.md) · [サードパーティのライセンス表記](docs/THIRD_PARTY.txt)

## ライセンス

Polka は [MIT ライセンス](LICENSE)で配布されています。ソフトウェアの複製物やその重要な部分を配布するときは、著作権表示と許諾表示を残してください。サードパーティのコンポーネントにはそれぞれのライセンスが適用されます。
