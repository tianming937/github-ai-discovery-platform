import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildSearchQuery,
  buildTopicSearchQuery,
  createProjectDescription,
  parseGitHubTopic,
  parseGitHubTrending,
  parseGitstar,
  parseOssInsight,
  renderHtml,
  updateSnapshots,
  validateSnapshot
} from "../scripts/update-top-repos.mjs";

test("buildSearchQuery uses the previous seven days", () => {
  assert.equal(
    buildSearchQuery(new Date("2026-06-14T00:20:00Z")),
    "ai language:Python stars:>100 created:>2026-06-07"
  );
});

test("buildSearchQuery uses Beijing calendar dates", () => {
  assert.equal(
    buildSearchQuery(new Date("2026-06-20T16:30:00Z")),
    "ai language:Python stars:>100 created:>2026-06-14"
  );
});

test("buildTopicSearchQuery targets the artificial-intelligence topic", () => {
  assert.equal(buildTopicSearchQuery(), "topic:artificial-intelligence");
});

test("source parsers return the first repository", () => {
  assert.equal(
    parseGitHubTrending('<article class="Box-row"><h2><a href="/owner/trending-repo">Repo</a></h2></article>'),
    "owner/trending-repo"
  );
  assert.equal(
    parseGitHubTopic('<a class="Link text-bold wb-break-word" href="/owner/topic-repo">Repo</a>'),
    "owner/topic-repo"
  );
  assert.equal(
    parseOssInsight('<a href="/analyze/owner/rising-repo">Repo</a>'),
    "owner/rising-repo"
  );
  assert.equal(
    parseGitstar('<a class="list-group-item paginated_item" href="/owner/long-term-repo">Repo</a>'),
    "owner/long-term-repo"
  );
});

test("description keeps the repository language when AI is not configured", async () => {
  const original = "Advanced open-source AI humanizer designed to make AI-generated text undetectable while preserving the author's original meaning.";
  const result = await createProjectDescription({
    repository: { fullName: "owner/repo", description: original },
    previous: null,
    ai: { baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash", apiKey: "" },
    fetchImpl: async () => {
      throw new Error("AI should not be called");
    }
  });

  assert.equal(result, original);
});

test("description uses an OpenAI-compatible chat completion for a new repository", async () => {
  let request;
  const result = await createProjectDescription({
    repository: { fullName: "owner/new-repo", description: "An AI coding workspace." },
    previous: { fullName: "owner/old-repo", description: "旧项目" },
    ai: { baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash", apiKey: "test-key" },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({
        choices: [{ message: { content: "面向开发者的 AI 编程工作空间。" } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });

  assert.equal(result, "面向开发者的 AI 编程工作空间。");
  assert.equal(request.url, "https://api.deepseek.com/chat/completions");
  assert.equal(JSON.parse(request.options.body).model, "deepseek-v4-flash");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
});

test("description falls back to the original language when AI fails", async () => {
  const result = await createProjectDescription({
    repository: { fullName: "owner/new-repo", description: "Original fallback." },
    previous: null,
    ai: { baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash", apiKey: "test-key" },
    fetchImpl: async () => new Response("upstream error", { status: 500 })
  });

  assert.equal(result, "Original fallback.");
});

test("validateSnapshot allows the same repository to lead different sources", () => {
  const layers = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1,
    fullName: "owner/repo",
    url: "https://github.com/owner/repo",
    description: "Description",
    source: `Source ${index + 1}`,
    snapshotDate: "2026-06-14"
  }));

  assert.equal(validateSnapshot({ layers }).layers.length, 5);
});

test("validateSnapshot rejects incomplete layer data", () => {
  const layers = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1,
    fullName: `owner/repo-${index + 1}`,
    url: `https://github.com/owner/repo-${index + 1}`,
    description: index === 2 ? "" : "Description",
    source: `Source ${index + 1}`,
    snapshotDate: "2026-06-14"
  }));

  assert.throws(() => validateSnapshot({ layers }), /missing fields/i);
});

test("renderHtml replaces snapshot and model markers without exposing the key", () => {
  const html = [
    "<!-- TOP_REPOS_START -->old<!-- TOP_REPOS_END -->",
    "<!-- MODEL_SETTINGS_START -->old<!-- MODEL_SETTINGS_END -->"
  ].join("\n");
  const snapshot = {
    generatedAt: "2026-06-14T00:20:00.000Z",
    ai: {
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      configured: true
    },
    layers: Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      fullName: `owner/repo-${index + 1}`,
      url: `https://github.com/owner/repo-${index + 1}`,
      description: `项目 ${index + 1}`,
      source: `来源 ${index + 1}`,
      snapshotDate: "2026-06-14"
    }))
  };

  const output = renderHtml(html, snapshot);
  assert.match(output, /owner\/repo-1/);
  assert.match(output, /deepseek-v4-flash/);
  assert.match(output, /已配置/);
  assert.doesNotMatch(output, /test-key|\bsk-[A-Za-z0-9]{20,}\b/);
});

