# ORION World Statistics Dashboard

基于 React + TypeScript + Vite 的高保真前端还原版本。地图使用 `world-atlas` 的真实世界地理数据，经 `topojson-client` 转换后用 `d3-geo` 投影渲染；不是纯手绘形状。

## 运行

```bash
npm install
npm run dev
```

浏览器访问终端输出地址即可。

## 构建

```bash
npm run build
npm run preview
```

## 技术点

- React 组件化 dashboard
- `world-atlas` 真实世界地图素材包
- `d3-geo` 地理投影
- `topojson-client` TopoJSON 转 GeoJSON
- SVG 曲线航线、发光点、信息浮层
- CSS 玻璃拟态、阴影、模糊、响应式布局
