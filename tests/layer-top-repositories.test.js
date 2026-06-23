const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "top-repos.json"), "utf8"));
const snapshotCards = [...html.matchAll(/class="top-repo"/g)];
const todayInBeijing = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
}).format(new Date());

assert.equal(snapshotCards.length, 5, "五层卡片应各包含一个 Top 1 项目快照");
assert.doesNotMatch(html, /class="hint"/, "应删除与正文重复的提示块");

snapshot.layers.forEach((layer) => {
  const repository = layer.fullName;
  assert.match(html, new RegExp(repository.replace("/", "\\/")), `缺少项目 ${repository}`);
});

assert.equal(snapshot.layers.length, 5, "静态快照数据应包含五层");
assert.equal(
  snapshot.layers.every((layer) => layer.snapshotDate === todayInBeijing),
  true,
  `每层快照都应标注北京时间当天日期 ${todayInBeijing}`
);
assert.match(html, new RegExp(todayInBeijing, "g"), "页面应显示北京时间当天快照日期");
assert.match(html, /id="refreshTopRepos"/, "页面应提供刷新 Top 1 按钮");
assert.match(html, /\/api\/refresh-top-repos/, "刷新按钮应调用本地刷新接口");
assert.match(html, /近 7 天 AI 工具/, "查询预设应同步为近 7 天");
assert.match(
  html,
  /ai:\s*\{[\s\S]*?created:\s*daysAgo\(7\)/,
  "AI 工具预设应使用近 7 天创建时间"
);
assert.match(html, /<!-- TOP_REPOS_START -->/, "页面应包含快照更新起始标记");
assert.match(html, /<!-- TOP_REPOS_END -->/, "页面应包含快照更新结束标记");
assert.match(html, /<!-- MODEL_SETTINGS_START -->/, "页面应包含模型设置起始标记");
assert.match(html, /<!-- MODEL_SETTINGS_END -->/, "页面应包含模型设置结束标记");
assert.match(html, /<h2[^>]*>模型设置<\/h2>|id="modelSettingsTitle">模型设置<\/h2>/, "页脚应显示模型设置");
assert.match(html, /https:\/\/api\.deepseek\.com/, "模型设置应显示 API URL");
assert.match(html, /deepseek-v4-flash/, "模型设置应显示模型名");
assert.match(html, /由 GitHub Secret 管理/, "页面不得保存真实 Key");
assert.doesNotMatch(
  html,
  /页面保留五层方法和实时查询器/,
  "应删除旧说明文案"
);

console.log("layer Top 1 repository snapshots passed");
