import {
  HandLandmarker,
  FilesetResolver
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const video = document.getElementById("webcam");
const gameCanvas = document.getElementById("gameCanvas");
const ctx = gameCanvas.getContext("2d");

const cursorCanvas = document.getElementById("cursorCanvas");
const cCtx = cursorCanvas.getContext("2d");

const scoreEl = document.getElementById("score");
const livesEl = document.getElementById("lives-board");
const timerEl = document.getElementById("timer");
const timerBoardEl = document.getElementById("timer-board");
const powerupBannerEl = document.getElementById("powerup-banner");
const comboEl = document.getElementById("combo-text");
const aiStatusText = document.getElementById("ai-status-text");
const handWarningEl = document.getElementById("hand-warning");
const muteBtn = document.getElementById("mute-btn");

const startScreen = document.getElementById("start-screen");
const startBtn = document.getElementById("start-btn");
const startModeButtons = document.querySelectorAll(".start-mode-btn");
const hudModeButtons = document.querySelectorAll(".mode-btn");

const gameOverScreen = document.getElementById("game-over-screen");
const gameOverTitle = document.getElementById("game-over-title");
const gameOverReason = document.getElementById("game-over-reason");
const finalModeEl = document.getElementById("final-mode");
const finalScoreEl = document.getElementById("final-score");
const playerNameInput = document.getElementById("player-name-input");
const saveScoreBtn = document.getElementById("save-score-btn");
const restartBtn = document.getElementById("restart-btn");
const switchRestartBtn = document.getElementById("switch-restart-btn");

let handLandmarker = null;
let lastVideoTime = -1;
let cameraReady = false;

// Mode Tebasan: "multi" (5 Jari + Telapak) | "single" (1 Garis Telunjuk)
let sliceMode = "multi";
const MULTI_LANDMARKS = [4, 8, 12, 16, 20, 9];
const SINGLE_LANDMARKS = [8];

// Status Permainan: "MENU" | "PLAYING" | "GAMEOVER"
let gameState = "MENU";
const GAME_DURATION = 60;
const MAX_LIVES = 3;

let score = 0;
let lives = MAX_LIVES;
let timeLeft = GAME_DURATION;
let lastFrameTime = performance.now();
let lastSpawnTime = 0;

// Efek Power-Up & Visual
let freezeTimer = 0;
let frenzyTimer = 0;
let lastFrenzyDrop = 0;
let shakeIntensity = 0;
let screenFlashAlpha = 0;
let noHandFrames = 0;

// Jejak & Gestur Tangan
const MAX_TRAIL = 11;
const MIN_SLICE_SPEED = 7;
const pointTrails = new Map();
let activePointers = [];

// Kontrol Gestur Hover-to-Click (1.2 detik)
let hoveredButton = null;
let hoverProgress = 0;
const HOVER_DURATION = 1.2;

// Entitas Game
let fruits = [];
let bombs = [];
let slicedHalves = [];
let particles = [];
let juiceStains = [];
let floatingTexts = [];
let missedIndicators = [];

// ==========================================
// SISTEM AUDIO & MUSIK LATAR (AMAN DARI ERROR)
// ==========================================
let audioCtx = null;
let isMuted = false;
let bgmInterval = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function startBackgroundMusic() {
  if (bgmInterval) return;
  const notes = [261.63, 329.63, 392.00, 523.25, 392.00, 329.63, 293.66, 392.00];
  let step = 0;
  bgmInterval = setInterval(() => {
    if (isMuted || gameState !== "PLAYING") return;
    try {
      const ac = getAudioContext();
      if (!ac) return;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(notes[step % notes.length], ac.currentTime);
      gain.gain.setValueAtTime(0.035, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + 0.35);
      step++;
    } catch {}
  }, 420);
}

muteBtn.addEventListener("click", () => {
  isMuted = !isMuted;
  muteBtn.textContent = isMuted ? "🔇" : "🔊";
});

function playTone(freqStart, freqEnd, type, duration, vol = 0.2) {
  if (isMuted) return;
  try {
    const ac = getAudioContext();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, ac.currentTime + duration);
    gain.gain.setValueAtTime(vol, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ac.currentTime + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + duration);
  } catch {}
}

