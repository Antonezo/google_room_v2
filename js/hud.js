// ==========================================
// ИГРОВОЙ HUD
// ==========================================

const HUD_ICONS = {
  crystals: `
    <svg viewBox="0 0 32 44" fill="none">
      <path
        d="M16 2 L29 22 L16 42 L3 22 Z"
        fill="currentColor"
        fill-opacity="0.12"
        stroke="currentColor"
        stroke-width="1.2"
      />

      <path
        d="M16 2 L11 22 L16 42 L21 22 Z"
        stroke="currentColor"
        stroke-width="0.8"
      />

      <path
        d="M3 22 H29 M16 2 V42"
        stroke="currentColor"
        stroke-width="0.7"
      />
    </svg>
  `,

  cubes: `
  <svg viewBox="0 0 38 52" fill="none">

    <path
      d="M19 5 L35 15 L19 25 L3 15 Z"
      fill="currentColor"
      fill-opacity="0.12"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linejoin="round"
    />

    <path
      d="M3 15 L19 25 L19 45 L3 35 Z"
      fill="currentColor"
      fill-opacity="0.06"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linejoin="round"
    />

    <path
      d="M19 25 L35 15 L35 35 L19 45 Z"
      fill="currentColor"
      fill-opacity="0.09"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linejoin="round"
    />

  </svg>
`,

  flame: `
    <svg viewBox="0 0 44 54" fill="none">

      <path
        class="game-hud-flame-outer"
        d="
          M23 3
          C28 16 39 20 39 33
          C39 45 30 51 20 51
          C8 51 2 43 4 32
          C5 25 10 20 12 13
          C13 23 17 25 19 19
          C22 13 20 8 23 3
          Z
        "
      />

      <path
        class="game-hud-flame-inner"
        d="
          M21 28
          C24 34 30 37 29 43
          C28 49 15 50 13 42
          C12 37 17 33 21 28
          Z
        "
      />

    </svg>
  `,
};
export class HUDManager {
  constructor() {
    this.root = document.getElementById("game-hud");

    this.modules = new Map();
    // Общий прогресс комнаты.

this.roomProgress = null;
this.roomProgressTotal = 0;
this.roomProgressCompleted = -1;
// Текущий перелёт пламени.
this.stageFlight = null;
  }

  // ==========================================
  // ВИДИМОСТЬ HUD
  // ==========================================

setVisible(visible) {
  this.root.hidden = !visible;

  if (this.roomProgress) {
    this.roomProgress.hidden = !visible;
  }

  if (!visible) {
    this.stopStageFlight();
  }
}

  // ==========================================
// ОБЩИЙ ПРОГРЕСС КОМНАТЫ
// ==========================================

setRoomProgress(total, completed = 0) {
  total = Math.max(0, Math.floor(total));

  completed = Math.max(
    0,
    Math.min(total, Math.floor(completed))
  );

  if (total === 0) {
    this.removeRoomProgress();
    return;
  }

  // Создаём индикатор только при необходимости.

  if (
    !this.roomProgress ||
    this.roomProgressTotal !== total
  ) {
    this.removeRoomProgress();

    const element = document.createElement("div");

    element.id = "game-hud-room-progress";

    for (let i = 0; i < total; i++) {
      const slot = document.createElement("div");

      slot.className = "game-hud-stage-slot";

      slot.innerHTML = HUD_ICONS.flame;

      element.appendChild(slot);
    }

    this.root.after(element);

    this.roomProgress = element;
    this.roomProgressTotal = total;
    this.roomProgressCompleted = -1;
  }

  this.roomProgress.hidden = this.root.hidden;

  // Не обновляем DOM без изменения прогресса.

  if (this.roomProgressCompleted === completed) {
    return;
  }

  Array.from(this.roomProgress.children)
    .forEach((slot, index) => {
      slot.classList.toggle(
        "is-filled",
        index < completed
      );
    });

  this.roomProgressCompleted = completed;
}

// ==========================================
// УДАЛЕНИЕ ПРОГРЕССА КОМНАТЫ
// ==========================================

removeRoomProgress() {
    this.stopStageFlight();
  this.roomProgress?.remove();

  this.roomProgress = null;
  this.roomProgressTotal = 0;
  this.roomProgressCompleted = -1;
}

