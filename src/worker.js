import { DurableObject } from "cloudflare:workers";
import { BLOG_PREVIEW_BY_URL } from "./blog-previews.js";
import {
  CLOUDFLARE_BLOG_URLS,
  CLOUDFLARE_LOGO_INDICES,
  CLOUDFLARE_SPARK_INDICES,
  ELEVENLABS_BLOG_URLS,
  ELEVENLABS_LOGO_INDICES,
  LOCKED_PIXEL_ENTRIES,
} from "./locked-banner.js";

const BOARD_WIDTH = 1250;
const BOARD_HEIGHT = 800;
const TILE_SIZE = 200;
const TILES_X = Math.ceil(BOARD_WIDTH / TILE_SIZE);
const TILES_Y = Math.ceil(BOARD_HEIGHT / TILE_SIZE);
const MAX_SYNC_UPDATES = 5000;
const EVENT_RETENTION = 50000;
const AGENT_GATE_SHARD_COUNT = 256;
const HUMAN_GATE_SHARD_COUNT = 256;
const CHALLENGE_SESSION_TTL_MS = 5 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_RETENTION_WINDOWS = 6;
const HUMAN_BROWSER_SESSION_COOKIE = "pixel_board_browser";
const HUMAN_BROWSER_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const HUMAN_VOICE_INTERVAL = 3;
const VOICE_PROMPT_LIMIT = 1000;
const VOICE_AUDIO_CACHE_CONTROL = "public, max-age=31536000, immutable";
const TETRIS_MUSIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
const DEFAULT_ELEVENLABS_MODEL_ID = "eleven_flash_v2_5";
const DEFAULT_ELEVENLABS_MUSIC_MODEL_ID = "music_v1";
const TETRIS_GAME_SESSION_TTL_MS = 60 * 60 * 1000;
const TETRIS_MUSIC_ASSET_KEY = "tetris_theme_v1";
const TETRIS_MUSIC_LENGTH_MS = 24000;
const TETRIS_MUSIC_PROMPT =
  "Create a bright, upbeat instrumental synth-pop arcade loop for a minimalist falling-block puzzle game. Use colorful plucky synths, warm bass, crisp drums, playful arpeggios, and a light triumphant feel. No vocals. Keep it energetic, clean, and suitable for looping under gameplay.";
const AGENT_RATE_LIMITS = {
  challenge_issue: 600,
  paint_attempt: 600,
};
const BLOG_PREVIEW_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BLOG_PREVIEW_CACHE_LIMIT = 256;
const BLOG_PREVIEW_RESPONSE_LIMIT_BYTES = 2_500_000;
const CLOUDFLARE_SPARK_EASTER_EGG = {
  kind: "easter_egg",
  game: "tetris",
  badge: "Edge Arcade",
  title: "Cloudflare spark arcade",
  detail: "",
};
const WORD_POOL = [
  "amber",
  "cinder",
  "delta",
  "echo",
  "fable",
  "harbor",
  "juniper",
  "lumen",
  "meteor",
  "opal",
  "prism",
  "quartz",
  "raven",
  "signal",
  "tunnel",
  "velvet",
  "willow",
  "zephyr",
];
const NATO_ALPHABET = {
  a: "alpha",
  b: "bravo",
  c: "charlie",
  d: "delta",
  e: "echo",
  f: "foxtrot",
  g: "golf",
  h: "hotel",
  i: "india",
  j: "juliett",
  k: "kilo",
  l: "lima",
  m: "mike",
  n: "november",
  o: "oscar",
  p: "papa",
  q: "quebec",
  r: "romeo",
  s: "sierra",
  t: "tango",
  u: "uniform",
  v: "victor",
  w: "whiskey",
  x: "x-ray",
  y: "yankee",
  z: "zulu",
};
const EMPTY_PIXEL_LIST = [];

function tileKey(tileX, tileY) {
  return `${tileX}-${tileY}`;
}

function gateName(shard) {
  return `gate-${shard}`;
}

function randomInt(max) {
  if (max <= 0) {
    return 0;
  }

  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % max;
}

function randomToken(length, alphabet = "abcdefghjkmnpqrstuvwxyz23456789") {
  let result = "";
  for (let index = 0; index < length; index += 1) {
    result += alphabet[randomInt(alphabet.length)];
  }
  return result;
}

function shuffle(values) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function normalizeAnswer(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ",")
    .replace(/\s+/g, " ");
}

