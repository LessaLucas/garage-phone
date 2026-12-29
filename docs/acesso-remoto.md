# Acessar de outro computador ou celular

Só o painel precisa atravessar a rede. Mantenha ADB, console e gRPC locais. O serviço web escuta em `127.0.0.1`. O modo de demonstração deve ficar restrito ao próprio computador.

## Exemplo com Tailscale Serve

1. Instale Tailscale no Windows e nos aparelhos autorizados. Restrinja a comunicação na rede privada aos usuários necessários.
2. Confirme o login local em [127.0.0.1:8793](http://127.0.0.1:8793).
3. Confira o nome DNS completo do Windows na rede privada. Pare o painel com `npm run parar` e adicione somente esse nome a `enderecos` do `local.json`. Use, por exemplo, `["painel.example.org"]`, substituindo pelo endereço real. Não inclua o protocolo, o caminho ou a porta.
4. Reinicie o painel com a tarefa **GaragePhone** ou com `npm start` se não usar tarefas. Confira as rotas existentes antes de configurar o Serve. Prefira uma máquina sem outra aplicação na raiz HTTPS da porta 443.
5. Após revisar a configuração e as permissões, execute os comandos do [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) no Windows. Use a porta escolhida durante a instalação.

```powershell
tailscale serve status
tailscale serve --bg http://127.0.0.1:8793
tailscale serve status
```

Abra o endereço HTTPS informado pelo Serve **dentro da rede privada**. Entre com a senha de administrador do GaragePhone e confira a visualização. Teste também **Sair**. Consulte o [guia do Serve](https://tailscale.com/docs/features/tailscale-serve) para configurar HTTPS, permissões e desativar a rota específica. Não use Funnel nem publique portas no roteador.

## Outro proxy privado

O proxy precisa terminar HTTPS na porta 443, apontar para o loopback do servidor e preservar o host público autorizado ou encaminhá-lo em `X-Forwarded-Host`. Substitua os cabeçalhos encaminhados com valores confiáveis, inclusive `X-Forwarded-Proto: https`. Configure o serviço na raiz do domínio. Não faça cache das respostas. Desative o buffer da transmissão e permita o tamanho de APK necessário se for usar envio pelo navegador.

Se houver erro de origem, compare o nome exato do navegador com o cadastro do servidor. Procure redirecionamentos para HTTP ou reescrita de host. O acesso por IP público, nomes curtos e curingas não faz parte do fluxo. Evite outras aplicações no mesmo host dos cookies.

O login é único, de administrador. Todas as sessões autorizadas podem operar todos os aparelhos. A rede privada e as permissões do Windows continuam importantes.
