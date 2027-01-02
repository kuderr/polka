export default {
  title: 'O que você pode fazer com o Polka',
  lead: 'Este projeto sobre iluminação no Unreal Engine reúne aulas, capturas de tela e notas. Veja como organizar esses materiais e montar um plano de estudo.',
  subjects: {
    capture: [
      'Links sem repetição',
      'Um dos quatro links se repete. Os três cartões novos usam capas do projeto de exemplo do Polka.',
      [
        'Clique em “Adicionar” e cole os links, um por linha ou separados por espaços.',
        'Com o Polka em execução, pressione Ctrl+Shift+Space em qualquer aplicativo para abrir a “Captura rápida”.',
        'Com a extensão do Chrome ou do Edge, pressione Alt+Shift+L no YouTube para salvar um link para o segundo atual do vídeo.',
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
}
