# Do Windows vazio ao primeiro Android

O instalador é destinado a Windows x64 em máquina física. Se o ZIP veio da internet, confira a origem e o SHA-256. Em Propriedades do ZIP, use **Desbloquear** somente se o arquivo for confiável e a política da máquina permitir. Então extraia tudo. Use a conta do Windows que vai operar os aparelhos. Para avaliar o painel em outra plataforma, use `npm run demo`.

## 1. Preparar a máquina

- Habilite a virtualização Intel VT-x ou AMD SVM na BIOS/UEFI. Em **Ativar ou desativar recursos do Windows**, habilite **Plataforma do Hipervisor do Windows** (WHPX). Reinicie se o Windows pedir. Veja o [guia oficial de aceleração](https://developer.android.com/studio/run/emulator-acceleration).
- Prefira SSD. Planeje espaço para o SDK, a imagem compartilhada, os dados de cada Android, as cópias dos instaladores e a lixeira. Como referência inicial de teste, use 16 GB de RAM no host e pelo menos 40 GB livres para instalar o SDK e ensaiar o primeiro aparelho. Meça a máquina antes de aumentar a quantidade.
- Use uma sessão de usuário com permissão de leitura e gravação nas pastas escolhidas. O painel não precisa ser administrador do Windows. Instalar recursos de sistema pode exigir elevação.
- Extraia o projeto, por exemplo em `D:\Apps\GaragePhone`, fora de pastas servidas por um servidor web, de diretórios sincronizados e do diretório onde ficarão os dados. Não misture arquivos com outros gerenciadores.

## 2. Instalação rápida

Dê dois cliques em **Instalar.cmd**. O modo rápido usa a porta 8793 e guarda tudo do usuário em `%LOCALAPPDATA%\GaragePhoneDados`. O SDK vem de ANDROID_HOME quando definido ou de `%LOCALAPPDATA%\Android\Sdk`. Se o disco do usuário for um HD e a máquina tiver um SSD, prefira a instalação personalizada abaixo e aponte os dados para o SSD.

Para antecipar problemas, execute `.\Instalar.cmd verificar` no PowerShell. A consulta devolve JSON sem downloads, instalação de programas, execução do ADB ou abertura do painel. O campo **estado** define o próximo passo, mesmo quando o comando de consulta retorna zero.

| Resultado | Ação |
| --- | --- |
| pode_instalar | Verifique os avisos e inicie a instalação. Pode haver componentes para baixar. |
| bloqueado | Resolva o motivo e repita a consulta. Use outra máquina se houver emuladores ativos. |
| em_execucao | O processo já ocupa a porta da instalação. Valide com `node ferramentas/diagnostico.mjs --painel --json`. |

A detecção de SSD e virtualização depende das informações fornecidas pelo Windows. Um hipervisor presente não garante aceleração utilizável. Se o recurso faltar, abra **optionalfeatures.exe** e siga a etapa 1. Em máquinas com drivers antigos, o instalador preserva o ambiente e usa o resultado de **-accel-check**. Não há troca automática de drivers, reinício do Windows ou ativação de login automático.

## Instalação personalizada

Abra **PowerShell** na pasta que contém `package.json`. Se a política do Windows bloquear scripts locais, peça orientação ao administrador.

```powershell
.\ferramentas\instalar-windows.ps1
```

O instalador oferece o Node.js LTS x64 pelo WinGet se for necessário. Você também pode instalar [Node.js](https://nodejs.org/) 22.15+ manualmente. Se o comando `npm` for bloqueado no PowerShell, use `npm.cmd`.

O assistente pergunta os caminhos do SDK e dos dados e o limite inicial de aparelhos simultâneos. O limite inicial é um. Aumente em Ajustes depois de medir. Exemplos de uma instalação com SSD no volume D seguem abaixo.

| Conteúdo | Pasta de exemplo |
| --- | --- |
| Código | `D:\Apps\GaragePhone` |
| SDK | `D:\Android\Sdk` |
| Dados e aparelhos | `D:\GaragePhoneDados` |

Para verificar e aplicar os mesmos caminhos sem digitar as opções novamente, use o exemplo abaixo. Pare se o primeiro comando apontar bloqueios. A opção **-Rapido** usa os padrões para os argumentos omitidos e mantém as confirmações de downloads, licenças e senha.

```powershell
$opcoes = @{Sdk='D:\Android\Sdk'; Diretorio='D:\GaragePhoneDados'; Porta=8793}
.\ferramentas\instalar-windows.ps1 @opcoes -Verificar -Json
.\ferramentas\instalar-windows.ps1 @opcoes -Rapido -Abrir
```

Se já existir uma distribuição oficial completa do Android Emulator fora do SDK, acrescente **-Emulador** com o caminho absoluto do emulator.exe nos dois comandos. O instalador solicita apenas os pacotes ausentes. Preserve o diretório completo do emulador, inclusive suas bibliotecas.

O diretório de dados deve estar vazio no primeiro uso. Ao reinstalar, a marca `.garage-phone` identifica a instalação e preserva as fichas. O instalador reutiliza `local.json`. A pasta SDK pode ser uma instalação já existente.

Se o SDK precisar de pacotes, o instalador procura o Java do Android Studio, `JAVA_HOME` ou o Java do PATH. Também pode oferecer o JDK 21 via WinGet. Com sua confirmação, baixa o pacote oficial de ferramentas de linha de comando do Google e verifica o tamanho e o checksum do catálogo. O [sdkmanager](https://developer.android.com/tools/sdkmanager) apresenta as licenças aplicáveis.

É possível indicar um [ZIP oficial de Command-line Tools para Windows](https://developer.android.com/studio#command-line-tools-only), já conferido por você. O ZIP deve conter `cmdline-tools\bin\sdkmanager.bat`.

```powershell
.\ferramentas\instalar-windows.ps1 -Sdk D:\Android\Sdk -Diretorio D:\GaragePhoneDados -Porta 8793 -MaximoAbertos 1 -ArquivoZip D:\Downloads\tools.zip
```

Quando solicitado, defina uma senha de 12 a 256 caracteres. O terminal oculta a digitação. Nenhuma senha padrão é criada. O diagnóstico confere a instalação antes de registrar as tarefas.

## 3. Testar

Abra um novo PowerShell na pasta do projeto e rode `node ferramentas/diagnostico.mjs --painel --json`. Confira **ok** e **painelAtivo**. Ambos devem estar verdadeiros. O diagnóstico sem **--painel** também aceita a porta livre durante a instalação.

1. Abra [o painel local](http://127.0.0.1:8793) e faça login.
2. Em **Novo Android**, escolha **Android padrão**, mantenha **Ligar e preparar agora** marcado e clique em **Criar Android**.
3. Aguarde a inicialização. Abra **Gerenciar**, toque na tela e teste Início, Recentes e Voltar. Se houver configuração inicial do Android, conclua-a na própria tela.
4. Desligue, ligue de novo e confira se os dados persistiram. Siga o [roteiro completo](homologacao.md).

## Instalação manual e repetição

Se a instalação parar, corrija o item informado e rode o mesmo script novamente. Para dispensar o Agendador de Tarefas, use `.\ferramentas\instalar-windows.ps1 -SemTarefas` e inicie o painel com `npm start`.

Para preparar todos os componentes por conta própria, instale o JDK e descompacte as ferramentas em `cmdline-tools\latest` dentro do SDK. Execute a partir da pasta do GaragePhone.

```powershell
$sdk = 'D:\Android\Sdk'
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" "--sdk_root=$sdk" --install "platform-tools" "emulator" "system-images;android-35;google_apis_playstore;x86_64"
& "$sdk\emulator\emulator.exe" -accel-check
node ferramentas/configurar.mjs --sdk $sdk --diretorio D:\GaragePhoneDados --porta 8793
npm run senha
npm run diagnostico
npm start
```

O resultado esperado de `-accel-check` inclui o código 0 e um hipervisor utilizável. Se não aparecer, confira a virtualização antes de tentar iniciar um aparelho. O painel se conecta somente ao SDK configurado nesta máquina.

## O que acontece após reiniciar

A tarefa **GaragePhone** abre o painel no login do usuário. **GaragePhone - Partida** espera três minutos, solicita a partida ao painel local e respeita **Ajustes → Ligar junto com o Windows**. A opção vem desmarcada. O instalador não ativa login automático. Para manter a operação, preserve a sessão do Windows. Reiniciar apenas o painel não aciona a partida.