const playSliceSound = () => playTone(640, 140, "triangle", 0.13, 0.2);
const playIceSound = () => playTone(980, 420, "sine", 0.35, 0.25);
const playFrenzySound = () => playTone(320, 880, "sawtooth", 0.3, 0.22);
const playExplosionSound = () => playTone(140, 28, "sawtooth", 0.55, 0.42);
const playMissSound = () => playTone(200, 95, "square", 0.2, 0.15);

// ==========================================
// KATALOG BUAH
// ==========================================
const FRUIT_CATALOG = [
  {
    id: "watermelon",
    radius: 52,
    outerLight: "#4cd137",
    outerDark: "#1e824c",
    stripeColor: "#145a32",
    innerColor: "#ff3838",
    rindColor: "#dff9fb",
    juiceColor: "#ff4757",
    hasSeeds: true,
    points: 10,
    weight: 30
  },
  {
    id: "apple",
    radius: 40,
    outerLight: "#ff6b6b",
    outerDark: "#b33939",
    innerColor: "#fff2cc",
    rindColor: "#c0392b",
    juiceColor: "#ff6b6b",
    hasSeeds: true,
    points: 10,
    weight: 30
  },
  {
    id: "orange",
    radius: 38,
    outerLight: "#ffbe76",
    outerDark: "#e67e22",
    innerColor: "#ff9f43",
    rindColor: "#ffeaa7",
    juiceColor: "#ffa502",
    hasSeeds: false,
    points: 10,
    weight: 30
  },
  {
    id: "dragon_blox",
    radius: 46,
    outerLight: "#a29bfe",
    outerDark: "#4834d4",
    innerColor: "#ff7979",
    rindColor: "#686de0",
    juiceColor: "#7ed6df",
    isBloxFruit: true,
    points: 25,
    weight: 16
  },
  {
    id: "ice_blox",
    radius: 44,
    outerLight: "#caf0f8",
    outerDark: "#0096c7",
    innerColor: "#90e0ef",
    rindColor: "#ffffff",
    juiceColor: "#00b4d8",
    isBloxFruit: true,
    special: "ICE",
    points: 15,
    weight: 9
  },
  {
    id: "frenzy_blox",
    radius: 45,
    outerLight: "#ffba08",
    outerDark: "#d00000",
    innerColor: "#ff9e00",
    rindColor: "#fff3b0",
    juiceColor: "#ff5400",
    isBloxFruit: true,
    special: "FRENZY",
    points: 15,
    weight: 8
  }
];

function pickWeightedFruit() {
  const totalWeight = FRUIT_CATALOG.reduce((sum, f) => sum + f.weight, 0);
  let r = Math.random() * totalWeight;
  for (const fruit of FRUIT_CATALOG) {
    if (r < fruit.weight) return fruit;
    r -= fruit.weight;
  }
  return FRUIT_CATALOG[0];
}

// ==========================================
// PAPAN SKOR LOKAL (TOP 5)
// ==========================================
function getLeaderboard() {
  try {
    return JSON.parse(localStorage.getItem("bloxFruitLeaderboard")) || [];
  } catch {
    return [];
  }
}

function saveScoreToLeaderboard(name, newScore, modeName) {
  const list = getLeaderboard();
  list.push({
    name: name.trim() || "Pemain",
    score: newScore,
    mode: modeName
  });
  list.sort((a, b) => b.score - a.score);
  localStorage.setItem("bloxFruitLeaderboard", JSON.stringify(list.slice(0, 5)));
  renderLeaderboards();
}

function renderLeaderboards() {
  const list = getLeaderboard();
  const html =
    list.length === 0
      ? "<li>Belum ada rekor tersimpan</li>"
      : list
          .map((item) => `<li><strong>${item.name}</strong> — ${item.score} pts (${item.mode})</li>`)
          .join("");

  document.getElementById("start-leaderboard-list").innerHTML = html;
  document.getElementById("gameover-leaderboard-list").innerHTML = html;
}

saveScoreBtn.addEventListener("click", () => {
  const modeLabel = sliceMode === "multi" ? "5 Jari" : "1 Garis";
  saveScoreToLeaderboard(playerNameInput.value, score, modeLabel);
  saveScoreBtn.disabled = true;
  saveScoreBtn.textContent = "Tersimpan ✓";
});

// ==========================================
// PENGATURAN UKURAN LAYAR & MODE
// ==========================================
function resizeCanvases() {
  gameCanvas.width = window.innerWidth;
  gameCanvas.height = window.innerHeight;
  cursorCanvas.width = window.innerWidth;
  cursorCanvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvases);
