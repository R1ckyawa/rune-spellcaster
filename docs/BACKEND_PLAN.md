# 技术方案：随包本地后端 + 工坊第一弹准备

> 状态：方案稿（未写代码）
> 适用版本：工坊建设玩法更新 1 之前的架构准备
> 结论先行：可以做「随包本地后端」，但它能把“服务端计时”做到**进程级可信**，不能做到**防玩家改文件**；发布方式与存档来源会从 `file:// + localStorage` 改为 `http://127.0.0.1 + 本地文件`。

---

## 1. 现状与约束

| 项目 | 现状 |
|---|---|
| 页面 | `index.html`（约 1.48 MB，单文件内联全部逻辑与数据）、`codex.html`、`design.html` |
| 启动 | `start.command`（macOS）/ `start.bat`（Windows）直接 `open` / `start` 打开 `index.html`，即 `file://` 协议 |
| 存档 | `localStorage` 两个键：`rune_codex_inventory_v1`（长期存档）、`rune_codex_run_v1`（单局状态） |
| 后端 | 无。仓库内没有 `package.json`、没有服务端代码 |
| Node | 本机可用（实测 v26.13.1），但发行包不保证玩家机器已安装 |
| 发布 | 打 zip 分发，零依赖、双击即玩 |

约束：

1. 不能要求玩家注册账号、联网。
2. 不能破坏“双击即玩”。
3. 玩家机器可能没有 Node。
4. `file://` 下 `fetch` 受限，必须切到 `http://127.0.0.1:端口` 才能访问本地 API。

---

## 2. 方案总览

```
玩家双击 start.command / start.bat
        │
        ├─ 检测 node 是否存在
        │      ├─ 有 ──> node server.js ──> 监听 127.0.0.1:8787
        │      │                              ├─ 静态文件（index/codex/design/assets）
        │      │                              ├─ /api/now    服务端时间
        │      │                              ├─ /api/save   存档读写（文件）
        │      │                              └─ /api/workshop/*  挂机结算（权威）
        │      │         ──> 浏览器打开 http://127.0.0.1:8787/
        │      │
        │      └─ 无 ──> 回退：直接打开 index.html（离线模式，挂机计时降级）
```

技术选型：**零依赖 Node 单文件服务**（只用 `http`/`fs`/`path`/`crypto`），不引入 Express、不建数据库，存档为 JSON 文件 + 备份轮转。理由：与现有“零依赖、拷贝即用”的分发方式最接近，升级成本最低。

---

## 3. 目录与文件变更

```
/                       # 发布包根目录
├─ server.js            # 新增：本地服务（零依赖，约 300~400 行）
├─ index.html           # 修改：增加 API 适配层、时间偏移、离线模式横幅
├─ codex.html           # 修改（可选）：仅版本号
├─ design.html          # 修改：规格与更新日志
├─ start.command        # 修改：优先启动 server.js，失败回退
├─ start.bat            # 修改：同上
├─ assets/              # 不变
├─ docs/CHANGELOG.md    # 修改
└─ data/                # 新增：运行时生成，不进压缩包
   ├─ save.json         # 主存档
   └─ backups/          # save-YYYYMMDD-HHmmss.json，保留最近 20 份
```

`data/` 必须加入 `.gitignore` 与打包排除列表，避免把玩家存档打进发行包。

---

## 4. 接口设计

统一前缀 `/api`，仅监听 `127.0.0.1`，不设鉴权（单机单用户），但校验 `Origin` 为自身地址，防止其他网页调用。

### 4.1 时间

```
GET /api/now
→ 200 { "now": 1764300000000, "uptimeMs": 1234567 }
```

- `now` 为服务进程时间，前端启动时与本地 `Date.now()` 求差，得到 `clockOffset`。
- 后续所有挂机计算统一走 `serverNow() = Date.now() + clockOffset`。

### 4.2 存档

```
GET  /api/save
→ 200 { "save": {...}, "rev": 12, "updatedAt": 1764300000000 }
→ 404 首次运行（无存档）

PUT  /api/save
← { "save": {...}, "baseRev": 12 }
→ 200 { "rev": 13 }
→ 409 { "error": "rev_mismatch", "rev": 13 }   # 多标签页写冲突
```

