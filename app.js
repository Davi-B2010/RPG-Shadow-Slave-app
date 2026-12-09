import { firebaseConfig, MASTER_NAME } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, get, set, update, remove, onValue, onDisconnect }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ============ Firebase ============ */
const MASTER_PASSWORD = "3,1415";
const configured = !!firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("COLE");
let db = null;
if (configured) {
  try { db = getDatabase(initializeApp(firebaseConfig)); } catch (e) { console.error(e); }
}

/* ============ Utilidades ============ */
const $app = document.getElementById("app");
let subs = [];
const clearSubs = () => { subs.forEach(f => { try { f(); } catch (e) {} }); subs = []; };
function listen(path, cb) {
  const u = onValue(ref(db, path), s => cb(s.val()), err => toast("Erro de conexão: " + err.message));
  subs.push(u);
}
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
function screen(...nodes) { clearSubs(); $app.replaceChildren(...nodes); window.scrollTo(0, 0); updateOfflineBanner(); }
function toast(msg, ok) {
  const t = h("div", { class: "toast" + (ok ? " ok" : "") }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}
const slug = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";
const gp = (o, p) => p.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o);
const sp = (o, p, v) => {
  const ks = p.split("."), last = ks.pop(); let c = o;
  for (const k of ks) { if (c[k] == null || typeof c[k] !== "object") c[k] = {}; c = c[k]; }
  c[last] = v;
};
const arr = v => (Array.isArray(v) ? v.filter(Boolean) : v ? Object.values(v) : []);
const lines = v => String(v || "").split("\n").map(s => s.trim()).filter(Boolean);
const clampN = (n, a, b) => Math.max(a, Math.min(b, n));
const clone = o => JSON.parse(JSON.stringify(o));
const sess = {
  get() { try { return JSON.parse(sessionStorage.getItem("rpg_session")); } catch (e) { return null; } },
  set(o) { try { sessionStorage.setItem("rpg_session", JSON.stringify(o)); } catch (e) {} },
  clear() { try { sessionStorage.removeItem("rpg_session"); } catch (e) {} }
};

// Bônus de atributo: 5 = 0; 4,3 = -1; 2,1 = -2; 6,7 = +1; 8,9 = +2; e assim por diante.
function bonus(n) {
  if (n === "" || n == null) return null;
  n = Number(n); if (!isFinite(n)) return null;
  const x = n - 5;
  return Math.sign(x) * Math.ceil(Math.abs(x) / 2);
}
const fmtBonus = b => (b == null ? "–" : b > 0 ? "+" + b : String(b));

function bar() {
  const fill = h("div", { class: "fill" }), txt = h("span");
  return { el: h("div", { class: "bar" }, fill, txt),
    set(p, t) { fill.style.width = clampN(p, 0, 100) + "%"; txt.textContent = t; } };
}

/* ============ Cache local e modo offline ============ */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem("rpgc_" + k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem("rpgc_" + k, JSON.stringify(v)); } catch (e) {} }
};
let fbUp = true, offTimer = null, offBanner = null;
const isOffline = () => navigator.onLine === false || !fbUp;
function updateOfflineBanner() {
  const off = isOffline();
  if (off && !offBanner) { offBanner = h("div", { class: "offbar" }, "📴 Sem conexão — mostrando dados salvos neste aparelho"); document.body.append(offBanner); }
  else if (!off && offBanner) { offBanner.remove(); offBanner = null; }
}
window.addEventListener("online", updateOfflineBanner);
window.addEventListener("offline", updateOfflineBanner);
if (db) {
  onValue(ref(db, ".info/connected"), s => {
    clearTimeout(offTimer);
    if (s.val() === true) { fbUp = true; updateOfflineBanner(); }
    else offTimer = setTimeout(() => { fbUp = false; updateOfflineBanner(); }, 3500);
  }, () => {});
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("tempo esgotado")), ms))]);
const stripBestiary = v => { const o = {}; Object.entries(v || {}).forEach(([k, c]) => { const { image, ...rest } = c || {}; o[k] = rest; }); return o; };
const cacheMaster = { sheets: v => store.set("sheets", v || {}), npcs: v => store.set("npcs", v || {}), bestiary: v => store.set("bestiary", stripBestiary(v)) };
function refreshMasterCache() {
  if (!db || isOffline()) return;
  ["sheets", "npcs", "bestiary"].forEach(p => withTimeout(get(ref(db, p)), 8000).then(s => cacheMaster[p](s.val())).catch(() => {}));
}
// Redesenha uma ficha sem tirar o foco de quem está digitando nas anotações.
function rerender(container, build) {
  const a = document.activeElement;
  const was = !!(a && a.classList && a.classList.contains("notes-ta") && container.contains(a));
  const val = was ? a.value : "", s = was ? a.selectionStart : 0, e = was ? a.selectionEnd : 0;
  container.replaceChildren(build());
  if (was) {
    const n = container.querySelector(".notes-ta");
    if (n) { n.value = val; n.focus(); try { n.setSelectionRange(s, e); } catch (x) {} }
  }
}
const avatar = (thumb, name, size = 26) => (typeof thumb === "string" && thumb.startsWith("data:image/")
  ? h("img", { class: "avatar", src: thumb, alt: "", style: `width:${size}px;height:${size}px` })
  : h("span", { class: "avatar ph", style: `width:${size}px;height:${size}px;line-height:${size}px` }, String(name || "?")[0].toUpperCase()));

/* ============ Fragmentos de alma por criatura ============ */
// Regra do livro: criatura do mesmo ranque do núcleo dá 1 fragmento por núcleo (a classe define o nº de núcleos);
// cada ranque acima dobra o valor; ranques abaixo não dão nada.
const CR_RANKS = ["Dormant", "Awakened", "Fallen", "Corrupted", "Great", "Cursed", "Unholy"];
const HUMAN_RANKS = ["Dormant", "Awakened", "Ascended", "Transcendent", "Supreme", "Sacred", "Divine"];
const CR_CLASSES = ["Beast", "Monster", "Demon", "Devil", "Tyrant", "Terror", "Titan"];
const RANK_ALIAS = [["dormant", "dormente", "adormecido"], ["awakened", "desperto", "despertado"], ["fallen", "caido"], ["corrupted", "corrompido"],
  ["great", "grande"], ["cursed", "amaldicoado", "maldito"], ["unholy", "profano", "impuro"]];
const CLASS_ALIAS = [["beast", "besta"], ["monster", "monstro"], ["demon", "demonio"], ["devil", "diabo"], ["tyrant", "tirano"], ["terror"], ["titan", "tita"]];
const findIdx = (txt, alias) => { const t = normTxt(txt); for (let i = 0; i < alias.length; i++) if (alias[i].some(a => t.includes(a))) return i; return -1; };
const fragmentsFor = (rankIdx, classIdx, coreIdx = 0) => (rankIdx < 0 || classIdx < 0 || rankIdx < coreIdx ? 0 : (classIdx + 1) * 2 ** (rankIdx - coreIdx));
const creatureFragments = c => { const t = (c.rank || "") + " " + (c.class || ""); return fragmentsFor(findIdx(t, RANK_ALIAS), findIdx(t, CLASS_ALIAS)); };

/* ============ Caixa de mensagens (notificações e segredos do mestre) ============ */
let inboxUnsub = null, inboxData = {}, inboxSeen = new Set(), inboxReady = false, inboxKey = null, inboxHook = null;
const lastRead = k => Number(store.get("read_" + k)) || 0;
function sysNotify(title, body, tag) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const opts = { body, icon: "icon-192.png", badge: "icon-192.png", tag, vibrate: [200, 100, 200] };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(r => { if (r) r.showNotification(title, opts); else new Notification(title, opts); }).catch(() => {});
    } else new Notification(title, opts);
  } catch (e) {}
}
function showMessage(m, id) {
  const secret = m.kind === "secret", title = secret ? "🔒 Segredo do mestre" : "🔔 Mensagem do mestre";
  const el = h("div", { class: "overlay show msgov" }, h("div", { class: "modal" },
    h("div", { class: "mhead" }, h("b", {}, m.title ? `${title}: ${m.title}` : title), h("button", { class: "x", "aria-label": "Fechar", onclick: () => el.remove() }, "×")),
    h("div", { class: "mbody" }, m.text && h("div", { class: "pre", style: "margin-bottom:10px" }, m.text),
      typeof m.image === "string" && m.image.startsWith("data:image/") && h("img", { class: "showimg", src: m.image, alt: "" }))));
  document.body.append(el);
}
function deliverMessage(id, m) {
  const secret = m.kind === "secret";
  store.set("read_" + inboxKey, Math.max(lastRead(inboxKey), Number(m.t) || 0));
  showMessage(m, id);
  toast((secret ? "🔒 Segredo do mestre" : "🔔 Mensagem do mestre") + (m.text ? ": " + String(m.text).slice(0, 80) : ""), true);
  if (document.hidden) sysNotify(secret ? "Segredo do mestre" : "Mensagem do mestre", secret ? "Você recebeu um segredo. Abra o app para ler." : String(m.text || "").slice(0, 200), id);
}
function startInbox(key) {
  if (!db || (inboxUnsub && inboxKey === key)) return;
  stopInbox(); inboxKey = key;
  inboxUnsub = onValue(ref(db, `inbox/${key}`), s => {
    inboxData = s.val() || {};
    const fresh = [];
    for (const [id, m] of Object.entries(inboxData)) {
      if (!inboxSeen.has(id)) { inboxSeen.add(id); if (inboxReady || (Number(m.t) || 0) > lastRead(key)) fresh.push([id, m]); }
    }
    inboxReady = true;
    fresh.sort((a, b) => (Number(a[1].t) || 0) - (Number(b[1].t) || 0)).forEach(([id, m]) => deliverMessage(id, m));
    if (inboxHook) inboxHook();
  }, () => {});
}
function stopInbox() { if (inboxUnsub) inboxUnsub(); inboxUnsub = null; inboxData = {}; inboxSeen.clear(); inboxReady = false; inboxKey = null; }
function inboxList(key, onChange) {
  const ids = Object.keys(inboxData).sort((a, b) => (Number(inboxData[b].t) || 0) - (Number(inboxData[a].t) || 0));
  if (!ids.length) return h("div", { class: "muted" }, "Nenhuma mensagem.");
  return h("div", {}, ids.map(id => {
    const m = inboxData[id];
    return h("div", { class: "li" },
      h("div", { class: "muted" }, (m.kind === "secret" ? "🔒 Segredo" : "🔔 Mensagem") + " · " + new Date(Number(m.t) || 0).toLocaleString("pt-BR")),
      m.title && h("b", {}, m.title), m.text && h("div", { class: "pre" }, m.text),
      typeof m.image === "string" && m.image.startsWith("data:image/") && h("img", { class: "cimg", src: m.image, alt: "" }),
      h("button", { type: "button", class: "btn small danger", onclick: () => remove(ref(db, `inbox/${key}/${id}`)).then(() => onChange && onChange()).catch(() => {}) }, "Apagar"));
  }));
}
function inboxScreen() {
  const box = h("div");
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Mensagens do mestre"), box,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => playerMenu(me.name) }, "← Voltar"))));
  const draw = () => box.replaceChildren(inboxList(me.key, draw));
  inboxHook = draw; subs.push(() => { inboxHook = null; }); draw();
}

/* ============ Esquema da ficha ============ */
const ATTRS = [["forca", "Força"], ["inteligencia", "Inteligência"], ["sabedoria", "Sabedoria"], ["carisma", "Carisma"],
  ["furtividade", "Furtividade"], ["resistencia", "Resistência"], ["agilidade", "Agilidade"]];
const SKILLS = [["acrobaticas", "Acrobáticas"], ["atleticas", "Atléticas"], ["historicas", "Históricas"], ["intimidacao", "Intimidação"],
  ["investigacao", "Investigação"], ["medicinais", "Medicinais"], ["natureza", "Natureza"], ["percepcao", "Percepção"],
  ["performance", "Performance"], ["persuasao", "Persuasão"], ["sobrevivencia", "Sobrevivência"], ["passiveWisdom", "Passive wisdom"]];

const SCHEMA = [
  { title: "Informações", cols: true, fields: [
    { k: "portrait", l: "Retrato do personagem", t: "portrait", wide: true, hideView: true },
    { k: "playerName", l: "Nome do Player", hideView: true },
    { k: "name", l: "Nome do personagem", hideView: true },
    { k: "gender", l: "Gênero", t: "gender" },
    { k: "age", l: "Idade", t: "number" },
    { k: "height", l: "Altura (m)", t: "number", step: "0.01" },
    { k: "weight", l: "Peso (kg)", t: "number" },
    { k: "eyes", l: "Olhos" }, { k: "skin", l: "Pele" }, { k: "hair", l: "Cabelo" },
    { k: "hpTotal", l: "HP total", t: "number", hideView: true },
    { k: "hpCurrent", l: "HP atual", t: "hp" },
    { k: "sanity", l: "Sanidade (0 a 100)", t: "sanity" },
    { k: "essenceTotal", l: "Essência máxima", t: "number", hideView: true },
    { k: "essenceCurrent", l: "Essência atual", t: "hp", tot: "essenceTotal" },
    { k: "motivation", l: "Motivação" }, { k: "socialClass", l: "Classe social" },
    { k: "personality", l: "Personalidade", t: "area", wide: true },
    { k: "lore", l: "Lore", t: "area", wide: true, rows: 8 }
  ] },
  { title: "Atributos", cols: true, fields: ATTRS.map(([k, l]) => ({ k: "attrs." + k, l, t: "attr" })) },
  { title: "Atributos secundários", cols: true, fields: SKILLS.map(([k, l]) => ({ k: "skills." + k, l, t: "number" })) },
  { title: "Equipamentos e proficiências", fields: [
    { k: "equipment", l: "Equipamentos (um item por linha)", t: "area" },
    { k: "proficiencies", l: "Proficiências (uma por linha, bônus +4)", t: "prof" }
  ] },
  { title: "Aspecto", fields: [
    { k: "aspect.trueName", l: "Nome verdadeiro" },
    { k: "aspect.rank", l: "Ranque" },
    { k: "aspect.class", l: "Classe" },
    { k: "aspect.soul", l: "Fragmentos de alma", t: "soul" },
    { k: "aspect.main", l: "Aspecto", t: "namedesc" },
    { k: "aspect.aspectRank", l: "Ranque do Aspecto" },
    { k: "aspect.abilities", l: "Habilidades de Aspecto", t: "list" },
    { k: "aspect.innate", l: "Habilidade inata", t: "namedesc" },
    { k: "aspect.legacy", l: "Legado de aspecto", t: "list" },
    { k: "aspect.flaw", l: "Defeito", t: "namedesc" }
  ] },
  { title: "Memórias e Ecos", fields: [
    { k: "memories", l: "Memórias", t: "list" },
    { k: "echoes", l: "Ecos", t: "list" }
  ] },
  { title: "Anotações do jogador", noView: true, fields: [
    { k: "notes", l: "Anotações (o jogador escreve na ficha dele; o mestre pode ler e alterar)", t: "area", rows: 8 }
  ] }
];

