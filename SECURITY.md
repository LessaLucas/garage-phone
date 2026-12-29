# Segurança do GaragePhone

O administrador pode ver telas, digitar, instalar aplicativos, alterar configurações e controlar todos os Androids da instalação. Use a ferramenta apenas com dispositivos e contas que você tem autorização para administrar.

## Fronteira de acesso

- O HTTP escuta em loopback. Para acesso remoto, use uma [rede privada com HTTPS](docs/acesso-remoto.md) e restrinja quem chega ao proxy. Nunca exponha portas de ADB, gRPC ou do emulador à internet.
- A senha é definida no terminal. O servidor guarda um derivado scrypt com sal aleatório. A API usa sessões em memória, cookies HttpOnly e SameSite Strict e exige o cabeçalho próprio do painel. Em HTTPS remoto, o cookie usa Secure. O servidor recusa origens divergentes e limita tentativas de entrada.
- Cada sessão expira após 12 horas. O painel conserva até 16 sessões e substitui a mais antiga ao ultrapassar esse número. Encerrar a sessão também interrompe sua transmissão. Use `npm run senha` para trocar a senha e invalidar as sessões existentes.
- O modo de demonstração não exige senha, usa só o simulador e deve permanecer no computador local. Não coloque dados reais nele.

## Arquivos e aplicativos

As fichas, números e histórico são arquivos locais legíveis pela conta que executa o serviço. Os discos virtuais contêm dados dos aplicativos. Proteja o diretório com permissões do Windows, criptografia de volume e backups restritos. Não hospede o diretório do projeto ou dos dados em um servidor de arquivos público.

O envio manual de APK é administrativo. O painel limita o tamanho, usa um nome temporário próprio e pede a instalação ao Android. Uma verificação de formato não certifica a origem ou a segurança de um app. Prefira a loja oficial e não compartilhe instaladores com terceiros pelo repositório.

## Relatar um problema

Antes de qualquer divulgação, comunique o mantenedor em canal privado. Inclua versão, sistema, resultado observado e um caso reproduzível com dados fictícios. Não envie credenciais, APKs privados, números reais, cópias de discos, arquivos de descoberta do emulador ou imagens de conversas.