test("renderHtml treats repository text as escaped literal content", () => {
  const html = [
    "<!-- TOP_REPOS_START -->old<!-- TOP_REPOS_END -->",
    "<!-- MODEL_SETTINGS_START -->old<!-- MODEL_SETTINGS_END -->"
  ].join("\n");
  const snapshot = {
    generatedAt: "2026-06-14T00:20:00.000Z",
    ai: { baseUrl: "https://api.example.com", model: "model", configured: false },
    layers: Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      fullName: `owner/repo-${index + 1}`,
      url: `https://github.com/owner/repo-${index + 1}`,
      description: index === 0 ? "$& <script>alert(1)</script>" : "Description",
      source: "Source",
      snapshotDate: "2026-06-14"
    }))
  };

  const output = renderHtml(html, snapshot);
  assert.match(output, /\$&amp; &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(output, /<script>alert/);
});

test("updateSnapshots does not modify files when a source fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "top-repos-"));
  const htmlPath = join(directory, "index.html");
  const dataPath = join(directory, "top-repos.json");
  const originalHtml = "<!-- TOP_REPOS_START -->old<!-- TOP_REPOS_END -->\n<!-- MODEL_SETTINGS_START -->old<!-- MODEL_SETTINGS_END -->";
  const originalData = JSON.stringify({ layers: [] });
  await writeFile(htmlPath, originalHtml, "utf8");
  await writeFile(dataPath, originalData, "utf8");

  await assert.rejects(
    () => updateSnapshots({
      htmlPath,
      dataPath,
      now: new Date("2026-06-14T00:20:00Z"),
      env: {},
      fetchImpl: async () => new Response("failure", { status: 500 })
    }),
    /request failed/i
  );

  assert.equal(await readFile(htmlPath, "utf8"), originalHtml);
  assert.equal(await readFile(dataPath, "utf8"), originalData);
});

test("updateSnapshots writes all validated layers without persisting the API key", async () => {
  const directory = await mkdtemp(join(tmpdir(), "top-repos-success-"));
  const htmlPath = join(directory, "index.html");
  const dataPath = join(directory, "top-repos.json");
  const cards = Array.from(
    { length: 5 },
    (_, index) => `<a class="top-repo" data-layer-id="${index + 1}">old</a>`
  ).join("\n");
  await writeFile(
    htmlPath,
    `<!-- TOP_REPOS_START -->${cards}<!-- TOP_REPOS_END -->\n<!-- MODEL_SETTINGS_START -->old<!-- MODEL_SETTINGS_END -->`,
    "utf8"
  );
  await writeFile(dataPath, JSON.stringify({ layers: [] }), "utf8");

  const repositories = {
    "owner/trending": "Trending description",
    "owner/search": "Search description",
    "owner/rising": "Rising description",
    "owner/long-term": "Long-term description",
    "owner/topic": "Topic description"
  };
  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.includes("github.com/trending")) {
      return new Response('<article class="Box-row"><a href="/owner/trending">Repo</a></article>');
    }
    if (url.includes("ossinsight.io")) {
      return new Response('<a href="/analyze/owner/rising">Repo</a>');
    }
    if (url.includes("gitstar-ranking.com")) {
      return new Response('<a class="list-group-item paginated_item" href="/owner/long-term">Repo</a>');
    }
    if (url.includes("api.github.com/search/repositories")) {
      const isTopic = decodeURIComponent(url).includes("topic:artificial-intelligence");
      return Response.json({ items: [{ full_name: isTopic ? "owner/topic" : "owner/search" }] });
    }
    const fullName = url.split("/repos/")[1];
    if (fullName && repositories[fullName]) {
      return Response.json({
        full_name: fullName,
        html_url: `https://github.com/${fullName}`,
        description: repositories[fullName]
      });
    }
    return new Response("not found", { status: 404 });
  };

  await updateSnapshots({
    htmlPath,
    dataPath,
    now: new Date("2026-06-14T00:20:00Z"),
    env: {
      AI_BASE_URL: "https://api.deepseek.com",
      AI_MODEL: "deepseek-v4-flash",
      AI_API_KEY: ""
    },
    fetchImpl
  });

  const data = JSON.parse(await readFile(dataPath, "utf8"));
  const html = await readFile(htmlPath, "utf8");
  assert.equal(data.layers.length, 5);
  assert.equal(data.layers[0].fullName, "owner/trending");
  assert.equal(data.layers[4].fullName, "owner/topic");
  assert.match(html, /owner\/long-term/);
  assert.match(html, /由 GitHub Secret 管理/);
  assert.doesNotMatch(html, /\bsk-[A-Za-z0-9]{20,}\b/);
});
