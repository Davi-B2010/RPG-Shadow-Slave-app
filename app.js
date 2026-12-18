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
const BAR_PER_FRAGMENT = 3;
const CR_RANKS = ["Dormant", "Awakened", "Fallen", "Corrupted", "Great", "Cursed", "Unholy"];
const HUMAN_RANKS = ["Dormant", "Awakened", "Ascended", "Transcendent", "Supreme", "Sacred", "Divine"];
const CR_CLASSES = ["Beast", "Monster", "Demon", "Devil", "Tyrant", "Terror", "Titan"];
const RANK_ALIAS = [["dormant", "dormente", "adormecido"], ["awakened", "desperto", "despertado"], ["fallen", "caido"], ["corrupted", "corrompido"],
  ["great", "grande"], ["cursed", "amaldicoado", "maldito"], ["unholy", "profano", "impuro"]];
const CLASS_ALIAS = [["beast", "besta"], ["monster", "monstro"], ["demon", "demonio"], ["devil", "diabo"], ["tyrant", "tirano"], ["terror"], ["titan", "tita"]];
const findIdx = (txt, alias) => { const t = normTxt(txt); for (let i = 0; i < alias.length; i++) if (alias[i].some(a => t.includes(a))) return i; return -1; };
const fragmentsFor = (rankIdx, classIdx, coreIdx = 0) => (rankIdx < 0 || classIdx < 0 || rankIdx < coreIdx ? 0 : (classIdx + 1) * 2 ** (rankIdx - coreIdx));
const creatureFragments = c => { const t = (c.rank || "") + " " + (c.class || ""); return fragmentsFor(findIdx(t, RANK_ALIAS), findIdx(t, CLASS_ALIAS)); };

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
    { k: "tempHp", l: "PV temporários", t: "number" },
    { k: "sanity", l: "Sanidade (0 a 100)", t: "sanity" },
    { k: "essenceTotal", l: "Essência máxima", t: "number", hideView: true },
    { k: "essenceCurrent", l: "Essência atual", t: "hp", tot: "essenceTotal" },
    { k: "armorClass", l: "Classe de armadura (CA)", t: "number" },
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
    hpTotal: "", hpCurrent: "", sanity: 100, essenceTotal: "", essenceCurrent: "", armorClass: "", personality: "", lore: "", motivation: "", socialClass: "",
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
        if (!confirm(`Excluir a ficha de ${d.name || oldKey}? Ela fica 30 dias na lixeira.`)) return;
        try {
          const pth = `${kind === "npc" ? "npcs" : "sheets"}/${oldKey}`, cur = (await get(ref(db, pth))).val();
          if (cur) await toTrash(kind === "npc" ? "npc" : "sheet", oldKey, d.name || oldKey, cur);
          await remove(ref(db, pth)); toast("Ficha enviada para a lixeira (30 dias).", true); masterMenu();
        }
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
async function restSheet(d, path, kind, R) {
  R = R || await getRest();
  const long = kind === "long", heal = Number(long ? R.longHp : R.shortHp) || 0, pct = (Number(long ? R.longSan : R.shortSan) || 0) / 100;
  const t = Number(d.hpTotal) || 0, c = Number(d.hpCurrent) || 0;
  const s0 = (d.sanity === undefined || d.sanity === null || d.sanity === "") ? 100 : clampN(Number(d.sanity) || 0, 0, 100);
  const hp = t ? Math.min(t, c + heal) : c + heal, san = Math.min(100, Math.round(s0 + s0 * pct));
  const patch = { hpCurrent: hp, sanity: san };
  if (hp > 0 && (Number(d.deathSuccess) || Number(d.deathFail))) { patch.deathSuccess = 0; patch.deathFail = 0; }
  update(ref(db, path), patch)
    .then(() => toast(`Descanso ${long ? "longo" : "curto"}: vida ${c} → ${hp}, sanidade ${s0} → ${san}`, true))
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
    path && h("button", { type: "button", class: "btn small", onclick: async () => { const R = await getRest(); if (confirm(`Descanso curto: +${R.shortHp} de vida e +${R.shortSan}% da sanidade atual. Continuar?`)) restSheet(d, path, "short", R); } }, "Descanso curto"),
    path && h("button", { type: "button", class: "btn small", onclick: async () => { const R = await getRest(); if (confirm(`Descanso longo: +${R.longHp} de vida e +${R.longSan}% da sanidade atual. Continuar?`)) restSheet(d, path, "long", R); } }, "Descanso longo"),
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
          const isHp = f.k === "hpCurrent";
          box.append(row(f.l, h("div", {}, b.el, path && adjuster(delta => {
            if (isHp) { update(ref(db, path), hpPatch(d, delta)).catch(e => toast("Erro: " + e.message)); return; }
            let n = c + delta; n = t ? clampN(n, 0, t) : Math.max(0, n);
            update(ref(db, path), { [f.k]: n }).catch(e => toast("Erro: " + e.message));
          }))));
          if (isHp && ((c === 0 && t > 0) || Number(d.deathSuccess) || Number(d.deathFail))) box.append(row("Testes de morte", deathRow(d, path)));
          break; }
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
      CR_CLASSES.map((c, ci) => { const v = fragmentsFor(ri, ci, core); return h("td", { class: v ? "" : "zero" }, v ? [v.toLocaleString("pt-BR"), h("div", { class: "muted barn" }, `+${(v * BAR_PER_FRAGMENT).toLocaleString("pt-BR")} na barra`)] : "—"); })));
    tableBox.replaceChildren(h("table", { class: "ftab" }, h("thead", {}, head), h("tbody", {}, rows)));
  };
  let best = {};
  const drawList = () => {
    const keys = Object.keys(best).sort();
    listBox.replaceChildren(...(keys.length ? keys.map(k => {
      const c = best[k], t = (c.rank || "") + " " + (c.class || ""), ri = findIdx(t, RANK_ALIAS), ci = findIdx(t, CLASS_ALIAS), v = fragmentsFor(ri, ci, core);
      return h("div", { class: "vrow" }, h("div", { class: "k" }, c.name || k), h("div", { class: "v" },
        ri < 0 || ci < 0 ? h("span", { class: "muted" }, "Defina ranque e classe na ficha da criatura") : (v ? `${v.toLocaleString("pt-BR")} fragmentos (+${(v * BAR_PER_FRAGMENT).toLocaleString("pt-BR")} na barra)` : "0 (ranque abaixo do núcleo)"),
        h("span", { class: "muted" }, ri < 0 || ci < 0 ? "" : `  · ${CR_RANKS[ri]} ${CR_CLASSES[ci]}`)));
    }) : [h("div", { class: "muted" }, "Nenhuma criatura no bestiário ainda.")]));
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Fragmentos de alma"),
    h("div", { class: "info" }, "Cada fragmento de alma carrega 3 fragmentos na barra de fragmentos da ficha (a barra vai de 0 a 1000)."),
    h("div", { class: "field" }, h("label", {}, "Ranque do núcleo de quem derrota a criatura"), sel), tableBox,
    h("p", { class: "muted" }, "Regra do livro: a classe define quantos núcleos a criatura tem (Beast 1 … Titan 7). Uma criatura do mesmo ranque do seu núcleo dá 1 fragmento por núcleo, e cada ranque acima dobra o valor. Criaturas de ranque menor não dão nada. Os valores de Cursed e Unholy seguem esse mesmo dobro (não aparecem nos trechos pesquisados)."),
    h("h3", { style: "margin:18px 0 8px;color:#ff8a93" }, "Criaturas do seu bestiário"), listBox,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: bestiaryMenu }, "← Bestiário"))));
  drawTable(); drawList();
  listen("bestiary", v => { best = v || {}; drawList(); });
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
  me = { role: "master" }; sess.set(me); startAlerts(); refreshMasterCache(); purgeTrash();
  alertBox = h("div"); renderAlerts();
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Painel do Mestre"), alertBox, h("div", { class: "menu" },
    menuBtn("1 · Criar ficha de Player", () => sheetForm({ kind: "player", title: "Nova ficha de Player", submitLabel: "Criar ficha" })),
    menuBtn("2 · Criar ficha de NPC", () => sheetForm({ kind: "npc", title: "Nova ficha de NPC", submitLabel: "Criar ficha" })),
    menuBtn("3 · Criar mesa de jogo", createTableScreen),
    menuBtn("4 · Editar fichas", () => sheetPicker("edit")),
    menuBtn("5 · Olhar fichas", () => sheetPicker("view")),
    menuBtn("6 · Bestiário", bestiaryMenu),
    menuBtn("7 · Notas do Mestre", masterNotesMenu),
    menuBtn("8 · Configurar descansos", restSettingsScreen),
    menuBtn("9 · Lixeira", trashScreen),
    menuBtn("10 · Backup das fichas", backupScreen),
    menuBtn("11 · Sair do modo Mestre", logout))));
}
function logout() { stopAlerts(); sess.clear(); loginScreen(); }