function emptySheet(kind) {
  return { kind, playerName: "", name: "", gender: "", age: "", height: "", weight: "", eyes: "", skin: "", hair: "",
    hpTotal: "", hpCurrent: "", sanity: 100, essenceTotal: "", essenceCurrent: "", personality: "", lore: "", motivation: "", socialClass: "",
    attrs: {}, skills: {}, equipment: "", proficiencies: "",
    aspect: { trueName: "", rank: "", class: "", soul: 0, main: { name: "", desc: "" }, aspectRank: "",
      abilities: [], innate: { name: "", desc: "" }, legacy: [], flaw: { name: "", desc: "" } },
    memories: [], echoes: [], portrait: "", portraitThumb: "", notes: "" };
}

/* ============ Formulário de ficha ============ */
function listEditor(d, path, hooks) {
  const box = h("div");
  const draw = () => {
    const items = arr(gp(d, path)); sp(d, path, items);
    box.replaceChildren(
      ...items.map((it, i) => h("div", { class: "li" },
        h("input", { type: "text", placeholder: "Nome", value: it.name || "", oninput: e => { it.name = e.target.value; } }),
        h("textarea", { placeholder: "Descrição", rows: "3", oninput: e => { it.desc = e.target.value; } }, it.desc || ""),
        h("button", { type: "button", class: "btn small danger", onclick: () => { items.splice(i, 1); draw(); } }, "Remover"))),
      h("button", { type: "button", class: "btn small", onclick: () => { items.push({ name: "", desc: "" }); draw(); } }, "+ Adicionar"));
  };
  draw();
  return box;
}

function formField(f, d, hooks) {
  const val = gp(d, f.k);
  const on = e => { sp(d, f.k, e.target.value); hooks.forEach(fn => fn()); };
  switch (f.t) {
    case "gender":
      return h("div", { class: "radios" }, ["Homem", "Mulher"].map(g => h("label", {},
        h("input", { type: "radio", name: "gender", value: g, checked: val === g, onchange: () => sp(d, f.k, g) }), g)));
    case "area": case "prof":
      return h("textarea", { rows: String(f.rows || 5), oninput: on }, val || "");
    case "number":
      return h("input", { type: "number", step: f.step || "any", value: val ?? "", oninput: on });
    case "hp": {
      const b = bar();
      const tk = f.tot || "hpTotal";
      const upd = () => { const t = Number(d[tk]) || 0, c = Number(gp(d, f.k)) || 0; b.set(t ? c / t * 100 : 0, `${c} / ${t}`); };
      hooks.push(upd); upd();
      return h("div", {}, h("input", { type: "number", step: "any", value: val ?? "", oninput: on }), b.el);
    }
    case "sanity": {
      if (val === undefined || val === null || val === "") sp(d, f.k, 100);
      const b = bar();
      const upd = () => { const n = clampN(Number(gp(d, f.k)) || 0, 0, 100); b.set(n, `${n} / 100`); };
      hooks.push(upd); upd();
      return h("div", {}, h("input", { type: "number", min: "0", max: "100", step: "1", value: gp(d, f.k), oninput: on }), b.el);
    }
    case "attr": {
      const box = h("div", { class: "bonusbox" });
      const upd = () => { box.textContent = fmtBonus(bonus(gp(d, f.k))); };
      hooks.push(upd); upd();
      return h("div", { class: "attrrow" }, h("input", { type: "number", step: "any", value: val ?? "", oninput: on }), box);
    }
    case "soul": {
      const b = bar(), amt = h("input", { type: "number", min: "0", placeholder: "Quantidade" });
      const upd = () => { const v = clampN(Number(gp(d, f.k)) || 0, 0, 1000); sp(d, f.k, v); b.set(v / 10, `${v} / 1000`); };
      const add = s => () => { const n = Number(amt.value); if (!n) return; sp(d, f.k, (Number(gp(d, f.k)) || 0) + s * n); amt.value = ""; upd(); };
      upd();
      return h("div", {}, b.el, h("div", { class: "row" }, amt,
        h("button", { type: "button", class: "btn small", onclick: add(1) }, "+ Adicionar"),
        h("button", { type: "button", class: "btn small", onclick: add(-1) }, "− Remover")));
    }
    case "namedesc": {
      const o = gp(d, f.k) || {}; sp(d, f.k, o);
      return h("div", { class: "li" },
        h("input", { type: "text", placeholder: "Nome", value: o.name || "", oninput: e => { o.name = e.target.value; } }),
        h("textarea", { rows: "3", placeholder: "Descrição", oninput: e => { o.desc = e.target.value; } }, o.desc || ""));
    }
    case "portrait": {
      const prev = h("img", { class: "cimg" + (okImg(val) ? "" : " hidden"), src: okImg(val) ? val : null, alt: "" });
      const pick = h("input", { type: "file", accept: "image/*", onchange: async e => {
        const fl = e.target.files[0]; if (!fl) return;
        try {
          const big = await fileToDataUrl(fl, 360, 110000), thumb = await fileToDataUrl(fl, 96, 14000);
          d.portrait = big; d.portraitThumb = thumb; prev.setAttribute("src", big); prev.classList.remove("hidden");
        } catch (er) { toast("Imagem inválida."); }
      } });
      const rm = h("button", { type: "button", class: "btn small", style: "margin-top:8px", onclick: () => { d.portrait = ""; d.portraitThumb = ""; prev.classList.add("hidden"); pick.value = ""; } }, "Remover retrato");
      return h("div", {}, prev, pick, rm);
    }
    case "image": {
      const prev = h("img", { class: "cimg" + (okImg(val) ? "" : " hidden"), src: okImg(val) ? val : null, alt: "" });
      const pick = h("input", { type: "file", accept: "image/*", onchange: async e => {
        const fl = e.target.files[0]; if (!fl) return;
        try { const u = await fileToDataUrl(fl, 600, 300000); sp(d, f.k, u); prev.setAttribute("src", u); prev.classList.remove("hidden"); }
        catch (er) { toast("Imagem inválida."); }
      } });
      return h("div", {}, prev, pick);
    }
    case "list": return listEditor(d, f.k, hooks);
    default:
      return h("input", { type: "text", value: val ?? "", oninput: on });
  }
}

function sheetForm({ kind, initial, oldKey, title, submitLabel, onCancel }) {
  const d = initial ? clone(initial) : emptySheet(kind);
  d.kind = kind;
  const hooks = [];
  const err = h("div", { class: "err" });
  const cards = SCHEMA.map(sec => h("section", { class: "card" }, h("h3", {}, sec.title),
    h("div", { class: sec.cols ? "grid2" : "" }, sec.fields.map(f => {
      const label = f.k === "playerName" && kind === "npc" ? "Nome do Player (deixe vazio para NPC)" : f.l;
      return h("div", { class: "field", style: f.wide ? "grid-column:1/-1" : "" }, h("label", {}, label), formField(f, d, hooks));
    }))));
  const btn = h("button", { type: "button", class: "btn primary", onclick: async () => {
    btn.disabled = true; err.textContent = "";
    try {
      const msg = await saveSheet(d, kind, oldKey);
      if (msg) { err.textContent = msg; btn.disabled = false; return; }
      toast("Ficha salva com sucesso!", true);
      masterMenu();
    } catch (e) { err.textContent = "Erro ao salvar: " + e.message; btn.disabled = false; }
  } }, submitLabel);
  screen(header(), h("div", { class: "page" }, h("h2", {}, title), cards, err,
    h("div", { class: "actions" }, btn, h("button", { type: "button", class: "btn", onclick: onCancel || masterMenu }, "Cancelar"),
      oldKey && h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!confirm(`Excluir a ficha de ${d.name || oldKey}? Isso não pode ser desfeito.`)) return;
        try { await remove(ref(db, `${kind === "npc" ? "npcs" : "sheets"}/${oldKey}`)); toast("Ficha excluída.", true); masterMenu(); }
        catch (e) { err.textContent = "Erro ao excluir: " + e.message; }
      } }, "Excluir ficha"))));
}

async function saveSheet(d, kind, oldKey) {
  const name = String(d.name || "").trim();
  if (!name) return "Informe o nome do personagem.";
  const key = slug(name);
  if (key === slug(MASTER_NAME)) return "Esse nome é reservado para o Mestre.";
  const path = kind === "npc" ? "npcs" : "sheets";
  if (key !== oldKey) {
    const ex = await get(ref(db, `${path}/${key}`));
    if (ex.exists()) return "Já existe uma ficha com esse nome.";
  }
  d.name = name; d.kind = kind;
  await set(ref(db, `${path}/${key}`), clone(d));
  if (oldKey && oldKey !== key) await remove(ref(db, `${path}/${oldKey}`));
  return null;
}

/* ============ Visualização de ficha ============ */
function adjuster(onChange) {
  const amt = h("input", { type: "number", min: "1", value: "1", style: "max-width:90px" });
  const go = sign => () => onChange(sign * (Math.abs(Number(amt.value)) || 1));
  return h("div", { class: "row noprint", style: "margin:4px 0 8px" },
    h("button", { type: "button", class: "btn small", onclick: go(-1) }, "− Reduzir"), amt,
    h("button", { type: "button", class: "btn small", onclick: go(1) }, "+ Aumentar"));
}
function printSheet(d) {
  const root = h("div", { id: "printroot" }, sheetView(d, null, true));
  document.body.append(root); document.body.classList.add("print-mode");
  const done = () => { document.body.classList.remove("print-mode"); root.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 80);
}
function restSheet(d, path, kind) {
  const long = kind === "long";
  const t = Number(d.hpTotal) || 0, c = Number(d.hpCurrent) || 0;
  const s = (d.sanity === undefined || d.sanity === null || d.sanity === "") ? 100 : clampN(Number(d.sanity) || 0, 0, 100);
  const hp = t ? Math.min(t, c + (long ? 70 : 50)) : c + (long ? 70 : 50);
  const san = Math.min(100, Math.round(s + s * (long ? 0.7 : 0.5)));
  update(ref(db, path), { hpCurrent: hp, sanity: san })
    .then(() => toast(`Descanso ${long ? "longo" : "curto"}: vida ${c} → ${hp}, sanidade ${s} → ${san}`, true))
    .catch(e => toast("Erro: " + e.message));
}
function soulMilestone(path, d) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  update(ref(db), { [path + "/aspect/soul"]: 0, ["alerts/" + id]: { name: d.name || "Personagem", t: Date.now() } })
    .then(() => toast("1000 fragmentos de alma! O mestre foi avisado e a barra foi reiniciada.", true))
    .catch(e => toast("Erro: " + e.message));
}
function sheetView(d, path, print, inTable) {
  const root = h("div", { class: "sheet" });
  const tools = !print && h("div", { class: "actions noprint", style: "margin:8px 0 0" },
    path && h("button", { type: "button", class: "btn small", onclick: () => { if (confirm("Descanso curto: +50 de vida e +50% da sanidade atual. Continuar?")) restSheet(d, path, "short"); } }, "Descanso curto"),
    path && h("button", { type: "button", class: "btn small", onclick: () => { if (confirm("Descanso longo: +70 de vida e +70% da sanidade atual. Continuar?")) restSheet(d, path, "long"); } }, "Descanso longo"),
    h("button", { type: "button", class: "btn small", onclick: () => printSheet(d) }, "Salvar em PDF"));
  root.append(h("div", { class: "shead sh" }, okImg(d.portrait) && h("img", { class: "portrait", src: d.portrait, alt: "" }),
    h("div", { class: "shinfo" }, h("h2", {}, d.name || "(sem nome)"),
      h("div", { class: "muted" }, d.kind === "npc" ? "NPC" : "Jogador: " + (d.playerName || "—")), tools)));
  const act = CONDS.filter(c => d.conds && d.conds[c.id]);
  if (inTable) root.append(h("section", { class: "card" }, h("h3", {}, "Condições"),
    act.length ? h("div", { class: "chips" }, act.map(c => {
      const lv = clampN(Math.round(Number(d.conds[c.id])) || 1, 1, 6), dr = d.dur && d.dur[c.id];
      return h("span", { class: "cbtn on" }, swatch(condColor(c, d.conds[c.id])), c.n + (c.ex ? ` (nível ${lv})` : "") + (dr ? ` · ${dr} rod.` : ""));
    })) : h("div", { class: "muted" }, "Nenhuma condição ativa.")));
  const row = (k, v) => h("div", { class: "vrow" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
  for (const sec of SCHEMA) {
    if (sec.noView) continue;
    const box = h("section", { class: "card" }, h("h3", {}, sec.title));
    for (const f of sec.fields) {
      if (f.hideView) continue;
      const v = gp(d, f.k);
      switch (f.t) {
        case "hp": { const tk = f.tot || "hpTotal", t = Number(d[tk]) || 0, c = Number(v) || 0;
          if (f.tot && !t && !c) { box.append(row(f.l, "—")); break; }
          const b = bar(); b.set(t ? c / t * 100 : 0, `${c} / ${t}`);
          box.append(row(f.l, h("div", {}, b.el, path && adjuster(delta => {
            let n = c + delta; n = t ? clampN(n, 0, t) : Math.max(0, n);
            update(ref(db, path), { [f.k]: n }).catch(e => toast("Erro: " + e.message));
          })))); break; }
        case "sanity": { const b = bar(), n = (v === undefined || v === null || v === "") ? 100 : clampN(Number(v) || 0, 0, 100);
          b.set(n, `${n} / 100`);
          box.append(row(f.l, h("div", {}, b.el, path && adjuster(delta => {
            update(ref(db, path), { sanity: clampN(n + delta, 0, 100) }).catch(e => toast("Erro: " + e.message));
          })))); break; }
        case "attr": box.append(row(f.l, h("span", { class: "attr" }, v === undefined || v === "" ? "–" : String(v),
          h("b", { class: "bonus" }, fmtBonus(bonus(v)))))); break;
        case "soul": { const b = bar(), n = clampN(Number(v) || 0, 0, 1000); b.set(n / 10, `${n} / 1000`);
          box.append(row(f.l, h("div", {}, b.el, path && adjuster(delta => {
            const nv = n + delta;
            if (nv >= 1000) soulMilestone(path, d);
            else update(ref(db, path + "/aspect"), { soul: clampN(nv, 0, 1000) }).catch(e => toast("Erro: " + e.message));
          })))); break; }
        case "namedesc": { const o = v || {}; box.append(row(f.l, h("div", {}, h("b", {}, o.name || "—"), h("div", { class: "pre" }, o.desc || "")))); break; }
        case "list": { const items = arr(v);
          box.append(row(f.l, items.length ? items.map(it => h("div", { class: "item" }, h("b", {}, it.name || "—"), h("div", { class: "pre" }, it.desc || ""))) : "—")); break; }
        case "prof": { const l = lines(v); box.append(row(f.l.split(" (")[0], l.length ? l.map(x => h("span", { class: "chip" }, x + " ", h("b", {}, "+4"))) : "—")); break; }
        case "area": box.append(row(f.l.split(" (")[0], h("div", { class: "pre" }, v || "—"))); break;
        default: box.append(row(f.l, v === undefined || v === "" ? "—" : String(v)));
      }
    }
    root.append(box);
  }
  root.append(notesCard(d, path, print));
  return root;
}

/* ============ Anotações do jogador (o mestre também lê e edita) ============ */
function notesCard(d, path, print) {
  const card = h("section", { class: "card" }, h("h3", {}, "Anotações do jogador"));
  if (!path || print) { card.append(h("div", { class: "pre" }, d.notes || "—")); return card; }
  const ta = h("textarea", { class: "notes-ta", rows: "7", placeholder: "Escreva aqui as suas anotações. O mestre também consegue ler e editar." }, d.notes || "");
  const st = h("div", { class: "muted noprint", style: "margin-top:4px" }, "");
  let t = null;
  const save = () => {
    clearTimeout(t); t = null;
    update(ref(db, path), { notes: ta.value }).then(() => { st.textContent = "Salvo ✓"; }).catch(e => { st.textContent = "Erro ao salvar: " + e.message; });
  };
  ta.addEventListener("input", () => { st.textContent = "Salvando…"; clearTimeout(t); t = setTimeout(save, 700); });
  ta.addEventListener("blur", () => { if (t) save(); });
  card.append(ta, st);
  return card;
}

/* ============ Modo offline: leitura de fichas salvas no aparelho ============ */
function offlineMasterMenu() {
  me = { role: "master" };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Painel do Mestre (offline)"),
    h("p", { class: "muted" }, "Sem internet: você pode ler as fichas e o bestiário salvos neste aparelho."),
    h("div", { class: "menu" },
      menuBtn("Olhar fichas (offline)", () => offlineList("sheets")),
      menuBtn("Ver bestiário (offline)", () => offlineList("bestiary")),
      menuBtn("Tentar reconectar", () => { if (isOffline()) toast("Ainda sem conexão."); else masterMenu(); }),
      menuBtn("Sair do modo Mestre", logout))));
}
function offlineList(what) {
  const players = store.get("sheets") || {}, npcs = store.get("npcs") || {}, best = store.get("bestiary") || {};
  const sec = (title, data, open) => [h("h3", { style: "margin:14px 0 8px;color:#ff8a93" }, title),
    Object.keys(data).length ? h("div", { class: "btns" }, Object.keys(data).sort().map(k => h("button", { class: "btn", onclick: () => open(data[k]) }, data[k].name || k)))
      : h("div", { class: "muted" }, "Nada salvo neste aparelho ainda. Abra o app com internet ao menos uma vez.")];
  const view = node => screen(header(), h("div", { class: "page" }, h("div", { class: "actions", style: "margin-bottom:12px" },
    h("button", { class: "btn", onclick: () => offlineList(what) }, "← Voltar")), node));
  screen(header(), h("div", { class: "page" }, h("h2", {}, what === "sheets" ? "Fichas salvas (offline)" : "Bestiário salvo (offline)"),
    ...(what === "sheets" ? [...sec("Jogadores", players, d => view(sheetView(d, null, false, false))), ...sec("NPCs", npcs, d => view(sheetView(d, null, false, false)))]
      : sec("Criaturas", best, d => view(creatureView(d, null)))),
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: offlineMasterMenu }, "← Painel"))));
}
function offlinePlayerMenu(name, sheet) {
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Olá, " + name + " (offline)"),
    h("p", { class: "muted" }, "Sem internet: você pode ler a última versão da sua ficha salva neste aparelho."),
    h("div", { class: "menu" },
      menuBtn("1 · Olhar ficha (offline)", () => screen(header(), h("div", { class: "page" }, h("div", { class: "actions", style: "margin-bottom:12px" },
        h("button", { class: "btn", onclick: () => offlinePlayerMenu(name, sheet) }, "← Voltar")), sheetView(sheet, null, false, false)))),
      menuBtn("Tentar reconectar", () => { if (isOffline()) toast("Ainda sem conexão."); else playerMenu(name); }),
      menuBtn("Sair do modo jogador", logout))));
}

