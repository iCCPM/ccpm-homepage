# 核电建设管理智库（示例首页）

核电机组工期、投资与关键链协同管控平台 — 本地可运行高保真原型。

## 快速开始

需要 Node.js ≥ 22.13（见 `package.json` 的 `engines`；本机开发默认可用 Node 22）。`.env.example` 只是模板，服务端只加载 `.env`，不会自动加载 `.env.example`：

```bash
cp .env.example .env   # 复制为 .env 后按需配置 CCPM_SYSTEM_URL / INTERNAL_SSO_URL 等
npm install
npm run dev            # API http://127.0.0.1:8787 + Web http://127.0.0.1:5174
# 本机 5173 若已被其他进程占用，开发服务固定使用 5174，不改占用方。
```

本机开发默认用 `better-sqlite3` 访问 SQLite。`SQLITE_DRIVER=node:sqlite` 与 CCPM360 使用同一种 Node 内置驱动，要求 Node ≥ 22.13，不依赖 `better-sqlite3` 的预编译包。

生产构建：

```bash
npm run build
npm start              # 同一端口托管 API + dist
```

## 验证

项目内置自检、完整链路与独立进程检查脚本：

```bash
npm run selfcheck        # 需 API 已启动（或配合 SELFCHECK_BASE）；健康检查、公开目录、造价隔离、后台未登录拒绝
npm run fullchain        # 完整链路：四态、审核、互动防刷、后台三权分离、目录批次与专题流转等
npm run verify           # 自动起临时库 + 动态空闲端口，依次跑 selfcheck、fullchain 与热门窗口检查（不写示例库）
npm run verify:runtime   # 独立进程检查：生产模式冒烟、会话跨重启、备份输出（临时目录，不写示例库）
```

测试前提与说明：

- 数据档为 `demo`（`DATA_PROFILE=demo`），并开启示例身份 `DEMO_AUTH_ENABLED=true`。
- 四个脚本（`selfcheck` / `fullchain-test` / `verify-isolated` / `runtime-checks`）与服务端一致，启动时只加载仓库根目录 `.env`；因此脚本读取的 `CCPM_SYSTEM_URL`、`CCPM_OFFICIAL_URL`、`SQLITE_DRIVER` 等与服务端同源。`verify` 启动子服务时继承已加载的环境，不覆盖 `.env` 里的 `SQLITE_DRIVER`；`verify:runtime` 的生产档子进程显式传 `DEMO_AUTH_ENABLED=false`，防止本机 `.env` 打开示例身份。
- `npm run fullchain` 会写库（投稿、评论、目录草稿与发布、审计等）；建议用 `npm run verify` 在临时库上运行。直接对已启动服务运行 `fullchain` 时，请使用示例库或专门的测试库。**`fullchain` 对同一持久库同一天建议只跑一次**：点击登记按「同一用户同一天同一内容只计一次」，同一天第 5 次运行可能因示例身份均已点击而失败；推荐用 `npm run verify`（临时库）。
- `CCPM_OFFICIAL_URL` 未设置时，自检断言集团内网正式地址为「待接入」；若设置了该变量，自检改为断言 `officialConfigured=true` 且 `officialUrl` 与其一致。另有可选环境变量用于严格断言：`EXPECT_SQLITE_DRIVER`（如 `better-sqlite3` / `node:sqlite`）、`EXPECT_DATA_PROFILE`（如 `demo`）、`EXPECT_CCPM_CONFIGURED=false`（要求 CCPM 本机联调地址未配置）。
- `COMMENT_DAILY_LIMIT` 需不大于 25（默认 20），否则「评论每日上限」检查无法在 25 次内触发 429。
- `SELFCHECK_BASE` 可覆盖被测服务基地址（默认 `http://127.0.0.1:8787`）。
- `verify`（临时库、动态空闲端口）通过 `node:net` 动态获取空闲端口后启动临时服务，并在健康检查中校验响应者的 `dbFile` 为本次临时库文件名且 `dataProfile=demo`（端口竞争时换端口重试），无需预留固定端口段；`verify` / `verify:runtime` 会自行拉起并关闭服务、清理临时文件。

## 环境变量

见 `.env.example`（模板，复制为 `.env` 后生效；服务端不读取 `.env.example`）：

