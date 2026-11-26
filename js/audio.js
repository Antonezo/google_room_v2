export class AudioManager {
  constructor() {
    this.ctx = null;
    this.sfxGainNode = null;
    this.uiGainNode = null;
    this.musicGainNode = null; // <-- ДОБАВИЛИ КАНАЛ ДЛЯ МУЗЫКИ
    this.noiseBuffer = null;
    this.lastHitTime = 0;
    this.sfxVolume = 0.7;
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
boxSlide: null,
shelfMove: null,
cubeImpact: null,
stage4Confirm: null,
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

    const baseVolume =
      Math.max(0.08, Math.min(0.95, Math.pow(normalized, 1.35) * 0.95)) *
      surfaceGainScale *
      spatial.gainScale *
      impactVolumeMultiplier;


    const playLayer = (buffer, gainRatio, layerPitch = 1.0) => {
      if (!buffer) return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.setValueAtTime(
        randomPitch *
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
        baseFreq + Math.pow(normalized, 1.2) * (maxFilterFreq - baseFreq),
        t,
      );

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(baseVolume * gainRatio, t);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGainNode || this.ctx.destination);
      this.ensureRoomEcho();
      if (this.roomEchoInput) {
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

    // Слой 1: основной звук падающего объекта
    playLayer(objBuffer, 1.0, 1.0);

    // Слой 2: отклик поверхности (если это не та же самая заглушка)
    if (surfBuffer && surfBuffer !== objBuffer) {
      playLayer(surfBuffer, 0.65, 0.94);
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
        this.materialPools[mat].impacts = [imp1, imp2, imp3].filter(Boolean);
        this.materialPools[mat].slide = slide;
      }),
    );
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
    this.sfxGainNode.gain.setValueAtTime(this.sfxGainNode.gain.value, t);
    this.sfxGainNode.gain.linearRampToValueAtTime(this.sfxVolume, t + duration);
  }

  fadeOut(duration = 1.4) {
    if (!this.ctx || !this.sfxGainNode) return;
    this.isMenuMuted = true;
    const t = this.ctx.currentTime;

    this.sfxGainNode.gain.cancelScheduledValues(t);
    this.sfxGainNode.gain.setValueAtTime(this.sfxGainNode.gain.value, t);
    this.sfxGainNode.gain.linearRampToValueAtTime(0, t + duration);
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