resizeCanvases();

function setSliceMode(newMode) {
  sliceMode = newMode;
  pointTrails.clear();
  activePointers = [];

  hudModeButtons.forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.mode === newMode)
  );
  startModeButtons.forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.mode === newMode)
  );
}

[...hudModeButtons, ...startModeButtons].forEach((btn) => {
  btn.addEventListener("click", () => setSliceMode(btn.dataset.mode));
});

function updateLivesDisplay() {
  livesEl.textContent =
    "❤️".repeat(Math.max(0, lives)) + "🖤".repeat(Math.max(0, MAX_LIVES - lives));
}

// ==========================================
// MULAI & RESTART GAME
// ==========================================
function startNewGame() {
  getAudioContext();
  startBackgroundMusic();

  score = 0;
  lives = MAX_LIVES;
  timeLeft = GAME_DURATION;
  freezeTimer = 0;
  frenzyTimer = 0;
  shakeIntensity = 0;
  screenFlashAlpha = 0;
  gameState = "PLAYING";

  fruits = [];
  bombs = [];
  slicedHalves = [];
  particles = [];
  juiceStains = [];
  floatingTexts = [];
  missedIndicators = [];
  pointTrails.clear();

  scoreEl.textContent = "0";
  updateLivesDisplay();
  timerEl.textContent = GAME_DURATION;
  timerBoardEl.classList.remove("urgent");
  powerupBannerEl.classList.add("hidden");
  comboEl.textContent = "";

  startScreen.classList.add("hidden");
  gameOverScreen.classList.add("hidden");

  saveScoreBtn.disabled = false;
  saveScoreBtn.textContent = "Simpan Skor";

  lastFrameTime = performance.now();
  lastSpawnTime = lastFrameTime;
}

function triggerGameOver(title, reason) {
  if (gameState === "GAMEOVER") return;
  gameState = "GAMEOVER";
  powerupBannerEl.classList.add("hidden");
  handWarningEl.classList.add("hidden");

  gameOverTitle.textContent = title;
  gameOverReason.textContent = reason;
  finalModeEl.textContent = sliceMode === "multi" ? "Mode 5 Jari" : "Mode 1 Garis";
  finalScoreEl.textContent = score;

  const nextModeLabel = sliceMode === "multi" ? "MODE 1 GARIS" : "MODE 5 JARI";
  switchRestartBtn.textContent = `COBA ${nextModeLabel}`;

  renderLeaderboards();
  gameOverScreen.classList.remove("hidden");
}

startBtn.addEventListener("click", startNewGame);
restartBtn.addEventListener("click", startNewGame);
switchRestartBtn.addEventListener("click", () => {
  setSliceMode(sliceMode === "multi" ? "single" : "multi");
  startNewGame();
});

// ==========================================
// INISIALISASI KAMERA & MEDIAPIPE (GPU -> CPU FALLBACK)
// ==========================================
function mapCameraToScreen(normX, normY) {
  const pad = 0.10;
  const mirroredX = 1 - normX;
  const clampedX = Math.min(1, Math.max(0, (mirroredX - pad) / (1 - pad * 2)));
  const clampedY = Math.min(1, Math.max(0, (normY - pad) / (1 - pad * 2)));
  return {
    x: clampedX * gameCanvas.width,
    y: clampedY * gameCanvas.height
  };
}

async function initCameraAndAI() {
  // 1. Aktifkan Webcam terlebih dahulu
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: "user" },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    cameraReady = true;
    aiStatusText.textContent = "Kamera aktif! Memuat AI pelacak jari...";
  } catch (err) {
    aiStatusText.textContent = "Kamera tidak aktif (bisa tetap main pakai mouse)";
    return;
  }

  // 2. Muat Model AI MediaPipe (coba GPU dulu, jika gagal otomatis pakai CPU)
  try {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );
    const modelUrl =
      "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

    try {
      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4
      });
    } catch {
      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4
      });
    }

    aiStatusText.textContent = "✅ AI Siap! Arahkan tanganmu ke kamera";
  } catch (err) {
    aiStatusText.textContent = "AI gagal dimuat (cek koneksi internet). Mode mouse aktif.";
  }
}

