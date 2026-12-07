# cardfight 场景 / cut-in 素材

> 2026-12-07 生成，同日按「立牌要站得住」重做。零构建静态素材，全部 WebP。
> 授权：和仓库其他美术素材一样，**保留所有权利**，不适用代码的 MIT，见仓库根 [`LICENSE-ASSETS.md`](../../../LICENSE-ASSETS.md)。

## 场景（1280×720）

**构图约定（重做用）**：机位在人眼高度略微俯视；画面下方约 42% 是一整片**连续、平整、空着的地面**；
中央 x≈250–1030 / y≈420–700 不放任何建筑、悬崖、岩浆，留给立牌站位；
石柱、旗帜、雕像一律贴左右画面边缘；地平线在 y≈400–430。

| 文件 | 章节 | 构图 |
|---|---|---|
| `scenes/trial.webp` | 试炼台 | 黄昏云海平台：整片石质广场铺满下半屏，地面刻紫色符文，左右金饰石柱+紫旗，远处尖峰群山与城堡剪影 |
| `scenes/moss.webp` | 苔庭 | 月夜废墟庭院：青苔石板广场铺满下半屏，地面圆形法阵，断柱藤蔓、萤火，远处哥特城堡与满月 |
| `scenes/lava.webp` | 熔岩坑 | 火山黑曜石广场铺满下半屏，地面裂缝透橙光+法阵，四周火盆、熔岩瀑布，远处火山口 |
| `scenes/cliff.webp` | 夜翼崖 | 月夜古堡前石台铺满下半屏，地面紫色法阵，两侧紫旗石柱、浮空碎岛、瀑布，城堡窗透暖光 |

生成：seedream 5.5，2048×1152 出图，Pillow 缩到 1280×720 转 WebP quality 86（单张 140–160KB）。
调色对照：立牌在 `battle.html` 里按 `#stage[data-scene=...]` 加 `filter`，暖黄昏/冷月光/熔岩橙/月夜蓝各一套。

## 技能 cut-in（1600×900）

| 文件 | 英雄 | 参考 | 提示词摘要 |
|---|---|---|---|
| `cutins/dajian.webp` | 紫垣 | `cutouts/actions/dajian-7.webp` | 紫发巨剑横斩、紫电、径向速度线、暗色电影背景、无文字 |
| `cutins/aurora.webp` | 极光 | `cutouts/actions/aurora-1.webp` | 蓝发鲸鱼法杖狙击、水光/光束、径向速度线、暗色背景、无文字 |
| `cutins/yueguang.webp` | 银翎 | `cutouts/actions/yueguang-3.webp` | 银发白翼白龙杖前刺、白金圣光/羽毛、径向速度线、暗色背景、无文字 |

生成：seedream 5.5 edit（参考现有 battle 立牌，保持角色外观），1600×900，Pillow 转 WebP quality 85。

## 使用

- 战斗页：`battle.js` 的 `SCENE_BG` / `CUTIN` 映射。
- 关卡页：`index.html` 按 `LEVEL.scene` 显示 `assets/scenes/<scene>.webp`。
- 新增场景只需加图 + 在 `levels.js` 的 `SCENES` / `LEVELS[].scene` 登记。
