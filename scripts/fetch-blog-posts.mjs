import fs from "node:fs";
import path from "node:path";

const OUTPUT_PATH = path.resolve(process.cwd(), "src/blog-posts.json");
const PREVIEW_MODULE_PATH = path.resolve(process.cwd(), "src/blog-previews.js");
const CLOUDFLARE_SITEMAP_URL = "https://blog.cloudflare.com/sitemap-posts.xml";
const ELEVENLABS_BLOG_ROOT = "https://elevenlabs.io/blog";
const ELEVENLABS_MAX_PAGES = 40;
const ELEVENLABS_EMPTY_PAGE_LIMIT = 3;
const CLOUDFLARE_PREVIEW_CONCURRENCY = 12;
const ELEVENLABS_PREVIEW_CONCURRENCY = 8;

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "AgentsBakeOff/1.0 (+https://pixel-board-live.muneerulhudha.workers.dev)",
      accept: "text/html,application/xml;q=0.9,*/*;q=0.8",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }

  return response.text();
}

function unique(values) {
  return [...new Set(values)];
}

function decodeHtmlEntities(value) {
  return String(value ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function decodeEscapedUnicode(value) {
  return String(value ?? "")
    .replace(/\\u0026/g, "&")
    .replace(/\\u003c/g, "<")
    .replace(/\\u003e/g, ">")
    .replace(/\\u2019/g, "’")
    .replace(/\\u2018/g, "‘")
    .replace(/\\u201c/g, "“")
    .replace(/\\u201d/g, "”")
    .replace(/\\n/g, " ")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function stripHtmlTags(value) {
  return String(value ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateText(value, maxLength) {
  const normalized = String(value ?? "").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function extractMetaContent(html, attribute, key) {
  const patterns = [
    new RegExp(
      `<meta[^>]+${attribute}=["']${key}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+${attribute}=["']${key}["'][^>]*>`,
      "i",
    ),
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) {
      return decodeHtmlEntities(stripHtmlTags(match[1]));
    }
  }

  return "";
}

function extractTagText(html, tagName) {
  const match = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i").exec(html);
  return match?.[1] ? decodeHtmlEntities(stripHtmlTags(match[1])) : "";
}

function collectJsonLdObjects(value, results = []) {
  if (!value) {
    return results;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdObjects(item, results);
    }
    return results;
  }

  if (typeof value !== "object") {
    return results;
  }

  results.push(value);

  if (value["@graph"]) {
    collectJsonLdObjects(value["@graph"], results);
  }

  return results;
}

function normalizeJsonLdType(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => String(entry ?? "").toLowerCase());
  }

  if (!value) {
    return [];
  }

  return [String(value).toLowerCase()];
}

function pickJsonLdImage(value, baseUrl) {
  if (!value) {
    return null;
  }

  if (typeof value === "string") {
    return new URL(value, baseUrl).toString();
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const picked = pickJsonLdImage(entry, baseUrl);
      if (picked) {
        return picked;
      }
    }
    return null;
  }

  if (typeof value === "object") {
    return pickJsonLdImage(value.url ?? value["@id"], baseUrl);
  }

  return null;
}

function extractJsonLdArticlePreview(html, urlString) {
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );

  for (const block of blocks) {
    const raw = block[1]?.trim();
    if (!raw) {
      continue;
    }

    try {
      const parsed = JSON.parse(raw);
      const objects = collectJsonLdObjects(parsed);
      const article = objects.find((item) =>
        normalizeJsonLdType(item?.["@type"]).some((type) => type.includes("article")),
      );

      if (!article) {
        continue;
      }

      return {
        title: decodeHtmlEntities(stripHtmlTags(article.headline || article.name || "")),
        excerpt: decodeHtmlEntities(stripHtmlTags(article.description || article.abstract || "")),
        imageUrl: pickJsonLdImage(article.image, urlString),
        publishedValue: String(article.datePublished || article.dateCreated || "").trim(),
      };
    } catch {
      continue;
    }
  }

  return null;
}

function extractFirstContentElementParagraph(html) {
  const htmlParagraphMatch =
    /<p[^>]+class=["'][^"']*content-element[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(html);
  if (htmlParagraphMatch?.[1]) {
    return decodeHtmlEntities(stripHtmlTags(htmlParagraphMatch[1]));
  }

  const jsonParagraphMatch =
    /"className":"content-element","children":\[\[[\s\S]{0,160}?"children":"([^"]{40,600})"/i.exec(
      html,
    );
  if (jsonParagraphMatch?.[1]) {
    return decodeHtmlEntities(stripHtmlTags(decodeEscapedUnicode(jsonParagraphMatch[1])));
  }

  return "";
}

