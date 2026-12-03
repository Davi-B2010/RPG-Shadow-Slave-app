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
function screen(...nodes) { clearSubs(); $app.replaceChildren(...nodes); window.scrollTo(0, 0); }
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

/* ============ Esquema da ficha ============ */
const ATTRS = [["forca", "Força"], ["inteligencia", "Inteligência"], ["sabedoria", "Sabedoria"], ["carisma", "Carisma"],
  ["furtividade", "Furtividade"], ["resistencia", "Resistência"], ["agilidade", "Agilidade"]];
const SKILLS = [["acrobaticas", "Acrobáticas"], ["atleticas", "Atléticas"], ["historicas", "Históricas"], ["intimidacao", "Intimidação"],
  ["investigacao", "Investigação"], ["medicinais", "Medicinais"], ["natureza", "Natureza"], ["percepcao", "Percepção"],
  ["performance", "Performance"], ["persuasao", "Persuasão"], ["sobrevivencia", "Sobrevivência"], ["passiveWisdom", "Passive wisdom"]];

const SCHEMA = [
  { title: "Informações", cols: true, fields: [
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
  ] }
];

function emptySheet(kind) {
  return { kind, playerName: "", name: "", gender: "", age: "", height: "", weight: "", eyes: "", skin: "", hair: "",
    hpTotal: "", hpCurrent: "", sanity: 100, personality: "", lore: "", motivation: "", socialClass: "",
    attrs: {}, skills: {}, equipment: "", proficiencies: "",
    aspect: { trueName: "", rank: "", class: "", soul: 0, main: { name: "", desc: "" }, aspectRank: "",
      abilities: [], innate: { name: "", desc: "" }, legacy: [], flaw: { name: "", desc: "" } },
    memories: [], echoes: [] };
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
      const upd = () => { const t = Number(d.hpTotal) || 0, c = Number(d.hpCurrent) || 0; b.set(t ? c / t * 100 : 0, `${c} / ${t}`); };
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
    h("div", { class: "actions" }, btn, h("button", { type: "button", class: "btn", onclick: onCancel || masterMenu }, "Cancelar"))));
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
  return h("div", { class: "row", style: "margin:4px 0 8px" },
    h("button", { type: "button", class: "btn small", onclick: go(-1) }, "− Reduzir"), amt,
    h("button", { type: "button", class: "btn small", onclick: go(1) }, "+ Aumentar"));
}
function sheetView(d, path) {
  const root = h("div", { class: "sheet" });
  root.append(h("div", { class: "shead" }, h("h2", {}, d.name || "(sem nome)"),
    h("div", { class: "muted" }, d.kind === "npc" ? "NPC" : "Jogador: " + (d.playerName || "—"))));
  const row = (k, v) => h("div", { class: "vrow" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
  for (const sec of SCHEMA) {
    const box = h("section", { class: "card" }, h("h3", {}, sec.title));
    for (const f of sec.fields) {
      if (f.hideView) continue;
      const v = gp(d, f.k);
      switch (f.t) {
        case "hp": { const b = bar(), t = Number(d.hpTotal) || 0, c = Number(d.hpCurrent) || 0;
          b.set(t ? c / t * 100 : 0, `${c} / ${t}`);
          box.append(row(f.l, h("div", {}, b.el, path && adjuster(delta => {
            let n = c + delta; n = t ? clampN(n, 0, t) : Math.max(0, n);
            update(ref(db, path), { hpCurrent: n }).catch(e => toast("Erro: " + e.message));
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
            update(ref(db, path + "/aspect"), { soul: clampN(n + delta, 0, 1000) }).catch(e => toast("Erro: " + e.message));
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
  return root;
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
      const s = await get(ref(db, "sheets/" + slug(name)));
      if (s.exists()) playerMenu(s.val().name || name);
      else err.textContent = "Nenhuma ficha encontrada com esse nome.";
    } catch (e) { err.textContent = "Erro de conexão: " + e.message; }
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
    if (input.value.trim() === MASTER_PASSWORD) { masterMenu(); return; }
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
function masterMenu() {
  me = { role: "master" }; sess.set(me);
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Painel do Mestre"), h("div", { class: "menu" },
    menuBtn("1 · Criar ficha de Player", () => sheetForm({ kind: "player", title: "Nova ficha de Player", submitLabel: "Criar ficha" })),
    menuBtn("2 · Criar ficha de NPC", () => sheetForm({ kind: "npc", title: "Nova ficha de NPC", submitLabel: "Criar ficha" })),
    menuBtn("3 · Criar mesa de jogo", createTableScreen),
    menuBtn("4 · Editar fichas", () => sheetPicker("edit")),
    menuBtn("5 · Olhar fichas", () => sheetPicker("view")),
    menuBtn("6 · Sair do modo Mestre", logout))));
}
function logout() { sess.clear(); loginScreen(); }

function sheetPicker(mode) {
  const box = h("div", { class: "picker" }, h("div", { class: "muted" }, "Carregando…"));
  let players = null, npcs = null;
  const draw = () => {
    if (players === null || npcs === null) return;
    const sec = (title, data, kind) => {
      const keys = Object.keys(data || {}).sort();
      return [h("h3", {}, title), keys.length
        ? h("div", { class: "btns" }, keys.map(k => h("button", { class: "btn", onclick: () => pick(kind, k, data[k]) }, data[k].name || k)))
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
      listen(path, v => { if (v) view.replaceChildren(sheetView(v, path)); });
    }
  };
  screen(header(), h("div", { class: "page" }, h("h2", {}, mode === "edit" ? "Editar fichas" : "Olhar fichas"), box,
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: masterMenu }, "← Painel do Mestre"))));
  listen("sheets", v => { players = v || {}; draw(); });
  listen("npcs", v => { npcs = v || {}; draw(); });
}

function createTableScreen() {
  const input = h("input", { type: "text", placeholder: "Nome da mesa", maxlength: "40" });
  const err = h("div", { class: "err" });
  const btn = h("button", { class: "btn primary", onclick: async () => {
    const name = input.value.trim(); err.textContent = "";
    if (!name) { err.textContent = "Digite o nome da mesa."; return; }
    btn.disabled = true;
    try {
      const key = slug(name), m = await get(ref(db, `tables/${key}/meta`));
      if (m.exists()) {
        if (!confirm("Já existe uma mesa com esse nome. Deseja reabri-la?")) { btn.disabled = false; return; }
        tableScreen(key, m.val().name, true);
      } else {
        await set(ref(db, `tables/${key}/meta`), { name, createdAt: Date.now() });
        tableScreen(key, name, true);
      }
    } catch (e) { err.textContent = "Erro: " + e.message; btn.disabled = false; }
  } }, "Criar");
  screen(header(), h("div", { class: "page" }, h("h2", {}, "Criar mesa de jogo"),
    h("div", { class: "field" }, h("label", {}, "Nome da mesa (os jogadores usarão esse nome para entrar)"), input),
    h("div", { class: "actions" }, btn, h("button", { class: "btn", onclick: masterMenu }, "Cancelar")), err));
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
  listen("sheets/" + me.key, v => box.replaceChildren(v ? sheetView(v, "sheets/" + me.key) : "Ficha não encontrada."));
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
function fileToDataUrl(file, maxDim = 1600) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, maxDim / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      let q = 0.82, s = c.toDataURL("image/jpeg", q);
      while (s.length > 3000000 && q > 0.3) { q -= 0.1; s = c.toDataURL("image/jpeg", q); }
      URL.revokeObjectURL(url); res(s);
    };
    im.onerror = () => rej(new Error("Imagem inválida"));
    im.src = url;
  });
}

function tableScreen(tkey, tname, gm) {
  const base = `tables/${tkey}`;
  let tokens = {}, online = {}, selected = null, closing = false, drag = null, lastW = 0, modal = null;
  const caches = { sheets: {}, npcs: {} };
  const tokEls = {};

  const layer = h("div", { class: "layer" });
  const img = h("img", { class: "hidden", alt: "Mapa", draggable: "false" });
  const ph = h("div", { class: "ph" }, gm ? "Nenhum mapa. Use “Enviar mapa” para colocar uma imagem." : "Aguardando o mestre colocar um mapa.");
  const stage = h("div", { class: "stage" }, ph, img, layer);
  const sideSheets = h("div", { class: "btns" });
  const panel = h("div", { class: "card hidden" });
  const fileIn = h("input", { type: "file", accept: "image/*", class: "hidden" });
  const condBox = h("div", { class: "field" });
  let lastCondJ = "";

  /* --- saída --- */
  const leave = async () => {
    if (gm) {
      if (!confirm("Encerrar a mesa? Todos os jogadores serão removidos.")) return;
      closing = true;
      try { await remove(ref(db, base)); await remove(ref(db, "maps/" + tkey)); } catch (e) { toast("Erro: " + e.message); }
      masterMenu();
    } else {
      closing = true;
      try { await remove(ref(db, `${base}/online/${me.key}`)); } catch (e) {}
      playerMenu(me.name);
    }
  };

  /* --- barra superior --- */
  const tbar = h("div", { class: "tbar" }, h("div", { class: "ttl" }, "Mesa: " + tname),
    gm && h("button", { class: "btn small", onclick: newTokenModal }, "+ Novo token"),
    gm && h("button", { class: "btn small", onclick: () => fileIn.click() }, "Enviar mapa"),
    gm && h("button", { class: "btn small", onclick: () => set(ref(db, "maps/" + tkey), null) }, "Remover mapa"),
    h("button", { class: "btn small danger", onclick: leave }, gm ? "Encerrar mesa" : "Sair da mesa"), fileIn);
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = ""; if (!f) return;
    try { toast("Enviando mapa…", true); await set(ref(db, "maps/" + tkey), { data: await fileToDataUrl(f) }); }
    catch (e) { toast("Não foi possível enviar o mapa."); }
  });

  /* --- tokens --- */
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
      const col = /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888";
      el.style.setProperty("--s", clampN(Number(t.size) || 5, 1, 30));
      el.style.left = clampN(Number(t.x) || 0.5, 0, 1) * 100 + "%";
      el.style.top = clampN(Number(t.y) || 0.5, 0, 1) * 100 + "%";
      el.firstChild.style.background = col; el.firstChild.style.color = ink(col);
      el.firstChild.textContent = String(t.name || "?")[0].toUpperCase();
      el.children[1].textContent = t.name || "";
      renderDots(el.children[2], t.conds);
      el.classList.toggle("canmove", canMove(t)); el.classList.toggle("sel", selected === id);
    }
    for (const id of Object.keys(tokEls)) if (!seen[id]) { tokEls[id].remove(); delete tokEls[id]; if (selected === id) select(null); }
    if (gm && selected && tokens[selected]) {
      const j = JSON.stringify(tokens[selected].conds || {});
      if (j !== lastCondJ) { lastCondJ = j; drawConds(); }
    }
  }
  function bindToken(el, id) {
    el.addEventListener("pointerdown", e => {
      const t = tokens[id]; if (!t) return;
      if (gm) select(id);
      if (!canMove(t)) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId); drag = id;
    });
    const pos = e => {
      const r = layer.getBoundingClientRect();
      return { x: clampN((e.clientX - r.left) / r.width, 0, 1), y: clampN((e.clientY - r.top) / r.height, 0, 1) };
    };
    el.addEventListener("pointermove", e => {
      if (drag !== id) return;
      const p = pos(e); el.style.left = p.x * 100 + "%"; el.style.top = p.y * 100 + "%";
      Object.assign(tokens[id], p);
      const now = Date.now(); if (now - lastW > 90) { lastW = now; update(ref(db, `${base}/tokens/${id}`), p).catch(() => {}); }
    });
    const end = e => {
      if (drag !== id) return; drag = null;
      const p = pos(e); Object.assign(tokens[id], p);
      update(ref(db, `${base}/tokens/${id}`), p).catch(() => {});
    };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }
  layer.addEventListener("pointerdown", e => { if (gm && e.target === layer) select(null); });

  function select(id) {
    selected = id;
    Object.entries(tokEls).forEach(([k, el]) => el.classList.toggle("sel", k === id));
    if (!gm) return;
    panel.classList.toggle("hidden", !id);
    if (!id) return;
    const t = tokens[id]; if (!t) return;
    const w = patch => update(ref(db, `${base}/tokens/${id}`), patch).catch(() => {});
    const name = h("input", { type: "text", value: t.name || "", maxlength: "20", disabled: t.kind === "player", oninput: e => w({ name: e.target.value }) });
    const col = h("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#888888", oninput: e => w({ color: e.target.value }) });
    const size = h("input", { type: "range", min: "2", max: "20", step: "0.5", value: String(t.size || 5), oninput: e => w({ size: Number(e.target.value) }) });
    panel.replaceChildren(h("h3", {}, "Token"),
      h("div", { class: "field" }, h("label", {}, "Nome"), name),
      h("div", { class: "field" }, h("label", {}, "Cor"), col),
      h("div", { class: "field" }, h("label", {}, "Tamanho"), size),
      condBox,
      t.kind === "custom" && h("button", { class: "btn small danger", onclick: () => { remove(ref(db, `${base}/tokens/${id}`)); select(null); } }, "Excluir token"));
    lastCondJ = JSON.stringify(t.conds || {}); drawConds();
  }

  function newTokenModal() {
    let color = "#e53935";
    const name = h("input", { type: "text", maxlength: "20", placeholder: "Nome do token" });
    const col = h("input", { type: "color", value: color, oninput: e => { color = e.target.value; } });
    const size = h("input", { type: "range", min: "2", max: "20", step: "0.5", value: "5" });
    const create = () => {
      const nm = name.value.trim() || "Token";
      const id = "c_" + Date.now().toString(36);
      set(ref(db, `${base}/tokens/${id}`), { kind: "custom", name: nm, color, size: Number(size.value), x: 0.5, y: 0.5 })
        .then(closeModal).catch(e => toast("Erro: " + e.message));
    };
    openModal("Novo token", h("div", {},
      h("div", { class: "field" }, h("label", {}, "Nome"), name),
      h("div", { class: "field" }, h("label", {}, "Cor"), col),
      h("div", { class: "field" }, h("label", {}, "Tamanho"), size),
      h("div", { class: "actions" }, h("button", { class: "btn primary", onclick: create }, "Criar"))));
  }

  /* --- condições --- */
  function drawConds() {
    const t = tokens[selected]; if (!t) return;
    const cur = t.conds || {}, cpath = `${base}/tokens/${selected}/conds/`;
    const err = e => toast("Erro: " + e.message);
    const nodes = [h("label", {}, "Condições (toque para aplicar ou remover)")];
    const chips = h("div", { class: "chips" });
    CONDS.forEach(c => {
      const on = !!cur[c.id];
      chips.append(h("button", { type: "button", class: "cbtn" + (on ? " on" : ""), onclick: () => {
        (on ? remove(ref(db, cpath + c.id)) : set(ref(db, cpath + c.id), c.ex ? 1 : true)).catch(err);
      } }, swatch(on ? condColor(c, cur[c.id]) : c.c), c.n));
    });
    nodes.push(chips);
    if (cur.exaustao) {
      const lv = clampN(Math.round(Number(cur.exaustao)) || 1, 1, 6), ex = CONDS.find(c => c.ex);
      nodes.push(h("label", { style: "margin-top:8px" }, "Nível de exaustão"),
        h("div", { class: "chips" }, ex.levels.map((l, i) => h("button", { type: "button", class: "cbtn" + (lv === i + 1 ? " on" : ""),
          onclick: () => set(ref(db, cpath + "exaustao"), i + 1).catch(err) }, swatch(l.c), String(i + 1)))));
    }
    condBox.replaceChildren(...nodes);
  }
  function showCond(c) {
    const body = h("div", {},
      !c.ex && h("p", {}, swatch(c.c), " Cor ", c.c),
      h("ul", {}, c.d.map(x => h("li", {}, x))),
      c.ex && h("div", {}, c.levels.map((l, i) => h("div", { class: "vrow" },
        h("div", { class: "k" }, swatch(l.c), "Nível " + (i + 1)), h("div", { class: "v" }, l.d)))));
    openModal(c.n, body);
  }
  const condList = () => h("div", { class: "btns" }, CONDS.map(c =>
    h("button", { type: "button", class: "btn small", onclick: () => showCond(c) }, swatch(c.ex ? c.levels[2].c : c.c), c.n)));

  /* --- modal / fichas --- */
  function openModal(title, body, live) {
    closeModal();
    const x = h("button", { class: "x", "aria-label": "Fechar", onclick: closeModal }, "×");
    const mbody = h("div", { class: "mbody" }, body);
    modal = { el: h("div", { class: "overlay" }, h("div", { class: "modal" }, h("div", { class: "mhead" }, h("b", {}, title), x), mbody)), mbody, live };
    document.body.append(modal.el);
  }
  function closeModal() { if (modal) { modal.el.remove(); modal = null; } }
  subs.push(closeModal);
  function showSheet(kind, key) {
    const live = () => { const d = (kind === "npc" ? caches.npcs : caches.sheets)[key]; return d ? sheetView(d, (kind === "npc" ? "npcs/" : "sheets/") + key) : h("div", {}, "Ficha não encontrada."); };
    const d = (kind === "npc" ? caches.npcs : caches.sheets)[key];
    openModal(d ? d.name : key, live(), live);
  }
  function drawSideSheets() {
    if (gm) {
      const mk = (title, data, kind) => [h("h3", {}, title), ...Object.keys(data).sort().map(k =>
        h("button", { class: "btn small", onclick: () => showSheet(kind, k) }, data[k].name || k))];
      sideSheets.replaceChildren(...mk("Jogadores", caches.sheets, "player"), ...mk("NPCs", caches.npcs, "npc"));
    } else {
      const d = caches.sheets[me.key];
      sideSheets.replaceChildren(d ? h("button", { class: "btn", onclick: () => showSheet("player", me.key) }, d.name || me.name) : h("div", { class: "muted" }, "…"));
    }
    if (modal && modal.live) modal.mbody.replaceChildren(modal.live());
  }

  /* --- montagem --- */
  screen(
    h("div", {}, tbar, h("div", { class: "tbl" },
      h("div", {}, h("div", { class: "stagewrap" }, stage)),
      h("aside", { class: "side" }, h("div", { class: "card" }, h("h3", {}, "Fichas"), sideSheets),
        h("div", { class: "card" }, h("h3", {}, "Condições"), condList()), panel))));

  /* --- escuta em tempo real (após screen, que limpa as inscrições) --- */
  subs.push(closeModal);
  listen(`${base}/meta`, v => { if (!v && !closing) { closing = true; toast("O mestre encerrou a mesa."); if (gm) masterMenu(); else playerMenu(me.name); } });
  listen(`${base}/tokens`, v => { tokens = v || {}; renderTokens(); if (gm && selected && !tokens[selected]) select(null); });
  listen(`${base}/online`, v => { online = v || {}; renderTokens(); });
  listen("maps/" + tkey, v => {
    const s = v && v.data;
    if (typeof s === "string" && s.startsWith("data:image/")) { img.src = s; img.classList.remove("hidden"); ph.classList.add("hidden"); }
    else { img.removeAttribute("src"); img.classList.add("hidden"); ph.classList.remove("hidden"); }
  });
  if (gm) {
    listen("sheets", v => { caches.sheets = v || {}; drawSideSheets(); });
    listen("npcs", v => { caches.npcs = v || {}; drawSideSheets(); });
  } else {
    listen("sheets/" + me.key, v => { caches.sheets = v ? { [me.key]: v } : {}; drawSideSheets(); });
    // presença + token do jogador
    const id = "p_" + me.key;
    set(ref(db, `${base}/online/${me.key}`), true).catch(() => {});
    onDisconnect(ref(db, `${base}/online/${me.key}`)).remove().catch(() => {});
    get(ref(db, `${base}/tokens/${id}`)).then(s => {
      if (!s.exists()) set(ref(db, `${base}/tokens/${id}`), { kind: "player", name: me.name, color: colorFor(me.key), size: 5,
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
  if (db && s && s.role === "master") { masterMenu(); return; }
  if (db && s && s.role === "player" && s.name) {
    try { const snap = await get(ref(db, "sheets/" + slug(s.name))); if (snap.exists()) { playerMenu(snap.val().name || s.name); return; } } catch (e) {}
  }
  loginScreen();
})();