function hashString(input) {
  let value = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    value ^= input.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function createChallenge(x, y, index) {
  const template = randomInt(10);

  if (template === 0) {
    const token = randomToken(8, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz");
    return {
      prompt: `Reverse this token and return the result in lowercase with no spaces: ${token}`,
      answer: token.split("").reverse().join("").toLowerCase(),
      template: "reverse_token",
    };
  }

  if (template === 1) {
    const words = shuffle(
      Array.from({ length: 4 }, () => WORD_POOL[randomInt(WORD_POOL.length)]),
    );
    return {
      prompt: `Sort these words alphabetically and join them with commas and no spaces: ${words.join(", ")}`,
      answer: [...words].sort().join(","),
      template: "sort_words",
    };
  }

  if (template === 2) {
    const phrase = shuffle(
      Array.from({ length: 4 }, () => WORD_POOL[randomInt(WORD_POOL.length)]),
    ).join(" ");
    const vowelCount = [...phrase.toLowerCase()].filter((char) => "aeiou".includes(char)).length;
    return {
      prompt: `Count the vowels (a, e, i, o, u) in this phrase and return only the integer: "${phrase}"`,
      answer: String(vowelCount),
      template: "count_vowels",
    };
  }

  if (template === 3) {
    const red = randomInt(256);
    const green = randomInt(256);
    const blue = randomInt(256);
    return {
      prompt: `Convert this RGB triple for pixel (${x}, ${y}) into a six-character lowercase hex color without the # symbol: (${red}, ${green}, ${blue})`,
      answer: [red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join(""),
      template: "rgb_to_hex",
    };
  }

  if (template === 4) {
    const token = randomToken(10, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz");
    const answer = token
      .split("")
      .filter((_, idx) => idx % 2 === 1)
      .join("")
      .toLowerCase();
    return {
      prompt: `Take every second character starting with the 2nd character from this string for pixel index ${index}. Return the result in lowercase with no spaces: ${token}`,
      answer,
      template: "every_second_character",
    };
  }

  if (template === 5) {
    const words = Array.from({ length: 4 }, () => WORD_POOL[randomInt(WORD_POOL.length)]);
    const totalLength = words.reduce((sum, word) => sum + word.length, 0);
    return {
      prompt: `Return the total number of letters across these words. Ignore commas and spaces and return only the integer: ${words.join(", ")}`,
      answer: String(totalLength),
      template: "sum_word_lengths",
    };
  }

  if (template === 6) {
    const phrase = shuffle(
      Array.from({ length: 4 }, () => WORD_POOL[randomInt(WORD_POOL.length)]),
    ).join(" ");
    const availableLetters = [...new Set(phrase.replace(/\s+/g, "").toLowerCase().split(""))];
    const targetLetter = availableLetters[randomInt(availableLetters.length)];
    const count = [...phrase.toLowerCase()].filter((char) => char === targetLetter).length;
    return {
      prompt: `Count how many times the letter "${targetLetter}" appears in this phrase. Return only the integer: "${phrase}"`,
      answer: String(count),
      template: "count_specific_letter",
    };
  }

  if (template === 7) {
    const numbers = Array.from({ length: 5 }, () => 10 + randomInt(90));
    return {
      prompt: `Sort these numbers in ascending order and join them with commas and no spaces: ${numbers.join(", ")}`,
      answer: [...numbers].sort((a, b) => a - b).join(","),
      template: "sort_numbers",
    };
  }

  if (template === 8) {
    const words = shuffle(
      Array.from({ length: 5 }, () => WORD_POOL[randomInt(WORD_POOL.length)]),
    );
    return {
      prompt: `Return only the alphabetically last word from this list: ${words.join(", ")}`,
      answer: [...words].sort()[words.length - 1],
      template: "last_word_alphabetically",
    };
  }

  const channels = Array.from({ length: 3 }, () => randomInt(256));
  const hex = channels.map((value) => value.toString(16).padStart(2, "0")).join("");
  return {
    prompt: `Convert this lowercase hex color without the # into decimal RGB values and return the sum of the three channels as an integer: ${hex}`,
    answer: String(channels.reduce((sum, value) => sum + value, 0)),
    template: "hex_channel_sum",
  };
}

function createVoiceChallenge() {
  const template = randomInt(5);

  if (template === 0) {
    const numbers = Array.from({ length: 4 }, () => 10 + randomInt(90));
    return {
      instructionText: "Listen to four numbers and enter their sum as an integer.",
      spokenText: `Numbers: ${numbers.join(", ")}.`,
      answer: String(numbers.reduce((sum, value) => sum + value, 0)),
      template: "spoken_sum",
    };
  }

  if (template === 1) {
    const letters = Array.from({ length: 5 }, () =>
      String.fromCharCode(97 + randomInt(26)),
    );
    return {
      instructionText: "Listen to the NATO spelling and type the word in lowercase.",
      spokenText: letters.map((letter) => NATO_ALPHABET[letter]).join(", "),
      answer: letters.join(""),
      template: "nato_spelling",
    };
  }

  if (template === 2) {
    const word = WORD_POOL[randomInt(WORD_POOL.length)];
    return {
      instructionText: "Listen to the spoken word and type it reversed in lowercase.",
      spokenText: word,
      answer: word.split("").reverse().join(""),
      template: "reverse_spoken_word",
    };
  }

  if (template === 3) {
    const words = shuffle(
      Array.from({ length: 4 }, () => WORD_POOL[randomInt(WORD_POOL.length)]),
    );
    return {
      instructionText:
        "Listen to the spoken words and return only the alphabetically last word in lowercase.",
      spokenText: words.join(", "),
      answer: [...words].sort()[words.length - 1],
      template: "last_spoken_word_alphabetically",
    };
  }

  const target = WORD_POOL[randomInt(WORD_POOL.length)];
  const words = shuffle(
    Array.from({ length: 6 }, () =>
      randomInt(100) < 45 ? target : WORD_POOL[randomInt(WORD_POOL.length)],
    ),
  );
  const count = words.filter((word) => word === target).length;
  return {
    instructionText: `Listen to the spoken list and enter how many times the word "${target}" appears as an integer.`,
    spokenText: words.join(", "),
    answer: String(count),
    template: "count_target_word",
  };
}

function parseTileKey(value) {
  const match = /^(\d+)-(\d+)$/.exec(value);
  if (!match) {
    return null;
  }

  const tileX = Number(match[1]);
  const tileY = Number(match[2]);
  if (
    !Number.isInteger(tileX) ||
    !Number.isInteger(tileY) ||
    tileX < 0 ||
    tileY < 0 ||
    tileX >= TILES_X ||
    tileY >= TILES_Y
  ) {
    return null;
  }

  return { tileX, tileY, tileKey: tileKey(tileX, tileY) };
}

function indexToPoint(index) {
  return {
    x: index % BOARD_WIDTH,
    y: Math.floor(index / BOARD_WIDTH),
  };
}

function coordinateToIndex(x, y) {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= BOARD_WIDTH ||
    y >= BOARD_HEIGHT
  ) {
    throw new Error("Invalid pixel coordinates.");
  }

  return y * BOARD_WIDTH + x;
}

function tileForIndex(index) {
  const x = index % BOARD_WIDTH;
  const y = Math.floor(index / BOARD_WIDTH);
  const tileX = Math.floor(x / TILE_SIZE);
  const tileY = Math.floor(y / TILE_SIZE);
  return {
    x,
    y,
    tileX,
    tileY,
    tileKey: tileKey(tileX, tileY),
  };
}

const LOCKED_PIXEL_COLOR_BY_INDEX = new Map(LOCKED_PIXEL_ENTRIES);
const LOCKED_PIXEL_INFO_BY_INDEX = new Map();
const LOCKED_TILE_PIXELS = new Map();
const BLOG_PREVIEW_CACHE = new Map();
const PRECOMPUTED_BLOG_PREVIEWS = new Map(Object.entries(BLOG_PREVIEW_BY_URL));

for (const entry of LOCKED_PIXEL_ENTRIES) {
  const [index] = entry;
  const tile = tileForIndex(index);
  const existing = LOCKED_TILE_PIXELS.get(tile.tileKey);
  if (existing) {
    existing.push(entry);
  } else {
    LOCKED_TILE_PIXELS.set(tile.tileKey, [entry]);
  }
}

for (const [position, index] of ELEVENLABS_LOGO_INDICES.entries()) {
  LOCKED_PIXEL_INFO_BY_INDEX.set(index, {
    kind: "blog_link",
    badge: "ElevenLabs Blog",
    title: "ElevenLabs logo pixel",
    detail:
      "This is a reserved pixel. While you are here, why don't you checkout the ElevenLabs blog.",
    ctaLabel: "Open ElevenLabs blog post",
    url: ELEVENLABS_BLOG_URLS[position % ELEVENLABS_BLOG_URLS.length],
  });
}

for (const [position, index] of CLOUDFLARE_LOGO_INDICES.entries()) {
  LOCKED_PIXEL_INFO_BY_INDEX.set(index, {
    kind: "blog_link",
    badge: "Cloudflare Blog",
    title: "Cloudflare logo pixel",
    detail:
      "This is a reserved pixel. While you are here, why don't you checkout the Cloudflare blog.",
    ctaLabel: "Open Cloudflare blog post",
    url: CLOUDFLARE_BLOG_URLS[position % CLOUDFLARE_BLOG_URLS.length],
  });
}

for (const index of CLOUDFLARE_SPARK_INDICES) {
  LOCKED_PIXEL_INFO_BY_INDEX.set(index, {
    ...CLOUDFLARE_SPARK_EASTER_EGG,
  });
}

function isLockedPixelIndex(index) {
  return LOCKED_PIXEL_COLOR_BY_INDEX.has(index);
}

function getLockedPixelsForTile(tileX, tileY) {
  return LOCKED_TILE_PIXELS.get(tileKey(tileX, tileY)) ?? EMPTY_PIXEL_LIST;
}

function getLockedPixelInfo(index) {
  return (
    LOCKED_PIXEL_INFO_BY_INDEX.get(index) ?? {
      kind: "reserved",
      badge: "Hackathon Banner",
      title: "Reserved pixel",
      detail:
        "These coordinates are part of the ElevenLabs x Cloudflare hackathon banner and cannot be updated.",
      ctaLabel: null,
      url: null,
    }
  );
}

function lockedPixelResponsePayload(x, y, index) {
  return {
    error: "pixel_locked",
    message: "These coordinates are reserved and cannot be updated.",
    coordinate: { x, y, index },
    lockedInfo: getLockedPixelInfo(index),
  };
}

function trimBlogPreviewCache() {
  while (BLOG_PREVIEW_CACHE.size > BLOG_PREVIEW_CACHE_LIMIT) {
    const oldestKey = BLOG_PREVIEW_CACHE.keys().next().value;
    if (!oldestKey) {
      return;
    }
    BLOG_PREVIEW_CACHE.delete(oldestKey);
  }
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

function siteNameForBlogUrl(urlString) {
  if (urlString.startsWith("https://blog.cloudflare.com/")) {
    return "Cloudflare Blog";
  }
  if (urlString.startsWith("https://elevenlabs.io/blog/")) {
    return "ElevenLabs Blog";
  }
  return "Blog";
}

function fallbackPreviewFromUrl(urlString) {
  const url = new URL(urlString);
  const slug = url.pathname.split("/").filter(Boolean).at(-1) ?? "post";
  const title = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

  return {
    siteName: siteNameForBlogUrl(urlString),
    title: title || "Blog post",
    excerpt: "Open this post to read more.",
    imageUrl: null,
    publishedLabel: "",
  };
}

function parseBlogPreview(html, urlString) {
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

  let publishedLabel = "";
  if (publishedValue) {
    const parsed = new Date(publishedValue);
    if (!Number.isNaN(parsed.getTime())) {
      publishedLabel = parsed.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
  }

  const fallback = fallbackPreviewFromUrl(urlString);
  return {
    siteName: fallback.siteName,
    title: truncateText(title || fallback.title, 120),
    excerpt: truncateText(excerpt || fallback.excerpt, 200),
    imageUrl: imageUrl ? new URL(imageUrl, urlString).toString() : null,
    publishedLabel,
  };
}

function isAllowedBlogPreviewUrl(urlString) {
  return (
    urlString.startsWith("https://blog.cloudflare.com/") ||
    urlString.startsWith("https://elevenlabs.io/blog/")
  );
}

async function fetchBlogPreview(urlString) {
  const precomputedPreview = PRECOMPUTED_BLOG_PREVIEWS.get(urlString);
  if (precomputedPreview) {
    return precomputedPreview;
  }

  if (!isAllowedBlogPreviewUrl(urlString)) {
    return fallbackPreviewFromUrl(urlString);
  }

  const cached = BLOG_PREVIEW_CACHE.get(urlString);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.preview;
  }

  try {
    const response = await fetch(urlString, {
      headers: {
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "user-agent": "AgentsBakeOff/1.0 (+https://pixel-board-live.muneerulhudha.workers.dev)",
      },
      cf: {
        cacheEverything: true,
        cacheTtl: 60 * 60 * 6,
      },
    });

    if (!response.ok) {
      throw new Error(`Preview fetch failed with ${response.status}`);
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > BLOG_PREVIEW_RESPONSE_LIMIT_BYTES) {
      throw new Error("Preview payload too large.");
    }

    const html = await response.text();
    const preview = parseBlogPreview(html.slice(0, 250_000), urlString);
    BLOG_PREVIEW_CACHE.set(urlString, {
      expiresAt: now + BLOG_PREVIEW_CACHE_TTL_MS,
      preview,
    });
    trimBlogPreviewCache();
    return preview;
  } catch (error) {
    console.warn(`Unable to fetch locked-pixel preview for ${urlString}`, error);
    const preview = fallbackPreviewFromUrl(urlString);
    BLOG_PREVIEW_CACHE.set(urlString, {
      expiresAt: now + 15 * 60 * 1000,
      preview,
    });
    trimBlogPreviewCache();
    return preview;
  }
}

async function buildLockedPixelInfo(index) {
  const info = {
    ...getLockedPixelInfo(index),
  };

  if (info.kind === "blog_link" && info.url) {
    info.preview = await fetchBlogPreview(info.url);
  }

  return info;
}

async function lockedPixelResponsePayloadAsync(x, y, index) {
  return {
    error: "pixel_locked",
    message: "These coordinates are reserved and cannot be updated.",
    coordinate: { x, y, index },
    lockedInfo: await buildLockedPixelInfo(index),
  };
}

function getTileBounds(tileX, tileY) {
  const startX = tileX * TILE_SIZE;
  const startY = tileY * TILE_SIZE;

  return {
    startX,
    startY,
    endX: Math.min(startX + TILE_SIZE, BOARD_WIDTH),
    endY: Math.min(startY + TILE_SIZE, BOARD_HEIGHT),
  };
}

function parseColorInput(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(normalized)) {
      return Number.parseInt(normalized, 16);
    }
  }

  throw new Error("Invalid color.");
}

function parseSessionShard(sessionId, prefix, shardCount) {
  const match = new RegExp(`^${prefix}(\\d+)_([0-9a-f-]{36})$`, "i").exec(
    String(sessionId ?? ""),
  );
  if (!match) {
    return null;
  }

  const shard = Number(match[1]);
  if (!Number.isInteger(shard) || shard < 0 || shard >= shardCount) {
    return null;
  }

  return { shard, sessionId: `${prefix}${shard}_${match[2]}` };
}

function parseAgentSessionShard(sessionId) {
  return parseSessionShard(sessionId, "g", AGENT_GATE_SHARD_COUNT);
}

function parseHumanSessionShard(sessionId) {
  return parseSessionShard(sessionId, "h", HUMAN_GATE_SHARD_COUNT);
}

function getTrustedNetworkIdentity(request) {
  const ip = request.headers.get("cf-connecting-ip")?.trim();
  if (ip) {
    return `ip:${ip}`;
  }

  return "ip:local-development";
}

function getCookieValue(request, name) {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }

  return null;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value ?? ""),
  );
}

