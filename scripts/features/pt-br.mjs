export default {
  title: 'O que você pode fazer com o Polka',
  lead: 'Este projeto sobre iluminação no Unreal Engine reúne aulas, capturas de tela e notas. Veja como organizar esses materiais e montar um plano de estudo.',
  subjects: {
    capture: [
      'Como adicionar à biblioteca',
      'Um dos quatro links se repete. Os três cartões novos usam capas do projeto de exemplo do Polka.',
      [
        'Clique em “Adicionar” e cole os links, um por linha ou separados por espaços.',
        'Escolha “Adicionar → Pasta”. Na árvore de pastas, marque os arquivos e as subpastas que deseja copiar. O Polka ignora arquivos com conteúdo idêntico.',
        'Se o cartão não tiver capa, o Polka mostra a primeira página do PDF ou um quadro do vídeo quando disponível.',
      ],
    ],
    shelf: [
      'Cartões e notas na estante',
      'Mova três cartões para “Referências” e adicione uma nota para comparar duas opções de iluminação.',
      [
        'Segure Ctrl, selecione os cartões e arraste-os para uma pasta na barra lateral.',
        'Na pasta, clique em “Adicionar”, anote as tarefas e abra o cartão salvo na estante.',
        'Ctrl+K pesquisa em toda a biblioteca e você pode mudar o atalho em “Configurações”.',
      ],
    ],
    gallery: [
      'Galeria sem cortes',
      'As cinco imagens aumentam de tamanho e tanto a panorâmica quanto as fotos verticais continuam visíveis por inteiro.',
      [
        'Abra a “Galeria” e escolha “Cartões grandes” no menu de ordenação.',
        'Use o filtro “Imagens” para ver só as fotos e ilustrações.',
        'Em “Exibição da pasta”, escolha “Incluir materiais das subpastas” para comparar imagens de subpastas diferentes.',
      ],
    ],
    detail: [
      'Tarefas e links no mesmo cartão',
      'Marque “Comparar as sombras” e abra “Névoa entre as coníferas”. Ao voltar, você verá duas das três tarefas concluídas.',
      [
        'Clique no sinal de mais ao lado de “Tarefas” ou “Links” para adicionar uma tarefa ou colar vários links de uma vez.',
        'Quando você marca uma tarefa, a linha correspondente na nota em Markdown também muda. Assim, você só precisa manter uma lista.',
        'No editor, clique em “Organizar” e escolha quais linhas transformar em tarefas e quais links listar à parte.',
      ],
    ],
    board: [
      'Conexões no quadro',
      'Mova uma nota adesiva e conecte-a à nota ao lado. As duas conexões originais ficam intactas.',
      [
        'Selecione os cartões na estante e clique em “Para o quadro”.',
        'Pressione N para criar uma nota adesiva e arraste o ponteiro de um ponto na borda da nota até outro bloco.',
        'O Polka salva o quadro automaticamente. Escolha “Salvar como PNG” para compartilhar uma imagem do quadro.',
        'Arraste a partir de uma área vazia para selecionar blocos com um retângulo. Para mover a tela, arraste com a barra de espaço pressionada ou com o botão do meio do mouse.',
      ],
    ],
    focus: [
      'Foco em uma ideia',
      'Com o “Foco”, só ficam à vista uma nota adesiva e os dois cartões conectados a ela.',
      [
        'Selecione a nota e clique em “Foco”. Em “Itens conectados diretamente”, escolha “Ocultar os demais”.',
        'Escolha “Todos os itens conectados” para seguir cada ramificação além da primeira conexão.',
        'Pressione Esc para voltar à visualização anterior. Os blocos continuam no mesmo lugar.',
      ],
    ],
    study: [
      'Plano de estudo para hoje',
      'Clique em “Estudado” na aula “Iluminação com Lumen”. A próxima aula, “Névoa entre as coníferas”, se abre e restam duas etapas no plano.',
      [
        'Arraste os cartões para a lista “Para hoje” e organize as etapas na ordem que preferir.',
        'Quando você voltar à lista, o Polka vai abrir a primeira etapa pendente.',
        'No quadro, ative “Mostrar progresso” e escolha uma lista de estudo para marcar as etapas nos próprios cartões.',
      ],
    ],
    storage: [
      'Arquivos e backups',
      'Em “Configurações”, você encontra o caminho dos anexos e o botão “Salvar ZIP”.',
      [
        'Por padrão, o Polka guarda os arquivos no seu computador. Você pode abrir a pasta em “Biblioteca”.',
        'Para fazer uma transferência única, salve o ZIP em “Backup” e restaure o arquivo em uma biblioteca vazia.',
        'Para sincronizar, escolha uma pasta na nuvem e espere os arquivos serem transferidos antes de conectar o segundo computador.',
      ],
    ],
    agents: [
      'Conecte um agente',
      'Em “Configurações”, abra “Agentes · MCP”, escolha o Claude Code e copie as instruções de conexão.',
      [
        'O cliente inicia o Polka no seu computador com --mcp e se comunica com ele via stdio.',
        'O Polka preenche o caminho do aplicativo, então você não precisa de uma URL HTTP nem do caminho do banco de dados.',
        'Envie as instruções a um agente de confiança, pois ele pode enviar textos da biblioteca ao provedor do modelo.',
      ],
    ],
  },
  screens: {
    settings: 'Configurações de atalhos',
    picker: 'Escolher um quadro ou material',
  },
  examples: {
    quick: [
      'Uma nota em qualquer aplicativo',
      'Captura rápida sobre um texto a respeito da luz na floresta',
      [
        'Com o Polka em execução, pressione Ctrl+Shift+Space em qualquer aplicativo para abrir a “Captura rápida”.',
        'Escreva uma ideia e pressione Ctrl+Enter. O Polka salva a nota na caixa de entrada e você volta ao texto.',
      ],
    ],
    browser: [
      'Uma página e uma captura do navegador',
      'Aula sobre a luz na neblina aberta em um navegador com a extensão do Polka',
      [
        'Com a extensão do Polka no Chrome ou Edge, pressione Alt+Shift+H para salvar a página.',
        'Achou uma cena interessante na mesma página? Alt+Shift+K adiciona uma captura ao cartão existente.',
        'Com a extensão do Chrome ou do Edge, pressione Alt+Shift+L no YouTube para salvar um link para o segundo atual do vídeo.',
      ],
    ],
    reference: [
      'O quadro sempre à vista',
      'Quadro com três imagens e uma nota sobre o site do Polka no navegador',
      [
        'Pressione Alt+Shift+R para mostrar ou ocultar a janela sobre os outros aplicativos. Escolha um quadro ou cartão e ajuste a opacidade.',
        'Escolha “Desbloquear quadro” para mover cartões ou arrastar fotos do computador. O Polka salva as alterações no quadro.',
        'Se o atalho estiver em uso, abra a janela pelo menu do Polka e altere o atalho em Configurações. Na janela, pressione Ctrl+K para pesquisar.',
      ],
    ],
    selection: [
      'Da busca para o quadro',
      'Duas abas e três cartões selecionados para adicionar ao quadro',
      [
        'Pesquise em uma pasta, inclua as subpastas ou pesquise na biblioteca inteira. Salve uma coleção por pasta, etiquetas, tipo e data. Novos resultados aparecem automaticamente.',
        'Abra uma pasta e um quadro em abas vizinhas. Ao voltar à pasta, sua pesquisa e a seleção continuam lá.',
        'Na estante, use a barra de espaço para marcar os cartões e escolha “Para o quadro”. O Polka ignora os que já estão lá.',
      ],
    ],
    preview: [
      'Navegar pelos cartões',
      'Cartão com foto e miniaturas',
      [
        'Clique no cartão ou pressione Enter para abri-lo. Navegue com as setas ou pelas miniaturas abaixo. Clique na foto para ampliar. Pressione Z para ver o cartão em tela cheia, Esc para sair desse modo e Esc de novo para fechar o cartão.',
        'Nos dois modos, pressione I para ocultar ou exibir o painel de informações. A nota continua abaixo da foto. O Polka lembra sua escolha neste dispositivo.',
        'No menu do cartão, “Para hoje” fica à mão. As opções para copiar, exportar e compartilhar um arquivo ficam juntas.',
      ],
    ],
    passage: [
      'Ir direto ao trecho',
      'Ocorrências de Lumen em uma nota sobre profundidade de cena',
      [
        'Abra uma nota nos resultados da busca. Na barra de ocorrências, Enter avança e Shift+Enter volta à anterior. Esc retorna aos resultados.',
        'No macOS 13 ou posterior, ative o reconhecimento local de texto para buscar palavras em inglês e russo nas capturas de tela em PNG e JPEG.',
      ],
    ],
    reader: [
      'Retomar a leitura',
      'PDF com miniaturas à esquerda e a página atual em destaque',
      [
        'Em PDF e PPTX, escolha uma miniatura à esquerda ou digite o número da página ou do slide na parte inferior.',
        'O Polka lembra a posição de leitura e o zoom. Ao iniciar a reprodução, o áudio e o vídeo continuam de onde você parou.',
        'Clique em “Ler” para pesquisar linhas em CSV e TSV, expandir os ramos de JSON ou ler Markdown com formatação.',
        'A visualização de DOCX, XLSX e PPTX simplifica o layout. As fórmulas não são recalculadas.',
      ],
    ],
  },
}
