"use strict";
// ===== DADOS (trocar aqui quando tivermos a história real) =====
// DATA START
// Os desenhos ficam em sprites.js: um atlas por personagem (cada linha = uma animação, cada célula = um frame).
// SPRITE_FRAMES (gerado junto com o atlas) diz quantos frames cada animação realmente tem; eles tocam em ordem, em loop.
//  row = linha do atlas, fps = velocidade, once = toca uma vez só, time = duração do estado (s).
//  vy = (jump/fall) escolhe o frame pela velocidade vertical: [limite de vy, frame].
const CHARS = {
  ele: { nome: "[Nome dele]", intro: ["[Abertura da história dele: Lugar 1]"] },
  ela: { nome: "[Nome dela]", intro: ["[Abertura da história dela: Lugar 1]"] },
};
const ANIM = {
  idle: { row: 0, fps: 3 },                                   // parado: ciclo de descanso
  walk: { row: 1, fps: 18 },                                  // andando: ciclo de caminhada
  jump: { row: 2, vy: [[-245, 0], [-70, 1], [0, 2]] },       // subindo: início do salto, subida, ápice
  fall: { row: 3, vy: [[180, 0], [999, 1]] },                 // descendo
  land: { row: 4, fps: 15, once: true, time: 0.2 },           // contato com o chão: 3 frames, depois idle ou walk
};
// Fase: o chão fica na linha "ground"; buracos, plataformas e árvores são listas simples (coordenadas em blocos de 16px)
const LV = {
  w: 56, h: 10, ground: 8, start: 3,
  gaps: [[20, 21], [38, 40]],
  platforms: [[10, 5, 3], [15, 5, 2], [31, 5, 3], [36, 4, 3], [41, 5, 2]], // [coluna, linha, tamanho]
  trees: [2, 13, 29, 34, 46],
};
const ITENS = {
  signs: { "6,7": ["[Placa do Lugar 1: nome do lugar real]"], "50,7": ["[Fim da fase: indica o próximo lugar]"] },
  memories: {
    "11,4": ["[Memória 1: texto sobre um momento de vocês]"],
    "27,7": ["[Memória 2: texto sobre um momento de vocês]"],
    "37,3": ["[Memória 3: texto sobre um momento de vocês]"],
  },
};
// DATA END

// ===== Configuração =====
const T = 16, VW = 224, VH = 128, Z = 2, GRAV = 640, SPEED = 84, JUMP = 270, HW = 5, HH = 30; // Z = zoom do cenário (os personagens usam pixels mais finos)
const $ = (id) => document.getElementById(id);
const ctx = $("c").getContext("2d");
ctx.imageSmoothingEnabled = false;

// ===== Fase =====
const grid = Array.from({ length: LV.h }, () => Array(LV.w).fill("."));
for (let x = 0; x < LV.w; x++) {
  if (LV.gaps.some(([a, b]) => x >= a && x <= b)) continue;
  grid[LV.ground][x] = "G"; grid[LV.ground + 1][x] = "D";
}
for (const [px, py, n] of LV.platforms) for (let i = 0; i < n; i++) grid[py][px + i] = "P";
const solid = (tx, ty) => tx < 0 || tx >= LV.w ? true : ty < 0 || ty >= LV.h ? false : "GD".includes(grid[ty][tx]);
const total = Object.keys(ITENS.memories).length;

// ===== Sprites e animações =====
const loadImg = (src) => new Promise((ok, err) => { const i = new Image(); i.onload = () => ok(i); i.onerror = err; i.src = src; });
// Frame atual (linha/coluna do atlas). Prioridade: no ar (jump/fall) > pouso (land) > andando (walk) > parado (idle)
function animFrame() {
  const name = !P.ground ? (P.vy < 0 ? "jump" : "fall") : P.landT > 0 ? "land" : P.moving ? "walk" : "idle";
  if (name !== P.anim) { P.anim = name; P.animT = 0; }
  const a = ANIM[name];
  if (a.vy) return { row: a.row, col: a.vy.find(([lim]) => P.vy < lim)[1] };
  const n = SPRITE_FRAMES[P.id][name], i = Math.floor(P.animT * a.fps);
  return { row: a.row, col: a.once ? Math.min(i, n - 1) : i % n };
}
// Primeiro frame do atlas, para a tela de escolha
function cardSprite(img) {
  const cv = document.createElement("canvas");
  cv.width = SPRITE_CELL.w; cv.height = SPRITE_CELL.h;
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height, 0, 0, cv.width, cv.height);
  return cv;
}

// ===== Estado =====
const P = { x: 0, y: 0, vx: 0, vy: 0, ground: false, face: 1, coyote: 0, buffer: 0, t: 0, img: null, id: "", anim: "", animT: 0, landT: 0, frame: { row: 0, col: 0 }, moving: false };
const got = new Set();
const keys = {};
let queue = [];

