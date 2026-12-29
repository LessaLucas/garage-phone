# Operação, backup e recuperação

## Controlar um Android

Em **Vagas**, busque por nome, número, apelido ou instância. Clique no telefone ou em **Gerenciar**. Com o Android ligado, clique ou toque na tela. Segure para pressionar, arraste para navegar ou role com o mouse. A barra de teclas permite voltar, ir ao início e abrir aplicativos recentes. Use o campo de texto do painel no celular.

A digitação direta aceita texto ASCII imprimível, até 200 caracteres por envio, sem a sequência `%s`. Para acentos, use o teclado virtual do próprio Android. Não use dados reais na demonstração.

A tela detalhada tenta receber quadros de 450 × 800 e converte o toque para a resolução do Android. Se o canal não estiver disponível, tenta capturas ADB. Dois navegadores compartilham uma transmissão. Evite que dois operadores controlem o mesmo aparelho ao mesmo tempo.

## Aplicativos

**Play Store** abre a loja do Android ligado. **Instalar APK** aceita um arquivo único de até 320 MB, em qualquer perfil. Confira a origem antes do envio. O Android valida a instalação. Quando já existe o mesmo pacote, a operação pede atualização preservando os dados. Um arquivo fracionado, um pacote de arquitetura incompatível ou uma assinatura diferente podem causar erro. Para WhatsApp, prefira a [instalação pela loja](whatsapp.md).

## Rodadas e desligamento

**Abrir todos** começa pelos Androids já ligados. Liga os demais em sequência para reduzir a pressão no disco. Quando todos os desligados cabem, uma rodada manual ou de partida os mantém ligados. Se precisam de grupos, aguarda o tempo configurado e desliga o grupo iniciado antes de passar ao próximo. Os que já estavam ligados permanecem ligados. O rodízio automático usa apenas o perfil WhatsApp e encerra os aparelhos que iniciou.

**Parar rodada** aguarda o passo atual. **Desligar todos** só seleciona aparelhos ligados e sem tarefa ativa. Pare primeiro a rodada. Confira no histórico eventuais falhas. O desligamento individual tenta encerrar o Android normalmente. Se ele não sair, o motor pode solicitar o encerramento forçado daquele emulador.

**Aposentar Android** exige que ele esteja desligado e que o nome seja digitado. O disco vai para a lixeira. **Ajustes → Lixeira → Restaurar** devolve os dados e escolhe uma porta disponível. A restauração recusa duplicidade de telefone.

## Backup e restauração

1. Suspenda o rodízio e a partida automática. Espere o término das operações e desligue os Androids. Confira que o painel os mostra desligados.
2. Execute `npm run parar` ou encerre o processo manual com Ctrl+C. Confira a saída e o fim da tarefa antes de copiar os arquivos.
3. Copie `local.json` e o diretório completo de dados para armazenamento protegido, incluindo arquivos ocultos, `.garage-phone`, `dados`, `avd`, `instaladores` e `lixeira`. O backup contém informações sensíveis. Mantenha uma cópia separada do código em uso.
4. Para recuperar, restaure todo o conjunto no mesmo caminho com o painel parado. Preserve os dados atuais separadamente. Não sobreponha diretórios de duas instalações diferentes. Use a mesma versão do SDK, da imagem e do painel. Ajuste a configuração se necessário. Uma mudança de unidade exige conferir também os caminhos absolutos dos arquivos `avd/*.ini`.
5. Confira permissões, execute `npm run diagnostico` e abra o painel. Ligue um Android de teste antes de liberar a partida automática. Não opere duas cópias dos mesmos dispositivos simultaneamente.

## Atualizar com tarefas do Windows

Extraia a nova versão em uma pasta separada. Revise o código de origem, faça backup e encerre as operações pendentes. O comando abaixo parte da pasta **atual**, e o argumento indica uma cópia **nova**.

```powershell
.\ferramentas\atualizar.ps1 -Origem D:\Pacotes\GaragePhoneNovo
```

O atualizador roda a verificação e os testes do pacote local. Solicita que o painel pare, guarda os arquivos anteriores ao lado da pasta do código e confere a versão que respondeu ao reiniciar. Ele não pede que os Androids desliguem. Se o painel novo não responder, tenta devolver o código antigo. Se houver uma tarefa presa, verifique o estado e o backup antes de continuar. O backup do código não inclui os discos dos Androids. A volta da versão anterior não reverte mudanças no formato dos dados.

**Instalação sem tarefas**. Execute `npm run parar`, preserve a pasta de dados e mantenha a versão anterior separada. Copie apenas `local.json` para a nova pasta de código. Nela, execute `npm test`, `npm run diagnostico` e `npm start`. Volte à pasta anterior se o novo painel não abrir. Não rode as versões simultaneamente.

## Problemas comuns

| Sintoma | Como conferir |
| --- | --- |
| Painel não abre | Veja `npm run diagnostico`, a sessão de usuário no Windows, a porta e os logs `dados/painel.log` e `dados/erros.log`. |
| Senha esquecida | Na pasta do código, execute `npm run senha`. As sessões existentes são revogadas. |
| Erro de identidade ou porta | Veja `adb devices` e `adb -s emulator-5554 emu avd name` com a porta da ficha. Confirme se existe outro gerenciador. Não envie comandos de desligamento a um aparelho desconhecido. |
| Emulador fecha ao iniciar | Confira `dados/logs/`, `emulator.exe -accel-check`, GPU, imagem x86_64, RAM e disco. Se o log apontar opção gRPC desconhecida, teste `controleNativo` desligado. |
| Tela preta ou lenta | Teste o acesso local primeiro. Confira a aceleração, reduza os aparelhos simultâneos, aguarde as atualizações iniciais e confira se o proxy encaminha a transmissão sem buffer. |
| Instalação recusada | Veja o motivo em **Histórico**. Confira a origem do APK, a arquitetura e o espaço interno. Não remova o app para resolver uma falha sem preservar os dados. |
| Falta de espaço | Confira o volume de dados e o tamanho da lixeira. Aposentar um aparelho não libera espaço. Preserve os discos e faça backup antes de reorganizar o servidor. |
| Painel já ativo | Confira o processo indicado em `dados/painel.pid`. Em encerramento anormal, o programa remove uma trava antiga quando verifica que o processo deixou de existir. |
