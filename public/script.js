const GRID_WIDTH = 1250;
const GRID_HEIGHT = 800;
const TILE_SIZE = 200;
const TILES_X = Math.ceil(GRID_WIDTH / TILE_SIZE);
const TILES_Y = Math.ceil(GRID_HEIGHT / TILE_SIZE);
const EMPTY_COLOR = -1;
const MAX_SCALE = 72;
const DETAIL_MODE_SCALE = 7;
const GRID_MODE_SCALE = 10;
const SNAPSHOT_PATH = "/api/board/snapshot";
const TETRIS_BOOTSTRAP_PATH = "/api/games/tetris/bootstrap";
const TETRIS_SCORE_PATH = "/api/games/tetris/score";
const EMPTY_DOT_PALETTE = [0xcdcdcd, 0xd5d5d5, 0xdcdcdc, 0xe3e3e3];
const TETRIS_STORAGE_KEY = "agents_bake_off_tetris_best_v1";
const TETRIS_COLUMNS = 10;
const TETRIS_ROWS = 20;
const TETRIS_BASE_DROP_MS = 880;
const TETRIS_MIN_DROP_MS = 120;
const TETRIS_LINE_SCORES = [0, 100, 300, 500, 800];
const CHALLENGE_BACKDROP_ARM_DELAY_MS = 420;
const TETRIS_TAP_MAX_MS = 260;
const TETRIS_GESTURE_DEADZONE = 12;
const TETRIS_GESTURE_HORIZONTAL_STEP = 28;
const TETRIS_GESTURE_VERTICAL_STEP = 24;
const TETRIS_GESTURE_HARD_DROP_DISTANCE = 132;
const TETRIS_PALETTE = [
  "#53d4ff",
  "#ffd95a",
  "#c87dff",
  "#76f28a",
  "#ff6c8f",
  "#6d90ff",
  "#ff9f4a",
];
const TETRIS_PIECES = {
  I: [[[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]]],
  O: [[[1, 1], [1, 1]]],
  T: [[[0, 1, 0], [1, 1, 1], [0, 0, 0]]],
  S: [[[0, 1, 1], [1, 1, 0], [0, 0, 0]]],
  Z: [[[1, 1, 0], [0, 1, 1], [0, 0, 0]]],
  J: [[[1, 0, 0], [1, 1, 1], [0, 0, 0]]],
  L: [[[0, 0, 1], [1, 1, 1], [0, 0, 0]]],
};

const canvas = document.querySelector("#pixel-canvas");
const stage = document.querySelector("#board-stage");
const colorInput = document.querySelector("#color-input");
const zoomSlider = document.querySelector("#zoom-slider");
const zoomReadout = document.querySelector("#zoom-readout");
const zoomOutButton = document.querySelector("#zoom-out-button");
const zoomInButton = document.querySelector("#zoom-in-button");
const challengeModal = document.querySelector("#challenge-modal");
const challengeBackdrop = document.querySelector("#challenge-backdrop");
const challengePanel = document.querySelector("#challenge-panel");
const challengeMeta = document.querySelector("#challenge-meta");
const challengeTitle = document.querySelector("#challenge-title");
const challengeCoordinates = document.querySelector("#challenge-coordinates");
const challengeColorSwatch = document.querySelector("#challenge-color-swatch");
const challengeColorValue = document.querySelector("#challenge-color-value");
const challengeColorInput = document.querySelector("#challenge-color-input");
const challengeColorPillSwatch = document.querySelector("#challenge-color-pill-swatch");
const challengeColorPillValue = document.querySelector("#challenge-color-pill-value");
const challengePrompt = document.querySelector("#challenge-prompt");
const challengeLockedShell = document.querySelector("#challenge-locked-shell");
const challengeLockedBadge = document.querySelector("#challenge-locked-badge");
const challengeLockedPreview = document.querySelector("#challenge-locked-preview");
const challengeLockedPreviewImage = document.querySelector("#challenge-locked-preview-image");
const challengeLockedPreviewSite = document.querySelector("#challenge-locked-preview-site");
const challengeLockedPreviewTitle = document.querySelector("#challenge-locked-preview-title");
const challengeLockedPreviewExcerpt = document.querySelector("#challenge-locked-preview-excerpt");
const challengeAudioShell = document.querySelector("#challenge-audio-shell");
const challengeAudioButton = document.querySelector("#challenge-audio-button");
const challengeAudio = document.querySelector("#challenge-audio");
const challengeGameShell = document.querySelector("#challenge-game-shell");
const challengeStatus = document.querySelector("#challenge-status");
const challengeForm = document.querySelector("#challenge-form");
const challengeAnswer = document.querySelector("#challenge-answer");
const challengeRetry = document.querySelector("#challenge-retry");
const challengeSubmit = document.querySelector("#challenge-submit");
const challengeClose = document.querySelector("#challenge-close");
const tetrisCanvas = document.querySelector("#tetris-canvas");
const tetrisScore = document.querySelector("#tetris-score");
const tetrisLines = document.querySelector("#tetris-lines");
const tetrisLevel = document.querySelector("#tetris-level");
const tetrisPersonalBest = document.querySelector("#tetris-personal-best");
const tetrisGlobalBest = document.querySelector("#tetris-global-best");
const tetrisStartButton = document.querySelector("#tetris-start-button");
const tetrisPauseButton = document.querySelector("#tetris-pause-button");
const tetrisSoundButton = document.querySelector("#tetris-sound-button");
const tetrisStatus = document.querySelector("#tetris-status");
const tetrisHint = document.querySelector(".challenge-game-hint");
const tetrisLeftButton = document.querySelector("#tetris-left-button");
const tetrisRotateButton = document.querySelector("#tetris-rotate-button");
const tetrisRightButton = document.querySelector("#tetris-right-button");
const tetrisDownButton = document.querySelector("#tetris-down-button");
const tetrisDropButton = document.querySelector("#tetris-drop-button");
const ctx = canvas.getContext("2d");
const tetrisCtx = tetrisCanvas.getContext("2d");

const boardImageCanvas = document.createElement("canvas");
boardImageCanvas.width = GRID_WIDTH;
boardImageCanvas.height = GRID_HEIGHT;
const boardImageCtx = boardImageCanvas.getContext("2d", { alpha: false });
const boardImageData = boardImageCtx.createImageData(GRID_WIDTH, GRID_HEIGHT);
const boardBytes = boardImageData.data;
const pixels = new Int32Array(GRID_WIDTH * GRID_HEIGHT);
const lockedMask = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
const tetrisAudio = new Audio();
tetrisAudio.loop = true;
tetrisAudio.preload = "none";
pixels.fill(EMPTY_COLOR);

const dirtyRegion = {
  active: false,
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
};

const state = {
  dpr: Math.min(window.devicePixelRatio || 1, 2),
  viewportWidth: 1,
  viewportHeight: 1,
  initialized: false,
  hoverCell: null,
  selectedCell: null,
  lastColor: "#ff7a45",
  clientId: crypto.randomUUID(),
  tileVersions: new Map(),
  tileStreams: new Map(),
  desiredTileKeys: new Set(),
  subscriptionSignature: "",
  subscriptionTimer: 0,
  pendingUpdates: [],
  updateFlushRaf: 0,
  challenge: {
    open: false,
    loading: false,
    submitting: false,
    sessionId: null,
    cell: null,
    mode: "text",
    prompt: "",
    audioUrl: null,
    expiresAt: 0,
    retryAvailable: false,
    locked: false,
    lockedInfo: null,
    backdropArmedAt: 0,
  },
  tetris: {
    active: false,
    loading: false,
    submittingScore: false,
    sessionId: null,
    score: 0,
    lines: 0,
    level: 1,
    board: [],
    currentPiece: null,
    nextPiece: null,
    bag: [],
    running: false,
    paused: false,
    gameOver: false,
    dropAccumulator: 0,
    lastFrameAt: 0,
    raf: 0,
    personalBest: 0,
    globalBest: 0,
    globalBestUpdatedAt: 0,
    musicEnabled: true,
    musicLoading: false,
    musicReady: false,
    musicUrl: null,
    musicObjectUrl: null,
    musicTouched: false,
    canvasSyncRaf: 0,
    gesture: {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      startAt: 0,
      moved: false,
      hardDropTriggered: false,
    },
  },
  pointer: {
    down: false,
    moved: false,
    id: null,
    startClientX: 0,
    startClientY: 0,
    startCameraX: 0,
    startCameraY: 0,
  },
  touch: {
    points: new Map(),
    pinching: false,
    startDistance: 0,
    startScale: 1,
  },
  camera: {
    x: 0,
    y: 0,
    scale: 1,
    minScale: 1,
  },
};

function randomInt(max) {
  if (max <= 0) {
    return 0;
  }

  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % max;
}