/* ============ Cores de token, PV temporários, testes de morte, descansos e lixeira ============ */
const TOKEN_PALETTE = ["#e53935", "#1e88e5", "#43a047", "#fdd835", "#8e24aa", "#fb8c00", "#00acc1", "#d81b60", "#ffffff", "#8d6e63",
  "#00e676", "#5c6bc0", "#c0ca33", "#ff7043", "#26c6da", "#ab47bc", "#ffa000", "#00897b", "#ec407a", "#29b6f6", "#9ccc65", "#7e57c2", "#ef9a9a", "#6d4c41"];
const rgbOf = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const cdist = (a, b) => { const x = rgbOf(a), y = rgbOf(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
function hslHex(hh, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = x => Math.round(255 * x).toString(16).padStart(2, "0");
  return "#" + to(f(0)) + to(f(8)) + to(f(4));
}
// Escolhe uma cor que se distinga de todas as já usadas (se a paleta acabar, gera novas pelo círculo de cores).
function pickColor(used) {
  const u = (used || []).filter(c => /^#[0-9a-f]{6}$/i.test(c || ""));
  const far = (c, th) => u.every(x => cdist(c, x) >= th);
  for (const th of [90, 60, 35]) {
    for (const c of TOKEN_PALETTE) if (far(c, th)) return c;
    for (let i = 0; i < 80; i++) { const c = hslHex((i * 137.508) % 360, 72, 52); if (far(c, th)) return c; }
  }
  return TOKEN_PALETTE[u.length % TOKEN_PALETTE.length];
}

// Dano gasta primeiro os PV temporários; ao voltar a ter vida, os testes de morte zeram.
function hpPatch(d, delta) {
  const max = Number(d.hpTotal) || 0, cur = Number(d.hpCurrent) || 0, temp = Number(d.tempHp) || 0;
  let nc = cur, nt = temp;
  if (delta < 0) { const lose = -delta, absorbed = Math.min(nt, lose); nt -= absorbed; nc = Math.max(0, cur - (lose - absorbed)); }
  else nc = max ? Math.min(max, cur + delta) : cur + delta;
  const p = { hpCurrent: nc, tempHp: nt };
  if (nc > 0 && (Number(d.deathSuccess) || Number(d.deathFail))) { p.deathSuccess = 0; p.deathFail = 0; }
  return p;
}
function deathRow(d, path) {
  const sc = clampN(Number(d.deathSuccess) || 0, 0, 3), fl = clampN(Number(d.deathFail) || 0, 0, 3);
  const boxes = (n, key, cls) => h("span", { class: "dts " + cls }, [0, 1, 2].map(i => h("button", { type: "button", class: "dt" + (i < n ? " on" : ""), disabled: !path,
    title: key === "deathSuccess" ? "Sucesso" : "Falha",
    onclick: () => update(ref(db, path), { [key]: i < n ? i : i + 1 }).catch(e => toast("Erro: " + e.message)) }, i < n ? "●" : "○")));
  return h("div", {}, h("div", { class: "row", style: "flex-wrap:wrap;gap:12px" }, h("span", {}, "Sucessos ", boxes(sc, "deathSuccess", "ok")), h("span", {}, "Falhas ", boxes(fl, "deathFail", "bad")),
    path && (sc || fl) ? h("button", { type: "button", class: "btn small noprint", onclick: () => update(ref(db, path), { deathSuccess: 0, deathFail: 0 }).catch(() => {}) }, "Zerar") : null),
    fl >= 3 ? h("b", { style: "color:#ff6b75" }, "☠ Morto") : sc >= 3 ? h("b", { style: "color:#59c45f" }, "Estabilizado") : null);
}

const REST_DEFAULT = { shortHp: 50, shortSan: 50, longHp: 70, longSan: 70 };
async function getRest() {
  try { const s = await withTimeout(get(ref(db, "settings/rest")), 4000); return { ...REST_DEFAULT, ...(s.val() || {}) }; }
  catch (e) { return { ...REST_DEFAULT }; }
}
async function restSettingsScreen() {
  const R = await getRest();
  const num = v => h("input", { type: "number", min: "0", step: "1", value: String(v) });
  const f = { shortHp: num(R.shortHp), shortSan: num(R.shortSan), longHp: num(R.longHp), longSan: num(R.longSan) }, msg = h("div", { class: "muted", style: "margin-top:8px" });
  const field = (label, el) => h("div", { class: "field" }, h("label", {}, label), el);
  const read = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, Math.max(0, Number(el.value) || 0)]));
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Configurar descansos"),
    h("p", { class: "muted" }, "Defina quanto cada descanso recupera. A vida sobe um valor fixo; a sanidade sobe uma porcentagem do valor atual (limitada a 100)."),
    h("div", { class: "card" }, h("h3", {}, "Descanso curto"), field("Vida recuperada", f.shortHp), field("Sanidade recuperada (% da sanidade atual)", f.shortSan)),
    h("div", { class: "card" }, h("h3", {}, "Descanso longo"), field("Vida recuperada", f.longHp), field("Sanidade recuperada (% da sanidade atual)", f.longSan)),
    h("div", { class: "actions" },
      h("button", { class: "btn primary", onclick: () => set(ref(db, "settings/rest"), read()).then(() => { msg.textContent = "Descansos salvos."; }).catch(e => { msg.textContent = "Erro: " + e.message; }) }, "Salvar"),
      h("button", { class: "btn", onclick: () => { Object.entries(REST_DEFAULT).forEach(([k, v]) => { f[k].value = String(v); }); msg.textContent = "Valores padrão carregados. Toque em Salvar para aplicar."; } }, "Voltar ao padrão"),
      h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre")), msg));
}

/* ----- lixeira (30 dias) ----- */
const TRASH_DAYS = 30;
const TRASH_LABEL = { sheet: "Ficha de jogador", npc: "Ficha de NPC", creature: "Criatura do bestiário", mtext: "Nota de texto", mimage: "Imagem das notas" };
async function toTrash(kind, key, name, data) {
  const id = "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
  await set(ref(db, "trashData/" + id), { data });
  await set(ref(db, "trash/" + id), { kind, key, name: String(name || key).slice(0, 80), t: Date.now() });
}
async function purgeTrash() {
  if (!db || isOffline()) return;
  try {
    const v = (await withTimeout(get(ref(db, "trash")), 8000)).val() || {}, lim = Date.now() - TRASH_DAYS * 864e5, up = {};
    Object.entries(v).forEach(([id, it]) => { if (!it || (Number(it.t) || 0) < lim) { up["trash/" + id] = null; up["trashData/" + id] = null; } });
    if (Object.keys(up).length) await update(ref(db), up);
  } catch (e) {}
}
const trashPath = (kind, key) => ({ sheet: `sheets/${key}`, npc: `npcs/${key}`, creature: `bestiary/${key}`, mtext: `masterNotes/texts/${key}`, mimage: `masterNotes/images/${key}` })[kind];
async function restoreTrash(id, it) {
  const data = ((await get(ref(db, "trashData/" + id))).val() || {}).data;
  if (data == null) throw new Error("dados não encontrados");
  const target = trashPath(it.kind, it.key), up = {};
  if ((await get(ref(db, target))).exists() && !confirm(`Já existe um item com esse nome (“${it.name}”). Substituir pelo item da lixeira?`)) return false;
  if (it.kind === "mimage") { up[`masterNotes/images/${it.key}`] = data.meta; up[`masterNotes/imageData/${it.key}`] = { data: data.full }; }
  else up[target] = data;
  up["trash/" + id] = null; up["trashData/" + id] = null;
  await update(ref(db), up); return true;
}
function trashScreen() {
  const box = h("div"), msg = h("div", { class: "err" });
  let items = {};
  const draw = () => {
    const ids = Object.keys(items).sort((a, b) => (Number(items[b].t) || 0) - (Number(items[a].t) || 0));
    box.replaceChildren(...(ids.length ? ids.map(id => {
      const it = items[id], left = Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - (Number(it.t) || 0)) / 864e5));
      return h("div", { class: "li" }, h("b", {}, it.name || it.key), h("div", { class: "muted" }, `${TRASH_LABEL[it.kind] || it.kind} · excluído em ${new Date(Number(it.t) || 0).toLocaleDateString("pt-BR")} · some em ${left} dia(s)`),
        h("div", { class: "actions" },
          h("button", { class: "btn small primary", onclick: async () => { msg.textContent = ""; try { if (await restoreTrash(id, it)) toast("Item restaurado.", true); } catch (e) { msg.textContent = "Erro ao restaurar: " + e.message; } } }, "Restaurar"),
          h("button", { class: "btn small danger", onclick: async () => { if (confirm("Excluir de vez? Isso não pode ser desfeito.")) await update(ref(db), { ["trash/" + id]: null, ["trashData/" + id]: null }).catch(() => {}); } }, "Excluir de vez")));
    }) : [h("div", { class: "muted" }, "A lixeira está vazia.")]));
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Lixeira"),
    h("p", { class: "muted" }, `Fichas, criaturas, notas e imagens excluídas ficam aqui por ${TRASH_DAYS} dias e depois somem sozinhas.`), box, msg,
    h("div", { class: "actions" },
      h("button", { class: "btn danger", onclick: async () => { if (!Object.keys(items).length || !confirm("Esvaziar a lixeira? Isso não pode ser desfeito.")) return;
        const up = {}; Object.keys(items).forEach(id => { up["trash/" + id] = null; up["trashData/" + id] = null; }); await update(ref(db), up).catch(() => {}); } }, "Esvaziar lixeira"),
      h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre"))));
  purgeTrash();
  listen("trash", v => { items = v || {}; draw(); });
}