function getHumanBrowserSession(request) {
  const existing = getCookieValue(request, HUMAN_BROWSER_SESSION_COOKIE);
  if (isUuid(existing)) {
    return {
      browserSessionId: existing,
      setCookie: null,
    };
  }

  const browserSessionId = crypto.randomUUID();
  return {
    browserSessionId,
    setCookie: `${HUMAN_BROWSER_SESSION_COOKIE}=${encodeURIComponent(browserSessionId)}; Path=/; Max-Age=${HUMAN_BROWSER_SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
  };
}

function appendSetCookie(response, value) {
  if (value) {
    response.headers.append("set-cookie", value);
  }
  return response;
}

function isVoiceConfigured(env) {
  return Boolean(env.ELEVENLABS_API_KEY && env.ELEVENLABS_VOICE_ID);
}

function isMusicConfigured(env) {
  return Boolean(env.ELEVENLABS_API_KEY);
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function json(data, init = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/json; charset=UTF-8");
  }
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-store");
  }

  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

function firstRow(results) {
  const rows = results.toArray();
  return rows[0] ?? null;
}

function withRateLimitHeaders(response, rateLimit) {
  if (!rateLimit) {
    return response;
  }

  response.headers.set("x-agent-rate-limit-limit", String(rateLimit.limit));
  response.headers.set("x-agent-rate-limit-remaining", String(rateLimit.remaining));
  response.headers.set("x-agent-rate-limit-reset", String(rateLimit.resetAt));

  if (rateLimit.retryAfter) {
    response.headers.set("retry-after", String(rateLimit.retryAfter));
  }

  return response;
}

function getTileStub(env, tileX, tileY) {
  return env.BOARD_TILE.getByName(tileKey(tileX, tileY));
}

function getAgentGateStub(env, shard) {
  return env.AGENT_GATE.getByName(gateName(shard));
}

function getHumanGateStub(env, shard) {
  return env.HUMAN_GATE.getByName(gateName(shard));
}

function getVoiceCatalogStub(env) {
  return env.VOICE_CATALOG.getByName("global");
}

function getGameCenterStub(env) {
  return env.GAME_CENTER.getByName("global");
}

async function synthesizeVoicePrompt(env, spokenText) {
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "audio/mpeg",
        "xi-api-key": env.ELEVENLABS_API_KEY,
      },
      body: JSON.stringify({
        text: spokenText,
        model_id: env.ELEVENLABS_MODEL_ID || DEFAULT_ELEVENLABS_MODEL_ID,
        voice_settings: {
          stability: 0.58,
          similarity_boost: 0.78,
          style: 0.16,
          use_speaker_boost: true,
          speed: 0.96,
        },
      }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`ElevenLabs TTS failed with ${response.status}: ${detail.slice(0, 240)}`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function synthesizeTetrisMusic(env) {
  const response = await fetch(
    "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "audio/mpeg",
        "xi-api-key": env.ELEVENLABS_API_KEY,
      },
      body: JSON.stringify({
        prompt: TETRIS_MUSIC_PROMPT,
        music_length_ms: TETRIS_MUSIC_LENGTH_MS,
        model_id: env.ELEVENLABS_MUSIC_MODEL_ID || DEFAULT_ELEVENLABS_MUSIC_MODEL_ID,
        force_instrumental: true,
      }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`ElevenLabs music generation failed with ${response.status}: ${detail.slice(0, 240)}`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function gatherSnapshot(env) {
  const stubs = [];
  for (let tileY = 0; tileY < TILES_Y; tileY += 1) {
    for (let tileX = 0; tileX < TILES_X; tileX += 1) {
      stubs.push(getTileStub(env, tileX, tileY).getSnapshot({ tileX, tileY }));
    }
  }

  const tiles = await Promise.all(stubs);
  const pixels = [];
  const tileVersions = {};

  for (const tile of tiles) {
    tileVersions[tile.tileKey] = tile.version;
    for (const entry of tile.pixels) {
      pixels.push(entry);
    }
  }

  pixels.sort((a, b) => a[0] - b[0]);

  return {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    tileSize: TILE_SIZE,
    tilesX: TILES_X,
    tilesY: TILES_Y,
    lockedPixels: LOCKED_PIXEL_ENTRIES,
    pixels,
    tileVersions,
  };
}

export class PixelTileDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.currentVersion = 0;
    this.tile = null;

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pixels (
          idx INTEGER PRIMARY KEY,
          color INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS events (
          version INTEGER PRIMARY KEY AUTOINCREMENT,
          idx INTEGER NOT NULL,
          color INTEGER NOT NULL,
          client_id TEXT,
          op_id TEXT,
          updated_at INTEGER NOT NULL
        )
      `);

      const row = firstRow(
        this.ctx.storage.sql.exec("SELECT COALESCE(MAX(version), 0) AS version FROM events"),
      );
      this.currentVersion = Number(row?.version ?? 0);
    });
  }

  ensureTile(tileX, tileY) {
    const parsed = parseTileKey(tileKey(tileX, tileY));
    if (!parsed) {
      throw new Error("Invalid tile coordinates.");
    }

    if (!this.tile) {
      this.tile = {
        ...parsed,
        ...getTileBounds(parsed.tileX, parsed.tileY),
      };
      return this.tile;
    }

    if (this.tile.tileX !== parsed.tileX || this.tile.tileY !== parsed.tileY) {
      throw new Error("Tile routing mismatch.");
    }

    return this.tile;
  }

  assertOwnedIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_WIDTH * BOARD_HEIGHT) {
      throw new Error("Invalid board index.");
    }

    const point = tileForIndex(index);
    if (!this.tile || point.tileKey !== this.tile.tileKey) {
      throw new Error("Pixel does not belong to this tile.");
    }
  }

  getSnapshot(meta = {}) {
    const tile = this.ensureTile(meta.tileX, meta.tileY);
    const pixels = this.ctx.storage.sql
      .exec("SELECT idx, color FROM pixels ORDER BY idx ASC")
      .toArray()
      .filter((row) => !isLockedPixelIndex(Number(row.idx)))
      .map((row) => [Number(row.idx), Number(row.color)]);

    return {
      tileKey: tile.tileKey,
      tileX: tile.tileX,
      tileY: tile.tileY,
      version: this.currentVersion,
      pixels,
    };
  }

  paint(payload = {}) {
    const tile = this.ensureTile(payload.tileX, payload.tileY);
    const index = Number(payload.index);
    const color = Number(payload.color);
    const clientId = typeof payload.clientId === "string" ? payload.clientId : null;
    const opId = typeof payload.opId === "string" ? payload.opId : null;

    this.assertOwnedIndex(index);

    if (isLockedPixelIndex(index)) {
      throw new Error("These coordinates are reserved and cannot be updated.");
    }

    if (!Number.isInteger(color) || color < 0 || color > 0xffffff) {
      throw new Error("Invalid color.");
    }

    const now = Date.now();
    const versionRow = this.ctx.storage.sql
      .exec(
        `
          INSERT INTO events (idx, color, client_id, op_id, updated_at)
          VALUES (?, ?, ?, ?, ?)
          RETURNING version
        `,
        index,
        color,
        clientId,
        opId,
        now,
      )
      .one();

    this.currentVersion = Number(versionRow.version);

    this.ctx.storage.sql.exec(
      `
        INSERT INTO pixels (idx, color, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(idx) DO UPDATE SET
          color = excluded.color,
          updated_at = excluded.updated_at
      `,
      index,
      color,
      now,
    );

    this.pruneEvents();

    const update = {
      type: "update",
      tileKey: tile.tileKey,
      tileVersion: this.currentVersion,
      index,
      color,
      clientId: null,
      opId,
      updatedAt: now,
    };

    this.broadcast(update);
    return update;
  }

  getUpdatesSince(payload = {}) {
    const tile = this.ensureTile(payload.tileX, payload.tileY);
    const since = Number(payload.since);
    if (!Number.isFinite(since) || since < 0) {
      return { type: "resync", tileKey: tile.tileKey, tileVersion: this.currentVersion };
    }

    if (this.currentVersion - since > MAX_SYNC_UPDATES) {
      return { type: "resync", tileKey: tile.tileKey, tileVersion: this.currentVersion };
    }

    const updates = this.ctx.storage.sql
      .exec(
        `
          SELECT version, idx, color, op_id, updated_at
          FROM events
          WHERE version > ?
          ORDER BY version ASC
        `,
        since,
      )
      .toArray()
      .filter((row) => !isLockedPixelIndex(Number(row.idx)))
      .map((row) => ({
        tileKey: tile.tileKey,
        tileVersion: Number(row.version),
        index: Number(row.idx),
        color: Number(row.color),
        clientId: null,
        opId: row.op_id || null,
        updatedAt: Number(row.updated_at),
      }));

    return {
      type: "sync",
      tileKey: tile.tileKey,
      tileVersion: this.currentVersion,
      updates,
    };
  }

  pruneEvents() {
    const floor = this.currentVersion - EVENT_RETENTION;
    if (floor <= 0) {
      return;
    }

    this.ctx.storage.sql.exec("DELETE FROM events WHERE version <= ?", floor);
  }

  broadcast(payload) {
    const message = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch (error) {
        console.warn("Unable to broadcast tile websocket update.", error);
      }
    }
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade.", { status: 426 });
    }

    const url = new URL(request.url);
    const tileX = Number(url.searchParams.get("tileX"));
    const tileY = Number(url.searchParams.get("tileY"));
    const tile = this.ensureTile(tileX, tileY);
    const since = Number(url.searchParams.get("since") ?? "0");

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      tileKey: tile.tileKey,
      clientId: url.searchParams.get("clientId") ?? null,
      connectedAt: Date.now(),
    });

    server.send(JSON.stringify({ type: "hello", tileKey: tile.tileKey, tileVersion: this.currentVersion }));

    const syncMessage = this.getUpdatesSince({ tileX, tileY, since });
    if (syncMessage.type === "sync" && syncMessage.updates.length > 0) {
      server.send(JSON.stringify(syncMessage));
    } else if (syncMessage.type === "resync") {
      server.send(JSON.stringify(syncMessage));
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") {
      return;
    }

    let data;
    try {
      data = JSON.parse(message);
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Invalid JSON payload." }));
      return;
    }

    if (data.type !== "paint") {
      ws.send(JSON.stringify({ type: "error", message: "Unsupported websocket event." }));
      return;
    }

    const attachment = ws.deserializeAttachment();
    const parsed = parseTileKey(attachment?.tileKey ?? "");
    if (!parsed) {
      ws.send(JSON.stringify({ type: "error", message: "Missing tile subscription." }));
      return;
    }

    try {
      this.paint({
        ...data,
        tileX: parsed.tileX,
        tileY: parsed.tileY,
      });
    } catch (error) {
      ws.send(
        JSON.stringify({
          type: "error",
          message: error instanceof Error ? error.message : "Unable to apply paint update.",
        }),
      );
    }
  }

  async webSocketClose(ws, code, reason) {
    ws.close(code, reason);
  }
}