function shuffle(values) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function hslToHex(hue, saturation, lightness) {
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - chroma / 2;

  let red = 0;
  let green = 0;
  let blue = 0;

  if (hue < 60) {
    red = chroma;
    green = x;
  } else if (hue < 120) {
    red = x;
    green = chroma;
  } else if (hue < 180) {
    green = chroma;
    blue = x;
  } else if (hue < 240) {
    green = x;
    blue = chroma;
  } else if (hue < 300) {
    red = x;
    blue = chroma;
  } else {
    red = chroma;
    blue = x;
  }

  const toHex = (value) => Math.round((value + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
}

function createRandomDefaultColor() {
  const hue = randomInt(360);
  const saturation = 68 + randomInt(18);
  const lightness = 48 + randomInt(14);
  return hslToHex(hue, saturation, lightness);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function pixelIndex(x, y) {
  return y * GRID_WIDTH + x;
}

function isLockedIndex(index) {
  return lockedMask[index] === 1;
}

function indexToPoint(index) {
  return {
    x: index % GRID_WIDTH,
    y: Math.floor(index / GRID_WIDTH),
  };
}

function tileKey(tileX, tileY) {
  return `${tileX}-${tileY}`;
}

function tileForIndex(index) {
  const x = index % GRID_WIDTH;
  const y = Math.floor(index / GRID_WIDTH);
  return {
    tileX: Math.floor(x / TILE_SIZE),
    tileY: Math.floor(y / TILE_SIZE),
  };
}

function intToHex(color) {
  return `#${color.toString(16).padStart(6, "0")}`;
}

function createDefaultLockedInfo() {
  return {
    kind: "reserved",
    badge: "Hackathon Banner",
    title: "Reserved Pixel",
    detail:
      "These coordinates are reserved for the ElevenLabs x Cloudflare hackathon banner and cannot be updated.",
    url: null,
    ctaLabel: null,
  };
}

function isTetrisLockedInfo(lockedInfo) {
  return Boolean(lockedInfo && lockedInfo.kind === "easter_egg" && lockedInfo.game === "tetris");
}

function createLockedPreviewModel(lockedInfo) {
  if (!lockedInfo) {
    return null;
  }

  if (lockedInfo.preview && lockedInfo.url) {
    const subtitleParts = [lockedInfo.preview.siteName];
    if (lockedInfo.preview.publishedLabel) {
      subtitleParts.push(lockedInfo.preview.publishedLabel);
    }

    return {
      href: lockedInfo.url,
      site: subtitleParts.filter(Boolean).join(" • "),
      title: lockedInfo.preview.title || lockedInfo.title,
      excerpt: lockedInfo.preview.excerpt || lockedInfo.detail,
      imageUrl: lockedInfo.preview.imageUrl || null,
    };
  }

  if (lockedInfo.url) {
    return {
      href: lockedInfo.url,
      site: lockedInfo.badge || "Blog Preview",
      title: lockedInfo.title || "Open post",
      excerpt: lockedInfo.detail || "",
      imageUrl: null,
    };
  }

  return null;
}

function readTetrisPersonalBest() {
  try {
    const value = window.localStorage.getItem(TETRIS_STORAGE_KEY);
    const parsed = Number(value ?? "0");
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function writeTetrisPersonalBest(score) {
  try {
    window.localStorage.setItem(TETRIS_STORAGE_KEY, String(score));
  } catch {
    return;
  }
}

function setTetrisStatus(message, tone = "muted") {
  tetrisStatus.textContent = message;
  tetrisStatus.classList.toggle("is-success", tone === "success");
}

function createEmptyTetrisBoard() {
  return Array.from({ length: TETRIS_ROWS }, () => Array(TETRIS_COLUMNS).fill(0));
}

function cloneMatrix(matrix) {
  return matrix.map((row) => [...row]);
}

function rotateMatrixCW(matrix) {
  return matrix[0].map((_, columnIndex) =>
    matrix.map((row) => row[columnIndex]).reverse(),
  );
}

function buildPieceRotations(baseMatrix) {
  const rotations = [];
  let current = cloneMatrix(baseMatrix);
  const seen = new Set();

  for (let index = 0; index < 4; index += 1) {
    const key = current.map((row) => row.join("")).join("|");
    if (!seen.has(key)) {
      rotations.push(current);
      seen.add(key);
    }
    current = rotateMatrixCW(current);
  }

  return rotations;
}

const TETRIS_ROTATIONS = Object.fromEntries(
  Object.entries(TETRIS_PIECES).map(([type, rotations]) => [type, buildPieceRotations(rotations[0])]),
);

const TETRIS_TYPES = Object.keys(TETRIS_ROTATIONS);

function createTetrisBag() {
  return shuffle(TETRIS_TYPES);
}

function createTetrisPiece(type) {
  const rotations = TETRIS_ROTATIONS[type];
  const matrix = rotations[0];

  return {
    type,
    rotation: 0,
    x: Math.floor((TETRIS_COLUMNS - matrix[0].length) / 2),
    y: 0,
    colorIndex: TETRIS_TYPES.indexOf(type),
  };
}

function getTetrisMatrix(piece, rotation = piece.rotation) {
  return TETRIS_ROTATIONS[piece.type][rotation];
}

function getTetrisDropDelay(level) {
  return Math.max(TETRIS_MIN_DROP_MS, TETRIS_BASE_DROP_MS - (level - 1) * 70);
}

function collidesWithTetrisBoard(board, piece, offsetX = 0, offsetY = 0, rotation = piece.rotation) {
  const matrix = getTetrisMatrix(piece, rotation);

  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix[y].length; x += 1) {
      if (!matrix[y][x]) {
        continue;
      }

      const nextX = piece.x + x + offsetX;
      const nextY = piece.y + y + offsetY;

      if (nextX < 0 || nextX >= TETRIS_COLUMNS || nextY >= TETRIS_ROWS) {
        return true;
      }

      if (nextY >= 0 && board[nextY][nextX]) {
        return true;
      }
    }
  }

  return false;
}

function mergeTetrisPiece(board, piece) {
  const matrix = getTetrisMatrix(piece);

  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix[y].length; x += 1) {
      if (!matrix[y][x]) {
        continue;
      }

      const boardY = piece.y + y;
      const boardX = piece.x + x;
      if (boardY >= 0 && boardY < TETRIS_ROWS && boardX >= 0 && boardX < TETRIS_COLUMNS) {
        board[boardY][boardX] = piece.colorIndex + 1;
      }
    }
  }
}

function clearTetrisLines(board) {
  let cleared = 0;

  for (let rowIndex = board.length - 1; rowIndex >= 0; rowIndex -= 1) {
    if (board[rowIndex].every(Boolean)) {
      board.splice(rowIndex, 1);
      board.unshift(Array(TETRIS_COLUMNS).fill(0));
      cleared += 1;
      rowIndex += 1;
    }
  }

  return cleared;
}

function updateTetrisHud() {
  tetrisScore.textContent = String(state.tetris.score);
  tetrisLines.textContent = String(state.tetris.lines);
  tetrisLevel.textContent = String(state.tetris.level);
  tetrisPersonalBest.textContent = String(state.tetris.personalBest);
  tetrisGlobalBest.textContent = String(state.tetris.globalBest);
  tetrisStartButton.textContent =
    state.tetris.running || state.tetris.paused
      ? "Restart"
      : state.tetris.gameOver
        ? "Play Again"
        : "Start Game";
  tetrisPauseButton.textContent = state.tetris.paused ? "Resume" : "Pause";
  tetrisPauseButton.disabled = !state.tetris.running && !state.tetris.paused;
  tetrisSoundButton.textContent = state.tetris.musicLoading
    ? "Music..."
    : state.tetris.musicEnabled
      ? "Music On"
      : "Music Off";
  if (tetrisHint) {
    tetrisHint.textContent = isCompactTetrisLayout()
      ? "Tap board to rotate. Swipe sideways to move. Drag down to drop faster."
      : "Arrow keys move, Up rotates, Space drops, and P pauses.";
  }
}

function drawTetrisCell(x, y, color, { alpha = 1, ghost = false } = {}) {
  const cellSize = tetrisCanvas.width / TETRIS_COLUMNS;
  const px = x * cellSize;
  const py = y * cellSize;
  const inset = ghost ? cellSize * 0.18 : cellSize * 0.08;

  tetrisCtx.save();
  tetrisCtx.globalAlpha = alpha;
  tetrisCtx.fillStyle = color;
  tetrisCtx.fillRect(px + inset, py + inset, cellSize - inset * 2, cellSize - inset * 2);
  tetrisCtx.fillStyle = ghost ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.22)";
  tetrisCtx.fillRect(px + inset, py + inset, cellSize - inset * 2, Math.max(2, cellSize * 0.18));
  tetrisCtx.strokeStyle = ghost ? "rgba(255,255,255,0.18)" : "rgba(7, 7, 12, 0.32)";
  tetrisCtx.lineWidth = Math.max(1, cellSize * 0.06);
  tetrisCtx.strokeRect(px + inset, py + inset, cellSize - inset * 2, cellSize - inset * 2);
  tetrisCtx.restore();
}

function getGhostPieceOffset(board, piece) {
  let offset = 0;
  while (!collidesWithTetrisBoard(board, piece, 0, offset + 1)) {
    offset += 1;
  }
  return offset;
}

function drawTetrisBoard() {
  tetrisCtx.clearRect(0, 0, tetrisCanvas.width, tetrisCanvas.height);
  tetrisCtx.fillStyle = "#0e1117";
  tetrisCtx.fillRect(0, 0, tetrisCanvas.width, tetrisCanvas.height);

  const cellSize = tetrisCanvas.width / TETRIS_COLUMNS;
  tetrisCtx.strokeStyle = "rgba(255,255,255,0.05)";
  tetrisCtx.lineWidth = 1;
  for (let column = 1; column < TETRIS_COLUMNS; column += 1) {
    const x = column * cellSize + 0.5;
    tetrisCtx.beginPath();
    tetrisCtx.moveTo(x, 0);
    tetrisCtx.lineTo(x, tetrisCanvas.height);
    tetrisCtx.stroke();
  }
  for (let row = 1; row < TETRIS_ROWS; row += 1) {
    const y = row * cellSize + 0.5;
    tetrisCtx.beginPath();
    tetrisCtx.moveTo(0, y);
    tetrisCtx.lineTo(tetrisCanvas.width, y);
    tetrisCtx.stroke();
  }

  for (let y = 0; y < TETRIS_ROWS; y += 1) {
    for (let x = 0; x < TETRIS_COLUMNS; x += 1) {
      const value = state.tetris.board[y][x];
      if (!value) {
        continue;
      }
      drawTetrisCell(x, y, TETRIS_PALETTE[value - 1]);
    }
  }

  if (state.tetris.currentPiece) {
    const ghostOffset = getGhostPieceOffset(state.tetris.board, state.tetris.currentPiece);
    const ghostMatrix = getTetrisMatrix(state.tetris.currentPiece);
    for (let y = 0; y < ghostMatrix.length; y += 1) {
      for (let x = 0; x < ghostMatrix[y].length; x += 1) {
        if (!ghostMatrix[y][x]) {
          continue;
        }
        const ghostY = state.tetris.currentPiece.y + y + ghostOffset;
        if (ghostY >= 0) {
          drawTetrisCell(
            state.tetris.currentPiece.x + x,
            ghostY,
            TETRIS_PALETTE[state.tetris.currentPiece.colorIndex],
            { alpha: 0.18, ghost: true },
          );
        }
      }
    }

    const matrix = getTetrisMatrix(state.tetris.currentPiece);
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix[y].length; x += 1) {
        if (!matrix[y][x]) {
          continue;
        }
        const drawY = state.tetris.currentPiece.y + y;
        if (drawY >= 0) {
          drawTetrisCell(
            state.tetris.currentPiece.x + x,
            drawY,
            TETRIS_PALETTE[state.tetris.currentPiece.colorIndex],
          );
        }
      }
    }
  }

  if (!state.tetris.running && !state.tetris.paused && !state.tetris.gameOver) {
    drawTetrisOverlay("Tap Start", "Beat the arena best.");
  } else if (state.tetris.paused) {
    drawTetrisOverlay("Paused", "Press Resume or P.");
  } else if (state.tetris.gameOver) {
    drawTetrisOverlay("Game Over", "Press Play Again.");
  }
}

