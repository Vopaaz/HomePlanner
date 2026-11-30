# HomePlanner

HomePlanner 是一个在平面图上按真实尺寸规划家具摆放的网页应用。多个平面图共用家具库，各自保存比例尺、摆放和测量。图片和项目数据在浏览器内处理，并尝试保存到 IndexedDB。可用 JSON 导出家具库或完整项目。

## 本地运行

使用 Node.js 24 或更新版本。

```sh
npm ci
npm run dev
npm test
npm run build
```

## GitHub Pages

在仓库的 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**。工作流在 `master` 更新时运行测试、构建并部署 `dist/`，也支持手动启动。项目使用相对资源路径，可以从仓库子路径提供。