// Backup Mouse agar tetap bisa diuji jika kamera belum siap
window.addEventListener("mousemove", (e) => {
  if (activePointers.length > 0) return;
  const key = "mouse_fallback";
  if (!pointTrails.has(key)) pointTrails.set(key, []);
  const trail = pointTrails.get(key);
  trail.push({ x: e.clientX, y: e.clientY });
  if (trail.length > MAX_TRAIL) trail.shift();
});

// ==========================================
// GESTUR HOVER PADA TOMBOL MENU
// ==========================================
function updateGestureButtonHover(deltaTime) {
  if (gameState === "PLAYING" || activePointers.length === 0) {
    if (hoveredButton) {
      hoveredButton.classList.remove("gesture-hover");
      hoveredButton = null;
      hoverProgress = 0;
    }
    return;
  }

  const visibleButtons = Array.from(document.querySelectorAll(".gesture-target")).filter(
    (el) => el.offsetParent !== null
  );

  let matchedBtn = null;
  for (const ptr of activePointers) {
    for (const btn of visibleButtons) {
      const rect = btn.getBoundingClientRect();
      if (ptr.x >= rect.left && ptr.x <= rect.right && ptr.y >= rect.top && ptr.y <= rect.bottom) {
        matchedBtn = btn;
        break;
      }
    }
    if (matchedBtn) break;
  }

  if (matchedBtn) {
    if (hoveredButton !== matchedBtn) {
      if (hoveredButton) hoveredButton.classList.remove("gesture-hover");
      hoveredButton = matchedBtn;
      hoveredButton.classList.add("gesture-hover");
      hoverProgress = 0;
    }
    hoverProgress += deltaTime;
    if (hoverProgress >= HOVER_DURATION) {
      hoveredButton.classList.remove("gesture-hover");
      const btnToClick = hoveredButton;
      hoveredButton = null;
      hoverProgress = 0;
      btnToClick.click();
    }
  } else if (hoveredButton) {
    hoveredButton.classList.remove("gesture-hover");
    hoveredButton = null;
    hoverProgress = 0;
  }
}

