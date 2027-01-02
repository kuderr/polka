<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>Uma biblioteca local e gratuita para links, notas e arquivos.</b><br>Reúna referências, conecte-as em um quadro e monte um plano de estudos. Não é preciso criar uma conta.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/pt-br.html">Site</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Baixar</a> ·
  <a href="docs/GUIDE.md">Guia de uso</a> ·
  <a href="docs/MCP.md">Conectar um agente</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Código-fonte em ZIP</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <b>Português (Brasil)</b> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Versão mais recente" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/pt-br/board.png" alt="Quadro sobre iluminação no Unreal Engine com as referências originais, notas e exercícios.">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-pt-br.html"><b>Recursos</b></a> · Vídeos com a interface em português do Brasil<br>
  <a href="https://kuderr.github.io/polka/server-pt-br.html"><b>Executar em um servidor</b></a> · Linux, systemd e um túnel SSH
</p>

O aplicativo, a extensão do navegador e o [site](https://kuderr.github.io/polka/pt-br.html) estão disponíveis em oito idiomas. Escolha o idioma do aplicativo em **Configurações → Geral → Idioma**. O site usa o idioma do navegador até você escolher outro. Para voltar à seleção automática, escolha **Idioma do sistema**.

## Comece pelo exemplo

1. Em uma biblioteca vazia, escolha **Testar com um exemplo do Unreal Engine**. Você verá seis cartões e um plano de três etapas na lista **Para hoje**.
2. Cole vários links de uma vez. O Polka identifica as duplicatas e carrega os títulos e as prévias disponíveis em segundo plano.
3. Selecione os cartões e clique em **Para o quadro**. Pressione `N` para adicionar uma nota adesiva, `C` para conectar dois blocos e `Shift+1` para ver o quadro inteiro.
4. Volte à estante e arraste um cartão para a lista **Para hoje** no painel de projetos. Quando abrir a lista de novo, você vai retomar os estudos na primeira etapa pendente.

Para copiar a pasta de um curso, escolha [**Adicionar → Pasta**](docs/FOLDER_IMPORT.md). Marque os arquivos na árvore de pastas e confira a seleção em **Mapa**. Abra **Arquivos ignorados** para ver o motivo de cada exclusão, como conteúdo duplicado.

Clique com o botão direito em uma pasta, em um grupo de cartões selecionados, em uma etapa de estudo ou em um item do quadro para ver as ações disponíveis. Você também pode usar o teclado para dar foco a um item e pressionar `Shift+F10`. Clique com o botão direito em uma área vazia para colar um link na estante ou inserir uma nota adesiva no quadro.

[Configurar a sincronização por pasta](https://kuderr.github.io/polka/pt-br.html#sync) · [Conectar um agente](https://kuderr.github.io/polka/pt-br.html#connect) · [Comparar tempos de resposta em bibliotecas de 10.000 a 100.000 cartões](https://kuderr.github.io/polka/pt-br.html#speed)

## Instalação

Se você usa apenas um computador, o aplicativo para desktop é suficiente. Ele inclui a biblioteca, a interface web e o servidor MCP.

Por padrão, o aplicativo para computador verifica as alterações diariamente e mantém um dia de [backups](docs/BACKUPS.md). Compartilhe cartões ou um quadro em [um arquivo `.polka`](docs/EXCHANGE.md).

| Plataforma | Download |
| --- | --- |
| Windows x64 · WebView2 | [EXE portátil](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Instalador](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon e Intel | [DMG universal](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [Pacote DEB](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome e Edge | [Extensão em ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Hospedagem própria | [Servidor opcional para as três plataformas](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| Código-fonte | [ZIP da versão publicada](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Versão atual da branch principal](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Os executáveis para Windows não têm assinatura digital e o aplicativo para macOS não passou pela notarização da Apple. O sistema pode bloquear a execução. Confira o arquivo baixado com as [somas de verificação SHA-256](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). No Debian, execute `sudo apt install ./Polka-linux-amd64.deb` na pasta em que salvou o pacote.

Para abrir a biblioteca do aplicativo no navegador, acesse **Configurações → Biblioteca → Abrir site**. Os itens adicionados pela extensão ou via MCP aparecem automaticamente na janela aberta. O GitHub Pages hospeda apenas o site público do Polka.

## Organize suas fontes

| Estante | Lista de estudo |
| --- | --- |
| ![Projeto com pastas e seis cartões de referência](site/media/pt-br/cards.png) | ![Uma aula sobre iluminação e três etapas para hoje](site/media/pt-br/study.png) |
| Arraste os cartões para pastas, mude a ordem ou classifique por data. | Reordene as etapas e marque cada uma ao concluí-la. |

Escolha em cada pasta se quer incluir os itens das subpastas. A **Galeria** exibe imagens sem cortes. Veja a prévia das anotações em Markdown com tarefas e links. Selecione um cartão no quadro e escolha **Foco → Todos os itens conectados** para ver a sequência completa. Registre o progresso no quadro ou em uma lista de estudo.

- Clique em **+** ao lado de [**Coleções inteligentes**](docs/GUIDE.md#smart-collections) na barra lateral. Filtre por pasta, etiquetas, tipo ou data. Os novos itens que atenderem aos critérios aparecerão automaticamente.
- Clique na [prévia do documento](docs/PREVIEW.md#document-thumbnails) no cartão para abrir o leitor. Pressione `Z` para ver em tela cheia. No cartão, `I` mostra ou oculta o painel de informações.
- Abra **Onde é usado** no menu de um cartão para ir até a pasta, a etapa de estudo ou a posição do cartão em um quadro.
- A opção **Copiar como Markdown** no menu da pasta ou da lista copia os títulos e os links. As listas de estudo incluem caixas de seleção que indicam o progresso. Das notas e dos arquivos, o Polka copia apenas os títulos. Pressione `Shift+M` para copiar os cartões selecionados.
- Abra a **Captura rápida** com `Ctrl+Shift+Space` em qualquer aplicativo enquanto o Polka estiver em execução. Para reunir vários links, ative a captura da área de transferência por cinco minutos. Revise a seleção antes de salvar.
- No menu do aplicativo para desktop, escolha [**Janela de referência**](docs/REFERENCE.md) para manter o quadro em primeiro plano. Se o atalho estiver disponível, use `⌥⇧R` no Mac ou `Alt+Shift+R` no Windows e no Linux para mostrar ou ocultar a janela. Escolha **Desbloquear quadro** para mover cartões e arrastar imagens para o quadro.
- Abra a **Busca** com `Ctrl+K`. Use `Ctrl+B` para mostrar ou ocultar o painel lateral. No aplicativo para desktop, use de `Ctrl+1` a `Ctrl+8` para selecionar uma aba pela posição e `Ctrl+9` para ir à última. Pressione `Alt+1` para abrir a estante, `Alt+2` para a galeria, `Alt+3` para a lista e `Alt+4` para o quadro. No macOS, use `⌘` no lugar de `Ctrl` e `⌥` no lugar de `Alt`. Personalize os atalhos das visualizações em **Configurações → Atalhos de teclado**.
- Em **Configurações → Geral → Tema**, escolha **Claro** ou **Escuro**. Com a opção **Do sistema**, o Polka acompanha a aparência do dispositivo.

### Chrome e Edge

[Conecte a extensão descompactada](https://kuderr.github.io/polka/pt-br.html#clipper). Abra o Polka neste computador e clique em Conectar na extensão. Confirme a conexão no Polka se os seis dígitos coincidirem.

**Atalhos padrão** · `Alt+Shift+H` salvar a página ou as abas selecionadas · `Alt+Shift+J` salvar com tags · `Alt+Shift+K` salvar com captura de tela · `Alt+Shift+L` salvar o ponto atual do vídeo.

No Mac, use `Option` no lugar de `Alt`.

## Conecte um agente

No aplicativo para desktop, abra **Configurações → Agentes · MCP** e escolha seu agente na lista. Você verá dois blocos, cada um com um ícone para copiar o conteúdo.

- Para configurar a conexão manualmente, copie o conteúdo de **Comando de conexão** e execute-o em um terminal. Se o bloco exibir um trecho de configuração, adicione-o aos ajustes do cliente.
- Para que o próprio agente configure a conexão, copie as **Instruções para o agente** e envie o texto pelo chat.

Depois de conectar o agente, experimente pedir um plano de estudos.

> Encontre três referências sobre iluminação no Unreal Engine que salvei no Polka. Sugira um exercício prático para cada uma. Mostre o plano antes de salvá-lo.

Por padrão, os agentes podem ler e adicionar itens. Mover cartões para a lixeira exige **Acesso total**. O MCP não permite esvaziar a lixeira. Os clientes compatíveis oferecem os prompts `today`, `sources`, `study` e `board`. Confira a [tela de conexão](site/media/pt-br/preferences.png) ou os [exemplos para Codex, Claude Code, Cursor e outros clientes](docs/MCP.md).

### Servidor MCP independente (opcional)

Execute um dos comandos no computador que armazena a biblioteca. O script confere o hash SHA-256 do arquivo ZIP e instala apenas o servidor. As configurações do cliente permanecem intactas.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

Use o caminho exibido no terminal com o argumento `--mcp`. Para registrar o servidor no Codex, use `-Client codex` ou `--client codex`. [Primeira execução e exemplos](docs/MCP.md#standalone-installation).

## Seus dados

O Polka armazena a biblioteca no seu computador. Se você ativar as prévias de links, o Polka consultará sites públicos. Um agente pode enviar o texto que leu ao provedor do modelo.

- **Para sincronizar sem servidor**, abra **Configurações → Biblioteca → Escolher pasta** nos dois computadores. Escolha uma pasta local do iCloud Drive, do OneDrive, do Dropbox ou de outro serviço de nuvem. Aguarde o fim do envio no primeiro computador antes de escolher a mesma pasta no segundo. O Polka salva os arquivos e o catálogo da biblioteca nessa pasta. O aplicativo do serviço de nuvem transfere os arquivos. Cada computador mantém seu próprio banco de dados SQLite local. Trabalhe em um computador por vez. Em caso de conflito, o Polka salva as duas versões e pede que você escolha uma. A pasta não é criptografada. [Configuração da pasta e recuperação de dados](docs/FOLDERS.md).
- **Para transferir os dados uma única vez**, acesse **Configurações → Backup → Salvar ZIP**. Importe o arquivo em uma biblioteca vazia, por exemplo, em um Mac novo. Guarde o ZIP em um local seguro, pois ele contém seus materiais sem criptografia.
- **Para usar o mesmo banco de dados em vários dispositivos**, você pode [executar o Polka em um servidor Linux](docs/SERVER.md) e se conectar por um túnel SSH ou via HTTPS em uma rede privada. No aplicativo para desktop, abra **Configurações → Biblioteca → Conectar a outra biblioteca**.

## Desenvolvimento

Instale o Node.js 24.13 ou superior, o Rust e os [pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/). Para compilar apenas o servidor, você pode dispensar as bibliotecas do ambiente gráfico.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

No diretório do projeto, compile o servidor independente e execute os testes.

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

Para os testes no navegador, instale o Chrome ou execute `npm exec -- playwright-core install chromium --no-shell` e defina `CHROME_CHANNEL=chromium`. O aplicativo para desktop usa Tauri 2. O React e o shadcn/ui renderizam a interface. O código em Rust gerencia o SQLite, o servidor HTTP local e o MCP.

[Guia de compilação](docs/GUIDE.md#development) · [Testes e desempenho](docs/STATUS.md) · [Site e lançamentos](docs/PUBLISHING.md) · [Histórico de alterações](CHANGELOG.md) · [Avisos de terceiros](docs/THIRD_PARTY.txt)

## Licença

O Polka está disponível sob a [licença MIT](LICENSE). Ao distribuir cópias do software ou partes substanciais dele, mantenha os avisos de direitos autorais e de permissão. Os componentes de terceiros mantêm suas próprias licenças.
