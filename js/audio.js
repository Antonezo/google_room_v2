export class AudioManager {
  constructor() {
    this.ctx = null;
    this.sfxGainNode = null;
    this.uiGainNode = null;
    this.musicGainNode = null; // <-- ДОБАВИЛИ КАНАЛ ДЛЯ МУЗЫКИ
    // Фоновая музыка комнаты.
this.roomMusic = null;
this.roomMusicFadeGain = null;
this.roomMusicState = "stop";
this.roomMusicStopTimer = null;
// Атмосферный фон лаборатории.
this.labAmbience = null;
this.labAmbienceBuffer = null;
this.labAmbienceVolume = 0.28;
this.ambienceGainNode = null;
this.ambienceVolume = 0.25;
// Случайные атмосферные события.

this.labEventNextTime = null;
this.labEventRoomId = null;

this.labEventBuffers = {};
this.labEventBags = {};
this.labEventSource = null;

// Индивидуальные настройки комнат.

this.labEventConfigs = {
  1: {
minInterval: 6,
maxInterval: 10,

// Общая громкость случайных звуков.
volume: 1.2,

    sounds: [
      { id: "lab-event-01", volume: 1.00, cutoff: 1800 },
      { id: "lab-event-02", volume: 1.25, cutoff: 1800 },
      { id: "lab-event-03", volume: 1.45, cutoff: 1800 },
      { id: "lab-event-04", volume: 1.00, cutoff: 1800 },
      { id: "lab-event-05", volume: 2.80, cutoff: 1800 },
      { id: "lab-event-06", volume: 0.75, cutoff: 1800 },
      { id: "lab-event-07", volume: 0.95, cutoff: 1800 }
    ]
  }
};
    this.noiseBuffer = null;
    this.lastHitTime = 0;
    this.sfxVolume = 0.5;
    this.isMenuMuted = true;

    // Хранилище для звуков интерфейса
this.uiBuffers = {
  mouse_menu: null,
  start: null,
  click: null,
  pop: null,
  wake: null,
  connection: null,
  error: null,
  lamps: null,
biosClick: null,
openDoor: null,
elevatorDoorOpen: null,
elevatorDoorClose: null,
boxSlide: null,
shelfMove: null,
cubeImpact: null,
stage4Confirm: null,
elevatorEnergy: null,
crystalCollect: null,
flameCollect: null,
flameSpawn: null,
exitCrystalSpawn: null,
exitCrystalCollect: null,
platformRise: null,
platformLower: null,
shelfExtend: null,
shelfRetract: null,
borderUnlock: null,
borderRise: null,
borderLower: null,
borderLock: null,
};

this.currentOpenDoorSound = null;
this.currentBoxSlideSound = null;
this.boxSlideGain = null;
this.boxSlideStopTimer = null;
this.initPromise = null;
this.soundTags = [
  "rubber",
  "plastic",
  "metal",
  "marble",
  "wood",
  "ceramic",
  "red_cube",
  "metal_floor",
  "rubber_platform",
];
    this.materialPools = {};
    for (const tag of this.soundTags) {
      this.materialPools[tag] = { impacts: [], slide: null, lastIndex: -1 };
    }
this.currentSlideMaterial = null;
    this.spatialWorld = null;
    this.listenerBody = null;
    this._rayResult = null;
  }

setSpatialContext(world, listenerBody, raycastResult = null) {
    this.spatialWorld = world;
    this.listenerBody = listenerBody;
    if (raycastResult) {
      this._rayResult = raycastResult;
    }
  }

  getSpatialParams(sourceBody) {
    if (
      !this.spatialWorld ||
      !this.listenerBody ||
      !sourceBody ||
      sourceBody === this.listenerBody
    ) {
      return { gainScale: 1.0, occluded: false };
    }

    const from = this.listenerBody.position;
    const to = sourceBody.position;

    // 1. Затухание от расстояния (до 6 м — 100%, к 40 м падает до 15%)
    const dist = from.distanceTo(to);
    const gainScale = Math.max(0.15, Math.min(1.0, 1.0 - (dist - 6) / 34));

    // 2. Проверка преграды (стены) между шаром игрока и источником звука
    let occluded = false;
   if (this.spatialWorld.raycastClosest && this._rayResult){
      const rayFrom = from.clone();
      const rayTo = to.clone();
      rayFrom.y += 0.2;
      rayTo.y += 0.2;

      const result = this._rayResult || {};
      if (result.reset) result.reset();

      this.spatialWorld.raycastClosest(
        rayFrom,
        rayTo,
        { skipBackfaces: true },
        result,
      );

      if (
        result.hasHit &&
        result.body &&
        result.body !== sourceBody &&
        result.body !== this.listenerBody &&
        result.body.mass === 0
      ) {
        occluded = true;
      }
    }

    return {
      gainScale: occluded ? gainScale * 0.45 : gainScale,
      occluded,
    };
  }
  // 1. Просыпаемся (теперь только один асинхронный метод)
  async resumeContext() {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch (e) {
        console.warn("Аудио-контекст заблокирован браузером");
      }
    }
  }

  // 2. Создаем узлы и запускаем загрузку
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();

    // Канал звуковых эффектов игры (мячики, вентиляторы)
    this.sfxGainNode = this.ctx.createGain();
    this.sfxGainNode.gain.value = 0;
    this.sfxGainNode.connect(this.ctx.destination);
    // Независимый канал атмосферы.
this.ambienceGainNode = this.ctx.createGain();
this.ambienceGainNode.gain.value = 0;
this.ambienceGainNode.connect(this.ctx.destination);

    // Канал звуков интерфейса (клики, сканирование)
    this.uiGainNode = this.ctx.createGain();
    this.uiGainNode.gain.value = this.sfxVolume * 0.15;
    this.uiGainNode.connect(this.ctx.destination);

    // Канал для фоновой музыки
    this.musicGainNode = this.ctx.createGain();
    this.musicGainNode.gain.value = 0.5; // Громкость по умолчанию
    this.musicGainNode.connect(this.ctx.destination);

    const bs = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bs, this.ctx.sampleRate);
    const d = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bs; i++) d[i] = Math.random() * 2 - 1;
    // Подготавливаем акустику лаборатории.

    this.ensureLaboratoryReverb();
    this.initPromise = this.loadUISounds();
  }

  // 3. Управление громкостью (теперь здесь всё правильно)
  setSfxVolume(volume) {
    this.sfxVolume = volume;
    // Громкость игры
    if (this.sfxGainNode && !this.isMenuMuted) {
      this.sfxGainNode.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.1);
    }
    // Громкость интерфейса
    if (this.uiGainNode) {
      this.uiGainNode.gain.setTargetAtTime(
        volume * 0.5,
        this.ctx.currentTime,
        0.1,
      );
    }
  }

  setAmbienceVolume(volume) {
  this.ambienceVolume = Math.max(
    0,
    Math.min(1, volume)
  );

  if (this.ambienceGainNode && !this.isMenuMuted) {
    this.ambienceGainNode.gain.setTargetAtTime(
      this.ambienceVolume * 0.7,
      this.ctx.currentTime,
      0.1
    );
  }
}

  setMusicVolume(volume) {
    if (this.musicGainNode) {
      // Плавно меняем громкость музыки
      this.musicGainNode.gain.setTargetAtTime(
        volume,
        this.ctx.currentTime,
        0.1,
      );
    }
  }

  // ==========================================
// ФОНОВАЯ МУЗЫКА ROOM 1
// ==========================================

updateRoomMusic(state) {
  if (this.roomMusicState === state) return;

  // Создаём проигрыватель только при первом
  // реальном запуске музыки.

  if (!this.roomMusic) {
    if (state !== "play") return;
    if (!this.ctx || !this.musicGainNode) return;

    const music = new Audio();

    music.preload = "none";
    music.loop = true;
    music.src = "audio/room1-music.mp3";

    const source =
      this.ctx.createMediaElementSource(music);

    const fadeGain = this.ctx.createGain();

    fadeGain.gain.value = 0;

    source.connect(fadeGain);
    fadeGain.connect(this.musicGainNode);

    this.roomMusic = music;
    this.roomMusicFadeGain = fadeGain;
  }

  this.roomMusicState = state;

  const music = this.roomMusic;
  const gain = this.roomMusicFadeGain.gain;
  const t = this.ctx.currentTime;

  clearTimeout(this.roomMusicStopTimer);
  this.roomMusicStopTimer = null;

  gain.cancelScheduledValues(t);
  gain.setValueAtTime(gain.value, t);

  // Воспроизведение с плавным нарастанием.

  if (state === "play") {
gain.setValueAtTime(0, t);
gain.setValueAtTime(0, t + 3.0);

gain.linearRampToValueAtTime(
  0.15,
  t + 18.0
);

    music.play().catch((error) => {
      console.warn("[MUSIC]", error);

      // Повторяем попытку после действия игрока,
      // если браузер заблокировал автовоспроизведение.
      if (error.name === "NotAllowedError") {
        document.addEventListener("click", () => {
          if (this.roomMusicState === "play") {
            this.roomMusicState = "pause";
            this.updateRoomMusic("play");
          }
        }, { once: true });
      }
    });

    return;
  }

  // Пауза с сохранением позиции композиции.

  if (state === "pause") {
    music.pause();
    gain.setValueAtTime(0, t);
    return;
  }

  // Плавное затухание при выходе из комнаты.

  if (state === "fade") {
    gain.linearRampToValueAtTime(
      0,
      t + 1.8
    );

    this.roomMusicStopTimer = setTimeout(() => {
      music.pause();
      music.currentTime = 0;
      this.roomMusicStopTimer = null;
    }, 1800);

    return;
  }

  // Полная остановка.

  music.pause();
  music.currentTime = 0;
  gain.setValueAtTime(0, t);
}