function drawTetrisOverlay(title, subtitle) {
  tetrisCtx.save();
  tetrisCtx.fillStyle = "rgba(6, 8, 12, 0.7)";
  tetrisCtx.fillRect(0, 0, tetrisCanvas.width, tetrisCanvas.height);
  tetrisCtx.fillStyle = "#ffffff";
  const titleSize = clamp(Math.round(tetrisCanvas.width * 0.1), 24, 36);
  const subtitleSize = clamp(Math.round(tetrisCanvas.width * 0.053), 14, 18);
  tetrisCtx.font = `700 ${titleSize}px Space Grotesk`;
  tetrisCtx.textAlign = "center";
  tetrisCtx.fillText(title, tetrisCanvas.width / 2, tetrisCanvas.height / 2 - 10);
  tetrisCtx.fillStyle = "rgba(255,255,255,0.76)";
  tetrisCtx.font = `500 ${subtitleSize}px Space Grotesk`;
  tetrisCtx.fillText(subtitle, tetrisCanvas.width / 2, tetrisCanvas.height / 2 + 24);
  tetrisCtx.restore();
}

function isCompactViewport() {
  return window.matchMedia("(max-width: 720px)").matches;
}

function isCompactTetrisLayout() {
  return isCompactViewport();
}

function syncTetrisCanvasSize() {
  const bounds = tetrisCanvas.getBoundingClientRect();
  if (bounds.width < 1 || bounds.height < 1) {
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextWidth = Math.max(200, Math.round(bounds.width * dpr));
  const nextHeight = Math.max(400, Math.round(bounds.height * dpr));
  if (tetrisCanvas.width === nextWidth && tetrisCanvas.height === nextHeight) {
    return;
  }

  tetrisCanvas.width = nextWidth;
  tetrisCanvas.height = nextHeight;
  drawTetrisBoard();
}

function requestTetrisCanvasSync() {
  if (state.tetris.canvasSyncRaf) {
    return;
  }

  state.tetris.canvasSyncRaf = window.requestAnimationFrame(() => {
    state.tetris.canvasSyncRaf = 0;
    syncTetrisCanvasSize();
  });
}

function resetTetrisGesture() {
  state.tetris.gesture.active = false;
  state.tetris.gesture.pointerId = null;
  state.tetris.gesture.moved = false;
  state.tetris.gesture.hardDropTriggered = false;
}

function handleTetrisCanvasPointerDown(event) {
  if (!state.tetris.active || (event.pointerType !== "touch" && event.pointerType !== "pen")) {
    return;
  }

  event.preventDefault();
  tetrisCanvas.setPointerCapture?.(event.pointerId);
  state.tetris.gesture.active = true;
  state.tetris.gesture.pointerId = event.pointerId;
  state.tetris.gesture.startX = event.clientX;
  state.tetris.gesture.startY = event.clientY;
  state.tetris.gesture.lastX = event.clientX;
  state.tetris.gesture.lastY = event.clientY;
  state.tetris.gesture.startAt = performance.now();
  state.tetris.gesture.moved = false;
  state.tetris.gesture.hardDropTriggered = false;
}

function handleTetrisCanvasPointerMove(event) {
  if (!state.tetris.gesture.active || state.tetris.gesture.pointerId !== event.pointerId) {
    return;
  }

  event.preventDefault();
  const totalDx = event.clientX - state.tetris.gesture.startX;
  const totalDy = event.clientY - state.tetris.gesture.startY;
  if (
    Math.abs(totalDx) > TETRIS_GESTURE_DEADZONE ||
    Math.abs(totalDy) > TETRIS_GESTURE_DEADZONE
  ) {
    state.tetris.gesture.moved = true;
  }

  if (
    !state.tetris.gesture.hardDropTriggered &&
    totalDy >= TETRIS_GESTURE_HARD_DROP_DISTANCE &&
    Math.abs(totalDx) < TETRIS_GESTURE_HARD_DROP_DISTANCE * 0.5
  ) {
    handleTetrisInput("drop");
    state.tetris.gesture.hardDropTriggered = true;
    state.tetris.gesture.lastX = event.clientX;
    state.tetris.gesture.lastY = event.clientY;
    return;
  }

  let deltaX = event.clientX - state.tetris.gesture.lastX;
  while (deltaX >= TETRIS_GESTURE_HORIZONTAL_STEP) {
    handleTetrisInput("right");
    state.tetris.gesture.lastX += TETRIS_GESTURE_HORIZONTAL_STEP;
    deltaX -= TETRIS_GESTURE_HORIZONTAL_STEP;
  }
  while (deltaX <= -TETRIS_GESTURE_HORIZONTAL_STEP) {
    handleTetrisInput("left");
    state.tetris.gesture.lastX -= TETRIS_GESTURE_HORIZONTAL_STEP;
    deltaX += TETRIS_GESTURE_HORIZONTAL_STEP;
  }

  let deltaY = event.clientY - state.tetris.gesture.lastY;
  while (deltaY >= TETRIS_GESTURE_VERTICAL_STEP) {
    handleTetrisInput("down");
    state.tetris.gesture.lastY += TETRIS_GESTURE_VERTICAL_STEP;
    deltaY -= TETRIS_GESTURE_VERTICAL_STEP;
  }
}

function handleTetrisCanvasPointerUp(event) {
  if (!state.tetris.gesture.active || state.tetris.gesture.pointerId !== event.pointerId) {
    return;
  }

  event.preventDefault();
  tetrisCanvas.releasePointerCapture?.(event.pointerId);
  const totalDx = event.clientX - state.tetris.gesture.startX;
  const totalDy = event.clientY - state.tetris.gesture.startY;
  const tapDuration = performance.now() - state.tetris.gesture.startAt;
  const tapDistance = Math.hypot(totalDx, totalDy);
  const shouldTap =
    !state.tetris.gesture.hardDropTriggered &&
    tapDuration <= TETRIS_TAP_MAX_MS &&
    tapDistance <= TETRIS_GESTURE_DEADZONE;

  resetTetrisGesture();

  if (!shouldTap) {
    return;
  }

  if (!state.tetris.running && !state.tetris.paused) {
    handleTetrisInput("start");
    return;
  }

  handleTetrisInput("rotate");
}

function takeTetrisType() {
  if (state.tetris.bag.length === 0) {
    state.tetris.bag = createTetrisBag();
  }
  return state.tetris.bag.shift();
}

function spawnNextTetrisPiece() {
  if (!state.tetris.nextPiece) {
    state.tetris.nextPiece = createTetrisPiece(takeTetrisType());
  }

  state.tetris.currentPiece = {
    ...state.tetris.nextPiece,
    x: Math.floor((TETRIS_COLUMNS - getTetrisMatrix(state.tetris.nextPiece)[0].length) / 2),
    y: 0,
    rotation: 0,
  };
  state.tetris.nextPiece = createTetrisPiece(takeTetrisType());

  if (collidesWithTetrisBoard(state.tetris.board, state.tetris.currentPiece)) {
    handleTetrisGameOver();
  }
}

function resetTetrisRunState() {
  state.tetris.score = 0;
  state.tetris.lines = 0;
  state.tetris.level = 1;
  state.tetris.board = createEmptyTetrisBoard();
  state.tetris.currentPiece = null;
  state.tetris.nextPiece = null;
  state.tetris.bag = createTetrisBag();
  state.tetris.dropAccumulator = 0;
  state.tetris.lastFrameAt = 0;
  state.tetris.paused = false;
  state.tetris.gameOver = false;
  spawnNextTetrisPiece();
  updateTetrisHud();
  drawTetrisBoard();
}

function stopTetrisLoop() {
  if (state.tetris.raf) {
    window.cancelAnimationFrame(state.tetris.raf);
    state.tetris.raf = 0;
  }
}

function pauseTetrisMusic() {
  tetrisAudio.pause();
}

async function loadTetrisMusic() {
  if (state.tetris.musicReady || state.tetris.musicLoading || !state.tetris.musicUrl) {
    return;
  }

  state.tetris.musicLoading = true;
  updateTetrisHud();
  try {
    const response = await fetch(state.tetris.musicUrl, { cache: "force-cache" });
    if (!response.ok) {
      throw new Error(`Music request failed with ${response.status}.`);
    }

    const blob = await response.blob();
    if (state.tetris.musicObjectUrl) {
      URL.revokeObjectURL(state.tetris.musicObjectUrl);
    }
    state.tetris.musicObjectUrl = URL.createObjectURL(blob);
    tetrisAudio.src = state.tetris.musicObjectUrl;
    state.tetris.musicReady = true;
  } catch (error) {
    console.warn("Unable to load Tetris music.", error);
    setTetrisStatus("Tetris music is warming up. The game still works without it.", "muted");
  } finally {
    state.tetris.musicLoading = false;
    updateTetrisHud();
  }
}

async function syncTetrisMusicPlayback() {
  if (!state.tetris.musicEnabled) {
    pauseTetrisMusic();
    return;
  }

  state.tetris.musicTouched = true;
  if (!state.tetris.musicReady) {
    await loadTetrisMusic();
  }

  if (!state.tetris.musicReady) {
    return;
  }

  try {
    await tetrisAudio.play();
  } catch (error) {
    console.warn("Unable to start Tetris music.", error);
  }
}

async function ensureTetrisBootstrap() {
  state.tetris.loading = true;
  updateTetrisHud();

  try {
    const response = await fetch(TETRIS_BOOTSTRAP_PATH, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.message || `Tetris bootstrap failed with ${response.status}.`);
    }

    state.tetris.sessionId = payload.sessionId || null;
    state.tetris.globalBest = Number(payload.highScore ?? 0);
    state.tetris.globalBestUpdatedAt = Number(payload.highScoreUpdatedAt ?? 0);
    state.tetris.musicUrl = payload.musicAvailable ? payload.musicUrl || null : null;
    updateTetrisHud();
  } catch (error) {
    console.warn("Unable to bootstrap Tetris.", error);
    setTetrisStatus("Tetris is available, but the shared arena best could not be loaded.", "muted");
  } finally {
    state.tetris.loading = false;
    updateTetrisHud();
  }
}