// ===== Diálogo =====
function say(lines) { queue = [...lines]; nextLine(); }
function nextLine() {
  const box = $("dialog");
  if (!queue.length) { box.hidden = true; return; }
  box.querySelector("p").textContent = queue.shift();
  box.hidden = false;
}
const talking = () => !$("dialog").hidden;
const hud = () => { $("hud").textContent = "♥ " + got.size + "/" + total; };

// ===== Física =====
function hit(x, y) {
  for (let tx = Math.floor((x - HW) / T); tx <= Math.floor((x + HW - 0.01) / T); tx++)
    for (let ty = Math.floor((y - HH) / T); ty <= Math.floor((y - 0.01) / T); ty++)
      if (solid(tx, ty)) return true;
  return false;
}
function respawn() { P.x = LV.start * T + 8; P.y = LV.ground * T; P.vx = P.vy = 0; }
function update(dt) {
  P.t += dt;
  P.animT += dt;
  P.landT = Math.max(0, P.landT - dt);
  const free = !talking();
  const dir = free ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;
  P.moving = dir !== 0;
  if (dir) P.face = dir;
  P.vx = dir * SPEED;
  P.buffer = Math.max(0, P.buffer - dt);
  P.coyote = P.ground ? 0.1 : Math.max(0, P.coyote - dt);
  if (free && P.buffer > 0 && P.coyote > 0) { P.vy = -JUMP; P.buffer = P.coyote = 0; P.ground = false; }
  if (!keys.jump && P.vy < -100) P.vy = -100;
  P.vy = Math.min(P.vy + GRAV * dt, 360);
  const vyIn = P.vy, wasAir = !P.ground; // só para a animação de pouso

  const x0 = P.x, nx = P.x + P.vx * dt;
  if (!hit(nx, P.y)) P.x = nx;
  P.moving = P.moving && P.x !== x0; // só anima a caminhada se realmente andou (não anda parado contra a parede)
  const ny = P.y + P.vy * dt;
  // Plataformas rosas: dá para atravessar por baixo e pousar por cima
  let land = null;
  if (P.vy > 0) {
    const ty = Math.floor(ny / T);
    if (P.y <= ty * T + 0.01 && grid[ty])
      for (let tx = Math.floor((P.x - HW) / T); tx <= Math.floor((P.x + HW - 0.01) / T); tx++)
        if (grid[ty][tx] === "P") land = ty * T;
  }
  if (land !== null) { P.y = land; P.vy = 0; P.ground = true; }
  else if (!hit(P.x, ny)) { P.y = ny; P.ground = false; }
  else { if (P.vy > 0) { P.y = Math.floor((ny - 0.01) / T) * T; P.ground = true; } P.vy = 0; }

  if (wasAir && P.ground && vyIn > 140) P.landT = ANIM.land.time;
  if (P.y > LV.h * T + 40) { respawn(); say(["Opa! Vamos tentar de novo."]); }
  P.frame = animFrame();
  for (const key in ITENS.memories) {
    if (got.has(key)) continue;
    const [mx, my] = key.split(",").map(Number);
    if (Math.abs(P.x - (mx * T + 8)) < 10 && Math.abs(P.y - HH / 2 - (my * T + 8)) < 18) {
      got.add(key); hud(); say(["Você encontrou uma memória! 💛", ...ITENS.memories[key]]);
    }
  }
}
function interact() {
  if (talking()) return nextLine();
  for (const key in ITENS.signs) {
    const [sx, sy] = key.split(",").map(Number);
    if (Math.abs(P.x - (sx * T + 8)) < 20 && Math.abs(P.y - (sy + 1) * T) < 8) return say(ITENS.signs[key]);
  }
}

