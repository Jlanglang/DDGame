# DDGame · 豆豆游戏合集

在线玩：<https://jlanglang.github.io/DDGame/>

一个纯前端的游戏合集：每个游戏一个独立目录，互相不 import，零构建（`darklegend` 除外），双击 `index.html` 就能玩。

## 游戏

| 目录 | 游戏 | 类型 |
|---|---|---|
| `games/doudou` | 守护豆豆 | 塔防 / 射击 |
| `games/wordtower` | 豆豆单词塔 | 塔防 / 单词 |
| `games/hero` | 豆豆勇者 | 横版动作 |
| `games/cube` | 豆豆魔方 | 益智 / 3D |
| `games/rhythm` | 节奏豆豆 | 节奏 / 音乐 |
| `games/cardfight` | 卡牌战斗 | 养成 / 策略 |
| `games/darklegend` | 豆豆海岛幻想 | 刷装 / 传奇 |
| `games/catchalien` | 豆豆捉外星人 | 推理 |
| `games/zombie` | 豆豆大战僵尸 | 放置 / 策略 |

## 本地运行

- 大部分游戏：直接双击对应目录的 `index.html`。
- 也可以在仓库根起个静态服务：`python -m http.server 8183`，访问 <http://localhost:8183/>。
- `games/darklegend` 是 Vite 工程：开发用 `npm run dev`，单文件版是 `dist/index.html`。

## 目录与开发约定

- 改哪个游戏先读 `games/<id>/ANCHOR.md`（文件职责、状态机、数值在哪、雷区）。
- 通用规则、游戏索引、文档地图见 [`AGENTS.md`](AGENTS.md)。

## 许可

- **代码**：MIT，见 [`LICENSE`](LICENSE)。
- **美术 / 音频素材**：保留所有权利，禁止商用、再分发、换皮和用于 AI 训练，见 [`LICENSE-ASSETS.md`](LICENSE-ASSETS.md)。
- **第三方库**：`games/stickyfeet/vendor/three.min.js`（three.js，MIT）等，各自按原许可。