async function submitTetrisScore() {
  if (!state.tetris.sessionId || state.tetris.submittingScore || state.tetris.score <= 0) {
    return;
  }

  state.tetris.submittingScore = true;
  try {
    const response = await fetch(TETRIS_SCORE_PATH, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sessionId: state.tetris.sessionId,
        score: state.tetris.score,
      }),
    });
    const payload = await response.json();
    if (Number.isFinite(Number(payload.highScore))) {
      state.tetris.globalBest = Number(payload.highScore);
      state.tetris.globalBestUpdatedAt = Number(payload.highScoreUpdatedAt ?? Date.now());
    }
    if (response.ok && payload.isGlobalBest) {
      setTetrisStatus("New arena best. The spark arcade belongs to you for now.", "success");
    }
  } catch (error) {
    console.warn("Unable to submit Tetris score.", error);
  } finally {
    state.tetris.submittingScore = false;
    state.tetris.sessionId = null;
    updateTetrisHud();
  }
}

function handleTetrisGameOver() {
  state.tetris.running = false;
  state.tetris.paused = false;
  state.tetris.gameOver = true;
  stopTetrisLoop();

  if (state.tetris.score > state.tetris.personalBest) {
    state.tetris.personalBest = state.tetris.score;
    writeTetrisPersonalBest(state.tetris.personalBest);
  }

  if (state.tetris.score > state.tetris.globalBest) {
    state.tetris.globalBest = state.tetris.score;
  }

  updateTetrisHud();
  drawTetrisBoard();
  setTetrisStatus("Round finished. Press Play Again to chase a higher score.", "muted");
  void submitTetrisScore();
}

function lockCurrentTetrisPiece() {
  mergeTetrisPiece(state.tetris.board, state.tetris.currentPiece);
  const cleared = clearTetrisLines(state.tetris.board);
  if (cleared > 0) {
    state.tetris.score += TETRIS_LINE_SCORES[cleared] * state.tetris.level;
    state.tetris.lines += cleared;
    state.tetris.level = 1 + Math.floor(state.tetris.lines / 10);
  }
  spawnNextTetrisPiece();
  updateTetrisHud();
}

function moveTetrisPiece(dx) {
  if (!state.tetris.currentPiece || collidesWithTetrisBoard(state.tetris.board, state.tetris.currentPiece, dx, 0)) {
    return false;
  }

  state.tetris.currentPiece.x += dx;
  drawTetrisBoard();
  return true;
}

function softDropTetrisPiece({ reward = true } = {}) {
  if (!state.tetris.currentPiece) {
    return false;
  }

  if (!collidesWithTetrisBoard(state.tetris.board, state.tetris.currentPiece, 0, 1)) {
    state.tetris.currentPiece.y += 1;
    if (reward) {
      state.tetris.score += 1;
      updateTetrisHud();
    }
    drawTetrisBoard();
    return true;
  }

  lockCurrentTetrisPiece();
  drawTetrisBoard();
  return false;
}

function hardDropTetrisPiece() {
  if (!state.tetris.currentPiece) {
    return;
  }

  let moved = 0;
  while (!collidesWithTetrisBoard(state.tetris.board, state.tetris.currentPiece, 0, 1)) {
    state.tetris.currentPiece.y += 1;
    moved += 1;
  }
  state.tetris.score += moved * 2;
  lockCurrentTetrisPiece();
  updateTetrisHud();
  drawTetrisBoard();
}

function rotateTetrisPiece() {
  if (!state.tetris.currentPiece) {
    return false;
  }

  const rotations = TETRIS_ROTATIONS[state.tetris.currentPiece.type];
  const nextRotation = (state.tetris.currentPiece.rotation + 1) % rotations.length;
  const kicks = [0, -1, 1, -2, 2];

  for (const kick of kicks) {
    if (!collidesWithTetrisBoard(state.tetris.board, state.tetris.currentPiece, kick, 0, nextRotation)) {
      state.tetris.currentPiece.rotation = nextRotation;
      state.tetris.currentPiece.x += kick;
      drawTetrisBoard();
      return true;
    }
  }

  return false;
}

function tetrisFrame(timestamp) {
  if (!state.tetris.running || state.tetris.paused || state.tetris.gameOver || !state.tetris.active) {
    state.tetris.raf = 0;
    return;
  }

  if (!state.tetris.lastFrameAt) {
    state.tetris.lastFrameAt = timestamp;
  }

  const delta = timestamp - state.tetris.lastFrameAt;
  state.tetris.lastFrameAt = timestamp;
  state.tetris.dropAccumulator += delta;

  const delay = getTetrisDropDelay(state.tetris.level);
  while (state.tetris.dropAccumulator >= delay && state.tetris.running && !state.tetris.paused) {
    softDropTetrisPiece({ reward: false });
    state.tetris.dropAccumulator -= delay;
  }

  drawTetrisBoard();
  state.tetris.raf = window.requestAnimationFrame(tetrisFrame);
}

async function startTetrisGame() {
  await ensureTetrisBootstrap();
  resetTetrisRunState();
  state.tetris.running = true;
  state.tetris.paused = false;
  state.tetris.gameOver = false;
  state.tetris.dropAccumulator = 0;
  state.tetris.lastFrameAt = 0;
  stopTetrisLoop();
  state.tetris.raf = window.requestAnimationFrame(tetrisFrame);
  updateTetrisHud();
  requestTetrisCanvasSync();
  drawTetrisBoard();
  setTetrisStatus("Game on. Clear lines and chase the arena best.", "muted");
  void syncTetrisMusicPlayback();
}

function toggleTetrisPause() {
  if (!state.tetris.running && !state.tetris.paused) {
    return;
  }

  state.tetris.paused = !state.tetris.paused;
  if (state.tetris.paused) {
    state.tetris.running = false;
    stopTetrisLoop();
    pauseTetrisMusic();
    setTetrisStatus("Paused. Press Resume to continue.", "muted");
  } else {
    state.tetris.running = true;
    state.tetris.lastFrameAt = 0;
    state.tetris.raf = window.requestAnimationFrame(tetrisFrame);
    void syncTetrisMusicPlayback();
    setTetrisStatus("Back in play. Keep stacking clean.", "muted");
  }
  updateTetrisHud();
  drawTetrisBoard();
}

function teardownTetrisGame() {
  state.tetris.active = false;
  state.tetris.running = false;
  state.tetris.paused = false;
  state.tetris.gameOver = false;
  stopTetrisLoop();
  pauseTetrisMusic();
}

function hexToInt(hex) {
  return Number.parseInt(hex.slice(1), 16);
}

function hash2D(x, y) {
  let value = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
  value = (value ^ (value >>> 13)) >>> 0;
  value = Math.imul(value, 1274126177) >>> 0;
  return (value ^ (value >>> 16)) >>> 0;
}

function getGeneratedColor(x, y) {
  return EMPTY_DOT_PALETTE[hash2D(x, y) % EMPTY_DOT_PALETTE.length];
}

function getDisplayColor(x, y, color = pixels[pixelIndex(x, y)]) {
  return color === EMPTY_COLOR ? getGeneratedColor(x, y) : color;
}

function markDirty(x, y) {
  if (!dirtyRegion.active) {
    dirtyRegion.active = true;
    dirtyRegion.minX = x;
    dirtyRegion.maxX = x;
    dirtyRegion.minY = y;
    dirtyRegion.maxY = y;
    return;
  }

  dirtyRegion.minX = Math.min(dirtyRegion.minX, x);
  dirtyRegion.maxX = Math.max(dirtyRegion.maxX, x);
  dirtyRegion.minY = Math.min(dirtyRegion.minY, y);
  dirtyRegion.maxY = Math.max(dirtyRegion.maxY, y);
}

function writeBoardPixel(x, y, color, dirty = true) {
  const index = pixelIndex(x, y);
  pixels[index] = color;

  const visibleColor = getDisplayColor(x, y, color);
  const offset = index * 4;
  boardBytes[offset] = (visibleColor >> 16) & 255;
  boardBytes[offset + 1] = (visibleColor >> 8) & 255;
  boardBytes[offset + 2] = visibleColor & 255;
  boardBytes[offset + 3] = 255;

  if (dirty) {
    markDirty(x, y);
  }
}

function flushBoardImage() {
  if (!dirtyRegion.active) {
    return;
  }

  boardImageCtx.putImageData(
    boardImageData,
    0,
    0,
    dirtyRegion.minX,
    dirtyRegion.minY,
    dirtyRegion.maxX - dirtyRegion.minX + 1,
    dirtyRegion.maxY - dirtyRegion.minY + 1,
  );
  dirtyRegion.active = false;
}

function rebuildBoardImage() {
  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    for (let x = 0; x < GRID_WIDTH; x += 1) {
      writeBoardPixel(x, y, pixels[pixelIndex(x, y)], false);
    }
  }

  boardImageCtx.putImageData(boardImageData, 0, 0);
}

function resetBoard() {
  pixels.fill(EMPTY_COLOR);
  lockedMask.fill(0);
  rebuildBoardImage();
}

function setPixelByIndex(index, color, { flush = true } = {}) {
  const point = indexToPoint(index);
  writeBoardPixel(point.x, point.y, color);
  if (flush) {
    flushBoardImage();
  }
}

function getPlacement(scale = state.camera.scale, x = state.camera.x, y = state.camera.y) {
  const boardWidth = GRID_WIDTH * scale;
  const boardHeight = GRID_HEIGHT * scale;
  const padX = boardWidth < state.viewportWidth ? (state.viewportWidth - boardWidth) / 2 : 0;
  const padY = boardHeight < state.viewportHeight ? (state.viewportHeight - boardHeight) / 2 : 0;
  const left = boardWidth < state.viewportWidth ? 0 : x;
  const top = boardHeight < state.viewportHeight ? 0 : y;

  return {
    scale,
    left,
    top,
    padX,
    padY,
    boardWidth,
    boardHeight,
  };
}

function clampCamera() {
  const visibleWidth = state.viewportWidth / state.camera.scale;
  const visibleHeight = state.viewportHeight / state.camera.scale;
  const maxX = Math.max(0, GRID_WIDTH - visibleWidth);
  const maxY = Math.max(0, GRID_HEIGHT - visibleHeight);

  state.camera.x = clamp(state.camera.x, 0, maxX);
  state.camera.y = clamp(state.camera.y, 0, maxY);
}

function fitBoard() {
  const widthScale = state.viewportWidth / GRID_WIDTH;
  const heightScale = state.viewportHeight / GRID_HEIGHT;
  state.camera.minScale = Math.max(0.24, Math.min(widthScale, heightScale));
  state.camera.scale = state.camera.minScale;
  state.camera.x = 0;
  state.camera.y = 0;
  updateZoomUI();
  render();
}

