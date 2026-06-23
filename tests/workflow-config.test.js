const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflowPath = path.join(
  __dirname,
  "..",
  ".github",
  "workflows",
  "update-top-repos.yml"
);
const workflow = fs.readFileSync(workflowPath, "utf8");

assert.match(workflow, /cron:\s*['"]20 0 \* \* \*['"]/, "应在北京时间 08:20 执行");
assert.match(workflow, /workflow_dispatch:/, "应支持手动触发");
assert.match(workflow, /contents:\s*write/, "工作流需要提交权限");
assert.match(workflow, /concurrency:/, "应阻止并发更新");
assert.match(workflow, /AI_API_KEY:\s*\$\{\{\s*secrets\.AI_API_KEY\s*\}\}/, "Key 必须来自 Secret");
assert.match(workflow, /AI_BASE_URL:\s*\$\{\{\s*vars\.AI_BASE_URL\s*\}\}/, "URL 应来自 Variable");
assert.match(workflow, /AI_MODEL:\s*\$\{\{\s*vars\.AI_MODEL\s*\}\}/, "模型应来自 Variable");
assert.match(workflow, /node scripts\/update-top-repos\.mjs/, "应执行快照更新脚本");
assert.match(workflow, /node --test tests\/update-top-repos\.test\.mjs/, "应运行更新脚本测试");
assert.match(workflow, /node --test tests\/dev-server\.test\.mjs/, "应运行本地刷新接口测试");
assert.match(workflow, /node tests\/layer-top-repositories\.test\.js/, "应运行页面快照测试");
assert.match(workflow, /git diff --quiet/, "无数据变化时不应创建提交");
assert.match(workflow, /git commit/, "成功后应提交默认分支");
assert.doesNotMatch(workflow, /\bsk-[A-Za-z0-9]{20,}\b/, "工作流不得包含真实 Key");

console.log("daily update workflow configuration passed");
