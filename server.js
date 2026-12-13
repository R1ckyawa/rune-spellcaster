#!/usr/bin/env node
/* ============================================================
 * 《符文禁制》本地后端（零依赖）
 * 作用：静态托管游戏页面 + 服务端时间 + 存档文件 + 挂机收益结算
 * 启动：node server.js   （start.command / start.bat 会自动调用）
 * 仅监听 127.0.0.1，不对外网开放。
 * ============================================================ */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const SAVE_FILE = path.join(DATA_DIR, "save.json");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const VERSION = "6.2.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".command": "text/plain; charset=utf-8",
  ".bat": "text/plain; charset=utf-8"
};

/* ---------------- 挂机建筑定义（与前端一致） ---------------- */
const HOUR = 3600 * 1000;
const CAP = 48 * HOUR;
const MAX_LEVEL = 10;
const BUILDINGS = {
  mine: {
    cycle: 1 * HOUR,
    type: "coins",
    gains: [50, 65, 80, 95, 110, 125, 140, 155, 170, 185],
    costs: [
      { coins: 227, items: { "绳子": 15, "石头": 26 } },
      { coins: 299, items: { "绳子": 15, "石头": 26 } },
      { coins: 371, items: { "绳子": 15, "石头": 26 } },
      { coins: 443, items: { "绳子": 15, "石头": 26 } },
      { coins: 515, items: { "绳子": 15, "石头": 26 } },
      { coins: 587, items: { "绳子": 15, "石头": 26 } },
      { coins: 659, items: { "绳子": 15, "石头": 26 } },
      { coins: 731, items: { "绳子": 15, "石头": 26 } },
      { coins: 803, items: { "绳子": 15, "石头": 26 } }
    ]
  },
  library: {
    cycle: 10 * HOUR,
    type: "tomes",
    gains: [43, 55.9, 68.8, 81.7, 94.6, 107.5, 120.4, 133.3, 146.2, 159.1],
    costs: [
      { coins: 76, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 139, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 203, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 267, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 330, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 393, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 457, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 521, items: { "符文碎片": 2, "魔法核心": 3 } },
      { coins: 584, items: { "符文碎片": 2, "魔法核心": 3 } }
    ]
  },
  carving: {
    cycle: 7.5 * HOUR,
    type: "item",
    item: "符文碎片",
    gains: [1, 1.3, 1.6, 1.9, 2.2, 2.5, 2.8, 3.1, 3.4, 3.7],
    costs: [
      { coins: 14, items: { "符文碎片": 1 } },
      { coins: 33, items: { "符文碎片": 1 } },
      { coins: 52, items: { "符文碎片": 1 } },
      { coins: 71, items: { "符文碎片": 1 } },
      { coins: 90, items: { "符文碎片": 1 } },
      { coins: 109, items: { "符文碎片": 1 } },
      { coins: 128, items: { "符文碎片": 1 } },
      { coins: 147, items: { "符文碎片": 1 } },
      { coins: 166, items: { "符文碎片": 1, "龙心": 1 } }
    ]
  }
};

function ensureData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

let cache = null; // { rev, updatedAt, save }

function readSave() {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(SAVE_FILE, "utf8");
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object" || !obj.save) return null;
    cache = obj;
    return cache;
  } catch (e) {
    return null;
  }
}

function writeSave(save) {
  ensureData();
  const rev = (readSave() ? readSave().rev : 0) + 1;
  const payload = { rev: rev, updatedAt: Date.now(), save: save };
  const tmp = SAVE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(payload));
  fs.renameSync(tmp, SAVE_FILE);
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    fs.writeFileSync(path.join(BACKUP_DIR, "save-" + stamp + ".json"), JSON.stringify(payload));
    const files = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith("save-")).sort();
    while (files.length > 10) fs.unlinkSync(path.join(BACKUP_DIR, files.shift()));
  } catch (e) { /* 备份失败不影响主流程 */ }
  cache = payload;
  return payload;
}

/* ---------------- 挂机结算 ---------------- */
function ensureWorkshop(save) {
  if (!save.workshop || typeof save.workshop !== "object") save.workshop = { buildings: {} };
  if (!save.workshop.buildings) save.workshop.buildings = {};
  return save.workshop;
}

