# Rollup

行程管理应用「若来」的前端项目，英文名 **Rollup**。

线上地址（GitHub Pages）：`https://fishjoe.github.io/rollup/`

## 本地运行

```bash
cd /Users/zhouyu/Projects/rollup
python3 -m http.server 8000
```

打开 <http://localhost:8000/>。所有资源使用相对路径，可直接放在任意子目录。

## 部署到 GitHub Pages

1. 新建或重新命名 GitHub 仓库为 `rollup`（用户 `fishjoe`）。
2. 把本目录内容推送到该仓库的 `main` 分支。
3. 仓库 **Settings → Pages → Build and deployment → Source** 选 `Deploy from a branch`，分支选 `main`，目录选 `/ (root)`，保存。
4. 等待发布后访问 `https://fishjoe.github.io/rollup/`。

> 项目站点的路径由仓库名决定：仓库必须叫 `rollup`，地址才是 `/rollup/`。
> 若仍使用旧仓库 `tripflow`，地址会保持 `/tripflow/`，需要改仓库名或改 Pages 配置。

## 一键部署

在已登录 GitHub CLI（`gh auth login`）的机器上：

```bash
cd /Users/zhouyu/Projects/rollup
chmod +x deploy.sh
./deploy.sh              # 创建/推送 rollup 仓库并配置 Pages
./deploy.sh --delete-old # 部署校验通过后删除旧 tripflow 仓库（会先备份）
```

脚本会校验 `https://fishjoe.github.io/rollup/` 页面可访问后才删除旧仓库。删除前会 clone 旧仓库到 `../tripflow-backup-*`。

## 数据库（可选）

`supabase/schema.sql` 包含下拉选项使用的 `localities` / `places` 表及公共读取策略。若之前已建过，可忽略。

## 版本

当前前端版本：`2.8.2`（见 `data/schema.js`）。修改本地脚本后同步更新 `index.html` 里 `?v=` 参数，避免浏览器缓存旧版。

## 图标与添加到主屏

应用图标由桌面 logo 生成：`assets/logo.png`（页面 logo，圆形裁切）、`assets/apple-touch-icon.png`（iOS 180）、`assets/icon-192.png` / `icon-512.png`（PWA）及 `icon-maskable-512.png`（可裁切图标）。`manifest.webmanifest` 配置添加到主屏，主题色为黑。

## 数据说明

- 行程/团包数据保存在当前浏览器的 `localStorage`，键前缀为 `rollup.`。
- 更换电脑或清理浏览器数据前，请确认已备份；旧版本数据不会自动迁移。
- 团队/地点等下拉选项从 Supabase 读取，需联网。