// ==========================================
// АТМОСФЕРНЫЙ ФОН ЛАБОРАТОРИИ
// ==========================================

// ==========================================
// ЭХО АТМОСФЕРНЫХ СОБЫТИЙ
// ==========================================

createLabEventEcho(output) {
  const ctx = this.ctx;

  const input = ctx.createGain();
  const convolver = ctx.createConvolver();
  const damping = ctx.createBiquadFilter();
  const wetGain = ctx.createGain();

  // Продолжительность акустического хвоста.
  const duration = 3.5;

  const length = Math.floor(
    ctx.sampleRate * duration
  );

  const impulse = ctx.createBuffer(
    2,
    length,
    ctx.sampleRate
  );

  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);

    let noise = 0;

    for (let i = 0; i < length; i++) {
      const progress = i / length;

      noise += (
        Math.random() * 2 - 1 - noise
      ) * 0.3;

      const attack = Math.min(
        1,
        i / (ctx.sampleRate * 0.04)
      );

      const decay = Math.pow(
        1 - progress,
        3.0
      );

      data[i] = noise * decay * attack;
    }
  }

  convolver.buffer = impulse;
  convolver.normalize = true;

  damping.type = "lowpass";
  damping.frequency.value = 1600;
  damping.Q.value = 0.5;

  input.gain.value = 1.0;
  wetGain.gain.value = 0.65;

  input.connect(convolver);
  convolver.connect(damping);
  damping.connect(wetGain);
  wetGain.connect(output);

  return {
    input,
    convolver,
    damping,
    wetGain
  };
}

// ==========================================
// ПРОСТРАНСТВЕННЫЙ ЗВУК ВЕНТИЛЯЦИИ
// ==========================================

createVentilationPanner(position, rolloff = 0.65) {
  const panner = this.ctx.createPanner();

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = 10.0;
  panner.maxDistance = 45.0;
  panner.rolloffFactor = rolloff;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  return panner;
}

startLabAmbience(ventilationPanels = []) {
  if (this.labAmbience) return;

  if (
    !this.ctx ||
    !this.sfxGainNode ||
    this.ctx.state !== "running"
  ) return;

  const ctx = this.ctx;
  const now = ctx.currentTime;

  // Общая громкость атмосферного фона.

  const master = ctx.createGain();

  master.gain.value = 0;
master.connect(this.ambienceGainNode);

  // Независимый канал атмосферных событий.

const eventsMaster = ctx.createGain();

eventsMaster.gain.value = 1;
eventsMaster.connect(this.ambienceGainNode);

const eventEcho = this.createLabEventEcho(
  eventsMaster
);

  // ==========================================
  // СЛОЙ 1 — ГЛУХОЙ ТЕХНИЧЕСКИЙ ГУЛ
  // ==========================================

  const hum = ctx.createOscillator();
  const humGain = ctx.createGain();

  hum.type = "sine";
  hum.frequency.value = 58;
  humGain.gain.value = 0.12;

  hum.connect(humGain);
  humGain.connect(master);

  // ==========================================
  // СЛОЙ 2 — ДВИЖЕНИЕ ВОЗДУХА
  // ==========================================

  // Буфер создаётся только один раз.

  if (!this.labAmbienceBuffer) {
    const loopLength = ctx.sampleRate * 8;
const overlap = Math.floor(ctx.sampleRate * 0.25);
const length = loopLength + overlap;

    const buffer = ctx.createBuffer(
      1,
      length,
      ctx.sampleRate
    );

    const data = buffer.getChannelData(0);

    let last = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;

      last = (last + 0.02 * white) / 1.02;

      data[i] = last * 2.5;
    }

// Бесшовное соединение начала и конца шума.

for (let i = 0; i < overlap; i++) {
  const progress = i / (overlap - 1);

  const fadeIn = Math.sin(
    progress * Math.PI / 2
  );

  const fadeOut = Math.cos(
    progress * Math.PI / 2
  );

  data[i] =
    data[i] * fadeIn +
    data[loopLength + i] * fadeOut;
}

    this.labAmbienceBuffer = buffer;
  }

  const air = ctx.createBufferSource();
  const airFilter = ctx.createBiquadFilter();
  const airGain = ctx.createGain();

air.buffer = this.labAmbienceBuffer;
air.loop = true;
air.loopStart = 0;
air.loopEnd = 8;

  airFilter.type = "bandpass";
  airFilter.frequency.value = 320;
  airFilter.Q.value = 0.65;

  airGain.gain.value = 0.35;

air.connect(airFilter);
airFilter.connect(airGain);

// Пространственные источники шума воздуха.

const ventilationNodes = {};

if (ventilationPanels.length > 0) {
  ventilationPanels.forEach((panel, index) => {
    const panner = this.createVentilationPanner(
      panel.position,
      0.65
    );

    const gain = ctx.createGain();

    gain.gain.value =
      1.5 / ventilationPanels.length;

    airGain.connect(panner);
    panner.connect(gain);
    gain.connect(master);

    ventilationNodes[`ventPanner${index}`] = panner;
    ventilationNodes[`ventGain${index}`] = gain;
  });
} else {
  airGain.connect(master);
}

  // ==========================================
  // МЕДЛЕННЫЕ КОЛЕБАНИЯ ПОТОКА ВОЗДУХА
  // ==========================================

  const modulation = ctx.createOscillator();
  const modulationGain = ctx.createGain();

  modulation.type = "sine";
  modulation.frequency.value = 0.07;

  modulationGain.gain.value = 0.035;

  modulation.connect(modulationGain);
  modulationGain.connect(airGain.gain);

  hum.start(now);
  air.start(now);
  modulation.start(now);

  // Очень плавное появление фона.

  master.gain.setValueAtTime(0, now);

  master.gain.linearRampToValueAtTime(
    this.labAmbienceVolume,
    now + 5.0
  );

this.labAmbience = {
  master,
  eventsMaster,
echoInput: eventEcho.input,
echoConvolver: eventEcho.convolver,
echoDamping: eventEcho.damping,
echoWetGain: eventEcho.wetGain,
  hum,
    humGain,
    air,
    airFilter,
    airGain,
    modulation,
    modulationGain,
    ...ventilationNodes
  };

  this.labVentilationPositions =
    ventilationPanels.map(panel => ({
      x: panel.position.x,
      y: panel.position.y,
      z: panel.position.z
    }));
}

// ==========================================
// ОСТАНОВКА АТМОСФЕРНОГО ФОНА
// ==========================================

stopLabAmbience(duration = 0.8) {
  if (!this.labAmbience || !this.ctx) return;

  const nodes = this.labAmbience;
  const now = this.ctx.currentTime;

  this.labAmbience = null;

const gain = nodes.master.gain;


const currentVolume = gain.value;

gain.cancelScheduledValues(now);

gain.setValueAtTime(currentVolume, now);

gain.linearRampToValueAtTime(
  0,
  now + duration
);

  // Затухание случайных атмосферных звуков.

const eventsGain = nodes.eventsMaster.gain;

eventsGain.cancelAndHoldAtTime(now);

eventsGain.linearRampToValueAtTime(
  0,
  now + duration
);

  const stopTime = now + duration + 0.05;

  // Останавливаем текущее атмосферное событие.

if (this.labEventSource) {
  this.labEventSource.stop(stopTime);
  this.labEventSource = null;
}

  nodes.air.onended = () => {
    for (const node of Object.values(nodes)) {
      node.disconnect();
    }
  };

  nodes.hum.stop(stopTime);
  nodes.air.stop(stopTime);
  nodes.modulation.stop(stopTime);
}