function buildingState(save, id) {
  const ws = ensureWorkshop(save);
  const st = ws.buildings[id];
  if (!st || !st.built) return null;
  let lv = Math.floor(Number(st.lv) || 1);
  if (!isFinite(lv) || lv < 1) lv = 1;
  if (lv > MAX_LEVEL) lv = MAX_LEVEL;
  st.lv = lv;
  if (typeof st.frac !== "number" || !isFinite(st.frac) || st.frac < 0) st.frac = 0;
  else st.frac = Math.round(st.frac * 1e6) / 1e6;
  return st;
}

function settle(save, id, now) {
  const st = buildingState(save, id);
  if (!st) return { error: "not_built" };
  const def = BUILDINGS[id];
  if (!def) return { error: "unknown" };
  const last = Number(st.lastCollectAt) || Date.now();
  const carry = Math.max(0, Number(st.carryMs) || 0);
  let total = carry + Math.max(0, now - last);
  let units;
  let remain;
  if (total >= CAP) {
    units = Math.floor(CAP / def.cycle);
    remain = 0; // 到达 48 小时上限，余量清零
  } else {
    units = Math.floor(total / def.cycle);
    remain = total - units * def.cycle;
  }
  const lv = st.lv || 1;
  const gain = def.gains[lv - 1];
  const raw = gain * units + (Number(st.frac) || 0);
  let whole = Math.floor(raw + 1e-9);
  let frac = Math.max(0, Math.round((raw - whole) * 1e6) / 1e6);
  if (frac >= 1) { whole += 1; frac = 0; }
  return { units: units, remain: remain, def: def, lv: lv, gain: gain, whole: whole, frac: frac };
}

function applyGain(save, def, whole) {
  const gained = {};
  if (!whole) return gained;
  if (def.type === "coins") {
    save.coins = (Number(save.coins) || 0) + whole;
    gained.coins = whole;
  } else if (def.type === "tomes") {
    save.tomes = (Number(save.tomes) || 0) + whole;
    gained.tomes = whole;
  } else if (def.type === "item") {
    if (!save.items) save.items = {};
    save.items[def.item] = (Number(save.items[def.item]) || 0) + whole;
    gained[def.item] = whole;
  }
  return gained;
}