  // ==========================================
  // СОЗДАНИЕ УНИВЕРСАЛЬНОГО МОДУЛЯ
  // ==========================================

  addModule(id, options = {}) {
    if (this.modules.has(id)) {
      return this.modules.get(id);
    }

    const element = document.createElement("div");
    element.className = "game-hud-module";

    // Модуль без текстового названия.
if (options.showLabel === false) {
  element.classList.add("is-icon-only");
}

// Необязательный финальный элемент.
if (options.finalIcon) {
  element.classList.add("has-final-icon");
}

    if (options.accent) {
      element.style.setProperty(
        "--hud-accent",
        options.accent
      );
    }

    element.innerHTML = `
      <div class="game-hud-icon"></div>

      <div class="game-hud-content">
        <div class="game-hud-header">
          <div class="game-hud-label">
            <span data-lang-text="EN"></span>
            <span data-lang-text="RU"></span>
          </div>

          <div class="game-hud-value"></div>
        </div>

        <div class="game-hud-progress"></div>
      </div>
    `;

    const icon = element.querySelector(
      ".game-hud-icon"
    );

    icon.innerHTML =
      HUD_ICONS[options.icon || id] || "";

      // ==========================================
// ФИНАЛЬНЫЙ ЭЛЕМЕНТ ЗАДАЧИ
// ==========================================

if (options.finalIcon) {
  const finalIcon = document.createElement("div");

  finalIcon.className = "game-hud-final-icon";

  finalIcon.innerHTML =
    HUD_ICONS[options.finalIcon] || "";

  element.appendChild(finalIcon);
}

    element.querySelector(
      '[data-lang-text="EN"]'
    ).textContent = options.labelEN || id;

    element.querySelector(
      '[data-lang-text="RU"]'
    ).textContent =
      options.labelRU || options.labelEN || id;

    const module = {
      element,
      iconName: options.icon || id,

      value: element.querySelector(
        ".game-hud-value"
      ),

      progress: element.querySelector(
        ".game-hud-progress"
      ),

      current: null,
      total: null,
    };

    this.modules.set(id, module);
    this.root.appendChild(element);

    return module;
  }

  // ==========================================
// СМЕНА ТИПА ТЕКУЩЕЙ ЗАДАЧИ
// ==========================================

setModuleIcon(id, iconName) {
  const module = this.modules.get(id);

  if (!module) return;

  if (module.iconName === iconName) {
    return;
  }

  // Очищаем старые данные,
  // сохраняя подложку.

  this.emptyModule(id);

  const icon = module.element.querySelector(
    ".game-hud-icon"
  );

  icon.innerHTML =
    HUD_ICONS[iconName] || "";

  module.iconName = iconName;
}

  // ==========================================
// СОСТОЯНИЕ ФИНАЛЬНОЙ ИКОНКИ
// ==========================================

setFinalIconActive(id, active) {
  const module = this.modules.get(id);

  if (!module) return;

  active = Boolean(active);

  if (module.finalIconActive === active) {
    return;
  }

  module.finalIconActive = active;

  module.element.classList.toggle(
    "is-final-active",
    active
  );
}

  // ==========================================
  // ОБНОВЛЕНИЕ СЧЁТЧИКА
  // ==========================================