| 变量 | 说明 |
|------|------|
| `PORT` / `SESSION_SECRET` | 监听端口；会话签名密钥。`DATA_PROFILE=production` 时必须设为非默认值（启动服务与运行备份均适用） |
| `TRUST_PROXY` | Express 反代信任配置（如 `1` 表示信任一层反向代理）；反代终止 HTTPS 时设为 `1`，服务端据此取真实协议（`req.secure`）。`COOKIE_SECURE=true` 必须配合 `TRUST_PROXY`（反代 HTTPS 时 `TRUST_PROXY=1` 且由反代终止 HTTPS），否则登录 Cookie 不会下发 |
| `COOKIE_SECURE` | 会话 Cookie 是否仅经 HTTPS 发送，默认 `false`；生产走 HTTPS 时设为 `true`，且必须同时设置 `TRUST_PROXY`（反代终止 HTTPS 时 `TRUST_PROXY=1`），否则登录 Cookie 不会下发 |
| `DATA_PROFILE` | `demo`（默认）：使用 `server/data/demo.sqlite`，默认开放示例身份；`production`：使用 `server/data/prod.sqlite`，`DEMO_AUTH_ENABLED` 默认关闭且禁止开启（设为 `true` 会启动报错） |
| `DEMO_AUTH_ENABLED` | 仅本机演示用的示例身份开关，不可作生产认证。`demo` 档默认开启；`production` 档禁止开启（设为 `true` 会启动报错）。`.env.example` 中默认注释，复制为 `.env` 后可显式写出 `DEMO_AUTH_ENABLED=true` |
| `SQLITE_DRIVER` | `better-sqlite3`（默认，本机开发）或 `node:sqlite`（Node ≥ 22.13，与 CCPM360 一致） |
| `DB_PATH` | 可选，覆盖默认数据库文件路径 |
| `CCPM_SYSTEM_URL` / `CCPM_OFFICIAL_URL` | 本机联调入口为 `http://127.0.0.1:8088/`；集团内网正式地址未配置时留空，页面显示「待接入」 |
| `COMMENT_DAILY_LIMIT` / `COMMENT_MAX_LENGTH` | 同一用户每日评论上限（默认 20，超出返回 `429 COMMENT_LIMIT`）、单条评论最大长度（默认 1000） |
| `INTERNAL_SSO_URL`、`GROUP_VI_GUIDELINE`、`HOT_WEIGHTS`、`HOT_DEFAULT_WINDOW_DAYS`、`DATA_AS_OF`、`SNAPSHOT_BATCH`、`PRIS_REFERENCE_URL` | 内网登录（待接入）、视觉变量与热门权重、数据日与示例批次号 |

示例库为 `server/data/demo.sqlite`，正式库为 `server/data/prod.sqlite`，两者分开。

## 示例身份

仅 `DEMO_AUTH_ENABLED=true` 时可用，**不可作生产认证**。登录、内容管理、造价权限分开：

| 身份 | 能力 |
|------|------|
| 示例·普通用户 | 登录后可投稿、点赞、评论；无造价明细 |
| 示例·投稿人 | 投稿/评论/本人记录 |
| 示例·造价授权 | 造价明细读取与维护（≠审核，≠改授权名单）；可进 `/admin` 的造价维护 |
| 示例·内容审核 | 审核与专题/经验/同行/关键链介绍（≠造价）；可进 `/admin` |
| 示例·系统管理 | 机组/规划/华龙维护与造价授权名单（默认无造价明细、无审核）；可进 `/admin` |

## 统一后台 `/admin`

登录后按权限显示标签页；未登录或无权限访问 `/api/admin/*` 返回 403：

- 审核（内容审核）：投稿与评论的通过、发布、退回（退回必填原因）；条目带 `type`（practice / news / comment）。
- 经验 / 同行 / 专题 / 关键链介绍（内容审核）：编辑字段、新建专题、送审、通过、发布、退回、撤回；专题未发布不公开，首期不进热门。
- 机组 / 规划 / 华龙（系统管理）：编辑目录草稿、发布草稿、查看批次历史并切回。
- 造价维护（造价授权）：维护造价明细；造价授权（系统管理）：授予/撤销造价授权名单。
- 审计（可进后台的身份）：查看最近操作（`GET /api/admin/audit`）。

