# Desenvolvimento

Use Node.js 22.15+ e a raiz do projeto. O servidor, a interface e a suíte de testes de unidade funcionam sem instalar dependências. O lint e os testes de navegador usam pacotes de desenvolvimento.

```sh
npm ci
npm run check
npm run test:ui
npm run demo
```

O teste de interface abre Chrome instalado na máquina. É possível definir `GP_BROWSER_PATH` para o executável Chromium compatível ou usar `GP_BROWSER=webkit` com o WebKit correspondente ao Playwright. Para salvar evidência em uma pasta externa, defina `GP_FOTOS`. Nunca use uma instalação com dados reais para capturas.

Execute `pwsh -NoProfile -File testes/windows.ps1` para verificar a sintaxe dos scripts e testar com arquivos temporários as decisões de pré-instalação, a extração do SDK, o registro simulado de tarefas, a atualização e a reversão. O teste usa um pacote fictício e dispensa acesso à rede. No Windows, teste também com Windows PowerShell 5.1. Mantenha a codificação UTF-8 com BOM nos arquivos PowerShell.

## Mapa do código

| Caminho | Responsabilidade |
| --- | --- |
| `src/garagem.mjs` | Cadastro, persistência, tarefas, rodadas, monitoramento e repouso |
| `src/motor.mjs` | Android SDK, ADB, criação de AVDs, instalação e armazenamento |
| `src/emulador.mjs` | Descoberta do processo, gRPC local, entrada e quadros PNG |
| `src/perfis/`, `src/regras.mjs` | Recursos do Android, fichas, prazos e validações |
| `src/servidor.mjs`, `src/autenticacao.mjs` | HTTP, sessão, controle de acesso e transmissão |
| `src/configuracao.mjs`, `src/diagnostico.mjs` | Diretórios exclusivos e pré-requisitos |
| `publico/` | Interface em JS, HTML e CSS sem build |
| `testes/` | Simulador, testes locais e fluxos de navegador |
| `ferramentas/` | Instalação, atualização, senha, diagnóstico e pacote |

## Antes de distribuir

1. Use dados fictícios. Não copie um repositório preexistente, configuração local, chaves ou dados de dispositivos.
2. Ao criar ou renomear um arquivo, atualize a lista de `ferramentas/verificar.mjs` e confira o resultado do ZIP. Revise manualmente imagens, dependências, arquivos modificados e conteúdo versionado. O filtro automático é complementar.
3. Execute os testes, confira o [roteiro Windows](docs/homologacao.md) e documente as limitações conhecidas.
4. Mantenha a [licença MIT](LICENSE) no pacote e confira os créditos e as licenças de qualquer componente incluído.
