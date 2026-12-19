// Tarjeta "custom:despensa-compra-card": la lista de la compra a pantalla completa para el móvil de la cocina.
// Mismo lenguaje visual que el panel de la Entrada (colores por temporada, Figtree).
//   type: custom:despensa-compra-card
//   entity: todo.lista_de_la_compra
//   voz: {}                                # opcional: el botón grande de hablar, con el micro del propio móvil
//     canal: 01ma23zmn23ptxmcryhba58wwh    # opcional: la canalización de Assist; por defecto, la del «Dictado de la compra»
// El micro solo funciona con HA por https (el navegador no lo da en http salvo localhost).

const TEMAS = {
  normal: { page: "#f3f4f2", card: "#ffffff", ink: "#1c1f1d", muted: "#5b625d", chip: "#f5f6f4", active: "#1c1f1d", activeInk: "#ffffff", line: "#eceeec", good: "#2f8f5b" },
  halloween: { page: "#15111c", card: "#211a2b", ink: "#f4ede2", muted: "#b8adbf", chip: "#2b2338", active: "#f07a1f", activeInk: "#15111c", line: "#30283d", good: "#7fd497" },
  navidad: { page: "#123a2d", card: "#fbf6ee", ink: "#1f2a24", muted: "#58635b", chip: "#f2ebdf", active: "#c8372d", activeInk: "#ffffff", line: "#ece3d4", good: "#2f8f5b" },
  cumple: { page: "#0b1220", card: "#0e1626", ink: "#f1ead8", muted: "#b3bfd2", chip: "#162238", active: "#d4b062", activeInk: "#0b1220", line: "#1f2c44", good: "#5fd8a8" },
  palo: { page: "#f6ece6", card: "#fffaf6", ink: "#3a2a35", muted: "#715968", chip: "#f7e9ee", active: "#d9578a", activeInk: "#ffffff", line: "#f1e3e8", good: "#3f9a6b" },
};

// Las mismas fechas que la Entrada; ?tema=<nombre> lo fuerza para probar.
export function temaPara(ahora = new Date()) {
  const forzado = new URLSearchParams(location.search).get("tema");
  if (forzado && TEMAS[forzado]) return forzado;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", month: "2-digit", day: "2-digit" })
    .formatToParts(ahora).map((x) => [x.type, Number(x.value)]));
  if (p.month === 11 && p.day === 17) return "palo";
  if (p.month === 11 && p.day === 27) return "cumple";
  if (p.month === 10 && p.day >= 28) return "halloween";
  if (p.month === 12 || (p.month === 1 && p.day <= 9)) return "navidad";
  return "normal";
}

