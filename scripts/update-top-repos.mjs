import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USER_AGENT = "github-ai-discovery-updater";
const DEFAULT_AI_BASE_URL = "https://api.deepseek.com";
const DEFAULT_AI_MODEL = "deepseek-v4-flash";

const SOURCE_URLS = {
  trending: "https://github.com/trending?since=daily",
  search: "https://api.github.com/search/repositories",
  rising: "https://ossinsight.io/trending",
  longTerm: "https://gitstar-ranking.com/repositories"
};

const LAYER_META = [
  { id: 1, source: "GitHub 每日总榜" },
  { id: 2, source: "近 7 天 · Python · >100 星" },
  { id: 3, source: "OSS Insight 增长榜" },
  { id: 4, source: "Gitstar 仓库总榜" },
  { id: 5, source: "人工智能主题页" }
];

const sleep = (milliseconds) => new Promise((resolvePromise) => {
  setTimeout(resolvePromise, milliseconds);
});

const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

const getBeijingDateParts = (date) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);

  return Object.fromEntries(parts
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, part.value]));
};

const formatDateParts = ({ year, month, day }) => `${year}-${month}-${day}`;

export const formatBeijingDate = (date = new Date()) => {
  return formatDateParts(getBeijingDateParts(date));
};

const addBeijingDays = (date, days) => {
  const parts = getBeijingDateParts(date);
  const shifted = new Date(Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day) + days,
    12
  ));
  return formatBeijingDate(shifted);
};

const repositoryPattern = "[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+";

export const buildSearchQuery = (now = new Date()) => {
  return `ai language:Python stars:>100 created:>${addBeijingDays(now, -7)}`;
};

export const buildTopicSearchQuery = () => "topic:artificial-intelligence";

export const parseGitHubTrending = (html) => {
  const article = html.match(/<article\b[^>]*class="[^"]*Box-row[^"]*"[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? html;
  const match = article.match(new RegExp(`href="/(${repositoryPattern})"`, "i"));
  if (!match) throw new Error("Unable to parse GitHub Trending");
  return match[1];
};

export const parseGitHubTopic = (html) => {
  const match = html.match(new RegExp(`class="[^"]*text-bold wb-break-word[^"]*"[^>]*href="/(${repositoryPattern})"`, "i"))
    ?? html.match(new RegExp(`href="/(${repositoryPattern})"[^>]*class="[^"]*text-bold wb-break-word`, "i"));
  if (!match) throw new Error("Unable to parse GitHub Topic");
  return match[1];
};

export const parseOssInsight = (html) => {
  const match = html.match(new RegExp(`href="/analyze/(${repositoryPattern})"`, "i"))
    ?? html.match(new RegExp(`href="/(${repositoryPattern})"[^>]*>[^<]*</a>[\\s\\S]{0,400}?Trending`, "i"))
    ?? html.match(/"repo_name":"([^"]+\/[^"]+)"/i);
  if (!match) throw new Error("Unable to parse OSS Insight");
  return match[1];
};

export const parseGitstar = (html) => {
  const match = html.match(new RegExp(`class="[^"]*list-group-item paginated_item[^"]*"[^>]*href="/(${repositoryPattern})"`, "i"))
    ?? html.match(new RegExp(`href="/(${repositoryPattern})"[^>]*class="[^"]*list-group-item paginated_item`, "i"));
  if (!match) throw new Error("Unable to parse Gitstar");
  return match[1];
};

const fetchWithRetry = async (url, options = {}, fetchImpl = fetch, attempts = 3) => {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        ...options,
        headers: {
          "User-Agent": USER_AGENT,
          ...options.headers
        },
        signal: options.signal ?? AbortSignal.timeout(20_000)
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(250 * attempt);
    }
  }

  throw new Error(`Request failed for ${url}: ${lastError?.message ?? "unknown error"}`);
};

const githubHeaders = (token) => ({
  Accept: "application/vnd.github+json",
  ...(token ? { Authorization: `Bearer ${token}` } : {})
});

const fetchRepository = async (fullName, { fetchImpl, githubToken }) => {
  const response = await fetchWithRetry(
    `https://api.github.com/repos/${fullName}`,
    { headers: githubHeaders(githubToken) },
    fetchImpl
  );
  const repository = await response.json();

  return {
    fullName: repository.full_name,
    url: repository.html_url,
    originalDescription: repository.description?.trim() || `GitHub repository ${repository.full_name}`
  };
};

const normalizeDescription = (value, maxLength) => {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  return maxLength ? Array.from(normalized).slice(0, maxLength).join("") : normalized;
};