// ==========================================
// СЛУЧАЙНЫЕ АТМОСФЕРНЫЕ СОБЫТИЯ
// ==========================================

updateLabEvents(roomId, allowed) {
  const config = this.labEventConfigs[roomId];

  if (
    !config ||
    !this.labAmbience ||
    !this.ctx ||
    this.ctx.state !== "running"
  ) {
    this.labEventNextTime = null;
    this.labEventRoomId = null;
    return;
  }

  const now = this.ctx.currentTime;

  if (this.labEventRoomId !== roomId) {
    this.labEventRoomId = roomId;
    this.labEventNextTime = null;
  }

  // Не запускаем звуки во время
  // важных игровых событий.

  if (!allowed) {
    if (
      this.labEventNextTime !== null &&
      now >= this.labEventNextTime
    ) {
      this.labEventNextTime = now + 2;
    }

    return;
  }

  const getDelay = () =>
    config.minInterval +
    Math.random() *
    (config.maxInterval - config.minInterval);

  if (this.labEventNextTime === null) {
    this.labEventNextTime = now + getDelay();
    return;
  }

  if (now < this.labEventNextTime) return;

  // Не накладываем звуки друг на друга.

  if (this.labEventSource) return;

  // Индивидуальная очередь для каждой комнаты.

  if (!this.labEventBags[roomId]) {
    this.labEventBags[roomId] = {
      remaining: [],
      last: null
    };
  }

  const bag = this.labEventBags[roomId];

  // ==========================================
  // SHUFFLE BAG — ПЕРЕМЕШИВАНИЕ БЕЗ ПОВТОРОВ
  // ==========================================

  if (bag.remaining.length === 0) {
    bag.remaining = config.sounds.filter(
      sound => this.labEventBuffers[sound.id]
    );

    // Перемешиваем весь набор.

    for (let i = bag.remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));

      [bag.remaining[i], bag.remaining[j]] =
        [bag.remaining[j], bag.remaining[i]];
    }

    // Исключаем повтор на границе двух циклов.

    if (
      bag.remaining.length > 1 &&
      bag.remaining[0].id === bag.last
    ) {
      const j = 1 + Math.floor(
        Math.random() * (bag.remaining.length - 1)
      );

      [bag.remaining[0], bag.remaining[j]] =
        [bag.remaining[j], bag.remaining[0]];
    }
  }

  if (!bag.remaining.length) {
    this.labEventNextTime = now + getDelay();
    return;
  }

  const sound = bag.remaining.shift();

  bag.last = sound.id;

  const duration = this.playLabEvent(
    sound,
    config.volume
  );

  // Интервал отсчитывается после окончания звука.

  this.labEventNextTime =
    now + duration + getDelay();
}

// ==========================================
// ГЕНЕРАЦИЯ АТМОСФЕРНЫХ ЗВУКОВ
// ==========================================

playLabEvent(sound, volume = 1.0) {
  if (!this.ctx || !this.labAmbience) return 0;

  const buffer = this.labEventBuffers[sound.id];

  if (!buffer) return 0;

  const ctx = this.ctx;
  const now = ctx.currentTime;

  const source = ctx.createBufferSource();
  const wallFilter = ctx.createBiquadFilter();
  const eventGain = ctx.createGain();
 const positions = this.labVentilationPositions || [];

const position = positions.length
  ? positions[
      Math.floor(Math.random() * positions.length)
    ]
  : null;

const pan = position
  ? this.createVentilationPanner(position, 0.45)
  : ctx.createStereoPanner();

  source.buffer = buffer;

  // Небольшой случайный разброс скорости.

  const rate = 0.94 + Math.random() * 0.12;

  source.playbackRate.value = rate;

  // Приглушение звука стенами.

  wallFilter.type = "lowpass";

  wallFilter.frequency.value =
    sound.cutoff * (0.85 + Math.random() * 0.3);

  wallFilter.Q.value = 0.6;

  // Индивидуальная и случайная громкость.

  eventGain.gain.value =
    volume *
    sound.volume *
    (0.85 + Math.random() * 0.3);

// Случайное направление используется только
// при отсутствии вентиляционных решёток.

if (!position) {
  pan.pan.value =
    (Math.random() * 2 - 1) * 0.8;
}

  source.connect(wallFilter);
  wallFilter.connect(eventGain);
  eventGain.connect(pan);

  pan.connect(this.labAmbience.eventsMaster);
  // Отражения в технических помещениях.

pan.connect(this.labAmbience.echoInput);

  this.labEventSource = source;

  source.onended = () => {
    source.disconnect();
    wallFilter.disconnect();
    eventGain.disconnect();
    pan.disconnect();

    if (this.labEventSource === source) {
      this.labEventSource = null;
    }
  };

  console.log(
    "[LAB EVENT]",
    sound.id,
    "Volume:",
    eventGain.gain.value.toFixed(2)
  );

  source.start(now);

  return buffer.duration / rate;
}

  playScanSound() {
    if (!this.uiBuffers.connection || !this.ctx) return;

    // На всякий случай останавливаем предыдущий, если он вдруг играет
    this.stopScanSound();

    const source = this.ctx.createBufferSource();
    source.buffer = this.uiBuffers.connection;
    source.connect(this.uiGainNode);
    source.start(0);

    // Сохраняем ссылку на этот звук, чтобы потом его убить
    this.currentScanSound = source;
  }

  stopScanSound() {
    if (this.currentScanSound) {
      try {
        this.currentScanSound.stop();
        this.currentScanSound.disconnect();
      } catch (e) {
        // Игнорируем ошибку
      }
      this.currentScanSound = null;
    }
  }

    async playOpenDoor() {
    await this.resumeContext();

    if (!this.ctx || this.ctx.state === "suspended") {
      console.warn("🔇 Звук двери заблокирован браузером. Нужен клик по странице.");
      return;
    }

    if (this.initPromise) await this.initPromise;

    if (!this.uiBuffers.openDoor) {
      console.warn('⚠️ Звук "openDoor" не найден или не загружен!');
      return;
    }

    // Если игровой канал ещё приглушён меню — быстро включаем его.
    if (this.isMenuMuted && this.fadeIn) {
      this.fadeIn(0.08);
    }

    this.stopOpenDoor();

    const source = this.ctx.createBufferSource();
    source.buffer = this.uiBuffers.openDoor;

    source.connect(this.sfxGainNode || this.ctx.destination);
    source.start(0);

    this.currentOpenDoorSound = source;

    source.onended = () => {
      if (this.currentOpenDoorSound === source) {
        this.currentOpenDoorSound = null;
      }
    };
  }

  stopOpenDoor() {
    if (!this.currentOpenDoorSound) return;

    try {
      this.currentOpenDoorSound.stop();
      this.currentOpenDoorSound.disconnect();
    } catch (e) {
      // Игнорируем: звук мог уже закончиться.
    }

    this.currentOpenDoorSound = null;
  }

getSlideBufferForMaterial(material = "rubber") {
    const pool = this.materialPools?.[material];
    return pool?.slide || this.uiBuffers.boxSlide;
  }

  async startBoxSlideLoop(material = "rubber") {
    await this.resumeContext();

    if (!this.ctx || this.ctx.state === "suspended") return;
    if (this.initPromise) await this.initPromise;

    const buffer = this.getSlideBufferForMaterial(material);
    if (!buffer) return;

    if (this.isMenuMuted && this.fadeIn) {
      this.fadeIn(0.08);
    }

    // Если начал скользить объект из другого материала — плавно перезапускаем сэмпл
    if (this.currentBoxSlideSound && this.currentSlideMaterial !== material) {
      this.stopBoxSlide();
    }

    if (this.currentBoxSlideSound) return;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

   source.connect(gain); // вместо source.connect(filter); filter.connect(gain);
    gain.connect(this.sfxGainNode || this.ctx.destination);

    // Временный тест начала звука красного кубика.
const startOffset = material === "red_cube" ? 0.75 : 0;

source.start(0, startOffset);

this.currentBoxSlideSound = source;
    this.boxSlideFilter = filter;
    this.boxSlideGain = gain;
    this.currentSlideMaterial = material;
  }