// Texto claro sobre fondos oscuros (la cabecera va sobre el color de la página).
const oscuro = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const cuantas = (n) => (n === 0 ? "Nada pendiente" : n === 1 ? "1 cosa" : `${n} cosas`);
// stt.py manda «…» cuando Whisper no oye nada: ni se enseña ni cuenta como hablar.
const silencio = (t) => !String(t ?? "").replace(/[\s.,…]/g, "");
// Lo mismo que no_es_espanol en inventario.py: ruido que Whisper convierte en otro idioma; el asistente no lo apunta.
const raro = (t) => /[^\P{L}a-zñçáéíóúü]/iu.test(t);
const AGENTE = "conversation.dictado_de_la_compra";
const ESPERA = 60000; // ms sin oír nada con sentido tras los que se apaga el micro
const OCIO = 180000; // ms oyendo hablar sin que cambie nada en la lista: es charla, no un dictado; se apaga también
// El micro no se cierra nunca: cada vez que te callas, lo dicho sale a Whisper en paralelo y se sigue escuchando.
// Cortes por pausas, en tramos de 20 ms a 16 kHz. ponytail: detector por energía con suelo de ruido que se adapta;
// lo que no sea voz lo descarta luego el VAD de Whisper («…»). PAUSA son 2 s: una frase entera por trozo, que
// Whisper y Codex entienden mejor que tres cachos.
const TRAMO = 320, PREVIO = 15, PARA_EMPEZAR = 3, PAUSA = 100, MAXIMO = 1500, VOZ_MINIMA = 12;
const WORKLET = URL.createObjectURL(new Blob([`registerProcessor("despensa-mic", class extends AudioWorkletProcessor {
  process(e) { const c = e[0] && e[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } });`], { type: "text/javascript" }));

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap');
  :host { display:block; height:100%; font-family:Figtree,-apple-system,BlinkMacSystemFont,sans-serif }
  * { box-sizing:border-box }
  ha-card { border:0 !important; border-radius:0 !important; box-shadow:none !important; background:var(--page) !important;
    height:var(--alto,100vh); display:grid; grid-template-rows:auto minmax(0,1fr); grid-template-columns:minmax(0,1fr); gap:18px; padding:26px 18px 18px; overflow:hidden }
  .cab { color:var(--cab); padding:0 8px; display:flex; flex-direction:column; gap:10px }
  h1 { margin:0; font-size:40px; font-weight:700; letter-spacing:-.02em; line-height:1.05 }
  .pill { align-self:flex-start; background:var(--active); color:var(--activeInk); border-radius:999px; padding:7px 16px; font-size:18px; font-weight:700 }
  .hoja { background:var(--card); color:var(--ink); border-radius:26px; padding:22px 20px 20px; display:grid;
    grid-template-rows:auto minmax(0,1fr) auto; grid-template-columns:minmax(0,1fr); gap:14px; min-height:0 }
  .nuevo { display:flex; gap:10px }
  .nuevo input { flex:1; min-width:0; font:500 22px Figtree,sans-serif; color:var(--ink); background:var(--chip); border:0; border-radius:14px; padding:14px 16px; outline:none }
  .nuevo input::placeholder { color:var(--muted) }
  .nuevo button { border:0; border-radius:14px; background:var(--chip); color:var(--ink); font:700 28px Figtree,sans-serif; width:58px }
  .lista { overflow-y:auto; overscroll-behavior:contain; margin:0 -4px; padding:0 4px }
  .etq { font-size:14px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); margin:4px 0 2px;
    display:flex; justify-content:space-between; align-items:center }
  .todas { border:0; border-radius:999px; background:var(--chip); color:var(--ink); padding:10px 16px;
    font:700 16px Figtree,sans-serif; letter-spacing:0; text-transform:none; cursor:pointer }
  .fila { display:flex; align-items:center; gap:16px; width:100%; padding:16px 2px; border:0; border-bottom:1px solid var(--line);
    background:none; color:inherit; font:600 27px/1.2 Figtree,sans-serif; text-align:left; cursor:pointer }
  .fila:last-child { border-bottom:0 }
  .fila.nueva { animation:nueva 2.5s ease-out }
  @keyframes nueva { 0%, 40% { background:color-mix(in srgb, var(--good) 22%, transparent) } 100% { background:none } }
  .bola { flex:none; width:30px; height:30px; border-radius:50%; border:2.5px solid var(--muted); transition:all .15s }
  .fila.hecha { color:var(--muted); text-decoration:line-through }
  .fila.hecha .bola { background:var(--good); border-color:var(--good) }
  .vacio { color:var(--muted); font-size:22px; padding:28px 2px }
  .voz { width:100%; border:0; border-radius:999px; min-height:96px; background:var(--active); color:var(--activeInk);
    display:flex; align-items:center; justify-content:center; gap:14px; font:700 26px Figtree,sans-serif; cursor:pointer }
  .voz svg { width:40px; height:40px; fill:currentColor }
  /* Escuchando: verde (ningún tema lo usa en reposo) con halo que late. */
  .voz { transition:background .2s, color .2s }
  .voz.escucha { background:var(--good); color:#fff; animation:halo 1.2s ease-out infinite }
  .voz span { display:flex; flex-direction:column; align-items:center; line-height:1.1 }
  .voz small { font-size:16px; font-weight:600; opacity:.85; margin-top:4px }
  .voz small:empty { display:none }
  @keyframes halo { 0% { box-shadow:0 0 0 0 rgba(47,143,91,.55) } 100% { box-shadow:0 0 0 14px rgba(47,143,91,0) } }
  .oido { text-align:center; color:var(--muted); font-size:18px; line-height:1.3; margin-top:10px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }
  .oido:empty { display:none }
  .aviso { position:fixed; left:18px; right:18px; bottom:24px; background:var(--ink); color:var(--card); border-radius:16px;
    padding:14px 18px; display:flex; justify-content:space-between; align-items:center; font-size:20px; gap:12px }
  .aviso button { border:0; background:none; color:inherit; font:700 20px Figtree,sans-serif; text-decoration:underline }
  .error { color:#d23c3c; font-size:16px }
`;

const MIC = `<svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>`;

class DespensaCompraCard extends HTMLElement {
  setConfig(config) {
    if (!config.entity?.startsWith("todo.")) throw new Error("Falta entity: todo.<lista>");
    this._cfg = config;
  }

  set hass(hass) {
    const primera = !this._hass;
    this._hass = hass;
    if (primera) {
      this.attachShadow({ mode: "open" });
      this._montar();
      this._suscribir();
    }
    this._pintarVoz();
    this._ajustarAlto(); // en frío HA coloca la vista después del primer pintado
  }

  connectedCallback() {
    if (this._hass && !this._baja) this._suscribir();
    addEventListener("resize", (this._ajustar ||= () => this._ajustarAlto()));
  }

  // A pantalla completa: HA deja arriba el hueco de la cabecera aunque el kiosko la oculte; la tarjeta lo tapa.
  _ajustarAlto() {
    const hueco = this.getBoundingClientRect().top - (parseFloat(this.style.marginTop) || 0);
    this.style.marginTop = `${-Math.max(hueco, 0)}px`;
    this.style.setProperty("--alto", `${innerHeight}px`);
  }

  disconnectedCallback() {
    this._parar(true);
    this._baja?.then((f) => f()).catch(() => {});
    this._baja = null;
    removeEventListener("resize", this._ajustar);
  }

  _montar() {
    const t = TEMAS[temaPara()];
    const vars = Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(";") + `;--cab:${oscuro(t.page) ? "#ffffff" : t.ink}`;
    const voz = !!this._cfg.voz;
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <ha-card style="${vars}">
        <div class="cab"><h1>Lista de la compra</h1><div class="pill">…</div></div>
        <div class="hoja">
          <form class="nuevo"><input enterkeyhint="done" autocomplete="off" placeholder="Añadir algo…"><button aria-label="Añadir">+</button></form>
          <div class="lista"><div class="vacio">Cargando…</div></div>
          <div>${voz ? `<button class="voz">${MIC}<span><b>Toca y habla</b><small></small></span></button><div class="oido"></div>` : ""}<div class="error" hidden></div></div>
        </div>
      </ha-card>`;
    const r = this.shadowRoot;
    r.querySelector(".lista").addEventListener("click", (e) => {
      if (e.target.closest(".todas")) return this._marcarTodo();
      const f = e.target.closest(".fila");
      if (f && !f.classList.contains("hecha")) this._marcar(f);
    });
    r.querySelector(".nuevo").addEventListener("submit", (e) => { e.preventDefault(); this._anadir(); });
    requestAnimationFrame(() => this._ajustarAlto());
    // Primer toque: abre el micro. Segundo: lo cierra y le dice «ya está» a Despensa.
    r.querySelector(".voz")?.addEventListener("click", () => (this._mic ? this._parar(true) : this._escuchar()));
    document.addEventListener("visibilitychange", () => document.hidden && this._mic && this._parar(true));
  }

  _suscribir() {
    this._baja = this._hass.connection.subscribeMessage((ev) => { this._items = ev.items; this._pintarLista(); },
      { type: "todo/item/subscribe", entity_id: this._cfg.entity });
    this._baja.catch((e) => this._error(`No se pudo leer la lista: ${e?.message || e}`));
  }

  _pintarLista() {
    const pend = (this._items || []).filter((i) => i.status === "needs_action");
    // Lo que acaba de entrar (no en la primera carga): se baja hasta ello y se resalta un momento.
    const nuevas = this._conocidas ? pend.filter((i) => !this._conocidas.has(i.uid)).map((i) => i.uid) : [];
    this._conocidas = new Set((this._items || []).map((i) => i.uid));
    this.shadowRoot.querySelector(".pill").textContent = cuantas(pend.length);
    const lista = this.shadowRoot.querySelector(".lista");
    lista.innerHTML = pend.length
      ? `<div class="etq"><span>Pendiente</span>${pend.length > 1 ? `<button class="todas">✓ Marcar todo</button>` : ""}</div>` + pend.map((i) =>
          `<button class="fila" data-uid="${esc(i.uid)}"><span class="bola"></span><span>${esc(i.summary)}</span></button>`).join("")
      : `<div class="vacio">No falta nada. Toca abajo y dime qué apuntar.</div>`;
    const filas = [...lista.querySelectorAll(".fila")].filter((f) => nuevas.includes(f.dataset.uid));
    if (nuevas.length) this._util = Date.now();
    filas.forEach((f) => f.classList.add("nueva"));
    filas.at(-1)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  _pintarVoz() {
    const b = this.shadowRoot?.querySelector(".voz");
    if (!b) return;
    const m = this._mic, vuelo = this._enVuelo ? "pensando…" : "";
    b.classList.toggle("escucha", !!m);
    b.querySelector("b").textContent = !m ? "Toca y habla" : m.seg ? "Te oigo…" : "Te escucho";
    b.querySelector("small").textContent = m ? [vuelo, "toca para acabar"].filter(Boolean).join(" · ") : vuelo;
    // Lo último que oyó (y lo que contestó, si algo) durante un minuto; si no, cómo se termina.
    const reciente = this._linea && Date.now() - this._lineaEn < 60000;
    this.shadowRoot.querySelector(".oido").textContent = reciente ? this._linea : "Dilo con calma; para acabar, «ya está»";
    clearTimeout(this._tOido);
    if (reciente) this._tOido = setTimeout(() => this._pintarVoz(), 61000);
  }

  async _escuchar() {
    if (this._abriendo) return;
    this._abriendo = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("abre HA por https para usar el micro");
      const stream = await navigator.mediaDevices.getUserMedia(
        { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule(WORKLET);
      const nodo = new AudioWorkletNode(ctx, "despensa-mic");
      ctx.createMediaStreamSource(stream).connect(nodo);
      const m = (this._mic = { stream, ctx, resto: new Float32Array(0), suelo: 0.01, previo: [], racha: 0, seg: null, voz: 0, calla: 0 });
      this._cid = null;
      this._visto = this._util = Date.now();
      nodo.port.onmessage = ({ data }) => {
        if (this._mic !== m) return;
        const todo = new Float32Array(m.resto.length + data.length);
        todo.set(m.resto); todo.set(data, m.resto.length);
        let i = 0;
        for (; i + TRAMO <= todo.length; i += TRAMO) this._tramo(todo.slice(i, i + TRAMO));
        m.resto = todo.slice(i);
      };
      m.reloj = setInterval(() => (Date.now() - this._visto > ESPERA || Date.now() - this._util > OCIO) && this._parar(true), 1000);
    } catch (e) {
      this._error(`No puedo usar el micro: ${e?.message || e}`);
    } finally {
      this._abriendo = false;
      this._pintarVoz();
    }
  }

  // Un tramo de 20 ms: arranca un trozo al notar voz (con 300 ms de antes) y lo manda tras PAUSA de silencio.
  _tramo(f) {
    const m = this._mic;
    let s = 0;
    for (const x of f) s += x * x;
    const rms = Math.sqrt(s / f.length), habla = rms > Math.max(m.suelo * 3, 0.01);
    if (!m.seg) {
      m.suelo += (rms - m.suelo) * (habla ? 0.002 : 0.05);
      m.previo.push(f);
      if (m.previo.length > PREVIO) m.previo.shift();
      m.racha = habla ? m.racha + 1 : 0;
      if (m.racha >= PARA_EMPEZAR) {
        Object.assign(m, { seg: m.previo, previo: [], voz: m.racha, calla: 0 });
        this._pintarVoz();
      }
      return;
    }
    m.seg.push(f);
    if (habla) { m.voz++; m.calla = 0; } else m.calla++;
    if (m.calla >= PAUSA || m.seg.length >= MAXIMO) this._soltar();
  }

  _soltar() {
    const m = this._mic, seg = m.seg, voz = m.voz;
    Object.assign(m, { seg: null, racha: 0 });
    if (voz >= VOZ_MINIMA) this._enviar(seg);
    this._pintarVoz();
  }

  async _canal() {
    if (this._canalId === undefined) this._canalId = this._cfg.voz.canal ||
      (await this._hass.connection.sendMessagePromise({ type: "assist_pipeline/pipeline/list" }))
        .pipelines.find((p) => p.conversation_engine === AGENTE)?.id;
    return this._canalId;
  }

  // Un trozo a Assist desde STT hasta la intención (sin voz de respuesta: el micro sigue abierto y se oiría a sí mismo).
  _enviar(tramos) {
    const pcm = new Int16Array(tramos.length * TRAMO);
    tramos.forEach((f, i) => f.forEach((x, j) => (pcm[i * TRAMO + j] = Math.max(-1, Math.min(1, x)) * 0x7fff)));
    const bytes = new Uint8Array(pcm.buffer);
    this._enVuelo = (this._enVuelo || 0) + 1;
    let quitar, hecho = false, oido = "";
    const fin = () => {
      hecho = true;
      quitar?.()?.catch?.(() => {});
      this._enVuelo--;
      if (!this._enVuelo && this._cerrar) this._cerrarSesion();
      this._pintarVoz();
    };
    this._canal()
      .then((canal) => this._hass.connection.subscribeMessage((ev) => {
        if (ev.type === "run-start") {
          this._cid ||= ev.data.conversation_id;
          const h = ev.data.runner_data.stt_binary_handler_id, ws = this._hass.connection.socket;
          for (let i = 0; i < bytes.length; i += 8192) {
            const t = bytes.subarray(i, i + 8192), b = new Uint8Array(t.length + 1);
            b[0] = h; b.set(t, 1); ws.send(b);
          }
          ws.send(new Uint8Array([h]));
        } else if (ev.type === "stt-end") {
          oido = ev.data.stt_output.text.trim();
          if (!silencio(oido) && !raro(oido)) { this._visto = Date.now(); this._decir(`«${oido}»`); }
        } else if (ev.type === "intent-end") {
          const out = ev.data.intent_output, dice = out.response?.speech?.plain?.speech?.trim();
          if (dice) this._util = Date.now();
          if (dice) this._decir(silencio(oido) || raro(oido) ? dice : `«${oido}» · ${dice}`);
          // «Listo.» o una orden para HA: se acabó el dictado.
          if (dice && !out.continue_conversation && this._mic) this._parar(false);
        } else if (ev.type === "error") console.warn("despensa: Assist", ev.data);
        if (ev.type === "run-end" || ev.type === "error") fin();
      }, { type: "assist_pipeline/run", start_stage: "stt", end_stage: "intent", input: { sample_rate: 16000 },
           pipeline: canal, conversation_id: this._cid }))
      .then((q) => { quitar = q; if (hecho) q(); })
      .catch((e) => { this._error(`No se pudo apuntar: ${e?.message || e}`); if (!hecho) fin(); });
  }

  _decir(t) {
    this._linea = t;
    this._lineaEn = Date.now();
    this._pintarVoz();
  }

  // avisar: además le dice «ya está» a Despensa cuando acaben los trozos que queden por apuntar.
  _parar(avisar) {
    const m = this._mic;
    if (!m) return;
    if (m.seg) this._soltar(); // lo que estabas diciendo al tocar también cuenta
    this._mic = null;
    clearInterval(m.reloj);
    m.stream.getTracks().forEach((t) => t.stop());
    m.ctx.close().catch(() => {});
    this._cerrar = avisar;
    if (avisar && !this._enVuelo) this._cerrarSesion();
    this._pintarVoz();
  }

  _cerrarSesion() {
    this._cerrar = false;
    this._hass.callService("conversation", "process", { text: "ya está", language: "es", agent_id: AGENTE }).catch(() => {});
  }

  async _marcar(fila) {
    fila.classList.add("hecha");
    const uid = fila.dataset.uid;
    const ok = await this._llamar("todo", "update_item", { item: uid, status: "completed" });
    if (ok) this._deshacer(uid, fila.textContent.trim());
    else fila.classList.remove("hecha");
  }

  // Vuelta de la compra: todo tachado de una vez, con el mismo «Deshacer».
  async _marcarTodo() {
    const pend = (this._items || []).filter((i) => i.status === "needs_action").map((i) => i.uid);
    const hechas = [];
    for (const uid of pend) if (await this._llamar("todo", "update_item", { item: uid, status: "completed" })) hechas.push(uid);
    if (hechas.length) this._deshacer(hechas, hechas.length === 1 ? "1 cosa" : `${hechas.length} cosas`);
  }

  // Un toque sin querer en la cocina no debe perder nada: 5 s para deshacer.
  _deshacer(uid, nombre) {
    this.shadowRoot.querySelector(".aviso")?.remove();
    const a = document.createElement("div");
    a.className = "aviso";
    a.innerHTML = `<span>Tachado: ${esc(nombre)}</span><button>Deshacer</button>`;
    a.querySelector("button").onclick = () => {
      a.remove();
      for (const u of [].concat(uid)) this._llamar("todo", "update_item", { item: u, status: "needs_action" });
    };
    this.shadowRoot.querySelector("ha-card").append(a);
    setTimeout(() => a.remove(), 5000);
  }

  async _anadir() {
    const inp = this.shadowRoot.querySelector(".nuevo input");
    const texto = inp.value.trim();
    if (!texto) return;
    if (await this._llamar("todo", "add_item", { item: texto })) inp.value = "";
  }

  async _llamar(dominio, servicio, datos, objetivo = { entity_id: this._cfg.entity }) {
    try {
      await this._hass.callService(dominio, servicio, datos, objetivo);
      return true;
    } catch (e) {
      this._error(String(e?.message || e));
      return false;
    }
  }

  _error(t) {
    const e = this.shadowRoot?.querySelector(".error");
    if (!e) return;
    e.textContent = t;
    e.hidden = false;
    clearTimeout(this._t);
    this._t = setTimeout(() => (e.hidden = true), 6000);
  }

  getCardSize() {
    return 12;
  }
}

if (!customElements.get("despensa-compra-card")) {
  customElements.define("despensa-compra-card", DespensaCompraCard);
  (window.customCards ||= []).push({
    type: "despensa-compra-card",
    name: "Despensa: lista de la compra",
    description: "La lista a pantalla completa, con tachar, añadir y botón de hablar. Para el móvil de la cocina.",
  });
}