- 写入流程：写 `save.json.tmp` → `fsync` → `rename` 覆盖 → 归档一份到 `backups/` → `rev++`。
- 服务端做最小校验：必须是对象、含 `coins`/`level`/`allies` 等关键字段、体积上限 2 MB。

### 4.3 挂机（工坊第一弹使用）

```
GET  /api/workshop
→ 200 { "buildings": { "mine": {...}, "library": {...}, "carving": {...} } }

POST /api/workshop/collect
← { "id": "mine" }
→ 200 { "gained": { "coins": 3 }, "state": {...} }
→ 409 { "error": "not_ready" }
```

结算**只在服务端做**，前端只展示；这是“服务端计时”的实际着力点。

---

## 5. 挂机计时模型（对应已确认的规则）

每个建筑保存三个字段：

```json
{ "built": true, "builtAt": 1764300000000, "lastCollectAt": 1764300000000, "carryMs": 0 }
```

结算函数（服务端）：

```
cycle  = mine 1h / library 1h / carving 3h
CAP    = 48h
total  = carryMs + (now - lastCollectAt)

if total >= CAP:
    units  = floor(CAP / cycle)
    carry  = 0            // 到达 48h 上限，余量截断为 0（已确认）
else:
    units  = floor(total / cycle)
    carry  = total - units * cycle   // 余量保留（已确认）

lastCollectAt = now
```

- 建造完成视为“第一次收取”，`lastCollectAt = builtAt`，产出 0。
- 满 1 小时 / 3 小时后才出现可收取产物（已确认）。
- 三建筑各自独立字段，互不影响。

---

## 6. 前端改造方式（按侵入度从低到高）

现有 `index.html` 里存档读写是**同步**的 `localStorage.getItem/setItem`，直接改成异步 `fetch` 会牵动大量调用点。建议分三步落地，第一步就足以支撑挂机：

**第一步（低风险，建议先做）**
- 保留 `localStorage` 为唯一游戏内数据源，所有玩法逻辑不改。
- 启动时拉一次 `/api/now`，得到 `clockOffset`；挂机相关时间全部改用 `serverNow()`。
- 增加 `/api/save` 的**后台镜像**：`localStorage` 变更后 1 秒防抖 PUT，失败静默重试；仅作备份与跨浏览器恢复用。

**第二步（中风险）**
- 挂机的“收取”改为调 `/api/workshop/collect`，收益以服务端返回为准，前端只更新 UI。
- 存档以服务端为准：启动先 GET，若服务端 `rev` 更新则覆盖本地；否则走镜像上传。

**第三步（高风险，可选）**
- 全量改为以服务端存档为准，`localStorage` 仅作缓存。

**离线模式（无 Node 或服务未启动）**
- 顶部显示一条黄色提示：「离线模式：挂机计时暂停，存档仅保存在本浏览器」。
- 挂机按钮置灰并说明原因；其余玩法照常（继续用 `localStorage`）。
- 玩家装好 Node 后再启动，自动走一次「本地存档 → 服务端」迁移（见第 7 节）。

---

## 7. 存档迁移

1. 启动后 `GET /api/save` 返回 404，且本地存在 `rune_codex_inventory_v1` → 弹一次确认：「检测到浏览器存档，是否迁移到本地文件？」
2. 确认后 `PUT /api/save` 上传，成功后写标记 `rune_codex_backend_migrated=1`，本地键**保留不删**作为回滚点。
3. 迁移后如服务端存档损坏，可「从浏览器存档恢复」。
4. 未确认迁移时，按离线模式运行，不双写，避免两份数据分叉。

存档结构不变（仍是 `INV` 对象），只在顶层加 `saveVersion: 2` 与 `workshop`、`garden` 字段，老存档缺字段时用默认值补齐。

---

## 8. 反作弊边界（必须如实告知）

本地后端的可信度上限：

