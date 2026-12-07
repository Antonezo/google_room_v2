// ==========================================
// ГЛОБАЛЬНОЕ МАСШТАБИРОВАНИЕ ИНТЕРФЕЙСА
// ==========================================

const REFERENCE_WIDTH = 1920;
const REFERENCE_HEIGHT = 1080;

const MIN_SCALE = 0.65;

let userScale = 1;

function updateUIScale() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  const automaticScale = Math.min(
    width / REFERENCE_WIDTH,
    height / REFERENCE_HEIGHT
  );

  const finalScale =
    Math.max(MIN_SCALE, automaticScale) *
    userScale;

  document.documentElement.style.setProperty(
    "--ui-scale",
    finalScale.toString()
  );
}

export function initUIScale() {
  updateUIScale();

  window.addEventListener(
    "resize",
    updateUIScale
  );
}

export function setUIScale(value) {
  if (!Number.isFinite(value) || value <= 0) {
    return;
  }

  userScale = value;

  updateUIScale();
}