// ===== Desenho =====
const rect = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
function heart(x, y) {
  const c = "#f27a93";
  rect(c, x + 3, y + 3, 3, 2); rect(c, x + 10, y + 3, 3, 2); rect(c, x + 2, y + 4, 5, 3); rect(c, x + 9, y + 4, 5, 3);
  rect(c, x + 3, y + 7, 10, 2); rect(c, x + 5, y + 9, 6, 1); rect(c, x + 7, y + 10, 2, 1); rect("#ffd0da", x + 4, y + 4, 2, 1);
}
function tile(ch, tx, ty, x, y) {
  if (ch === "G" || ch === "D") {
    rect("#c9a074", x, y, T, T);
    if ((tx * 5 + ty * 3) % 4 === 0) rect("#b88a5e", x + 5, y + 9, 3, 2);
    if (ch === "G") { rect("#7cc68f", x, y, T, 4); rect("#9bdba8", x, y, T, 1); }
  } else if (ch === "P") {
    rect("#f6b8c4", x, y, T, T); rect("#ffd6df", x, y, T, 2); rect("#d98fa0", x, y + 13, T, 3); rect("#d98fa0", x + 7, y + 4, 2, 6);
  }
}
function tree(tx, camX, camY) {
  const x = tx * T - camX, gy = LV.ground * T - camY;
  rect("#8a5a35", x + 6, gy - 16, 4, 16);
  rect("#4f9a6a", x - 4, gy - 30, 24, 16); rect("#4f9a6a", x, gy - 36, 16, 24); rect("#6bb585", x, gy - 32, 6, 4);
}
function sign(sx, sy, camX, camY) {
  const x = sx * T - camX, y = sy * T - camY;
  rect("#8a5a35", x + 7, y + 8, 2, 8); rect("#d9a86a", x + 2, y + 2, 12, 8); rect("#8a5a35", x + 4, y + 4, 8, 1); rect("#8a5a35", x + 4, y + 6, 6, 1);
}
function draw() {
  const camX = Math.round(Math.max(0, Math.min(LV.w * T - VW, P.x - VW / 2)));
  const camY = Math.round(Math.max(0, Math.min(LV.h * T - VH, P.y - VH * 0.6)));
  ctx.setTransform(Z, 0, 0, Z, 0, 0);
  rect("#cfe8f7", 0, 0, VW, VH);
  for (let x = 0; x < VW; x += 2) {
    rect("#bfe3cf", x, VH - 34 - 14 * Math.sin((x + camX * 0.25) / 28), 2, VH);
    rect("#a6d8b8", x, VH - 14 - 10 * Math.sin((x + camX * 0.5) / 17 + 2), 2, VH);
  }
  for (const tx of LV.trees) tree(tx, camX, camY);
  for (let ty = Math.floor(camY / T); ty <= Math.floor((camY + VH) / T); ty++)
    for (let tx = Math.floor(camX / T); tx <= Math.floor((camX + VW) / T); tx++)
      if (grid[ty] && grid[ty][tx] && grid[ty][tx] !== ".") tile(grid[ty][tx], tx, ty, tx * T - camX, ty * T - camY);
  for (const key in ITENS.signs) { const [sx, sy] = key.split(",").map(Number); sign(sx, sy, camX, camY); }
  for (const key in ITENS.memories) {
    if (got.has(key)) continue;
    const [mx, my] = key.split(",").map(Number);
    heart(mx * T - camX, my * T - camY + Math.round(Math.sin(P.t * 4 + mx) * 1.5));
  }
  const px = Math.round(P.x - camX), py = Math.round(P.y - camY);
  rect("rgba(58,42,85,.25)", px - 7, py - 1, 14, 3);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const { w: cw, h: ch } = SPRITE_CELL, f = P.frame;
  ctx.save();
  ctx.translate(px * Z, py * Z);
  if (P.face < 0) ctx.scale(-1, 1);
  ctx.drawImage(P.img, f.col * cw, f.row * ch, cw, ch, -cw / 2, -ch, cw, ch);
  ctx.restore();
}

// ===== Loop =====
let last = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

// ===== Entradas =====
function hold(id, key, onPress) {
  const b = $(id);
  const on = (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); keys[key] = true; b.classList.add("on"); if (onPress) onPress(); };
  const off = () => { keys[key] = false; b.classList.remove("on"); };
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
}
hold("left", "left"); hold("right", "right");
hold("jump", "jump", () => { P.buffer = 0.12; });
$("act").addEventListener("pointerdown", (e) => { e.preventDefault(); interact(); });
$("dialog").addEventListener("pointerdown", nextLine);

const KEYMAP = { ArrowLeft: "left", a: "left", ArrowRight: "right", d: "right", ArrowUp: "jump", w: "jump", " ": "jump" };
addEventListener("keydown", (e) => {
  const k = KEYMAP[e.key];
  if (k) { if (k === "jump" && !keys.jump) P.buffer = 0.12; keys[k] = true; e.preventDefault(); }
  else if ((e.key === "Enter" || e.key === "e") && !e.repeat) { interact(); e.preventDefault(); }
});
addEventListener("keyup", (e) => { if (KEYMAP[e.key]) keys[KEYMAP[e.key]] = false; });

// ===== Início =====
function start(id) {
  P.img = CHARS[id].img; P.id = id;
  respawn();
  $("select").hidden = true;
  $("game").hidden = false;
  hud();
  say(CHARS[id].intro);
  requestAnimationFrame(loop);
}
Promise.all(Object.keys(CHARS).map(async (id) => { CHARS[id].img = await loadImg(SPRITES[id]); }))
  .then(() => {
    $("loading").remove();
    for (const id in CHARS) {
      const b = document.createElement("button");
      b.className = "card"; b.type = "button";
      const label = document.createElement("span");
      label.textContent = CHARS[id].nome;
      b.append(cardSprite(CHARS[id].img), label);
      b.addEventListener("click", () => start(id));
      $("cards").append(b);
    }
  })
  .catch(() => { $("loading").textContent = "Não achei os personagens. O arquivo sprites.js foi enviado?"; });