/* ---------------- HTTP 工具 ---------------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "http://127.0.0.1"
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (c) {
      size += c.length;
      if (size > limit) { reject(new Error("too_large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null); }
      catch (e) { reject(new Error("bad_json")); }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) return json(res, 403, { error: "forbidden" });
  if (file.startsWith(DATA_DIR)) return json(res, 403, { error: "forbidden" });
  fs.stat(file, function (err, stat) {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600"
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------- 请求路由 ---------------- */
const server = http.createServer(function (req, res) {
  const u = new URL(req.url, "http://127.0.0.1");
  const p = u.pathname;

  if (!p.startsWith("/api/")) return serveStatic(req, res, p);

  if (p === "/api/hello") {
    return json(res, 200, { ok: true, version: VERSION, now: Date.now() });
  }

  if (p === "/api/now") {
    return json(res, 200, { now: Date.now(), uptimeMs: Math.round(process.uptime() * 1000) });
  }

  if (p === "/api/save" && req.method === "GET") {
    const cur = readSave();
    if (!cur) return json(res, 404, { error: "no_save" });
    return json(res, 200, cur);
  }

  if (p === "/api/save" && req.method === "PUT") {
    return readBody(req, 2 * 1024 * 1024).then(function (body) {
      if (!body || typeof body.save !== "object" || body.save === null) {
        return json(res, 400, { error: "bad_save" });
      }
      const cur = readSave();
      const baseRev = Number(body.baseRev) || 0;
      if (cur && baseRev && baseRev !== cur.rev) {
        return json(res, 409, { error: "rev_mismatch", rev: cur.rev });
      }
      const out = writeSave(body.save);
      return json(res, 200, { rev: out.rev, updatedAt: out.updatedAt });
    }).catch(function (e) { return json(res, 400, { error: e.message }); });
  }

  if (p === "/api/workshop/collect" && req.method === "POST") {
    return readBody(req, 64 * 1024).then(function (body) {
      const id = body && body.id;
      const cur = readSave();
      if (!cur) return json(res, 404, { error: "no_save" });
      const save = cur.save;
      const st = buildingState(save, id);
      if (!st) return json(res, 409, { error: "not_built" });
      const now = Date.now();
      const r = settle(save, id, now);
      if (r.error) return json(res, 409, { error: r.error });
      if (!r.whole) return json(res, 409, { error: "not_ready" });
      const gained = applyGain(save, r.def, r.whole);
      st.frac = r.frac;
      st.lastCollectAt = now;
      st.carryMs = r.remain;
      const out = writeSave(save);
      return json(res, 200, { rev: out.rev, level: st.lv, gained: gained, state: st, save: save });
    }).catch(function (e) { return json(res, 400, { error: e.message }); });
  }

  if (p === "/api/workshop/upgrade" && req.method === "POST") {
    return readBody(req, 64 * 1024).then(function (body) {
      const id = body && body.id;
      const def = BUILDINGS[id];
      if (!def) return json(res, 409, { error: "unknown" });
      const cur = readSave();
      if (!cur) return json(res, 404, { error: "no_save" });
      const save = cur.save;
      const st = buildingState(save, id);
      if (!st) return json(res, 409, { error: "not_built" });
      const lv = st.lv || 1;
      if (lv >= MAX_LEVEL) return json(res, 409, { error: "max_level" });
      const cost = def.costs[lv - 1];
      if (!cost) return json(res, 409, { error: "bad_level" });
      const needCoins = Number(cost.coins) || 0;
      const haveCoins = Number(save.coins) || 0;
      if (haveCoins < needCoins) {
        return json(res, 409, { error: "coins", need: needCoins - haveCoins });
      }
      const costItems = cost.items || {};
      for (const k in costItems) {
        const have = Number(save.items && save.items[k]) || 0;
        if (have < costItems[k]) {
          return json(res, 409, { error: "item", item: k, need: costItems[k] - have });
        }
      }
      const now = Date.now();
      const r = settle(save, id, now);
      if (r.error) return json(res, 409, { error: r.error });
      const gained = r.whole ? applyGain(save, r.def, r.whole) : {};
      st.frac = r.frac;
      st.lastCollectAt = now;
      st.carryMs = r.remain;
      save.coins = (Number(save.coins) || 0) - needCoins;
      if (costItems && Object.keys(costItems).length) {
        if (!save.items) save.items = {};
        for (const k in costItems) {
          save.items[k] = (Number(save.items[k]) || 0) - costItems[k];
          if (save.items[k] <= 0) delete save.items[k];
        }
      }
      st.lv = lv + 1;
      const out = writeSave(save);
      return json(res, 200, { rev: out.rev, level: st.lv, gained: gained, cost: cost, state: st, save: save });
    }).catch(function (e) { return json(res, 400, { error: e.message }); });
  }

  return json(res, 404, { error: "not_found" });
});

/* ---------------- 启动：端口顺延 ---------------- */
const START_PORT = 8787;
let port = START_PORT;

function tryListen() {
  server.once("error", function (err) {
    if (err && err.code === "EADDRINUSE" && port < START_PORT + 10) {
      port += 1;
      setTimeout(tryListen, 60);
      return;
    }
    console.error("启动失败：", err && err.message);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", function () {
    try { fs.writeFileSync(path.join(DATA_DIR, "port.txt"), String(port)); } catch (e) {}
    const url = "http://127.0.0.1:" + port + "/";
    console.log("────────────────────────────────────────");
    console.log(" 符文禁制 · 本地后端已启动");
    console.log(" 地址： " + url);
    console.log(" 存档： data/save.json（自动备份到 data/backups/）");
    console.log(" 关闭本窗口即停止后端。");
    console.log("────────────────────────────────────────");
    if (!process.env.RC_NO_OPEN) {
      try {
        const cp = require("child_process");
        if (process.platform === "darwin") cp.spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
        else if (process.platform === "win32") cp.spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
        else cp.spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
      } catch (e) { /* 打不开浏览器时手动访问上面的地址 */ }
    }
  });
}

ensureData();
tryListen();