function screenToBoard(clientX, clientY, placement = getPlacement()) {
  const rect = canvas.getBoundingClientRect();
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const boardX = placement.left + (localX - placement.padX) / placement.scale;
  const boardY = placement.top + (localY - placement.padY) / placement.scale;

  if (boardX < 0 || boardX >= GRID_WIDTH || boardY < 0 || boardY >= GRID_HEIGHT) {
    return null;
  }

  return {
    x: Math.floor(boardX),
    y: Math.floor(boardY),
    fx: boardX,
    fy: boardY,
  };
}

function zoomTo(nextScale, clientX = null, clientY = null) {
  const rect = canvas.getBoundingClientRect();
  const focusX = clientX === null ? rect.left + state.viewportWidth / 2 : clientX;
  const focusY = clientY === null ? rect.top + state.viewportHeight / 2 : clientY;
  const screenX = focusX - rect.left;
  const screenY = focusY - rect.top;
  const beforePlacement = getPlacement();
  const beforePoint = screenToBoard(focusX, focusY, beforePlacement);

  state.camera.scale = clamp(nextScale, state.camera.minScale, MAX_SCALE);

  if (!beforePoint) {
    clampCamera();
    updateZoomUI();
    render();
    return;
  }

  const afterPlacement = getPlacement(state.camera.scale, state.camera.x, state.camera.y);
  if (afterPlacement.boardWidth > state.viewportWidth) {
    state.camera.x = beforePoint.fx - (screenX - afterPlacement.padX) / state.camera.scale;
  } else {
    state.camera.x = 0;
  }

  if (afterPlacement.boardHeight > state.viewportHeight) {
    state.camera.y = beforePoint.fy - (screenY - afterPlacement.padY) / state.camera.scale;
  } else {
    state.camera.y = 0;
  }

  clampCamera();
  updateZoomUI();
  render();
}

function scaleToSliderValue(scale) {
  const min = Math.log(state.camera.minScale);
  const max = Math.log(MAX_SCALE);
  return ((Math.log(scale) - min) / (max - min)) * 100;
}

function sliderValueToScale(value) {
  const min = Math.log(state.camera.minScale);
  const max = Math.log(MAX_SCALE);
  return Math.exp(min + ((max - min) * value) / 100);
}

function updateZoomUI() {
  zoomSlider.value = `${scaleToSliderValue(state.camera.scale)}`;
  zoomReadout.textContent = `${(state.camera.scale / state.camera.minScale).toFixed(1)}x`;
}

function getVisibleBounds(placement) {
  const visibleWidth = Math.min(GRID_WIDTH - placement.left, state.viewportWidth / placement.scale);
  const visibleHeight = Math.min(
    GRID_HEIGHT - placement.top,
    state.viewportHeight / placement.scale,
  );
  const startX = clamp(Math.floor(placement.left), 0, GRID_WIDTH - 1);
  const startY = clamp(Math.floor(placement.top), 0, GRID_HEIGHT - 1);
  const endX = clamp(Math.ceil(placement.left + visibleWidth) + 1, startX + 1, GRID_WIDTH);
  const endY = clamp(Math.ceil(placement.top + visibleHeight) + 1, startY + 1, GRID_HEIGHT);

  return { startX, startY, endX, endY };
}

function drawBoardImage(placement, bounds) {
  const srcWidth = bounds.endX - bounds.startX;
  const srcHeight = bounds.endY - bounds.startY;
  const destX = placement.padX + (bounds.startX - placement.left) * placement.scale;
  const destY = placement.padY + (bounds.startY - placement.top) * placement.scale;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    boardImageCanvas,
    bounds.startX,
    bounds.startY,
    srcWidth,
    srcHeight,
    destX,
    destY,
    srcWidth * placement.scale,
    srcHeight * placement.scale,
  );
}