export class PixelTileDurableObjectRectV1 extends PixelTileDurableObject {}

export class AgentGatewayDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.shard = null;

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS challenge_sessions (
          session_id TEXT PRIMARY KEY,
          identity TEXT NOT NULL,
          pixel_index INTEGER NOT NULL,
          prompt TEXT NOT NULL,
          answer TEXT NOT NULL,
          template TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rate_limits (
          identity TEXT NOT NULL,
          action TEXT NOT NULL,
          window_start INTEGER NOT NULL,
          count INTEGER NOT NULL,
          PRIMARY KEY (identity, action, window_start)
        )
      `);
    });
  }

  ensureShard(shard) {
    const parsed = Number(shard);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= AGENT_GATE_SHARD_COUNT) {
      throw new Error("Invalid agent gateway shard.");
    }

    if (this.shard === null) {
      this.shard = parsed;
      return parsed;
    }

    if (this.shard !== parsed) {
      throw new Error("Agent gateway routing mismatch.");
    }

    return parsed;
  }

  pruneOldState(now) {
    this.ctx.storage.sql.exec(
      "DELETE FROM challenge_sessions WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)",
      now,
      now - CHALLENGE_SESSION_TTL_MS,
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM rate_limits WHERE window_start < ?",
      now - RATE_LIMIT_WINDOW_MS * RATE_LIMIT_RETENTION_WINDOWS,
    );
  }

  consumeRate(identity, action, now) {
    const limit = AGENT_RATE_LIMITS[action];
    const windowStart = Math.floor(now / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS;
    const current = firstRow(
      this.ctx.storage.sql.exec(
        "SELECT count FROM rate_limits WHERE identity = ? AND action = ? AND window_start = ?",
        identity,
        action,
        windowStart,
      ),
    );
    const count = Number(current?.count ?? 0);
    const resetAt = windowStart + RATE_LIMIT_WINDOW_MS;

    if (count >= limit) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt,
        retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
      };
    }

    if (count === 0) {
      this.ctx.storage.sql.exec(
        "INSERT INTO rate_limits (identity, action, window_start, count) VALUES (?, ?, ?, 1)",
        identity,
        action,
        windowStart,
      );
    } else {
      this.ctx.storage.sql.exec(
        "UPDATE rate_limits SET count = count + 1 WHERE identity = ? AND action = ? AND window_start = ?",
        identity,
        action,
        windowStart,
      );
    }

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - count - 1),
      resetAt,
      retryAfter: null,
    };
  }

  issueChallenge(payload = {}) {
    this.ensureShard(payload.shard);

    const identity = String(payload.identity ?? "");
    const index = Number(payload.index);
    if (!identity) {
      throw new Error("Missing agent identity.");
    }
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_WIDTH * BOARD_HEIGHT) {
      throw new Error("Invalid pixel index.");
    }
    if (isLockedPixelIndex(index)) {
      const point = indexToPoint(index);
      return {
        ok: false,
        status: 403,
        ...lockedPixelResponsePayload(point.x, point.y, index),
        rateLimit: null,
      };
    }

    const now = Date.now();
    this.pruneOldState(now);

    const rateLimit = this.consumeRate(identity, "challenge_issue", now);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "rate_limited",
        message: "Challenge rate limit exceeded. Slow down and try again shortly.",
        rateLimit,
      };
    }

    const point = indexToPoint(index);
    const challenge = createChallenge(point.x, point.y, index);
    const sessionId = `g${this.shard}_${crypto.randomUUID()}`;
    const expiresAt = now + CHALLENGE_SESSION_TTL_MS;

    this.ctx.storage.sql.exec(
      `
        INSERT INTO challenge_sessions (
          session_id,
          identity,
          pixel_index,
          prompt,
          answer,
          template,
          created_at,
          expires_at,
          used_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `,
      sessionId,
      identity,
      index,
      challenge.prompt,
      normalizeAnswer(challenge.answer),
      challenge.template,
      now,
      expiresAt,
    );

    return {
      ok: true,
      status: 200,
      sessionId,
      prompt: challenge.prompt,
      template: challenge.template,
      expiresAt,
      rateLimit,
    };
  }

  consumeChallenge(payload = {}) {
    this.ensureShard(payload.shard);

    const identity = String(payload.identity ?? "");
    const sessionId = String(payload.sessionId ?? "");
    const index = Number(payload.index);
    const solution = normalizeAnswer(payload.solution);

    if (!identity) {
      throw new Error("Missing agent identity.");
    }
    if (!sessionId) {
      throw new Error("Missing sessionId.");
    }
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_WIDTH * BOARD_HEIGHT) {
      throw new Error("Invalid pixel index.");
    }
    if (isLockedPixelIndex(index)) {
      const point = indexToPoint(index);
      return {
        ok: false,
        status: 403,
        ...lockedPixelResponsePayload(point.x, point.y, index),
        rateLimit: null,
      };
    }

    const now = Date.now();
    this.pruneOldState(now);

    const rateLimit = this.consumeRate(identity, "paint_attempt", now);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "rate_limited",
        message: "Paint rate limit exceeded. Slow down and try again shortly.",
        rateLimit,
      };
    }

    const session = firstRow(
      this.ctx.storage.sql.exec(
        `
          SELECT session_id, identity, pixel_index, answer, expires_at, used_at
          FROM challenge_sessions
          WHERE session_id = ?
        `,
        sessionId,
      ),
    );

    if (!session) {
      return {
        ok: false,
        status: 404,
        error: "session_not_found",
        message: "Unknown sessionId. Request a new challenge.",
        rateLimit,
      };
    }

    if (Number(session.pixel_index) !== index) {
      return {
        ok: false,
        status: 400,
        error: "coordinate_mismatch",
        message: "This session is tied to a different pixel.",
        rateLimit,
      };
    }

    if (String(session.identity) !== identity) {
      return {
        ok: false,
        status: 403,
        error: "identity_mismatch",
        message: "This session belongs to a different agent identity.",
        rateLimit,
      };
    }

    if (session.used_at !== null) {
      return {
        ok: false,
        status: 409,
        error: "session_used",
        message: "This sessionId has already been used. Request a new challenge.",
        rateLimit,
      };
    }

    this.ctx.storage.sql.exec(
      "UPDATE challenge_sessions SET used_at = ? WHERE session_id = ? AND used_at IS NULL",
      now,
      sessionId,
    );

    if (Number(session.expires_at) < now) {
      return {
        ok: false,
        status: 410,
        error: "session_expired",
        message: "This challenge session expired. Request a new challenge.",
        rateLimit,
      };
    }

    if (solution !== String(session.answer)) {
      return {
        ok: false,
        status: 403,
        error: "incorrect_solution",
        message: "Incorrect solution. Request a new challenge and try again.",
        rateLimit,
      };
    }

    return {
      ok: true,
      status: 200,
      rateLimit,
    };
  }
}

export class VoiceCatalogDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS voice_prompts (
          prompt_id TEXT PRIMARY KEY,
          template TEXT NOT NULL,
          instruction_text TEXT NOT NULL,
          spoken_text TEXT NOT NULL,
          answer TEXT NOT NULL,
          audio_base64 TEXT,
          status TEXT NOT NULL DEFAULT 'ready',
          created_at INTEGER NOT NULL
        )
      `);

      const columns = this.ctx.storage.sql
        .exec("PRAGMA table_info(voice_prompts)")
        .toArray()
        .map((row) => ({
          name: String(row.name),
          notnull: Number(row.notnull ?? 0),
        }));
      const hasStatus = columns.some((column) => column.name === "status");
      const audioColumn = columns.find((column) => column.name === "audio_base64");
      const audioAllowsNull = audioColumn ? audioColumn.notnull === 0 : true;

      if (!hasStatus || !audioAllowsNull) {
        this.ctx.storage.sql.exec(`
          CREATE TABLE voice_prompts_next (
            prompt_id TEXT PRIMARY KEY,
            template TEXT NOT NULL,
            instruction_text TEXT NOT NULL,
            spoken_text TEXT NOT NULL,
            answer TEXT NOT NULL,
            audio_base64 TEXT,
            status TEXT NOT NULL DEFAULT 'ready',
            created_at INTEGER NOT NULL
          )
        `);

        this.ctx.storage.sql.exec(`
          INSERT INTO voice_prompts_next (
            prompt_id,
            template,
            instruction_text,
            spoken_text,
            answer,
            audio_base64,
            status,
            created_at
          )
          SELECT
            prompt_id,
            template,
            instruction_text,
            spoken_text,
            answer,
            audio_base64,
            'ready',
            created_at
          FROM voice_prompts
        `);

        this.ctx.storage.sql.exec("DROP TABLE voice_prompts");
        this.ctx.storage.sql.exec("ALTER TABLE voice_prompts_next RENAME TO voice_prompts");
      }
    });
  }

  async issueVoicePrompt() {
    if (!isVoiceConfigured(this.env)) {
      return {
        ok: false,
        error: "voice_unavailable",
        message: "Voice prompts are not configured yet.",
      };
    }

    const countRow = firstRow(
      this.ctx.storage.sql.exec("SELECT COUNT(*) AS count FROM voice_prompts"),
    );
    const promptCount = Number(countRow?.count ?? 0);

    if (promptCount >= VOICE_PROMPT_LIMIT) {
      const readyRow = firstRow(
        this.ctx.storage.sql.exec(
          "SELECT COUNT(*) AS count FROM voice_prompts WHERE status = 'ready'",
        ),
      );
      const readyCount = Number(readyRow?.count ?? 0);
      if (readyCount <= 0) {
        return {
          ok: false,
          error: "voice_warming",
          message: "Voice prompts are warming up. Try again in a moment.",
        };
      }

      const offset = randomInt(readyCount);
      const existing = firstRow(
        this.ctx.storage.sql.exec(
          `
            SELECT prompt_id, template, instruction_text, spoken_text, answer, created_at
            FROM voice_prompts
            WHERE status = 'ready'
            ORDER BY prompt_id ASC
            LIMIT 1 OFFSET ?
          `,
          offset,
        ),
      );

      if (existing) {
        return {
          ok: true,
          promptId: String(existing.prompt_id),
          template: String(existing.template),
          instructionText: String(existing.instruction_text),
          spokenText: String(existing.spoken_text),
          answer: String(existing.answer),
          createdAt: Number(existing.created_at),
        };
      }
    }

    const challenge = createVoiceChallenge();
    const promptId = `vp_${String(promptCount + 1).padStart(4, "0")}_${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = Date.now();
    this.ctx.storage.sql.exec(
      `
        INSERT INTO voice_prompts (
          prompt_id,
          template,
          instruction_text,
          spoken_text,
          answer,
          audio_base64,
          status,
          created_at
        ) VALUES (?, ?, ?, ?, ?, NULL, 'generating', ?)
      `,
      promptId,
      challenge.template,
      challenge.instructionText,
      challenge.spokenText,
      normalizeAnswer(challenge.answer),
      createdAt,
    );

    try {
      const audioBytes = await synthesizeVoicePrompt(this.env, challenge.spokenText);
      const audioBase64 = bytesToBase64(audioBytes);
      this.ctx.storage.sql.exec(
        `
          UPDATE voice_prompts
          SET audio_base64 = ?, status = 'ready'
          WHERE prompt_id = ?
        `,
        audioBase64,
        promptId,
      );
    } catch (error) {
      this.ctx.storage.sql.exec("DELETE FROM voice_prompts WHERE prompt_id = ?", promptId);
      throw error;
    }

    return {
      ok: true,
      promptId,
      template: challenge.template,
      instructionText: challenge.instructionText,
      spokenText: challenge.spokenText,
      answer: normalizeAnswer(challenge.answer),
      createdAt,
    };
  }

  getPromptAudio(payload = {}) {
    const promptId = String(payload.promptId ?? "");
    if (!promptId) {
      throw new Error("Missing promptId.");
    }

    const row = firstRow(
      this.ctx.storage.sql.exec(
        `
          SELECT audio_base64
          FROM voice_prompts
          WHERE prompt_id = ? AND status = 'ready'
        `,
        promptId,
      ),
    );

    if (!row) {
      return null;
    }

    return {
      promptId,
      audioBase64: String(row.audio_base64),
    };
  }
}

export class GameCenterDurableObjectV1 extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS tetris_sessions (
          session_id TEXT PRIMARY KEY,
          issued_at INTEGER NOT NULL,
          used_at INTEGER
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS tetris_high_score (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          score INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS media_assets (
          asset_key TEXT PRIMARY KEY,
          audio_base64 TEXT,
          content_type TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  pruneSessions(now) {
    this.ctx.storage.sql.exec(
      "DELETE FROM tetris_sessions WHERE issued_at < ? OR (used_at IS NOT NULL AND used_at < ?)",
      now - TETRIS_GAME_SESSION_TTL_MS,
      now - TETRIS_GAME_SESSION_TTL_MS,
    );
  }

  getHighScoreSnapshot() {
    const row = firstRow(
      this.ctx.storage.sql.exec("SELECT score, updated_at FROM tetris_high_score WHERE id = 1"),
    );

    return {
      score: Number(row?.score ?? 0),
      updatedAt: Number(row?.updated_at ?? 0),
    };
  }

  createBootstrap() {
    const now = Date.now();
    this.pruneSessions(now);

    const sessionId = `tg_${crypto.randomUUID()}`;
    this.ctx.storage.sql.exec(
      "INSERT INTO tetris_sessions (session_id, issued_at, used_at) VALUES (?, ?, NULL)",
      sessionId,
      now,
    );

    const highScore = this.getHighScoreSnapshot();
    return {
      sessionId,
      highScore,
      musicAvailable: isMusicConfigured(this.env),
      musicUrl: isMusicConfigured(this.env) ? "/api/games/tetris/music" : null,
    };
  }

  submitScore(payload = {}) {
    const sessionId = String(payload.sessionId ?? "");
    const score = Number(payload.score);

    if (!sessionId) {
      throw new Error("Missing Tetris session.");
    }
    if (!Number.isInteger(score) || score < 0 || score > 9_999_999) {
      throw new Error("Invalid Tetris score.");
    }

    const now = Date.now();
    this.pruneSessions(now);

    const session = firstRow(
      this.ctx.storage.sql.exec(
        "SELECT session_id, issued_at, used_at FROM tetris_sessions WHERE session_id = ?",
        sessionId,
      ),
    );

    if (!session) {
      return {
        ok: false,
        status: 404,
        error: "game_session_not_found",
        message: "This Tetris session is no longer active. Start a new round.",
        highScore: this.getHighScoreSnapshot(),
      };
    }

    if (session.used_at !== null) {
      return {
        ok: false,
        status: 409,
        error: "game_session_used",
        message: "This Tetris session has already been submitted. Start a new round.",
        highScore: this.getHighScoreSnapshot(),
      };
    }

    this.ctx.storage.sql.exec(
      "UPDATE tetris_sessions SET used_at = ? WHERE session_id = ? AND used_at IS NULL",
      now,
      sessionId,
    );

    const current = this.getHighScoreSnapshot();
    if (score > current.score) {
      this.ctx.storage.sql.exec(
        `
          INSERT INTO tetris_high_score (id, score, updated_at)
          VALUES (1, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            score = excluded.score,
            updated_at = excluded.updated_at
          WHERE excluded.score > tetris_high_score.score
        `,
        score,
        now,
      );
    }

    const next = this.getHighScoreSnapshot();
    return {
      ok: true,
      status: 200,
      accepted: true,
      isGlobalBest: score >= next.score && next.score > current.score,
      highScore: next,
    };
  }

  async getTetrisMusic() {
    if (!isMusicConfigured(this.env)) {
      return null;
    }

    const now = Date.now();
    const existing = firstRow(
      this.ctx.storage.sql.exec(
        `
          SELECT audio_base64, content_type, status
          FROM media_assets
          WHERE asset_key = ?
        `,
        TETRIS_MUSIC_ASSET_KEY,
      ),
    );

    if (existing?.status === "ready" && existing.audio_base64) {
      return {
        contentType: String(existing.content_type),
        audioBase64: String(existing.audio_base64),
      };
    }

    this.ctx.storage.sql.exec(
      `
        INSERT INTO media_assets (
          asset_key,
          audio_base64,
          content_type,
          status,
          created_at,
          updated_at
        )
        VALUES (?, NULL, 'audio/mpeg', 'generating', ?, ?)
        ON CONFLICT(asset_key) DO UPDATE SET
          status = 'generating',
          updated_at = excluded.updated_at
      `,
      TETRIS_MUSIC_ASSET_KEY,
      now,
      now,
    );

    try {
      const audioBytes = await synthesizeTetrisMusic(this.env);
      const audioBase64 = bytesToBase64(audioBytes);
      this.ctx.storage.sql.exec(
        `
          UPDATE media_assets
          SET audio_base64 = ?, content_type = 'audio/mpeg', status = 'ready', updated_at = ?
          WHERE asset_key = ?
        `,
        audioBase64,
        now,
        TETRIS_MUSIC_ASSET_KEY,
      );

      return {
        contentType: "audio/mpeg",
        audioBase64,
      };
    } catch (error) {
      this.ctx.storage.sql.exec(
        "DELETE FROM media_assets WHERE asset_key = ?",
        TETRIS_MUSIC_ASSET_KEY,
      );
      throw error;
    }
  }
}

export class GameCenterDurableObject extends GameCenterDurableObjectV1 {}

export class HumanGatewayDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.shard = null;

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS human_sessions (
          session_id TEXT PRIMARY KEY,
          identity TEXT NOT NULL,
          browser_session_id TEXT NOT NULL,
          pixel_index INTEGER NOT NULL,
          mode TEXT NOT NULL,
          prompt TEXT NOT NULL,
          answer TEXT NOT NULL,
          template TEXT NOT NULL,
          voice_prompt_id TEXT,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS browser_sessions (
          browser_session_id TEXT PRIMARY KEY,
          challenge_count INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);

      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rate_limits (
          identity TEXT NOT NULL,
          action TEXT NOT NULL,
          window_start INTEGER NOT NULL,
          count INTEGER NOT NULL,
          PRIMARY KEY (identity, action, window_start)
        )
      `);
    });
  }

  ensureShard(shard) {
    const parsed = Number(shard);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= HUMAN_GATE_SHARD_COUNT) {
      throw new Error("Invalid human gateway shard.");
    }

    if (this.shard === null) {
      this.shard = parsed;
      return parsed;
    }

    if (this.shard !== parsed) {
      throw new Error("Human gateway routing mismatch.");
    }

    return parsed;
  }

  pruneOldState(now) {
    this.ctx.storage.sql.exec(
      "DELETE FROM human_sessions WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)",
      now,
      now - CHALLENGE_SESSION_TTL_MS,
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM browser_sessions WHERE updated_at < ?",
      now - HUMAN_BROWSER_SESSION_TTL_SECONDS * 1000,
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM rate_limits WHERE window_start < ?",
      now - RATE_LIMIT_WINDOW_MS * RATE_LIMIT_RETENTION_WINDOWS,
    );
  }

  consumeRate(identity, action, now) {
    const limit = AGENT_RATE_LIMITS[action];
    const windowStart = Math.floor(now / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS;
    const current = firstRow(
      this.ctx.storage.sql.exec(
        "SELECT count FROM rate_limits WHERE identity = ? AND action = ? AND window_start = ?",
        identity,
        action,
        windowStart,
      ),
    );
    const count = Number(current?.count ?? 0);
    const resetAt = windowStart + RATE_LIMIT_WINDOW_MS;

    if (count >= limit) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt,
        retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
      };
    }

    if (count === 0) {
      this.ctx.storage.sql.exec(
        "INSERT INTO rate_limits (identity, action, window_start, count) VALUES (?, ?, ?, 1)",
        identity,
        action,
        windowStart,
      );
    } else {
      this.ctx.storage.sql.exec(
        "UPDATE rate_limits SET count = count + 1 WHERE identity = ? AND action = ? AND window_start = ?",
        identity,
        action,
        windowStart,
      );
    }

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - count - 1),
      resetAt,
      retryAfter: null,
    };
  }

  incrementBrowserSession(browserSessionId, now) {
    const current = firstRow(
      this.ctx.storage.sql.exec(
        "SELECT challenge_count FROM browser_sessions WHERE browser_session_id = ?",
        browserSessionId,
      ),
    );
    const nextCount = Number(current?.challenge_count ?? 0) + 1;

    this.ctx.storage.sql.exec(
      `
        INSERT INTO browser_sessions (browser_session_id, challenge_count, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(browser_session_id) DO UPDATE SET
          challenge_count = excluded.challenge_count,
          updated_at = excluded.updated_at
      `,
      browserSessionId,
      nextCount,
      now,
    );

    return nextCount;
  }

  async issueChallenge(payload = {}) {
    this.ensureShard(payload.shard);

    const identity = String(payload.identity ?? "");
    const browserSessionId = String(payload.browserSessionId ?? "");
    const index = Number(payload.index);
    const voiceEnabled = Boolean(payload.voiceEnabled);

    if (!identity) {
      throw new Error("Missing human identity.");
    }
    if (!browserSessionId) {
      throw new Error("Missing browser session.");
    }
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_WIDTH * BOARD_HEIGHT) {
      throw new Error("Invalid pixel index.");
    }
    if (isLockedPixelIndex(index)) {
      const point = indexToPoint(index);
      return {
        ok: false,
        status: 403,
        ...lockedPixelResponsePayload(point.x, point.y, index),
        rateLimit: null,
      };
    }

    const now = Date.now();
    this.pruneOldState(now);

    const rateLimit = this.consumeRate(identity, "challenge_issue", now);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "rate_limited",
        message: "Challenge request blocked. Slow down and try again shortly.",
        rateLimit,
      };
    }

    const challengeCount = this.incrementBrowserSession(browserSessionId, now);
    const shouldUseVoice = voiceEnabled && challengeCount % HUMAN_VOICE_INTERVAL === 0;

    let mode = "text";
    let prompt;
    let template;
    let answer;
    let voicePromptId = null;

    if (shouldUseVoice) {
      try {
        const voicePrompt = await getVoiceCatalogStub(this.env).issueVoicePrompt();
        if (voicePrompt?.ok) {
          mode = "voice";
          prompt = voicePrompt.instructionText;
          template = voicePrompt.template;
          answer = voicePrompt.answer;
          voicePromptId = voicePrompt.promptId;
        }
      } catch (error) {
        console.error("Unable to issue voice prompt.", error);
      }
    }

    if (mode === "text") {
      const point = indexToPoint(index);
      const challenge = createChallenge(point.x, point.y, index);
      prompt = challenge.prompt;
      template = challenge.template;
      answer = normalizeAnswer(challenge.answer);
    }

    const sessionId = `h${this.shard}_${crypto.randomUUID()}`;
    const expiresAt = now + CHALLENGE_SESSION_TTL_MS;
    this.ctx.storage.sql.exec(
      `
        INSERT INTO human_sessions (
          session_id,
          identity,
          browser_session_id,
          pixel_index,
          mode,
          prompt,
          answer,
          template,
          voice_prompt_id,
          created_at,
          expires_at,
          used_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `,
      sessionId,
      identity,
      browserSessionId,
      index,
      mode,
      prompt,
      normalizeAnswer(answer),
      template,
      voicePromptId,
      now,
      expiresAt,
    );

    return {
      ok: true,
      status: 200,
      sessionId,
      mode,
      prompt,
      template,
      voicePromptId,
      expiresAt,
      rateLimit,
    };
  }

  consumeChallenge(payload = {}) {
    this.ensureShard(payload.shard);

    const identity = String(payload.identity ?? "");
    const browserSessionId = String(payload.browserSessionId ?? "");
    const sessionId = String(payload.sessionId ?? "");
    const index = Number(payload.index);
    const solution = normalizeAnswer(payload.solution);

    if (!identity) {
      throw new Error("Missing human identity.");
    }
    if (!browserSessionId) {
      throw new Error("Missing browser session.");
    }
    if (!sessionId) {
      throw new Error("Missing sessionId.");
    }
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_WIDTH * BOARD_HEIGHT) {
      throw new Error("Invalid pixel index.");
    }
    if (isLockedPixelIndex(index)) {
      const point = indexToPoint(index);
      return {
        ok: false,
        status: 403,
        ...lockedPixelResponsePayload(point.x, point.y, index),
        rateLimit: null,
      };
    }

    const now = Date.now();
    this.pruneOldState(now);

    const rateLimit = this.consumeRate(identity, "paint_attempt", now);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        error: "rate_limited",
        message: "Paint request blocked. Slow down and try again shortly.",
        rateLimit,
      };
    }

    const session = firstRow(
      this.ctx.storage.sql.exec(
        `
          SELECT session_id, identity, browser_session_id, pixel_index, mode, answer, expires_at, used_at
          FROM human_sessions
          WHERE session_id = ?
        `,
        sessionId,
      ),
    );

    if (!session) {
      return {
        ok: false,
        status: 404,
        error: "session_not_found",
        message: "Unknown sessionId. Request a fresh challenge.",
        rateLimit,
      };
    }

    if (Number(session.pixel_index) !== index) {
      return {
        ok: false,
        status: 400,
        error: "coordinate_mismatch",
        message: "This session is tied to a different pixel.",
        rateLimit,
      };
    }

    if (String(session.identity) !== identity) {
      return {
        ok: false,
        status: 403,
        error: "identity_mismatch",
        message: "This session belongs to a different network identity.",
        rateLimit,
      };
    }

    if (String(session.browser_session_id) !== browserSessionId) {
      return {
        ok: false,
        status: 403,
        error: "browser_session_mismatch",
        message: "This challenge belongs to a different browser session.",
        rateLimit,
      };
    }

    if (session.used_at !== null) {
      return {
        ok: false,
        status: 409,
        error: "session_used",
        message: "This session has already been used. Request a fresh challenge.",
        rateLimit,
      };
    }

    this.ctx.storage.sql.exec(
      "UPDATE human_sessions SET used_at = ? WHERE session_id = ? AND used_at IS NULL",
      now,
      sessionId,
    );

    if (Number(session.expires_at) < now) {
      return {
        ok: false,
        status: 410,
        error: "session_expired",
        message: "This challenge expired. Request a fresh challenge.",
        rateLimit,
      };
    }

    if (solution !== String(session.answer)) {
      return {
        ok: false,
        status: 403,
        error: "incorrect_solution",
        message: "Incorrect solution. Request a new challenge and try again.",
        rateLimit,
      };
    }

    return {
      ok: true,
      status: 200,
      rateLimit,
      mode: String(session.mode),
    };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/board/snapshot" && request.method === "GET") {
      return json(await gatherSnapshot(env));
    }

    if (url.pathname === "/api/games/tetris/bootstrap" && request.method === "GET") {
      try {
        const bootstrap = await getGameCenterStub(env).createBootstrap();
        return json({
          sessionId: bootstrap.sessionId,
          highScore: bootstrap.highScore.score,
          highScoreUpdatedAt: bootstrap.highScore.updatedAt,
          musicAvailable: bootstrap.musicAvailable,
          musicUrl: bootstrap.musicUrl,
        });
      } catch (error) {
        return json(
          {
            error: "game_unavailable",
            message: error instanceof Error ? error.message : "Unable to start Tetris right now.",
          },
          { status: 500 },
        );
      }
    }

    if (url.pathname === "/api/games/tetris/score" && request.method === "POST") {
      try {
        const payload = await request.json();
        const result = await getGameCenterStub(env).submitScore({
          sessionId: payload.sessionId,
          score: payload.score,
        });

        return json(
          result.ok
            ? {
                accepted: true,
                isGlobalBest: result.isGlobalBest,
                highScore: result.highScore.score,
                highScoreUpdatedAt: result.highScore.updatedAt,
              }
            : {
                error: result.error,
                message: result.message,
                highScore: result.highScore.score,
                highScoreUpdatedAt: result.highScore.updatedAt,
              },
          { status: result.status },
        );
      } catch (error) {
        return json(
          {
            error: "score_submit_failed",
            message: error instanceof Error ? error.message : "Unable to submit Tetris score.",
          },
          { status: 400 },
        );
      }
    }

    if (url.pathname === "/api/games/tetris/music" && request.method === "GET") {
      try {
        const asset = await getGameCenterStub(env).getTetrisMusic();
        if (!asset) {
          return json(
            { error: "music_unavailable", message: "Tetris music is not configured right now." },
            { status: 503 },
          );
        }

        const audioBytes = base64ToBytes(asset.audioBase64);
        const headers = new Headers();
        headers.set("content-type", asset.contentType || "audio/mpeg");
        headers.set("cache-control", TETRIS_MUSIC_CACHE_CONTROL);
        headers.set("accept-ranges", "bytes");
        headers.set("content-length", String(audioBytes.byteLength));
        return new Response(audioBytes, { headers });
      } catch (error) {
        return json(
          {
            error: "music_unavailable",
            message: error instanceof Error ? error.message : "Unable to load Tetris music.",
          },
          { status: 503 },
        );
      }
    }

    const humanChallengeMatch = /^\/api\/human\/pixels\/(\d+)\/(\d+)\/challenge$/.exec(url.pathname);
    if (humanChallengeMatch && request.method === "GET") {
      try {
        const x = Number(humanChallengeMatch[1]);
        const y = Number(humanChallengeMatch[2]);
        const index = coordinateToIndex(x, y);
        if (isLockedPixelIndex(index)) {
          return json(await lockedPixelResponsePayloadAsync(x, y, index), { status: 403 });
        }
        const identity = getTrustedNetworkIdentity(request);
        const { browserSessionId, setCookie } = getHumanBrowserSession(request);
        const shard = hashString(identity) % HUMAN_GATE_SHARD_COUNT;
        const gate = getHumanGateStub(env, shard);
        const result = await gate.issueChallenge({
          shard,
          identity,
          browserSessionId,
          index,
          voiceEnabled: isVoiceConfigured(env),
        });

        const response = json(
          result.ok
            ? {
                sessionId: result.sessionId,
                mode: result.mode,
                prompt: result.prompt,
                template: result.template,
                expiresAt: result.expiresAt,
                coordinate: { x, y, index },
                audioUrl: result.voicePromptId
                  ? `/api/human/voice-prompts/${result.voicePromptId}/audio`
                  : null,
              }
            : {
                error: result.error,
                message: result.message,
                coordinate: { x, y, index },
              },
          { status: result.status },
        );
        appendSetCookie(response, setCookie);
        return withRateLimitHeaders(response, result.rateLimit);
      } catch (error) {
        return json(
          {
            error: "challenge_unavailable",
            message: error instanceof Error ? error.message : "Unable to issue challenge.",
          },
          { status: 400 },
        );
      }
    }

    const humanPaintMatch = /^\/api\/human\/pixels\/(\d+)\/(\d+)\/paint$/.exec(url.pathname);
    if (humanPaintMatch && request.method === "POST") {
      try {
        const x = Number(humanPaintMatch[1]);
        const y = Number(humanPaintMatch[2]);
        const index = coordinateToIndex(x, y);
        if (isLockedPixelIndex(index)) {
          return json(await lockedPixelResponsePayloadAsync(x, y, index), { status: 403 });
        }
        const payload = await request.json();
        const identity = getTrustedNetworkIdentity(request);
        const browserSessionId = getCookieValue(request, HUMAN_BROWSER_SESSION_COOKIE);
        if (!browserSessionId) {
          return json(
            { error: "missing_browser_session", message: "Missing browser session. Request a new challenge." },
            { status: 400 },
          );
        }

        const session = parseHumanSessionShard(payload.sessionId);
        if (!session) {
          return json(
            { error: "invalid_session", message: "Missing or malformed sessionId." },
            { status: 400 },
          );
        }

        const gate = getHumanGateStub(env, session.shard);
        const verification = await gate.consumeChallenge({
          shard: session.shard,
          identity,
          browserSessionId,
          sessionId: payload.sessionId,
          solution: payload.solution,
          index,
        });

        if (!verification.ok) {
          const errorResponse = json(
            {
              error: verification.error,
              message: verification.message,
              coordinate: { x, y, index },
              sessionId: payload.sessionId,
            },
            { status: verification.status },
          );
          return withRateLimitHeaders(errorResponse, verification.rateLimit);
        }

        const color = parseColorInput(payload.color);
        const tile = tileForIndex(index);
        const stub = getTileStub(env, tile.tileX, tile.tileY);
        const update = await stub.paint({
          index,
          color,
          clientId: null,
          opId: payload.sessionId,
          tileX: tile.tileX,
          tileY: tile.tileY,
        });

        const successResponse = json(
          {
            accepted: true,
            sessionId: payload.sessionId,
            coordinate: { x, y, index },
            update,
          },
          { status: 200 },
        );
        return withRateLimitHeaders(successResponse, verification.rateLimit);
      } catch (error) {
        return json(
          { error: "paint_failed", message: error instanceof Error ? error.message : "Unable to paint board cell." },
          { status: 400 },
        );
      }
    }

    const audioMatch = /^\/api\/human\/voice-prompts\/([a-z0-9_-]+)\/audio$/i.exec(url.pathname);
    if (audioMatch && request.method === "GET") {
      const prompt = await getVoiceCatalogStub(env).getPromptAudio({ promptId: audioMatch[1] });
      if (!prompt) {
        return json({ error: "voice_prompt_not_found", message: "Unknown voice prompt." }, { status: 404 });
      }

      const audioBytes = base64ToBytes(prompt.audioBase64);
      const headers = new Headers();
      headers.set("content-type", "audio/mpeg");
      headers.set("cache-control", VOICE_AUDIO_CACHE_CONTROL);
      headers.set("accept-ranges", "bytes");
      headers.set("content-length", String(audioBytes.byteLength));
      return new Response(audioBytes, { headers });
    }

    const agentChallengeMatch = /^\/api\/agent\/pixels\/(\d+)\/(\d+)\/challenge$/.exec(url.pathname);
    if (agentChallengeMatch && request.method === "GET") {
      try {
        const x = Number(agentChallengeMatch[1]);
        const y = Number(agentChallengeMatch[2]);
        const index = coordinateToIndex(x, y);
        if (isLockedPixelIndex(index)) {
          return json(await lockedPixelResponsePayloadAsync(x, y, index), { status: 403 });
        }
        const identity = getTrustedNetworkIdentity(request);
        const shard = hashString(identity) % AGENT_GATE_SHARD_COUNT;
        const gate = getAgentGateStub(env, shard);
        const result = await gate.issueChallenge({ shard, identity, index });

        const response = json(
          result.ok
            ? {
                sessionId: result.sessionId,
                prompt: result.prompt,
                template: result.template,
                expiresAt: result.expiresAt,
                coordinate: { x, y, index },
                rateLimit: result.rateLimit,
              }
            : {
                error: result.error,
                message: result.message,
                coordinate: { x, y, index },
              },
          { status: result.status },
        );
        return withRateLimitHeaders(response, result.rateLimit);
      } catch (error) {
        return json(
          { error: "challenge_unavailable", message: error instanceof Error ? error.message : "Unable to issue challenge." },
          { status: 400 },
        );
      }
    }

    const agentPaintMatch = /^\/api\/agent\/pixels\/(\d+)\/(\d+)\/paint$/.exec(url.pathname);
    if (agentPaintMatch && request.method === "POST") {
      try {
        const x = Number(agentPaintMatch[1]);
        const y = Number(agentPaintMatch[2]);
        const index = coordinateToIndex(x, y);
        if (isLockedPixelIndex(index)) {
          return json(await lockedPixelResponsePayloadAsync(x, y, index), { status: 403 });
        }
        const payload = await request.json();
        const identity = getTrustedNetworkIdentity(request);
        const session = parseAgentSessionShard(payload.sessionId);
        if (!session) {
          return json(
            { error: "invalid_session", message: "Missing or malformed sessionId." },
            { status: 400 },
          );
        }

        const gate = getAgentGateStub(env, session.shard);
        const verification = await gate.consumeChallenge({
          shard: session.shard,
          identity,
          sessionId: payload.sessionId,
          solution: payload.solution,
          index,
        });

        if (!verification.ok) {
          const errorResponse = json(
            {
              error: verification.error,
              message: verification.message,
              coordinate: { x, y, index },
              sessionId: payload.sessionId,
            },
            { status: verification.status },
          );
          return withRateLimitHeaders(errorResponse, verification.rateLimit);
        }

        const color = parseColorInput(payload.color);
        const tile = tileForIndex(index);
        const stub = getTileStub(env, tile.tileX, tile.tileY);
        const update = await stub.paint({
          index,
          color,
          clientId: null,
          opId: payload.sessionId,
          tileX: tile.tileX,
          tileY: tile.tileY,
        });

        const successResponse = json(
          {
            accepted: true,
            sessionId: payload.sessionId,
            coordinate: { x, y, index },
            update,
          },
          { status: 200 },
        );
        return withRateLimitHeaders(successResponse, verification.rateLimit);
      } catch (error) {
        return json(
          { error: "paint_failed", message: error instanceof Error ? error.message : "Unable to paint board cell." },
          { status: 400 },
        );
      }
    }

    const liveMatch = /^\/api\/tiles\/(\d+-\d+)\/live$/.exec(url.pathname);
    if (liveMatch && request.method === "GET") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket upgrade.", { status: 426 });
      }

      const tile = parseTileKey(liveMatch[1]);
      if (!tile) {
        return json({ error: "Unknown tile." }, { status: 404 });
      }

      const stub = getTileStub(env, tile.tileX, tile.tileY);
      const wsUrl = new URL(request.url);
      wsUrl.pathname = "/ws";
      wsUrl.searchParams.set("tileX", String(tile.tileX));
      wsUrl.searchParams.set("tileY", String(tile.tileY));
      return stub.fetch(new Request(wsUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};
