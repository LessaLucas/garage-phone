# GaragePhone

Crie e opere vários aparelhos Android pelo navegador. Cada vaga representa um emulador com seus próprios apps, arquivos e configurações. O painel roda no seu computador ou servidor, sem banco de dados externo, sem build e sem pacotes npm de produção.

**[Baixar GaragePhone 0.1.1 para Windows](https://github.com/LessaLucas/garage-phone/releases/download/v0.1.1/GaragePhone-0.1.1.zip)** · [SHA-256](https://github.com/LessaLucas/garage-phone/releases/download/v0.1.1/GaragePhone-0.1.1.zip.sha256) · [Notas da versão de teste](https://github.com/LessaLucas/garage-phone/releases/tag/v0.1.1)

## Instalar no Windows

**Windows x64 · máquina física · SSD recomendado.** Para o primeiro Android, planeje 16 GB de RAM no computador e 40 GB livres. A versão 0.1.1 aguarda [validação no Windows real](docs/homologacao.md).

1. Confira a origem e o hash do ZIP. Se aparecer **Desbloquear** em Propriedades, use a opção apenas em pacotes confiáveis e quando permitido. Extraia o ZIP inteiro em uma pasta definitiva, por exemplo `D:\Apps\GaragePhone`. Use a conta que vai operar o painel.
2. Dê dois cliques em **Instalar.cmd**. O assistente verifica a máquina, oferece os componentes que faltam e pede a senha do painel no próprio computador. Confira os downloads e as licenças.
3. Aguarde o navegador abrir em [127.0.0.1:8793](http://127.0.0.1:8793). Entre com sua senha. A instalação começa com limite de um aparelho e não liga nenhum Android sozinha.

Se aparecer um aviso de virtualização ou bloqueio de script, consulte o [guia de instalação](docs/instalacao-windows.md). Depois de resolver a pendência, abra o mesmo arquivo novamente. Para acesso de outro dispositivo, consulte [rede privada](docs/acesso-remoto.md).

## Instalar com uma IA

Envie o pedido abaixo a uma IA que tenha acesso ao Windows de destino.

> Acesse https://github.com/LessaLucas/garage-phone e leia o README. Baixe o ZIP GaragePhone-0.1.1.zip da versão v0.1.1, confira o SHA-256 publicado, extraia em uma pasta nova e instale o painel neste Windows. Faça primeiro a verificação sem alterações. Use o modo rápido se estiver livre. Deixe a senha e o aceite de licenças comigo. Valide o painel real e me dê o endereço. Preserve os emuladores existentes e não ligue nenhum.

### Instruções para o assistente

Se recebeu só o endereço do repositório, use os links de download no início desta página. Compare o resultado de `Get-FileHash .\GaragePhone-0.1.1.zip -Algorithm SHA256` com o primeiro campo do arquivo `.sha256`. Se houver divergência, pare. Extraia o pacote em uma pasta definitiva vazia. O arquivo automático “Source code (zip)” do GitHub tem outro hash.

Execute os comandos no PowerShell, na pasta deste README. O painel dispensa Git, a instalação de pacotes npm, a compilação e um banco externo. Use a sessão do operador. Não envie credenciais, logs privados ou dados de Androids ao chat.

1. Confirme o computador de destino. Rode o comando de leitura abaixo. Ele funciona mesmo sem Node.js.

```powershell
.\Instalar.cmd verificar
```

2. Leia o JSON. Em **bloqueado**, informe os itens de `bloqueios` e resolva só o que foi autorizado. Repita a verificação. Não encerre programas, não troque drivers e não reinicie o Windows sem autorização. Se houver emuladores em uso, pare. Se faltar JSON, confira a política de scripts e o [guia](docs/instalacao-windows.md).
3. Em **em_execucao**, pule para a validação. Em **pode_instalar**, confira os avisos, principalmente o volume de dados. Para personalizar os caminhos, siga o guia. Para usar os padrões, abra a janela visível abaixo. Deixe o usuário responder aos pedidos de instalação, licenças e senha localmente. Sem uma área de trabalho interativa, oriente o usuário a abrir **Instalar.cmd** e aguarde a conclusão.

```powershell
$instalacao = Start-Process -FilePath ".\Instalar.cmd" -PassThru
$instalacao.WaitForExit()
$instalacao.ExitCode
```

4. O código esperado é zero. Em caso de falha, leia a mensagem da janela e repita a verificação. Para validar, abra um PowerShell novo se o Node acabou de ser instalado.

```powershell
node ferramentas/diagnostico.mjs --painel --json
```

5. Só informe que o painel está funcionando quando **ok** e **painelAtivo** forem verdadeiros e o processo terminar com código zero. Informe o endereço local usando a porta retornada. A verificação exige o GaragePhone real desta versão. Registre avisos e deixe claro se o primeiro Android ainda precisa ser testado. Não configure acesso remoto, instale APKs, crie contas ou inicie Androids sem pedido.

![Vagas com cinco Androids simulados, controles e indicadores de capacidade](docs/imagens/vagas.png)

## Experimentar sem instalar o Android

Instale [Node.js](https://nodejs.org/) 22.15 ou mais recente. Na pasta do projeto, execute o comando abaixo.

```sh
npm run demo
```

Abra [127.0.0.1:8794](http://127.0.0.1:8794). A demonstração é local, usa telas ilustrativas e dispensa senha. Use apenas exemplos fictícios. As alterações ficam em uma pasta temporária e são descartadas ao sair normalmente com Ctrl+C.

Experimente abrir uma vaga, digitar, mudar a cor e criar um aparelho. Há dois perfis.

| Perfil | O que acontece na preparação |
| --- | --- |
| Android padrão | Liga um Android sem exigir números. Use a Play Store ou escolha um APK único pelo navegador. |
| WhatsApp | Começa com duas fichas no Messenger e uma no Business. Instala os apps disponíveis uma vez e abre o primeiro para cadastro. Você pode reduzir a quantidade. |

A preparação não ativa números. Cada conta depende do cadastro no app, da versão disponível e das condições do serviço. Veja [como configurar os dois apps](docs/whatsapp.md).

## O que o painel faz

- **Vagas** mostra miniaturas, identifica aparelhos por nome e cor e oferece busca, filtros e ações em grupo.
- **Gerenciar** abre a tela interativa com toque, arraste, rolagem, teclado, instalação de apps e ficha técnica.
- **Números** organiza as conferências que exigem atenção primeiro.
- **Rodízio** abre os aplicativos por horário. Vem desativado, assim como a partida automática dos Androids.
- **Histórico** reúne os últimos acontecimentos. **Ajustes** permite limitar aparelhos ligados, reservar RAM, atualizar instaladores e restaurar aparelhos aposentados.

[Prévia da criação](docs/imagens/novo-android.png) · [Controle pelo celular](docs/imagens/controle.png) · [Login](docs/imagens/login.png)

## Operação e desenvolvimento

| Comando | Finalidade |
| --- | --- |
| `npm run demo` | Painel simulado com cinco aparelhos |
| `npm run diagnostico` | Confere o servidor local, arquivos do SDK e aceleração |
| `npm run senha` | Define ou redefine a senha do administrador pelo terminal |
| `npm start` | Inicia o painel real já configurado |
| `npm run parar` | Solicita o encerramento do painel sem desligar os Androids |
| `npm test` | Executa a suíte local, sem exigir um SDK |
| `npm run verificar` | Confere a lista de arquivos do pacote e links locais |
| `npm run pacote` | Testa e gera ZIP e SHA-256 em `dist/` |
| `npm run check` | Executa testes, lint e verificação após `npm ci` |
| `npm run test:ui` | Valida o navegador após `npm ci`, com Chrome instalado |

Consulte [capacidade e configuração](docs/servidor.md), [operação, backup e solução de problemas](docs/operacao.md), [segurança](SECURITY.md) e [como contribuir](CONTRIBUTING.md).

## Licença

O GaragePhone é um projeto independente distribuído sob a [licença MIT](LICENSE). Nenhum APK, imagem Android ou SDK acompanha o código. Os produtos citados pertencem aos respectivos titulares.