/* ============ Fragmentos de alma (aba do bestiário) ============ */
function fragmentsScreen() {
  let core = 0;
  const tableBox = h("div", { class: "ftabwrap" }), listBox = h("div", { class: "btns" });
  const sel = h("select", { class: "fsel", onchange: e => { core = Number(e.target.value); drawTable(); drawList(); } },
    HUMAN_RANKS.map((r, i) => h("option", { value: String(i) }, `${r} (humano)`)));
  const drawTable = () => {
    const head = h("tr", {}, h("th", {}, "Ranque da criatura"), CR_CLASSES.map((c, i) => h("th", {}, `${c}`, h("div", { class: "muted" }, `${i + 1} núcleo${i ? "s" : ""}`))));
    const rows = CR_RANKS.map((r, ri) => h("tr", {}, h("th", {}, r, h("div", { class: "muted" }, "= " + HUMAN_RANKS[ri])),
      CR_CLASSES.map((c, ci) => { const v = fragmentsFor(ri, ci, core); return h("td", { class: v ? "" : "zero" }, v ? v.toLocaleString("pt-BR") : "—"); })));
    tableBox.replaceChildren(h("table", { class: "ftab" }, h("thead", {}, head), h("tbody", {}, rows)));
  };
  let best = {};
  const drawList = () => {
    const keys = Object.keys(best).sort();
    listBox.replaceChildren(...(keys.length ? keys.map(k => {
      const c = best[k], t = (c.rank || "") + " " + (c.class || ""), ri = findIdx(t, RANK_ALIAS), ci = findIdx(t, CLASS_ALIAS), v = fragmentsFor(ri, ci, core);
      return h("div", { class: "vrow" }, h("div", { class: "k" }, c.name || k), h("div", { class: "v" },
        ri < 0 || ci < 0 ? h("span", { class: "muted" }, "Defina ranque e classe na ficha da criatura") : (v ? `${v.toLocaleString("pt-BR")} fragmentos` : "0 (ranque abaixo do núcleo)"),
        h("span", { class: "muted" }, ri < 0 || ci < 0 ? "" : `  · ${CR_RANKS[ri]} ${CR_CLASSES[ci]}`)));
    }) : [h("div", { class: "muted" }, "Nenhuma criatura no bestiário ainda.")]));
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Fragmentos de alma"),
    h("div", { class: "field" }, h("label", {}, "Ranque do núcleo de quem derrota a criatura"), sel), tableBox,
    h("p", { class: "muted" }, "Regra do livro: a classe define quantos núcleos a criatura tem (Beast 1 … Titan 7). Uma criatura do mesmo ranque do seu núcleo dá 1 fragmento por núcleo, e cada ranque acima dobra o valor. Criaturas de ranque menor não dão nada. Os valores de Cursed e Unholy seguem esse mesmo dobro (não aparecem nos trechos pesquisados)."),
    h("h3", { style: "margin:18px 0 8px;color:#ff8a93" }, "Criaturas do seu bestiário"), listBox,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: bestiaryMenu }, "← Bestiário"))));
  drawTable(); drawList();
  listen("bestiary", v => { best = v || {}; drawList(); });
}

/* ============ Enviar notificação (painel do mestre) ============ */
function notifyCard() {
  const ta = h("textarea", { rows: "3", placeholder: "Digite a mensagem…" }), list = h("div", { class: "chips" }), msg = h("div", { class: "muted", style: "margin-top:6px" });
  let sheets = {}; const picked = new Set();
  const keys = () => Object.keys(sheets).sort((a, b) => String(sheets[a].name).localeCompare(String(sheets[b].name)));
  const draw = () => {
    const all = keys().length > 0 && picked.size === keys().length;
    list.replaceChildren(h("button", { type: "button", class: "cbtn" + (all ? " on" : ""), onclick: () => { if (all) picked.clear(); else keys().forEach(k => picked.add(k)); draw(); } }, "Todos"),
      ...keys().map(k => h("button", { type: "button", class: "cbtn" + (picked.has(k) ? " on" : ""), onclick: () => { if (picked.has(k)) picked.delete(k); else picked.add(k); draw(); } },
        avatar(sheets[k].portraitThumb, sheets[k].name, 18), sheets[k].name || k)));
  };
  const send = async () => {
    const text = ta.value.trim();
    if (!text) { msg.textContent = "Digite a mensagem."; return; }
    if (!picked.size) { msg.textContent = "Escolha pelo menos um jogador."; return; }
    const up = {}, id = "n" + Date.now().toString(36);
    picked.forEach(k => { up[`inbox/${k}/${id}`] = { kind: "notif", text, t: Date.now() }; });
    try { await update(ref(db), up); msg.textContent = `Enviada para ${picked.size} jogador(es).`; ta.value = ""; }
    catch (e) { msg.textContent = "Erro: " + e.message; }
  };
  const el = h("section", { class: "card" }, h("h3", {}, "Enviar Notificação"), ta,
    h("div", { class: "muted", style: "margin:8px 0 4px" }, "Enviar para:"), list,
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: send }, "Enviar")), msg,
    h("div", { class: "muted", style: "margin-top:6px" }, "A mensagem chega ao celular dos jogadores enquanto o app estiver aberto (inclusive em segundo plano). Com o app totalmente fechado ela fica guardada e aparece quando ele for aberto."));
  return { el, start: () => listen("sheets", v => { sheets = v || {}; draw(); }) };
}

/* ============ Avisos do mestre ============ */
let alertsUnsub = null, alertsData = {}, alertsSeen = new Set(), alertsReady = false, alertBox = null;
function startAlerts() {
  if (alertsUnsub || !db) return;
  alertsReady = false;
  alertsUnsub = onValue(ref(db, "alerts"), s => {
    alertsData = s.val() || {};
    Object.keys(alertsData).forEach(id => {
      if (!alertsSeen.has(id)) {
        alertsSeen.add(id);
        if (alertsReady) toast(`⚠ ${alertsData[id].name} chegou a 1000 fragmentos de alma!`, true);
      }
    });
    alertsReady = true; renderAlerts();
  }, () => {});
}
function stopAlerts() { if (alertsUnsub) alertsUnsub(); alertsUnsub = null; alertsData = {}; alertsSeen.clear(); }
function renderAlerts() {
  if (!alertBox) return;
  const ids = Object.keys(alertsData).sort((a, b) => (alertsData[b].t || 0) - (alertsData[a].t || 0));
  alertBox.replaceChildren(...(ids.length ? [h("section", { class: "card" }, h("h3", {}, "Avisos"),
    ids.map(id => h("div", { class: "row", style: "margin-bottom:8px" },
      h("div", { style: "flex:1" }, `⚠ ${alertsData[id].name} chegou a 1000 fragmentos de alma (barra reiniciada). `,
        h("span", { class: "muted" }, new Date(alertsData[id].t || 0).toLocaleString("pt-BR"))),
      h("button", { class: "btn small", onclick: () => remove(ref(db, "alerts/" + id)).catch(() => {}) }, "Dispensar"))))] : []));
}

/* ============ Mestre: menu, backup, bestiário, mesas salvas ============ */
function masterMenu() {
  me = { role: "master" }; sess.set(me); startAlerts(); refreshMasterCache();
  alertBox = h("div"); renderAlerts();
  const nc = notifyCard();
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Painel do Mestre"), nc.el, alertBox, h("div", { class: "menu" },
    menuBtn("1 · Criar ficha de Player", () => sheetForm({ kind: "player", title: "Nova ficha de Player", submitLabel: "Criar ficha" })),
    menuBtn("2 · Criar ficha de NPC", () => sheetForm({ kind: "npc", title: "Nova ficha de NPC", submitLabel: "Criar ficha" })),
    menuBtn("3 · Criar mesa de jogo", createTableScreen),
    menuBtn("4 · Editar fichas", () => sheetPicker("edit")),
    menuBtn("5 · Olhar fichas", () => sheetPicker("view")),
    menuBtn("6 · Bestiário", bestiaryMenu),
    menuBtn("7 · Backup das fichas", backupScreen),
    menuBtn("8 · Sair do modo Mestre", logout))));
  nc.start();
}
function logout() { stopAlerts(); stopInbox(); sess.clear(); loginScreen(); }