/* ============ Notas do Mestre (imagens e textos) ============ */
function masterNotesMenu() {
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Notas do Mestre"),
    h("p", { class: "muted" }, "Um espaço só seu para guardar imagens de referência e anotações de texto."),
    h("div", { class: "menu" },
      menuBtn("🖼 Adicionar imagens", masterImages),
      menuBtn("📝 Adicionar notas de texto", masterTexts),
      menuBtn("← Painel do Mestre", masterMenu))));
}
function masterImages() {
  const grid = h("div", { class: "igrid" }), msg = h("div", { class: "muted", style: "margin-top:8px" });
  const title = h("input", { type: "text", maxlength: "60", placeholder: "Título (opcional; sem título usa o nome do arquivo)" });
  const file = h("input", { type: "file", accept: "image/*", multiple: true });
  let items = {};
  const draw = () => {
    const ids = Object.keys(items).sort((a, b) => (Number(items[b].t) || 0) - (Number(items[a].t) || 0));
    grid.replaceChildren(...(ids.length ? ids.map(id => h("button", { type: "button", class: "ithumb", onclick: () => viewMasterImage(id, items[id]) },
      okImg(items[id].thumb) ? h("img", { src: items[id].thumb, alt: "" }) : null, h("span", {}, items[id].title || "Imagem"))) : [h("div", { class: "muted" }, "Nenhuma imagem guardada ainda.")]));
  };
  file.addEventListener("change", async () => {
    const fs = [...file.files]; file.value = ""; if (!fs.length) return;
    msg.textContent = `Enviando ${fs.length} imagem(ns)…`; let n = 0;
    for (const f of fs) {
      try {
        const data = await fileToDataUrl(f, 1200, 400000), thumb = await fileToDataUrl(f, 240, 30000);
        const id = "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
        await set(ref(db, `masterNotes/imageData/${id}`), { data });
        await set(ref(db, `masterNotes/images/${id}`), { title: (title.value.trim() || f.name.replace(/\.[^.]+$/, "")).slice(0, 60), thumb, t: Date.now() });
        n++;
      } catch (e) { msg.textContent = "Erro com " + f.name + ": " + (e && e.message ? e.message : e); }
    }
    if (n) { msg.textContent = `${n} imagem(ns) adicionada(s).`; title.value = ""; }
  });
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Adicionar imagens"),
    h("div", { class: "card" }, h("h3", {}, "Nova imagem"),
      h("div", { class: "field" }, h("label", {}, "Título"), title),
      h("div", { class: "field" }, h("label", {}, "Escolher imagem(ns) — pode selecionar várias"), file), msg),
    h("h3", { style: "margin:16px 0 10px;color:#ff8a93" }, "Imagens guardadas"), grid,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: masterNotesMenu }, "← Notas do Mestre"))));
  listen("masterNotes/images", v => { items = v || {}; draw(); });
}
function viewMasterImage(id, it) {
  const body = h("div", { class: "mbody" }, h("div", { class: "muted" }, "Carregando…"));
  const close = () => ov.remove();
  const ov = h("div", { class: "overlay show" }, h("div", { class: "modal" },
    h("div", { class: "mhead" }, h("b", {}, it.title || "Imagem"), h("button", { class: "x", "aria-label": "Fechar", onclick: close }, "×")), body));
  document.body.append(ov);
  get(ref(db, `masterNotes/imageData/${id}`)).then(sn => {
    const d = sn.val() && sn.val().data;
    body.replaceChildren(okImg(d) ? h("img", { class: "showimg", src: d, alt: "" }) : h("div", { class: "muted" }, "Imagem não encontrada."),
      h("div", { class: "actions", style: "margin-top:12px" }, h("button", { class: "btn small danger", onclick: async () => {
        if (!confirm("Excluir esta imagem? Ela fica 30 dias na lixeira.")) return;
        try { await toTrash("mimage", id, it.title || "Imagem", { meta: it, full: d }); await update(ref(db), { [`masterNotes/images/${id}`]: null, [`masterNotes/imageData/${id}`]: null }); close(); } catch (e) { toast("Erro: " + e.message); }
      } }, "Excluir imagem")));
  }).catch(e => { body.replaceChildren(h("div", { class: "err" }, "Erro: " + e.message)); });
}
function masterTexts() {
  const list = h("div", { class: "menu" });
  let items = {};
  const draw = () => {
    const ids = Object.keys(items).sort((a, b) => (Number(items[b].t) || 0) - (Number(items[a].t) || 0));
    list.replaceChildren(...(ids.length ? ids.map(id => h("button", { class: "btn", style: "text-align:left", onclick: () => noteEditor(id, items[id]) },
      h("b", {}, items[id].title || "Sem título"), h("div", { class: "muted", style: "margin-top:4px;white-space:normal" }, String(items[id].text || "").slice(0, 90))))
      : [h("div", { class: "muted" }, "Nenhuma nota guardada ainda.")]));
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Adicionar notas de texto"),
    h("div", { class: "actions", style: "margin-bottom:14px" }, h("button", { class: "btn primary", onclick: () => noteEditor(null, null) }, "+ Nova nota de texto")),
    list, h("div", { class: "actions" }, h("button", { class: "btn", onclick: masterNotesMenu }, "← Notas do Mestre"))));
  listen("masterNotes/texts", v => { items = v || {}; draw(); });
}
function noteEditor(id, note) {
  const title = h("input", { type: "text", maxlength: "80", value: (note && note.title) || "", placeholder: "Título da nota" });
  const text = h("textarea", { rows: "14", placeholder: "Escreva a nota…" }, (note && note.text) || "");
  const err = h("div", { class: "err" });
  const nid = id || "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
  const save = async () => {
    if (!title.value.trim() && !text.value.trim()) { err.textContent = "Escreva um título ou um texto."; return; }
    try {
      await set(ref(db, `masterNotes/texts/${nid}`), { title: title.value.trim() || "Sem título", text: text.value, t: Date.now() });
      toast("Nota salva.", true); masterTexts();
    } catch (e) { err.textContent = "Erro ao salvar: " + e.message; }
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, id ? "Editar nota" : "Nova nota de texto"),
    h("div", { class: "field" }, h("label", {}, "Título"), title), h("div", { class: "field" }, h("label", {}, "Texto"), text), err,
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: save }, "Salvar nota"),
      h("button", { class: "btn", onclick: masterTexts }, "Cancelar"),
      id && h("button", { class: "btn danger", onclick: async () => {
        if (!confirm("Excluir esta nota? Ela fica 30 dias na lixeira.")) return;
        try { await toTrash("mtext", id, title.value.trim() || (note && note.title) || "Nota", { title: (note && note.title) || title.value.trim() || "Sem título", text: (note && note.text) || "", t: (note && note.t) || Date.now() }); await remove(ref(db, `masterNotes/texts/${id}`)); toast("Nota enviada para a lixeira (30 dias).", true); masterTexts(); } catch (e) { err.textContent = "Erro: " + e.message; }
      } }, "Excluir nota"))));
}