export const createProjectDescription = async ({
  repository,
  previous,
  ai,
  fetchImpl = fetch
}) => {
  if (previous?.fullName === repository.fullName && previous.description) {
    return previous.description;
  }

  const fallback = normalizeDescription(
    repository.originalDescription ?? repository.description ?? repository.fullName
  );
  if (!ai.apiKey || !ai.baseUrl || !ai.model) return fallback;

  try {
    const response = await fetchWithRetry(
      `${ai.baseUrl.replace(/\/+$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ai.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: ai.model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content: "将 GitHub 项目简介改写为一句简体中文，准确说明用途，不使用口号，不超过80个汉字，只输出简介。"
            },
            {
              role: "user",
              content: `${repository.fullName}\n${fallback}`
            }
          ]
        })
      },
      fetchImpl,
      1
    );
    const payload = await response.json();
    const generated = normalizeDescription(payload.choices?.[0]?.message?.content, 80);
    return generated || fallback;
  } catch {
    return fallback;
  }
};

export const validateSnapshot = (snapshot) => {
  if (!Array.isArray(snapshot.layers) || snapshot.layers.length !== 5) {
    throw new Error("Snapshot must contain five layers");
  }

  for (const [index, layer] of snapshot.layers.entries()) {
    if (layer.id !== index + 1) throw new Error("Layer IDs must be ordered");
    if (!new RegExp(`^${repositoryPattern}$`).test(layer.fullName)) {
      throw new Error(`Invalid repository name for layer ${layer.id}`);
    }
    if (!layer.url?.startsWith("https://github.com/")) {
      throw new Error(`Invalid repository URL for layer ${layer.id}`);
    }
    if (!layer.description?.trim() || !layer.source?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(layer.snapshotDate)) {
      throw new Error(`Missing fields for layer ${layer.id}`);
    }
  }

  return snapshot;
};

const renderTopRepository = (layer) => `
            <a class="top-repo" data-layer-id="${layer.id}" href="${escapeHtml(layer.url)}" target="_blank" rel="noopener" aria-label="查看${escapeHtml(layer.source)}第一名 ${escapeHtml(layer.fullName)}">
              <span class="top-repo-head">
                <span class="top-repo-rank">本层第一名</span>
                <span class="top-repo-date">${escapeHtml(layer.snapshotDate)}</span>
              </span>
              <strong class="top-repo-name">${escapeHtml(layer.fullName)}</strong>
              <span class="top-repo-desc">${escapeHtml(layer.description)}</span>
              <span class="top-repo-meta">
                <span class="top-repo-source">${escapeHtml(layer.source)}</span>
                <span class="top-repo-arrow" aria-hidden="true">↗</span>
              </span>
            </a>`;

const renderModelSettings = (snapshot) => `
      <section class="model-settings" aria-labelledby="modelSettingsTitle">
        <h2 id="modelSettingsTitle">模型设置</h2>
        <div class="model-settings-grid">
          <div class="model-setting">
            <span>URL</span>
            <code>${escapeHtml(snapshot.ai.baseUrl)}</code>
          </div>
          <div class="model-setting">
            <span>模型</span>
            <code>${escapeHtml(snapshot.ai.model)}</code>
          </div>
          <div class="model-setting">
            <span>Key</span>
            <code>由 GitHub Secret 管理</code>
          </div>
        </div>
        <p class="model-status"><b>${snapshot.ai.configured ? "已配置" : "未配置"}</b> · 每天北京时间 08:20 更新；未配置或调用失败时保留项目原语言简介。</p>
      </section>`;

const replaceMarkedRegion = (html, name, content) => {
  const pattern = new RegExp(`(<!-- ${name}_START -->)[\\s\\S]*?(<!-- ${name}_END -->)`);
  if (!pattern.test(html)) throw new Error(`Missing ${name} markers in index.html`);
  return html.replace(pattern, (_match, start, end) => `${start}${content}\n${end}`);
};

export const renderHtml = (html, snapshot) => {
  let output = html;
  const topRegionPattern = /(<!-- TOP_REPOS_START -->)([\s\S]*?)(<!-- TOP_REPOS_END -->)/;
  const topRegion = output.match(topRegionPattern);
  if (!topRegion) throw new Error("Missing TOP_REPOS markers in index.html");

  let region = topRegion[2];
  const hasLayerAnchors = /data-layer-id="\d"/.test(region);
  if (hasLayerAnchors) {
    for (const layer of snapshot.layers) {
      const layerPattern = new RegExp(
        `<a class="top-repo" data-layer-id="${layer.id}"[\\s\\S]*?</a>`
      );
      if (!layerPattern.test(region)) throw new Error(`Missing Top 1 card for layer ${layer.id}`);
      region = region.replace(layerPattern, () => renderTopRepository(layer).trim());
    }
  } else {
    region = `\n${snapshot.layers.map(renderTopRepository).join("\n")}\n`;
  }
  output = output.replace(topRegionPattern, (_match, start, _oldRegion, end) => {
    return `${start}${region}${end}`;
  });
  output = replaceMarkedRegion(output, "MODEL_SETTINGS", renderModelSettings(snapshot));
  return output;
};

const fetchSourceRepositories = async ({ now, fetchImpl, githubToken }) => {
  const query = buildSearchQuery(now);
  const searchUrl = new URL(SOURCE_URLS.search);
  searchUrl.searchParams.set("q", query);
  searchUrl.searchParams.set("sort", "stars");
  searchUrl.searchParams.set("order", "desc");
  searchUrl.searchParams.set("per_page", "1");

  const topicUrl = new URL(SOURCE_URLS.search);
  topicUrl.searchParams.set("q", buildTopicSearchQuery());
  topicUrl.searchParams.set("sort", "stars");
  topicUrl.searchParams.set("order", "desc");
  topicUrl.searchParams.set("per_page", "1");

  const [trending, search, rising, longTerm, topic] = await Promise.all([
    fetchWithRetry(SOURCE_URLS.trending, {}, fetchImpl).then((response) => response.text()),
    fetchWithRetry(searchUrl, { headers: githubHeaders(githubToken) }, fetchImpl).then((response) => response.json()),
    fetchWithRetry(SOURCE_URLS.rising, {}, fetchImpl).then((response) => response.text()),
    fetchWithRetry(SOURCE_URLS.longTerm, {}, fetchImpl).then((response) => response.text()),
    fetchWithRetry(topicUrl, { headers: githubHeaders(githubToken) }, fetchImpl).then((response) => response.json())
  ]);

  if (!search.items?.[0]?.full_name) throw new Error("GitHub Search returned no repositories");
  if (!topic.items?.[0]?.full_name) throw new Error("GitHub Topic search returned no repositories");

  return [
    parseGitHubTrending(trending),
    search.items[0].full_name,
    parseOssInsight(rising),
    parseGitstar(longTerm),
    topic.items[0].full_name
  ];
};

const readPreviousSnapshot = async (dataPath) => {
  try {
    return JSON.parse(await readFile(dataPath, "utf8"));
  } catch {
    return { layers: [] };
  }
};

const atomicWrite = async (path, content) => {
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, content, "utf8");
  await rename(temporaryPath, path);
};

export const updateSnapshots = async ({
  htmlPath,
  dataPath,
  now = new Date(),
  env = process.env,
  fetchImpl = fetch,
  dryRun = false
}) => {
  const previous = await readPreviousSnapshot(dataPath);
  const ai = {
    baseUrl: env.AI_BASE_URL || DEFAULT_AI_BASE_URL,
    model: env.AI_MODEL || DEFAULT_AI_MODEL,
    apiKey: env.AI_API_KEY || ""
  };
  const fullNames = await fetchSourceRepositories({
    now,
    fetchImpl,
    githubToken: env.GITHUB_TOKEN || ""
  });
  const repositories = await Promise.all(
    fullNames.map((fullName) => fetchRepository(fullName, {
      fetchImpl,
      githubToken: env.GITHUB_TOKEN || ""
    }))
  );
  const snapshotDate = formatBeijingDate(now);
  const layers = [];

  for (const [index, repository] of repositories.entries()) {
    const previousLayer = previous.layers?.find((layer) => layer.id === index + 1);
    const description = await createProjectDescription({
      repository,
      previous: previousLayer,
      ai,
      fetchImpl
    });
    layers.push({
      id: index + 1,
      fullName: repository.fullName,
      url: repository.url,
      description,
      source: LAYER_META[index].source,
      snapshotDate
    });
  }

  const snapshot = validateSnapshot({
    generatedAt: now.toISOString(),
    ai: {
      baseUrl: ai.baseUrl,
      model: ai.model,
      configured: Boolean(ai.apiKey)
    },
    layers
  });
  const html = await readFile(htmlPath, "utf8");
  const renderedHtml = renderHtml(html, snapshot);

  if (!dryRun) {
    await atomicWrite(dataPath, `${JSON.stringify(snapshot, null, 2)}\n`);
    await atomicWrite(htmlPath, renderedHtml);
  }

  return snapshot;
};

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const dryRun = process.argv.includes("--dry-run");
  updateSnapshots({
    htmlPath: resolve(root, "index.html"),
    dataPath: resolve(root, "data", "top-repos.json"),
    dryRun
  }).then((snapshot) => {
    console.log(JSON.stringify(snapshot, null, 2));
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
