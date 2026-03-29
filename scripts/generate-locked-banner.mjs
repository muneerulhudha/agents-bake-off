import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const BOARD_WIDTH = 1250;
const BOARD_HEIGHT = 800;
const BORDER_RADIUS = 3;
const BORDER_COLOR = 0xffffff;
const CLOUDFLARE_SPARK_COLOR = 0xffffff;

const DEFAULT_INPUT =
  "/var/folders/hf/vtcrtfds44sbw8m40bhcyzs40000gn/T/TemporaryItems/NSIRD_screencaptureui_Kxeizj/Screenshot 2026-03-28 at 4.08.44 PM.png";
const DEFAULT_CLOUDFLARE_LOGO = "/Users/priyankaravi/Downloads/Cloudflare_Logo.png";
const BLOG_POSTS_PATH = path.resolve(process.cwd(), "src/blog-posts.json");
const OUTPUT_PATH = path.resolve(process.cwd(), "src/locked-banner.js");

const ELEVENLABS_WORDMARK_BOUNDS = {
  minX: 159,
  minY: 201,
  maxX: 717,
  maxY: 272,
};

const CLOUDFLARE_LOGO_BOUNDS = {
  minX: 919,
  minY: 183,
  maxX: 1114,
  maxY: 272,
};

function sampleNearest(png, x, y) {
  const clampedX = Math.max(0, Math.min(png.width - 1, Math.round(x)));
  const clampedY = Math.max(0, Math.min(png.height - 1, Math.round(y)));
  const offset = (clampedY * png.width + clampedX) * 4;
  return {
    r: png.data[offset],
    g: png.data[offset + 1],
    b: png.data[offset + 2],
    a: png.data[offset + 3],
  };
}

function isScreenshotBackgroundPixel({ r, g, b, a }) {
  return a < 32 || (r > 245 && g > 245 && b > 245);
}

function isDarkWordmarkPixel({ r, g, b, a }) {
  return a > 32 && r < 80 && g < 80 && b < 80;
}

function isCloudflareLogoBackground({ r, g, b, a }) {
  return a < 32 || (r < 20 && g < 20 && b < 20);
}

function isCloudflareSeamPixel(pixel) {
  return !isCloudflareLogoBackground(pixel) && pixel.r > 235 && pixel.g > 235 && pixel.b > 235;
}

function isCloudflareColorPixel(pixel) {
  return !isCloudflareLogoBackground(pixel) && !isCloudflareSeamPixel(pixel);
}

function colorToInt({ r, g, b }) {
  return (r << 16) | (g << 8) | b;
}

function inBounds(x, y, bounds) {
  return (
    x >= bounds.minX &&
    x <= bounds.maxX &&
    y >= bounds.minY &&
    y <= bounds.maxY
  );
}