| 威胁 | 是否可防 |
|---|---|
| 玩家改浏览器 `localStorage` 时间戳 | 可防（服务端结算） |
| 玩家改系统时钟 | 部分可防：可用 `process.uptime()` 单调时间兜底，但重启后失效 |
| 玩家直接编辑 `data/save.json` | **不可防**（文件在玩家手里） |
| 玩家改 `server.js` | **不可防** |

因此“服务端计时”在本方案里的真实价值是：**统一时钟、跨浏览器存档、把挂机收益从“随手改”提高到“需要懂文件格式去改”**。如果要求真正防作弊，只能走公网部署 + 账号，那是另一套方案（本次未选）。

---

## 9. 启动脚本改造

`start.command`：

```bash
cd "$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  node server.js &          # 端口冲突时 server.js 自行顺延 8787→8797
  sleep 1
  open "http://127.0.0.1:8787/"
else
  open "index.html"         # 离线模式
fi
```

`start.bat` 同逻辑（`where node`、`start "" http://127.0.0.1:8787/`）。

`server.js` 需要处理：端口占用顺延、重复启动检测（已有实例则直接开浏览器）、关闭窗口即退出、仅绑定 `127.0.0.1`。

---

## 10. 打包与发布影响

- 包内新增 `server.js`；`data/` 运行时生成，**不打包**。
- Windows 首次运行可能弹防火墙提示（仅本地回环监听，可选允许/拒绝，拒绝则退化为离线模式）。
- 玩家若无 Node，游戏仍可玩，但挂机不可用——需要在 `README`/启动失败提示里写清楚。
- 建议随工坊第一弹发布，版本号 `v5.8.0`。

---

## 11. 工坊第一弹的数据结构（下一轮实现用）

```js
INV.workshop = {
  buildings: {
    mine:    { built: false, builtAt: 0, lastCollectAt: 0, carryMs: 0 },
    library: { built: false, builtAt: 0, lastCollectAt: 0, carryMs: 0 },
    carving: { built: false, builtAt: 0, lastCollectAt: 0, carryMs: 0 }
  }
};

INV.garden = {
  land: 2,                       // 已购土地数，上限 16
  plots: [                       // 长度 16，前 land 块可用
    { crop: "生菜", plantedAt: 0, readyAt: 0 }  // crop 为空表示空地
  ],
  seeds:   { "生菜": 3 },        // 背包「种子」栏
  produce: { "生菜": 6 },        // 背包「田园素材」栏（含 9 种调料）
  devices: { "铁锅和锅铲": true },
  recipes: { "地牢麻辣烫": true }
};
```

- 地牢掉落素材仍留在原有「素材」栏，不进入 `garden.produce`（已确认）。
- 空闲田地播种时从 `seeds` 扣 1；收获进 `produce`；「重」作物收获后保留 `crop`，只重置 `readyAt`。
- 铲除：生长中也可铲除，确认后 `crop` 置空；「重」作物铲除后需重新买种子（已确认）。

---

## 12. 验收清单（实现时逐条打勾）

- [ ] 有 Node：双击启动 → 浏览器打开 `http://127.0.0.1:8787/`，游戏可玩
- [ ] 无 Node：启动脚本回退打开 `index.html`，顶部显示离线提示
- [ ] 端口 8787 被占用时自动顺延，且不会重复启动多个实例
- [ ] `/api/now` 与本地时间偏移正确，系统改时间后挂机不虚增
- [ ] 首次运行检测到 `localStorage` 存档 → 可一键迁移，迁移后旧键保留
- [ ] `save.json` 写入为原子写，异常退出不产生半截文件
- [ ] 两个标签页同时修改 → 后写者收到 409 并提示刷新，不静默覆盖
- [ ] 48 小时上限触发时余量清零；未达上限时余量保留
- [ ] 三座建筑独立计时、可同时累积
- [ ] 关闭浏览器再打开，挂机收益按服务端时间补齐

---

## 13. 仍需你拍板的两点

1. **无 Node 的玩家**：接受“能玩但挂机不可用”，还是要求启动器引导安装 Node（体积与门槛都会上升）？
2. **多标签页策略**：409 时直接提示“刷新页面”，还是允许“以本页为准强制覆盖”？