async updateBoxSlide(intensity = 0, material = "rubber", sourceBody = null) {
    if (!this.ctx) {
      if (intensity > 0.002) {
        await this.resumeContext();
      } else {
        return;
      }
    }

    if (!this.ctx) return;

    const safeIntensity = Math.max(0, Math.min(1, intensity));
    const t = this.ctx.currentTime;

    if (safeIntensity > 0.002) {
      if (this.boxSlideStopTimer) {
        clearTimeout(this.boxSlideStopTimer);
        this.boxSlideStopTimer = null;
      }

      const wasStopped = !this.currentBoxSlideSound;
      await this.startBoxSlideLoop(material);

      const spatial = this.getSpatialParams(sourceBody);

      if (this.boxSlideGain) {
        // Более отзывчивая кривая громкости (0.8 вместо 1.35), чтобы тихое скольжение сразу было слышно
     
const slideVolumeMultiplier =
  material === "red_cube" ? 2.0 : 1.0;

const curvedVolume =
  Math.pow(safeIntensity, 0.8) *
  0.85 *
  spatial.gainScale *
  slideVolumeMultiplier;


        if (wasStopped) {
          // Мгновенный старт звука без задержки на нарастание
          this.boxSlideGain.gain.cancelScheduledValues(t);
          this.boxSlideGain.gain.setValueAtTime(curvedVolume, t);
        } else {
          this.boxSlideGain.gain.setTargetAtTime(curvedVolume, t, 0.03);
        }
      }

      if (this.currentBoxSlideSound) {
        this.currentBoxSlideSound.playbackRate.setTargetAtTime(1.0, t, 0.06);
      }

      if (this.boxSlideFilter) {
        const rawFreq = 1200 + Math.pow(safeIntensity, 1.1) * 3300;
        const targetFreq = spatial.occluded ? Math.min(rawFreq, 380) : rawFreq;
        this.boxSlideFilter.frequency.setTargetAtTime(targetFreq, t, 0.05);
      }

      return;
    }

    if (this.boxSlideGain) {
      this.boxSlideGain.gain.setTargetAtTime(0, t, 0.06);
    }

    if (!this.boxSlideStopTimer) {
      this.boxSlideStopTimer = setTimeout(() => {
        this.stopBoxSlide();
      }, 220);
    }
  }

  stopBoxSlide() {
    if (this.boxSlideStopTimer) {
      clearTimeout(this.boxSlideStopTimer);
      this.boxSlideStopTimer = null;
    }

    if (this.currentBoxSlideSound) {
      try {
        this.currentBoxSlideSound.stop();
        this.currentBoxSlideSound.disconnect();
      } catch (e) {}
    }

    if (this.boxSlideFilter) {
      try {
        this.boxSlideFilter.disconnect();
      } catch (e) {}
    }

    if (this.boxSlideGain) {
      try {
        this.boxSlideGain.disconnect();
      } catch (e) {}
    }

    this.currentBoxSlideSound = null;
    this.boxSlideFilter = null;
    this.boxSlideGain = null;
    this.currentSlideMaterial = null;
  }

  async playShelfMove(volume = 0.42) {
  await this.resumeContext();

  if (
    !this.ctx ||
    this.ctx.state === "suspended"
  ) {
    return;
  }

  if (this.initPromise) {
    await this.initPromise;
  }

  const buffer =
    this.uiBuffers.shelfMove;

  if (!buffer) {
    console.warn(
      '⚠️ Звук "shelfMove" не найден или не загружен!',
    );

    return;
  }

  // На случай, если игровой канал ещё приглушён меню.
  if (
    this.isMenuMuted &&
    this.fadeIn
  ) {
    this.fadeIn(0.08);
  }

  const source =
    this.ctx.createBufferSource();

  const gain =
    this.ctx.createGain();

  source.buffer = buffer;

  gain.gain.value =
    Math.max(
      0,
      Math.min(1, volume),
    );

  source.connect(gain);

  gain.connect(
    this.sfxGainNode ||
      this.ctx.destination,
  );

  source.start(0);

  source.onended = () => {
    try {
      source.disconnect();
      gain.disconnect();
    } catch (e) {
      // Уже отключён.
    }
  };
}


async playStage4Confirm(volume = 0.35) {
  await this.resumeContext();

  if (!this.ctx || this.ctx.state !== "running") return;
  if (this.initPromise) await this.initPromise;

  const buffer = this.uiBuffers.stage4Confirm;
  if (!buffer) {
    console.warn('Звук "stage4Confirm" не загружен!');
    return;
  }

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();

  source.buffer = buffer;
  gain.gain.value = Math.max(0, Math.min(1, volume));

  source.connect(gain);
  gain.connect(this.sfxGainNode);

  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };

  source.start();
}


pickImpactBuffer(material = "rubber", fallbackMaterial = null) {
    let pool = this.materialPools?.[material];
    if ((!pool || pool.impacts.length === 0) && fallbackMaterial) {
      pool = this.materialPools?.[fallbackMaterial];
    }

    if (pool && pool.impacts.length > 0) {
      if (pool.impacts.length === 1) return pool.impacts[0];

      let idx = Math.floor(Math.random() * pool.impacts.length);
      if (idx === pool.lastIndex) {
        idx = (idx + 1) % pool.impacts.length;
      }
      pool.lastIndex = idx;
      return pool.impacts[idx];
    }

    return this.uiBuffers.cubeImpact;
  }


  
ensureRoomEcho() {
    if (this.roomEchoInput || !this.ctx) return;

    this.roomEchoInput = this.ctx.createGain();
    this.roomEchoInput.gain.value = 0.28;

    const delay = this.ctx.createDelay(1.0);
    delay.delayTime.value = 0.085;

    const damping = this.ctx.createBiquadFilter();
    damping.type = "lowpass";
    damping.frequency.value = 1800;

    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.22;

    this.roomEchoInput.connect(delay);
    delay.connect(damping);
    damping.connect(this.sfxGainNode || this.ctx.destination);
    damping.connect(feedback);
    feedback.connect(delay);
  }

    // ==========================================
  // АКУСТИЧЕСКАЯ РЕВЕРБЕРАЦИЯ ЛАБОРАТОРИИ
  // ==========================================

  ensureLaboratoryReverb() {

    if (this.laboratoryReverb || !this.ctx) return;

    // Продолжительность акустического хвоста.

    const duration = 1.6;

    // Задержка первых отражений.

    const preDelay = 0.025;

    const sampleRate = this.ctx.sampleRate;

    const length = Math.floor(
      sampleRate * duration
    );

    const delaySamples = Math.floor(
      sampleRate * preDelay
    );

    const impulse = this.ctx.createBuffer(
      2,
      length,
      sampleRate
    );

    // Создаём стереофонический импульсный отклик.

    for (let channel = 0; channel < 2; channel++) {

      const data = impulse.getChannelData(channel);

      let filteredNoise = 0;

      for (let i = delaySamples; i < length; i++) {

        const progress =
          (i - delaySamples) /
          (length - delaySamples);

        const noise = Math.random() * 2 - 1;

        // Смягчаем высокочастотные отражения.

        filteredNoise +=
          (noise - filteredNoise) * 0.35;

        // Плавное затухание отражений.

        const decay = Math.pow(
          1 - progress,
          3.0
        );

        // Плавное формирование акустического хвоста.

        const attack = Math.min(
          1,
          (i - delaySamples) /
          (sampleRate * 0.025)
        );

        data[i] =
          filteredNoise * decay * attack;
      }
    }

    const convolver = this.ctx.createConvolver();

    convolver.normalize = true;
    convolver.buffer = impulse;

    convolver.connect(this.sfxGainNode);

    this.laboratoryReverb = convolver;
  }

  // ==========================================
// ДЛИННОЕ ЭХО ЭНЕРГЕТИЧЕСКИХ ЭФФЕКТОВ
// ==========================================