function formatPublishedLabel(value) {
  if (!value) {
    return "";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function parseBlogPreview(html, urlString) {
  const siteName = urlString.startsWith("https://blog.cloudflare.com/")
    ? "Cloudflare Blog"
    : "ElevenLabs Blog";
  const jsonLdArticle = extractJsonLdArticlePreview(html, urlString);
  const title =
    extractMetaContent(html, "property", "og:title") ||
    extractMetaContent(html, "name", "twitter:title") ||
    jsonLdArticle?.title ||
    extractTagText(html, "title");
  const excerpt =
    extractMetaContent(html, "property", "og:description") ||
    extractMetaContent(html, "name", "description") ||
    extractMetaContent(html, "name", "twitter:description") ||
    jsonLdArticle?.excerpt ||
    extractFirstContentElementParagraph(html);
  const imageUrl =
    extractMetaContent(html, "property", "og:image") ||
    extractMetaContent(html, "name", "twitter:image") ||
    jsonLdArticle?.imageUrl;
  const publishedValue =
    extractMetaContent(html, "property", "article:published_time") ||
    extractMetaContent(html, "name", "article:published_time") ||
    jsonLdArticle?.publishedValue;

  return {
    siteName,
    title: truncateText(title || `${siteName} post`, 120),
    excerpt: truncateText(excerpt || "Open this post to read more.", 200),
    imageUrl: imageUrl ? new URL(imageUrl, urlString).toString() : null,
    publishedLabel: formatPublishedLabel(publishedValue),
  };
}

function extractCloudflarePosts(xml) {
  const matches = xml.match(/<loc>(https:\/\/blog\.cloudflare\.com\/[^<]+\/)<\/loc>/g) ?? [];
  return unique(
    matches
      .map((match) => match.replace("<loc>", "").replace("</loc>", "").trim())
      .filter((url) => url !== "https://blog.cloudflare.com/"),
  );
}

function extractElevenLabsSlugs(html) {
  const slugs = new Set();
  const pattern = /\/blog\/([a-z0-9-]+)(?:"|\\")/gi;

  for (const match of html.matchAll(pattern)) {
    const slug = String(match[1] ?? "").toLowerCase();
    if (!slug || slug === "page") {
      continue;
    }
    slugs.add(slug);
  }

  return [...slugs];
}

async function fetchElevenLabsPosts() {
  const urls = [];
  const seen = new Set();
  let emptyPages = 0;

  for (let page = 1; page <= ELEVENLABS_MAX_PAGES; page += 1) {
    const url = page === 1 ? ELEVENLABS_BLOG_ROOT : `${ELEVENLABS_BLOG_ROOT}/page/${page}`;
    const html = await fetchText(url);
    const slugs = extractElevenLabsSlugs(html);
    let added = 0;

    for (const slug of slugs) {
      const postUrl = `${ELEVENLABS_BLOG_ROOT}/${slug}`;
      if (seen.has(postUrl)) {
        continue;
      }
      seen.add(postUrl);
      urls.push(postUrl);
      added += 1;
    }

    if (added === 0) {
      emptyPages += 1;
      if (emptyPages >= ELEVENLABS_EMPTY_PAGE_LIMIT) {
        break;
      }
    } else {
      emptyPages = 0;
    }
  }

  return urls;
}

async function mapWithConcurrency(values, concurrency, mapper) {
  const results = new Array(values.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(values[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

async function fetchElevenLabsPreview(url) {
  const html = await fetchText(url);
  return parseBlogPreview(html, url);
}

async function fetchCloudflarePreview(url) {
  const html = await fetchText(url);
  return parseBlogPreview(html, url);
}

async function buildElevenLabsPreviewByUrl(urls) {
  const entries = await mapWithConcurrency(
    urls,
    ELEVENLABS_PREVIEW_CONCURRENCY,
    async (url, index) => {
      const preview = await fetchElevenLabsPreview(url);
      if ((index + 1) % 25 === 0 || index === urls.length - 1) {
        console.log(`Fetched ElevenLabs preview ${index + 1}/${urls.length}`);
      }
      return [url, preview];
    },
  );

  return Object.fromEntries(entries);
}

async function buildCloudflarePreviewByUrl(urls) {
  const entries = await mapWithConcurrency(
    urls,
    CLOUDFLARE_PREVIEW_CONCURRENCY,
    async (url, index) => {
      const preview = await fetchCloudflarePreview(url);
      if ((index + 1) % 100 === 0 || index === urls.length - 1) {
        console.log(`Fetched Cloudflare preview ${index + 1}/${urls.length}`);
      }
      return [url, preview];
    },
  );

  return Object.fromEntries(entries);
}

async function main() {
  const cloudflareSitemap = await fetchText(CLOUDFLARE_SITEMAP_URL);
  const cloudflarePosts = extractCloudflarePosts(cloudflareSitemap);
  const elevenlabsPosts = await fetchElevenLabsPosts();
  const cloudflarePreviewByUrl = await buildCloudflarePreviewByUrl(cloudflarePosts);
  const elevenlabsPreviewByUrl = await buildElevenLabsPreviewByUrl(elevenlabsPosts);
  const previewByUrl = {
    ...cloudflarePreviewByUrl,
    ...elevenlabsPreviewByUrl,
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    sources: {
      cloudflare: CLOUDFLARE_SITEMAP_URL,
      elevenlabs: ELEVENLABS_BLOG_ROOT,
    },
    cloudflarePosts,
    elevenlabsPosts,
    cloudflarePreviewByUrl,
    elevenlabsPreviewByUrl,
  };

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`);
  fs.writeFileSync(
    PREVIEW_MODULE_PATH,
    [
      "export const BLOG_PREVIEW_BY_URL = ",
      JSON.stringify(previewByUrl, null, 2),
      ";\n",
    ].join(""),
  );
  console.log(
    JSON.stringify(
      {
        outputPath: OUTPUT_PATH,
        previewModulePath: PREVIEW_MODULE_PATH,
        cloudflareCount: cloudflarePosts.length,
        elevenlabsCount: elevenlabsPosts.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