function renderDetailedDots(placement, bounds) {
  const radius = clamp(placement.scale * 0.28, 1.5, placement.scale * 0.34);

  for (let y = bounds.startY; y < bounds.endY; y += 1) {
    for (let x = bounds.startX; x < bounds.endX; x += 1) {
      const drawX = placement.padX + (x - placement.left) * placement.scale + placement.scale / 2;
      const drawY = placement.padY + (y - placement.top) * placement.scale + placement.scale / 2;
      ctx.fillStyle = intToHex(getDisplayColor(x, y));
      ctx.beginPath();
      ctx.arc(drawX, drawY, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function renderGrid(placement, bounds) {
  if (placement.scale < GRID_MODE_SCALE) {
    return;
  }

  ctx.beginPath();
  const maxColumns = Math.min(bounds.endX - bounds.startX, 220);
  const maxRows = Math.min(bounds.endY - bounds.startY, 220);

  for (let x = bounds.startX; x <= bounds.startX + maxColumns; x += 1) {
    const screenX = placement.padX + (x - placement.left) * placement.scale;
    ctx.moveTo(Math.round(screenX) + 0.5, placement.padY);
    ctx.lineTo(Math.round(screenX) + 0.5, placement.padY + GRID_HEIGHT * placement.scale);
  }

  for (let y = bounds.startY; y <= bounds.startY + maxRows; y += 1) {
    const screenY = placement.padY + (y - placement.top) * placement.scale;
    ctx.moveTo(placement.padX, Math.round(screenY) + 0.5);
    ctx.lineTo(placement.padX + GRID_WIDTH * placement.scale, Math.round(screenY) + 0.5);
  }

  ctx.strokeStyle = "rgba(18, 18, 18, 0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

function renderCellOverlay(placement, cell, fillStyle, strokeStyle) {
  if (!cell) {
    return;
  }

  const x = placement.padX + (cell.x - placement.left) * placement.scale;
  const y = placement.padY + (cell.y - placement.top) * placement.scale;
  const size = placement.scale;

  if (x + size < 0 || y + size < 0 || x > state.viewportWidth || y > state.viewportHeight) {
    return;
  }

  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fillRect(x, y, size, size);
  }

  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = Math.max(1.5, placement.scale * 0.08);
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
}

function computeVisibleTileKeys(bounds) {
  const startTileX = clamp(Math.floor(bounds.startX / TILE_SIZE), 0, TILES_X - 1);
  const endTileX = clamp(Math.floor((bounds.endX - 1) / TILE_SIZE), 0, TILES_X - 1);
  const startTileY = clamp(Math.floor(bounds.startY / TILE_SIZE), 0, TILES_Y - 1);
  const endTileY = clamp(Math.floor((bounds.endY - 1) / TILE_SIZE), 0, TILES_Y - 1);
  const keys = [];

  for (let tileY = startTileY; tileY <= endTileY; tileY += 1) {
    for (let tileX = startTileX; tileX <= endTileX; tileX += 1) {
      keys.push(tileKey(tileX, tileY));
    }
  }

  return keys;
}

function queueSubscriptionRefresh(bounds) {
  const tileKeys = computeVisibleTileKeys(bounds);
  const signature = tileKeys.join("|");
  if (signature === state.subscriptionSignature) {
    return;
  }

  state.subscriptionSignature = signature;
  state.desiredTileKeys = new Set(tileKeys);

  window.clearTimeout(state.subscriptionTimer);
  state.subscriptionTimer = window.setTimeout(() => {
    refreshTileSubscriptions();
  }, 40);
}

function setSelectedColor(nextColor, { rerender = true } = {}) {
  state.lastColor = String(nextColor).toLowerCase();

  if (colorInput.value !== state.lastColor) {
    colorInput.value = state.lastColor;
  }

  if (challengeColorInput.value !== state.lastColor) {
    challengeColorInput.value = state.lastColor;
  }

  updateChallengeColor();

  if (rerender) {
    render();
  }
}

function updateChallengeColor() {
  challengeColorSwatch.style.background = state.lastColor;
  challengeColorValue.textContent = state.lastColor;
  challengeColorPillSwatch.style.background = state.lastColor;
  challengeColorPillValue.textContent = state.lastColor;
}

function setChallengeStatus(message, tone = "muted") {
  challengeStatus.textContent = message;
  challengeStatus.classList.toggle("is-error", tone === "error");
  challengeStatus.classList.toggle("is-success", tone === "success");
}

function showLockedPixelMessage(cell, lockedInfo = null) {
  state.challenge.open = true;
  state.challenge.loading = false;
  state.challenge.submitting = false;
  state.challenge.sessionId = null;
  state.challenge.cell = { ...cell, index: pixelIndex(cell.x, cell.y) };
  state.challenge.mode = "text";
  state.challenge.lockedInfo = {
    ...createDefaultLockedInfo(),
    ...(lockedInfo || {}),
  };
  state.challenge.prompt = state.challenge.lockedInfo.detail;
  clearChallengeAudio();
  state.challenge.expiresAt = 0;
  state.challenge.retryAvailable = false;
  state.challenge.locked = true;
  challengeAnswer.value = "";
  state.challenge.backdropArmedAt = performance.now() + CHALLENGE_BACKDROP_ARM_DELAY_MS;
  state.selectedCell = { x: cell.x, y: cell.y };
  state.tetris.active = isTetrisLockedInfo(state.challenge.lockedInfo);
  refreshChallengePanel();
  challengePanel.scrollTop = 0;
  if (state.tetris.active) {
    state.tetris.personalBest = readTetrisPersonalBest();
    updateTetrisHud();
    drawTetrisBoard();
    setTetrisStatus("Hidden arcade unlocked. Start a round and chase the arena best.", "muted");
    void ensureTetrisBootstrap();
    if (state.tetris.musicEnabled) {
      void loadTetrisMusic();
    }
  } else {
    setChallengeStatus(
      state.challenge.lockedInfo.kind === "blog_link"
        ? "Locked logo pixel. This one opens a blog post instead of accepting paint."
        : "Reserved area. These coordinates cannot be painted.",
      "error",
    );
  }
  render();
}

function closeChallengePanel() {
  teardownTetrisGame();
  state.challenge.open = false;
  state.challenge.loading = false;
  state.challenge.submitting = false;
  state.challenge.sessionId = null;
  state.challenge.cell = null;
  state.challenge.mode = "text";
  state.challenge.prompt = "";
  clearChallengeAudio();
  state.challenge.expiresAt = 0;
  state.challenge.retryAvailable = false;
  state.challenge.locked = false;
  state.challenge.lockedInfo = null;
  state.challenge.backdropArmedAt = 0;
  challengeAnswer.value = "";
  challengePanel.scrollTop = 0;
  refreshChallengePanel();
}

function refreshChallengePanel() {
  challengeModal.classList.toggle("is-active", state.challenge.open);
  challengeModal.setAttribute("aria-hidden", String(!state.challenge.open));
  document.body.classList.toggle("challenge-open", state.challenge.open);
  challengePanel.classList.toggle("is-game-mode", state.tetris.active);
  challengeStatus.classList.toggle("challenge-status-hidden", state.tetris.active);
  updateChallengeColor();

  if (!state.challenge.open) {
    challengeTitle.textContent = "Tap a pixel to begin";
    challengeCoordinates.textContent = "-";
    challengePrompt.textContent =
      "Tap or click any pixel to request a challenge. Human sessions mix text prompts with occasional voice prompts, and a correct answer unlocks the color update.";
    challengePrompt.classList.remove("is-hidden");
    challengeLockedShell.classList.add("is-hidden");
    challengeLockedBadge.textContent = "Hackathon Banner";
    challengeLockedBadge.classList.remove("challenge-locked-badge-hidden");
    challengeLockedPreview.classList.add("challenge-locked-preview-hidden");
    challengeLockedPreview.removeAttribute("href");
    challengeLockedPreviewSite.textContent = "Blog Preview";
    challengeLockedPreviewTitle.textContent = "Post title";
    challengeLockedPreviewExcerpt.textContent = "Preview text";
    challengeLockedPreviewImage.classList.add("challenge-locked-preview-image-hidden");
    challengeLockedPreviewImage.removeAttribute("src");
    challengeLockedPreviewImage.alt = "";
    challengeAudioShell.classList.add("is-hidden");
    challengeGameShell.classList.add("is-hidden");
    challengeMeta.classList.remove("is-hidden");
    challengeAudioButton.textContent = "Play Voice Prompt";
    challengeRetry.classList.add("challenge-retry-hidden");
    challengeRetry.disabled = false;
    challengeForm.classList.remove("challenge-form-hidden");
    challengeAnswer.disabled = false;
    challengeColorInput.disabled = false;
    setChallengeStatus(
      "The board stays live while you solve. If another user paints the same pixel first, you can request a fresh challenge and try again.",
      "muted",
    );
    challengeSubmit.disabled = true;
    challengeClose.disabled = false;
    challengeBackdrop.disabled = false;
    requestTetrisCanvasSync();
    return;
  }

  const cell = state.challenge.cell;
  if (state.challenge.locked) {
    const lockedInfo = state.challenge.lockedInfo || createDefaultLockedInfo();
    challengeTitle.textContent = lockedInfo.title || "Reserved Pixel";
    challengeCoordinates.textContent = cell ? `${cell.x}, ${cell.y}` : "-";
    challengePrompt.textContent = lockedInfo.detail || state.challenge.prompt;
    challengePrompt.classList.toggle("is-hidden", isTetrisLockedInfo(lockedInfo));
    if (isTetrisLockedInfo(lockedInfo)) {
      challengeLockedShell.classList.add("is-hidden");
      challengeGameShell.classList.remove("is-hidden");
      challengeMeta.classList.add("is-hidden");
      challengeLockedPreview.classList.add("challenge-locked-preview-hidden");
      challengeLockedPreview.removeAttribute("href");
      challengeLockedPreviewImage.classList.add("challenge-locked-preview-image-hidden");
      challengeLockedPreviewImage.removeAttribute("src");
      challengeLockedPreviewImage.alt = "";
      challengeAudioShell.classList.add("is-hidden");
      challengeAudioButton.textContent = "Play Voice Prompt";
      challengeRetry.classList.add("challenge-retry-hidden");
      challengeRetry.disabled = true;
      challengeForm.classList.add("challenge-form-hidden");
      challengeAnswer.disabled = true;
      challengeColorInput.disabled = true;
      challengeSubmit.disabled = true;
      challengeClose.disabled = false;
      challengeBackdrop.disabled = false;
      updateTetrisHud();
      requestTetrisCanvasSync();
      drawTetrisBoard();
    } else {
      challengeGameShell.classList.add("is-hidden");
      challengeMeta.classList.remove("is-hidden");
      challengeLockedShell.classList.remove("is-hidden");
      challengeLockedBadge.textContent = lockedInfo.badge || "Hackathon Banner";
      challengeLockedBadge.classList.toggle(
        "challenge-locked-badge-hidden",
        lockedInfo.kind === "blog_link",
      );
      const preview = createLockedPreviewModel(lockedInfo);
      if (preview?.href) {
        challengeLockedPreview.href = preview.href;
        challengeLockedPreviewSite.textContent = preview.site || "Blog Preview";
        challengeLockedPreviewTitle.textContent = preview.title || lockedInfo.title || "Open post";
        challengeLockedPreviewExcerpt.textContent = preview.excerpt || lockedInfo.detail || "";
        if (preview.imageUrl) {
          challengeLockedPreviewImage.src = preview.imageUrl;
          challengeLockedPreviewImage.alt = preview.title || "Blog post preview image";
          challengeLockedPreviewImage.classList.remove("challenge-locked-preview-image-hidden");
        } else {
          challengeLockedPreviewImage.classList.add("challenge-locked-preview-image-hidden");
          challengeLockedPreviewImage.removeAttribute("src");
          challengeLockedPreviewImage.alt = "";
        }
        challengeLockedPreview.classList.remove("challenge-locked-preview-hidden");
      } else {
        challengeLockedPreview.classList.add("challenge-locked-preview-hidden");
        challengeLockedPreview.removeAttribute("href");
        challengeLockedPreviewImage.classList.add("challenge-locked-preview-image-hidden");
        challengeLockedPreviewImage.removeAttribute("src");
        challengeLockedPreviewImage.alt = "";
      }
      challengeAudioShell.classList.add("is-hidden");
      challengeAudioButton.textContent = "Play Voice Prompt";
      challengeRetry.classList.add("challenge-retry-hidden");
      challengeRetry.disabled = true;
      challengeForm.classList.add("challenge-form-hidden");
      challengeAnswer.disabled = true;
      challengeColorInput.disabled = true;
      challengeSubmit.disabled = true;
      challengeClose.disabled = false;
      challengeBackdrop.disabled = false;
    }
    return;
  }

  challengeTitle.textContent = state.challenge.loading
    ? "Requesting challenge"
    : state.challenge.submitting
      ? "Submitting answer"
      : state.challenge.mode === "voice"
        ? "Listen and paint"
        : "Solve to paint";
  challengeCoordinates.textContent = cell ? `${cell.x}, ${cell.y}` : "-";
  challengePrompt.textContent = state.challenge.prompt || "Loading challenge…";
  challengePrompt.classList.remove("is-hidden");
  challengeLockedShell.classList.add("is-hidden");
  challengeGameShell.classList.add("is-hidden");
  challengeMeta.classList.remove("is-hidden");
  challengeLockedBadge.classList.remove("challenge-locked-badge-hidden");
  challengeLockedPreview.classList.add("challenge-locked-preview-hidden");
  challengeLockedPreview.removeAttribute("href");
  challengeLockedPreviewImage.classList.add("challenge-locked-preview-image-hidden");
  challengeLockedPreviewImage.removeAttribute("src");
  challengeLockedPreviewImage.alt = "";
  challengeAudioShell.classList.toggle(
    "is-hidden",
    state.challenge.mode !== "voice" || !state.challenge.audioUrl,
  );
  challengeAudioButton.textContent = state.challenge.audioUrl
    ? "Replay Voice Prompt"
    : "Play Voice Prompt";
  challengeAudioButton.disabled =
    state.challenge.loading || state.challenge.submitting || !state.challenge.audioUrl;
  challengeRetry.classList.toggle(
    "challenge-retry-hidden",
    !state.challenge.retryAvailable,
  );
  challengeRetry.disabled =
    state.challenge.loading || state.challenge.submitting || !state.challenge.cell;
  challengeForm.classList.remove("challenge-form-hidden");
  challengeAnswer.disabled = state.challenge.loading || state.challenge.submitting;
  challengeColorInput.disabled = state.challenge.loading || state.challenge.submitting;
  challengeSubmit.disabled =
    state.challenge.loading ||
    state.challenge.submitting ||
    !state.challenge.sessionId ||
    !challengeAnswer.value.trim();
  challengeClose.disabled = state.challenge.submitting;
  challengeBackdrop.disabled = state.challenge.submitting;
}

function beginPointerPan(pointerId, clientX, clientY) {
  state.pointer.down = true;
  state.pointer.moved = false;
  state.pointer.id = pointerId;
  state.pointer.startClientX = clientX;
  state.pointer.startClientY = clientY;
  state.pointer.startCameraX = state.camera.x;
  state.pointer.startCameraY = state.camera.y;
}

function resetPointerState() {
  state.pointer.down = false;
  state.pointer.moved = false;
  state.pointer.id = null;
  canvas.classList.remove("is-dragging");
}

function updateTouchPoint(event) {
  if (event.pointerType !== "touch") {
    return;
  }

  state.touch.points.set(event.pointerId, {
    clientX: event.clientX,
    clientY: event.clientY,
  });
}

function removeTouchPoint(event) {
  if (event.pointerType !== "touch") {
    return;
  }

  state.touch.points.delete(event.pointerId);
}

function getTouchPoints() {
  return Array.from(state.touch.points.entries());
}

function beginPinchGesture() {
  const touchPoints = getTouchPoints();
  if (touchPoints.length < 2) {
    return false;
  }

  const [, first] = touchPoints[0];
  const [, second] = touchPoints[1];
  state.touch.pinching = true;
  state.touch.startDistance = Math.max(
    8,
    Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
  );
  state.touch.startScale = state.camera.scale;
  resetPointerState();
  return true;
}

function updatePinchGesture() {
  const touchPoints = getTouchPoints();
  if (touchPoints.length < 2) {
    state.touch.pinching = false;
    return false;
  }

  if (!state.touch.pinching && !beginPinchGesture()) {
    return false;
  }

  const [, first] = touchPoints[0];
  const [, second] = touchPoints[1];
  const distance = Math.max(
    8,
    Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
  );
  const centerX = (first.clientX + second.clientX) / 2;
  const centerY = (first.clientY + second.clientY) / 2;
  const nextScale = state.touch.startScale * (distance / state.touch.startDistance);
  zoomTo(nextScale, centerX, centerY);
  return true;
}

function render() {
  const placement = getPlacement();
  const bounds = getVisibleBounds(placement);
  const detailMode = placement.scale >= DETAIL_MODE_SCALE;

  flushBoardImage();

  ctx.save();
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.clearRect(0, 0, state.viewportWidth, state.viewportHeight);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, state.viewportWidth, state.viewportHeight);

  if (detailMode) {
    renderDetailedDots(placement, bounds);
  } else {
    drawBoardImage(placement, bounds);
  }

  renderGrid(placement, bounds);

  if (state.hoverCell) {
    renderCellOverlay(
      placement,
      state.hoverCell,
      `${state.lastColor}20`,
      "rgba(22, 22, 22, 0.25)",
    );
  }

  if (state.selectedCell) {
    renderCellOverlay(placement, state.selectedCell, null, "rgba(22, 22, 22, 0.76)");
  }

  ctx.restore();
  queueSubscriptionRefresh(bounds);
}

function resizeCanvas() {
  const bounds = stage.getBoundingClientRect();
  const previousScale = state.camera.scale;
  const previousCenterX =
    state.camera.x + state.viewportWidth / Math.max(state.camera.scale, 0.0001) / 2;
  const previousCenterY =
    state.camera.y + state.viewportHeight / Math.max(state.camera.scale, 0.0001) / 2;

  state.viewportWidth = Math.max(1, Math.round(bounds.width));
  state.viewportHeight = Math.max(1, Math.round(bounds.height));
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(state.viewportWidth * state.dpr);
  canvas.height = Math.round(state.viewportHeight * state.dpr);
  canvas.style.width = `${state.viewportWidth}px`;
  canvas.style.height = `${state.viewportHeight}px`;

  if (!state.initialized) {
    fitBoard();
    state.initialized = true;
    return;
  }

  const widthScale = state.viewportWidth / GRID_WIDTH;
  const heightScale = state.viewportHeight / GRID_HEIGHT;
  state.camera.minScale = Math.max(0.24, Math.min(widthScale, heightScale));
  state.camera.scale = clamp(previousScale, state.camera.minScale, MAX_SCALE);
  state.camera.x = previousCenterX - state.viewportWidth / state.camera.scale / 2;
  state.camera.y = previousCenterY - state.viewportHeight / state.camera.scale / 2;
  clampCamera();
  updateZoomUI();
  requestTetrisCanvasSync();
  render();
}

function applyUpdates(updates) {
  if (!Array.isArray(updates) || updates.length === 0) {
    return;
  }

  for (const update of updates) {
    if (!update || !Number.isInteger(update.index) || !Number.isInteger(update.color)) {
      continue;
    }

    setPixelByIndex(update.index, update.color, { flush: false });

    if (typeof update.tileKey === "string" && Number.isInteger(update.tileVersion)) {
      state.tileVersions.set(update.tileKey, update.tileVersion);
    }
  }

  flushBoardImage();
  render();
}

function flushQueuedUpdates() {
  state.updateFlushRaf = 0;
  if (state.pendingUpdates.length === 0) {
    return;
  }

  const updates = state.pendingUpdates.splice(0, state.pendingUpdates.length);
  applyUpdates(updates);
}

function queueUpdates(updates) {
  if (!Array.isArray(updates) || updates.length === 0) {
    return;
  }

  state.pendingUpdates.push(...updates);
  if (!state.updateFlushRaf) {
    state.updateFlushRaf = window.requestAnimationFrame(flushQueuedUpdates);
  }
}

async function loadSnapshot() {
  const response = await fetch(SNAPSHOT_PATH, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Snapshot request failed with ${response.status}.`);
  }

  const snapshot = await response.json();
  resetBoard();

  if (Array.isArray(snapshot.lockedPixels)) {
    for (const entry of snapshot.lockedPixels) {
      if (!Array.isArray(entry) || entry.length !== 2) {
        continue;
      }

      const [index, color] = entry;
      if (Number.isInteger(index) && Number.isInteger(color)) {
        lockedMask[index] = 1;
        setPixelByIndex(index, color, { flush: false });
      }
    }
  }

  if (Array.isArray(snapshot.pixels)) {
    for (const entry of snapshot.pixels) {
      if (!Array.isArray(entry) || entry.length !== 2) {
        continue;
      }

      const [index, color] = entry;
      if (Number.isInteger(index) && Number.isInteger(color) && !isLockedIndex(index)) {
        setPixelByIndex(index, color, { flush: false });
      }
    }
  }

  state.tileVersions = new Map(Object.entries(snapshot.tileVersions || {}));
  flushBoardImage();
  render();
}

function getLiveSocketUrl(tileKeyValue) {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(`${protocol}//${window.location.host}/api/tiles/${tileKeyValue}/live`);
  url.searchParams.set("since", String(state.tileVersions.get(tileKeyValue) ?? 0));
  url.searchParams.set("clientId", state.clientId);
  return url;
}

function disconnectTileSocket(tileKeyValue, intentional = true) {
  const stream = state.tileStreams.get(tileKeyValue);
  if (!stream) {
    return;
  }

  stream.intentionalClose = intentional;
  if (stream.timer) {
    window.clearTimeout(stream.timer);
  }
  if (stream.socket) {
    stream.socket.close();
  }
  state.tileStreams.delete(tileKeyValue);
}

function scheduleTileReconnect(tileKeyValue) {
  const stream = state.tileStreams.get(tileKeyValue);
  if (!stream || stream.intentionalClose || !state.desiredTileKeys.has(tileKeyValue)) {
    return;
  }

  if (stream.timer) {
    window.clearTimeout(stream.timer);
  }

  stream.timer = window.setTimeout(() => {
    connectTileSocket(tileKeyValue, Math.min(stream.reconnectDelay * 1.6, 5000));
  }, stream.reconnectDelay);
}

function handleTileMessage(tileKeyValue, event) {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch {
    return;
  }

  if (message.type === "hello") {
    if (Number.isInteger(message.tileVersion)) {
      state.tileVersions.set(tileKeyValue, message.tileVersion);
    }
    return;
  }

  if (message.type === "sync") {
    queueUpdates(message.updates);
    if (Number.isInteger(message.tileVersion)) {
      state.tileVersions.set(tileKeyValue, message.tileVersion);
    }
    return;
  }

  if (message.type === "update") {
    queueUpdates([message]);
    return;
  }

  if (message.type === "resync") {
    void loadSnapshot().catch((error) => {
      console.warn("Unable to reload board snapshot.", error);
    });
  }
}

function connectTileSocket(tileKeyValue, reconnectDelay = 600) {
  const existing = state.tileStreams.get(tileKeyValue);
  if (existing?.socket && existing.socket.readyState <= WebSocket.OPEN) {
    return;
  }

  const stream = {
    socket: null,
    reconnectDelay,
    timer: 0,
    intentionalClose: false,
  };
  state.tileStreams.set(tileKeyValue, stream);

  const socket = new WebSocket(getLiveSocketUrl(tileKeyValue));
  stream.socket = socket;

  socket.addEventListener("open", () => {
    stream.reconnectDelay = 600;
  });

  socket.addEventListener("message", (event) => {
    handleTileMessage(tileKeyValue, event);
  });

  socket.addEventListener("close", () => {
    if (stream.intentionalClose) {
      return;
    }
    scheduleTileReconnect(tileKeyValue);
  });

  socket.addEventListener("error", () => {
    socket.close();
  });
}

function refreshTileSubscriptions() {
  for (const key of state.tileStreams.keys()) {
    if (!state.desiredTileKeys.has(key)) {
      disconnectTileSocket(key, true);
    }
  }

  for (const key of state.desiredTileKeys) {
    if (!state.tileStreams.has(key)) {
      connectTileSocket(key);
    }
  }
}

function challengeUrlForCell(cell) {
  return `/api/human/pixels/${cell.x}/${cell.y}/challenge`;
}

function paintUrlForCell(cell) {
  return `/api/human/pixels/${cell.x}/${cell.y}/paint`;
}

function clearChallengeAudio() {
  challengeAudio.pause();
  challengeAudio.removeAttribute("src");
  challengeAudio.load();
  state.challenge.audioUrl = null;
}

async function playChallengeAudio({ restart = true } = {}) {
  if (!state.challenge.audioUrl) {
    return;
  }

  if (challengeAudio.src !== new URL(state.challenge.audioUrl, window.location.origin).href) {
    challengeAudio.src = state.challenge.audioUrl;
    challengeAudio.load();
  }

  if (restart) {
    challengeAudio.currentTime = 0;
  }

  try {
    await challengeAudio.play();
    challengeAudioButton.textContent = "Replay Voice Prompt";
  } catch (error) {
    challengeAudioButton.textContent = "Play Voice Prompt";
    console.warn("Unable to autoplay challenge audio.", error);
  }
}

async function requestChallenge(cell) {
  state.challenge.open = true;
  state.challenge.loading = true;
  state.challenge.submitting = false;
  state.challenge.sessionId = null;
  state.challenge.cell = { ...cell, index: pixelIndex(cell.x, cell.y) };
  state.challenge.mode = "text";
  state.challenge.prompt = "Requesting challenge…";
  clearChallengeAudio();
  state.challenge.expiresAt = 0;
  state.challenge.retryAvailable = false;
  state.challenge.locked = false;
  state.challenge.lockedInfo = null;
  state.challenge.backdropArmedAt = performance.now() + CHALLENGE_BACKDROP_ARM_DELAY_MS;
  challengeAnswer.value = "";
  state.selectedCell = { x: cell.x, y: cell.y };
  refreshChallengePanel();
  challengePanel.scrollTop = 0;
  render();

  try {
    const response = await fetch(challengeUrlForCell(cell), {
      method: "GET",
      cache: "no-store",
    });
    const payload = await response.json();

    if (!response.ok) {
      if (payload?.error === "pixel_locked") {
        showLockedPixelMessage(cell, payload.lockedInfo);
        return;
      }
      throw new Error(payload.message || `Challenge request failed with ${response.status}.`);
    }

    state.challenge.loading = false;
    state.challenge.sessionId = payload.sessionId;
    state.challenge.mode = payload.mode || "text";
    state.challenge.prompt = payload.prompt;
    state.challenge.audioUrl = payload.audioUrl || null;
    state.challenge.expiresAt = payload.expiresAt;
    state.challenge.retryAvailable = false;
    state.challenge.locked = false;
    refreshChallengePanel();
    challengePanel.scrollTop = 0;
    setChallengeStatus(
      `Session ready. Expires at ${new Date(payload.expiresAt).toLocaleTimeString()}.`,
      "muted",
    );
    if (state.challenge.mode === "voice" && state.challenge.audioUrl) {
      void playChallengeAudio();
    }
    if (!isCompactViewport()) {
      challengeAnswer.focus({ preventScroll: true });
    }
  } catch (error) {
    state.challenge.loading = false;
    state.challenge.mode = "text";
    state.challenge.prompt = "Unable to load a challenge for that pixel right now.";
    state.challenge.retryAvailable = Boolean(state.challenge.cell);
    state.challenge.locked = false;
    refreshChallengePanel();
    challengePanel.scrollTop = 0;
    setChallengeStatus(
      error instanceof Error ? error.message : "Unable to load a challenge right now.",
      "error",
    );
  }
}

async function submitChallengeAnswer() {
  if (
    state.challenge.locked ||
    !state.challenge.sessionId ||
    !state.challenge.cell ||
    !challengeAnswer.value.trim()
  ) {
    return;
  }

  state.challenge.submitting = true;
  refreshChallengePanel();
  setChallengeStatus("Checking answer and updating the board…", "muted");

  try {
    const response = await fetch(paintUrlForCell(state.challenge.cell), {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sessionId: state.challenge.sessionId,
        solution: challengeAnswer.value,
        color: state.lastColor,
      }),
    });

    const payload = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(payload.message || `Paint request failed with ${response.status}.`), {
        code: payload.error,
        lockedInfo: payload.lockedInfo || null,
      });
    }

    if (payload.update) {
      queueUpdates([payload.update]);
    }
    setChallengeStatus("Correct. Pixel updated successfully.", "success");
    state.selectedCell = { x: state.challenge.cell.x, y: state.challenge.cell.y };
    window.setTimeout(() => {
      closeChallengePanel();
      render();
    }, 320);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to submit the challenge.";
    const code = error && typeof error === "object" ? error.code : null;
    if (code === "pixel_locked" && state.challenge.cell) {
      showLockedPixelMessage(
        state.challenge.cell,
        error && typeof error === "object" ? error.lockedInfo : null,
      );
      return;
    }
    setChallengeStatus(message, "error");

    if (
      code === "incorrect_solution" ||
      code === "session_used" ||
      code === "session_expired" ||
      code === "session_not_found"
    ) {
      state.challenge.submitting = false;
      state.challenge.sessionId = null;
      state.challenge.retryAvailable = true;
      challengeAnswer.select();
      refreshChallengePanel();
      if (code === "incorrect_solution") {
        setChallengeStatus(
          "Incorrect answer. Tap Try Again to get a fresh challenge for this pixel.",
          "error",
        );
      } else {
        setChallengeStatus(
          "This challenge is no longer valid. Tap Try Again to request a fresh one.",
          "error",
        );
      }
      return;
    }
  }

  state.challenge.submitting = false;
  refreshChallengePanel();
}

