# Repository Instructions for All AI Agents & Bots (AGENTS.md)

本项目为 **「核电建设管理智库」**（React 19 + Vite 8 + Express 5 + better-sqlite3，最终部署于集团封闭局域网）。

## 强制前置阅读（Mandatory Before Any UI / Feature Change）
1. **UI 与交互修改铁律**：任何涉及页面布局、导航、组件、图表、后台表单或样式的改动，**开工前必须完整阅读** [doc/UI-STYLE-GUIDE.md](doc/UI-STYLE-GUIDE.md) 与 [.stitch/DESIGN.md](.stitch/DESIGN.md)，严格遵守其中定义的色值、字体、3 档桌面响应式断点（1280 / 1440 / 1920）、单行导航规范、图形优先原则及交互细节，**禁止自由发挥导致视觉风格漂移**。
2. **封闭局域网零外链红线**：严禁引入任何外网字体、外网 CDN、外网图片或在线脚本；第三方依赖（如 ECharts、Excel 解析库）必须本地安装并离线打包进 `dist/`。
3. **服务端权限与脱敏红线**：造价明细、集团内部共性预警、敏感对标报告/进度计划、内部制度算表等受控内容，未授权时必须由**服务端直接拦截/裁剪**，严禁前端隐匿绕过；演示环境所有数据须脱敏并标注「示例数据，非生产数据」。
4. **禁止原生弹窗**：严禁使用 `window.alert`、`window.prompt`、`window.confirm`。

## 编码与审查闭环（For Orca / Multi-Agent Workflows）
- **编码阶段**：完成后必须跑通 `npm run build`、`npm run lint`（0 errors）与 `npm run verify`。
- **审查阶段**：除代码与安全逻辑外，必须对照 [doc/UI-STYLE-GUIDE.md](doc/UI-STYLE-GUIDE.md) 第 7 节「审查与视觉验收强制清单」在 `1280×800` / `1440×900` / `1920×1080` 下实测确认：无横向溢出、无文字重叠、零外网请求、零控制台报错、选中态清晰可辨。任一项不达标一律打回修复。
- **群聊汇报规范**：多 bot 协作群里汇报尽量精炼（仅列结论、关键改动与验收结果），避免刷屏大段日志消耗无效上下文。