ensureEnergyEcho() {

  if (this.energyEchoInput || !this.ctx) return;

  this.energyEchoInput = this.ctx.createGain();
  this.energyEchoInput.gain.value = 0.40;

  const delay = this.ctx.createDelay(2.0);
  delay.delayTime.value = 0.18;

  const damping = this.ctx.createBiquadFilter();
  damping.type = "lowpass";
  damping.frequency.value = 3200;

  const feedback = this.ctx.createGain();
  feedback.gain.value = 0.52;

  this.energyEchoInput.connect(delay);

  delay.connect(damping);

  damping.connect(this.sfxGainNode);

  damping.connect(feedback);
  feedback.connect(delay);
}

  async playCubeImpact(
    impactSpeed = 1,
    {
      objectMaterial = "rubber",
      soundTag = null,
      surfaceMaterial = "ceramic",
      pitchMultiplier = 1.0,
      isSlowMo = false,
      sourceBody = null,
    } = {},
  ) {
    await this.resumeContext();

    if (!this.ctx || this.ctx.state === "suspended") return;
    if (this.initPromise) await this.initPromise;

    const primaryTag = soundTag || objectMaterial;

    const objBuffer = this.pickImpactBuffer(primaryTag, objectMaterial);
const surfBuffer = this.pickImpactBuffer(surfaceMaterial);
    if (!objBuffer && !surfBuffer) return;

    const spatial = this.getSpatialParams(sourceBody);
    const t = this.ctx.currentTime;
    const normalized = Math.max(0, Math.min(1, (impactSpeed - 1.4) / 13.6));

    // Настройки акустики поверхности
    let maxFilterFreq = 5600;
    let surfaceGainScale = 1.0;
    let surfacePitchScale = 1.18;

    if (surfaceMaterial === "rubber") {
      maxFilterFreq = 750;
      surfaceGainScale = 0.72;
      surfacePitchScale = 0.82;
    } else if (surfaceMaterial === "wood") {
      maxFilterFreq = 2200;
      surfaceGainScale = 0.88;
      surfacePitchScale = 0.96;
} else if (surfaceMaterial === "plastic") {
      maxFilterFreq = 3400;
      surfaceGainScale = 0.92;
      surfacePitchScale = 1.05;
  } else if (surfaceMaterial === "metal") {
  maxFilterFreq = 6500;
  surfaceGainScale = 1.05;
  surfacePitchScale = 1.24;
} else if (surfaceMaterial === "metal_floor") {
  maxFilterFreq = 4500;
  surfaceGainScale = 1.0;
  surfacePitchScale = 1.0;
} else if (surfaceMaterial === "rubber_platform") {
  maxFilterFreq = 3500;
  surfaceGainScale = 1.0;
  surfacePitchScale = 1.0;
}

    if (spatial.occluded) {
      maxFilterFreq = Math.min(maxFilterFreq, 380);
    }

  // Если файл всего один — делаем разброс тона шире (±18%), чтобы удары не звучали одинаково
  const activePool =
      this.materialPools?.[primaryTag]?.impacts?.length > 0
        ? this.materialPools[primaryTag]
        : this.materialPools?.[objectMaterial];
    const isSingleFile = (activePool?.impacts?.length || 0) <= 1;
    const randomPitch = isSingleFile
      ? 0.82 + Math.random() * 0.36
      : 0.90 + Math.random() * 0.20;
    const weightShift = 1.05 - normalized * 0.14;
    const slowMoFactor = isSlowMo ? 0.65 : 1.0;

    // Индивидуальная громкость столкновений красного кубика.
    const impactVolumeMultiplier =
      primaryTag === "red_cube" ||
      surfaceMaterial === "red_cube"
        ? 0.50
        : 1.0;

// Отдельная регулировка громкости ударов шара.

const ballImpactVolume =
  objectMaterial === "marble"
    ? (surfaceMaterial === "metal_floor" ? 0.30 : 0.65)
    : 1.0;

const baseVolume =
  Math.max(0.08, Math.min(0.95, Math.pow(normalized, 1.35) * 0.95)) *
  surfaceGainScale *
  spatial.gainScale *
  impactVolumeMultiplier *
  ballImpactVolume;


    const playLayer = (buffer, gainRatio, layerPitch = 1.0) => {
      if (!buffer) return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
source.playbackRate.setValueAtTime(
  surfaceMaterial === "rubber_platform"
    ? slowMoFactor
    : randomPitch *
      weightShift *
      pitchMultiplier *
      surfacePitchScale *
      layerPitch *
      slowMoFactor,
  t,
);

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      const baseFreq = spatial.occluded
        ? 220
        : surfaceMaterial === "rubber"
          ? 320
          : 650;
   filter.frequency.setValueAtTime(
  surfaceMaterial === "rubber_platform" && !spatial.occluded
    ? 20000
    : baseFreq + Math.pow(normalized, 1.2) * (maxFilterFreq - baseFreq),
  t,
);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(baseVolume * gainRatio, t);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGainNode || this.ctx.destination);
      this.ensureRoomEcho();
     if (
  this.roomEchoInput &&
  surfaceMaterial !== "rubber_platform"
) {
  gain.connect(this.roomEchoInput);
}

      source.start(0);
      source.onended = () => {
        try {
          source.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch (e) {}
      };
    };

// Индивидуальная акустика пары мрамор — резина.

const isMarbleOnRubber =
  objectMaterial === "marble" &&
  surfaceMaterial === "rubber";

const isMarbleOnRubberPlatform =
  objectMaterial === "marble" &&
  surfaceMaterial === "rubber_platform";

// Слой 1: звук самого объекта.

playLayer(
  objBuffer,
  isMarbleOnRubber || isMarbleOnRubberPlatform
    ? 0.0
    : objectMaterial === "marble" &&
      surfaceMaterial === "ceramic_shelf"
      ? 0.10
      : 1.0,
  1.0
);

// Слой 2: звук поверхности.

if (surfBuffer && (
  surfBuffer !== objBuffer ||
  isMarbleOnRubber ||
  isMarbleOnRubberPlatform
)) {

  playLayer(
    surfBuffer,
   isMarbleOnRubber
  ? 2.8
  : isMarbleOnRubberPlatform
    ? 1.5
    : surfaceMaterial === "ceramic_shelf"
      ? 1.30
      : 0.65,

    isMarbleOnRubber
      ? 0.80
      : isMarbleOnRubberPlatform
        ? 1.0
        : 0.94
  );

}
  }

  async loadUISounds() {
    console.log("🔊 Попытка загрузки звуков UI...");

    const load = async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Status: ${res.status}`);
        const arrayBuffer = await res.arrayBuffer();
        const buffer = await this.ctx.decodeAudioData(arrayBuffer);
        console.log(`✅ Успешно загружен: ${url}`);
        return buffer;
      } catch (e) {
        console.error(`❌ Ошибка загрузки ${url}:`, e.message);
        return null;
      }
    };

    // Загрузка атмосферных звуков всех комнат.

const labSoundIds = [
  ...new Set(
    Object.values(this.labEventConfigs)
      .flatMap(config =>
        config.sounds.map(sound => sound.id)
      )
  )
];

await Promise.all(
  labSoundIds.map(async id => {
    const buffer = await load(
      `audio/ambience/${id}.mp3`
    );

    if (buffer) {
      this.labEventBuffers[id] = buffer;
    }
  })
);

const [
  m,
  s,
  c,
  p,
  conn,
  err,
  wake,
  lamps,
  bios_click,
  openDoor,
  boxSlide,
   shelfMove,
  cubeImpact,
 stage4Confirm,
elevatorEnergy,
crystalCollect,
flameCollect,
flameSpawn,
exitCrystalSpawn,
exitCrystalCollect,
platformRise,
platformLower,
shelfExtend,
shelfRetract,
borderUnlock,
borderRise,
borderLower,
borderLock,
elevatorDoorOpen,
elevatorDoorClose,
] = await Promise.all([
  load("audio/mouse_menu.mp3"),
  load("audio/start.mp3"),
  load("audio/click.mp3"),
  load("audio/gurgle.mp3"),
  load("audio/sound-connection.mp3"),
  load("audio/error.mp3"),
  load("audio/robot-wake-up.mp3"),
  load("audio/fluorescent_lamps.mp3"),
  load("audio/bios-click.mp3"),
  load("audio/open-door.mp3"),
  load("audio/box-slide.mp3"),
  load("audio/shelf-move.mp3"),
  load("audio/cube-impact.mp3"),
    load("audio/stage4-confirm.mp3"),
    load("audio/elevator-energy.mp3"),
    load("audio/crystal-collect.mp3"),
    load("audio/flame-collect.mp3"),
    load("audio/flame-spawn.mp3"),
    load("audio/exit-crystal-spawn.mp3"),
    load("audio/exit-crystal-collect.mp3"),
    load("audio/platform-rise.mp3"),
    load("audio/platform-lower.mp3"),
    load("audio/shelf-extend.mp3"),
    load("audio/shelf-retract.mp3"),
    load("audio/border-unlock.mp3"),
load("audio/border-rise.mp3"),
load("audio/border-lower.mp3"),
load("audio/border-lock.mp3"),
load("audio/elevator-door-open.mp3"),
load("audio/elevator-door-close.mp3"),
]);

    this.uiBuffers.mouse_menu = m;
    this.uiBuffers.start = s;
    this.uiBuffers.click = c;
    this.uiBuffers.pop = p;
    this.uiBuffers.connection = conn;
    this.uiBuffers.error = err;
    this.uiBuffers.wake = wake;
    this.uiBuffers.lamps = lamps;
    this.uiBuffers.biosClick = bios_click; 
    this.uiBuffers.openDoor = openDoor;
    this.uiBuffers.boxSlide = boxSlide;
this.uiBuffers.shelfMove = shelfMove;
this.uiBuffers.cubeImpact = cubeImpact;
this.uiBuffers.stage4Confirm = stage4Confirm;
this.uiBuffers.elevatorEnergy = elevatorEnergy;
this.uiBuffers.crystalCollect = crystalCollect;
this.uiBuffers.flameCollect = flameCollect;
this.uiBuffers.flameSpawn = flameSpawn;
this.uiBuffers.exitCrystalSpawn = exitCrystalSpawn;
this.uiBuffers.exitCrystalCollect = exitCrystalCollect;
this.uiBuffers.platformRise = platformRise;
this.uiBuffers.platformLower = platformLower;
this.uiBuffers.shelfExtend = shelfExtend;
this.uiBuffers.shelfRetract = shelfRetract;
this.uiBuffers.borderUnlock = borderUnlock;
this.uiBuffers.borderRise = borderRise;
this.uiBuffers.borderLower = borderLower;
this.uiBuffers.borderLock = borderLock;
this.uiBuffers.elevatorDoorOpen = elevatorDoorOpen;
this.uiBuffers.elevatorDoorClose = elevatorDoorClose;

    console.log("📂 Все буферы UI обновлены", this.uiBuffers);

    // Тихая загрузка звуков материалов (не ругается, если файл ещё не добавлен)
    const loadOptional = async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arrayBuffer = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(arrayBuffer);
      } catch (e) {
        return null;
      }
    };

  await Promise.all(
      this.soundTags.map(async (mat) => {
        const [imp1, imp2, imp3, slide] = await Promise.all([
          loadOptional(`audio/${mat}-impact-1.mp3`),
          loadOptional(`audio/${mat}-impact-2.mp3`),
          loadOptional(`audio/${mat}-impact-3.mp3`),
          loadOptional(`audio/${mat}-slide.mp3`),
        ]);
if (mat === "ceramic") {
  // Обычная керамика — стены и плитка.
  this.materialPools.ceramic.impacts =
    [imp2, imp3].filter(Boolean);

  // Индивидуальный звук выдвижных полок.
  this.materialPools.ceramic_shelf = {
    impacts: [imp1].filter(Boolean),
    slide: null,
    lastIndex: -1,
  };
} else {
  this.materialPools[mat].impacts =
    [imp1, imp2, imp3].filter(Boolean);
}
        this.materialPools[mat].slide = slide;
      }),
    );
  }

  // ==========================================
// ПОЛОЖЕНИЕ И ОРИЕНТАЦИЯ СЛУШАТЕЛЯ
// ==========================================

updateSpatialListener(position, forward, up) {

  if (!this.ctx || this.ctx.state !== "running") {
    return;
  }

  const listener = this.ctx.listener;
  const t = this.ctx.currentTime;

  listener.positionX.setValueAtTime(position.x, t);
  listener.positionY.setValueAtTime(position.y, t);
  listener.positionZ.setValueAtTime(position.z, t);

  listener.forwardX.setValueAtTime(forward.x, t);
  listener.forwardY.setValueAtTime(forward.y, t);
  listener.forwardZ.setValueAtTime(forward.z, t);

  listener.upX.setValueAtTime(up.x, t);
  listener.upY.setValueAtTime(up.y, t);
  listener.upZ.setValueAtTime(up.z, t);
}

  // ==========================================
// ПРОСТРАНСТВЕННЫЕ ЗВУКИ ИГРОВЫХ МЕХАНИЗМОВ
// ==========================================



// ==========================================
// ЗВУК ПОДЪЁМА ПЛАТФОРМЫ
// ==========================================

playPlatformMove(position, delay = 0, direction = "forward") {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0 ||
    !position
  ) {
    return;
  }

  const isLowering = direction === "reverse";

const buffer = isLowering
  ? this.uiBuffers.platformLower
  : this.uiBuffers.platformRise;

  if (!buffer) return;

  // ==========================================
  // НАСТРОЙКИ ЗВУКА
  // ==========================================

const volume = isLowering ? 1.5 : 0.40;
const basePitch = isLowering ? 1.2 : 1.3;
  const pitchVariation = 0.06;
  const echoAmount = 0.45;

  const randomPitch =
    1 + (Math.random() * 2 - 1) * pitchVariation;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();
  const panner = this.ctx.createPanner();

  source.buffer = buffer;

  source.playbackRate.value =
    basePitch * randomPitch;

  gain.gain.value = volume;

  // ПРОСТРАНСТВЕННЫЙ ЗВУК

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = 10.0;
  panner.maxDistance = 45.0;
  panner.rolloffFactor = 0.35;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  source.connect(gain);
  gain.connect(panner);
  panner.connect(this.sfxGainNode);

  // КОМНАТНОЕ ЭХО

  this.ensureRoomEcho();

  const echoSend = this.ctx.createGain();
  echoSend.gain.value = echoAmount;

  if (this.roomEchoInput) {
    panner.connect(echoSend);
    echoSend.connect(this.roomEchoInput);
  }

  // ОСВОБОЖДЕНИЕ АУДИОУЗЛОВ

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    panner.disconnect();
    echoSend.disconnect();

  };

  // КАСКАДНЫЙ ЗАПУСК

  source.start(this.ctx.currentTime + delay);
}

// ==========================================
// ЗВУК ВЫДВИЖЕНИЯ ПОЛКИ
// ==========================================

playShelfExtend(position, duration = 0.8, direction = "forward") {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0 ||
    !position
  ) {
    return;
  }

 const isRetracting = direction === "reverse";

const buffer = isRetracting
  ? this.uiBuffers.shelfRetract
  : this.uiBuffers.shelfExtend;

  if (!buffer) return;

  // ==========================================
  // НАСТРОЙКИ ЗВУКА
  // ==========================================

 const volume = isRetracting ? 0.55 : 0.65;
  const echoAmount = 0.45;

  const playbackRate =
    buffer.duration / duration;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();
  const panner = this.ctx.createPanner();

  source.buffer = buffer;
  source.playbackRate.value = playbackRate;

  gain.gain.value = volume;

  // ПРОСТРАНСТВЕННОЕ ЗВУЧАНИЕ

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = 10.0;
  panner.maxDistance = 45.0;
  panner.rolloffFactor = 0.35;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  source.connect(gain);
  gain.connect(panner);
  panner.connect(this.sfxGainNode);

  // КОМНАТНОЕ ЭХО

  this.ensureRoomEcho();

  const echoSend = this.ctx.createGain();
  echoSend.gain.value = echoAmount;

  if (this.roomEchoInput) {
    panner.connect(echoSend);
    echoSend.connect(this.roomEchoInput);
  }

  // ОСВОБОЖДЕНИЕ АУДИОУЗЛОВ

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    panner.disconnect();
    echoSend.disconnect();

  };

  source.start();
}

// ==========================================
// ПРОСТРАНСТВЕННЫЕ ЗВУКИ БОРДЮРА
// ==========================================

playBorderSound(type, position, duration = null) {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0 ||
    !position
  ) {
    return;
  }

  const buffer = this.uiBuffers[type];

  if (!buffer) return;

  // ==========================================
  // НАСТРОЙКИ ЗВУКОВ
  // ==========================================

const volumes = {
  borderUnlock: 0.15,
  borderRise: 0.30,
  borderLower: 0.30,
  borderLock: 0.12,
};

  const volume = volumes[type] ?? 0.25;
  const echoAmount = 0.50;

  const playbackRate =
    duration !== null && duration > 0
      ? buffer.duration / duration
      : 1.0;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();
  const panner = this.ctx.createPanner();

  source.buffer = buffer;
  source.playbackRate.value = playbackRate;

  gain.gain.value = volume;

  // ПРОСТРАНСТВЕННОЕ ЗВУЧАНИЕ

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = 10.0;
  panner.maxDistance = 45.0;
  panner.rolloffFactor = 0.35;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  source.connect(gain);
  gain.connect(panner);
  panner.connect(this.sfxGainNode);

  // КОМНАТНОЕ ЭХО

  this.ensureRoomEcho();

  const echoSend = this.ctx.createGain();
  echoSend.gain.value = echoAmount;

  if (this.roomEchoInput) {
    panner.connect(echoSend);
    echoSend.connect(this.roomEchoInput);
  }

  // ОСВОБОЖДЕНИЕ АУДИОУЗЛОВ

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    panner.disconnect();
    echoSend.disconnect();

  };

  source.start();
}

// ==========================================
// ДВИЖЕНИЕ ЭНЕРГИИ ПО ПРОВОДНИКАМ
// ==========================================

playEnergyTravel(from, to, duration = 0.85) {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0 ||
    !from ||
    !to
  ) {
    return;
  }

  const buffer = this.uiBuffers.elevatorEnergy;

  if (!buffer) {
  console.warn("[ENERGY] Аудиобуфер не загружен!");
  return;
}

  // НАСТРОЙКИ ЗВУКА

const volume = 1.75;
const playbackRate = 1.0;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();
  const panner = this.ctx.createPanner();

  const t = this.ctx.currentTime;

  const soundDuration = Math.min(
    duration,
    buffer.duration / playbackRate
  );

  source.buffer = buffer;
  source.playbackRate.value = playbackRate;

  // Плавное начало и затухание.

  gain.gain.setValueAtTime(0, t);

  gain.gain.linearRampToValueAtTime(
    volume,
    t + soundDuration * 0.12
  );

  gain.gain.setValueAtTime(
    volume,
    t + soundDuration * 0.7
  );

  gain.gain.linearRampToValueAtTime(
    0,
    t + soundDuration
  );

  // Пространственное звучание.

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

 panner.refDistance = 10.0;
panner.maxDistance = 45.0;
panner.rolloffFactor = 0.35;

  // Начальная позиция источника.

  panner.positionX.setValueAtTime(from.x, t);
  panner.positionY.setValueAtTime(from.y, t);
  panner.positionZ.setValueAtTime(from.z, t);

  // Перемещение источника вместе с энергией.

  panner.positionX.linearRampToValueAtTime(
    to.x,
    t + duration
  );

  panner.positionY.linearRampToValueAtTime(
    to.y,
    t + duration
  );

  panner.positionZ.linearRampToValueAtTime(
    to.z,
    t + duration
  );

  source.connect(gain);
  gain.connect(panner);
  panner.connect(this.sfxGainNode);

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    panner.disconnect();

  };

  source.start(t);
  source.stop(t + soundDuration);
}

playElevatorDoorClose(position) {

  this.playSpatialSound(
    "elevatorDoorClose",
    position,
    {
      volume: 1.0,
      playbackRate: 1.0,
      refDistance: 12.0,
      maxDistance: 45.0,
      rolloffFactor: 0.5,
      energyEcho: 0,
      roomReverb: 0.15
    }
  );

}

  // ==========================================
  // ЗВУК ПОДБОРА ВЫХОДНОГО КРИСТАЛЛА
  // ==========================================

  playElevatorDoorOpen(position) {

  this.playSpatialSound(
    "elevatorDoorOpen",
    position,
    {
      volume: 1.0,
      playbackRate: 1.0,
      refDistance: 12.0,
      maxDistance: 45.0,
      rolloffFactor: 0.5,
      energyEcho: 0,
      roomReverb: 0.15
    }
  );

}

 playExitCrystalCollect(position) {

  if (!this.ctx || this.ctx.state !== "running") return;

  const now = this.ctx.currentTime;

  // ==========================================
  // НАСТРОЙКИ ЛИФТОВОГО ЗВОНКА
  // ==========================================

  const volume = 1.65;
  const noteDelay = 0.60;
  const attack = 0.04;

  // ==========================================
  // ПРОСТРАНСТВЕННОЕ ЗВУЧАНИЕ
  // ==========================================

  const panner = this.ctx.createPanner();

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = 12.0;
  panner.maxDistance = 45.0;
  panner.rolloffFactor = 0.5;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  panner.connect(this.sfxGainNode);

  // Акустические отражения лифтового звонка.

this.ensureLaboratoryReverb();

const reverbSend = this.ctx.createGain();

reverbSend.gain.value = 0.45;

if (this.laboratoryReverb) {

  panner.connect(reverbSend);

  reverbSend.connect(
    this.laboratoryReverb
  );

}

  // ==========================================
  // ГЕНЕРАЦИЯ НОТЫ
  // ==========================================

  let activeNotes = 2;

  const playTone = (freq, startTime, duration) => {

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = "sine";

    osc.frequency.setValueAtTime(
      freq,
      startTime
    );

    gain.gain.setValueAtTime(
      0.0001,
      startTime
    );

    gain.gain.linearRampToValueAtTime(
      volume,
      startTime + attack
    );

    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      startTime + duration
    );

    osc.connect(gain);
    gain.connect(panner);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);

    osc.onended = () => {

      osc.disconnect();
      gain.disconnect();

      activeNotes--;

      if (activeNotes === 0) {

  panner.disconnect();
  reverbSend.disconnect();

}

    };

  };

  // Первая нота — Ля.
  playTone(880, now, 1.05);

  // Вторая нота — Фа.
  playTone(698.46, now + noteDelay, 1.30);

}

  // ==========================================
  // ЗВУК ПОЯВЛЕНИЯ ВЫХОДНОГО КРИСТАЛЛА
  // ==========================================

 playExitCrystalSpawn(position) {

  this.playSpatialSound(
    "exitCrystalSpawn",
    position,
    {
      volume: 0.8,
      playbackRate: 1.0,
      refDistance: 4.0,
      maxDistance: 45.0,
      rolloffFactor: 1.0,
      energyEcho: 0
    }
  );

}

// ==========================================
// ЗВУК ПОЯВЛЕНИЯ ПЛАМЕНИ
// ==========================================

playFlameSpawn(position) {

  this.playSpatialSound(
    "flameSpawn",
    position,
    {
      volume: 1.0,
playbackRate: 1.0,
refDistance: 12.0,
maxDistance: 45.0,
rolloffFactor: 0.35,
energyEcho: 0.65
    }
  );

}

// ==========================================
// ЗВУК ПОДБОРА ПЛАМЕНИ
// ==========================================

playFlameCollect() {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0
  ) {
    return;
  }

  const buffer = this.uiBuffers.flameCollect;

  if (!buffer) return;

  // НАСТРОЙКИ ЗВУКА

 const baseVolume = 0.55;
  const basePitch = 1.0;
  const echoAmount = 0.95;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();

  source.buffer = buffer;
  source.playbackRate.value = basePitch;

  gain.gain.value = baseVolume;

  source.connect(gain);
  gain.connect(this.sfxGainNode);

  // КОМНАТНОЕ ЭХО

  this.ensureRoomEcho();

  const echoSend = this.ctx.createGain();
  echoSend.gain.value = echoAmount;

  if (this.roomEchoInput) {
    gain.connect(echoSend);
    echoSend.connect(this.roomEchoInput);
  }

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    echoSend.disconnect();

  };

  source.start(0);
}


// ==========================================
// ЗВУК ПОДБОРА СИНЕГО КРИСТАЛЛА
// ==========================================

playCrystalCollect() {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0
  ) {
    return;
  }

  const buffer = this.uiBuffers.crystalCollect;

  if (!buffer) return;

  // ==========================================
  // НАСТРОЙКИ ЗВУКА
  // ==========================================

  const baseVolume = 0.15;
  const basePitch = 1.15;

  const pitchVariation = 0;
  const volumeVariationDb = 0;

  // Настройки звонкости.

const brightnessFrequency = 2800;
const brightnessGain = 3.0;

// Ослабление низких частот.

const lowCutFrequency = 180;

// Количество комнатного эха.

const echoAmount = 0.65;

  // ==========================================
  // МИКРОРАНДОМИЗАЦИЯ
  // ==========================================

  const randomPitch =
    1 + (Math.random() * 2 - 1) * pitchVariation;

  const randomDb =
    (Math.random() * 2 - 1) * volumeVariationDb;

  const randomVolume = Math.pow(10, randomDb / 20);

  // ==========================================
  // ВОСПРОИЗВЕДЕНИЕ
  // ==========================================

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();

  source.buffer = buffer;

source.playbackRate.value = basePitch * randomPitch;
  gain.gain.value = Math.min(
    1,
    baseVolume * randomVolume
  );

// ==========================================
// ОБРАБОТКА ЗВУКА КРИСТАЛЛА
// ==========================================

// Убираем лишние низкие частоты.

const lowCut = this.ctx.createBiquadFilter();

lowCut.type = "highpass";
lowCut.frequency.value = lowCutFrequency;
lowCut.Q.value = 0.707;

// Подчёркиваем стеклянный звон.

const brightness = this.ctx.createBiquadFilter();

brightness.type = "highshelf";
brightness.frequency.value = brightnessFrequency;
brightness.gain.value = brightnessGain;

// Основной звук.

source.connect(lowCut);
lowCut.connect(brightness);
brightness.connect(gain);

gain.connect(this.sfxGainNode);

// ==========================================
// КОМНАТНОЕ ЭХО
// ==========================================

this.ensureRoomEcho();

const echoSend = this.ctx.createGain();

echoSend.gain.value = echoAmount;

if (this.roomEchoInput) {

  gain.connect(echoSend);
  echoSend.connect(this.roomEchoInput);

}

// ==========================================
// ОСВОБОЖДЕНИЕ АУДИОУЗЛОВ
// ==========================================

source.onended = () => {

  source.disconnect();
  lowCut.disconnect();
  brightness.disconnect();
  gain.disconnect();
  echoSend.disconnect();

};

source.start(0);
}

playSpatialSound(
  type,
  position,
  {
    volume = 0.6,
    playbackRate = 1.0,
    refDistance = 6.0,
    maxDistance = 45.0,
    rolloffFactor = 0.8,
    energyEcho = 0,
    roomReverb = 0
  } = {}
) {

  if (
    !this.ctx ||
    this.ctx.state !== "running" ||
    !this.sfxGainNode ||
    this.isMenuMuted ||
    this.sfxVolume === 0 ||
    !position
  ) {
    return;
  }

  const buffer = this.uiBuffers[type];

  if (!buffer) return;

  const source = this.ctx.createBufferSource();
  const gain = this.ctx.createGain();
  const panner = this.ctx.createPanner();

  source.buffer = buffer;
  source.playbackRate.value = playbackRate;

  gain.gain.value = Math.max(
    0,
    Math.min(1, volume)
  );

  // Пространственное позиционирование.

  panner.panningModel = "HRTF";
  panner.distanceModel = "linear";

  panner.refDistance = refDistance;
  panner.maxDistance = maxDistance;
  panner.rolloffFactor = rolloffFactor;

  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;

  panner.positionX.value = position.x;
  panner.positionY.value = position.y;
  panner.positionZ.value = position.z;

  // Подключаем к игровому каналу.

  source.connect(gain);
  gain.connect(panner);
  panner.connect(this.sfxGainNode);

  // Длинное энергетическое эхо.

const echoSend = this.ctx.createGain();
echoSend.gain.value = energyEcho;

if (energyEcho > 0) {

  this.ensureEnergyEcho();

  if (this.energyEchoInput) {
    panner.connect(echoSend);
    echoSend.connect(this.energyEchoInput);
  }

}

  // ==========================================
  // АКУСТИЧЕСКИЙ ОТКЛИК ПОМЕЩЕНИЯ
  // ==========================================

  let reverbSend = null;

  if (roomReverb > 0) {

    this.ensureLaboratoryReverb();

    if (this.laboratoryReverb) {

      reverbSend = this.ctx.createGain();

      reverbSend.gain.value = roomReverb;

      panner.connect(reverbSend);

      reverbSend.connect(
        this.laboratoryReverb
      );
    }
  }

  // Освобождение временных аудиоузлов.

  source.onended = () => {

    source.disconnect();
    gain.disconnect();
    panner.disconnect();
    echoSend.disconnect();

    if (reverbSend) {
      reverbSend.disconnect();
    }
  };

  source.start(0);
}

  async playUI(type) {
    // 1. Пытаемся разбудить контекст
    await this.resumeContext();

    // 2. Проверяем состояние
    if (!this.ctx || this.ctx.state === "suspended") {
      console.warn("🔇 Звук заблокирован браузером. Нужен клик по странице.");
      return;
    }

    if (this.initPromise) await this.initPromise;

    if (!this.uiBuffers[type]) {
      console.error(`⚠️ Звук "${type}" не найден или не загружен!`);
      return;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = this.uiBuffers[type];
    source.connect(this.uiGainNode);
    source.start();
  }

async playVolumePreview(type, volume) {
  await this.resumeContext();

  if (
    !this.ctx ||
    this.ctx.state === "suspended"
  ) {
    return;
  }

  if (this.initPromise) {
    await this.initPromise;
  }

  const buffer =
    this.uiBuffers[type];

  if (!buffer) {
    return;
  }

  const safeVolume =
    Math.max(
      0,
      Number(volume) || 0,
    );

  const source =
    this.ctx.createBufferSource();

  const gain =
    this.ctx.createGain();

  source.buffer = buffer;

  gain.gain.value =
    safeVolume;

  source.connect(gain);
  gain.connect(this.ctx.destination);

  source.start();

  source.onended = () => {
    try {
      source.disconnect();
      gain.disconnect();
    } catch (e) {
      // Уже отключено.
    }
  };
}

  // 4. Плавное появление и затухание
fadeIn(duration = 1.0) {
  if (!this.ctx || !this.sfxGainNode) return;

  this.isMenuMuted = false;
  const t = this.ctx.currentTime;

  this.sfxGainNode.gain.cancelScheduledValues(t);
  this.sfxGainNode.gain.setValueAtTime(
    this.sfxGainNode.gain.value, t
  );
  this.sfxGainNode.gain.linearRampToValueAtTime(
    this.sfxVolume, t + duration
  );

  if (this.ambienceGainNode) {
    const gain = this.ambienceGainNode.gain;
    gain.cancelAndHoldAtTime(t);
    gain.linearRampToValueAtTime(
      this.ambienceVolume * 0.7,
      t + duration
    );
  }
}

fadeOut(duration = 1.4) {
  if (!this.ctx || !this.sfxGainNode) return;

  this.isMenuMuted = true;
  const t = this.ctx.currentTime;

  this.sfxGainNode.gain.cancelScheduledValues(t);
  this.sfxGainNode.gain.setValueAtTime(
    this.sfxGainNode.gain.value, t
  );
  this.sfxGainNode.gain.linearRampToValueAtTime(
    0, t + duration
  );

  if (this.ambienceGainNode) {
    const gain = this.ambienceGainNode.gain;
    gain.cancelAndHoldAtTime(t);
    gain.linearRampToValueAtTime(
      0, t + duration
    );
  }
}

  // 5. Остальные звуки игры
  async playBase64(base64Str) {
    if (!this.ctx) return;
    try {
      const response = await fetch(base64Str);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
      const source = this.ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.ctx.destination);
      source.start();
    } catch (error) {
      console.warn("Audio error:", error);
    }
  }

  playHitSound(velocity, isSlowMo, surfaceMaterial = "ceramic", sourceBody = null) {
    if (!this.ctx || this.sfxVolume === 0) return;
    const now = performance.now();
    if (now - this.lastHitTime < 45) return;
    this.lastHitTime = now;

    // Если загружен хотя бы один файл marble-impact-1.mp3 — играем реальный камень
    if (this.materialPools?.marble?.impacts?.length > 0 || this.uiBuffers.cubeImpact) {
      if (velocity < 1.2) return;
    this.playCubeImpact(velocity, {
        objectMaterial: "marble",
        surfaceMaterial,
        pitchMultiplier: 1.0,
        isSlowMo,
        sourceBody,
      });
      return;
    }

    // Запасной синтезатор, пока файлы marble-impact не добавлены в папку audio/
    let intensity = Math.min(velocity / 15, 1);
    if (intensity < 0.1) return;

    const osc = this.ctx.createOscillator();
    const gainNode = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    filter.type = "lowpass";
    filter.frequency.value =
      surfaceMaterial === "rubber" ? 420 : 950 + intensity * 1200;

    osc.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.sfxGainNode);

    const randomDetune = (Math.random() - 0.5) * 120;
    let freq = (surfaceMaterial === "rubber" ? 210 : 320) + randomDetune;
    if (isSlowMo) freq /= 2;

    const t = this.ctx.currentTime;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq / 3, t + 0.12);

    const surfScale = surfaceMaterial === "rubber" ? 0.55 : 1.0;
    gainNode.gain.setValueAtTime(0, t);
    gainNode.gain.linearRampToValueAtTime(intensity * 0.55 * surfScale, t + 0.012);
    gainNode.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    osc.start();
    osc.stop(t + 0.22);
  }

  playPuffSound(duration = 1.0) {
    if (!this.ctx || this.sfxVolume === 0) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";

    const t = this.ctx.currentTime;
    filter.frequency.setValueAtTime(400, t);
    filter.frequency.linearRampToValueAtTime(50, t + duration);

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.4, t);
    gainNode.gain.linearRampToValueAtTime(0.001, t + duration);

    noise.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.sfxGainNode);

    noise.start();
    noise.stop(t + duration);
  }

  playFansWhoosh(isSlowMo) {
    if (!this.ctx || this.sfxVolume === 0) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 220;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 520;
    bp.Q.value = 0.9;
    const gain = this.ctx.createGain();

    src.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGainNode);

    const dur = isSlowMo ? 1.0 : 0.65;
    const t = this.ctx.currentTime;

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.26, t + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.playbackRate.value = isSlowMo ? 0.8 : 1.0;
    src.start();
    src.stop(t + dur);
  }
  // Воспроизведение звука печати из файла
  playBiosClick() {
    if (
      !this.ctx ||
      this.ctx.state === "suspended" ||
      !this.uiBuffers.biosClick
    )
      return;

    const source = this.ctx.createBufferSource();
    source.buffer = this.uiBuffers.biosClick;

    // ФИШКА: Чуть-чуть меняем тональность каждого щелчка (Pitch),
    // чтобы звук казался живой клавиатурой, а не пулеметом
    source.playbackRate.value = 0.9 + Math.random() * 0.2;

    // Подключаем к каналу интерфейса
    source.connect(this.uiGainNode);
    source.start(0);
  }
}

export const audioManager = new AudioManager();