function handleTetrisInput(action) {
  if (!state.tetris.active) {
    return;
  }

  if (action === "start") {
    void startTetrisGame();
    return;
  }

  if (action === "pause") {
    toggleTetrisPause();
    return;
  }

  if (action === "sound") {
    state.tetris.musicEnabled = !state.tetris.musicEnabled;
    updateTetrisHud();
    if (state.tetris.musicEnabled) {
      void syncTetrisMusicPlayback();
    } else {
      pauseTetrisMusic();
    }
    return;
  }

  if (!state.tetris.running || state.tetris.paused || state.tetris.gameOver) {
    return;
  }

  if (action === "left") {
    moveTetrisPiece(-1);
  } else if (action === "right") {
    moveTetrisPiece(1);
  } else if (action === "rotate") {
    rotateTetrisPiece();
  } else if (action === "down") {
    softDropTetrisPiece();
  } else if (action === "drop") {
    hardDropTetrisPiece();
  }
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "touch" && event.button !== 0) {
    return;
  }

  updateTouchPoint(event);
  if (event.pointerType === "touch" && state.touch.points.size >= 2) {
    beginPinchGesture();
    canvas.setPointerCapture(event.pointerId);
    return;
  }

  beginPointerPan(event.pointerId, event.clientX, event.clientY);
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  updateTouchPoint(event);
  state.hoverCell = event.pointerType === "mouse" ? screenToBoard(event.clientX, event.clientY) : null;

  if (state.touch.points.size >= 2) {
    updatePinchGesture();
    return;
  }

  if (!state.pointer.down || state.pointer.id !== event.pointerId) {
    render();
    return;
  }

  const dx = event.clientX - state.pointer.startClientX;
  const dy = event.clientY - state.pointer.startClientY;

  if (Math.hypot(dx, dy) > 4) {
    state.pointer.moved = true;
    canvas.classList.add("is-dragging");
    state.camera.x = state.pointer.startCameraX - dx / state.camera.scale;
    state.camera.y = state.pointer.startCameraY - dy / state.camera.scale;
    clampCamera();
    render();
  }
});

