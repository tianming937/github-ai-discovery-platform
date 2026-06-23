# GitHub AI 项目发现台

单文件 GitHub 项目发现工具，并通过 GitHub Actions 每天自动更新五层 Top 1 静态快照。

## 在线使用

项目发布到 GitHub Pages 后，可直接访问：

```text
https://tianming937.github.io/github-ai-discovery-platform/
```

页面是静态 HTML，任何人都可以直接浏览五层方法、实时查询器和每日 Top 1 快照。仓库所有者配置 Actions 后，快照会每天自动刷新。

## 自动更新时间

- 每天北京时间 `08:20`
- GitHub Actions Cron：`20 0 * * *`
- 支持在 Actions 页面手动运行
- 更新、校验和测试全部通过后，直接提交默认分支
- 任一榜单获取、数据校验或测试失败时不提交，线上继续使用旧快照

## 仓库配置

进入独立 GitHub 仓库的 **Settings → Secrets and variables → Actions**。

### Variables

| 名称 | 值 |
| --- | --- |
| `AI_BASE_URL` | `https://api.deepseek.com` |
| `AI_MODEL` | `deepseek-v4-flash` |

### Secret

| 名称 | 值 |
| --- | --- |
| `AI_API_KEY` | 重新生成的 DeepSeek API Key |

不要把 API Key 写入 `index.html`、脚本、JSON、README 或提交记录。曾经发送到聊天、日志或截图中的 Key 应立即撤销并重新生成。

如果不设置 `AI_API_KEY`，更新任务仍会运行，新项目使用 GitHub 原始语言简介。模型调用失败时也会自动回退到原简介。

### Actions 权限

进入 **Settings → Actions → General → Workflow permissions**：

1. 选择 **Read and write permissions**。
2. 如果默认分支启用了保护规则，需要允许 `github-actions[bot]` 直接推送，或调整规则以符合“成功后直接提交默认分支”的策略。

## 本地运行

启动带刷新接口的本地页面：

```powershell
node scripts\dev-server.mjs --port 8787
```

打开 `http://127.0.0.1:8787/index.html` 后，可以点击页面里的「刷新 Top 1」按钮。按钮会调用本地接口执行更新脚本，成功后自动重载页面。

```powershell
node scripts\update-top-repos.mjs --dry-run
```

`--dry-run` 只抓取、生成和校验，不写入文件。

执行真实更新：

```powershell
node scripts\update-top-repos.mjs
```

不建议在命令历史中直接写 Key。需要本地测试模型时，通过当前终端临时环境变量注入，并在测试后关闭终端。

## 测试

```powershell
node --test tests\update-top-repos.test.mjs
node --test tests\dev-server.test.mjs
node tests\anchor-navigation.test.js
node tests\mobile-layout.test.js
node tests\layer-top-repositories.test.js
node tests\workflow-config.test.js
```

## 数据文件

- `data/top-repos.json`：静态快照数据真源。
- `scripts/update-top-repos.mjs`：抓取、AI 简介、校验和页面渲染。
- `scripts/dev-server.mjs`：本地静态服务和刷新接口。
- `.github/workflows/update-top-repos.yml`：每日任务和提交门禁。
- `index.html`：可直接打开的最终页面。

## 自己部署一份

1. Fork 本仓库。
2. 在仓库 Settings 中开启 GitHub Pages，来源选择 `main` 分支根目录。
3. 在 **Secrets and variables → Actions** 配置可选模型参数。
4. 在 Actions 页面手动运行一次 `Update daily Top 1 snapshots`，确认快照可以更新。

不配置模型 Key 也可以使用，项目会保留 GitHub 原始语言简介。