  setCounter(id, current, total) {
    const module = this.modules.get(id);

    if (!module) return;

    total = Math.max(0, Math.floor(total));

    current = Math.max(
      0,
      Math.min(total, Math.floor(current))
    );

    if (
      module.current === current &&
      module.total === total
    ) {
      return;
    }

    // Определяем реальное увеличение прогресса.
// Первое создание модуля и сброс не считаются подбором.

const isPickup =
  module.current !== null &&
  module.total === total &&
  current > module.current;

const previousFilledCount = total > 0
  ? Math.floor(
      (module.current / total) * Math.min(total, 12)
    )
  : 0;

    module.value.textContent =
      `${current} / ${total}`;

    // Пересоздаём сегменты только тогда,
    // когда изменилось их необходимое количество.

    const segmentCount = Math.min(total, 12);

    if (
      module.progress.children.length !==
      segmentCount
    ) {
      module.progress.replaceChildren();

      for (let i = 0; i < segmentCount; i++) {
        const segment =
          document.createElement("div");

        segment.className = "game-hud-segment";

        module.progress.appendChild(segment);
      }
    }

    const filledCount = total > 0
      ? Math.floor(
          (current / total) * segmentCount
        )
      : 0;

    Array.from(
      module.progress.children
    ).forEach((segment, index) => {
      segment.classList.toggle(
        "is-filled",
        index < filledCount
      );
    });

    module.element.classList.toggle(
      "is-complete",
      total > 0 && current === total
    );

    // ==========================================
// СВЕТОВОЙ ИМПУЛЬС ПРИ ПОДБОРЕ
// ==========================================

if (isPickup) {
  const icon = module.element.querySelector(
    ".game-hud-icon"
  );

  module.pickupAnimation?.cancel();

  module.pickupAnimation = icon?.animate(
    [
      {
        filter: "drop-shadow(0 0 5px #79dcff)",
        transform: "scale(1)"
      },
      {
        filter:
          "drop-shadow(0 0 9px #e0faff) " +
          "drop-shadow(0 0 16px #79dcff)",
        transform: "scale(1.12)",
        offset: 0.25
      },
      {
        filter: "drop-shadow(0 0 5px #79dcff)",
        transform: "scale(1)"
      }
    ],
    {
      duration: 340,
      easing: "ease-out"
    }
  );

  // Вспыхивают только новые заполненные деления.

  for (
    let i = previousFilledCount;
    i < filledCount;
    i++
  ) {
    const segment = module.progress.children[i];

    segment?.animate(
      [
        {
          backgroundColor: "#effdff",
          boxShadow: "0 0 14px #c9f6ff",
          transform: "scaleY(1.6)"
        },
        {
          transform: "scaleY(1)"
        }
      ],
      {
        duration: 340,
        easing: "ease-out"
      }
    );
  }
}
    module.current = current;
    module.total = total;
  }