function backupScreen() {
  const st = h("div", { class: "muted", style: "margin-top:12px" });
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "hidden" });
  const download = async () => {
    try {
      const [a, b, c] = await Promise.all(["sheets", "npcs", "bestiary"].map(p => get(ref(db, p))));
      const data = { app: "shadow-slave-rpg", versao: 1, data: new Date().toISOString(), sheets: a.val() || {}, npcs: b.val() || {}, bestiary: c.val() || {} };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      const el = h("a", { href: url, download: `backup-shadow-slave-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      st.textContent = `Backup baixado: ${Object.keys(data.sheets).length} fichas de jogador, ${Object.keys(data.npcs).length} NPCs e ${Object.keys(data.bestiary).length} criaturas.`;
    } catch (e) { st.textContent = "Erro ao gerar o backup: " + e.message; }
  };
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.app !== "shadow-slave-rpg") throw new Error("arquivo de backup inválido.");
      const up = {};
      for (const sec of ["sheets", "npcs", "bestiary"]) for (const [k, v] of Object.entries(data[sec] || {})) if (/^[A-Za-z0-9_-]{1,80}$/.test(k)) up[`${sec}/${k}`] = v;
      if (!confirm(`Restaurar ${Object.keys(up).length} itens do backup? Fichas com o mesmo nome serão substituídas.`)) return;
      await update(ref(db), up);
      st.textContent = `Backup restaurado (${Object.keys(up).length} itens).`;
    } catch (e) { st.textContent = "Erro ao restaurar: " + e.message; }
  });
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Backup das fichas"),
    h("p", { class: "muted" }, "Baixe um arquivo com todas as fichas de jogadores, NPCs e o bestiário. Guarde-o em local seguro. Para voltar tudo, use “Restaurar backup”."),
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: download }, "Baixar backup"),
      h("button", { class: "btn", onclick: () => fileIn.click() }, "Restaurar backup"), fileIn,
      h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre")), st));
}

const CREATURE_SCHEMA = [
  { title: "Criatura do Pesadelo", fields: [
    { k: "image", l: "Imagem", t: "image" }, { k: "name", l: "Nome" }, { k: "class", l: "Classe" }, { k: "rank", l: "Ranque" },
    { k: "desc", l: "Descrição", t: "area", rows: 6 },
    { k: "hpTotal", l: "HP total", t: "number" }, { k: "hpCurrent", l: "HP atual", t: "hp" }] },
  { title: "Poderes", fields: [{ k: "powers", l: "Poderes", t: "list" }] }
];
function bestiaryMenu() {
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Bestiário"), h("div", { class: "menu" },
    menuBtn("Adicionar criatura do Pesadelo", () => creatureForm(null, null)),
    menuBtn("Ver bestiário", () => bestiaryPicker("view")),
    menuBtn("Editar bestiário", () => bestiaryPicker("edit")),
    menuBtn("Fragmentos de alma (tabela por ranque e classe)", fragmentsScreen),
    menuBtn("← Painel do Mestre", masterMenu))));
}
function creatureForm(initial, oldKey) {
  const d = initial ? clone(initial) : { image: "", name: "", class: "", rank: "", desc: "", hpTotal: "", hpCurrent: "", powers: [] };
  const hooks = [], err = h("div", { class: "err" });
  const cards = CREATURE_SCHEMA.map(sec => h("section", { class: "card" }, h("h3", {}, sec.title),
    sec.fields.map(f => h("div", { class: "field" }, h("label", {}, f.l), formField(f, d, hooks)))));
  const save = h("button", { type: "button", class: "btn primary", onclick: async () => {
    err.textContent = ""; const name = String(d.name || "").trim();
    if (!name) { err.textContent = "Informe o nome da criatura."; return; }
    const key = slug(name); save.disabled = true;
    try {
      if (key !== oldKey && (await get(ref(db, "bestiary/" + key))).exists()) { err.textContent = "Já existe uma criatura com esse nome."; save.disabled = false; return; }
      d.name = name; await set(ref(db, "bestiary/" + key), clone(d));
      if (oldKey && oldKey !== key) await remove(ref(db, "bestiary/" + oldKey));
      toast("Criatura salva com sucesso!", true); bestiaryMenu();
    } catch (e) { err.textContent = "Erro ao salvar: " + e.message; save.disabled = false; }
  } }, oldKey ? "Salvar alterações" : "Adicionar ao bestiário");
  screen(header(), h("div", { class: "page" }, h("h2", {}, oldKey ? "Editar criatura" : "Nova criatura do Pesadelo"), cards, err,
    h("div", { class: "actions" }, save, h("button", { type: "button", class: "btn", onclick: () => (oldKey ? bestiaryPicker("edit") : bestiaryMenu()) }, "Cancelar"),
      oldKey && h("button", { type: "button", class: "btn danger", onclick: async () => {
        if (!confirm(`Excluir ${d.name} do bestiário? Isso não pode ser desfeito.`)) return;
        try { await remove(ref(db, "bestiary/" + oldKey)); toast("Criatura excluída.", true); bestiaryMenu(); } catch (e) { err.textContent = "Erro: " + e.message; }
      } }, "Excluir criatura"))));
}
function creatureView(d, path) {
  const t = Number(d.hpTotal) || 0, c = Number(d.hpCurrent) || 0, b = bar(); b.set(t ? c / t * 100 : 0, `${c} / ${t}`);
  const row = (k, v) => h("div", { class: "vrow" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
  const powers = arr(d.powers);
  return h("div", { class: "sheet" },
    h("div", { class: "shead" }, h("h2", {}, d.name || "(sem nome)"), h("div", { class: "muted" }, "Criatura do Pesadelo")),
    h("section", { class: "card" },
      okImg(d.image) && h("img", { class: "cimg", src: d.image, alt: d.name || "" }),
      row("Classe", d.class || "—"), row("Ranque", d.rank || "—"),
      row("Fragmentos de alma", creatureFragments(d) ? `${creatureFragments(d).toLocaleString("pt-BR")} (para um núcleo Dormant)` : "—"),
      row("Descrição", h("div", { class: "pre" }, d.desc || "—")),
      row("HP", h("div", {}, b.el, path && adjuster(delta => {
        let n = c + delta; n = t ? clampN(n, 0, t) : Math.max(0, n);
        update(ref(db, path), { hpCurrent: n }).catch(e => toast("Erro: " + e.message));
      })))),
    h("section", { class: "card" }, h("h3", {}, "Poderes"),
      powers.length ? powers.map(it => h("div", { class: "item" }, h("b", {}, it.name || "—"), h("div", { class: "pre" }, it.desc || ""))) : h("div", { class: "muted" }, "Nenhum poder.")));
}
function bestiaryPicker(mode) {
  const box = h("div", { class: "picker" }, "Carregando…");
  const pick = (key, d) => {
    if (mode === "edit") { creatureForm(d, key); return; }
    const path = "bestiary/" + key, view = h("div", {}, creatureView(d, path));
    screen(header(), h("div", { class: "page" }, h("div", { class: "actions", style: "margin-bottom:12px" },
      h("button", { class: "btn", onclick: () => bestiaryPicker("view") }, "← Voltar")), view));
    listen(path, v => { if (v) view.replaceChildren(creatureView(v, path)); });
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, mode === "edit" ? "Editar bestiário" : "Ver bestiário"), box,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: bestiaryMenu }, "← Bestiário"))));
  listen("bestiary", v => {
    cacheMaster.bestiary(v);
    const keys = Object.keys(v || {}).sort();
    box.replaceChildren(keys.length ? h("div", { class: "btns" }, keys.map(k => h("button", { class: "btn", onclick: () => pick(k, v[k]) }, v[k].name || k)))
      : h("div", { class: "muted" }, "Nenhuma criatura ainda."));
  });
}

function createTableScreen() {
  const input = h("input", { type: "text", placeholder: "Nome da mesa", maxlength: "40" });
  const err = h("div", { class: "err" }), saved = h("div", { class: "btns" });
  const startTable = async (key, name, isNew) => {
    const up = { [`tables/${key}/meta/name`]: name, [`tables/${key}/meta/open`]: true, [`tableIndex/${key}`]: { name } };
    if (isNew) up[`tables/${key}/meta/createdAt`] = Date.now();
    await update(ref(db), up);
    tableScreen(key, name, true);
  };
  const btn = h("button", { class: "btn primary", onclick: async () => {
    const name = input.value.trim(); err.textContent = "";
    if (!name) { err.textContent = "Digite o nome da mesa."; return; }
    btn.disabled = true;
    try {
      const key = slug(name), m = await get(ref(db, `tables/${key}/meta`));
      if (m.exists()) {
        if (!confirm("Já existe uma mesa salva com esse nome. Deseja reabri-la?")) { btn.disabled = false; return; }
        await startTable(key, m.val().name || name, false);
      } else await startTable(key, name, true);
    } catch (e) { err.textContent = "Erro: " + e.message; btn.disabled = false; }
  } }, "Criar");
  const del = async (key, name) => {
    if (!confirm(`Excluir a mesa “${name}” com mapas, tokens e desenhos? Isso não pode ser desfeito.`)) return;
    try {
      const snap = await get(ref(db, `tables/${key}/tokens`));
      const up = { [`tables/${key}`]: null, [`tableIndex/${key}`]: null, [`mapsMeta/${key}`]: null, [`mapsData/${key}`]: null, [`shows/${key}`]: null, [`notes/${key}`]: null };
      Object.entries(snap.val() || {}).forEach(([id, t]) => { if (t && t.kind === "player") { const k = id.slice(2); up[`sheets/${k}/conds`] = null; up[`sheets/${k}/dur`] = null; } });
      await update(ref(db), up);
      toast("Mesa excluída.", true);
    } catch (e) { err.textContent = "Erro: " + e.message; }
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Criar mesa de jogo"),
    h("div", { class: "field" }, h("label", {}, "Nome da mesa (os jogadores usarão esse nome para entrar)"), input),
    h("div", { class: "actions" }, btn, h("button", { class: "btn", onclick: masterMenu }, "Cancelar")), err,
    h("h3", { style: "margin:22px 0 10px;color:#ff8a93" }, "Mesas salvas"), saved));
  listen("tableIndex", v => {
    const es = Object.entries(v || {}).sort((a, b) => String(a[1].name).localeCompare(String(b[1].name)));
    saved.replaceChildren(...(es.length ? es.map(([k, t]) => h("div", { class: "row" },
      h("button", { class: "btn", style: "flex:1;text-align:left", onclick: async () => { try { await startTable(k, t.name || k, false); } catch (e) { err.textContent = "Erro: " + e.message; } } }, "▶ " + (t.name || k)),
      h("button", { class: "btn small danger", onclick: () => del(k, t.name || k) }, "Excluir")))
      : [h("div", { class: "muted" }, "Nenhuma mesa salva ainda.")]));
  });
}

/* ============ Telas gerais ============ */
function header() {
  return h("div", { class: "hdr" }, h("img", { src: "icon.svg", alt: "" }), h("span", {}, "RPG: Shadow Slave"));
}
const menuBtn = (label, fn) => h("button", { class: "btn", onclick: fn }, label);
let me = null;

function loginScreen() {
  me = null;
  const input = h("input", { type: "text", placeholder: "Nome do personagem", maxlength: "40", autocomplete: "off", autocapitalize: "words" });
  const err = h("div", { class: "err" });
  const btn = h("button", { class: "btn primary", onclick: enter }, "Entrar");
  async function enter() {
    const name = input.value.trim(); err.textContent = "";
    if (!name) { err.textContent = "Digite o nome do personagem."; return; }
    if (!db) { err.textContent = "Firebase não configurado."; return; }
    if (slug(name) === slug(MASTER_NAME)) { masterPasswordScreen(); return; }
    btn.disabled = true;
    try {
      const s = await withTimeout(get(ref(db, "sheets/" + slug(name))), 6000);
      if (s.exists()) { store.set("sheet_" + slug(name), s.val()); playerMenu(s.val().name || name); }
      else err.textContent = "Nenhuma ficha encontrada com esse nome.";
    } catch (e) {
      const c = store.get("sheet_" + slug(name));
      if (c) offlinePlayerMenu(c.name || name, c);
      else err.textContent = "Sem conexão, e não há ficha salva neste aparelho para esse nome.";
    }
    btn.disabled = false;
  }
  input.addEventListener("keydown", e => { if (e.key === "Enter") enter(); });
  screen(h("div", { class: "login" },
    h("img", { class: "title", src: "title.png", alt: "Shadow Slave" }),
    h("div", { class: "sub" }, "RPG"),
    input, btn, err,
    !db && h("div", { class: "warn" }, "O Firebase ainda não foi configurado. Edite o arquivo firebase-config.js com os dados do seu projeto.")));
}

/* ============ Mestre ============ */
function masterPasswordScreen() {
  const input = h("input", { type: "password", placeholder: "Senha do Mestre", autocomplete: "off" });
  const err = h("div", { class: "err" });
  const go = () => {
    if (input.value.trim() === MASTER_PASSWORD) { if (isOffline()) offlineMasterMenu(); else masterMenu(); return; }
    err.textContent = "Senha incorreta, tente novamente."; input.value = ""; input.focus();
  };
  input.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  screen(h("div", { class: "login" },
    h("img", { class: "title", src: "title.png", alt: "Shadow Slave" }),
    h("div", { class: "sub" }, "MODO MESTRE"),
    input, h("button", { class: "btn primary", onclick: go }, "Entrar"),
    h("button", { class: "btn", onclick: loginScreen }, "Voltar"), err));
  input.focus();
}
function sheetPicker(mode) {
  const box = h("div", { class: "picker" }, h("div", { class: "muted" }, "Carregando…"));
  let players = null, npcs = null;
  const draw = () => {
    if (players === null || npcs === null) return;
    const sec = (title, data, kind) => {
      const keys = Object.keys(data || {}).sort();
      return [h("h3", {}, title), keys.length
        ? h("div", { class: "btns" }, keys.map(k => h("button", { class: "btn withav", onclick: () => pick(kind, k, data[k]) }, avatar(data[k].portraitThumb, data[k].name, 28), data[k].name || k)))
        : h("div", { class: "muted" }, "Nenhuma ficha.")];
    };
    box.replaceChildren(...sec("Jogadores", players, "player"), ...sec("NPCs", npcs, "npc"));
  };
  const pick = (kind, key, data) => {
    if (mode === "edit") {
      sheetForm({ kind, initial: data, oldKey: key, title: "Editar ficha: " + (data.name || key), submitLabel: "Salvar alterações", onCancel: () => sheetPicker("edit") });
    } else {
      const path = (kind === "npc" ? "npcs/" : "sheets/") + key;
      const view = h("div", {}, sheetView(data, path));
      screen(header(), h("div", { class: "page" }, h("div", { class: "actions", style: "margin-bottom:12px" },
        h("button", { class: "btn", onclick: () => sheetPicker("view") }, "← Voltar")), view));
      listen(path, v => { if (v) rerender(view, () => sheetView(v, path)); });
    }
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, mode === "edit" ? "Editar fichas" : "Olhar fichas"), box,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre"))));
  listen("sheets", v => { players = v || {}; cacheMaster.sheets(v); draw(); });
  listen("npcs", v => { npcs = v || {}; cacheMaster.npcs(v); draw(); });
}

/* ============ Jogador ============ */
function playerMenu(name) {
  me = { role: "player", key: slug(name), name }; sess.set(me); startInbox(me.key);
  const notifOn = "Notification" in window && Notification.permission === "granted";
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Olá, " + name), h("div", { class: "menu" },
    menuBtn("1 · Olhar ficha", playerSheet),
    menuBtn("2 · Entrar em uma mesa", joinScreen),
    menuBtn("3 · Mensagens do mestre", inboxScreen),
    menuBtn(notifOn ? "🔔 Notificações do celular ativadas" : "🔔 Ativar notificações do celular", () => {
      if (!("Notification" in window)) { toast("Este navegador não permite notificações. No iPhone, instale o app na Tela de Início."); return; }
      Notification.requestPermission().then(p => { toast(p === "granted" ? "Notificações ativadas." : "Permissão negada.", p === "granted"); playerMenu(me.name); });
    }),
    menuBtn("4 · Sair do modo jogador", logout))));
}
function playerSheet() {
  const box = h("div", {}, "Carregando…");
  screen(header(), h("div", { class: "page" }, h("div", { class: "actions", style: "margin-bottom:12px" },
    h("button", { class: "btn", onclick: () => playerMenu(me.name) }, "← Voltar")), box));
  listen("sheets/" + me.key, v => { if (v) store.set("sheet_" + me.key, v); rerender(box, () => (v ? sheetView(v, "sheets/" + me.key) : document.createTextNode("Ficha não encontrada."))); });
}
function joinScreen() {
  const input = h("input", { type: "text", placeholder: "Nome da mesa", maxlength: "40" });
  const err = h("div", { class: "err" });
  const go = async () => {
    const name = input.value.trim(); err.textContent = "";
    if (!name) { err.textContent = "Digite o nome da mesa."; return; }
    try {
      const key = slug(name), m = await get(ref(db, `tables/${key}/meta`));
      if (!m.exists()) { err.textContent = "Não existe uma mesa com esse nome."; return; }
      if (m.val().open === false) { err.textContent = "Essa mesa está fechada. Peça ao mestre para abri-la."; return; }
      tableScreen(key, m.val().name, false);
    } catch (e) { err.textContent = "Erro de conexão: " + e.message; }
  };
  input.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Entrar em uma mesa"),
    h("div", { class: "field" }, h("label", {}, "Nome da mesa"), input),
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: go }, "Entrar"),
      h("button", { class: "btn", onclick: () => playerMenu(me.name) }, "Voltar")), err));
}

/* ============ Condições ============ */
const CONDS = [
  { id: "agarrado", n: "Agarrado", c: "#C9A66B", d: ["A velocidade da criatura vira 0 e ela não ganha bônus de velocidade.", "Termina se quem agarra ficar incapacitado ou se algum efeito afastar a criatura do alcance dele."] },
  { id: "amedrontado", n: "Amedrontado", c: "#8A2BE2", d: ["Tem desvantagem em testes de atributo e em ataques enquanto enxergar a fonte do medo.", "Não consegue se aproximar voluntariamente da fonte do medo."] },
  { id: "atordoado", n: "Atordoado", c: "#FFE600", d: ["Fica incapacitado, não se move e só fala de forma hesitante.", "Falha automaticamente em testes de resistência de Força e Destreza.", "Ataques contra ele têm vantagem."] },
  { id: "caido", n: "Caído", c: "#E000C8", d: ["Só consegue rastejar, a não ser que se levante, o que gasta metade do movimento.", "Tem desvantagem em ataques.", "Ataques corpo a corpo contra ele (a até 1,5 m) têm vantagem, e ataques à distância têm desvantagem."] },
  { id: "cego", n: "Cego", c: "#000000", d: ["Não enxerga e falha automaticamente em testes que dependem da visão.", "Seus ataques têm desvantagem, e ataques contra ele têm vantagem."] },
  { id: "contido", n: "Contido", c: "#1E50FF", d: ["A velocidade vira 0 e ele não ganha bônus de velocidade.", "Seus ataques têm desvantagem, e ataques contra ele têm vantagem.", "Tem desvantagem em testes de resistência de Destreza."] },
  { id: "encantado", n: "Encantado", c: "#FF8FB8", d: ["Não pode atacar quem o encantou nem alvejá-lo com efeitos nocivos ou mágicos.", "Quem o encantou tem vantagem em testes sociais contra ele."] },
  { id: "envenenado", n: "Envenenado", c: "#0A8F3C", d: ["Tem desvantagem em jogadas de ataque e em testes de atributo."] },
  { id: "exaustao", n: "Exaustão", c: "#FF850A", ex: true,
    d: ["Possui seis níveis, e cada nível soma os efeitos dos anteriores.", "Um descanso longo reduz 1 nível, desde que a criatura tenha comido e bebido."],
    levels: [{ c: "#FFCC99", d: "Desvantagem em testes de atributo." }, { c: "#FFA852", d: "Velocidade reduzida à metade." },
      { c: "#FF850A", d: "Desvantagem em ataques e em testes de resistência." }, { c: "#C26100", d: "Pontos de vida máximos reduzidos à metade." },
      { c: "#804000", d: "Velocidade vira 0." }, { c: "#3D1F00", d: "Morte." }] },
  { id: "incapacitado", n: "Incapacitado", c: "#14246B", d: ["Não pode realizar ações nem reações."] },
  { id: "inconsciente", n: "Inconsciente", c: "#5CC8FF", d: ["Fica incapacitado, não se move nem fala, e não percebe o ambiente.", "Larga o que estiver segurando e cai no chão.", "Falha automaticamente em testes de resistência de Força e Destreza.", "Ataques contra ele têm vantagem, e um acerto corpo a corpo a até 1,5 m é crítico automático."] },
  { id: "invisivel", n: "Invisível", c: "#FFFFFF", d: ["Não pode ser visto sem ajuda mágica ou sentido especial (conta como muito obscurecido).", "Seus ataques têm vantagem, e ataques contra ele têm desvantagem."] },
  { id: "paralisado", n: "Paralisado", c: "#E60000", d: ["Fica incapacitado, não se move nem fala.", "Falha automaticamente em testes de resistência de Força e Destreza.", "Ataques contra ele têm vantagem, e um acerto corpo a corpo a até 1,5 m é crítico automático."] },
  { id: "petrificado", n: "Petrificado", c: "#808080", d: ["É transformado em substância sólida, como pedra, e seu peso é multiplicado por dez. Não envelhece.", "Fica incapacitado, não se move nem fala, e não percebe o ambiente.", "Ataques contra ele têm vantagem.", "Falha automaticamente em testes de resistência de Força e Destreza.", "Tem resistência a todo dano e imunidade a veneno e doenças (as já existentes ficam suspensas)."] },
  { id: "surdo", n: "Surdo", c: "#A4E000", d: ["Não ouve e falha automaticamente em testes que dependem da audição."] }
];
const swatch = col => h("span", { class: "swatch", style: "background:" + col });
const condColor = (c, val) => (c.ex ? c.levels[clampN(Math.round(Number(val)) || 1, 1, 6) - 1].c : c.c);
// Bolinhas de condição na diagonal superior direita do token (as seguintes se espalham ao redor dessa diagonal).
function renderDots(box, conds) {
  const act = CONDS.filter(c => conds && conds[c.id]);
  box.replaceChildren(...act.map((c, i) => {
    const a = (45 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 30) * Math.PI / 180;
    const label = c.n + (c.ex ? " " + clampN(Math.round(Number(conds[c.id])) || 1, 1, 6) : "");
    return h("span", { class: "cdot", title: label,
      style: `left:${50 + 50 * Math.cos(a)}%;top:${50 - 50 * Math.sin(a)}%;background:${condColor(c, conds[c.id])}` });
  }));
}

/* ============ Mesa de jogo ============ */
const PALETTE = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#00acc1", "#1e88e5", "#8e24aa", "#d81b60", "#ffffff", "#8d6e63"];
const colorFor = k => PALETTE[Math.abs([...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % PALETTE.length];
function ink(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111" : "#fff";
}
function fileToDataUrl(file, maxDim = 1600, maxLen = 3000000) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, maxDim / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      let q = 0.82, s = c.toDataURL("image/jpeg", q);
      while (s.length > maxLen && q > 0.3) { q -= 0.1; s = c.toDataURL("image/jpeg", q); }
      URL.revokeObjectURL(url); res(s);
    };
    im.onerror = () => rej(new Error("Imagem inválida"));
    im.src = url;
  });
}

const S = (tag, attrs) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  return e;
};
const okImg = s => typeof s === "string" && s.startsWith("data:image/");
const HEX = /^#[0-9a-f]{6}$/i;
const fmt1 = n => n.toFixed(1).replace(".", ",");
const rollPirate = () => (Math.random() < 1 / 137000 ? { pirate: true } : {});
function pirateImg() {
  const im = h("img", { class: "pimg", src: "pirata.png", alt: "Token pirata" });
  im.addEventListener("error", () => { if (!im.dataset.fb) { im.dataset.fb = "1"; im.src = "pirata.svg"; } });
  return im;
}
const normTxt = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function tableScreen(tkey, tname, gm) {
  const base = `tables/${tkey}`;
  if (gm) sess.set({ role: "master", table: { key: tkey, name: tname } }); else sess.set({ ...me, table: { key: tkey, name: tname } });
  let tokens = {}, online = {}, selected = null, closing = false, drag = null, lastW = 0, modal = null;
  let tool = "move", drawColor = "#e53935", preview = null, ruler = null;
  let grid = null, draws = {}, round = 0, maps = {}, activeMap = null, mapUnsub = null, ro = null;
  let rulerT = null, lastShowData = null;
  let party = {}, status = {}, paint = {}, brushPts = null, brushColor = "#ff7a1a", brushSize = 0.02, view = { z: 1, x: 0, y: 0 }, panStart = null, mvLbl = null, lastPartyJ = "";
  let lastShow = null, lastPing = null, pingInit = false, showEl = null, lastCondJ = "";
  const caches = { sheets: {}, npcs: {}, bestiary: {} };
  const tokEls = {};
  const err = e => toast("Erro: " + (e && e.message ? e.message : e));

  /* ---------- elementos ---------- */
  const layer = h("div", { class: "layer" });
  const img = h("img", { class: "hidden", alt: "Mapa", draggable: "false" });
  const ph = h("div", { class: "ph" }, gm ? "Nenhum mapa. Use “Mapas” para adicionar uma imagem." : "Aguardando o mestre colocar um mapa.");
  const fx = S("svg", { class: "fx" });
  const stage = h("div", { class: "stage" }, ph, img, fx, layer);
  const wrap = h("div", { class: "stagewrap" }, stage);
  const miniImg = h("img", { alt: "" }), miniVp = h("div", { class: "vp" }), mini = h("div", { class: "mini hidden" }, miniImg, miniVp);
  wrap.append(mini);
  const sideParty = h("div", { class: "party" });
  const inboxBtn = h("button", { type: "button", class: "btn small", onclick: () => openModal("Mensagens do mestre", inboxList(me.key), () => inboxList(me.key)) }, "Abrir mensagens");
  const sideSheets = h("div", { class: "btns" }), sideOnline = h("div", { class: "btns" });
  const showBtn = h("button", { type: "button", class: "btn small hidden", style: "margin-top:8px", onclick: () => lastShowData && openShow(lastShowData) }, "🖼 Rever imagem do mestre");
  const bsearch = h("input", { type: "text", placeholder: "Pesquisar criatura…", oninput: () => drawBestiary() });
  const bres = h("div", { class: "btns", style: "margin-top:8px" });
  const panel = h("div", { class: "card hidden" });
  const condBox = h("div", { class: "field" });
  const durIn = h("input", { type: "number", min: "1", placeholder: "Sem limite", style: "max-width:120px" });
  const roundLbl = h("span", { class: "muted", style: "white-space:nowrap" }, "Rodada 0");
  img.addEventListener("load", () => drawFx());

  /* ---------- saída ---------- */
  const clearPaths = key => ({
    [`${base}/tokens/p_${key}/conds`]: null, [`${base}/tokens/p_${key}/dur`]: null,
    [`sheets/${key}/conds`]: null, [`sheets/${key}/dur`]: null,
    [`${base}/party/${key}`]: null, [`${base}/status/${key}`]: null });
  const leave = async () => {
    if (gm) {
      if (!confirm("Fechar a mesa? Os jogadores serão removidos (e perdem as condições), mas mapas, tokens e desenhos ficam salvos para a próxima sessão.")) return;
      closing = true;
      const up = { [`${base}/meta/open`]: false, [`${base}/online`]: null };
      Object.entries(tokens).forEach(([id, t]) => { if (t && t.kind === "player") Object.assign(up, clearPaths(id.slice(2))); });
      try { await update(ref(db), up); } catch (e) { err(e); }
      masterMenu();
    } else {
      closing = true;
      try { await update(ref(db), { [`${base}/online/${me.key}`]: null, ...clearPaths(me.key) }); } catch (e) {}
      playerMenu(me.name);
    }
  };
  const kick = key => update(ref(db), { [`${base}/online/${key}`]: null, [`${base}/kicks/${key}`]: Date.now(), ...clearPaths(key) }).catch(err);

  /* ---------- ferramentas ---------- */
  const toolBtns = {};
  const mkTool = (id, label) => { const b = h("button", { type: "button", class: "btn small", onclick: () => setTool(id) }, label); toolBtns[id] = b; return b; };
  function setTool(id) {
    tool = id; ruler = null; preview = null;
    Object.entries(toolBtns).forEach(([k, b]) => b.classList.toggle("on", k === id));
    stage.classList.toggle("tool", id !== "move"); drawFx();
  }
  function applyView() {
    const W = stage.offsetWidth, H = stage.offsetHeight, z = view.z;
    if (!W || !H) return;
    view.x = clampN(view.x, W * (1 - z), 0); view.y = clampN(view.y, H * (1 - z), 0);
    stage.style.transform = z === 1 ? "" : `translate(${view.x}px, ${view.y}px) scale(${z})`;
    mini.classList.toggle("hidden", z <= 1.02); mini.style.aspectRatio = `${W} / ${H}`;
    miniVp.style.cssText = `left:${-view.x / (W * z) * 100}%;top:${-view.y / (H * z) * 100}%;width:${100 / z}%;height:${100 / z}%`;
  }
  function zoomAt(cx, cy, f) {
    const r = wrap.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, z0 = view.z, z1 = clampN(z0 * f, 1, 6);
    view.x = px - (px - view.x) * z1 / z0; view.y = py - (py - view.y) * z1 / z0; view.z = z1; applyView();
  }
  const zoomBtn = f => { const r = wrap.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  wrap.addEventListener("wheel", e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-clampN(e.deltaY, -300, 300) * 0.0015)); }, { passive: false });
  const miniGo = e => {
    const r = mini.getBoundingClientRect(), W = stage.offsetWidth, H = stage.offsetHeight, z = view.z;
    view.x = W / 2 - clampN((e.clientX - r.left) / r.width, 0, 1) * W * z; view.y = H / 2 - clampN((e.clientY - r.top) / r.height, 0, 1) * H * z; applyView();
  };
  mini.addEventListener("pointerdown", e => { e.stopPropagation(); try { mini.setPointerCapture(e.pointerId); } catch (_) {} mini._d = true; miniGo(e); });
  mini.addEventListener("pointermove", e => { if (mini._d) miniGo(e); });
  mini.addEventListener("pointerup", () => { mini._d = false; });
  // pinça com dois dedos: aproxima, afasta e move o mapa
  const ptrs = new Map(); let pinch = null;
  const pcenter = () => { const [a, b] = [...ptrs.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  wrap.addEventListener("pointerdown", e => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      drag = null; preview = null; brushPts = null; panStart = null; mvHide();
      const c = pcenter(), r = wrap.getBoundingClientRect();
      pinch = { d0: c.d, z0: view.z, x0: view.x, y0: view.y, cx: c.x - r.left, cy: c.y - r.top }; drawFx();
    }
  }, true);
  wrap.addEventListener("pointermove", e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) {
      e.stopPropagation();
      const c = pcenter(), r = wrap.getBoundingClientRect(), z1 = clampN(pinch.z0 * c.d / pinch.d0, 1, 6);
      const px = (pinch.cx - pinch.x0) / pinch.z0, py = (pinch.cy - pinch.y0) / pinch.z0;
      view.z = z1; view.x = (c.x - r.left) - px * z1; view.y = (c.y - r.top) - py * z1; applyView();
    }
  }, true);
  const ptrUp = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; };
  wrap.addEventListener("pointerup", ptrUp, true); wrap.addEventListener("pointercancel", ptrUp, true);

  // medidor de movimento
  const distM = (a, b) => {
    const W = stage.clientWidth, H = stage.clientHeight, cols = grid ? clampN(Math.round(Number(grid.cols)) || 20, 2, 100) : 20;
    const unit = grid && Number(grid.unit) > 0 ? Number(grid.unit) : 1.5;
    return W ? Math.hypot((b.x - a.x) * W, (b.y - a.y) * H) / (W / cols) * unit : 0;
  };
  const mvShow = (p, txt) => {
    if (!mvLbl) { mvLbl = h("div", { class: "mvlbl" }); layer.append(mvLbl); }
    mvLbl.textContent = txt; mvLbl.style.left = p.x * 100 + "%"; mvLbl.style.top = p.y * 100 + "%"; mvLbl.style.display = "block";
  };
  function mvHide() { if (mvLbl) mvLbl.style.display = "none"; }

  const pt = e => {
    const r = layer.getBoundingClientRect();
    return { x: clampN((e.clientX - r.left) / r.width, 0, 1), y: clampN((e.clientY - r.top) / r.height, 0, 1) };
  };
  const startPan = e => { panStart = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; try { layer.setPointerCapture(e.pointerId); } catch (_) {} };
  layer.addEventListener("pointerdown", e => {
    if (tool === "pan") { e.preventDefault(); startPan(e); return; }
    if (tool === "move") { if (gm && e.target === layer) select(null); if (view.z > 1 && e.target === layer) startPan(e); return; }
    if (!gm && tool !== "ruler") return;
    e.preventDefault(); try { layer.setPointerCapture(e.pointerId); } catch (_) {}
    const p = pt(e);
    if (tool === "ping") { set(ref(db, `${base}/ping`), { id: Date.now().toString(36), x: p.x, y: p.y }).catch(err); return; }
    if (tool === "brush") { brushPts = [[p.x, p.y]]; drawFx(); return; }
    ruler = null; preview = { kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y }; drawFx();
  });
  layer.addEventListener("pointermove", e => {
    if (panStart) { view.x = panStart.vx + e.clientX - panStart.x; view.y = panStart.vy + e.clientY - panStart.y; applyView(); return; }
    if (brushPts) {
      const p = pt(e), l = brushPts[brushPts.length - 1], W = stage.clientWidth, H = stage.clientHeight;
      if (Math.hypot((p.x - l[0]) * W, (p.y - l[1]) * H) > 4 && brushPts.length < 600) { brushPts.push([p.x, p.y]); drawFx(); }
      return;
    }
    if (!preview) return; const p = pt(e); preview.x2 = p.x; preview.y2 = p.y; drawFx();
  });
  function finishBrush() {
    const pts = brushPts; brushPts = null;
    if (gm && pts && pts.length) {
      const r = pts.map(q => [Math.round(q[0] * 10000) / 10000, Math.round(q[1] * 10000) / 10000]);
      set(ref(db, `${base}/paint/s${Date.now().toString(36)}`), { c: brushColor, w: brushSize, t: Date.now(), p: r }).catch(err);
    }
    drawFx();
  }
  const endDraw = e => {
    if (panStart) { panStart = null; return; }
    if (brushPts) { finishBrush(); return; }
    if (!preview) return;
    const pv = preview; preview = null; const p = pt(e); pv.x2 = p.x; pv.y2 = p.y;
    if (pv.kind === "ruler") { ruler = pv; clearTimeout(rulerT); rulerT = setTimeout(() => { ruler = null; drawFx(); }, 6000); }
    else if (gm && Math.hypot((pv.x2 - pv.x1) * stage.clientWidth, (pv.y2 - pv.y1) * stage.clientHeight) > 6)
      set(ref(db, `${base}/draws/d${Date.now().toString(36)}`), { kind: pv.kind, x1: pv.x1, y1: pv.y1, x2: pv.x2, y2: pv.y2, color: drawColor }).catch(err);
    drawFx();
  };
  layer.addEventListener("pointerup", endDraw); layer.addEventListener("pointercancel", endDraw);

  const toArr = v => (Array.isArray(v) ? v : Object.values(v || {}));
  const lighten = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = k => Math.round(((n >> k) & 255) + (255 - ((n >> k) & 255)) * f); return `rgb(${c(16)},${c(8)},${c(0)})`; };
  const pathD = (pts, W, H) => {
    if (pts.length === 1) return `M${pts[0][0] * W},${pts[0][1] * H} l0.01,0`;
    let d = `M${pts[0][0] * W},${pts[0][1] * H}`;
    for (let i = 1; i < pts.length - 1; i++) d += ` Q${pts[i][0] * W},${pts[i][1] * H} ${(pts[i][0] + pts[i + 1][0]) / 2 * W},${(pts[i][1] + pts[i + 1][1]) / 2 * H}`;
    const l = pts[pts.length - 1]; return d + ` L${l[0] * W},${l[1] * H}`;
  };
  // três camadas: brilho suave, corpo com borda orgânica (ruído) e núcleo claro, para parecer tinta luminosa
  function paintEls(strokes, W, H) {
    if (!strokes.length) return [];
    const area = { filterUnits: "userSpaceOnUse", x: 0, y: 0, width: W, height: H };
    const blur = (id, sd) => { const f = S("filter", { id, ...area }); f.append(S("feGaussianBlur", { stdDeviation: sd })); return f; };
    const rough = S("filter", { id: "prough", ...area });
    rough.append(S("feTurbulence", { type: "fractalNoise", baseFrequency: "0.03", numOctaves: "2", seed: "7", result: "n" }),
      S("feDisplacementMap", { in: "SourceGraphic", in2: "n", scale: W * 0.012, xChannelSelector: "R", yChannelSelector: "G", result: "d" }),
      S("feGaussianBlur", { in: "d", stdDeviation: 1.1 }));
    const defs = S("defs"); defs.append(blur("phalo", W * 0.006), rough, blur("pcore", W * 0.0015));
    const gH = S("g", { filter: "url(#phalo)", class: "paintpulse" }), gB = S("g", { filter: "url(#prough)" }), gC = S("g", { filter: "url(#pcore)" });
    strokes.forEach(st => {
      const c = HEX.test(st.c || "") ? st.c : "#ff7a1a", w = clampN(Number(st.w) || 0.02, 0.003, 0.08) * W, d = pathD(st.pts, W, H);
      const b = { d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
      gH.append(S("path", { ...b, stroke: c, "stroke-width": w * 1.9, opacity: 0.3 }));
      gB.append(S("path", { ...b, stroke: c, "stroke-width": w, opacity: 0.55 }));
      gC.append(S("path", { ...b, stroke: lighten(c, 0.55), "stroke-width": w * 0.42, opacity: 0.5 }));
    });
    return [defs, gH, gB, gC];
  }
  const undoPaint = () => {
    const es = Object.entries(paint).sort((a, b) => (Number(b[1] && b[1].t) || 0) - (Number(a[1] && a[1].t) || 0));
    if (es[0]) remove(ref(db, `${base}/paint/${es[0][0]}`)).catch(err);
  };

  function shapeEls(d, W, H, cs, unit) {
    const x1 = d.x1 * W, y1 = d.y1 * H, x2 = d.x2 * W, y2 = d.y2 * H, c = HEX.test(d.color || "") ? d.color : "#e53935";
    if (d.kind === "line") return [S("line", { x1, y1, x2, y2, stroke: c, "stroke-width": 4, "stroke-linecap": "round" })];
    if (d.kind === "circle") {
      const r = Math.hypot(x2 - x1, y2 - y1), cells = r / cs;
      const t = S("text", { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 8, "text-anchor": "middle", fill: "#fff", stroke: "#000", "stroke-width": 3,
        "paint-order": "stroke", "font-size": 13, "font-weight": "bold" });
      t.textContent = `Raio: ${fmt1(cells * unit)} m (${fmt1(cells)} casas)`;
      return [S("circle", { cx: x1, cy: y1, r, fill: c, "fill-opacity": 0.25, stroke: c, "stroke-width": 3 }),
        S("line", { x1, y1, x2, y2, stroke: "#fff", "stroke-width": 2, "stroke-dasharray": "6 5", "stroke-linecap": "round" }),
        S("circle", { cx: x1, cy: y1, r: 4, fill: "#fff" }), t];
    }
    if (d.kind === "cone") {
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, px = -dy / L, py = dx / L;
      return [S("polygon", { points: `${x1},${y1} ${x2 + px * L / 2},${y2 + py * L / 2} ${x2 - px * L / 2},${y2 - py * L / 2}`,
        fill: c, "fill-opacity": 0.25, stroke: c, "stroke-width": 3, "stroke-linejoin": "round" })];
    }
    return [];
  }
  function drawFx() {
    const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return;
    fx.setAttribute("width", W); fx.setAttribute("height", H); fx.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const els = [];
    const cols = grid ? clampN(Math.round(Number(grid.cols)) || 20, 2, 100) : 20, cs = W / cols;
    const unit = grid && Number(grid.unit) > 0 ? Number(grid.unit) : 1.5;
    if (grid && grid.on) {
      const st = { stroke: "rgba(255,255,255,.3)", "stroke-width": 1 };
      for (let i = 1; i < cols; i++) els.push(S("line", { x1: i * cs, y1: 0, x2: i * cs, y2: H, ...st }));
      for (let y = cs; y < H; y += cs) els.push(S("line", { x1: 0, y1: y, x2: W, y2: y, ...st }));
    }
    const strokes = Object.values(paint || {}).filter(st => st && st.p).sort((a, b) => (Number(a.t) || 0) - (Number(b.t) || 0))
      .map(st => ({ c: st.c, w: st.w, pts: toArr(st.p).map(toArr).filter(q => q.length >= 2) })).filter(st => st.pts.length);
    if (brushPts && brushPts.length) strokes.push({ c: brushColor, w: brushSize, pts: brushPts });
    els.push(...paintEls(strokes, W, H));
    Object.values(draws || {}).forEach(d => { if (d) els.push(...shapeEls(d, W, H, cs, unit)); });
    if (preview && preview.kind !== "ruler") els.push(...shapeEls({ ...preview, color: drawColor }, W, H, cs, unit));
    const r = preview && preview.kind === "ruler" ? preview : ruler;
    if (r) {
      const x1 = r.x1 * W, y1 = r.y1 * H, x2 = r.x2 * W, y2 = r.y2 * H, cells = Math.hypot(x2 - x1, y2 - y1) / cs;
      const fmt = n => n.toFixed(1).replace(".", ",");
      const t = S("text", { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 8, "text-anchor": "middle", fill: "#fff", stroke: "#000", "stroke-width": 3,
        "paint-order": "stroke", "font-size": 14, "font-weight": "bold" });
      t.textContent = `${fmt(cells * unit)} m (${fmt(cells)} casas)`;
      els.push(S("line", { x1, y1, x2, y2, stroke: "#fff", "stroke-width": 3, "stroke-dasharray": "8 6", "stroke-linecap": "round" }),
        S("circle", { cx: x1, cy: y1, r: 5, fill: "#fff" }), S("circle", { cx: x2, cy: y2, r: 5, fill: "#fff" }), t);
    }
    fx.replaceChildren(...els);
  }
  if (window.ResizeObserver) { ro = new ResizeObserver(() => { drawFx(); applyView(); }); ro.observe(stage); }

  function showPing(p) {
    const el = h("div", { class: "ping", style: `left:${clampN(Number(p.x) || 0, 0, 1) * 100}%;top:${clampN(Number(p.y) || 0, 0, 1) * 100}%` });
    layer.append(el); setTimeout(() => el.remove(), 2600);
  }

  /* ---------- tokens ---------- */
  const canMove = t => gm || t.id === "p_" + me.key;
  const visible = t => t.kind !== "player" || online[t.id.slice(2)];
  function renderTokens() {
    const seen = {};
    for (const [id, t] of Object.entries(tokens)) {
      if (!t || !visible({ ...t, id })) continue;
      t.id = id; seen[id] = 1;
      let el = tokEls[id];
      if (!el) {
        el = h("div", { class: "token" }, h("div", { class: "dot" }), h("div", { class: "tl" }), h("div", { class: "cd" }));
        bindToken(el, id); tokEls[id] = el; layer.append(el);
      }
      const col = HEX.test(t.color || "") ? t.color : "#888888";
      el.style.setProperty("--s", clampN(Number(t.size) || 5, 1, 30));
      el.style.left = clampN(Number(t.x) || 0.5, 0, 1) * 100 + "%";
      el.style.top = clampN(Number(t.y) || 0.5, 0, 1) * 100 + "%";
      el.firstChild.style.background = col; el.firstChild.style.color = ink(col);
      if (t.pirate) {
        if (el.dataset.p !== "1") { el.dataset.p = "1"; el.firstChild.replaceChildren(pirateImg()); }
      } else { el.dataset.p = ""; el.firstChild.textContent = String(t.name || "?")[0].toUpperCase(); }
      el.children[1].textContent = (t.name || "") + (Number(t.moved) > 0 ? ` · ${fmt1(Number(t.moved))} m` : "");
      renderDots(el.children[2], t.conds);
      el.classList.toggle("canmove", canMove(t)); el.classList.toggle("sel", selected === id);
    }
    for (const id of Object.keys(tokEls)) if (!seen[id]) { tokEls[id].remove(); delete tokEls[id]; if (selected === id) select(null); }
    const pj = JSON.stringify(Object.entries(tokens).filter(([, t]) => t && t.kind === "player").map(([i, t]) => [i, t.conds || {}]));
    if (pj !== lastPartyJ) { lastPartyJ = pj; drawParty(); }
    if (gm && selected && tokens[selected]) {
      const j = JSON.stringify([tokens[selected].conds || {}, tokens[selected].dur || {}]);
      if (j !== lastCondJ) { lastCondJ = j; drawConds(); }
    }
  }
  function bindToken(el, id) {
    let st = null, did = false;
    el.addEventListener("pointerdown", e => {
      const t = tokens[id]; if (!t) return;
      if (gm) select(id);
      if (!canMove(t)) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId); drag = id; did = false; st = { x: Number(t.x) || 0.5, y: Number(t.y) || 0.5 };
    });
    el.addEventListener("pointermove", e => {
      if (drag !== id) return;
      const p = pt(e);
      if (!did) { if (Math.hypot((p.x - st.x) * stage.clientWidth, (p.y - st.y) * stage.clientHeight) < 4) return; did = true; }
      el.style.left = p.x * 100 + "%"; el.style.top = p.y * 100 + "%";
      Object.assign(tokens[id], p);
      const seg = distM(st, p), prev = Number(tokens[id].moved) || 0;
      mvShow(p, `${fmt1(seg)} m` + (prev ? ` · rodada: ${fmt1(prev + seg)} m` : ""));
      const now = Date.now(); if (now - lastW > 90) { lastW = now; update(ref(db, `${base}/tokens/${id}`), p).catch(() => {}); }
    });
    const end = e => {
      if (drag !== id) return; drag = null; mvHide();
      if (!did) return;
      const p = pt(e), seg = distM(st, p), prev = Number(tokens[id].moved) || 0, patch = { ...p };
      Object.assign(tokens[id], p);
      if (seg > 0.05) { patch.moved = Math.round((prev + seg) * 10) / 10; tokens[id].moved = patch.moved; }
      update(ref(db, `${base}/tokens/${id}`), patch).catch(() => {});
    };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }

  function condWrite(id, cid, val, dur) {
    const t = tokens[id], up = {}, d = val == null ? null : (dur || null);
    up[`${base}/tokens/${id}/conds/${cid}`] = val; up[`${base}/tokens/${id}/dur/${cid}`] = d;
    if (t && t.kind === "player") { const k = id.slice(2); up[`sheets/${k}/conds/${cid}`] = val; up[`sheets/${k}/dur/${cid}`] = d; }
    return update(ref(db), up);
  }
  function drawConds() {
    const id = selected, t = tokens[id]; if (!t) return;
    const cur = t.conds || {}, dur = t.dur || {};
    const chips = h("div", { class: "chips" });
    CONDS.forEach(c => {
      const on = !!cur[c.id];
      chips.append(h("button", { type: "button", class: "cbtn" + (on ? " on" : ""), onclick: () => {
        (on ? condWrite(id, c.id, null) : condWrite(id, c.id, c.ex ? 1 : true, Number(durIn.value) || null)).catch(err);
      } }, swatch(on ? condColor(c, cur[c.id]) : c.c), c.n + (on && dur[c.id] ? ` (${dur[c.id]})` : "")));
    });
    const nodes = [h("label", {}, "Duração ao aplicar, em rodadas (vazio = sem limite)"), durIn,
      h("label", { style: "margin-top:8px" }, "Condições (toque para aplicar ou remover)"), chips];
    if (cur.exaustao) {
      const lv = clampN(Math.round(Number(cur.exaustao)) || 1, 1, 6), ex = CONDS.find(c => c.ex);
      nodes.push(h("label", { style: "margin-top:8px" }, "Nível de exaustão"),
        h("div", { class: "chips" }, ex.levels.map((l, i) => h("button", { type: "button", class: "cbtn" + (lv === i + 1 ? " on" : ""),
          onclick: () => condWrite(id, "exaustao", i + 1, dur.exaustao || null).catch(err) }, swatch(l.c), String(i + 1)))));
    }
    condBox.replaceChildren(...nodes);
  }
  function select(id) {
    selected = id;
    Object.entries(tokEls).forEach(([k, el]) => el.classList.toggle("sel", k === id));
    if (!gm) return;
    panel.classList.toggle("hidden", !id);
    if (!id) return;
    const t = tokens[id]; if (!t) return;
    const w = patch => update(ref(db, `${base}/tokens/${id}`), patch).catch(() => {});
    const name = h("input", { type: "text", value: t.name || "", maxlength: "20", disabled: t.kind === "player", oninput: e => w({ name: e.target.value }) });
    const col = h("input", { type: "color", value: HEX.test(t.color || "") ? t.color : "#888888", oninput: e => w({ color: e.target.value }) });
    const size = h("input", { type: "range", min: "2", max: "20", step: "0.5", value: String(t.size || 5), oninput: e => w({ size: Number(e.target.value) }) });
    panel.replaceChildren(h("h3", {}, "Token"),
      h("div", { class: "field" }, h("label", {}, "Nome"), name),
      h("div", { class: "field" }, h("label", {}, "Cor"), col),
      h("div", { class: "field" }, h("label", {}, "Tamanho"), size),
      condBox,
      t.bkey && h("button", { class: "btn small", style: "margin-bottom:8px", onclick: () => showCreature(t.bkey) }, "Ficha da criatura"),
      t.kind === "custom" && h("button", { class: "btn small danger", onclick: () => { remove(ref(db, `${base}/tokens/${id}`)); select(null); } }, "Excluir token"));
    lastCondJ = JSON.stringify([t.conds || {}, t.dur || {}]); drawConds();
  }
  function newTokenModal() {
    let color = "#e53935";
    const name = h("input", { type: "text", maxlength: "20", placeholder: "Nome do token" });
    const col = h("input", { type: "color", value: color, oninput: e => { color = e.target.value; } });
    const size = h("input", { type: "range", min: "2", max: "20", step: "0.5", value: "5" });
    const create = () => {
      const id = "c_" + Date.now().toString(36);
      set(ref(db, `${base}/tokens/${id}`), { kind: "custom", ...rollPirate(), name: name.value.trim() || "Token", color, size: Number(size.value), x: 0.5, y: 0.5 })
        .then(closeModal).catch(err);
    };
    openModal("Novo token", h("div", {},
      h("div", { class: "field" }, h("label", {}, "Nome"), name),
      h("div", { class: "field" }, h("label", {}, "Cor"), col),
      h("div", { class: "field" }, h("label", {}, "Tamanho"), size),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: create }, "Criar"))));
  }

  /* ---------- rodadas ---------- */
  function nextRound() {
    const up = { [`${base}/round`]: round + 1 }, ended = [];
    Object.entries(tokens).forEach(([id, t]) => { if (t && t.moved) up[`${base}/tokens/${id}/moved`] = null; });
    for (const [id, t] of Object.entries(tokens)) {
      for (const [cid, left0] of Object.entries((t && t.dur) || {})) {
        const left = (Number(left0) || 0) - 1, k = t.kind === "player" ? id.slice(2) : null, c = CONDS.find(x => x.id === cid);
        const set2 = v => { up[`${base}/tokens/${id}/dur/${cid}`] = v; if (k) up[`sheets/${k}/dur/${cid}`] = v; };
        if (left <= 0) {
          up[`${base}/tokens/${id}/conds/${cid}`] = null; if (k) up[`sheets/${k}/conds/${cid}`] = null; set2(null);
          ended.push(`${t.name || id}: ${c ? c.n : cid}`);
        } else set2(left);
      }
    }
    update(ref(db), up).then(() => { if (ended.length) toast("Condições encerradas — " + ended.join("; "), true); }).catch(err);
  }

  /* ---------- modal ---------- */
  function openModal(title, body, live) {
    closeModal();
    const x = h("button", { class: "x", "aria-label": "Fechar", onclick: closeModal }, "×");
    const mbody = h("div", { class: "mbody" }, body);
    modal = { el: h("div", { class: "overlay" }, h("div", { class: "modal" }, h("div", { class: "mhead" }, h("b", {}, title), x), mbody)), mbody, live };
    document.body.append(modal.el);
  }
  function closeModal() { if (modal) { const m = modal; modal = null; m.el.remove(); if (m.onClose) m.onClose(); } }
  const refreshModal = () => { if (modal && modal.live) rerender(modal.mbody, modal.live); };
  subs.push(closeModal);

  /* ---------- fichas e listas laterais ---------- */
  function showSheet(kind, key) {
    const live = () => {
      const d = (kind === "npc" ? caches.npcs : caches.sheets)[key];
      return d ? sheetView(d, (kind === "npc" ? "npcs/" : "sheets/") + key, false, true) : h("div", {}, "Ficha não encontrada.");
    };
    const d = (kind === "npc" ? caches.npcs : caches.sheets)[key];
    openModal(d ? d.name : key, live(), live);
  }
  function drawSideSheets() {
    if (gm) {
      const mk = (title, data, kind) => [h("h3", {}, title), ...Object.keys(data).sort().map(k =>
        h("button", { class: "btn small withav", onclick: () => showSheet(kind, k) }, avatar(data[k].portraitThumb, data[k].name, 22), data[k].name || k))];
      sideSheets.replaceChildren(...mk("Jogadores", caches.sheets, "player"), ...mk("NPCs", caches.npcs, "npc"));
    } else {
      const d = caches.sheets[me.key];
      sideSheets.replaceChildren(d ? h("button", { class: "btn withav", onclick: () => showSheet("player", me.key) }, avatar(d.portraitThumb, d.name, 26), d.name || me.name) : h("div", { class: "muted" }, "…"));
    }
    refreshModal();
  }
  const miniBar = (pct, txt, cls) => h("div", { class: "mb " + cls }, h("div", { class: "f", style: `width:${clampN(pct, 0, 100)}%` }), h("span", {}, txt));
  function drawParty() {
    const keys = Object.keys(online).filter(k => online[k]).sort((a, b) => String(online[a]).localeCompare(String(online[b])));
    sideParty.replaceChildren(...(keys.length ? keys.map(k => {
      const p = party[k] || {}, tk = tokens["p_" + k], conds = (tk && tk.conds) || {}, away = !!status[k], act = CONDS.filter(c => conds[c.id]);
      const nm = p.name || (typeof online[k] === "string" ? online[k] : k);
      return h("div", { class: "pm" + (away ? " away" : "") },
        h("div", { class: "row" }, avatar(p.thumb, nm, 28), h("b", { style: "flex:1" }, nm), away && h("span", { class: "tagaway" }, "💤 ausente")),
        miniBar(p.hpt ? (p.hp || 0) / p.hpt * 100 : 0, `HP ${p.hp || 0}/${p.hpt || 0}`, "hp"),
        miniBar(p.san === undefined ? 100 : p.san, `Sanidade ${p.san === undefined ? 100 : p.san}`, "san"),
        p.esst ? miniBar((p.ess || 0) / p.esst * 100, `Essência ${p.ess || 0}/${p.esst}`, "ess") : null,
        act.length ? h("div", { class: "chips", style: "margin-top:4px" }, act.map(c => h("span", { class: "cdotl", title: c.n }, swatch(condColor(c, conds[c.id])), c.n))) : null);
    }) : [h("div", { class: "muted" }, "Ninguém online.")]));
  }
  function drawOnline() {
    const es = Object.entries(online).filter(([, n]) => n);
    sideOnline.replaceChildren(...(es.length ? es.map(([k, n]) => { const nm = typeof n === "string" ? n : k; return h("div", { class: "row" },
      avatar((party[k] || {}).thumb, nm, 22),
      h("span", { style: "flex:1" }, nm, status[k] && h("span", { class: "tagaway" }, " 💤 ausente")),
      gm && h("button", { class: "btn small danger", onclick: () => { if (confirm("Expulsar " + nm + " da mesa?")) kick(k); } }, "Expulsar")); })
      : [h("div", { class: "muted" }, "Ninguém online.")]));
    drawParty();
  }
  function showCond(c) {
    openModal(c.n, h("div", {},
      !c.ex && h("p", {}, swatch(c.c), " Cor ", c.c),
      h("ul", {}, c.d.map(x => h("li", {}, x))),
      c.ex && h("div", {}, c.levels.map((l, i) => h("div", { class: "vrow" }, h("div", { class: "k" }, swatch(l.c), "Nível " + (i + 1)), h("div", { class: "v" }, l.d))))));
  }
  const condList = () => h("div", { class: "btns" }, CONDS.map(c =>
    h("button", { type: "button", class: "btn small", onclick: () => showCond(c) }, swatch(c.ex ? c.levels[2].c : c.c), c.n)));

  /* ---------- bestiário na mesa (mestre) ---------- */
  function drawBestiary() {
    const q = normTxt(bsearch.value).trim();
    const ms = Object.entries(caches.bestiary).filter(([k, c]) => q && normTxt((c && c.name) || k).includes(q)).slice(0, 8);
    bres.replaceChildren(...(ms.length ? ms.map(([k, c]) => h("button", { type: "button", class: "btn small", onclick: () => addCreature(k, c) },
      "+ " + (c.name || k) + (c.rank ? " · " + c.rank : "")))
      : [h("div", { class: "muted" }, q ? "Nenhuma criatura encontrada." : "Digite o nome para pesquisar.")]));
  }
  function addCreature(key, c) {
    const n = Object.values(tokens).filter(t => t && t.bkey === key).length;
    const k = Object.keys(tokens).length;
    const nm = String(c.name || key), id = "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    set(ref(db, `${base}/tokens/${id}`), { kind: "custom", ...rollPirate(), bkey: key, name: n ? `${nm.slice(0, 16)} ${n + 1}` : nm.slice(0, 20), color: "#b71c1c", size: 5,
      x: 0.12 + (k % 8) * 0.1, y: Math.min(0.9, 0.15 + Math.floor(k / 8) * 0.14) })
      .then(() => toast(`${nm} adicionado ao mapa.`, true)).catch(err);
  }
  function showCreature(key) {
    const live = () => { const c = caches.bestiary[key]; return c ? creatureView(c, "bestiary/" + key) : h("div", {}, "Criatura não encontrada no bestiário."); };
    openModal((caches.bestiary[key] && caches.bestiary[key].name) || key, live(), live);
  }

  /* ---------- mapas (mestre) ---------- */
  function setMap(data) {
    if (okImg(data)) { img.src = data; miniImg.src = data; img.classList.remove("hidden"); ph.classList.add("hidden"); }
    else { img.removeAttribute("src"); miniImg.removeAttribute("src"); img.classList.add("hidden"); ph.classList.remove("hidden"); }
    drawFx(); applyView();
  }
  function mapsModal() {
    const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
      try {
        toast("Enviando mapa…", true);
        const id = "m" + Date.now().toString(36);
        await set(ref(db, `mapsData/${tkey}/${id}`), { data: await fileToDataUrl(f, 1600, 3000000) });
        await set(ref(db, `mapsMeta/${tkey}/${id}`), { name: f.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Mapa" });
        await set(ref(db, `${base}/activeMap`), id);
      } catch (e) { toast("Não foi possível enviar o mapa."); }
    });
    const delMap = id => {
      if (!confirm("Excluir este mapa?")) return;
      const up = { [`mapsMeta/${tkey}/${id}`]: null, [`mapsData/${tkey}/${id}`]: null };
      if (id === activeMap) up[`${base}/activeMap`] = null;
      update(ref(db), up).catch(err);
    };
    const live = () => {
      const es = Object.entries(maps);
      return h("div", {}, es.length ? es.map(([id, m]) => h("div", { class: "row", style: "margin-bottom:8px" },
        h("button", { class: "btn small" + (id === activeMap ? " primary" : ""), style: "flex:1;text-align:left", onclick: () => set(ref(db, `${base}/activeMap`), id).catch(err) },
          (id === activeMap ? "● " : "") + (m.name || id)),
        h("button", { class: "btn small danger", onclick: () => delMap(id) }, "Excluir")))
        : h("div", { class: "muted", style: "margin-bottom:8px" }, "Nenhum mapa ainda."),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () => fileIn.click() }, "+ Adicionar mapa"),
        h("button", { class: "btn", onclick: () => set(ref(db, `${base}/activeMap`), null).catch(err) }, "Sem mapa"), fileIn));
    };
    openModal("Mapas da mesa", live(), live);
  }
  function gridModal() {
    const on = h("input", { type: "checkbox", checked: !!(grid && grid.on) });
    const cols = h("input", { type: "number", min: "2", max: "100", value: String((grid && grid.cols) || 20) });
    const unit = h("input", { type: "number", min: "0.1", step: "0.1", value: String((grid && grid.unit) || 1.5) });
    openModal("Grade do mapa", h("div", {},
      h("div", { class: "field" }, h("label", { class: "chk" }, on, " Mostrar grade para todos")),
      h("div", { class: "field" }, h("label", {}, "Quadrados na largura do mapa"), cols),
      h("div", { class: "field" }, h("label", {}, "Distância de cada quadrado (metros)"), unit),
      h("div", { class: "muted" }, "A régua de todos usa essa escala. Se a grade estiver desligada, a régua usa 20 quadrados de 1,5 m."),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: () =>
        set(ref(db, `${base}/grid`), { on: on.checked, cols: clampN(Math.round(Number(cols.value)) || 20, 2, 100), unit: Number(unit.value) > 0 ? Number(unit.value) : 1.5 })
          .then(closeModal).catch(err) }, "Salvar"))));
  }

  /* ---------- imagem para todos (mestre) ---------- */
  function openShow(v) {
    closeShow();
    if (!okImg(v.data)) return;
    const x = h("button", { class: "x", "aria-label": "Fechar", onclick: closeShow }, "×");
    showEl = h("div", { class: "overlay show" }, h("div", { class: "modal" },
      h("div", { class: "mhead" }, h("b", {}, v.title || "Imagem do mestre"),
        h("div", { class: "row" }, gm && h("button", { class: "btn small", onclick: () => remove(ref(db, `shows/${tkey}`)).catch(err) }, "Fechar para todos"), x)),
      h("div", { class: "mbody" }, h("img", { class: "showimg", src: v.data, alt: "" }))));
    document.body.append(showEl);
  }
  function closeShow() { if (showEl) { showEl.remove(); showEl = null; } }
  subs.push(closeShow);
  function showImageModal() {
    const title = h("input", { type: "text", maxlength: "60", placeholder: "Título (opcional)" });
    const file = h("input", { type: "file", accept: "image/*" });
    file.addEventListener("change", async () => {
      const f = file.files[0]; if (!f) return;
      try {
        toast("Enviando imagem…", true);
        const payload = { id: Date.now().toString(36), title: title.value.trim(), data: await fileToDataUrl(f, 1000, 450000) };
        await set(ref(db, `shows/${tkey}`), payload);
        if (lastShow !== payload.id) { lastShow = payload.id; openShow(payload); }
        closeModal(); toast("Imagem enviada para todos.", true);
      } catch (e) { toast("Não foi possível enviar a imagem: " + (e && e.message ? e.message : e)); }
    });
    openModal("Mostrar imagem para todos", h("div", {},
      h("div", { class: "field" }, h("label", {}, "Título"), title),
      h("div", { class: "field" }, h("label", {}, "Imagem (retrato, item, carta…)"), file),
      h("div", { class: "muted" }, "A imagem aparece na tela de todos os jogadores da mesa.")));
  }

  /* ---------- segredo privado (mestre) ---------- */
  function secretModal() {
    const title = h("input", { type: "text", maxlength: "60", placeholder: "Título (opcional)" });
    const text = h("textarea", { rows: "4", placeholder: "Texto do segredo…" }), file = h("input", { type: "file", accept: "image/*" });
    const msg = h("div", { class: "err" }), picked = new Set(), list = h("div", { class: "chips" });
    const draw = () => list.replaceChildren(...Object.entries(caches.sheets).sort((a, b) => String(a[1].name).localeCompare(String(b[1].name))).map(([k, sh]) =>
      h("button", { type: "button", class: "cbtn" + (picked.has(k) ? " on" : ""), onclick: () => { if (picked.has(k)) picked.delete(k); else picked.add(k); draw(); } },
        avatar(sh.portraitThumb, sh.name, 18), (sh.name || k) + (online[k] ? " ●" : ""))));
    draw();
    const send = async () => {
      msg.textContent = ""; const t = text.value.trim(), f = file.files[0];
      if (!picked.size) { msg.textContent = "Escolha o jogador."; return; }
      if (!t && !f) { msg.textContent = "Escreva um texto ou escolha uma imagem."; return; }
      try {
        const payload = { kind: "secret", t: Date.now() };
        if (title.value.trim()) payload.title = title.value.trim();
        if (t) payload.text = t;
        if (f) payload.image = await fileToDataUrl(f, 900, 300000);
        const up = {}, id = "s" + Date.now().toString(36);
        picked.forEach(k => { up[`inbox/${k}/${id}`] = payload; });
        await update(ref(db), up); toast(`Segredo enviado para ${picked.size} jogador(es).`, true); closeModal();
      } catch (e) { msg.textContent = "Erro: " + e.message; }
    };
    openModal("Segredo privado", h("div", {},
      h("div", { class: "muted", style: "margin-bottom:6px" }, "Só os jogadores escolhidos recebem. (● = online na mesa)"), list,
      h("div", { class: "field", style: "margin-top:12px" }, h("label", {}, "Título"), title),
      h("div", { class: "field" }, h("label", {}, "Texto"), text),
      h("div", { class: "field" }, h("label", {}, "Imagem (opcional)"), file), msg,
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: send }, "Enviar segredo"))));
  }

  /* ---------- notas do mestre ---------- */
  async function notesModal() {
    let timer = null, loaded = false;
    const ta = h("textarea", { rows: "14", placeholder: "Anotações privadas do mestre (só você vê)…", disabled: true });
    const save = () => { clearTimeout(timer); return loaded ? set(ref(db, "notes/" + tkey), ta.value).catch(err) : null; };
    ta.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(save, 800); });
    openModal("Notas do Mestre", h("div", {}, ta, h("div", { class: "muted" }, "Salvas automaticamente. Os jogadores não veem estas notas.")));
    modal.onClose = save;
    try { const s = await get(ref(db, "notes/" + tkey)); ta.value = s.val() || ""; loaded = true; ta.disabled = false; ta.focus(); } catch (e) { err(e); }
  }

  /* ---------- barras ---------- */
  const tbar = h("div", {},
    h("div", { class: "tbar" }, h("div", { class: "ttl" }, "Mesa: " + tname), roundLbl,
      gm && h("button", { class: "btn small", onclick: nextRound }, "Próxima rodada ▶"),
      gm && h("button", { class: "btn small", title: "Zerar rodadas", onclick: () => { if (confirm("Zerar o contador de rodadas?")) set(ref(db, `${base}/round`), 0).catch(err); } }, "↺"),
      h("button", { class: "btn small danger", onclick: leave }, gm ? "Fechar mesa" : "Sair da mesa")),
    h("div", { class: "tbar" }, mkTool("move", "Mover"), mkTool("pan", "✋ Mão"), mkTool("ruler", "Régua"),
      h("button", { class: "btn small", title: "Aproximar", onclick: () => zoomBtn(1.4) }, "🔍+"),
      h("button", { class: "btn small", title: "Afastar", onclick: () => zoomBtn(1 / 1.4) }, "🔍−"),
      h("button", { class: "btn small", title: "Tamanho normal", onclick: () => { view = { z: 1, x: 0, y: 0 }; applyView(); } }, "⤢"),
      gm && [mkTool("ping", "Ping"), mkTool("line", "Linha"), mkTool("circle", "Círculo"), mkTool("cone", "Cone"),
        h("input", { type: "color", value: drawColor, title: "Cor do desenho", oninput: e => { drawColor = e.target.value; } }),
        h("button", { class: "btn small", onclick: () => { if (confirm("Apagar todos os desenhos?")) remove(ref(db, `${base}/draws`)).catch(err); } }, "Limpar desenhos")]),
    gm && h("div", { class: "tbar" }, mkTool("brush", "🖌 Pincel"),
      h("input", { type: "color", value: brushColor, title: "Cor do pincel", oninput: e => { brushColor = e.target.value; } }),
      h("label", { class: "muted", style: "display:flex;align-items:center;gap:6px" }, "Grossura",
        h("input", { type: "range", min: "1", max: "12", step: "0.5", value: String(brushSize * 200), style: "width:110px", oninput: e => { brushSize = Number(e.target.value) / 200; } })),
      h("button", { class: "btn small", onclick: undoPaint }, "↶ Desfazer"),
      h("button", { class: "btn small", onclick: () => { if (confirm("Apagar toda a pintura do mapa?")) remove(ref(db, `${base}/paint`)).catch(err); } }, "Limpar pintura")),
    gm && h("div", { class: "tbar" },
      h("button", { class: "btn small", onclick: newTokenModal }, "+ Token"),
      h("button", { class: "btn small", onclick: mapsModal }, "Mapas"),
      h("button", { class: "btn small", onclick: gridModal }, "Grade"),
      h("button", { class: "btn small", onclick: showImageModal }, "Imagem p/ todos"),
      h("button", { class: "btn small", onclick: secretModal }, "Segredo"),
      h("button", { class: "btn small", onclick: notesModal }, "Notas")));

  /* ---------- montagem ---------- */
  screen(h("div", {}, tbar, h("div", { class: "tbl" },
    h("div", {}, wrap),
    h("aside", { class: "side" }, panel,
      h("div", { class: "card" }, h("h3", {}, "Fichas"), sideSheets, showBtn),
      h("div", { class: "card" }, h("h3", {}, "Grupo"), sideParty),
      h("div", { class: "card" }, h("h3", {}, "Online"), sideOnline),
      !gm && h("div", { class: "card" }, h("h3", {}, "Mensagens"), inboxBtn),
      gm && h("div", { class: "card" }, h("h3", {}, "Bestiário"), bsearch, bres),
      h("div", { class: "card" }, h("h3", {}, "Condições"), condList())))));
  subs.push(closeModal, closeShow, () => { if (ro) ro.disconnect(); });
  setTool("move"); drawOnline(); if (gm) drawBestiary();

  /* ---------- tempo real ---------- */
  listen(`${base}/meta`, v => {
    if ((!v || v.open === false) && !closing) {
      closing = true; toast("A mesa foi fechada.");
      if (gm) masterMenu(); else playerMenu(me.name);
    }
  });
  listen(`${base}/tokens`, v => { tokens = v || {}; renderTokens(); if (gm && selected && !tokens[selected]) select(null); });
  listen(`${base}/online`, v => { online = v || {}; renderTokens(); drawOnline(); });
  listen(`${base}/grid`, v => { grid = v; drawFx(); });
  listen(`${base}/draws`, v => { draws = v || {}; drawFx(); });
  listen(`${base}/paint`, v => { paint = v || {}; drawFx(); });
  listen(`${base}/party`, v => { party = v || {}; drawOnline(); });
  listen(`${base}/status`, v => { status = v || {}; drawOnline(); });
  listen(`${base}/round`, v => { round = Number(v) || 0; roundLbl.textContent = "Rodada " + round; });
  listen(`${base}/ping`, v => {
    if (!pingInit) { pingInit = true; lastPing = v && v.id; return; }
    if (v && v.id !== lastPing) { lastPing = v.id; showPing(v); }
  });
  listen(`${base}/activeMap`, v => {
    activeMap = v || null; refreshModal();
    if (mapUnsub) { mapUnsub(); mapUnsub = null; }
    if (!activeMap) { setMap(null); return; }
    mapUnsub = onValue(ref(db, `mapsData/${tkey}/${activeMap}`), s => { const d = s.val(); setMap(d && d.data); }, () => {});
    subs.push(mapUnsub);
  });
  listen(`shows/${tkey}`, v => {
    lastShowData = v; showBtn.classList.toggle("hidden", !v);
    if (!v) { closeShow(); lastShow = null; return; }
    if (v.id !== lastShow) { lastShow = v.id; openShow(v); }
  });
  if (gm) {
    listen(`mapsMeta/${tkey}`, v => { maps = v || {}; refreshModal(); });
    listen("sheets", v => { caches.sheets = v || {}; cacheMaster.sheets(v); drawSideSheets(); });
    listen("npcs", v => { caches.npcs = v || {}; cacheMaster.npcs(v); drawSideSheets(); });
    listen("bestiary", v => { caches.bestiary = v || {}; cacheMaster.bestiary(v); drawBestiary(); refreshModal(); });
  } else {
    startInbox(me.key);
    inboxHook = () => { inboxBtn.textContent = `Abrir mensagens (${Object.keys(inboxData).length})`; refreshModal(); };
    subs.push(() => { inboxHook = null; });
    let lastParty = "";
    const publishParty = v => {
      if (!v) return;
      const sm = { name: v.name || me.name, hp: Number(v.hpCurrent) || 0, hpt: Number(v.hpTotal) || 0,
        san: (v.sanity === undefined || v.sanity === null || v.sanity === "") ? 100 : clampN(Number(v.sanity) || 0, 0, 100),
        ess: Number(v.essenceCurrent) || 0, esst: Number(v.essenceTotal) || 0, thumb: okImg(v.portraitThumb) ? v.portraitThumb : "" };
      const j = JSON.stringify(sm); if (j === lastParty) return; lastParty = j;
      set(ref(db, `${base}/party/${me.key}`), sm).catch(() => {});
    };
    listen("sheets/" + me.key, v => { caches.sheets = v ? { [me.key]: v } : {}; if (v) store.set("sheet_" + me.key, v); publishParty(v); drawSideSheets(); });
    const id = "p_" + me.key;
    remove(ref(db, `${base}/kicks/${me.key}`)).catch(() => {}).then(() => {
      listen(`${base}/kicks/${me.key}`, v => { if (v && !closing) { closing = true; toast("Você foi removido da mesa pelo mestre."); playerMenu(me.name); } });
    });
    const onlineRef = ref(db, `${base}/online/${me.key}`);
    const statusRef = ref(db, `${base}/status/${me.key}`), partyRef = ref(db, `${base}/party/${me.key}`);
    const goOnline = () => {
      if (closing) return;
      set(onlineRef, me.name).catch(() => {}); onDisconnect(onlineRef).remove().catch(() => {});
      onDisconnect(statusRef).remove().catch(() => {}); onDisconnect(partyRef).remove().catch(() => {});
      lastParty = ""; publishParty(caches.sheets[me.key]);
    };
    // ausente: app em segundo plano ou sem toque por 2 minutos
    let lastAct = Date.now(), awayNow = null;
    const checkAway = () => {
      const away = document.hidden || Date.now() - lastAct > 120000;
      if (away !== awayNow) { awayNow = away; set(statusRef, away ? true : null).catch(() => {}); }
    };
    const markAct = () => { lastAct = Date.now(); checkAway(); };
    ["pointerdown", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, markAct, { passive: true }));
    document.addEventListener("visibilitychange", checkAway);
    const awayIv = setInterval(checkAway, 15000);
    subs.push(() => { clearInterval(awayIv); ["pointerdown", "keydown", "touchstart"].forEach(ev => document.removeEventListener(ev, markAct)); document.removeEventListener("visibilitychange", checkAway); });
    listen(".info/connected", v => { if (v === true) goOnline(); });
    const onVis = () => { if (!document.hidden) goOnline(); };
    document.addEventListener("visibilitychange", onVis);
    subs.push(() => document.removeEventListener("visibilitychange", onVis));
    get(ref(db, `${base}/tokens/${id}`)).then(s => {
      if (!s.exists()) set(ref(db, `${base}/tokens/${id}`), { kind: "player", ...rollPirate(), name: me.name, color: colorFor(me.key), size: 5,
        x: 0.1 + Math.random() * 0.8, y: 0.1 + Math.random() * 0.8 }).catch(() => {});
    }).catch(() => {});
  }
}

/* ============ Início ============ */
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
(async function start() {
  const s = sess.get();
  if (db && s && s.role === "master") {
    if (s.table && s.table.key) {
      try {
        const m = await withTimeout(get(ref(db, `tables/${s.table.key}/meta`)), 6000);
        if (m.exists() && m.val().open !== false) { me = { role: "master" }; startAlerts(); tableScreen(s.table.key, m.val().name || s.table.name, true); return; }
      } catch (e) { offlineMasterMenu(); return; }
    }
    if (isOffline()) { offlineMasterMenu(); return; }
    masterMenu(); return;
  }
  if (db && s && s.role === "player" && s.name) {
    try {
      const snap = await withTimeout(get(ref(db, "sheets/" + slug(s.name))), 6000);
      if (snap.exists()) {
        const nm = snap.val().name || s.name;
        store.set("sheet_" + slug(nm), snap.val());
        if (s.table && s.table.key) {
          const m = await withTimeout(get(ref(db, `tables/${s.table.key}/meta`)), 6000);
          if (m.exists() && m.val().open !== false) { me = { role: "player", key: slug(nm), name: nm }; tableScreen(s.table.key, m.val().name || s.table.name, false); return; }
        }
        playerMenu(nm); return;
      }
    } catch (e) {
      const c = store.get("sheet_" + slug(s.name));
      if (c) { offlinePlayerMenu(c.name || s.name, c); return; }
    }
  }
  loginScreen();
})();