function backupScreen() {
  const st = h("div", { class: "muted", style: "margin-top:12px" });
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "hidden" });
  const download = async () => {
    try {
      const [a, b, c, mn, se] = await Promise.all(["sheets", "npcs", "bestiary", "masterNotes", "settings"].map(p => get(ref(db, p))));
      const data = { app: "shadow-slave-rpg", versao: 2, data: new Date().toISOString(), sheets: a.val() || {}, npcs: b.val() || {}, bestiary: c.val() || {}, masterNotes: mn.val() || {}, settings: se.val() || {} };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      const el = h("a", { href: url, download: `backup-shadow-slave-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      st.textContent = `Backup baixado: ${Object.keys(data.sheets).length} fichas de jogador, ${Object.keys(data.npcs).length} NPCs e ${Object.keys(data.bestiary).length} criaturas, mais as Notas do Mestre.`;
    } catch (e) { st.textContent = "Erro ao gerar o backup: " + e.message; }
  };
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.app !== "shadow-slave-rpg") throw new Error("arquivo de backup inválido.");
      const up = {};
      for (const sec of ["sheets", "npcs", "bestiary"]) for (const [k, v] of Object.entries(data[sec] || {})) if (/^[A-Za-z0-9_-]{1,80}$/.test(k)) up[`${sec}/${k}`] = v;
      const mnb = data.masterNotes || {};
      for (const grp of ["texts", "images", "imageData"]) for (const [k, v] of Object.entries(mnb[grp] || {})) if (/^[A-Za-z0-9_-]{1,80}$/.test(k)) up[`masterNotes/${grp}/${k}`] = v;
      if (data.settings && data.settings.rest && typeof data.settings.rest === "object") up["settings/rest"] = data.settings.rest;
      if (!confirm(`Restaurar ${Object.keys(up).length} itens do backup? Fichas com o mesmo nome serão substituídas.`)) return;
      await update(ref(db), up);
      st.textContent = `Backup restaurado (${Object.keys(up).length} itens).`;
    } catch (e) { st.textContent = "Erro ao restaurar: " + e.message; }
  });
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Backup das fichas"),
    h("p", { class: "muted" }, "Baixe um arquivo com todas as fichas de jogadores, NPCs, o bestiário e as Notas do Mestre (textos e imagens). Guarde-o em local seguro. Para voltar tudo, use “Restaurar backup”."),
    h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: download }, "Baixar backup"),
      h("button", { class: "btn", onclick: () => fileIn.click() }, "Restaurar backup"), fileIn,
      h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre")), st));
}

const CREATURE_SCHEMA = [
  { title: "Criatura do Pesadelo", fields: [
    { k: "image", l: "Imagem", t: "image" }, { k: "name", l: "Nome" }, { k: "class", l: "Classe" }, { k: "rank", l: "Ranque" },
    { k: "desc", l: "Descrição", t: "area", rows: 6 },
    { k: "hpTotal", l: "HP total", t: "number" }, { k: "hpCurrent", l: "HP atual", t: "hp" },
    { k: "armorClass", l: "Classe de armadura (CA)", t: "number" }] },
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
  const d = initial ? clone(initial) : { image: "", name: "", class: "", rank: "", desc: "", hpTotal: "", hpCurrent: "", armorClass: "", powers: [] };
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
        if (!confirm(`Excluir ${d.name} do bestiário? Ela fica 30 dias na lixeira.`)) return;
        try {
          const cur = (await get(ref(db, "bestiary/" + oldKey))).val();
          if (cur) await toTrash("creature", oldKey, d.name || oldKey, cur);
          await remove(ref(db, "bestiary/" + oldKey)); toast("Criatura enviada para a lixeira (30 dias).", true); bestiaryMenu();
        } catch (e) { err.textContent = "Erro: " + e.message; }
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
      row("Fragmentos de alma", creatureFragments(d) ? `${creatureFragments(d).toLocaleString("pt-BR")} (+${(creatureFragments(d) * BAR_PER_FRAGMENT).toLocaleString("pt-BR")} na barra da ficha, para um núcleo Dormant)` : "—"),
      row("Descrição", h("div", { class: "pre" }, d.desc || "—")),
      row("Classe de armadura", d.armorClass === undefined || d.armorClass === null || d.armorClass === "" ? "—" : String(d.armorClass)),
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
  me = { role: "player", key: slug(name), name }; sess.set(me);
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Olá, " + name), h("div", { class: "menu" },
    menuBtn("1 · Olhar ficha", playerSheet),
    menuBtn("2 · Entrar em uma mesa", joinScreen),
    menuBtn("3 · Sair do modo jogador", logout))));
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
  let multi = new Set(), selStart = null, selBox = null, lastCombatJ = "", lastSelSig = "", fullOn = false;
  let status = {}, paint = {}, brushPts = null, brushColor = "#ffd400", brushSize = 0.02, view = { z: 1, x: 0, y: 0 }, panStart = null;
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
  const sideSheets = h("div", { class: "btns" }), sideOnline = h("div", { class: "btns" });
  const showBtn = h("button", { type: "button", class: "btn small hidden", style: "margin-top:8px", onclick: () => lastShowData && openShow(lastShowData) }, "🖼 Rever imagem do mestre");
  const bsearch = h("input", { type: "text", placeholder: "Pesquisar criatura…", oninput: () => drawBestiary() });
  const bres = h("div", { class: "btns bscroll", style: "margin-top:8px" });
  const panel = h("div", { class: "card hidden" });
  const selPanel = h("div", { class: "card hidden" });
  const combatList = h("div"), amtIn = h("input", { type: "number", min: "1", value: "1", style: "max-width:80px" });
  const fsBar = h("div", { class: "fsbar" });
  const condBox = h("div", { class: "field" });
  const durIn = h("input", { type: "number", min: "1", placeholder: "Sem limite", style: "max-width:120px" });
  const roundLbl = h("span", { class: "muted", style: "white-space:nowrap" }, "Rodada 0");
  img.addEventListener("load", () => drawFx());

  /* ---------- saída ---------- */
  const clearPaths = key => ({
    [`${base}/tokens/p_${key}/conds`]: null, [`${base}/tokens/p_${key}/dur`]: null,
    [`sheets/${key}/conds`]: null, [`sheets/${key}/dur`]: null,
    [`${base}/status/${key}`]: null });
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
      drag = null; preview = null; brushPts = null; panStart = null;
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

  const pt = e => {
    const r = layer.getBoundingClientRect();
    return { x: clampN((e.clientX - r.left) / r.width, 0, 1), y: clampN((e.clientY - r.top) / r.height, 0, 1) };
  };
  const startPan = e => { panStart = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; try { layer.setPointerCapture(e.pointerId); } catch (_) {} };
  layer.addEventListener("pointerdown", e => {
    if (tool === "pan") { e.preventDefault(); startPan(e); return; }
    if (tool === "move") { if (gm && e.target === layer) select(null); if (view.z > 1 && e.target === layer) startPan(e); return; }
    if (tool === "select") { if (!gm) return; e.preventDefault(); try { layer.setPointerCapture(e.pointerId); } catch (_) {} selStart = pt(e); showSelBox(selStart, selStart); return; }
    if (!gm && tool !== "ruler") return;
    e.preventDefault(); try { layer.setPointerCapture(e.pointerId); } catch (_) {}
    const p = pt(e);
    if (tool === "ping") { set(ref(db, `${base}/ping`), { id: Date.now().toString(36), x: p.x, y: p.y }).catch(err); return; }
    if (tool === "brush") { brushPts = [[p.x, p.y]]; drawFx(); return; }
    ruler = null; preview = { kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y }; drawFx();
  });
  layer.addEventListener("pointermove", e => {
    if (panStart) { view.x = panStart.vx + e.clientX - panStart.x; view.y = panStart.vy + e.clientY - panStart.y; applyView(); return; }
    if (selStart) { showSelBox(selStart, pt(e)); return; }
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
  const showSelBox = (a, b) => {
    if (!selBox) { selBox = h("div", { class: "selbox" }); layer.append(selBox); }
    selBox.style.display = "block";
    selBox.style.left = Math.min(a.x, b.x) * 100 + "%"; selBox.style.top = Math.min(a.y, b.y) * 100 + "%";
    selBox.style.width = Math.abs(a.x - b.x) * 100 + "%"; selBox.style.height = Math.abs(a.y - b.y) * 100 + "%";
  };
  function finishSelect(e) {
    const a = selStart, b = pt(e); selStart = null; if (selBox) selBox.style.display = "none";
    const tiny = Math.hypot((b.x - a.x) * stage.clientWidth, (b.y - a.y) * stage.clientHeight) < 6;
    const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
    multi.clear();
    if (!tiny) Object.entries(tokens).forEach(([id, t]) => { if (!t) return; const x = Number(t.x) || 0.5, y = Number(t.y) || 0.5; if (x >= x1 && x <= x2 && y >= y1 && y <= y2) multi.add(id); });
    renderTokens();
  }
  const endDraw = e => {
    if (selStart) { finishSelect(e); return; }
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
  const pathD = (pts, W, H) => {
    if (pts.length === 1) return `M${pts[0][0] * W},${pts[0][1] * H} l0.01,0`;
    let d = `M${pts[0][0] * W},${pts[0][1] * H}`;
    for (let i = 1; i < pts.length - 1; i++) d += ` Q${pts[i][0] * W},${pts[i][1] * H} ${(pts[i][0] + pts[i + 1][0]) / 2 * W},${(pts[i][1] + pts[i + 1][1]) / 2 * H}`;
    const l = pts[pts.length - 1]; return d + ` L${l[0] * W},${l[1] * H}`;
  };
  // marca-texto: tinta bem transparente, com borda levemente irregular e um contorno suave (sem brilho)
  function paintEls(strokes, W, H) {
    if (!strokes.length) return [];
    const area = { filterUnits: "userSpaceOnUse", x: 0, y: 0, width: W, height: H };
    const soft = S("filter", { id: "phalo", ...area }); soft.append(S("feGaussianBlur", { stdDeviation: W * 0.004 }));
    const rough = S("filter", { id: "prough", ...area });
    rough.append(S("feTurbulence", { type: "fractalNoise", baseFrequency: "0.03", numOctaves: "2", seed: "7", result: "n" }),
      S("feDisplacementMap", { in: "SourceGraphic", in2: "n", scale: W * 0.01, xChannelSelector: "R", yChannelSelector: "G", result: "d" }),
      S("feGaussianBlur", { in: "d", stdDeviation: 0.8 }));
    const defs = S("defs"); defs.append(soft, rough);
    const gH = S("g", { filter: "url(#phalo)" }), gB = S("g", { filter: "url(#prough)" });
    strokes.forEach(st => {
      const c = HEX.test(st.c || "") ? st.c : "#ffd400", w = clampN(Number(st.w) || 0.02, 0.003, 0.08) * W, d = pathD(st.pts, W, H);
      const b = { d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round", stroke: c };
      gH.append(S("path", { ...b, "stroke-width": w * 1.35, opacity: 0.07 }));
      gB.append(S("path", { ...b, "stroke-width": w, opacity: 0.2 }));
    });
    return [defs, gH, gB];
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
  function renderTokens() {
    const seen = {};
    for (const [id, t] of Object.entries(tokens)) {
      if (!t) continue;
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
      el.children[1].textContent = t.name || "";
      renderDots(el.children[2], t.conds);
      el.classList.toggle("canmove", canMove(t)); el.classList.toggle("sel", selected === id);
      el.classList.toggle("msel", multi.has(id)); el.classList.toggle("grouped", !!t.grp);
      el.style.opacity = t.kind === "player" && !online[id.slice(2)] ? "0.5" : "";
    }
    for (const id of Object.keys(tokEls)) if (!seen[id]) { tokEls[id].remove(); delete tokEls[id]; multi.delete(id); if (selected === id) select(null); }
    if (gm && selected && tokens[selected]) {
      const j = JSON.stringify([tokens[selected].conds || {}, tokens[selected].dur || {}]);
      if (j !== lastCondJ) { lastCondJ = j; drawConds(); }
    }
    if (gm) {
      const sg = multi.size + "|" + [...multi].map(k => (tokens[k] && tokens[k].grp) || "").join(",");
      if (sg !== lastSelSig) { lastSelSig = sg; drawSelPanel(); }
      drawCombat();
    }
  }
  const moversFor = id => {
    const set0 = new Set([id]);
    if (multi.has(id)) multi.forEach(m => set0.add(m));
    const grps = new Set([...set0].map(k => tokens[k] && tokens[k].grp).filter(Boolean));
    if (grps.size) Object.entries(tokens).forEach(([k, t]) => { if (t && grps.has(t.grp)) set0.add(k); });
    return [...set0].filter(k => tokens[k]);
  };
  const batchPos = ids => {
    const up = {}; ids.forEach(m => { up[`${base}/tokens/${m}/x`] = tokens[m].x; up[`${base}/tokens/${m}/y`] = tokens[m].y; });
    return update(ref(db), up).catch(() => {});
  };
  function bindToken(el, id) {
    let st = null, did = false, movers = [id], starts = {};
    el.addEventListener("pointerdown", e => {
      const t = tokens[id]; if (!t) return;
      if (gm && e.shiftKey) { if (multi.has(id)) multi.delete(id); else multi.add(id); renderTokens(); return; }
      if (gm) select(id);
      if (!canMove(t)) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId); drag = id; did = false; st = { x: Number(t.x) || 0.5, y: Number(t.y) || 0.5 };
      movers = gm ? moversFor(id) : [id]; starts = {};
      movers.forEach(m => { starts[m] = { x: Number(tokens[m].x) || 0.5, y: Number(tokens[m].y) || 0.5 }; });
    });
    el.addEventListener("pointermove", e => {
      if (drag !== id) return;
      const p = pt(e);
      if (!did) { if (Math.hypot((p.x - st.x) * stage.clientWidth, (p.y - st.y) * stage.clientHeight) < 4) return; did = true; }
      const dx = p.x - st.x, dy = p.y - st.y;
      movers.forEach(m => {
        const nx = clampN(starts[m].x + dx, 0, 1), ny = clampN(starts[m].y + dy, 0, 1); tokens[m].x = nx; tokens[m].y = ny;
        const e2 = tokEls[m]; if (e2) { e2.style.left = nx * 100 + "%"; e2.style.top = ny * 100 + "%"; }
      });
      const now = Date.now(); if (now - lastW > 90) { lastW = now; batchPos(movers); }
    });
    const end = () => { if (drag !== id) return; drag = null; if (!did) return; batchPos(movers); };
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
      t.nkey && h("button", { class: "btn small", style: "margin-bottom:8px", onclick: () => showSheet("npc", t.nkey) }, "Ficha do NPC"),
      t.grp && h("button", { class: "btn small", style: "margin-bottom:8px", onclick: () => update(ref(db), { [`${base}/tokens/${id}/grp`]: null }).catch(err) }, "Sair do grupo"),
      t.kind === "custom" && h("button", { class: "btn small danger", onclick: () => { remove(ref(db, `${base}/tokens/${id}`)); select(null); } }, "Excluir token"));
    lastCondJ = JSON.stringify([t.conds || {}, t.dur || {}]); drawConds();
  }
  function newTokenModal() {
    let color = pickColor(usedColors());
    const name = h("input", { type: "text", maxlength: "20", placeholder: "Nome do token" });
    const col = h("input", { type: "color", value: color, oninput: e => { color = e.target.value; } });
    const size = h("input", { type: "range", min: "2", max: "20", step: "0.5", value: "5" });
    const create = () => {
      const id = "c_" + Date.now().toString(36), k = Object.keys(tokens).length;
      set(ref(db, `${base}/tokens/${id}`), { kind: "custom", ...rollPirate(), name: name.value.trim() || "Token", color, size: Number(size.value), x: 0.12 + (k % 8) * 0.1, y: Math.min(0.9, 0.15 + Math.floor(k / 8) * 0.14) })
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
      if (!d) return h("div", {}, "Ficha não encontrada.");
      const view = sheetView(d, (kind === "npc" ? "npcs/" : "sheets/") + key, false, true);
      return kind === "npc" ? h("div", {}, h("button", { type: "button", class: "btn small primary", style: "margin-bottom:10px", onclick: () => addNpc(key, d) }, "+ Criar token deste NPC no mapa"), view) : view;
    };
    const d = (kind === "npc" ? caches.npcs : caches.sheets)[key];
    openModal(d ? d.name : key, live(), live);
  }
  function drawSideSheets() {
    if (gm) {
      const mk = (title, data, kind) => [h("h3", {}, title), ...Object.keys(data).sort().map(k => {
        const open = h("button", { class: "btn small withav", style: kind === "npc" ? "flex:1;text-align:left" : "", onclick: () => showSheet(kind, k) },
          avatar(data[k].portraitThumb, data[k].name, 22), data[k].name || k);
        return kind === "npc" ? h("div", { class: "row" }, open, h("button", { class: "btn small", title: "Criar token deste NPC no mapa", onclick: () => addNpc(k, data[k]) }, "+ Token")) : open;
      })];
      sideSheets.replaceChildren(...mk("Jogadores", caches.sheets, "player"), ...mk("NPCs", caches.npcs, "npc"));
    } else {
      const d = caches.sheets[me.key];
      sideSheets.replaceChildren(d ? h("button", { class: "btn withav", onclick: () => showSheet("player", me.key) }, avatar(d.portraitThumb, d.name, 26), d.name || me.name) : h("div", { class: "muted" }, "…"));
    }
    refreshModal();
  }
  function drawOnline() {
    const es = Object.entries(online).filter(([, n]) => n);
    sideOnline.replaceChildren(...(es.length ? es.map(([k, n]) => { const nm = typeof n === "string" ? n : k; return h("div", { class: "row" },
      avatar((caches.sheets[k] || {}).portraitThumb, nm, 22),
      h("span", { style: "flex:1" }, nm, status[k] && h("span", { class: "tagaway" }, " 💤 ausente")),
      gm && h("button", { class: "btn small danger", onclick: () => { if (confirm("Expulsar " + nm + " da mesa?")) kick(k); } }, "Expulsar")); })
      : [h("div", { class: "muted" }, "Ninguém online.")]));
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
    const ms = Object.entries(caches.bestiary).filter(([k, c]) => !q || normTxt((c && c.name) || k).includes(q))
      .sort((a, b) => String((a[1] && a[1].name) || a[0]).localeCompare(String((b[1] && b[1].name) || b[0])));
    bres.replaceChildren(...(ms.length ? ms.map(([k, c]) => h("button", { type: "button", class: "btn small", onclick: () => addCreature(k, c) },
      "+ " + (c.name || k) + (c.rank ? " · " + c.rank : "")))
      : [h("div", { class: "muted" }, q ? "Nenhuma criatura encontrada." : "O bestiário está vazio.")]));
  }
  function addCreature(key, c) {
    const n = Object.values(tokens).filter(t => t && t.bkey === key).length;
    const k = Object.keys(tokens).length;
    const nm = String(c.name || key), id = "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    set(ref(db, `${base}/tokens/${id}`), { kind: "custom", ...rollPirate(), bkey: key, name: n ? `${nm.slice(0, 16)} ${n + 1}` : nm.slice(0, 20), color: groupColor("bkey", key), size: 5, hp: Number(c.hpCurrent) || 0, hpt: Number(c.hpTotal) || 0,
      x: 0.12 + (k % 8) * 0.1, y: Math.min(0.9, 0.15 + Math.floor(k / 8) * 0.14) })
      .then(() => toast(`${nm} adicionado ao mapa.`, true)).catch(err);
  }
  function addNpc(key, n) {
    const c = Object.values(tokens).filter(t => t && t.nkey === key).length, k = Object.keys(tokens).length;
    const nm = String(n.name || key), id = "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    set(ref(db, `${base}/tokens/${id}`), { kind: "custom", ...rollPirate(), nkey: key, name: c ? `${nm.slice(0, 16)} ${c + 1}` : nm.slice(0, 20), color: groupColor("nkey", key), size: 5, hp: Number(n.hpCurrent) || 0, hpt: Number(n.hpTotal) || 0,
      x: 0.12 + (k % 8) * 0.1, y: Math.min(0.9, 0.15 + Math.floor(k / 8) * 0.14) })
      .then(() => toast(`${nm} adicionado ao mapa.`, true)).catch(err);
  }
  function showCreature(key) {
    const live = () => { const c = caches.bestiary[key]; return c ? creatureView(c, "bestiary/" + key) : h("div", {}, "Criatura não encontrada no bestiário."); };
    openModal((caches.bestiary[key] && caches.bestiary[key].name) || key, live(), live);
  }

  /* ---------- seleção em grupo ---------- */
  function drawSelPanel() {
    selPanel.classList.toggle("hidden", !multi.size);
    if (!multi.size) return;
    const ids = [...multi].filter(k => tokens[k]), grouped = ids.some(k => tokens[k].grp);
    selPanel.replaceChildren(h("h3", {}, `Seleção (${ids.length})`),
      h("div", { class: "muted", style: "margin-bottom:8px" }, "Arraste um token selecionado para mover todos juntos. Shift + clique soma ou tira da seleção."),
      h("div", { class: "chips" },
        h("button", { type: "button", class: "btn small", onclick: groupSel }, "🔗 Agrupar"),
        grouped && h("button", { type: "button", class: "btn small", onclick: ungroupSel }, "Desagrupar"),
        h("button", { type: "button", class: "btn small danger", onclick: deleteSel }, "Excluir"),
        h("button", { type: "button", class: "btn small", onclick: () => { multi.clear(); renderTokens(); } }, "Limpar seleção")));
  }
  function groupSel() {
    const ids = [...multi].filter(k => tokens[k]);
    if (ids.length < 2) { toast("Selecione 2 ou mais tokens para agrupar."); return; }
    const g = "g" + Date.now().toString(36), up = {}; ids.forEach(k => { up[`${base}/tokens/${k}/grp`] = g; });
    update(ref(db), up).then(() => toast("Tokens agrupados: movem juntos.", true)).catch(err);
  }
  function ungroupSel() { const up = {}; [...multi].forEach(k => { up[`${base}/tokens/${k}/grp`] = null; }); update(ref(db), up).catch(err); }
  function deleteSel() {
    const ids = [...multi].filter(k => tokens[k] && tokens[k].kind !== "player"), skipped = [...multi].filter(k => tokens[k]).length - ids.length;
    if (!ids.length) { toast("Tokens de jogadores não são excluídos por aqui."); return; }
    if (!confirm(`Excluir ${ids.length} token(s)?` + (skipped ? ` (${skipped} token(s) de jogadores serão mantidos.)` : ""))) return;
    const up = {}; ids.forEach(k => { up[`${base}/tokens/${k}`] = null; multi.delete(k); });
    update(ref(db), up).catch(err);
  }

  /* ---------- painel de combate (mestre) ---------- */
  const mbar = (pct, txt) => h("div", { class: "mb hp" }, h("div", { class: "f", style: `width:${clampN(pct, 0, 100)}%` }), h("span", {}, txt));
  const hpOf = (id, t) => {
    if (t.kind === "player") {
      const sh = caches.sheets[id.slice(2)];
      return { cur: Number(sh && sh.hpCurrent) || 0, max: Number(sh && sh.hpTotal) || 0, temp: Number(sh && sh.tempHp) || 0, sheet: sh || null, death: sh ? [Number(sh.deathSuccess) || 0, Number(sh.deathFail) || 0] : [0, 0] };
    }
    return { cur: Number(t.hp) || 0, max: Number(t.hpt) || 0, temp: 0, sheet: null, death: [0, 0] };
  };
  function drawCombat() {
    if (!gm) return;
    const rows = Object.entries(tokens).filter(([, t]) => t).map(([id, t]) => ({ id, t, ...hpOf(id, t) }))
      .sort((a, b) => ((b.t.kind === "player") - (a.t.kind === "player")) || String(a.t.name).localeCompare(String(b.t.name)));
    const sig = JSON.stringify(rows.map(r => [r.id, r.t.name, r.t.color, r.cur, r.max, r.temp, r.t.conds || {}, r.death]));
    if (sig === lastCombatJ) return; lastCombatJ = sig;
    combatList.replaceChildren(...(rows.length ? rows.map(combatRow) : [h("div", { class: "muted" }, "Nenhum token na mesa.")]));
  }
  function combatRow(r) {
    const act = CONDS.filter(c => (r.t.conds || {})[c.id]), col = HEX.test(r.t.color || "") ? r.t.color : "#888888";
    return h("div", { class: "cm" },
      h("div", { class: "row" }, h("span", { class: "cdot2", style: `background:${col}` }), h("b", { style: "flex:1" }, r.t.name || "?"), r.max ? null : h("span", { class: "tagaway" }, "vida a definir")),
      mbar(r.max ? r.cur / r.max * 100 : 0, `${r.cur}/${r.max}` + (r.temp ? ` (+${r.temp} temp.)` : "")),
      r.t.kind === "player" && r.max && r.cur === 0 ? h("div", { class: "muted" }, `☠ Testes de morte: ✓ ${r.death[0]}/3 · ✗ ${r.death[1]}/3`) : null,
      act.length ? h("div", { class: "chips", style: "margin-top:4px" }, act.map(c => h("span", { class: "cdotl", title: c.n }, swatch(condColor(c, r.t.conds[c.id])), c.n))) : null,
      h("div", { class: "row", style: "margin-top:6px;gap:6px" },
        h("button", { type: "button", class: "btn small", onclick: () => combatApply(r, -1) }, "− Dano"),
        h("button", { type: "button", class: "btn small", onclick: () => combatApply(r, 1) }, "+ Cura"),
        h("button", { type: "button", class: "btn small", title: "Definir vida atual e máxima", onclick: () => combatEdit(r) }, "✎")));
  }
  function combatApply(r, sign) {
    const n = Math.abs(Number(amtIn.value)) || 1;
    if (r.t.kind === "player") { if (!r.sheet) { toast("Esse jogador não tem ficha."); return; } update(ref(db, `sheets/${r.id.slice(2)}`), hpPatch(r.sheet, sign * n)).catch(err); return; }
    if (!r.max) { toast("Defina a vida máxima primeiro (botão ✎)."); return; }
    update(ref(db, `${base}/tokens/${r.id}`), { hp: clampN(r.cur + sign * n, 0, r.max) }).catch(err);
  }
  function combatEdit(r) {
    const cur = h("input", { type: "number", min: "0", value: String(r.cur) }), max = h("input", { type: "number", min: "0", value: String(r.max) });
    const temp = r.t.kind === "player" ? h("input", { type: "number", min: "0", value: String(r.temp) }) : null;
    const save = () => {
      const m = Math.max(0, Number(max.value) || 0); let c = Math.max(0, Number(cur.value) || 0); if (m) c = Math.min(c, m);
      const p = r.t.kind === "player"
        ? update(ref(db, `sheets/${r.id.slice(2)}`), { hpCurrent: c, hpTotal: m, tempHp: temp ? Math.max(0, Number(temp.value) || 0) : 0 })
        : update(ref(db, `${base}/tokens/${r.id}`), { hp: c, hpt: m });
      p.then(closeModal).catch(err);
    };
    openModal("Vida de " + (r.t.name || "token"), h("div", {},
      h("div", { class: "field" }, h("label", {}, "Vida atual"), cur), h("div", { class: "field" }, h("label", {}, "Vida máxima"), max),
      temp && h("div", { class: "field" }, h("label", {}, "PV temporários"), temp),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: save }, "Salvar"))));
  }

  /* ---------- mapa em tela cheia ---------- */
  function fitFull() {
    if (!fullOn) { wrap.style.maxWidth = ""; return; }
    const asp = (img.naturalWidth && !img.classList.contains("hidden")) ? img.naturalWidth / img.naturalHeight : 16 / 9;
    wrap.style.maxWidth = Math.floor(Math.min(window.innerWidth, window.innerHeight * asp)) + "px";
  }
  function setFull(on) {
    fullOn = on; root.classList.toggle("mapfull", on); fitFull();
    if (on) { try { const p = root.requestFullscreen && root.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    else if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) {} }
    setTimeout(() => { drawFx(); applyView(); }, 120);
  }
  const toggleFull = () => setFull(!fullOn);
  const onFsChange = () => { if (fullOn && !document.fullscreenElement) setFull(false); };
  window.addEventListener("resize", fitFull); document.addEventListener("fullscreenchange", onFsChange);
  img.addEventListener("load", fitFull);
  fsBar.append(h("button", { class: "btn small", onclick: toggleFull }, "✕ Sair da tela cheia"),
    h("button", { class: "btn small", onclick: () => zoomBtn(1.4) }, "🔍+"), h("button", { class: "btn small", onclick: () => zoomBtn(1 / 1.4) }, "🔍−"),
    h("button", { class: "btn small", onclick: () => { view = { z: 1, x: 0, y: 0 }; applyView(); } }, "⤢"),
    h("button", { class: "btn small", onclick: () => setTool("move") }, "Mover"), h("button", { class: "btn small", onclick: () => setTool("pan") }, "✋"),
    h("button", { class: "btn small", onclick: () => setTool("ruler") }, "Régua"));

  /* ---------- cores dos tokens ---------- */
  const usedColors = () => Object.values(tokens).map(t => t && t.color);
  // criaturas/NPCs iguais usam a mesma cor; qualquer outro token recebe uma cor ainda não usada
  const groupColor = (field, key) => { const same = Object.values(tokens).find(t => t && t[field] === key && HEX.test(t.color || "")); return same ? same.color : pickColor(usedColors()); };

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

  /* ---------- notas do mestre dentro da mesa (imagens e textos guardados) ---------- */
  async function masterNotesModal() {
    let imgs = {}, texts = {}, tab = "images";
    const body = h("div", {}, h("div", { class: "muted" }, "Carregando…"));
    openModal("Notas do Mestre", body);
    const byTime = o => Object.keys(o).sort((a, b) => (Number(o[b].t) || 0) - (Number(o[a].t) || 0));
    const list = () => {
      const tabs = h("div", { class: "actions", style: "margin-bottom:12px" },
        h("button", { class: "btn small" + (tab === "images" ? " on" : ""), onclick: () => { tab = "images"; list(); } }, "🖼 Imagens"),
        h("button", { class: "btn small" + (tab === "texts" ? " on" : ""), onclick: () => { tab = "texts"; list(); } }, "📝 Textos"));
      if (tab === "images") {
        const ids = byTime(imgs);
        body.replaceChildren(tabs, ids.length ? h("div", { class: "igrid" }, ids.map(id => h("button", { type: "button", class: "ithumb", onclick: () => showImg(id, imgs[id]) },
          okImg(imgs[id].thumb) ? h("img", { src: imgs[id].thumb, alt: "" }) : null, h("span", {}, imgs[id].title || "Imagem"))))
          : h("div", { class: "muted" }, "Nenhuma imagem guardada. Adicione em Painel do Mestre > Notas do Mestre."));
      } else {
        const ids = byTime(texts);
        body.replaceChildren(tabs, ids.length ? h("div", { class: "menu" }, ids.map(id => h("button", { class: "btn", style: "text-align:left", onclick: () => showText(texts[id]) },
          h("b", {}, texts[id].title || "Sem título"), h("div", { class: "muted", style: "margin-top:4px;white-space:normal" }, String(texts[id].text || "").slice(0, 90)))))
          : h("div", { class: "muted" }, "Nenhuma nota de texto guardada. Adicione em Painel do Mestre > Notas do Mestre."));
      }
    };
    const showText = n => body.replaceChildren(h("div", { class: "actions", style: "margin-bottom:10px" }, h("button", { class: "btn small", onclick: list }, "← Voltar")),
      h("h3", { style: "margin-bottom:10px" }, n.title || "Sem título"), h("div", { class: "pre" }, n.text || "—"));
    const showImg = async (id, it) => {
      body.replaceChildren(h("div", { class: "muted" }, "Carregando…"));
      try {
        const sn = await get(ref(db, `masterNotes/imageData/${id}`)), d = sn.val() && sn.val().data;
        body.replaceChildren(h("div", { class: "actions", style: "margin-bottom:10px" }, h("button", { class: "btn small", onclick: list }, "← Voltar"),
          okImg(d) && h("button", { class: "btn small primary", onclick: () => {
            const payload = { id: Date.now().toString(36), title: it.title || "", data: d };
            set(ref(db, `shows/${tkey}`), payload).then(() => {
              if (lastShow !== payload.id) { lastShow = payload.id; openShow(payload); }
              closeModal(); toast("Imagem mostrada para todos.", true);
            }).catch(err);
          } }, "📣 Mostrar para todos")),
          h("b", {}, it.title || "Imagem"), okImg(d) ? h("img", { class: "showimg", src: d, alt: "", style: "margin-top:8px" }) : h("div", { class: "muted" }, "Imagem não encontrada."));
      } catch (e) { body.replaceChildren(h("div", { class: "err" }, "Erro: " + e.message)); }
    };
    try {
      const [a, b] = await Promise.all([get(ref(db, "masterNotes/images")), get(ref(db, "masterNotes/texts"))]);
      imgs = a.val() || {}; texts = b.val() || {}; list();
    } catch (e) { body.replaceChildren(h("div", { class: "err" }, "Erro: " + e.message)); }
  }

  /* ---------- notas da mesa (texto privado só desta mesa) ---------- */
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
      h("button", { class: "btn small", title: "Mapa em tela cheia (esconde os painéis)", onclick: toggleFull }, "⛶ Tela cheia"),
      gm && [mkTool("select", "▭ Seleção"), mkTool("ping", "Ping"), mkTool("line", "Linha"), mkTool("circle", "Círculo"), mkTool("cone", "Cone"),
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
      h("button", { class: "btn small", onclick: masterNotesModal }, "Notas do Mestre"),
      h("button", { class: "btn small", onclick: notesModal }, "Notas da mesa")));

  /* ---------- montagem ---------- */
  const root = h("div", { class: "tbroot" }, tbar, h("div", { class: "tbl" },
    h("div", {}, wrap),
    h("aside", { class: "side" }, panel, selPanel,
      gm && h("div", { class: "card" }, h("h3", {}, "Combate"), h("div", { class: "row", style: "margin-bottom:8px" }, h("span", { class: "muted" }, "Valor do dano/cura"), amtIn), combatList),
      h("div", { class: "card" }, h("h3", {}, "Fichas"), sideSheets, showBtn),
      h("div", { class: "card" }, h("h3", {}, "Online"), sideOnline),
      gm && h("div", { class: "card" }, h("h3", {}, "Bestiário"), bsearch, bres),
      h("div", { class: "card" }, h("h3", {}, "Condições"), condList()))), fsBar);
  screen(root);
  subs.push(closeModal, closeShow, () => { if (ro) ro.disconnect(); window.removeEventListener("resize", fitFull); document.removeEventListener("fullscreenchange", onFsChange); if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) {} } });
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
    listen("sheets", v => { caches.sheets = v || {}; cacheMaster.sheets(v); drawSideSheets(); drawCombat(); });
    listen("npcs", v => { caches.npcs = v || {}; cacheMaster.npcs(v); drawSideSheets(); });
    listen("bestiary", v => { caches.bestiary = v || {}; cacheMaster.bestiary(v); drawBestiary(); refreshModal(); });
  } else {
    listen("sheets/" + me.key, v => { caches.sheets = v ? { [me.key]: v } : {}; if (v) store.set("sheet_" + me.key, v); drawSideSheets(); });
    const id = "p_" + me.key;
    remove(ref(db, `${base}/kicks/${me.key}`)).catch(() => {}).then(() => {
      listen(`${base}/kicks/${me.key}`, v => { if (v && !closing) { closing = true; toast("Você foi removido da mesa pelo mestre."); playerMenu(me.name); } });
    });
    const onlineRef = ref(db, `${base}/online/${me.key}`);
    const statusRef = ref(db, `${base}/status/${me.key}`);
    const goOnline = () => {
      if (closing) return;
      set(onlineRef, me.name).catch(() => {}); onDisconnect(onlineRef).remove().catch(() => {});
      onDisconnect(statusRef).remove().catch(() => {});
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
    get(ref(db, `${base}/tokens/${id}`)).then(async s => {
      if (s.exists()) return;
      let used = []; try { used = Object.values((await get(ref(db, `${base}/tokens`))).val() || {}).map(t => t && t.color); } catch (e) {}
      set(ref(db, `${base}/tokens/${id}`), { kind: "player", ...rollPirate(), name: me.name, color: pickColor(used), size: 5,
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