  // ==========================================
// НЕЗАВИСИМЫЕ ЦВЕТНЫЕ СЕГМЕНТЫ
// ==========================================

setColoredSegments(id, items) {
  const module = this.modules.get(id);

  if (!module) return;

  const total = items.length;

  const current = items.filter(
    (item) => item.active
  ).length;

  // Сохраняем состояние каждого деления.
  // Одного числового счётчика здесь недостаточно.

  const signature = items.map(
    (item) =>
      `${item.color}:${item.active ? 1 : 0}`
  ).join("|");

  if (module.coloredSignature === signature) {
    return;
  }

  // ==========================================
  // СОЗДАНИЕ ЦВЕТНОЙ ШКАЛЫ
  // ==========================================

  const isNew =
    !module.element.classList.contains(
      "has-colored-segments"
    ) ||
    module.progress.children.length !== total;

  module.element.classList.add(
    "has-colored-segments"
  );

  if (isNew) {
    module.progress.replaceChildren();

    items.forEach((item) => {
      const segment =
        document.createElement("div");

      segment.className =
        "game-hud-segment";

      segment.style.setProperty(
        "--segment-color",
        item.color
      );

      module.progress.appendChild(segment);
    });
  }

  // ==========================================
  // ОБНОВЛЕНИЕ ОТДЕЛЬНЫХ ДЕЛЕНИЙ
  // ==========================================

  items.forEach((item, index) => {
    const segment =
      module.progress.children[index];

    const wasActive =
      segment.classList.contains("is-filled");

    const active = Boolean(item.active);

    segment.style.setProperty(
      "--segment-color",
      item.color
    );

    segment.classList.toggle(
      "is-filled",
      active
    );

    if (active === wasActive || isNew) {
      return;
    }

    // Отменяем старую вспышку, если куб
    // снова покинул свою площадку.

    segment.getAnimations().forEach(
      (animation) => animation.cancel()
    );

    // Вспыхивает только правильное деление.

    if (active) {
      segment.animate(
        [
          {
            backgroundColor: "#effdff",

            boxShadow:
              `0 0 14px ${item.color}`,

            transform: "scaleY(1.6)"
          },

          {
            backgroundColor: item.color,

            boxShadow:
              `0 0 7px ${item.color}`,

            transform: "scaleY(1)"
          }
        ],

        {
          duration: 340,
          easing: "ease-out"
        }
      );
    }
  });

  // ==========================================
  // ОБНОВЛЕНИЕ СЧЁТЧИКА
  // ==========================================

  module.value.textContent =
    `${current} / ${total}`;

  module.element.classList.toggle(
    "is-complete",
    total > 0 && current === total
  );

  module.current = current;
  module.total = total;

  module.coloredSignature = signature;
}

// ==========================================
// ЗАВЕРШЕНИЕ ТЕКУЩЕЙ ЗАДАЧИ
// ==========================================

playCompletion(id, stageIndex) {
  const module = this.modules.get(id);

  if (!module) return 0;

  const element = module.element;

  if (
    element.classList.contains("is-finishing") ||
    element.classList.contains("is-empty")
  ) {
    return 0;
  }

  this.setFinalIconActive(id, true);

  module.pickupAnimation?.cancel();

  element.classList.remove("is-appearing");

  // Запускаем перелёт до скрытия исходного пламени.

  const flightDuration = this.startStageFlight(
    id,
    stageIndex
  );

  element.classList.add("is-finishing");

  if (flightDuration > 0) {
    element.classList.add("is-transferring");

    return flightDuration;
  }

  // Обычное исчезновение, если центрального
  // индикатора в комнате нет.

  return 360;
}

// ==========================================
// ПЕРЕЛЁТ ПЛАМЕНИ
// ==========================================

startStageFlight(id, stageIndex) {
  const module = this.modules.get(id);

  const source = module?.element.querySelector(
    ".game-hud-final-icon"
  );

  const target =
    this.roomProgress?.children[stageIndex];

  if (!source || !target || this.root.hidden) {
    return 0;
  }

  this.stopStageFlight();

  // Реальные экранные координаты.
  // Уже учитывают масштабирование HUD.

  const sourceRect = source.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();

  if (
    sourceRect.width <= 0 ||
    targetRect.width <= 0
  ) {
    return 0;
  }

  const sx = sourceRect.left + sourceRect.width / 2;
  const sy = sourceRect.top + sourceRect.height / 2;

  // ==========================================
  // НАСТРОЙКИ АНИМАЦИИ
  // ==========================================

  const flashDuration = 100;
  const flightDuration = 680;

  const duration =
    flashDuration + flightDuration;

  const perspectiveScale = 0.5;

  const uiScale = targetRect.width / 44;

  // ==========================================
  // СОЗДАЁМ ЛЕТЯЩУЮ КОПИЮ ПЛАМЕНИ
  // ==========================================

  const flame = document.createElement("div");

  flame.className =
    "game-hud-stage-slot is-filled " +
    "game-hud-flying-flame";

  flame.innerHTML = HUD_ICONS.flame;

  flame.style.width = `${sourceRect.width}px`;
  flame.style.height = `${sourceRect.height}px`;

  document.body.appendChild(flame);

  // ==========================================
  // ЛЁГКИЙ СВЕТОВОЙ СЛЕД
  // ==========================================

  const trail = [];

  for (let i = 0; i < 8; i++) {
    const particle = document.createElement("div");

    particle.className = "game-hud-flight-particle";

    const size = (2 + i % 2) * uiScale;

    particle.style.width = `${size}px`;
    particle.style.height = `${size}px`;

    document.body.appendChild(particle);

    trail.push(particle);
  }

  const flight = {
    id,
    flame,
    trail,
    target,
    frame: null
  };

  this.stageFlight = flight;

  // ==========================================
  // ТРАЕКТОРИЯ
  // ==========================================

  const getPosition = (u, ex, ey) => {
    // Плавное ускорение и торможение.

    const t = u * u * (3 - 2 * u);

    const distance = Math.abs(ex - sx);

    const arcHeight = Math.min(
      160 * uiScale,
      58 * uiScale + distance * 0.14
    );

    return {
      x: sx + (ex - sx) * t,

      y:
        sy +
        (ey - sy) * t +
        Math.sin(Math.PI * t) * arcHeight
    };
  };

  // ==========================================
  // ПОКАДРОВАЯ АНИМАЦИЯ
  // ==========================================

  const start = performance.now();

  const render = (now) => {
    if (this.stageFlight !== flight) return;

    if (
      this.root.hidden ||
      !target.isConnected ||
      !source.isConnected
    ) {
      this.stopStageFlight(id);
      return;
    }

    const time = Math.max(0, now - start);

    const u = Math.max(
      0,
      Math.min(
        1,
        (time - flashDuration) / flightDuration
      )
    );

    // Учитываем актуальное положение цели,
    // даже если изменился размер окна.

    const rect = target.getBoundingClientRect();

    const ex = rect.left + rect.width / 2;
    const ey = rect.top + rect.height / 2;

    const position = getPosition(u, ex, ey);

    // ========================================
    // ИМИТАЦИЯ ПЕРСПЕКТИВЫ
    // ========================================

    const baseScaleX =
      1 + (rect.width / sourceRect.width - 1) * u;

    const baseScaleY =
      1 + (rect.height / sourceRect.height - 1) * u;

    const perspective =
      Math.sin(Math.PI * u) * perspectiveScale;

    // Начальная вспышка.

    const flash = time < flashDuration
      ? Math.sin(
          Math.PI * time / flashDuration
        )
      : 0;

    const scaleX =
      baseScaleX + perspective + flash * 0.15;

    const scaleY =
      baseScaleY + perspective + flash * 0.15;

    // Лёгкий наклон в полёте.

    const rotation =
      Math.sin(Math.PI * u) * 12;

    flame.style.transform = `
      translate3d(
        ${position.x - sourceRect.width / 2}px,
        ${position.y - sourceRect.height / 2}px,
        0
      )
      scale(${scaleX}, ${scaleY})
      rotate(${rotation}deg)
    `;

    flame.style.filter = `
      brightness(${1 + flash * 0.8})
      drop-shadow(
        0 0 ${5 + flash * 10}px #79dcff
      )
    `;

    // ========================================
    // СВЕТОВОЙ СЛЕД
    // ========================================

    trail.forEach((particle, index) => {
      const trailU = Math.max(
        0,
        u - (index + 1) * 0.024
      );

      const point = getPosition(
        trailU,
        ex,
        ey
      );

      const opacity =
        Math.sin(Math.PI * u) *
        (0.7 - index * 0.07);

      particle.style.transform = `
        translate3d(
          ${point.x}px,
          ${point.y + Math.sin(index * 3) * 4 * uiScale}px,
          0
        )
      `;

      particle.style.opacity = opacity;
    });

    if (time < duration) {
      flight.frame =
        requestAnimationFrame(render);
    } else {
      // Оставляем пламя в конечной точке
      // до подтверждения посадки.

      flight.frame = null;
    }
  };

  // Первый кадр рисуем сразу, чтобы не возникло
  // промежутка между исчезновением и вылетом.

  render(start);

  return duration;
}

// ==========================================
// ПОСАДКА ПЛАМЕНИ
// ==========================================

finishStageFlight() {
  const flight = this.stageFlight;

  if (!flight) return;

  const target = flight.target;

  this.stopStageFlight();

  if (
    !target.isConnected ||
    !target.classList.contains("is-filled")
  ) {
    return;
  }

  // Короткая вспышка и мягкая посадка.

  target.animate(
    [
      {
        transform: "scale(1)",

        filter:
          "brightness(1.8) " +
          "drop-shadow(0 0 15px #79dcff)"
      },

      {
        transform: "scale(1.2)",

        filter:
          "brightness(1.5) " +
          "drop-shadow(0 0 10px #79dcff)",

        offset: 0.25
      },

      {
        transform: "scale(1)",

        filter:
          "drop-shadow(0 0 3px rgba(121,220,255,0.65)) " +
          "drop-shadow(0 0 7px rgba(121,220,255,0.3))"
      }
    ],
    {
      duration: 320,
      easing: "ease-out"
    }
  );
}

// ==========================================
// ФИНАЛЬНАЯ ВОЛНА ЗАВЕРШЕНИЯ КОМНАТЫ
// ==========================================

playRoomCompletion() {
  if (!this.roomProgress) return;

  if (
    this.roomProgressCompleted !==
    this.roomProgressTotal
  ) {
    return;
  }

  // ========================================
  // НАСТРОЙКИ ВОЛНЫ
  // ========================================

  const delayBeforeWave = 320;
  const pulseDuration = 430;
  const pulseDelay = 110;
  const peakScale = 1.3;

  const slots = Array.from(
    this.roomProgress.children
  );

  // Последовательное увеличение огоньков
  // слева направо.

  slots.forEach((slot, index) => {
    if (!slot.classList.contains("is-filled")) {
      return;
    }

    slot.animate(
      [
        {
          transform: "scale(1)"
        },

        {
          transform: `scale(${peakScale})`,
          offset: 0.5
        },

        {
          transform: "scale(1)"
        }
      ],

      {
        duration: pulseDuration,

        delay:
          delayBeforeWave +
          index * pulseDelay,

        easing: "ease-in-out",
        fill: "none"
      }
    );
  });
}

// ==========================================
// ОСТАНОВКА ПЕРЕЛЁТА И ОЧИСТКА
// ==========================================

stopStageFlight(id) {
  const flight = this.stageFlight;

  if (!flight) return;

  if (id !== undefined && flight.id !== id) {
    return;
  }

  cancelAnimationFrame(flight.frame);

  flight.flame.remove();

  flight.trail.forEach((particle) => {
    particle.remove();
  });

  this.stageFlight = null;
}

// ==========================================
// ОЧИСТКА СОДЕРЖИМОГО БЕЗ УДАЛЕНИЯ ПАНЕЛИ
// ==========================================

emptyModule(id) {
  const module = this.modules.get(id);

  if (!module) return;

this.stopStageFlight(id);

if (module.element.classList.contains("is-empty")) {
  return;
}

module.pickupAnimation?.cancel();

  module.element
    .getAnimations({ subtree: true })
    .forEach((animation) => {
      animation.cancel();
    });

  module.element.classList.add("is-empty");

module.element.classList.remove(
  "is-finishing",
  "is-appearing",
  "is-complete",
  "is-final-active",
  "is-transferring",
  "has-colored-segments"
);

module.finalIconActive = false;

// Удаляем старые деления, чтобы новый этап
// не наследовал их визуальное состояние.

module.progress.replaceChildren();

module.value.textContent = "";

module.current = null;
module.total = null;
module.coloredSignature = null;
}

// ==========================================
// ПОЯВЛЕНИЕ НОВОГО СОДЕРЖИМОГО
// ==========================================

showModuleContent(id) {
  const module = this.modules.get(id);

  if (!module) return;

  const element = module.element;

  if (!element.classList.contains("is-empty")) {
    return;
  }

  element.classList.remove("is-empty");

  element.classList.add("is-appearing");

  const content = element.querySelector(
    ".game-hud-content"
  );

  content.addEventListener(
    "animationend",
    () => {
      element.classList.remove("is-appearing");
    },
    { once: true }
  );
}

// ==========================================
// ПЛАВНОЕ УДАЛЕНИЕ ПАНЕЛИ
// ==========================================

fadeOutModule(id, duration = 580, delay = 100) {
  const module = this.modules.get(id);

  if (!module) return;

  const element = module.element;

  // Не запускаем повторное исчезновение.

  if (element.classList.contains("is-retiring")) {
    return;
  }

  element.classList.add("is-retiring");

  const animation = element.animate(
    [
      {
        opacity: 1
      },

      {
        opacity: 0
      }
    ],

    {
      duration,
      delay,
      easing: "ease-in-out",
      fill: "forwards"
    }
  );

  animation.onfinish = () => {
    // Проверяем, что за время анимации
    // комната не была перезапущена.

    if (this.modules.get(id) === module) {
      this.removeModule(id);
    }
  };
}

  // ==========================================
  // УДАЛЕНИЕ МОДУЛЯ
  // ==========================================

 removeModule(id) {
  const module = this.modules.get(id);

  if (!module) return;
  this.stopStageFlight(id);


  module.pickupAnimation?.cancel();

  module.element
    .getAnimations({ subtree: true })
    .forEach((animation) => {
      animation.cancel();
    });

  module.element.remove();

  this.modules.delete(id);
}

  // ==========================================
  // ПОЛНАЯ ОЧИСТКА HUD
  // ==========================================

clear() {
  for (const id of this.modules.keys()) {
    this.removeModule(id);
  }

  this.removeRoomProgress();

  this.root.replaceChildren();
}
}