# Roteiro de homologação no Windows

A versão de teste passou por testes com simulador, arquivos temporários, HTTP, gRPC local simulado e navegador. Os itens abaixo dependem do servidor real. Registre resultados por versão sem compartilhar contas, capturas privadas, nomes internos de máquinas ou logs integrais.

## Preparação

- [ ] Usar Windows x64 com sessão de usuário própria e pastas vazias para os dados do GaragePhone.
- [ ] Anotar Windows, CPU, RAM, volume livre, GPU, Node.js, versão do Emulator e imagem Android. Conferir a saída de `npm run diagnostico`.
- [ ] Executar Instalar.cmd verificar antes de instalar Node. Conferir o JSON, os discos e os pacotes ausentes. Verificar que ainda não existe local.json.
- [ ] Abrir Instalar.cmd por duplo clique em uma pasta com espaços. Conferir o pedido de senha sem exibição e a abertura do navegador. Validar com node ferramentas/diagnostico.mjs --painel --json.
- [ ] Rodar duas vezes o instalador. Verificar que a segunda execução preserva senha, identificador e cadastro.
- [ ] Testar o login e a saída. Conferir que o painel não está disponível na rede pública nem em outra interface da máquina.

## Primeiro aparelho sem contas

- [ ] Criar um Android padrão. Medir tempo até a primeira tela, uso de RAM, CPU e disco antes e depois da partida.
- [ ] Conferir a correspondência entre nome do AVD, porta e ficha técnica. Testar toque nos quatro cantos, arraste, rolagem, teclado e Voltar.
- [ ] Repetir no celular pela rede privada. Testar a mesma tela em dois navegadores, fechar ambos e conferir o repouso após cerca de um minuto.
- [ ] Instalar um APK de teste próprio e compatível. Reiniciar o painel e depois o Android. Confirmar o aplicativo e os dados.
- [ ] Aposentar e restaurar somente o aparelho de teste. Verificar que o conteúdo voltou.
- [ ] Testar a inicialização sem controle nativo e depois reativá-lo se compatível.

## Múltiplos aparelhos

- [ ] Criar três aparelhos descartáveis com limite de dois ligados. Testar partidas próximas, ordem dos grupos, cancelamento e preservação de um aparelho já ligado.
- [ ] Medir o custo da tela ativa, em repouso e com duas instâncias. Ajustar as reservas com base no pico medido.
- [ ] Verificar o login do Windows com partida automática desligada e depois ligada. Testar atualização e recuperação em uma instalação descartável. Confirmar que atualizar o painel não reinicia os Androids.

## Perfil WhatsApp

- [ ] Testar instalação dos dois aplicativos oficiais no primeiro aparelho. Guardar os instaladores e criar uma segunda vaga. Confirmar que apenas os apps foram instalados, sem transportar dados de sessão.
- [ ] Apenas com contas de teste autorizadas, confirmar se o Messenger oferece a segunda conta e se o Business aceita outra. Não usar números de operação nesta fase.
- [ ] Conferir que a abertura do Messenger não atualiza automaticamente as duas fichas e que telas de cadastro não contam como conexão.
- [ ] Simular horários de rodízio com dispositivos de teste. Revisar as falhas e desativar o rodízio ao finalizar.

Registre cada item como aprovado, falhou ou pendente. Testes automatizados e telas ilustrativas não substituem essa validação.