function buildVisibleBounds(png, predicate) {
  let minX = png.width;
  let minY = png.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const pixel = sampleNearest(png, x, y);
      if (!predicate(pixel)) {
        continue;
      }

      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function targetBoundsFromSource(sourceBounds, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  return {
    minX: Math.floor((sourceBounds.minX * targetWidth) / sourceWidth),
    minY: Math.floor((sourceBounds.minY * targetHeight) / sourceHeight),
    maxX: Math.floor((sourceBounds.maxX * targetWidth) / sourceWidth),
    maxY: Math.floor((sourceBounds.maxY * targetHeight) / sourceHeight),
  };
}

function shuffleWithSeed(values, seed) {
  const copy = [...values];
  let state = seed >>> 0;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(next() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }

  return copy;
}

function readBlogPosts() {
  if (!fs.existsSync(BLOG_POSTS_PATH)) {
    throw new Error(
      `Missing ${BLOG_POSTS_PATH}. Run "node scripts/fetch-blog-posts.mjs" first to generate the current blog inventories.`,
    );
  }

  const payload = JSON.parse(fs.readFileSync(BLOG_POSTS_PATH, "utf8"));
  const cloudflareBlogUrls = shuffleWithSeed(payload.cloudflarePosts ?? [], 0xc10dfeed);
  const elevenlabsBlogUrls = shuffleWithSeed(payload.elevenlabsPosts ?? [], 0xe11e6ab5);

  if (cloudflareBlogUrls.length === 0 || elevenlabsBlogUrls.length === 0) {
    throw new Error("Blog post inventory is empty. Regenerate src/blog-posts.json.");
  }

  return {
    cloudflareBlogUrls,
    elevenlabsBlogUrls,
  };
}

function main() {
  const inputPath = path.resolve(process.argv[2] || DEFAULT_INPUT);
  const cloudflareLogoPath = path.resolve(process.argv[3] || DEFAULT_CLOUDFLARE_LOGO);
  const screenshot = PNG.sync.read(fs.readFileSync(inputPath));
  const cloudflareLogo = PNG.sync.read(fs.readFileSync(cloudflareLogoPath));
  const blogPosts = readBlogPosts();

  const targetWidth = BOARD_WIDTH;
  const targetHeight = Math.round((screenshot.height * targetWidth) / screenshot.width);
  const offsetX = Math.floor((BOARD_WIDTH - targetWidth) / 2);
  const offsetY = Math.floor((BOARD_HEIGHT - targetHeight) / 2);

  const cloudflareVisibleBounds = buildVisibleBounds(
    cloudflareLogo,
    (pixel) => !isCloudflareLogoBackground(pixel),
  );
  const cloudflareTargetBounds = targetBoundsFromSource(
    CLOUDFLARE_LOGO_BOUNDS,
    screenshot.width,
    screenshot.height,
    targetWidth,
    targetHeight,
  );

  const entryMap = new Map();
  const elevenlabsIndices = new Set();
  const cloudflareIndices = new Set();
  const cloudflareSparkIndices = new Set();

  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.floor((y * screenshot.height) / targetHeight);

    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.floor((x * screenshot.width) / targetWidth);
      const pixel = sampleNearest(screenshot, sourceX, sourceY);

      if (!isScreenshotBackgroundPixel(pixel)) {
        const index = (offsetY + y) * BOARD_WIDTH + (offsetX + x);
        entryMap.set(index, colorToInt(pixel));

        if (inBounds(sourceX, sourceY, ELEVENLABS_WORDMARK_BOUNDS) && isDarkWordmarkPixel(pixel)) {
          elevenlabsIndices.add(index);
        }
      }
    }
  }

  const cfWidth = Math.max(1, cloudflareTargetBounds.maxX - cloudflareTargetBounds.minX);
  const cfHeight = Math.max(1, cloudflareTargetBounds.maxY - cloudflareTargetBounds.minY);

  for (let y = cloudflareTargetBounds.minY; y <= cloudflareTargetBounds.maxY; y += 1) {
    const relY = cfHeight === 0 ? 0 : (y - cloudflareTargetBounds.minY) / cfHeight;
    const logoY =
      cloudflareVisibleBounds.minY + relY * (cloudflareVisibleBounds.height - 1);

    for (let x = cloudflareTargetBounds.minX; x <= cloudflareTargetBounds.maxX; x += 1) {
      const relX = cfWidth === 0 ? 0 : (x - cloudflareTargetBounds.minX) / cfWidth;
      const logoX =
        cloudflareVisibleBounds.minX + relX * (cloudflareVisibleBounds.width - 1);
      const logoPixel = sampleNearest(cloudflareLogo, logoX, logoY);
      const boardIndex = (offsetY + y) * BOARD_WIDTH + (offsetX + x);

      if (isCloudflareColorPixel(logoPixel) && entryMap.has(boardIndex)) {
        cloudflareIndices.add(boardIndex);
      }

      if (isCloudflareSeamPixel(logoPixel)) {
        entryMap.set(boardIndex, CLOUDFLARE_SPARK_COLOR);
        cloudflareSparkIndices.add(boardIndex);
      }
    }
  }

  const baseIndices = Array.from(entryMap.keys());
  let borderCount = 0;

  for (const index of baseIndices) {
    const x = index % BOARD_WIDTH;
    const y = Math.floor(index / BOARD_WIDTH);

    for (let dy = -BORDER_RADIUS; dy <= BORDER_RADIUS; dy += 1) {
      for (let dx = -BORDER_RADIUS; dx <= BORDER_RADIUS; dx += 1) {
        if (dx === 0 && dy === 0) {
          continue;
        }

        const nextX = x + dx;
        const nextY = y + dy;

        if (nextX < 0 || nextX >= BOARD_WIDTH || nextY < 0 || nextY >= BOARD_HEIGHT) {
          continue;
        }

        const nextIndex = nextY * BOARD_WIDTH + nextX;
        if (!entryMap.has(nextIndex)) {
          entryMap.set(nextIndex, BORDER_COLOR);
          borderCount += 1;
        }
      }
    }
  }

  const entries = Array.from(entryMap.entries()).sort((left, right) => left[0] - right[0]);
  const moduleSource = [
    `export const LOCKED_PIXEL_ENTRIES = ${JSON.stringify(entries)};`,
    `export const ELEVENLABS_LOGO_INDICES = ${JSON.stringify([...elevenlabsIndices].sort((a, b) => a - b))};`,
    `export const CLOUDFLARE_LOGO_INDICES = ${JSON.stringify([...cloudflareIndices].sort((a, b) => a - b))};`,
    `export const CLOUDFLARE_SPARK_INDICES = ${JSON.stringify([...cloudflareSparkIndices].sort((a, b) => a - b))};`,
    `export const ELEVENLABS_BLOG_URLS = ${JSON.stringify(blogPosts.elevenlabsBlogUrls)};`,
    `export const CLOUDFLARE_BLOG_URLS = ${JSON.stringify(blogPosts.cloudflareBlogUrls)};`,
    "",
  ].join("\n");

  fs.writeFileSync(OUTPUT_PATH, moduleSource);
  console.log(
    JSON.stringify(
      {
        inputPath,
        cloudflareLogoPath,
        outputPath: OUTPUT_PATH,
        count: entries.length,
        baseCount: baseIndices.length,
        borderCount,
        borderRadius: BORDER_RADIUS,
        targetWidth,
        targetHeight,
        offsetX,
        offsetY,
        elevenlabsPixels: elevenlabsIndices.size,
        cloudflarePixels: cloudflareIndices.size,
        cloudflareSparkPixels: cloudflareSparkIndices.size,
        elevenlabsBlogCount: blogPosts.elevenlabsBlogUrls.length,
        cloudflareBlogCount: blogPosts.cloudflareBlogUrls.length,
      },
      null,
      2,
    ),
  );
}

main();
