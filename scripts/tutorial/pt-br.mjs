export default {
  title: 'Polka no seu próprio servidor',
  lead: 'Se você usa um só computador, basta o aplicativo. Para abrir a mesma biblioteca em vários dispositivos, execute o Polka no seu próprio servidor Linux.',
  labels: {
    install: 'Instalar e iniciar',
    check: 'Verificar o status',
    stop: 'Parar',
    start: 'Iniciar',
    linger: 'Manter em execução após sair',
    remove: 'Remover o serviço',
    tunnel: 'Abrir um túnel SSH',
    address: 'Endereço no seu computador',
    key: 'Caminho do arquivo da chave',
    copy: 'Copiar',
    copied: 'Copiado',
    retry: 'Selecionado · Ctrl/Cmd+C',
  },
  sections: {
    server: [
      'Instale o Polka no Linux',
      'Você precisa de Linux x64 com glibc 2.36 ou mais recente, systemd --user, curl, unzip e sha256sum.',
      [
        'Entre no servidor com a conta de usuário que será dona da biblioteca. Execute o comando de instalação sem sudo.',
        'O instalador baixa o servidor, confere a soma de verificação SHA-256 e inicia o Polka em segundo plano. Ele mostra o caminho do arquivo da chave.',
        'Por padrão, a biblioteca fica em ~/.local/share/Polka/Library. Só um processo do Polka por vez pode abrir essa pasta. Vários dispositivos podem se conectar a esse processo.',
      ],
    ],
    service: [
      'Gerencie o serviço',
      'O Polka inicia quando você entra no Linux. Execute estes comandos no servidor com a mesma conta de usuário.',
      [
        'Confira o status do serviço com systemctl --user. O status active (running) indica que o servidor está em execução.',
        'Para desativar o servidor temporariamente, pare o serviço. Quando precisar dele de novo, execute o comando de inicialização.',
        'Se quiser que o Polka continue em execução depois que você sair do SSH e inicie antes do primeiro login após uma reinicialização, use loginctl enable-linger. Essa configuração vale para todos os serviços da sua conta de usuário.',
        'Remover o serviço desativa a inicialização automática. O programa e a biblioteca continuam no disco.',
      ],
    ],
    remote: [
      'Abra um túnel SSH',
      'Se você já acessa o servidor por SSH, pode usar essa conexão para acessar o Polka. Não exponha a porta do servidor à internet.',
      [
        'Substitua user@host pelo seu nome de usuário e pelo endereço do servidor Linux, mantendo o sinal de @ entre eles. Execute o comando no computador em que você vai trabalhar.',
        'Enquanto o túnel estiver ativo, a porta 37842 do seu computador se conecta à porta 37841 do servidor. Para entrar, use o endereço local desta seção.',
        'Se você já tem um proxy reverso privado com HTTPS no servidor, pode direcioná-lo para a porta 37841 do endereço 127.0.0.1. Nesse caso, use o endereço do proxy.',
      ],
    ],
    login: [
      'Entre na sua biblioteca',
      'Todos os dispositivos usam a mesma chave. Qualquer pessoa que consiga se conectar ao servidor e tenha a chave pode ler, editar e excluir todos os seus materiais. Não há contas nem senhas individuais.',
      [
        'No servidor, abra access.key no caminho indicado pelo instalador e copie todo o conteúdo. Mantenha a chave em segredo. A extensão usa uma chave própria, capture.key, que só permite adicionar materiais.',
        'No navegador, abra o endereço do túnel, cole a chave no campo “Chave de acesso” e clique em “Entrar”. O navegador guarda a chave no seu perfil. Em um computador compartilhado, escolha “Configurações → Sair” e feche todas as abas do Polka.',
        'No aplicativo, escolha “Configurações → Biblioteca → Conectar a outra biblioteca”. Informe o mesmo endereço e a mesma chave. Clique em “Conectar”. Sua biblioteca local continuará neste computador.',
      ],
    ],
    revoke: [
      'Troque a chave',
      'Quando você troca a chave compartilhada, a antiga deixa de funcionar em todos os dispositivos.',
      [
        'Salve as alterações e pare o serviço do Polka no servidor.',
        'Mova access.key para uma pasta privada fora da biblioteca. Se houver a possibilidade de outra pessoa ter visto a chave, mova também capture.key. Deixe polka.sqlite e a pasta files no lugar.',
        'Inicie o serviço. O Polka vai criar novas chaves no lugar dos arquivos que você moveu. Seus cartões e anexos serão preservados.',
        'Entre de novo nos navegadores e atualize a conexão nos aplicativos. Se você trocou a chave capture.key, copie os novos dados de conexão para a extensão.',
      ],
    ],
    trouble: [
      'Se você não conseguir se conectar',
      'Confira o serviço, o túnel e a chave, nessa ordem.',
      [
        'Se systemctl --user estiver indisponível, entre diretamente no servidor com a conta usada para instalar o Polka. Confira se o systemd está em execução para esse usuário.',
        'Se o serviço não iniciar, verifique se a porta 37841 está ocupada ou se outro processo do Polka já abriu a pasta da biblioteca.',
        'Se a página não abrir, confira a conexão SSH e a porta 37842 do seu computador. Se a conexão cair, abra o túnel de novo.',
        'Se o servidor recusar a chave, copie o conteúdo do arquivo access.key atual do servidor. O caminho do arquivo e a chave da extensão não servem para entrar.',
      ],
    ],
  },
}
