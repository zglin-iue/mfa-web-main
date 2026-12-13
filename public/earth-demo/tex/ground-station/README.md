# 地面站动画素材

这个目录放 AE 导出的地面站动画序列帧，以及打包后的雪碧图。

## 当前状态

**当前已接入 AE 序列帧（单层）**：源素材 `C:\Users\10403\Desktop\容器 129759`（400×400、121 帧、30 fps），
由 `scripts/pack-ground-station-sprite.py` 打包成 `ground-station-sheet.png`（120 帧 / 12×10 / 单元 128px /
1536×1280 / 约 1.6 MB）+ `ground-station-sheet.json` + `src/ground-station-sprite-data.js`
（120 帧、30 fps、4 秒循环）。

**贴图 URL 带内容指纹**：前端加载雪碧图用的是 `ground-station-sheet.png?v=<digest>`，
`digest` 由打包脚本对 PNG 做 sha1 取前 10 位写进清单（帧数、行列没变、只是画面变了，URL 也会变）。
静态资源默认 `public, max-age=3600`，**不带指纹的话换素材后浏览器会继续用旧图**，
而清单里的行列已经是新的 —— 行列对不上就会把相邻几格一起采出来，表现为“一个站点同时出现好几张/好几圈”。
所以换素材务必重跑打包脚本，不要手工替换 PNG。

**上层动图已移除**（2026-10-23 用户要求）：`ground-station-sheet-upper.png`、
`src/ground-station-upper-sprite-data.js` 与图层里的 `stationUpperGroup`、面板的「上层动图高度 / 大小」
一起删掉了。只保留贴地表的一层，播放速度由面板「地面站动画速度」调（`stationAnimSpeed`，默认 1.00×）。

若把 `src/ground-station-sprite-data.js` 里的 `GROUND_STATION_SPRITE` 置为 `null`，前端会回落到
**着色器程序化动画**（中心光点 + 两圈向外扩散的脉冲环，12 个站错开相位）。

## 想换成 AE 里的动画

1. AE 渲染队列导出 PNG 序列（**RGBA / Straight alpha / 透明背景**），放到 `tex/ground-station/frames/`：

   | 项目 | 建议值 |
   | --- | --- |
   | 合成尺寸 | 128 × 128（最大 256，地图上显示很小） |
   | 帧率 / 长度 | 24 fps × 1 秒 = 24 帧，首尾能接上 |
   | 渲染 | PNG 序列，RGB + Alpha，Straight（Unmatted），sRGB |
   | 背景 | 全透明，发光边缘留 8–16 px 安全区 |

2. 打包（会同时生成雪碧图、清单和前端数据模块）：

   ```powershell
   python scripts/pack-ground-station-sprite.py --input tex/ground-station/frames
   ```

3. 把 `src/communication-satellite-layer.js` 里 `ground-station-sprite-data.js?v=` 的版本号改一位，
   刷新页面即生效；不需要改渲染代码。

## 想换回着色器动画

删掉本目录下的 `ground-station-sheet.png` / `ground-station-sheet.json`，并把
`src/ground-station-sprite-data.js` 恢复成 `export const GROUND_STATION_SPRITE = null;`。

## 说明

- 序列帧会被打包成 `ground-station-sheet.png`（行优先、从左上开始），前端按清单里的行列切 UV 播放。
- 颜色会被「地面站颜色」乘算染色；想要素材原色，把该颜色调成纯白 `#ffffff`。
- 面板上的「地面站动画」开关控制整组动画，关掉后回到静态圆点。
- 素材体积很小（24 帧 128px 约 70–150 KB），但有 `.gitignore` 的 `tex/` 规则，入库需要 `git add -f`。
