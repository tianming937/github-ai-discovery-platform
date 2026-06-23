const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const mobileStyles = html.match(/@media \(max-width: 720px\) \{([\s\S]*?)<\/style>/)?.[1] ?? "";
const mobileMapNode = mobileStyles.match(/\.map-node\s*\{([\s\S]*?)\}/)?.[1] ?? "";
const layerCard = html.match(/\.layer-card\s*\{([\s\S]*?)\}/)?.[1] ?? "";

assert.match(mobileMapNode, /position:\s*relative/, "移动端坐标节点应使用相对定位");
assert.match(mobileMapNode, /display:\s*block/, "移动端坐标节点应为块级元素，避免文字重叠");
assert.match(mobileMapNode, /width:\s*100%/, "移动端坐标节点应占满可用宽度");
assert.match(layerCard, /scroll-margin-top:\s*82px/, "层级卡片跳转后不应被吸顶导航遮挡");

console.log("mobile map layout regression test passed");
