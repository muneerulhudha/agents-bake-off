const GRID_WIDTH = 1000;
const GRID_HEIGHT = 1000;
const TILE_SIZE = 200;
const TILES_X = Math.ceil(GRID_WIDTH / TILE_SIZE);
const TILES_Y = Math.ceil(GRID_HEIGHT / TILE_SIZE);
const EMPTY_COLOR = -1;
const DEFAULT_PICKER_COLOR = "#ff7a45";
const MAX_SCALE = 72;
const DETAIL_MODE_SCALE = 7;
const GRID_MODE_SCALE = 10;
const SNAPSHOT_PATH = "/api/board/snapshot";
const PAINT_PATH = "/api/board/paint";
const EMPTY_DOT_PALETTE = [0xcdcdcd, 0xd5d5d5, 0xdcdcdc, 0xe3e3e3];

const canvas = document.querySelector("#pixel-canvas");
const stage = document.querySelector("#board-stage");
const colorInput = document.querySelector("#color-input");
const zoomSlider = document.querySelector("#zoom-slider");
const zoomReadout = document.querySelector("#zoom-readout");
const ctx = canvas.getContext("2d");

const boardImageCanvas = document.createElement("canvas");
boardImageCanvas.width = GRID_WIDTH;
boardImageCanvas.height = GRID_HEIGHT;
const boardImageCtx = boardImageCanvas.getContext("2d", { alpha: false });
const boardImageData = boardImageCtx.createImageData(GRID_WIDTH, GRID_HEIGHT);
const boardBytes = boardImageData.data;
const pixels = new Int32Array(GRID_WIDTH * GRID_HEIGHT);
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
  lastColor: DEFAULT_PICKER_COLOR,
  clientId: crypto.randomUUID(),
  tileVersions: new Map(),
  tileStreams: new Map(),
  desiredTileKeys: new Set(),
  subscriptionSignature: "",
  subscriptionTimer: 0,
  pendingUpdates: [],
  updateFlushRaf: 0,
  pointer: {
    down: false,
    moved: false,
    id: null,
    startClientX: 0,
    startClientY: 0,
    startCameraX: 0,
    startCameraY: 0,
  },
  camera: {
    x: 0,
    y: 0,
    scale: 1,
    minScale: 1,
  },
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function pixelIndex(x, y) {
  return y * GRID_WIDTH + x;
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

  if (Array.isArray(snapshot.pixels)) {
    for (const entry of snapshot.pixels) {
      if (!Array.isArray(entry) || entry.length !== 2) {
        continue;
      }

      const [index, color] = entry;
      if (Number.isInteger(index) && Number.isInteger(color)) {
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

async function sendPaint(index, color) {
  const tile = tileForIndex(index);
  const tileKeyValue = tileKey(tile.tileX, tile.tileY);
  const payload = {
    type: "paint",
    index,
    color,
    clientId: state.clientId,
    opId: crypto.randomUUID(),
  };

  const stream = state.tileStreams.get(tileKeyValue);
  if (stream?.socket?.readyState === WebSocket.OPEN) {
    stream.socket.send(JSON.stringify(payload));
    return;
  }

  const response = await fetch(PAINT_PATH, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Paint request failed with ${response.status}.`);
  }

  const update = await response.json();
  if (update?.type === "update") {
    queueUpdates([update]);
  }
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) {
    return;
  }

  state.pointer.down = true;
  state.pointer.moved = false;
  state.pointer.id = event.pointerId;
  state.pointer.startClientX = event.clientX;
  state.pointer.startClientY = event.clientY;
  state.pointer.startCameraX = state.camera.x;
  state.pointer.startCameraY = state.camera.y;
  canvas.classList.remove("is-dragging");
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  state.hoverCell = screenToBoard(event.clientX, event.clientY);

  if (!state.pointer.down) {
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
  if (!state.pointer.down) {
    return;
  }

  canvas.classList.remove("is-dragging");

  if (!state.pointer.moved) {
    const cell = screenToBoard(event.clientX, event.clientY);
    if (cell) {
      const color = hexToInt(state.lastColor);
      const index = pixelIndex(cell.x, cell.y);
      setPixelByIndex(index, color);
      state.selectedCell = { x: cell.x, y: cell.y };
      render();
      void sendPaint(index, color).catch((error) => {
        console.warn("Unable to send paint update.", error);
        void loadSnapshot().catch((snapshotError) => {
          console.warn("Unable to refresh board snapshot after paint failure.", snapshotError);
        });
      });
    }
  }

  state.pointer.down = false;
  state.pointer.moved = false;
  state.pointer.id = null;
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
  state.lastColor = colorInput.value.toLowerCase();
  render();
});

zoomSlider.addEventListener("input", () => {
  zoomTo(sliderValueToScale(Number(zoomSlider.value)));
});

document.addEventListener("keydown", (event) => {
  if (event.key === "0") {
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

resetBoard();
colorInput.value = DEFAULT_PICKER_COLOR;
state.lastColor = DEFAULT_PICKER_COLOR;
resizeCanvas();
render();
void initializeRealtimeBoard();