// ==========================================
// RENDER VISUAL GAME
// ==========================================
function drawGameBackground() {
  const w = gameCanvas.width;
  const h = gameCanvas.height;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  skyGrad.addColorStop(0, "#1b3b6f");
  skyGrad.addColorStop(0.5, "#3b7ea1");
  skyGrad.addColorStop(1, "#f6ae2d");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.42, 75, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 243, 176, 0.85)";
  ctx.shadowColor = "#ffd166";
  ctx.shadowBlur = 40;
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#1d3557";
  ctx.beginPath();
  ctx.moveTo(0, h * 0.78);
  ctx.lineTo(w * 0.12, h * 0.56);
  ctx.lineTo(w * 0.25, h * 0.54);
  ctx.lineTo(w * 0.34, h * 0.78);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#264653";
  ctx.beginPath();
  ctx.moveTo(w * 0.62, h * 0.78);
  ctx.lineTo(w * 0.72, h * 0.60);
  ctx.lineTo(w * 0.88, h * 0.52);
  ctx.lineTo(w, h * 0.62);
  ctx.lineTo(w, h * 0.78);
  ctx.closePath();
  ctx.fill();

  const seaGrad = ctx.createLinearGradient(0, h * 0.78, 0, h);
  seaGrad.addColorStop(0, "#0077b6");
  seaGrad.addColorStop(1, "#03045e");
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, h * 0.78, w, h * 0.22);

  for (let i = juiceStains.length - 1; i >= 0; i--) {
    const s = juiceStains[i];
    s.alpha -= 0.0035;
    if (s.alpha <= 0) {
      juiceStains.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = s.alpha * 0.32;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawRealisticFruit(f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.angle);

  if (f.special === "ICE") {
    ctx.shadowColor = "#00b4d8";
    ctx.shadowBlur = 20;
  } else if (f.special === "FRENZY") {
    ctx.shadowColor = "#ff5400";
    ctx.shadowBlur = 22;
  }

  const grad = ctx.createRadialGradient(-f.radius * 0.3, -f.radius * 0.3, f.radius * 0.1, 0, 0, f.radius);
  grad.addColorStop(0, f.outerLight);
  grad.addColorStop(1, f.outerDark);

  ctx.beginPath();
  ctx.arc(0, 0, f.radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowBlur = 0;

  if (f.id === "watermelon") {
    ctx.strokeStyle = f.stripeColor;
    ctx.lineWidth = 4;
    for (let s = -1; s <= 1; s++) {
      ctx.beginPath();
      ctx.arc(s * 14, 0, f.radius * 0.85, -0.9, 0.9);
      ctx.stroke();
    }
  } else if (f.isBloxFruit) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-10, -5, 14, 0, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 10, 12, Math.PI * 0.5, Math.PI * 2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(-f.radius * 0.35, -f.radius * 0.35, f.radius * 0.22, f.radius * 0.12, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.fill();

  ctx.fillStyle = "#5d4037";
  ctx.fillRect(-3, -f.radius - 10, 6, 12);
  ctx.fillStyle = "#2ecc71";
  ctx.beginPath();
  ctx.ellipse(9, -f.radius - 6, 11, 5, -0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSlicedHalf(h) {
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(h.angle);

  const startAngle = h.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
  const endAngle = h.side === -1 ? Math.PI * 1.5 : Math.PI * 0.5;

  ctx.beginPath();
  ctx.arc(0, 0, h.radius, startAngle, endAngle);
  ctx.fillStyle = h.outerDark;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, h.radius * 0.88, startAngle, endAngle);
  ctx.fillStyle = h.rindColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, h.radius * 0.78, startAngle, endAngle);
  ctx.fillStyle = h.innerColor;
  ctx.fill();

  if (h.hasSeeds) {
    ctx.fillStyle = "#2d3436";
    const offset = h.side * (h.radius * 0.38);
    ctx.beginPath();
    ctx.ellipse(offset, -12, 3, 5, 0.2, 0, Math.PI * 2);
    ctx.ellipse(offset, 12, 3, 5, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBomb(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);

  ctx.fillStyle = "#ff2a55";
  const spikes = 8;
  for (let i = 0; i < spikes; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / spikes);
    ctx.beginPath();
    ctx.moveTo(-7, -b.radius + 2);
    ctx.lineTo(0, -b.radius - 13);
    ctx.lineTo(7, -b.radius + 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const bombGrad = ctx.createRadialGradient(-12, -12, 5, 0, 0, b.radius);
  bombGrad.addColorStop(0, "#4a4e69");
  bombGrad.addColorStop(1, "#111116");
  ctx.beginPath();
  ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
  ctx.fillStyle = bombGrad;
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ff2a55";
  ctx.stroke();

  ctx.strokeStyle = "#d4a373";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -b.radius);
  ctx.quadraticCurveTo(10, -b.radius - 14, 18, -b.radius - 10);
  ctx.stroke();

  ctx.fillStyle = Math.random() > 0.5 ? "#ffbe0b" : "#fb5607";
  ctx.beginPath();
  ctx.arc(18, -b.radius - 10, 6 + Math.random() * 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#ff2a55";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-13, -13);
  ctx.lineTo(13, 13);
  ctx.moveTo(13, -13);
  ctx.lineTo(-13, 13);
  ctx.stroke();

  ctx.restore();
}

// ==========================================
// SPAWN & TABRAKAN
// ==========================================
function spawnSingleFruit(forceNormal = false) {
  let template = pickWeightedFruit();
  if (forceNormal && template.special) {
    template = FRUIT_CATALOG[Math.floor(Math.random() * 3)];
  }
  const x = Math.random() * (gameCanvas.width - 240) + 120;
  const y = gameCanvas.height + template.radius;
  const vx = (gameCanvas.width / 2 - x) * (0.008 + Math.random() * 0.007);
  const vy = -(Math.random() * 5 + 15.5);

  fruits.push({
    ...template,
    x,
    y,
    vx,
    vy,
    angle: Math.random() * Math.PI,
    vAngle: (Math.random() - 0.5) * 0.1,
    isBonusRain: forceNormal
  });
}

function spawnWave() {
  const difficultyFactor = 1 - timeLeft / GAME_DURATION;
  const maxFruits = difficultyFactor > 0.5 ? 3 : 2;
  const fruitCount = Math.floor(Math.random() * maxFruits) + 1;

  for (let i = 0; i < fruitCount; i++) spawnSingleFruit(false);

  const bombChance = 0.22 + difficultyFactor * 0.16;
  if (frenzyTimer <= 0 && Math.random() < bombChance) {
    const radius = 42;
    const x = Math.random() * (gameCanvas.width - 260) + 130;
    const y = gameCanvas.height + radius;
    const vx = (gameCanvas.width / 2 - x) * (0.007 + Math.random() * 0.006);
    const vy = -(Math.random() * 4.5 + 15);

    bombs.push({
      x,
      y,
      vx,
      vy,
      radius,
      angle: 0,
      vAngle: (Math.random() - 0.5) * 0.08
    });
  }
}

function createSplash(x, y, color, count = 18) {
  juiceStains.push({ x, y, color, radius: 28 + Math.random() * 20, alpha: 1 });
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = Math.random() * 8 + 2;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: Math.random() * 6 + 3,
      color,
      alpha: 1
    });
  }
}

function checkSegmentCircleCollision(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(cx - x1, cy - y1) <= r;

  let t = ((cx - x1) * dx + (cy - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(cx - (x1 + t * dx), cy - (y1 + t * dy)) <= r;
}

// ==========================================
// RENDER GARIS & KURSOR DI KANVAS TERATAS
// ==========================================
function drawCursorLayer() {
  cCtx.clearRect(0, 0, cursorCanvas.width, cursorCanvas.height);

  const outerWidth = sliceMode === "single" ? 16 : 11;
  const innerWidth = sliceMode === "single" ? 5 : 3.5;
  const glowColor =
    sliceMode === "single" ? "rgba(255, 209, 102," : "rgba(0, 242, 254,";

  for (const trail of pointTrails.values()) {
    if (trail.length > 1) {
      for (let i = 1; i < trail.length; i++) {
        const ratio = i / trail.length;
        cCtx.beginPath();
        cCtx.moveTo(trail[i - 1].x, trail[i - 1].y);
        cCtx.lineTo(trail[i].x, trail[i].y);
        cCtx.strokeStyle = `${glowColor} ${ratio * 0.85})`;
        cCtx.lineWidth = ratio * outerWidth;
        cCtx.lineCap = "round";
        cCtx.stroke();

        cCtx.beginPath();
        cCtx.moveTo(trail[i - 1].x, trail[i - 1].y);
        cCtx.lineTo(trail[i].x, trail[i].y);
        cCtx.strokeStyle = `rgba(255, 255, 255, ${ratio * 0.95})`;
        cCtx.lineWidth = ratio * innerWidth;
        cCtx.stroke();
      }
    }
  }

  for (const ptr of activePointers) {
    cCtx.beginPath();
    cCtx.arc(ptr.x, ptr.y, sliceMode === "single" ? 8 : ptr.isPalm ? 7 : 5, 0, Math.PI * 2);
    cCtx.fillStyle =
      sliceMode === "single"
        ? "#ffd166"
        : ptr.isPalm
        ? "rgba(0, 242, 254, 0.9)"
        : "#ffffff";
    cCtx.fill();

    if (hoveredButton && hoverProgress > 0) {
      const pct = Math.min(1, hoverProgress / HOVER_DURATION);
      cCtx.beginPath();
      cCtx.arc(ptr.x, ptr.y, 22, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      cCtx.strokeStyle = "#06d6a0";
      cCtx.lineWidth = 4;
      cCtx.stroke();
    }
  }
}

// ==========================================
// LOOP UTAMA GAME
// ==========================================
function gameLoop(timestamp) {
  const rawDelta = Math.min(0.05, (timestamp - lastFrameTime) / 1000);
  lastFrameTime = timestamp;

  ctx.save();
  if (shakeIntensity > 0) {
    ctx.translate((Math.random() - 0.5) * shakeIntensity, (Math.random() - 0.5) * shakeIntensity);
    shakeIntensity *= 0.88;
    if (shakeIntensity < 0.5) shakeIntensity = 0;
  }

  drawGameBackground();

  // Pelacakan Tangan MediaPipe (aman dari error frame)
  if (handLandmarker && cameraReady && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    try {
      const results = handLandmarker.detectForVideo(video, performance.now());
      const activeKeys = new Set();
      activePointers = [];

      if (results.landmarks && results.landmarks.length > 0) {
        noHandFrames = 0;
        const handsToProcess =
          sliceMode === "single" ? [results.landmarks[0]] : results.landmarks;
        const landmarksToTrack =
          sliceMode === "single" ? SINGLE_LANDMARKS : MULTI_LANDMARKS;

        handsToProcess.forEach((handLandmarks, handIdx) => {
          landmarksToTrack.forEach((lmIdx) => {
            const lm = handLandmarks[lmIdx];
            if (!lm) return;

            const key = `${handIdx}_${lmIdx}`;
            activeKeys.add(key);

            const mapped = mapCameraToScreen(lm.x, lm.y);
            activePointers.push({ x: mapped.x, y: mapped.y, isPalm: lmIdx === 9 });

            if (!pointTrails.has(key)) pointTrails.set(key, []);
            const trail = pointTrails.get(key);
            trail.push({ x: mapped.x, y: mapped.y });
            if (trail.length > MAX_TRAIL) trail.shift();
          });
        });
      } else {
        noHandFrames++;
      }

      for (const [key, trail] of pointTrails.entries()) {
        if (!activeKeys.has(key) && key !== "mouse_fallback") {
          trail.shift();
          if (trail.length === 0) pointTrails.delete(key);
        }
      }
    } catch {}
  }

  updateGestureButtonHover(rawDelta);

  if (gameState === "PLAYING" && handLandmarker && noHandFrames > 40) {
    handWarningEl.classList.remove("hidden");
  } else {
    handWarningEl.classList.add("hidden");
  }

  if (gameState === "PLAYING") {
    if (freezeTimer > 0) freezeTimer -= rawDelta;
    if (frenzyTimer > 0) {
      frenzyTimer -= rawDelta;
      if (timestamp - lastFrenzyDrop > 230) {
        spawnSingleFruit(true);
        lastFrenzyDrop = timestamp;
      }
    }

    if (freezeTimer > 0) {
      powerupBannerEl.className = "ice";
      powerupBannerEl.textContent = `❄️ ICE FREEZE: ${freezeTimer.toFixed(1)}s`;
    } else if (frenzyTimer > 0) {
      powerupBannerEl.className = "frenzy";
      powerupBannerEl.textContent = `🔥 FRENZY RAIN: ${frenzyTimer.toFixed(1)}s`;
    } else {
      powerupBannerEl.classList.add("hidden");
    }

    const timeScale = freezeTimer > 0 ? 0.42 : 1.0;

    timeLeft -= rawDelta;
    if (timeLeft <= 0) {
      timeLeft = 0;
      timerEl.textContent = "0";
      triggerGameOver("WAKTU HABIS!", "60 detik telah berakhir.");
    } else {
      const displayTime = Math.ceil(timeLeft);
      timerEl.textContent = displayTime;
      if (displayTime <= 10) timerBoardEl.classList.add("urgent");
    }

    const spawnInterval = Math.max(680, 1150 - (1 - timeLeft / GAME_DURATION) * 420);
    if (timestamp - lastSpawnTime > spawnInterval) {
      spawnWave();
      lastSpawnTime = timestamp;
    }

    const gravity = 0.34 * timeScale;

    for (let i = fruits.length - 1; i >= 0; i--) {
      const f = fruits[i];
      f.x += f.vx * timeScale;
      f.y += f.vy * timeScale;
      f.vy += gravity;
      f.angle += f.vAngle * timeScale;

      drawRealisticFruit(f);

      if (f.y > gameCanvas.height + 90) {
        if (!f.isBonusRain && gameState === "PLAYING") {
          lives--;
          updateLivesDisplay();
          playMissSound();
          missedIndicators.push({
            x: Math.min(gameCanvas.width - 50, Math.max(50, f.x)),
            y: gameCanvas.height - 45,
            alpha: 1
          });
          if (lives <= 0) triggerGameOver("NYAWA HABIS!", "3 buah jatuh tanpa terpotong.");
        }
        fruits.splice(i, 1);
      }
    }

    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      b.x += b.vx * timeScale;
      b.y += b.vy * timeScale;
      b.vy += gravity;
      b.angle += b.vAngle * timeScale;

      drawBomb(b);

      if (b.y > gameCanvas.height + 100) bombs.splice(i, 1);
    }

    let slicedInOneFrame = 0;

    for (const trail of pointTrails.values()) {
      if (trail.length < 2 || gameState !== "PLAYING") continue;

      const p1 = trail[trail.length - 2];
      const p2 = trail[trail.length - 1];
      const speed = Math.hypot(p2.x - p1.x, p2.y - p1.y);

      if (speed > MIN_SLICE_SPEED) {
        for (let i = bombs.length - 1; i >= 0; i--) {
          const b = bombs[i];
          if (checkSegmentCircleCollision(p1.x, p1.y, p2.x, p2.y, b.x, b.y, b.radius * 0.85)) {
            playExplosionSound();
            createSplash(b.x, b.y, "#ff4d6d", 42);
            createSplash(b.x, b.y, "#ffbe0b", 32);
            screenFlashAlpha = 0.85;
            shakeIntensity = 26;
            bombs.splice(i, 1);
            triggerGameOver("BOOM! GAME OVER", "Tanganmu menyentuh Bom Berduri!");
            break;
          }
        }

        if (gameState === "PLAYING") {
          for (let i = fruits.length - 1; i >= 0; i--) {
            const f = fruits[i];
            if (checkSegmentCircleCollision(p1.x, p1.y, p2.x, p2.y, f.x, f.y, f.radius + 6)) {
              slicedInOneFrame++;
              score += f.points;
              scoreEl.textContent = score;
              createSplash(f.x, f.y, f.juiceColor, 18);

              if (f.special === "ICE") {
                freezeTimer = 4.0;
                playIceSound();
                floatingTexts.push({ x: f.x, y: f.y - 25, text: "❄️ FREEZE!", alpha: 1 });
              } else if (f.special === "FRENZY") {
                frenzyTimer = 3.0;
                playFrenzySound();
                floatingTexts.push({ x: f.x, y: f.y - 25, text: "🔥 FRENZY!", alpha: 1 });
              } else {
                playSliceSound();
              }

              floatingTexts.push({ x: f.x, y: f.y, text: `+${f.points}`, alpha: 1 });
              slicedHalves.push(
                { ...f, x: f.x - 10, vx: f.vx - 4.5, vy: f.vy - 2, side: -1 },
                { ...f, x: f.x + 10, vx: f.vx + 4.5, vy: f.vy - 2, side: 1 }
              );
              fruits.splice(i, 1);
            }
          }
        }
      }
    }

    if (slicedInOneFrame >= 2 && gameState === "PLAYING") {
      const bonus = slicedInOneFrame * 10;
      score += bonus;
      scoreEl.textContent = score;
      shakeIntensity = Math.min(18, slicedInOneFrame * 4);
      comboEl.textContent = `${slicedInOneFrame}x COMBO! +${bonus}`;
      setTimeout(() => (comboEl.textContent = ""), 1000);
    }
  }

  const gravity = 0.34;
  for (let i = slicedHalves.length - 1; i >= 0; i--) {
    const h = slicedHalves[i];
    h.x += h.vx;
    h.y += h.vy;
    h.vy += gravity;
    h.angle += h.side * 0.09;
    drawSlicedHalf(h);
    if (h.y > gameCanvas.height + 100) slicedHalves.splice(i, 1);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.2;
    p.alpha -= 0.03;
    if (p.alpha <= 0) {
      particles.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = missedIndicators.length - 1; i >= 0; i--) {
    const m = missedIndicators[i];
    m.alpha -= 0.02;
    if (m.alpha <= 0) {
      missedIndicators.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = m.alpha;
    ctx.font = "900 32px Segoe UI";
    ctx.fillStyle = "#ff4d6d";
    ctx.fillText("❌", m.x - 16, m.y);
    ctx.restore();
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    ft.y -= 1.8;
    ft.alpha -= 0.025;
    if (ft.alpha <= 0) {
      floatingTexts.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = ft.alpha;
    ctx.font = "bold 26px Segoe UI";
    ctx.fillStyle = "#ffeaa7";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 3;
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  if (freezeTimer > 0 && gameState === "PLAYING") {
    ctx.save();
    ctx.strokeStyle = "rgba(144, 224, 239, 0.55)";
    ctx.lineWidth = 24;
    ctx.strokeRect(0, 0, gameCanvas.width, gameCanvas.height);
    ctx.restore();
  }

  if (screenFlashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${screenFlashAlpha})`;
    ctx.fillRect(0, 0, gameCanvas.width, gameCanvas.height);
    screenFlashAlpha -= 0.05;
  }

  ctx.restore();

  // Gambar garis tangan di kanvas paling atas
  drawCursorLayer();

  requestAnimationFrame(gameLoop);
}

// Jalankan render loop langsung & muat kamera/AI di latar belakang
renderLeaderboards();
requestAnimationFrame(gameLoop);
initCameraAndAI();