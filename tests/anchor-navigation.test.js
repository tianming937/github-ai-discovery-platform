const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

assert.match(
  html,
  /\$\$\(['"]a\[href\^=["']#["']\]["']\)\.forEach/,
  "内部导航应统一绑定点击处理"
);
assert.match(
  html,
  /target\.scrollIntoView\(/,
  "内部导航应显式调用 scrollIntoView"
);
assert.match(
  html,
  /history\.(?:pushState|replaceState)\(/,
  "滚动后应同步地址栏锚点"
);

console.log("anchor navigation regression test passed");
