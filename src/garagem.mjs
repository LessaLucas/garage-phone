// Orquestra os Androids: cadastro, tarefas, rodadas, rodízio e histórico.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gravarJson } from "./configuracao.mjs";
import { comApk } from "./apk.mjs";
import { esperar } from "./motor.mjs";
import * as R from "./regras.mjs";
import { Recusa } from "./regras.mjs";

const PACOTES = Object.fromEntries(Object.values(R.APPS).map((a) => [a.pacote, a.titulo]));
const pacotesDe = (a) => [...new Set(a.whats.map((w) => R.APPS[w.app].pacote))];
const agoraIso = () => new Date().toISOString();

export class Garagem {
  #fila = Promise.resolve();
  #ocupadas = new Set();
  #movendo = false;
  #observacao = 0;
  #catalogoLivre() {
    if (this.#movendo) throw new Recusa("Aguarde a movimentação da lixeira terminar.");
  }
  #cadastroValido(a) {
    const prefixo = this.local.prefixo ?? "gp-";
    return (
      typeof a?.id === "string" &&
      a.id.startsWith(prefixo) &&
      /^\d{2,5}$/.test(a.id.slice(prefixo.length)) &&
      Number.isInteger(a.porta) &&
      a.porta >= 5554 &&
      a.porta <= 5680 &&
      a.porta % 2 === 0 &&
      Array.isArray(a.whats) &&
      ["android", "whatsapp"].includes(a.perfil)
    );
  }
  #telas = new Map();
  #transmissoes = new Map();
  #visto = new Map();
  #acordados = new Set();
  constructor(local, motor, { ritmo = 3000, espera = 60_000, repouso = 45_000 } = {}) {
    Object.assign(this, { local, motor, ritmo, espera, repouso });
    this.dormindo = new Set();
    this.inicio = Date.now();
    this.situacoes = new Map();
    this.tarefas = new Map();
    this.tamanhos = new Map();
    this.maquina = {};
    this.rodada = null;
    this.conexao = true;
    this.instaladores = {};
    mkdirSync(local.dados, { recursive: true });
    this.arquivo = path.join(local.dados, "garage-phone.json");
    this.diario = path.join(local.dados, "historico.jsonl");
    const lido = existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, "utf8")) : {};
    if (existsSync(this.arquivo) && (lido?.versao !== 1 || !Array.isArray(lido.androids)))
      throw new Recusa("A versão do cadastro não é compatível. Confira o backup.");
    this.ajustes = R.validarAjustes(lido.ajustes);
    this.androids = lido.androids ?? [];
    if (
      !Array.isArray(this.androids) ||
      this.androids.some((a) => !this.#cadastroValido(a)) ||
      new Set(this.androids.map((a) => a.id)).size !== this.androids.length ||
      new Set(this.androids.map((a) => a.porta)).size !== this.androids.length
    )
      throw new Recusa("Cadastro inconsistente. Confira a instalação e o backup.");
    this.historico = existsSync(this.diario)
      ? readFileSync(this.diario, "utf8")
          .trim()
          .split("\n")
          .slice(-300)
          .flatMap((l) => {
            try {
              return [JSON.parse(l)];
            } catch {
              return [];
            }
          })
      : [];
  }

  salvar() {
    // Grava ao lado e troca, para uma queda de energia não corromper o cadastro.
    gravarJson(this.arquivo, { versao: 1, ajustes: this.ajustes, androids: this.androids });
  }
  anotar(tipo, texto, android = null) {
    const e = { em: agoraIso(), tipo, texto, android };
    this.historico = [...this.historico, e].slice(-300);
    // Uma falha de log não pode deixar tarefas presas ou repetir uma ação concluída.
    try {
      appendFileSync(this.diario, JSON.stringify(e) + "\n");
      this.falhaHistorico = false;
    } catch {
      this.falhaHistorico = true;
      console.error("Não foi possível salvar o histórico no disco.");
    }
  }
  achar(id) {
    return (
      this.androids.find((a) => a.id === id) ??
      (() => {
        throw new Recusa("Este Android não está mais na garagem.");
      })()
    );
  }
  situacao(id) {
    return this.situacoes.get(id) ?? "desligado";
  }
  livre(id) {
    this.#catalogoLivre();
    if (this.tarefas.get(id)?.ativa) throw new Recusa("Este Android já está ocupado. Aguarde terminar.");
  }

  // --- leitura contínua -----------------------------------------------------
  async observar() {
    const ciclo = ++this.#observacao;
    let conectados;
    try {
      conectados = await this.motor.conectados();
      this.conexao = true;
    } catch {
      this.conexao = false;
      return;
    }
    if (ciclo !== this.#observacao) return;
    this.#ocupadas = new Set(conectados.keys());
    await Promise.all(
      this.androids.map(async (a) => {
        const antes = this.situacao(a.id);
        if (this.tarefas.get(a.id)?.ativa && ["ligando", "desligando"].includes(antes)) return;
        const presente = conectados.has(a.porta) && (!this.motor.corresponde || (await this.motor.corresponde(a)));
        const agora = !presente
          ? "desligado"
          : antes === "ligado" && conectados.get(a.porta) === "device"
            ? "ligado"
            : (await this.motor.pronto(a))
              ? "ligado"
              : "ligando";
        if (
          ciclo !== this.#observacao ||
          !this.androids.includes(a) ||
          (this.tarefas.get(a.id)?.ativa && ["ligando", "desligando"].includes(this.situacao(a.id)))
        )
          return;
        if (antes === "ligado" && agora === "desligado")
          this.anotar("alerta", "Desligou sem ninguém pedir pelo painel.", a.id);
        if (agora === "desligado" && antes !== agora) this.motor.desconectar?.(a);
        this.situacoes.set(a.id, agora);
        // Android que já estava ligado quando o painel abriu: descobre os apps instalados.
        if (agora === "ligado" && antes !== "ligado" && !this.tarefas.get(a.id)?.ativa)
          for (const pacote of pacotesDe(a)) {
            const versao = await this.motor.versao(a, pacote);
            a.apps = { ...a.apps, [pacote]: { ...a.apps?.[pacote], versao } };
          }
      }),
    );
  }
  // Apaga a tela de quem ninguém está olhando. Numa rodada, quem abriu bem continua aceso.
  async repousar(agora = Date.now()) {
    const r = this.rodada;
    for (const a of this.androids) {
      if (this.situacao(a.id) !== "ligado") {
        this.dormindo.delete(a.id);
        this.#acordados.delete(a.id);
        this.#telas.delete(a.id);
        continue;
      }
      if (
        this.#transmissoes.has(a.id) ||
        this.dormindo.has(a.id) ||
        this.tarefas.get(a.id)?.ativa ||
        (r?.ativa && r.ids.includes(a.id) && !r.falhas[a.id])
      )
        continue;
      if (agora - (this.#visto.get(a.id) ?? this.inicio) < this.repouso) continue;
      const vistoAntes = this.#visto.get(a.id);
      // Painel recém-aberto não sabe se a tela já estava apagada: acende antes da última foto.
      if (!this.#acordados.has(a.id)) {
        await this.motor.acordar(a).catch(() => {});
        await esperar(this.ritmo);
      }
      await this.#capturar(a).catch(() => {});
      // Alguém pode abrir a tela ou começar uma tarefa enquanto a captura é gerada.
      if (
        this.#visto.get(a.id) !== vistoAntes ||
        this.#transmissoes.has(a.id) ||
        this.tarefas.get(a.id)?.ativa ||
        this.situacao(a.id) !== "ligado"
      )
        continue;
      this.dormindo.add(a.id);
      this.#acordados.delete(a.id);
      await this.motor.dormir(a).catch(() => this.dormindo.delete(a.id));
    }
  }
  async #acordar(a) {
    this.#visto.set(a.id, Date.now());
    if (this.#acordados.has(a.id)) return;
    await this.motor.acordar(a);
    this.dormindo.delete(a.id);
    this.#acordados.add(a.id);
  }
  async medir() {
    this.maquina = await this.motor.maquina().catch(() => this.maquina);
    for (const p of Object.keys(PACOTES)) this.instaladores[p] = (await this.motor.instaladores(p)).length > 0;
  }
  async medirDisco() {
    for (const a of this.androids) this.tamanhos.set(a.id, await this.motor.tamanhoGb(a.id).catch(() => null));
  }

  ocupada() {
    return this.#movendo || this.baixando || this.rodada?.ativa || [...this.tarefas.values()].some((t) => t.ativa);
  }
  iniciar() {
    const repetir = (f, ms) => {
      let parado = false,
        timer;
      const executar = async () => {
        try {
          await f();
        } catch (e) {
          console.error("Falha no monitoramento", e.code ?? e.name);
        }
        if (!parado) timer = setTimeout(executar, ms).unref();
      };
      executar();
      return () => {
        parado = true;
        clearTimeout(timer);
      };
    };
    let observado = false;
    const paradas = [
      repetir(async () => {
        await this.observar();
        observado = this.conexao;
      }, this.ritmo),
      repetir(() => this.medir(), this.ritmo * 2),
      repetir(() => this.medirDisco(), 600_000),
      repetir(() => this.repousar(), this.ritmo * 3),
      repetir(async () => observado && this.rodizio(), 60_000),
    ];
    return () => paradas.forEach((p) => p());
  }

  // --- tarefas --------------------------------------------------------------
  tarefa(id, titulo, etapas, fazer) {
    this.livre(id);
    this.achar(id);
    const t = { ativa: true, titulo, etapas, etapa: 0, erro: null, aviso: null, inicio: agoraIso() };
    this.tarefas.set(id, t);
    t.fim = (async () => {
      try {
        await fazer((n) => {
          t.etapa = n;
        }, t);
        t.etapa = etapas.length;
      } catch (e) {
        t.erro = e instanceof Recusa ? e.message : "Algo inesperado aconteceu. Veja o log no Windows.";
        if (!(e instanceof Recusa)) console.error("Falha na tarefa", e.code ?? e.name);
        this.anotar("erro", `${titulo}: ${t.erro}`, id);
      } finally {
        t.ativa = false;
        if (["ligando", "desligando"].includes(this.situacao(id))) this.situacoes.set(id, "desligado");
        await this.observar();
      }
      return t;
    })();
    return t;
  }

  // A checagem de memória e a partida são exclusivas: dois pedidos juntos não furam o limite.
  async #ligar(a) {
    if (this.situacao(a.id) === "ligado") return;
    const vez = this.#fila;
    let soltar;
    this.#fila = new Promise((r) => {
      soltar = r;
    });
    await vez;
    let iniciou = false,
      encerrou = () => null;
    try {
      const conectados = await this.motor.conectados();
      if (conectados.has(a.porta) && this.motor.corresponde && !(await this.motor.corresponde(a)))
        throw new Recusa("Porta em uso por outro emulador ou identidade não confirmada. Nenhum comando enviado.");
      if (!conectados.has(a.porta)) {
        if (this.motor.portasLivres && !(await this.motor.portasLivres(a)))
          throw new Recusa("Porta do Android em uso. Confira o diagnóstico do servidor.");
        // Após reiniciar o painel a primeira observação pode ainda estar em andamento.
        const abertos = this.androids.filter(
          (x) => x.id !== a.id && (this.situacao(x.id) !== "desligado" || conectados.has(x.porta)),
        ).length;
        const custo = (x) => R.recursos(x, this.ajustes, this.local).custoMb;
        const reserva = this.androids
          .filter((x) => x.id !== a.id && this.situacao(x.id) === "ligando")
          .reduce((s, x) => s + custo(x), 0);
        const { ramLivreMb, discoLivreGb } = await this.motor.maquina();
        if (this.local.reservaDiscoGb && (discoLivreGb == null || discoLivreGb < this.local.reservaDiscoGb))
          throw new Recusa("Espaço livre insuficiente ou não medido. Confira o disco antes de ligar.");
        if (abertos >= this.ajustes.maximoAbertos)
          throw new Recusa(
            `Já há ${abertos} ${abertos > 1 ? "Androids abertos" : "Android aberto"}, o limite atual. Desligue um ou mude em Ajustes.`,
          );
        if (ramLivreMb - reserva - this.ajustes.ramReservadaMb < custo(a))
          throw new Recusa(
            `Memória insuficiente no Windows: ${(ramLivreMb / 1024).toFixed(1).replace(".", ",")} GB livres. Confira a RAM reservada em Ajustes.`,
          );
        await this.motor.prepararAvd(a, this.ajustes);
        if (!a.preparado) {
          a.preparado = true;
          try {
            this.salvar();
          } catch (e) {
            delete a.preparado;
            throw e;
          }
        }
        encerrou = this.motor.iniciar(a, this.ajustes);
        iniciou = true;
      }
      this.situacoes.set(a.id, "ligando");
    } finally {
      soltar();
    }
    const limite = Date.now() + 6 * 60_000;
    while (Date.now() < limite) {
      if (encerrou()) throw new Recusa(`O emulador ${encerrou()}. Veja o log ${a.id}.log no Windows.`);
      if (await this.motor.pronto(a)) {
        this.situacoes.set(a.id, "ligado");
        return iniciou;
      }
      await esperar(this.ritmo);
    }
    throw new Recusa("O Android não terminou de ligar em 6 minutos.");
  }

  async #instalar(a, atualizar = false, pacotes = pacotesDe(a)) {
    const faltam = [];
    a.apps ??= {};
    for (const pacote of pacotes) {
      let versao = await this.motor.versao(a, pacote);
      if (!versao || atualizar) {
        const instalou = await this.motor.instalar(a, pacote);
        if (instalou) versao = await this.motor.versao(a, pacote);
        if (!instalou || !versao) faltam.push(PACOTES[pacote]);
      }
      a.apps[pacote] = { ...a.apps[pacote], versao };
    }
    this.salvar();
    return faltam;
  }

  async #abrirApps(a, pacotes = pacotesDe(a)) {
    a.tentativaEm = agoraIso();
    a.apps ??= {};
    await this.motor.assentar(a);
    await this.#acordar(a);
    const problemas = [];
    for (const pacote of pacotes) {
      const versao = await this.motor.versao(a, pacote);
      const situacao = versao ? await this.motor.abrir(a, pacote) : "não instalado";
      const antes = a.apps[pacote] ?? {};
      a.apps[pacote] = { ...antes, versao, situacao, ...(situacao === "aberto" ? { abertoEm: agoraIso() } : {}) };
      if (situacao === "sem conta") {
        a.apps[pacote].abertoEm = null;
        for (const w of a.whats) if (R.APPS[w.app].pacote === pacote) w.conferidoEm = null;
      }
      if (situacao === "sem conta" && antes.abertoEm && antes.situacao !== "sem conta")
        this.anotar("alerta", `${PACOTES[pacote]} perdeu a conta. Confira se o número foi desconectado.`, a.id);
      if (situacao !== "aberto") problemas.push(`${PACOTES[pacote]}: ${situacao}`);
    }
    this.salvar();
    return problemas;
  }

  ligar(id) {
    const a = this.achar(id);
    return this.tarefa(id, "Ligar", ["Ligando o Android", "Conferindo os apps"], async (passo, t) => {
      await this.#ligar(a);
      passo(1);
      const faltam = await this.#instalar(a);
      if (faltam.length) t.aviso = `Falta instalar: ${faltam.join(", ")}.`;
      this.anotar("ligou", "Ligado.", id);
    });
  }
  desligar(id) {
    const a = this.achar(id);
    if (this.situacao(id) === "desligado") throw new Recusa("Este Android já está desligado.");
    return this.tarefa(id, "Desligar", ["Guardando os dados e desligando"], async () => {
      this.situacoes.set(id, "desligando");
      this.motor.desconectar?.(a);
      await this.motor.desligar(a);
      this.situacoes.set(id, "desligado");
      await this.medir();
      this.anotar("desligou", "Desligado.", id);
    });
  }
  #ligado(id) {
    const a = this.achar(id);
    if (this.situacao(id) !== "ligado") throw new Recusa("Ligue este Android antes.");
    return a;
  }

  abrir(id, app) {
    const a = this.#ligado(id);
    if (!a.whats.length) throw new Recusa("Este Android está no perfil padrão.");
    if (
      app !== undefined &&
      (typeof app !== "string" || !Object.hasOwn(R.APPS, app) || !a.whats.some((w) => w.app === app))
    )
      throw new Recusa("Este aplicativo não está na ficha do Android.");
    const pacotes = app ? [R.APPS[app].pacote] : pacotesDe(a);
    return this.tarefa(
      id,
      app ? "Abrir " + R.APPS[app].titulo : "Abrir WhatsApps",
      ["Abrindo e conferindo a conta"],
      async (_, t) => {
        const problemas = await this.#abrirApps(a, pacotes);
        if (problemas.length) t.aviso = problemas.join(" · ");
        this.anotar(
          problemas.length ? "alerta" : "abriu",
          problemas.length ? problemas.join(" · ") : "WhatsApp aberto com conta ativa.",
          id,
        );
      },
    );
  }
  atualizarApps(id) {
    const a = this.#ligado(id);
    if (!a.whats.length) throw new Recusa("Este Android está no perfil padrão.");
    return this.tarefa(id, "Atualizar apps", ["Instalando a versão guardada"], async (_, t) => {
      const faltam = await this.#instalar(a, true);
      if (faltam.length)
        t.aviso = "Sem atualização confirmada para " + faltam.join(", ") + ". Confira os instaladores guardados.";
      this.anotar(t.aviso ? "alerta" : "app", t.aviso || "Versões guardadas instaladas.", id);
    });
  }
  instalarBusiness(id) {
    const a = this.#ligado(id);
    if (!a.whats.some((w) => w.app === "business")) throw new Recusa("Adicione a vaga do Business primeiro.");
    return this.tarefa(id, "Instalar WhatsApp Business", ["Conferindo o aplicativo"], async () => {
      const faltam = await this.#instalar(a, false, [R.APPS.business.pacote]);
      if (faltam.length) throw new Recusa("Instale o WhatsApp Business pela Play Store e guarde o instalador.");
      this.anotar("app", "WhatsApp Business instalado.", id);
    });
  }
  guardarBusiness(id) {
    return this.guardarApp(id, "business");
  }
  guardarApp(id, app) {
    const a = this.#ligado(id);
    if (!a.whats.some((w) => w.app === app)) throw new Recusa("Esse app não faz parte do perfil.");
    const { pacote, titulo } = R.APPS[app];
    return this.tarefa(id, "Guardar instalador", ["Copiando " + titulo], async () => {
      const versao = await this.motor.versao(a, pacote);
      if (!versao) throw new Recusa("Termine a instalação do " + titulo + " na Play Store antes de guardar.");
      await this.motor.guardarInstalador(a, pacote);
      a.apps ??= {};
      a.apps[pacote] = { ...a.apps[pacote], versao };
      this.salvar();
      await this.medir();
      this.anotar("app", "Instalador do " + titulo + " guardado para os próximos Androids.", id);
    });
  }
  instalarApk(id, fluxo, tamanho, sessao) {
    const a = this.#ligado(id);
    return this.tarefa(id, "Instalar APK", ["Recebendo arquivo", "Instalando no Android"], async (passo) => {
      await comApk(this.local, fluxo, tamanho, async (arquivo) => {
        passo(1);
        this.#ligado(id);
        if (sessao?.aborted) throw new Recusa("Sessão encerrada.");
        await this.motor.instalarAvulso(a, arquivo);
      });
      this.anotar("app", "APK instalado neste Android.", id);
    });
  }
  async abrirPlay(id, app) {
    const a = this.#ligado(id);
    this.livre(id);
    await this.#acordar(a);
    if (!app) return this.motor.abrirLoja(a);
    if (!a.whats.some((w) => w.app === app)) throw new Recusa("Esse app não faz parte do perfil.");
    await this.motor.abrirPlay(a, R.APPS[app].pacote);
  }

  baixarWhatsapp() {
    if (this.baixando) throw new Recusa("O download já está em andamento.");
    this.baixando = true;
    return this.motor
      .baixarWhatsapp()
      .then(
        () => this.anotar("app", "Instalador do WhatsApp atualizado pelo site oficial."),
        (e) => this.anotar("erro", "Download do WhatsApp: " + (e instanceof Recusa ? e.message : "falhou.")),
      )
      .finally(() => {
        this.baixando = false;
        return this.medir();
      });
  }

  // --- cadastro -------------------------------------------------------------
  #semRepetir(whats, id) {
    const t = R.telefoneRepetido(this.androids, whats, id);
    if (t) throw new Recusa(`O número final ${t.slice(-4)} já está em outra placa.`);
  }
  criar(dados) {
    this.#catalogoLivre();
    const { nome, cor, whats = R.fichasPadrao(), ligar = false } = dados,
      perfil = R.perfilAndroid(dados);
    if (typeof ligar !== "boolean") throw new Recusa("Escolha se o Android deve ligar.");
    const ficha = R.validarFicha({ nome, cor });
    if (this.androids.some((a) => a.nome.toLowerCase() === ficha.nome.toLowerCase()))
      throw new Recusa("Já existe um Android com esse nome.");
    const lista = perfil.perfil === "android" ? [] : R.validarWhats(whats);
    this.#semRepetir(lista);
    const a = {
      ...R.proximaVaga(
        this.androids,
        this.lixeira().map((x) => x.id),
        this.local.prefixo,
        this.#ocupadas,
      ),
      ...perfil,
      ...ficha,
      criadoEm: agoraIso(),
      whats: lista,
      apps: {},
      tentativaEm: null,
    };
    this.androids.push(a);
    try {
      this.salvar();
    } catch (e) {
      this.androids.pop();
      throw e;
    }
    this.anotar(
      "criou",
      lista.length === 0
        ? a.nome + " entrou na garagem com Android padrão."
        : `${a.nome} entrou na garagem com ${lista.length} ${lista.length > 1 ? "WhatsApps" : "WhatsApp"}.`,
      a.id,
    );
    if (ligar && !lista.length) this.ligar(a.id);
    else if (ligar)
      this.tarefa(
        a.id,
        "Preparar Android novo",
        ["Criando e ligando", "Instalando os apps", "Esperando assentar e abrindo"],
        async (passo, t) => {
          await this.#ligar(a);
          passo(1);
          const faltam = await this.#instalar(a);
          passo(2);
          // O cadastro começa no WhatsApp comum. O Business fica pronto para o terceiro chip.
          const primeiro = pacotesDe(a).find((p) => a.apps[p]?.versao);
          const travou = (primeiro ? await this.#abrirApps(a, [primeiro]) : []).filter(
            (p) => !/sem conta|não instalado/.test(p),
          );
          t.aviso =
            [faltam.length ? `Falta instalar: ${faltam.join(", ")}` : null, ...travou]
              .filter(Boolean)
              .join(" · ") || null;
          this.anotar(t.aviso ? "alerta" : "pronto", t.aviso || "Pronto para cadastrar os números.", a.id);
        },
      );
    return a;
  }
  editar(id, dados) {
    this.livre(id);
    const { nome, cor, whats } = dados;
    const a = this.achar(id),
      ficha = R.validarFicha({ nome: nome ?? a.nome, cor: cor ?? a.cor });
    if (this.androids.some((x) => x.id !== id && x.nome.toLowerCase() === ficha.nome.toLowerCase()))
      throw new Recusa("Já existe um Android com esse nome.");
    const perfil = R.perfilAndroid(dados, a);
    const lista =
      perfil.perfil === "android"
        ? []
        : whats !== undefined
          ? R.validarWhats(whats, a.whats)
          : a.whats.length
            ? a.whats
            : R.validarWhats(R.fichasPadrao());
    const apps = { ...a.apps };
    for (const [app, { pacote }] of Object.entries(R.APPS)) {
      const numeros = (ws) =>
        ws
          .filter((w) => w.app === app)
          .map((w) => w.telefone)
          .sort()
          .join(",");
      if (apps[pacote] && numeros(lista) !== numeros(a.whats)) apps[pacote] = { versao: apps[pacote].versao };
    }
    this.#semRepetir(lista, id);
    const antes = { ...a };
    Object.assign(a, ficha, perfil, { whats: lista, apps });
    try {
      this.salvar();
    } catch (e) {
      Object.assign(a, antes);
      throw e;
    }
    return a;
  }
  conferir(id, zapId) {
    this.#catalogoLivre();
    const zap = this.achar(id).whats.find((w) => w.id === zapId);
    if (!zap?.telefone) throw new Recusa("Este número não está mais aqui.");
    const anterior = zap.conferidoEm;
    zap.conferidoEm = agoraIso();
    try {
      this.salvar();
    } catch (e) {
      zap.conferidoEm = anterior;
      throw e;
    }
    this.anotar("conferiu", `${zap.rotulo || "Número"} conferido por você.`, id);
  }
  mudarAjustes(novo) {
    const antes = this.ajustes;
    this.ajustes = R.validarAjustes(novo, this.ajustes);
    try {
      this.salvar();
    } catch (e) {
      this.ajustes = antes;
      throw e;
    }
    this.anotar("ajuste", "Ajustes alterados.");
  }

  async aposentar(id, confirmacao) {
    const a = this.achar(id);
    this.livre(id);
    if (confirmacao !== a.nome) throw new Recusa("Digite o nome do Android exatamente como aparece.");
    if (this.rodada?.ativa) throw new Recusa("Pare a rodada antes de aposentar.");
    this.#movendo = true;
    try {
      if (this.situacao(id) !== "desligado" || (await this.motor.conectados()).has(a.porta))
        throw new Recusa("Desligue este Android antes de aposentar.");
      const original = this.androids;
      const pasta = await this.motor.guardar(id, a);
      this.androids = this.androids.filter((x) => x.id !== id);
      try {
        this.salvar();
      } catch (e) {
        this.androids = original;
        await this.motor.restaurar(pasta, id, a.preparado);
        throw e;
      }
      this.tarefas.delete(id);
      this.situacoes.delete(id);
      this.tamanhos.delete(id);
      this.#telas.delete(id);
      this.#visto.delete(id);
      this.dormindo.delete(id);
      this.#acordados.delete(id);
      this.anotar("aposentou", `${a.nome} foi para a lixeira. Os dados continuam guardados.`, id);
    } finally {
      this.#movendo = false;
    }
  }
  lixeira() {
    if (!existsSync(this.local.lixeira)) return [];
    return readdirSync(this.local.lixeira, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap(({ name: pasta }) => {
        try {
          const f = JSON.parse(readFileSync(path.join(this.local.lixeira, pasta, "ficha.json"), "utf8"));
          if (
            !this.#cadastroValido(f) ||
            !pasta.startsWith(f.id + "_") ||
            !/^\d+$/.test(pasta.slice(f.id.length + 1))
          )
            return [];
          return [
            { pasta, id: f.id, nome: f.nome, cor: f.cor, whats: f.whats.length, em: Number(pasta.split("_")[1]) },
          ];
        } catch {
          return [];
        }
      });
  }
  async restaurar(pasta) {
    this.#catalogoLivre();
    if (this.rodada?.ativa) throw new Recusa("Pare a rodada antes de restaurar.");
    this.#movendo = true;
    try {
      const item = this.lixeira().find((x) => x.pasta === pasta);
      if (!item) throw new Recusa("Este Android não está mais na lixeira.");
      const f = JSON.parse(readFileSync(path.join(this.local.lixeira, pasta, "ficha.json"), "utf8"));
      if (!this.#cadastroValido(f) || f.id !== item.id || this.androids.some((a) => a.id === f.id))
        throw new Recusa("Confira a identidade da ficha na lixeira.");
      this.#semRepetir(f.whats);
      const nomes = new Set(this.androids.map((a) => a.nome.toLowerCase()));
      let nome = f.nome;
      for (let i = 2; nomes.has(nome.toLowerCase()); i++) {
        const sufixo = " (" + i + ")";
        nome = f.nome.slice(0, 24 - sufixo.length) + sufixo;
      }
      const a = { ...f, nome, porta: R.proximaVaga(this.androids, [], this.local.prefixo, this.#ocupadas).porta };
      await this.motor.restaurar(pasta, f.id, f.preparado);
      this.androids.push(a);
      try {
        this.salvar();
      } catch (e) {
        this.androids.pop();
        await this.motor.guardar(a.id, a);
        throw e;
      }
      this.anotar("restaurou", a.nome + " voltou para a garagem.", a.id);
    } finally {
      this.#movendo = false;
    }
  }

  // --- rodadas --------------------------------------------------------------
  abrirTodos(lista = this.androids, origem = "manual") {
    this.#catalogoLivre();
    if (this.rodada?.ativa) throw new Recusa("Já existe uma rodada em andamento.");
    if (!lista.length) throw new Recusa("Crie um Android antes.");
    const r = (this.rodada = {
      ativa: true,
      origem,
      ids: lista.map((a) => a.id),
      feitos: [],
      falhas: {},
      espera: null,
      parar: false,
      inicio: agoraIso(),
    });
    const jaLigados = new Set(lista.filter((a) => this.situacao(a.id) !== "desligado").map((a) => a.id));
    const iniciados = new Set();
    const fechados = lista.filter((a) => !jaLigados.has(a.id));
    const abrir = async (a) => {
      try {
        const t = this.tarefa(
          a.id,
          a.whats.length ? "Abrir WhatsApps" : "Ligar",
          a.whats.length ? ["Ligando o Android", "Abrindo e conferindo a conta"] : ["Ligando o Android"],
          async (passo, t) => {
            if (await this.#ligar(a)) iniciados.add(a.id);
            passo(1);
            if (!a.whats.length) return;
            // A primeira partida também pode acontecer em uma rodada.
            if (iniciados.has(a.id)) await this.#instalar(a);
            const p = await this.#abrirApps(a);
            if (p.length) t.aviso = p.join(" · ");
          },
        );
        await t.fim;
        if (t.erro || t.aviso) r.falhas[a.id] = t.erro ?? t.aviso;
      } catch (e) {
        r.falhas[a.id] = e instanceof Recusa ? e.message : "Falha na abertura.";
      }
      r.feitos.push(a.id);
    };
    r.fim = (async () => {
      for (const a of lista.filter((x) => jaLigados.has(x.id))) if (!r.parar) await abrir(a);
      const { ramLivreMb } = await this.motor.maquina();
      const abertos = this.androids.filter((a) => this.situacao(a.id) !== "desligado").length;
      const { grupos, semVaga } = R.planejarGrupos(
        fechados,
        this.ajustes.maximoAbertos - abertos,
        ramLivreMb - this.ajustes.ramReservadaMb,
        (a) => R.recursos(a, this.ajustes, this.local).custoMb,
      );
      for (const a of semVaga) r.falhas[a.id] = "Sem vaga ou memória para ligar agora.";
      const ficam = origem !== "rodízio" && grupos.length === 1;
      for (const grupo of grupos) {
        if (r.parar) break;
        for (const a of grupo) if (!r.parar) await abrir(a);
        const desligar = grupo.filter((a) => iniciados.has(a.id) && this.situacao(a.id) === "ligado");
        if (ficam || !desligar.length) continue;
        r.espera = new Date(Date.now() + this.ajustes.minutosAbertos * this.espera).toISOString();
        while (!r.parar && Date.now() < Date.parse(r.espera)) await esperar(Math.min(1000, this.ritmo));
        r.espera = null;
        for (const a of desligar)
          if (this.situacao(a.id) === "ligado")
            try {
              const tarefa = await this.desligar(a.id).fim;
              if (tarefa.erro) r.falhas[a.id] = tarefa.erro;
            } catch {
              r.falhas[a.id] = "Não foi possível desligar.";
            }
      }
    })()
      .catch((e) => {
        console.error("Falha na rodada", e.code ?? e.name);
        for (const id of r.ids) if (!r.feitos.includes(id)) r.falhas[id] = "Rodada interrompida.";
      })
      .finally(() => {
        r.ativa = false;
        const falhas = Object.keys(r.falhas).length;
        this.anotar(
          falhas ? "alerta" : "rodada",
          `${{ manual: "Rodada", partida: "Partida do Windows" }[origem] ?? "Rodízio"}: ${r.feitos.length} de ${r.ids.length} Androids processados${falhas ? `, ${falhas} com aviso` : ""}.`,
        );
      });
    return r;
  }
  // Chamada uma vez por entrada no Windows. Reiniciar só o painel não passa por aqui.
  partida() {
    return this.ajustes.ligarComWindows && this.androids.length && !this.rodada?.ativa
      ? this.abrirTodos(this.androids, "partida")
      : null;
  }
  pararRodada() {
    if (!this.rodada?.ativa) throw new Recusa("Não há rodada em andamento.");
    this.rodada.parar = true;
  }
  desligarTodos() {
    if (this.rodada?.ativa) throw new Recusa("Pare a rodada antes de desligar tudo.");
    const ligados = this.androids.filter(
      (a) => this.situacao(a.id) === "ligado" && !this.tarefas.get(a.id)?.ativa,
    );
    if (!ligados.length) throw new Recusa("Não há Android ligado.");
    ligados.forEach((a) => this.desligar(a.id));
  }
  rodizio(agora = Date.now()) {
    if (
      !this.ajustes.rodizio.ativo ||
      this.rodada?.ativa ||
      !R.dentroDoHorario(this.ajustes.rodizio, agora, this.local.fuso)
    )
      return null;
    const lista = R.vencidos(this.androids, this.ajustes, agora).filter((a) => !this.tarefas.get(a.id)?.ativa);
    return lista.length ? this.abrirTodos(lista, "rodízio") : null;
  }

  // --- tela -----------------------------------------------------------------
  // Vários navegadores olhando o mesmo Android dividem uma única captura.
  // A miniatura não acende a tela: mostra a última imagem de quem está em repouso.
  async tela(id, miniatura = false) {
    const a = this.#ligado(id);
    if (miniatura && this.dormindo.has(id) && this.#telas.has(id)) return this.#telas.get(id).promessa;
    if (!miniatura) await this.#acordar(a);
    return this.#capturar(a);
  }
  async #capturar(a) {
    const id = a.id,
      atual = this.#telas.get(id);
    if (atual && (atual.pendente || Date.now() - atual.em < 120)) return atual.promessa;
    const nova = { pendente: true, em: 0 };
    nova.promessa = this.motor
      .tela(a)
      .then((t) => ({ ...t, marca: createHash("sha1").update(t.dados).digest("hex").slice(0, 16) }))
      .finally(() => {
        nova.pendente = false;
        nova.em = Date.now();
      });
    this.#telas.set(id, nova);
    return nova.promessa;
  }
  async transmitir(id, receber, signal) {
    const a = this.#ligado(id);
    const controle = await this.motor.controle?.(a);
    if (!controle || signal.aborted) return false;
    await this.#acordar(a);
    if (signal.aborted) return false;
    let sessao = this.#transmissoes.get(id);
    if (!sessao) {
      const fim = new AbortController(),
        clientes = new Set();
      sessao = { fim, clientes };
      this.#transmissoes.set(id, sessao);
      const atual = sessao;
      atual.tarefa = (async () => {
        try {
          for await (const png of controle.telas(fim.signal)) {
            atual.ultima = png;
            for (const enviar of clientes) enviar(png);
          }
        } finally {
          if (this.#transmissoes.get(id) === atual) this.#transmissoes.delete(id);
        }
      })();
    }
    sessao.clientes.add(receber);
    let sair;
    try {
      if (sessao.ultima) receber(sessao.ultima);
      if (!signal.aborted)
        await Promise.race([
          sessao.tarefa,
          new Promise((r) => {
            sair = r;
            signal.addEventListener("abort", r, { once: true });
          }),
        ]);
    } finally {
      if (sair) signal.removeEventListener("abort", sair);
      sessao.clientes.delete(receber);
      if (!sessao.clientes.size) {
        if (this.#transmissoes.get(id) === sessao) this.#transmissoes.delete(id);
        sessao.fim.abort();
        this.#visto.set(id, Date.now());
      }
    }
    return true;
  }
  async entrada(id, corpo) {
    const dedo = corpo.tipo === "dedo";
    const cmd = dedo ? R.validarDedo(corpo) : R.comandoEntrada(corpo);
    const a = this.#ligado(id);
    await this.#acordar(a);
    const controle = await this.motor.controle?.(a);
    if (!controle) {
      if (dedo) throw new Recusa("Controle nativo indisponível. Reabra a tela.");
      return this.motor.entrada(a, cmd);
    }
    // Nunca repetir por ADB uma ação cujo resultado seja incerto.
    try {
      await controle.entrada(corpo);
    } catch (e) {
      throw e instanceof Recusa ? e : new Recusa("O emulador não confirmou o comando.");
    }
  }

  painel(agora = Date.now()) {
    const androids = this.androids.map((a, i) => {
      const t = this.tarefas.get(a.id);
      const whats = a.whats.map((w) => ({
        ...w,
        pacote: R.APPS[w.app].pacote,
        prazo: R.prazo(a, w, this.ajustes, agora),
      }));
      return {
        ...a,
        recursos: R.recursos(a, this.ajustes, this.local),
        vaga: i + 1,
        whats,
        situacao: this.situacao(a.id),
        repouso: this.dormindo.has(a.id),
        tamanhoGb: this.tamanhos.get(a.id) ?? null,
        proxima: R.proximaAbertura(a, this.ajustes),
        tarefa: t && {
          ativa: t.ativa,
          titulo: t.titulo,
          etapas: t.etapas,
          etapa: t.etapa,
          erro: t.erro,
          aviso: t.aviso,
        },
      };
    });
    const abertos = androids.filter((a) => a.situacao !== "desligado").length,
      ligando = androids.filter((a) => a.situacao === "ligando").length;
    const r = this.rodada;
    return {
      falhaHistorico: !!this.falhaHistorico,
      versao: this.local.versao,
      agora: new Date(agora).toISOString(),
      conexao: this.conexao,
      androids,
      ajustes: this.ajustes,
      maquina: this.maquina,
      cabemMais: this.maquina.ramLivreMb
        ? R.cabemMais(this.ajustes, this.maquina.ramLivreMb, abertos, ligando)
        : 0,
      instaladores: this.instaladores,
      baixando: !!this.baixando,
      lixeira: this.lixeira(),
      historico: this.historico.slice(-120).reverse(),
      rodada: r && {
        ativa: r.ativa,
        origem: r.origem,
        ids: r.ids,
        feitos: r.feitos,
        falhas: r.falhas,
        espera: r.espera,
      },
      opcoes: {
        nucleos: this.local.nucleos ?? 4,
        fuso: this.local.fuso ?? "America/Sao_Paulo",
        reservaDiscoGb: this.local.reservaDiscoGb ?? 8,
        fichasPadrao: R.fichasPadrao(),
        cores: R.CORES,
        carros: R.CARROS,
        apps: R.APPS,
        limiteDias: R.LIMITE_DIAS,
      },
    };
  }
}