canvas.addEventListener("pointerleave", () => {
  state.hoverCell = null;
  if (!state.pointer.down) {
    render();
  }
});

function endPointerInteraction(event) {
  removeTouchPoint(event);

  if (state.touch.pinching) {
    if (state.touch.points.size >= 2) {
      updatePinchGesture();
      return;
    }

    state.touch.pinching = false;
    if (state.touch.points.size === 1) {
      const [[pointerId, point]] = getTouchPoints();
      beginPointerPan(pointerId, point.clientX, point.clientY);
    } else {
      resetPointerState();
    }
    render();
    return;
  }

  if (!state.pointer.down || state.pointer.id !== event.pointerId) {
    return;
  }

  if (!state.pointer.moved) {
    const cell = screenToBoard(event.clientX, event.clientY);
    if (cell) {
      void requestChallenge(cell);
    }
  }

  resetPointerState();
}

canvas.addEventListener("pointerup", endPointerInteraction);
canvas.addEventListener("pointercancel", endPointerInteraction);

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const nextScale = state.camera.scale * Math.exp(-event.deltaY * 0.0015);
    zoomTo(nextScale, event.clientX, event.clientY);
  },
  { passive: false },
);

canvas.addEventListener("dblclick", () => {
  fitBoard();
});

colorInput.addEventListener("input", () => {
  setSelectedColor(colorInput.value);
});

challengeColorInput.addEventListener("input", () => {
  setSelectedColor(challengeColorInput.value);
});

zoomSlider.addEventListener("input", () => {
  zoomTo(sliderValueToScale(Number(zoomSlider.value)));
});

zoomOutButton.addEventListener("click", () => {
  zoomTo(state.camera.scale * 0.84);
});

zoomInButton.addEventListener("click", () => {
  zoomTo(state.camera.scale * 1.2);
});

challengeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void submitChallengeAnswer();
});

challengeAnswer.addEventListener("input", () => {
  refreshChallengePanel();
});

challengeRetry.addEventListener("click", () => {
  if (state.challenge.cell) {
    void requestChallenge(state.challenge.cell);
  }
});

challengeAudioButton.addEventListener("click", () => {
  void playChallengeAudio();
});

challengeAudio.addEventListener("ended", () => {
  challengeAudioButton.textContent = "Replay Voice Prompt";
});

tetrisStartButton.addEventListener("click", () => {
  handleTetrisInput("start");
});

tetrisPauseButton.addEventListener("click", () => {
  handleTetrisInput("pause");
});

tetrisSoundButton.addEventListener("click", () => {
  handleTetrisInput("sound");
});

tetrisLeftButton.addEventListener("click", () => {
  handleTetrisInput("left");
});

tetrisRotateButton.addEventListener("click", () => {
  handleTetrisInput("rotate");
});

tetrisRightButton.addEventListener("click", () => {
  handleTetrisInput("right");
});

tetrisDownButton.addEventListener("click", () => {
  handleTetrisInput("down");
});

tetrisDropButton.addEventListener("click", () => {
  handleTetrisInput("drop");
});

tetrisCanvas.addEventListener("pointerdown", handleTetrisCanvasPointerDown, { passive: false });
tetrisCanvas.addEventListener("pointermove", handleTetrisCanvasPointerMove, { passive: false });
tetrisCanvas.addEventListener("pointerup", handleTetrisCanvasPointerUp, { passive: false });
tetrisCanvas.addEventListener("pointercancel", handleTetrisCanvasPointerUp, { passive: false });

challengeClose.addEventListener("click", () => {
  closeChallengePanel();
});

challengeBackdrop.addEventListener("click", () => {
  if (performance.now() < state.challenge.backdropArmedAt) {
    return;
  }
  if (!state.challenge.submitting) {
    closeChallengePanel();
  }
});

document.addEventListener("keydown", (event) => {
  if (state.tetris.active) {
    if (event.key === "Escape") {
      closeChallengePanel();
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      handleTetrisInput("left");
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      handleTetrisInput("right");
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      handleTetrisInput("down");
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      handleTetrisInput("rotate");
      return;
    }
    if (event.key === " " || event.code === "Space") {
      event.preventDefault();
      handleTetrisInput("drop");
      return;
    }
    if (event.key.toLowerCase() === "p") {
      event.preventDefault();
      handleTetrisInput("pause");
      return;
    }
  }

  if (event.key === "Escape") {
    closeChallengePanel();
  } else if (event.key === "0") {
    fitBoard();
  } else if (event.key === "+" || event.key === "=") {
    zoomTo(state.camera.scale * 1.2);
  } else if (event.key === "-") {
    zoomTo(state.camera.scale * 0.84);
  }
});

window.addEventListener("beforeunload", () => {
  for (const key of state.tileStreams.keys()) {
    disconnectTileSocket(key, true);
  }
  if (state.tetris.canvasSyncRaf) {
    window.cancelAnimationFrame(state.tetris.canvasSyncRaf);
  }
  if (state.tetris.musicObjectUrl) {
    URL.revokeObjectURL(state.tetris.musicObjectUrl);
  }
});

window.addEventListener("resize", resizeCanvas);

const resizeObserver = new ResizeObserver(() => {
  resizeCanvas();
});

resizeObserver.observe(stage);

async function initializeRealtimeBoard() {
  try {
    await loadSnapshot();
  } catch (error) {
    console.warn("Unable to load remote board snapshot.", error);
    render();
  }
}

const randomColor = createRandomDefaultColor();
resetBoard();
setSelectedColor(randomColor, { rerender: false });
state.tetris.personalBest = readTetrisPersonalBest();
state.tetris.board = createEmptyTetrisBoard();
updateTetrisHud();
drawTetrisBoard();
resizeCanvas();
render();
refreshChallengePanel();
void initializeRealtimeBoard();