三类权限保持分开：系统管理默认看不到造价明细、不能审核；内容审核不能看造价、不能改授权名单；造价授权不能审核、不能改授权名单。

## 数据批次

目录类数据（机组 / 规划 / 华龙 / 造价）在后台按批次维护：

- 保存草稿只写入草稿表，不替换前台；前台继续读取当前已发布文档；保存草稿不传批次号时，默认批次号含 `DRAFT`。
- 发布草稿后才替换前台，并记入批次历史（批次号、数据日、来源、是否示例）；发布后对应草稿被清除，无草稿时再次发布返回 409 `NO_DRAFT`。
- 批次历史可查看（不返回 payload），也可切回任一历史批次；切回后草稿同样被清除，并新增一条 `activate` 批次记录。
- 初始种子批次（本地示例种子）不进批次历史，不可切回。
- 生产环境（`DATA_PROFILE=production`）空库且未发布任何批次时，目录接口返回空数组，不展示示例种子。
- 每次保存草稿、发布、切回都写入审计日志；示例数据保持「示例数据，非生产数据」口径。

## 备份

先备份数据，再更新程序：

```bash
npm run backup              # 写到 server/data/backups/<profile>-<时间戳>/
npm run backup -- <目录>     # 指定备份目录
```

- `backup.ts` 要求 `DB_PATH` 指向的数据库文件已存在；文件不存在时直接失败（退出码非 0），不会新建空库。
- 使用 SQLite `VACUUM INTO` 生成一致性快照，备份的是当前 `DB_PATH` / `DATA_PROFILE` 对应的主库。
- 备份输出包含同名快照 `.sqlite`、球体 `global-nuclear-globe/data.csv`（若本机存在，备份为 `global-nuclear-globe-data.csv`）和 `manifest.json`（当前发布批次说明）。
- `manifest.json` 字段使用 camelCase（如 `backedUpAt`、`dataProfile`、`dbFile`、`dataAsOf`、`snapshotBatch`、`catalogPublished`，其中 `catalogPublished` 元素含 `key`、`batch`、`dataAsOf`、`isExample` 等）。
- `DATA_PROFILE=production` 时运行备份需配置非默认 `SESSION_SECRET`（与启动服务一致）。
- 恢复前先停服务，再把库文件拷回 `server/data/`；示例库与正式库分开备份。代码回退与数据回退需分别决定。

## 会话

登录会话保存在智库自己的 SQLite 库 `sessions` 表（与 CCPM360 分开），服务重启后已登录会话仍有效；退出登录会销毁会话并记录审计。会话 Cookie 默认不强制 HTTPS（`COOKIE_SECURE=false`）；生产通过 HTTPS 访问时设 `COOKIE_SECURE=true`，并同时设置 `TRUST_PROXY=1` 且由反向代理终止 HTTPS（`COOKIE_SECURE=true` 必须配合 `TRUST_PROXY`，否则服务端识别不到 HTTPS，登录 Cookie 不会下发）。

## 模块

一级菜单：总览 · 全球态势（本地球体） · 核电发展规划 · 国内工期 · 华龙项目群 · 造价分析（授权） · 先进建造技术专题 · 经验反馈 · 同行动态 · 热门内容 · 关键链 · 提交与审核，另设管理后台 `/admin`。

- 首页按同一顺序只放精简摘要和入口，完整内容在各自子页（`/units/global`、`/plans`、`/units/domestic`、`/projects/hualong`、`/cost`、`/topics`、`/knowledge/experience`、`/knowledge/peers`、`/hot`、`/ccpm`、`/contribute`）。
- 经验反馈（现场问题、做法与效果）与同行动态（来源、日期）在菜单和首页分开；先进建造技术专题只讲技术、适用工况与边界，不重复刊登经验正文。
- 首页不提供可点的点赞和评论；点赞、评论在完整详情页。评论须审核发布后才公开并计入热门；点击由服务端在登录用户打开已发布详情时登记，同一用户同一天对同一内容只计一次。
- 热门首页只显示近 7 日前五名；完整页保留 7/30 日、点击/互动与分类筛选。专题首期不进入热门。

数据均为本地示例；页面显著标注「示例数据，非生产数据」。
