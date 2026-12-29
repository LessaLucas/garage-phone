# Configuração e capacidade

O Windows executa um processo Node.js e um processo de emulador para cada Android ligado. O navegador só precisa acessar o painel. O Android SDK, o disco virtual, o ADB e o controle nativo permanecem no servidor.

## Arquivos e portas

Use [local.exemplo.json](../local.exemplo.json) como referência. O instalador grava `local.json` na pasta do código. Pare o painel antes de editar esse arquivo. O JSON usa duas barras invertidas para representar uma barra em caminhos Windows. A criação de novos aparelhos usa o SDK especificado. Não altere o diretório de dados de uma instalação em funcionamento.

| Campo | Valor inicial | Uso |
| --- | --- | --- |
| `porta` | 8793 | HTTP em `127.0.0.1`. A demonstração usa 8794. |
| `enderecos` | `[]` | Nomes DNS exatos, em minúsculas, autorizados pelo proxy HTTPS. |
| `diretorio` | Escolhido na instalação | Base exclusiva em disco local para o catálogo e os Androids. |
| `sdk` | Escolhido na instalação | Raiz do Android SDK. |
| `emulador` | Opcional | Caminho completo para `emulator.exe`, se estiver fora da pasta padrão do SDK. |
| `controleNativo` | `true` | Transmissão e gestos via gRPC. Use `false` se o emulador rejeitar as opções nativas. |
| `gpu` | `auto` | Outras opções do painel incluem `host`, `software` e `swiftshader`. Confirme o suporte do emulador instalado. |
| `nucleos` | 4 | Padrão por aparelho. Aceita 1 a 8. |
| `fuso` | `America/Sao_Paulo` | Fuso IANA das partidas do emulador e da janela do rodízio. As datas exibidas usam o relógio do navegador. |
| `reservaDiscoGb` | 8 | Bloqueia novas partidas abaixo desse valor ou sem leitura de espaço. |

O painel usa portas pares de 5554 a 5680 para consoles, a porta ímpar seguinte para ADB e uma porta de controle a partir de 9554 para cada vaga. As atribuições são persistentes. São 64 pares possíveis no código, sujeitos à disponibilidade da máquina. O ADB possui um servidor local, normalmente na porta 5037. Confira os [argumentos oficiais do Android Emulator](https://developer.android.com/studio/run/emulator-commandline).

Cada instalação recebe um identificador aleatório. O motor confere o nome do AVD antes de agir pelo ADB. Para o gRPC, verifica também o processo, a porta serial, a de controle e a credencial no arquivo de descoberta. Se outra ferramenta usar uma porta, pare o conflito pelo programa responsável. Nunca encerre todos os emuladores da máquina para corrigir uma vaga.

## Como dimensionar a máquina

A configuração inicial é Android 15/API 35, Google Play x86_64, tela vertical 720 × 1280, densidade 320 e partição de dados de 16 GB. A partição pode crescer com o uso. O espaço físico usado não equivale necessariamente ao tamanho lógico informado. As alterações de RAM e CPU valem na próxima partida, sem recriar o disco existente.

| Ajuste em Capacidade | Inicial | Orientação |
| --- | ---: | --- |
| Androids ligados juntos | 1 | Comece com 1. O painel permite até 15 simultâneos, se houver recursos. |
| Memória reservada | 2.048 MB | Aumente conforme os outros programas da máquina. |
| Custo estimado por Android | 3.500 ou 5.632 MB | Inclua RAM do Android e sobrecarga do emulador. Recalibre com medições locais. |
| Memória dentro do Android | 2.048 ou 4.096 MB | Cada ficha pode herdar ou definir entre 1.536 e 8.192 MB. |

Na instalação inicial, com pelo menos 12 GiB de RAM total e 7.680 MiB livres, o assistente configura 4.096 MB por Android e estima custo de 5.632 MB. Com menos memória, escolhe 2.048 MB e custo de 3.500 MB. A reinstalação preserva as escolhas do operador.

Exemplo com limite ajustado para dois. Com 10.000 MB livres, 2.048 MB reservados e custo de 3.500 MB por Android, cabem dois aparelhos pela memória. Se um já estiver ligado, o limite permite apenas mais um. O indicador estima vagas padrão. O motor recalcula a memória na partida e leva em conta a ficha específica e as partidas em andamento. Essas medidas não reservam recursos no sistema operacional.

Para medir, inicie um aparelho, espere as atualizações da loja terminarem e observe CPU, memória e disco. Abra a tela detalhada, role e compare com a situação após fechar a tela. Aumente o limite de um em um. O painel tenta apagar a tela após 45 segundos sem visualização ativa, fora de tarefas e rodadas. Miniaturas usam capturas e preservam a última imagem durante o repouso.

## Dados locais

| Dentro do diretório de dados | Conteúdo |
| --- | --- |
| `.garage-phone` | Identidade da instalação. Inclua no backup. |
| `dados/garage-phone.json` | Aparelhos, fichas e preferências |
| `dados/historico.jsonl` | Registro local de operações |
| `dados/auth.json` | Derivação da senha e sal. Trate como confidencial. |
| `dados/logs/` | Log da partida mais recente de cada Android |
| `avd/` | Arquivos de configuração e discos virtuais |
| `instaladores/` | APKs guardados localmente, sem as contas dos aparelhos |
| `lixeira/` | Fichas e discos aposentados |

A lixeira ocupa espaço no mesmo volume. Não use o diretório de dados como destino de sincronização em nuvem ou de um repositório Git.
