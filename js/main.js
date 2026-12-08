import * as THREE from "three";
import * as CANNON from "cannon-es";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { LevelBuilder } from "./level.js";
import { CONFIG } from "./config.js";
import { audioManager } from "./audio.js";
import { store, isSlowMo } from "./state.js";
import { PhysicsManager } from "./physics.js";
import { SceneManager, heatTex, lampGlowTex, loadGameAssets } from "./scene.js";
import { UIManager } from "./ui.js";
import { HUDManager } from "./hud.js";
import { initUIScale } from "./ui-scale.js";
import { InputManager } from "./input.js";
import { ParticlePool, GameObject, MiniBeadPool } from "./utils.js";
import { PlayerController } from "./player.js";
import { CameraController } from "./camera.js";
import { InteractiveBox } from "./entities.js";
import { WordManager } from "./word_manager.js";
const SAVE_KEY = "google-room-save-v1";

RectAreaLightUniformsLib.init();

export class GoogleRoomApp {
  constructor() {
    // Глобальное масштабирование интерфейса
    initUIScale();
    // ==========================================
    // ИГРОВОЙ HUD
    // ==========================================

    this.hud = new HUDManager();
    this.hud.setVisible(false);
    // === UI ДЛЯ ЗАТЕМНЕНИЯ ЭКРАНА (Fade) ===
    this.fadeScreen = document.createElement("div");
    this.fadeScreen.style.position = "absolute";
    this.fadeScreen.style.top = "0";
    this.fadeScreen.style.left = "0";
    this.fadeScreen.style.width = "100%";
    this.fadeScreen.style.height = "100%";
    this.fadeScreen.style.backgroundColor = "black";
    this.fadeScreen.style.opacity = "0"; // Сначала прозрачный
    this.fadeScreen.style.pointerEvents = "none"; // Чтобы клики проходили сквозь него
    this.fadeScreen.style.transition = "opacity 2s ease-in-out"; // Плавность 2 секунды
    this.fadeScreen.style.zIndex = "9999";
    document.body.appendChild(this.fadeScreen);

    // === ФЛАГИ СОСТОЯНИЙ ===
    this.isElevatorSequenceActive = false; // Флаг лифтовой кат-сцены
    this.hasStartedGame = false;
    this.isIntroPlaying = false;
    this.isPaused = false;
    this.isResetting = false;
    this.isPreparingGame = false;
    this.hasPrewarmedRooms = false;

    // ==========================================
    // ОБУЧЕНИЕ КОМНАТЫ 1
    // ==========================================

    this.room1Tutorial = {
      step: 1,

      // Количество действительно завершённых этапов.
      completedStages: 0,

      state: "collecting",

      collected: 0,
      targetCount: 0,

      transitionTimer: 0,
      stage3CurrentShelfIndex: 0,
      stage3PendingShelfIndex: -1,

      platformAnimation: {
        active: false,

        time: 0,
        duration: 0.75,

        // forward = из стены / из пола
        // reverse = обратно в стену / под пол
        direction: "forward",

        // Какие именно платформы сейчас двигаются.
        platforms: [],

        // Что сделать после завершения движения.
        completionAction: null,
      },

      stage4Transition: {
        time: 0,

        // Бордюр поднимается достаточно быстро,
        // чтобы успеть приготовиться до падения шара.
        borderDuration: 1.15,

        // Каждая полка уезжает за это время.
        shelfDuration: 0.62,

        // Задержка между началом движения соседних полок.
        shelfDelay: 0.18,
      },

      stage5Transition: {
        time: 0,
        duration: 1.0,
      },

      stage5ShelvesAnimation: {
        time: 0,
        shelfDuration: 1.4,
        shelfDelay: 0.45,
      },

      stage4Solved: false,
      maxImplementedStep: 3,
    };

    // Геймплей активен только когда игрок реально внутри игры.
    // В главном меню физика/триггеры не должны жить своей жизнью.
    this.isGameActive = false;

    // Короткий режим выхода в меню:
    // мир ещё 1–2 секунды физически доживает, но новые кат-сцены запрещены.
    this.isExitingToMenu = false;
    this.lastTime = performance.now();
    this.platformImpact = 0;

    // === СОСТОЯНИЕ УРОВНЕЙ ===
    // Конфиг уровня описывает:
    // spawn — где появляется игрок при старте уровня;
    // exitTrigger — зона, которая запускает переход на следующий уровень;
    // nextLevelId — куда ведёт выход уровня.
    this.levelConfigs = {
      1: {
        spawn: { x: 0, y: 0, z: 30 },

        // Количество этапов для общего HUD-прогресса.
        stageCount: 5,
        showExitCamera: true,
exitMarkerZ: 18,

        // Финальный лифт первого уровня — текущий лифт.
        exitTrigger: {
          xMin: -4.0,
          xMax: 4.0,
          zMin: 15.0,
          zMax: 19.0,
        },

        // Единая конфигурация выходного лифта.
        exitElevator: {
          doorId: "room1_exit",
          doorPosition: { x: 0, z: 15 },

          // Выход комнаты 1 доступен сразу.
          unlocked: false,

          // Точка мягкого подхвата перед дверями.
          approachPoint: {
            x: 0,
            z: 17.0,
          },

          // Конечная точка внутри односторонней кабины.
          //
          // Задняя стенка новой кабины находится примерно у z = 10.
          // Радиус шара = 1.5, поэтому оставляем безопасный запас,
          // чтобы автопилот не пытался вдавить шар в заднюю стену.
          cabinPoint: {
            x: 0,
            z: 11.8,
          },
          // Через какую дверь игрок выйдет в следующем секторе.
          arrivalDoorId: "room2_start",

          // Круглая зона запуска кат-сцены.
          // markerRadius специально больше radius:
          // игрок сначала въезжает в свечение и только затем активирует лифт.
          activationZone: {
            x: 0,
            z: 18.2,
            radius: 1.45,
            markerRadius: 2.5,
          },

          // Постановочная камера внутри комнаты.
          cameraPoint: {
            x: 0,
            y: 9.0,
            z: 29.0,
          },

          // Точка, на которую камера смотрит.
          cameraLookPoint: {
            x: 0,
            y: 3.5,
            z: 14.0,
          },
        },

        entryDoor: "entrance",
        nextLevelId: 2,
      },

      2: {
        spawn: { x: 0, y: 0, z: 11.25 },

        // Количество этапов второй комнаты.
      stageCount: 1,
showExitCamera: false,
exitFloorGlowOffset: 0.09,
exitOutlineOffset: 0.088,

        // Новый выход уровня 2:
        // по центру дальней стены z = -37.5.
        exitTrigger: {
          xMin: -4.0,
          xMax: 4.0,
          zMin: -43.0,
          zMax: -37.0,
        },

        exitElevator: {
          doorId: "room2_exit",
          doorPosition: { x: 0, z: -37.5 },

          // По умолчанию закрыт.
          // Разблокируется после решения головоломки.
          unlocked: false,

          // Точка перед лифтом, ещё внутри комнаты.
          approachPoint: {
            x: 0,
            z: -34.0,
          },

          // Конечная точка внутри новой кабины.
          // Кабина уходит наружу комнаты по -Z.
          cabinPoint: {
            x: 0,
            z: -40.0,
          },

          // В следующем секторе игрок по-прежнему
          // появляется через центральный лифт.
          arrivalDoorId: "room3_start",

          // Зелёный маркер перед новым лифтом.
          activationZone: {
            x: 0,
            z: -34.0,
            radius: 1.55,
            markerRadius: 2.55,
          },

          // Камера кат-сцены находится внутри комнаты
          // и смотрит на новый лифт на дальней стене.
          cameraPoint: {
            x: 0,
            y: 9.0,
            z: -23.5,
          },

          cameraLookPoint: {
            x: 0,
            y: 3.5,
            z: -38.5,
          },
        },

        entryDoor: "none",
        nextLevelId: 3,
      },
      3: {
        spawn: { x: 0, y: 0, z: 11.25 },

        // Пока у уровня 3 нет настоящего выхода.
        // Оставляем временную зону у дальней стены, чтобы позже удобно привязать финал.
        exitTrigger: {
          xMin: -5.0,
          xMax: 5.0,
          zMin: -36.5,
          zMax: -31.0,
        },

        entryDoor: "none",
        nextLevelId: null,
      },
    };

    this.savedProgress = this.loadSavedProgress();

    this.currentLevelId = 1;
    this.targetLevelId = null;

    // Конфигурация выходного лифта, запомненная на время кат-сцены.
    this.activeExitElevator = null;

    // Визуальный маркер зоны активации лифта.
    this.exitElevatorMarker = null;
    this.exitElevatorMarkerFloor = null;
    this.exitElevatorMarkerFloorRing = null;
    this.exitElevatorMarkerBeam = null;
    // Время устойчивой остановки шара перед въездом в лифт.
    this.elevatorSettlingTime = 0;
    // Камера ещё не была отделена от игрового слежения
    // для текущей лифтовой кат-сцены.
    this.elevatorCameraInitialized = false;

    // Вспомогательный объект для плавного расчёта поворота камеры.
    this.elevatorCameraTarget = new THREE.Object3D();

    // id комнатного лифта, который сейчас участвует в кат-сцене.
    // Пока используется только финальный лифт уровня 2.
    this.activeRoomExitElevatorId = null;

    // Сколько времени шар непрерывно находится в полном покое
    // перед началом лифтовой кат-сцены.
    this.elevatorStopStableTime = 0;

    // === ИНИЦИАЛИЗАЦИЯ МЕНЕДЖЕРОВ ===
    this.sceneManager = new SceneManager();

    this.scene = this.sceneManager.scene;
    this.camera = this.sceneManager.camera;
    this.renderer = this.sceneManager.renderer;
    this.composer = this.sceneManager.composer;

    this.bloomPass = this.sceneManager.bloomPass;

    this._tempVec = new THREE.Vector3();
    // Векторы пространственного звука.

    this._audioForward = new THREE.Vector3();
    this._audioUp = new THREE.Vector3();
    this._audioQuaternion = new THREE.Quaternion();
    this._tempSpread = new THREE.Vector3();
    this._tempDir = new THREE.Vector3();
    this._tempCannonVec = new CANNON.Vec3();

    this.fansActive = false;
    this.fanLevel = 0.0;
    this.lettersHiddenByMagnet = false;
    this.currentRingIntensity = 1.2;

    // Используем мягкую текстуру lampGlowTex и делаем цвет настоящим серым (0x888888)
    this.dustPool = new ParticlePool(
      this.scene,
      lampGlowTex,
      250,
      "dust",
      0x888888,
    );
    this.heatPool = new ParticlePool(this.scene, heatTex, 40, "heat", 0xffb074); // Эту не трогаем!
    this.paintPools = CONFIG.COLORS.GOOGLE_UNIQUE.map(
      (colorHex) =>
        new ParticlePool(this.scene, heatTex, 1000, "paint", colorHex),
    );
    this.paintParticleTime = 0;
    // =================================================

    this.ballsPool = new Array(CONFIG.PHYSICS.MAX_BALLS).fill(null);
    this.activeBallsCount = 0;
    this.ballSpawnIndex = 0;

    this.ballMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.tick = this.tick.bind(this);

    this.physicsManager = new PhysicsManager();
    this.world = this.physicsManager.world;
    this.matStandard = this.physicsManager.matStandard;
    this.matBouncy = this.physicsManager.matBouncy;
    this.matSlippery = this.physicsManager.matSlippery;
    this.matBox = this.physicsManager.matBox;

    this.miniBeadPool = new MiniBeadPool(
      this.world,
      this.scene,
      this.matBouncy,
      120,
    );

    // === ИНИЦИАЛИЗАЦИЯ 3D-СЛОВ ===
    this.wordManager = new WordManager(
      this.world,
      this.scene,
      this.matBouncy,
      typeof audioManager !== "undefined" ? audioManager : null,
    );

    // Привязываем визуальные эффекты из main к событиям внутри WordManager
    this.wordManager.onLetterHit = (pos, color) => {
      this.spawnMiniBeads(pos, color);
      if (
        Math.abs(pos.x) < 5 &&
        Math.abs(pos.z) < 5 &&
        pos.y < CONFIG.WORLD.FLOOR_LEVEL + 1.0
      ) {
        this.platformImpact = 1.0;
      }
    };
    this.wordManager.onDustExplosion = (pos, intensity) =>
      this.createDustExplosion(pos, intensity);

this.uiManager = new UIManager({
      canReturnToMenu: () => {
        return !this.isElevatorSequenceActive && !this.isExitingToMenu;
      },
      hasActiveSession: () => {
        return this.hasStartedGame;
      },
      hasSavedProgress: () => {
        return this.savedProgress?.hasSave === true;
      },

      getSavedSector: () => {
        return this.savedProgress?.currentSector ?? 1;
      },

      onDeleteSavedProgress: () => {
        this.deleteSavedProgress();
      },

      onReturnToTitle: () => {
        // Сохраняем достигнутый сектор, но не положение предметов.
        this.saveProgress(this.currentLevelId);

        // Живая игровая сессия закончена.
        // При следующем "Продолжить" сектор будет построен заново.
        this.hasStartedGame = false;
        this.isGameActive = false;
        this.isPaused = true;
        this.isExitingToMenu = false;

        this.lastTime = performance.now();
      },

      getHighestUnlockedSector: () => {
        return this.savedProgress?.highestUnlockedSector ?? 1;
      },

      getCurrentSector: () => {
        if (this.hasStartedGame) {
          return this.currentLevelId;
        }

        return this.savedProgress?.currentSector ?? 1;
      },
      onEnableGameplayControls: () => {
        if (this.controls) {
          this.controls.enabled = true;
        }

        this.isIntroPlaying = false;
      },

      canOpenPause: () => {
        return (
          this.hasStartedGame &&
          this.isGameActive &&
          !this.isElevatorSequenceActive &&
          !this.isExitingToMenu
        );
      },

      canRestartCurrentRoom: () => {
        return (
          this.hasStartedGame &&
          this.isGameActive &&
          !this.isResetting &&
          !this.isElevatorSequenceActive &&
          !this.isExitingToMenu &&
          !this.isPreparingGame
        );
      },

      onSetPaused: (paused) => {
        // Поставить игру на паузу во время лифтовой кат-сцены нельзя.
        if (paused && (this.isElevatorSequenceActive || this.isExitingToMenu)) {
          return false;
        }

        this.isPaused = paused;

        if (paused) {
          if (audioManager?.stopOpenDoor) {
            audioManager.stopOpenDoor();
          }

          if (audioManager?.stopBoxSlide) {
            audioManager.stopBoxSlide();
          }

          // Сбрасываем зажатые клавиши движения,
          // чтобы после паузы шар сам не продолжал ехать.
          if (this.playerController?.keys) {
            for (const key in this.playerController.keys) {
              this.playerController.keys[key] = false;
            }
          }
        } else {
          // После паузы не допускаем большого скачка физики по времени.
          this.lastTime = performance.now();
        }

        return true;
      },

      onReleaseGameplayControls: () => {
        if (this.controls?.isLocked) {
          this.controls.unlock();
        }
      },

      onResumeGameplayControls: () => {
        if (!this.controls) return;

        this.controls.enabled = true;

        // PointerLockControls создан на document.body,
        // поэтому проверяем реальное состояние браузера.
        if (document.pointerLockElement !== document.body) {
          this.controls.lock();
        }
      },

      onReset: (options) => this.resetScene(options),
      onSectorLoadedFromMenu: (levelId) => {
        // Загрузка более раннего сектора создаёт новую игровую ветку:
        // его собственное состояние и состояния следующих комнат
        // должны начинаться заново.
      for (const id of Object.keys(this.levelConfigs).map(Number)) {
  if (id >= levelId && this.levelConfigs[id].exitElevator) {
    this.lockExitElevator(id);
  }
}

        this.saveProgress(levelId);
      },

      onRestartCurrentRoom: () => {
        const canRestart =
          this.hasStartedGame &&
          this.isGameActive &&
          !this.isResetting &&
          !this.isElevatorSequenceActive &&
          !this.isExitingToMenu &&
          !this.isPreparingGame;

        if (!canRestart) {
          console.warn("[RESTART] Restart blocked during unsafe game state.");
          return false;
        }

        this.isResetting = true;

        try {
          this.resetScene({
            levelId: this.currentLevelId,
          });

          return true;
        } finally {
          this.isResetting = false;
        }
      },

      onForceLightsOff: () => {
        this.currentExposure = 0;
        this.renderer.toneMappingExposure = 0;
      },

      onPrepareNewGame: (onProgress) => this.prepareNewGame(onProgress),

      onFinishExitToMenu: () => {
        this.finishExitToMenu();
      },

      onBlockGameplayLook: () => {
        this.lockGameplayLookInput();
      },

      onFreezeGameplayCamera: () => {
        this.lockGameplayCamera();
      },

         onStartGameplay: () => {
        this.startGameplaySession();
      },
    });

    this.initSceneObjects();

    this.inputManager = new InputManager(
      this.camera,
      this.world,
      () => this.isPaused || !this.isGameActive,
      () => store.get().currentTool,
      () => {
        const meshes = [
          ...(this.wordManager.lettersEnabled
            ? this.wordManager.letterObjects.map((d) => d.mesh)
            : []),
          this.ballInstancedMesh,
        ];
        const getBodyByMesh = (hitObj) => {
          if (hitObj.object === this.ballInstancedMesh) {
            const body = this.ballsPool[hitObj.instanceId];
            return body ? body : null;
          } else {
            const letterObj = this.wordManager.letterObjects.find(
              (d) => d.mesh === hitObj.object,
            );
            return letterObj ? letterObj.body : null;
          }
        };
        return { meshes, getBodyByMesh };
      },
      (isDragging) => {
        if (isDragging) document.body.classList.add("is-dragging");
        else document.body.classList.remove("is-dragging");
      },

      // ИЗМЕНЕННАЯ СТРОКА: Игнорируем стекло для raycaster'а
      () =>
        this.sceneManager.walls
          .filter((w) => !w.mesh.userData.isGlass)
          .map((w) => w.mesh),
      () =>
        store.get().paintToolColor !== undefined
          ? store.get().paintToolColor
          : -1,
    );

    this.setupStateReactions();

    // ==========================================
    // ФИЗИКА СВЕТА: Настройка экспозиции камеры
    // ==========================================
    // Запоминаем дефолтную яркость сцены (обычно 1.0)
    this.baseExposure =
      this.renderer.toneMappingExposure > 0
        ? this.renderer.toneMappingExposure
        : 1.0;

    // Если ToneMapping был выключен, включаем линейный
    // (он не меняет оригинальные цвета, но дает управлять светом)
    if (this.renderer.toneMapping === THREE.NoToneMapping) {
      this.renderer.toneMapping = THREE.LinearToneMapping;
    }

    // ==========================================
    // НАСТРОЙКА УПРАВЛЕНИЯ МЫШЬЮ И ПЛАВНОГО ЗУМА
    // ==========================================

    // Создаем "штатив" для камеры
    this.cameraPivot = new THREE.Object3D();
    this.cameraPivot.rotation.order = "YXZ";
    this.scene.add(this.cameraPivot);

    // Привязываем камеру к штативу
    this.cameraPivot.add(this.camera);

    // Устанавливаем начальную позицию (позже она будет плавно меняться в tick)
    this.camera.position.set(0, this.targetZoom * 0.35, this.targetZoom);
    // Считаем начальный наклон (rotation.x), чтобы смотреть на шар
    this.camera.rotation.set(
      -Math.atan2(this.camera.position.y, this.camera.position.z),
      0,
      0,
    );

    // Инициализируем контроллер мыши
    this.controls = new PointerLockControls(this.cameraPivot, document.body);

    // === НОВЫЕ ПРАВИЛЬНЫЕ ЛИМИТЫ (От 3-го лица) ===
    // Горизонт — это Math.PI / 2. Чтобы смотреть вниз, угол должен быть БОЛЬШЕ горизонта!
    this.controls.minPolarAngle = Math.PI / 4; // Ограничитель неба: не дает задирать нос слишком высоко
    this.controls.maxPolarAngle = Math.PI - 0.2; // Ограничитель пола: разрешает смотреть почти вертикально сверху вниз

    // Задаем красивый стартовый ракурс!
    // При запуске игры камера уже будет наклонена на 30 градусов вниз и висеть над шаром.
    this.cameraPivot.rotation.x = -Math.PI / 6; // -30 градусов в радианах
    // =========================================

    // Логика захвата курсора
    document.addEventListener("click", (e) => {
      const btnStart = e.target.closest("#btn-start-game");
      const btnConfirmYes = e.target.closest("#btn-confirm-yes");

      // Pointer Lock включаем:
      const highestUnlockedSector =
        this.savedProgress?.highestUnlockedSector ?? 1;

      const shouldLockForGameStart =
        btnConfirmYes || (btnStart && highestUnlockedSector < 2);

      if (shouldLockForGameStart) {
        if (!this.isElevatorSequenceActive && !this.controls.isLocked) {
          this.controls.lock();
        }

        return;
      }

      // При наличии сохранения первый клик по "Новая игра"
      // только открывает окно подтверждения.
      if (btnStart) {
        return;
      }

      // 2. Если кликаем по остальному меню, настройкам или HUD — игнорируем захват
      if (
        e.target.closest("#loader-doors") ||
        e.target.closest("#confirm-modal") ||
        e.target.closest("#pause-overlay") ||
        e.target.tagName === "INPUT"
      ) {
        return;
      }

      // 3. Во всех остальных случаях (клик по самой игре) — захватываем мышь,
      // но не во время кат-сцен.
      if (this.isElevatorSequenceActive || this.isIntroPlaying) {
        return;
      }

      if (!this.controls.isLocked) {
        this.controls.lock();
      }
    });

    this.controls.addEventListener("unlock", () => {
      // Сбрасываем движение, чтобы шар не продолжал ехать
      // после открытия паузы.
      if (this.playerController?.keys) {
        for (const key in this.playerController.keys) {
          this.playerController.keys[key] = false;
        }
      }

      const shouldOpenPause =
        this.hasStartedGame &&
        this.isGameActive &&
        !this.isElevatorSequenceActive &&
        !this.isExitingToMenu;

      if (shouldOpenPause) {
        this.uiManager?.openPauseMenu();
      }
    });

    const startPos = {
      x: 0,
      y: CONFIG.WORLD.FLOOR_LEVEL + (CONFIG.PLAYER.RADIUS || 1.5),
      z: 30,
    };
    this.playerController = new PlayerController(
      this.world,
      this.scene,
      this.sceneManager,
      this.physicsManager,
      this.cameraPivot,
      startPos,
      this.interactivePlatforms,
    );

    this.cameraController = new CameraController(
      this.camera,
      this.cameraPivot,
      this.sceneManager,
    );

    requestAnimationFrame(this.tick);
  }

  loadSavedProgress() {
    try {
      const rawSave = localStorage.getItem(SAVE_KEY);

      if (!rawSave) {
        return {
          hasSave: false,
          currentSector: 1,
          highestUnlockedSector: 1,
        };
      }

      const parsedSave = JSON.parse(rawSave);

      const currentSector = Number(parsedSave.currentSector);
      const highestUnlockedSector = Number(parsedSave.highestUnlockedSector);

      const safeCurrentSector =
        Number.isInteger(currentSector) && this.levelConfigs[currentSector]
          ? currentSector
          : 1;

      const safeHighestUnlockedSector =
        Number.isInteger(highestUnlockedSector) &&
        highestUnlockedSector >= safeCurrentSector
          ? highestUnlockedSector
          : safeCurrentSector;

      return {
        hasSave: true,
        currentSector: safeCurrentSector,
        highestUnlockedSector: safeHighestUnlockedSector,
      };
    } catch (error) {
      console.warn("[SAVE] Не удалось прочитать сохранение:", error);

      return {
        hasSave: false,
        currentSector: 1,
        highestUnlockedSector: 1,
      };
    }
  }

  saveProgress(sectorId = this.currentLevelId) {
    const safeSectorId = this.levelConfigs[sectorId] ? sectorId : 1;

    const previousHighest = this.savedProgress?.highestUnlockedSector ?? 1;

    this.savedProgress = {
      hasSave: true,
      currentSector: safeSectorId,
      highestUnlockedSector: Math.max(previousHighest, safeSectorId),
    };

    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.savedProgress));

      console.log("[SAVE] Progress saved:", this.savedProgress);
    } catch (error) {
      console.warn("[SAVE] Не удалось сохранить прогресс:", error);
    }
  }

  deleteSavedProgress() {
    this.savedProgress = {
      hasSave: false,
      currentSector: 1,
      highestUnlockedSector: 1,
    };

    try {
      localStorage.removeItem(SAVE_KEY);
      console.log("[SAVE] Progress deleted");
    } catch (error) {
      console.warn("[SAVE] Не удалось удалить сохранение:", error);
    }
  }

  async prepareNewGame(onProgress = () => {}) {
    if (this.isPreparingGame) {
      return;
    }

    const nextFrame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));

    // Если комнаты уже были прогреты в этой вкладке,
    // не гоняем снова Room 1 → Room 2 → Room 3.
    if (this.hasPrewarmedRooms) {
      const quickStart = performance.now();

      onProgress("Быстрая подготовка…", 25);
      await nextFrame();

      // После первого полного прогрева тут уже не нужно снова собирать комнаты.
      // Даем UI один кадр, чтобы игрок увидел короткую проверку.
      onProgress("Проверка готовых шейдеров…", 75);
      await nextFrame();

      onProgress("Система готова", 100);
      await nextFrame();

      console.log(
        `[PREPARE] Quick start completed in ${Math.round(
          performance.now() - quickStart,
        )} ms`,
      );

      return;
    }

    this.isPreparingGame = true;

    // Во время последовательного прогрева комнат не уничтожаем материалы,
    // иначе Three.js удалит только что скомпилированные программы.
    if (this.levelBuilder) {
      this.levelBuilder.preservePrewarmedMaterials = true;
    }

    const totalStart = performance.now();

    const compileCurrentScene = async () => {
      // Обновляем мировые матрицы перед компиляцией.
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);

      // Даём загрузчику один кадр перед тяжёлой подготовкой.
      await nextFrame();

      const previousRenderTarget = this.renderer.getRenderTarget();

      // EffectComposer сначала рисует сцену во внутренний render target.
      // Поэтому шейдеры нужно компилировать именно для этой цели,
      // иначе первый composer.render() создаст дополнительные программы.
      const composerRenderTarget =
        this.composer?.readBuffer || this.composer?.renderTarget1 || null;

      const shaderStart = performance.now();

      try {
        if (composerRenderTarget) {
          this.renderer.setRenderTarget(composerRenderTarget);
        }

        if (typeof this.renderer.compileAsync === "function") {
          await this.renderer.compileAsync(this.scene, this.camera);
        } else {
          console.warn(
            "[PREPARE] compileAsync недоступен, используется compile().",
          );

          this.renderer.compile(this.scene, this.camera);
        }
      } finally {
        this.renderer.setRenderTarget(previousRenderTarget);
      }

      console.log(
        `[GPU DIAG] Компиляция шейдеров: ${(performance.now() - shaderStart).toFixed(1)} ms`,
      );

      this.renderer.info.reset();

      const renderStart = performance.now();

      this.composer.render();

      console.log(
        `[GPU DIAG] Подготовительный рендер: ${(performance.now() - renderStart).toFixed(1)} ms`,
      );

      await nextFrame();
    };

    const runStage = async (label, percentBefore, percentAfter, task) => {
      const stageStart = performance.now();

      onProgress(label, percentBefore);
      await nextFrame();

      await task();

      const stageTime = Math.round(performance.now() - stageStart);

      console.log(`[PREPARE] ${label} completed in ${stageTime} ms`);

      onProgress(`${label} готово`, percentAfter);
      await nextFrame();
    };

    try {
      await runStage("Подготовка комнаты 1…", 5, 25, async () => {
        // Комната 1 уже построена при создании LevelBuilder.
        await compileCurrentScene();
      });

      await runStage("Подготовка комнаты 2…", 25, 55, async () => {
        this.levelBuilder.buildRoom(2);

        if (this.cameraController) {
          this.cameraController.invalidateWallsCache();
        }

        await compileCurrentScene();
      });

      await runStage("Подготовка комнаты 3…", 55, 80, async () => {
        this.levelBuilder.buildRoom(3);

        if (this.cameraController) {
          this.cameraController.invalidateWallsCache();
        }

        await compileCurrentScene();
      });

      await runStage("Возврат в комнату 1…", 80, 96, async () => {
        this.levelBuilder.buildRoom(1);

        if (this.cameraController) {
          this.cameraController.invalidateWallsCache();
        }

        await compileCurrentScene();
      });

      // Возвращаем логическое состояние первой комнаты.
      this.currentLevelId = 1;
      this.targetLevelId = null;

      // Полный прогрев комнат успешно завершён.
      // Следующие "Новая игра" в этой вкладке будут быстрыми.
      this.hasPrewarmedRooms = true;

      const totalTime = Math.round(performance.now() - totalStart);

      onProgress(`Система готова за ${(totalTime / 1000).toFixed(1)} сек`, 100);
      await nextFrame();

      console.log(`[PREPARE] Full prewarm completed in ${totalTime} ms`);
    } catch (error) {
      console.error("[PREPARE] Ошибка прогрева комнат:", error);
      throw error;
    } finally {
      if (this.levelBuilder) {
        this.levelBuilder.preservePrewarmedMaterials = false;
      }

      this.isPreparingGame = false;
    }
  }

  hardResetTransitions() {
    this.roomFinale = null;
    // Инвалидируем все старые отложенные действия переходов.
    this.transitionResetToken = (this.transitionResetToken || 0) + 1;

    // Останавливаем таймеры интро.
    if (this.introTimeout) {
      clearTimeout(this.introTimeout);
      this.introTimeout = null;
    }

    if (this.introImpactCheck) {
      clearInterval(this.introImpactCheck);
      this.introImpactCheck = null;
    }

    // Останавливаем таймер финального выхода комнаты 2.
    if (this.roomExitCloseTimer) {
      clearTimeout(this.roomExitCloseTimer);
      this.roomExitCloseTimer = null;
    }

    // Сбрасываем лифтовые фазы.
    this.isElevatorSequenceActive = false;
    this.elevatorPhase = "";
    this.targetLevelId = null;
    this.activeExitElevator = null;
    this.elevatorCameraInitialized = false;
    this.activeRoomExitElevatorId = null;
    this.elevatorEntryDoor = null;
    this.elevatorHoldPos = null;
    this.elevatorSettlingTime = 0;
    this.roomExitHoldPos = null;
    this.elevatorStopStableTime = 0;
    this.isExitDoorClosingPending = false;
    // Сброс звуковой последовательности лифта.

    this.elevatorChimeTime = 0;
    this.elevatorChimePlayed = false;
    this.elevatorDoorSoundPlayed = false;

    if (this.fadeScreen) {
      this.fadeScreen.style.opacity = "0";
    }
  }

  beginExitToMenu() {
    // Начинаем мягкий выход: мир ещё виден за дверями,
    // но новые лифтовые триггеры и кат-сцены уже запрещены.
    this.isExitingToMenu = true;
    this.isGameActive = true;

    // Инвалидируем старые отложенные переходы.
    this.transitionResetToken = (this.transitionResetToken || 0) + 1;

    // Останавливаем опасные таймеры, которые могут позже открыть/закрыть двери.
    if (this.roomExitCloseTimer) {
      clearTimeout(this.roomExitCloseTimer);
      this.roomExitCloseTimer = null;
    }

    if (this.introTimeout) {
      clearTimeout(this.introTimeout);
      this.introTimeout = null;
    }

    if (this.introImpactCheck) {
      clearInterval(this.introImpactCheck);
      this.introImpactCheck = null;
    }

    // Останавливаем старую лифтовую кат-сцену,
    // но НЕ замораживаем физику мгновенно.
    this.isElevatorSequenceActive = false;
    this.elevatorPhase = "";
    this.targetLevelId = null;
    this.activeExitElevator = null;
    this.elevatorCameraInitialized = false;
    this.activeRoomExitElevatorId = null;
    this.elevatorEntryDoor = null;
    this.elevatorHoldPos = null;
    this.elevatorSettlingTime = 0;
    this.roomExitHoldPos = null;
    this.elevatorStopStableTime = 0;
    this.isExitDoorClosingPending = false;

    if (this.playerController) {
      this.playerController.isLocked = true;

      // Не даём шару продолжать разгоняться от старого управления.
      if (this.playerController.keys) {
        for (const key in this.playerController.keys) {
          this.playerController.keys[key] = false;
        }
      }
    }

    if (audioManager?.stopOpenDoor) audioManager.stopOpenDoor();
    if (audioManager?.stopBoxSlide) audioManager.stopBoxSlide();
  }

  finishExitToMenu() {
    // Двери хаба уже закрылись. Теперь игровой мир действительно заморожен.
    this.isExitingToMenu = false;
    this.isGameActive = false;
    this.isPaused = true;

    if (this.playerController) {
      this.playerController.isLocked = true;
    }

    // Обнуляем dt, чтобы после долгого меню физика не получила большой скачок.
    this.lastTime = performance.now();
  }

  startGameplaySession() {
    const finishStart = () => {
      this.hasStartedGame = true;

      if (!this.savedProgress?.hasSave) {
        this.saveProgress(this.currentLevelId);
      }

      this.isGameActive = true;
      this.isExitingToMenu = false;
      this.isPaused = false;

      if (this.playerController) {
        this.playerController.isLocked = false;
      }

      if (this.controls) {
        this.controls.enabled = true;
      }

      this.unlockGameplayCamera?.();

      // Отбрасываем всё время, которое ушло на GPU-прогрев.
      this.lastTime = performance.now();

      // Комната уже полностью готова.
      // Теперь плавно показываем её игроку.
      if (this.fadeScreen) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            this.fadeScreen.style.opacity = "0";
          });
        });
      }
    };

    // Если финальный уровень ещё прогревается,
    // не отдаём управление до завершения.
    if (this.finalRoomWarmupPromise) {
      const pendingWarmup = this.finalRoomWarmupPromise;

      this.finalRoomWarmupPromise = null;

      pendingWarmup
        .then(() => {
          finishStart();
        })
        .catch((error) => {
          console.error("[FINAL WARMUP] Start fallback:", error);

          // Даже при ошибке прогрева не блокируем игру навсегда.
          finishStart();
        });

      return;
    }

    finishStart();
  }

  lockGameplayLookInput() {
    // Сразу запрещаем игроку вращать камеру мышью,
    // но CameraController продолжает работать и может
    // сам корректно поставить камеру относительно геометрии.
    if (this.controls) {
      if (this.savedPointerSpeed === undefined) {
        this.savedPointerSpeed = this.controls.pointerSpeed ?? 1.0;
      }

      this.controls.pointerSpeed = 0;
    }
  }

  lockGameplayCamera() {
    // Сначала запрещаем ручное вращение мышью.
    this.lockGameplayLookInput();

    // Затем полностью фиксируем автоматическую игровую камеру.
    if (this.cameraController) {
      this.cameraController.enabled = false;
    }

    if (this.cameraPivot) {
      this.cameraPivot.rotation.z = 0;
    }
  }

  unlockGameplayCamera() {
    // Возвращаем чувствительность мыши.
    if (this.controls) {
      this.controls.pointerSpeed = this.savedPointerSpeed ?? 1.0;
      this.savedPointerSpeed = undefined;
    }

    // Возвращаем колесико зума.
    if (this.cameraController) {
      this.cameraController.enabled = true;
    }
  }

  getCurrentLevelConfig() {
    const config = this.levelConfigs[this.currentLevelId];

    if (!config) {
      console.warn(
        `[LEVEL] Missing config for level ${this.currentLevelId}. Falling back to level 1.`,
      );
      return this.levelConfigs[1];
    }

    return config;
  }

  getNextLevelId() {
    const config = this.getCurrentLevelConfig();
    return config.nextLevelId || null;
  }

  getCurrentExitTrigger() {
    const config = this.getCurrentLevelConfig();

    return (
      config.exitTrigger || {
        xMin: -4.0,
        xMax: 4.0,
        zMin: 15.0,
        zMax: 19.0,
      }
    );
  }

  getCurrentExitActivationZone(levelId = this.currentLevelId) {
    const config = this.levelConfigs[levelId];

    if (
      !config ||
      !config.nextLevelId ||
      !config.exitElevator?.activationZone
    ) {
      return null;
    }

    return config.exitElevator.activationZone;
  }

  getExitDoorFrame(exitElevator) {
    const { doorPosition, approachPoint } = exitElevator;
    const dx = approachPoint.x - doorPosition.x;
    const dz = approachPoint.z - doorPosition.z;
    const distance = Math.hypot(dx, dz);

    return {
      ...doorPosition,
      normalX: dx / distance,
      normalZ: dz / distance,
    };
  }

  isExitPassageBlocked(passage) {
    const {
      x,
      z,
      normalX,
      normalZ,
      markerDistance,
      doorHalfWidth,
      markerHalfWidth,
      cabinHalfWidth,
      cabinDepth,
    } = passage;

    return this.levelBuilder.pushableObjects.some(({ body }) => {
      if (!body) return false;
      if (body.aabbNeedsUpdate) body.updateAABB();

      const { lowerBound, upperBound } = body.aabb;
      const dx = (lowerBound.x + upperBound.x) / 2 - x;
      const dz = (lowerBound.z + upperBound.z) / 2 - z;
      const halfX = (upperBound.x - lowerBound.x) / 2;
      const halfZ = (upperBound.z - lowerBound.z) / 2;

      const depth = dx * normalX + dz * normalZ;
      const side = dx * normalZ - dz * normalX;
      const halfDepth = halfX * Math.abs(normalX) + halfZ * Math.abs(normalZ);
      const halfSide = halfX * Math.abs(normalZ) + halfZ * Math.abs(normalX);
      const nearDepth = depth - halfDepth;
      const farDepth = depth + halfDepth;

      const inCabin =
        nearDepth < 0 &&
        farDepth > -cabinDepth &&
        side - halfSide < cabinHalfWidth &&
        side + halfSide > -cabinHalfWidth;
      if (inCabin) return true;

      const near = Math.max(nearDepth, 0);
      const far = Math.min(farDepth, markerDistance);
      if (near >= far) return false;

      const widthAt = (depthAlongPassage) =>
        THREE.MathUtils.lerp(
          doorHalfWidth,
          markerHalfWidth,
          depthAlongPassage / markerDistance,
        );
      const halfWidth = Math.max(widthAt(near), widthAt(far));

      return side - halfSide < halfWidth && side + halfSide > -halfWidth;
    });
  }

  // ==========================================
  // ПРОВЕРКА ПЕРЕКРЫТИЯ КРИСТАЛЛА
  // ==========================================

  isExitMarkerOccludedByObject(marker) {
    if (!marker?.visible) return false;

    // Создаём вспомогательные объекты
    // только один раз.

    if (!this.exitMarkerOcclusionRay) {
      this.exitMarkerOcclusionRay = new THREE.Raycaster();

      this.exitMarkerCameraPosition = new THREE.Vector3();

      this.exitMarkerWorldPosition = new THREE.Vector3();

      this.exitMarkerRayDirection = new THREE.Vector3();
    }

    const raycaster = this.exitMarkerOcclusionRay;

    const origin = this.exitMarkerCameraPosition;
    const target = this.exitMarkerWorldPosition;
    const direction = this.exitMarkerRayDirection;

    this.camera.getWorldPosition(origin);
    marker.getWorldPosition(target);

    direction.subVectors(target, origin);

    const distance = direction.length();

    if (distance < 0.01) return false;

    direction.normalize();

    raycaster.set(origin, direction);

    raycaster.near = 0;
    raycaster.far = distance;

    // ========================================
    // ПОДВИЖНЫЕ ОБЪЕКТЫ
    // ========================================

    const obstacles = this.levelBuilder.pushableObjects
      .map((item) => item.mesh)
      .filter((mesh) => mesh?.visible);

    const obstacleHit = raycaster.intersectObjects(obstacles, false)[0];

    if (!obstacleHit) return false;

    // ========================================
    // СТЕНЫ И ДВЕРИ
    // ========================================

    const walls = this.sceneManager.walls
      .map((item) => item.mesh)
      .filter(Boolean);

    const wallHit = raycaster.intersectObjects(walls, false)[0];

    // Если перед кубом находится стена,
    // пунктир не показываем.

    if (wallHit && wallHit.distance < obstacleHit.distance) {
      return false;
    }

    return true;
  }

  updateExitPassage(dt = 0) {
    const playerBody = this.playerController?.body;
    if (!playerBody || !this.levelBuilder) return false;

    const zone = this.getCurrentExitActivationZone();
    const exitElevator = this.getCurrentExitElevator();
    if (!zone || !exitElevator) return false;

    let marker = this.exitElevatorMarker;
    if (
      marker?.parent?.parent !== this.levelBuilder.currentRoomGroup ||
      marker?.userData.levelId !== this.currentLevelId
    ) {
      marker = null;
    }

    if (!marker || (!marker.visible && !marker.userData.collected)) {
      return false;
    }

    if (marker.visible && this.currentLevelId !== 1) {
      const hover = marker.userData.hover;

      hover.time += dt;

      marker.rotation.y = (hover.time * 2 * Math.PI) / 8;

      marker.position.y =
        hover.baseY + 0.12 * Math.sin((hover.time * 2 * Math.PI) / 2.5);
    }
    const { passage, outline } = marker.userData;
    const blocked = this.isExitPassageBlocked(passage);
    outline.visible = blocked;

    // ==========================================
    // СОСТОЯНИЕ ДИСПЛЕЯ ВЫХОДНОГО ЛИФТА
    // ==========================================

  if (
  marker.visible &&
  !marker.userData.collected &&
  !this.isElevatorSequenceActive
) {
      this.levelBuilder.setElevatorDisplayState(exitElevator.doorId, {
        mode: blocked ? "blocked" : "next",
        nextLevelNumber: this.getNextLevelId(),
      });
    }
    // Пунктир отображается только при
    // заблокированном выходе и перекрытии
    // кристалла подвижным объектом.

    const occludedEdges = marker.userData.occludedEdges;

    if (occludedEdges) {
      occludedEdges.visible =
        blocked && marker.visible && this.isExitMarkerOccludedByObject(marker);
    }
    if (blocked) {
      const phase = (performance.now() / 3600) * 2 * Math.PI;
      outline.material.opacity = 0.12 + 0.04 * Math.cos(phase);
    }

    const [crystal, edges] = marker.children;
    const edgeColor = blocked ? 0xffca54 : 0x98ffb8;
    crystal.material.color.setHex(blocked ? 0xe0ddd6 : 0xd6e0d9);
    edges.material.color.setHex(edgeColor).multiplyScalar(0.45);

    edges.material.emissive.setHex(edgeColor);

    edges.material.emissiveIntensity = 0.16;

    // ==========================================
    // МАТЕРИАЛИЗАЦИЯ ЗЕЛЁНОГО КРИСТАЛЛА
    // ==========================================

    const revealProgress = marker.userData.revealProgress;

    if (revealProgress !== undefined) {
      const baseScale = marker.userData.revealBaseScale;

      if (blocked || revealProgress >= 1) {
        // Возвращаем стандартный внешний вид.
        // Жёлтый кристалл не материализуется.

        if (Number.isFinite(baseScale)) {
          marker.scale.setScalar(baseScale);
        }

        crystal.material.opacity = marker.userData.faceOpacity;
        edges.material.emissiveIntensity = 0.16;

        delete marker.userData.revealProgress;
        delete marker.userData.revealBaseScale;
      } else if (baseScale !== undefined) {
        const t = revealProgress;

        // Плавное увеличение до обычного размера.

        const growth = THREE.MathUtils.smoothstep(t, 0.0, 0.65);

        marker.scale.setScalar(
          baseScale * THREE.MathUtils.lerp(0.25, 1.0, growth),
        );

        // Постепенное проявление граней.

        const faceReveal = THREE.MathUtils.smoothstep(t, 0.3, 0.6);

        crystal.material.opacity = marker.userData.faceOpacity * faceReveal;

        // Проявление свечения рёбер.

        const edgeReveal = THREE.MathUtils.smoothstep(t, 0.0, 0.3);

        // Мягкий энергетический импульс.

        const pulseProgress = THREE.MathUtils.clamp((t - 0.6) / 0.4, 0, 1);

        const pulse = Math.sin(Math.PI * pulseProgress);

        edges.material.emissiveIntensity = 0.16 * edgeReveal + 0.65 * pulse;
      }
    }

    // ==========================================
    // СВЕЧЕНИЕ ВЫХОДНОГО КРИСТАЛЛА
    // ==========================================

    const data = marker.userData;

    const coreProgress = blocked ? 1 : (data.revealProgress ?? 1);

    const coreReveal = THREE.MathUtils.smoothstep(coreProgress, 0.2, 0.65);

    const energyCore = data.energyCore;
    const innerGlow = data.energyInnerGlow;
    const aura = data.energyAura;

    // ==========================================
    // ЭНЕРГЕТИЧЕСКОЕ ДЫХАНИЕ КРИСТАЛЛА
    // ==========================================

    const breathDuration = 4.0;

    const breath =
      (1 + Math.cos((data.hover.time * Math.PI * 2) / breathDuration)) * 0.5;

    const breathSize = 0.65 + breath * 0.35;

    const breathBrightness = 0.5 + breath * 0.5;

    // Ориентируем градиенты к камере.

    if (energyCore && innerGlow && aura) {
      this.camera.getWorldQuaternion(data.glowQuaternion);

      marker.getWorldQuaternion(data.glowParentQuaternion);

      data.glowParentQuaternion.invert();

      data.glowQuaternion.premultiply(data.glowParentQuaternion);

      energyCore.quaternion.copy(data.glowQuaternion);

      innerGlow.quaternion.copy(data.glowQuaternion);

      aura.quaternion.copy(data.glowQuaternion);

      // Яркое маленькое ядро.

      energyCore.material.color.setHex(edgeColor).multiplyScalar(1.3);

      energyCore.material.opacity = 0.55 * coreReveal * breathBrightness;

      energyCore.scale.setScalar(breathSize);

      // Мягкое внутреннее свечение.

      innerGlow.material.color.setHex(edgeColor);

      innerGlow.material.opacity = 0.45 * coreReveal * breathBrightness;

      innerGlow.scale.setScalar(breathSize);

      // Рассеянное внешнее свечение.

      aura.material.color.setHex(edgeColor);

      aura.material.opacity = 0.22 * coreReveal * breathBrightness;

      aura.scale.setScalar(breathSize);
    }

    // Слабое собственное свечение стекла.

    crystal.material.emissive.setHex(edgeColor);

    crystal.material.emissiveIntensity = 0.18 * coreReveal * breathBrightness;

    // ==========================================
    // ДЫШАЩЕЕ СВЕЧЕНИЕ НА ПОЛУ
    // ==========================================

    const floorGlow = data.floorGlow;

    if (floorGlow) {
     const floorOffset =
  this.getCurrentLevelConfig().exitFloorGlowOffset ?? 0.045;

      const markerScale = marker.scale.x;

      floorGlow.position.set(
        0,
        (this.levelBuilder.floorY + floorOffset - marker.position.y) /
          markerScale,
        0,
      );

      const hoverOffset = marker.position.y - data.hover.baseY;

      const heightFactor = THREE.MathUtils.clamp(hoverOffset / 0.12, -1, 1);

      // При подъёме световое пятно расширяется.

      const glowSpread = 1.0 + heightFactor * 0.08;

      floorGlow.scale.setScalar(glowSpread / markerScale);

      floorGlow.material.color.setHex(edgeColor);

      // При опускании пятно становится ярче.

      const glowBrightness = 1.0 - heightFactor * 0.12;

      floorGlow.material.opacity =
        0.45 * coreReveal * glowBrightness * breathBrightness;
    }

    const { x, z } = playerBody.position;
    const insideMarker =
      Math.hypot(x - marker.position.x, z - marker.position.z) <=
      marker.userData.radius;
    const insideExit = Math.hypot(x - zone.x, z - zone.z) <= zone.radius;

    if (!insideMarker && !insideExit) {
      marker.userData.needsReentry = false;
    } else if (blocked) {
      marker.userData.needsReentry = true;
    }

    const waiting = blocked || marker.userData.needsReentry === true;
    marker.userData.active =
      marker.visible &&
      !this.roomFinale &&
      !this.isElevatorSequenceActive &&
      !marker.userData.collected &&
      !waiting;

    return waiting;
  }

  getCurrentExitElevator() {
    const config = this.getCurrentLevelConfig();
    return config.exitElevator || null;
  }

  isExitElevatorUnlocked(levelId = this.currentLevelId) {
    const config = this.levelConfigs[levelId];
    const exitElevator = config?.exitElevator;

    if (!exitElevator || !config?.nextLevelId) {
      return false;
    }

    // Для старых конфигураций без поля unlocked сохраняем
    // прежнее совместимое поведение: выход считается доступным.
    return exitElevator.unlocked !== false;
  }

  setExitElevatorUnlocked(levelId, isUnlocked) {
    const config = this.levelConfigs[levelId];
    const exitElevator = config?.exitElevator;

    if (!exitElevator) {
      console.warn(
        `[ELEVATOR] Cannot change unlocked state: level ${levelId} has no exitElevator.`,
      );
      return false;
    }

    exitElevator.unlocked = Boolean(isUnlocked);

    // На случай блокировки уже открытого выхода сразу задаём
    // дверям закрытое целевое состояние.
    if (!exitElevator.unlocked && this.levelBuilder) {
      this.levelBuilder.closeElevator(exitElevator.doorId);
    }

    console.log(
      `[ELEVATOR] Level ${levelId} exit is now ${
        exitElevator.unlocked ? "unlocked" : "locked"
      }.`,
    );

    return true;
  }

  unlockExitElevator(levelId = this.currentLevelId) {
    return this.setExitElevatorUnlocked(levelId, true);
  }

  lockExitElevator(levelId = this.currentLevelId) {
    return this.setExitElevatorUnlocked(levelId, false);
  }

  getCurrentExitDoor() {
    const config = this.getCurrentLevelConfig();
    return config.entryDoor || "entrance";
  }

  loadLevel(levelId) {
    // Пока это только логическое переключение уровня.
    // На следующих этапах здесь будет:
    // unloadCurrentRoom();
    // buildRoom(levelId);
    this.currentLevelId = levelId;
    this.targetLevelId = null;
    this.saveProgress(levelId);
    console.log(`[LEVEL] Loaded level ${levelId}`);
  }

  getLevelStartPosition(levelId) {
    const config = this.levelConfigs[levelId];

    if (config && config.spawn) {
      return config.spawn;
    }

    return this.levelConfigs[1].spawn;
  }

  resetRoom1Tutorial() {
    // ==========================================
    // ОБУЧЕНИЕ ROOM 1 — СТАРТ С ЭТАПА 1
    // ==========================================

    this.room1Tutorial.step = 1;
    this.room1Tutorial.completedStages = 0;
    this.room1Tutorial.finale = null;
    this.room1Tutorial.exitMarker = null;
    this.room1Tutorial.state = "collecting";

    this.room1Tutorial.collected = 0;
    this.room1Tutorial.targetCount = 0;

    this.room1Tutorial.transitionTimer = 0;
    this.room1Tutorial.stage4Solved = false;

    this.room1Tutorial.stage3CurrentShelfIndex = 0;
    this.room1Tutorial.stage3PendingShelfIndex = -1;

    // Сбрасываем анимации.
    const animation = this.room1Tutorial.platformAnimation;

    animation.active = false;
    animation.time = 0;
    animation.direction = "forward";
    animation.platforms = [];
    animation.completionAction = null;

    this.room1Tutorial.stage4Transition.time = 0;
    this.room1Tutorial.stage5Transition.time = 0;
    this.room1Tutorial.stage5ShelvesAnimation.time = 0;

    if (!this.levelBuilder) {
      return;
    }

    // ==========================================
    // ВРЕМЕННЫЙ ТЕСТОВЫЙ ЗАПУСК С ЭТАПА 5
    // ==========================================

    const TEST_START_AT_STAGE_5 = false;

    if (TEST_START_AT_STAGE_5) {
      const builder = this.levelBuilder;

      // Этап 3 создаёт исходные объекты
      // четвёртого этапа, включая четыре куба.
      builder.buildRoom1TutorialStep(3);

      // Активируем физику кубов.
      builder.activateRoom1TutorialStage4TestCube();

      // Сразу размещаем кубы на полу,
      // без анимации падения с потолка.
      for (const cube of builder.room1TutorialStage4Cubes) {
        if (!cube.body) continue;

        cube.mesh.geometry.computeBoundingBox();
        const bounds = cube.mesh.geometry.boundingBox;
        const halfHeight = (bounds.max.y - bounds.min.y) / 2;

        const x = cube.startPosition.x;
        const z = cube.startPosition.z;
        const y = builder.floorY + halfHeight + 0.05;

        cube.body.position.set(x, y, z);
        cube.body.quaternion.set(0, 0, 0, 1);
        cube.body.velocity.set(0, 0, 0);
        cube.body.angularVelocity.set(0, 0, 0);
        cube.body.aabbNeedsUpdate = true;
        cube.body.wakeUp();

        cube.mesh.position.set(x, y, z);
        cube.mesh.quaternion.set(0, 0, 0, 1);
      }

      // Не показываем цветные зоны этапа 4.
      builder.setRoom1TutorialStage4TestPlatformProgress(0);

      // Создаём полки пятого этапа.
      builder.createRoom1TutorialStage5Shelves();

      // Две нижние полки сразу выдвинуты.
      // Верхняя остаётся спрятанной.
      for (const shelf of builder.room1TutorialStage5Shelves) {
        const isLower =
          shelf.name === "LowerLeft" || shelf.name === "LowerRight";

        builder.setRoom1TutorialPlatformProgress(shelf, isLower ? 1 : 0);
      }

      this.room1Tutorial.step = 5;
      this.room1Tutorial.completedStages = 4;
      this.room1Tutorial.state = "collecting";
      this.room1Tutorial.targetCount = builder.room1TutorialMarkers.filter(
        (marker) => marker.userData.stage5Role,
      ).length;

      console.log("[TEST] Room 1 started directly at Stage 5.");
    } else {
      this.startRoom1TutorialStep(1);
    }

    if (this.playerController) {
      this.playerController.isLocked = false;
    }

    console.log("[ROOM 1] Tutorial reset to Stage 1.");
  }

  // ==========================================
  // ОБЩИЙ ЗАПУСК АНИМАЦИИ ПЛАТФОРМ ROOM 1
  // ==========================================

  startRoom1PlatformAnimation({
    platforms,
    direction = "forward",
    duration = 0.75,
    completionAction = null,
  }) {
    const animation = this.room1Tutorial.platformAnimation;

    animation.active = true;

    animation.time = 0;
    animation.duration = duration;

    animation.direction = direction;

    animation.platforms = Array.isArray(platforms) ? platforms : [];

    if (direction === "forward") {
      for (const platform of animation.platforms) {
        if (platform?.kind !== "wallShelf") {
          continue;
        }

        const position = platform.mesh.getWorldPosition(new THREE.Vector3());

        audioManager?.playShelfExtend(position, duration);
      }
    }
    animation.completionAction = completionAction;
  }

  startRoom1TutorialStep(step) {
    if (!this.levelBuilder) return;

    this.room1Tutorial.step = step;
    this.room1Tutorial.state = "collecting";

    this.room1Tutorial.collected = 0;
    this.room1Tutorial.transitionTimer = 0;

    this.levelBuilder.buildRoom1TutorialStep(step);

    this.room1Tutorial.targetCount =
      this.levelBuilder.room1TutorialMarkers?.length ?? 0;

    // ==========================================
    // ЭТАП 2
    // Четыре ступени поднимаются из пола.
    // ==========================================

    if (step === 2) {
      // Пространственные звуки подъёмников.

      const platforms = this.levelBuilder.room1TutorialPlatforms;

      platforms.forEach((platform, index) => {
        const position = platform.mesh.getWorldPosition(new THREE.Vector3());

        position.y = this.levelBuilder.floorY;

        audioManager.playPlatformMove(position, index * 0.05, "forward");
      });

      this.startRoom1PlatformAnimation({
        platforms: this.levelBuilder.room1TutorialPlatforms,

        direction: "forward",
        duration: 1.1,

        completionAction: "unlock_player",
      });

      if (this.playerController) {
        this.playerController.isLocked = true;
      }

      return;
    }

    // ==========================================
    // ЭТАП 3
    // Одновременно появляются стартовая
    // и финишная полки.
    // ==========================================

    if (step === 3) {
      const shelves = this.levelBuilder.room1TutorialStage3Shelves || [];

      const routeShelves = shelves.filter((shelf) => shelf.role === "route");

      const startShelf = routeShelves[0];

      this.startRoom1PlatformAnimation({
        platforms: [startShelf].filter(Boolean),

        direction: "forward",
        duration: 0.8,

        completionAction: "stage3_initial_shelves_ready",
      });

      return;
    }

    // Обычный этап без анимации перестройки.
    if (this.playerController) {
      this.playerController.isLocked = false;
    }

    console.log(`[ROOM 1] Tutorial step ${step} started.`);
  }

  startRoomFinale() {
    if (this.roomFinale) return;

    const elevator = this.getCurrentExitElevator();
    const zone = this.getCurrentExitActivationZone();

    if (!elevator || !zone) return;

  const config = this.getCurrentLevelConfig();
const showExitCamera = config.showExitCamera === true;

const player = this.playerController;

if (showExitCamera) {
  player.isLocked = true;
  player.body.velocity.x = 0;
  player.body.velocity.z = 0;
  player.body.angularVelocity.set(0, 0, 0);
}

const exitMarker = this.createExitElevatorMarker(
  elevator,
  zone,
  config.exitMarkerZ ?? zone.z,
);

    if (this.currentLevelId === 1) {
      exitMarker.userData.stage5Role = "exit";
      this.levelBuilder.room1TutorialMarkers.push(exitMarker);
      this.room1Tutorial.state = "showing_exit";
    }

   this.roomFinale = {
  showExitCamera,
  time: 0,
      startYaw: this.cameraPivot.rotation.y,
      startPitch: this.cameraPivot.rotation.x,
      marker: exitMarker,
      revealed: false,
    };
  }

  updateRoomFinaleCamera(dt) {
    const finale = this.roomFinale;
    if (!finale) return;

    const pivot = this.cameraPivot;
   const turnDuration = finale.showExitCamera ? 1.6 : 0;
    const revealDuration = 1.0;
    finale.time += dt;

if (finale.showExitCamera) {
  const dx = finale.marker.position.x - pivot.position.x;
  const dy = finale.marker.position.y - pivot.position.y;
  const dz = finale.marker.position.z - pivot.position.z;

  const targetYaw = Math.atan2(-dx, -dz);
  const targetPitch = Math.atan2(dy, Math.hypot(dx, dz));

  // Выбираем короткий путь поворота камеры.
  const yawDifference = targetYaw - finale.startYaw;

  const shortestYaw = Math.atan2(
    Math.sin(yawDifference),
    Math.cos(yawDifference),
  );

  const t = THREE.MathUtils.smoothstep(
    finale.time,
    0,
    turnDuration
  );

  pivot.rotation.set(
    THREE.MathUtils.lerp(finale.startPitch, targetPitch, t),
    finale.startYaw + shortestYaw * t,
    0,
    "YXZ",
  );
}

    this.cameraController.update(dt, this.playerController.mesh.position);

    // ==========================================
    // ПОЯВЛЕНИЕ КРИСТАЛЛА ВЫХОДА
    // ==========================================

    if (!finale.revealed && finale.time >= turnDuration) {
      finale.revealed = true;
      finale.marker.visible = true;

      // Сохраняем оригинальный размер кристалла.

      finale.marker.userData.revealBaseScale = finale.marker.scale.x;

      finale.marker.userData.revealProgress = 0;

      this.updateExitPassage();

      // Пространственный звук материализации.

      if (finale.marker.visible) {
        finale.marker.getWorldPosition(this._tempVec);

        audioManager.playExitCrystalSpawn(this._tempVec);
      }
    }

    // ==========================================
    // ПРОГРЕСС МАТЕРИАЛИЗАЦИИ
    // ==========================================

    if (
      finale.revealed &&
      finale.marker.userData.revealBaseScale !== undefined
    ) {
      finale.marker.userData.revealProgress = THREE.MathUtils.clamp(
        (finale.time - turnDuration) / revealDuration,
        0,
        1,
      );
    }

    // Возвращаем управление после материализации.

  if (finale.time >= turnDuration + revealDuration) {
  if (finale.showExitCamera) {
    this.playerController.isLocked = false;
  }

  if (this.currentLevelId === 1) {
    this.room1Tutorial.state = "collecting";
  }

  this.roomFinale = null;
}
  }

  collectRoom1TutorialMarker(marker) {
    if (!marker) return;
    if (!marker.userData.active) return;
    if (marker.userData.collected) return;

    marker.userData.active = false;
    marker.userData.collected = true;

    marker.visible = false;

    this.room1Tutorial.collected += 1;

    const stage5Role = marker.userData.stage5Role;

    // Подбор обычного или выходного кристалла.
    // Верхний маркер Stage 5 обрабатывается отдельно.

    if (stage5Role !== "exit" && stage5Role !== "upper") {
      audioManager?.playCrystalCollect();
    }

    const route = marker.userData.powerRoute;

    if (route) {
      route.time = 0;

      // Звук передачи энергии к центру.

      const disk = this.levelBuilder.room1TutorialPowerDisk;

      if (disk) {
        const from = marker.getWorldPosition(new THREE.Vector3());

        const to = disk.mesh.getWorldPosition(new THREE.Vector3());

        from.y = this.levelBuilder.floorY + 0.15;
        to.y = this.levelBuilder.floorY + 0.15;

        audioManager.playEnergyTravel(from, to, 0.85);
      }

      if (route.rim) {
        route.rim.emissive.setHex(0x79dcff);
        route.rim.emissiveIntensity = 0.65;
      }

      return;
    }
    // ==========================================
    // ЭТАП 3 — ПОСЛЕДОВАТЕЛЬНЫЙ МАРШРУТ
    // ==========================================

    if (this.room1Tutorial.step === 3) {
      const shelves = this.levelBuilder?.room1TutorialStage3Shelves || [];
      const routeShelves = shelves.filter((shelf) => shelf.role === "route");
      const nextIndex = (marker.userData.stage3ShelfIndex ?? -1) + 1;

      marker.userData.stage3Indicator?.color.setHex(0x9de8ff);
      this.room1Tutorial.state = "rebuilding";

      if (nextIndex < routeShelves.length) {
        this.room1Tutorial.stage3PendingShelfIndex = nextIndex;
        this.startRoom1PlatformAnimation({
          platforms: [routeShelves[nextIndex]],
          direction: "forward",
          duration: 0.8,
          completionAction: "stage3_next_shelf_ready",
        });
        return;
      }

      const goal = this.levelBuilder.room1TutorialGoal;
      if (goal) {
        goal.visible = false;
        goal.userData.active = false;
      }

      this.startRoom1PlatformAnimation({
        platforms: [this.levelBuilder.room1TutorialStage3FinishShelf],
        direction: "forward",
        duration: 0.8,
        completionAction: "stage3_finish_shelf_ready",
      });
      return;
    }

    // ==========================================
    // ЭТАП 5 — ФИНАЛЬНЫЕ ТРИ МАРКЕРА
    // ==========================================

    if (this.room1Tutorial.step === 5) {
      const markers = this.levelBuilder?.room1TutorialMarkers || [];

      const role = marker.userData.stage5Role;

      // ------------------------------------------
      // СОБРАН ОДИН ИЗ ДВУХ НИЖНИХ
      // ------------------------------------------

      if (role === "lowerLeft" || role === "lowerRight") {
        const lowerMarkers = markers.filter(
          (item) =>
            item.userData.stage5Role === "lowerLeft" ||
            item.userData.stage5Role === "lowerRight",
        );

        const lowerCollected = lowerMarkers.filter(
          (item) => item.userData.collected === true,
        ).length;

        console.log(`[ROOM 1] Stage 5: lower markers ${lowerCollected}/2.`);

        // Оба нижних собраны —
        // включаем верхний.
        if (lowerCollected >= 2) {
          const upperShelf =
            this.levelBuilder?.room1TutorialStage5Shelves?.find(
              (shelf) => shelf.name === "UpperCenter",
            );

          if (upperShelf) {
            this.room1Tutorial.state = "stage5_upper_shelf_opening";

            this.room1Tutorial.stage5ShelvesAnimation.time = 0;

            upperShelf.stage5SoundPlayed = false;

            console.log("[ROOM 1] Stage 5: upper shelf opening.");
          }
        }

        return;
      }

      // ------------------------------------------
      // СОБРАН ВЕРХНИЙ МАРКЕР
      // ------------------------------------------

   if (role === "upper") {
  // Звук подбора финального пламени.
  audioManager.playFlameCollect();

  // Фиксируем завершение пятого этапа.
  this.completeRoom1Stage();

  // Финальное пламя Room 1.
  this.finishRoom1HUDStage();

  // Запускаем общую механику завершения комнаты.
  this.startRoomFinale();
  return;
}

      if (role === "exit") {
        this.room1Tutorial.state = "finished";
        this.unlockExitElevator(1);
        return;
      }

      return;
    }

    console.log(
      `[ROOM 1] Collected ${this.room1Tutorial.collected}/${this.room1Tutorial.targetCount}`,
    );

    if (this.room1Tutorial.collected >= this.room1Tutorial.targetCount) {
      this.room1Tutorial.state = "goal";

      this.levelBuilder?.showRoom1TutorialGoal();

      console.log(`[ROOM 1] Step ${this.room1Tutorial.step}: goal activated.`);
    }
  }

  completeRoom1TutorialStep() {
    if (this.room1Tutorial.state !== "goal") return;

    if (this.room1Tutorial.step === 3) {
      const body = this.playerController.body;
      body.velocity.x = 0;
      body.velocity.z = 0;
      body.angularVelocity.x = 0;
      body.angularVelocity.z = 0;
    }

    this.room1Tutorial.state = "goal_approaching";
    this.room1Tutorial.transitionTimer = 0;

    const goal = this.levelBuilder?.room1TutorialGoal;

    if (goal) {
      goal.userData.active = false;
    }

    if (this.playerController) {
      this.playerController.isLocked = true;
    }

    console.log(
      `[ROOM 1] Tutorial step ${this.room1Tutorial.step}: centering player.`,
    );
  }

  updateRoom1Stage3ShelfRetraction(shelves, previousTime, time) {
    const { shelfDelay, shelfDuration } = this.room1Tutorial.stage4Transition;

    for (let index = 0; index < shelves.length; index++) {
      const shelf = shelves[index];
      const startTime = index * shelfDelay;
      if (time <= startTime) continue;

      if (previousTime <= startTime) {
        shelf.marker?.userData.stage3Indicator?.color.setHex(0x48565f);

        const position = shelf.mesh.getWorldPosition(new THREE.Vector3());

        audioManager?.playShelfExtend(position, shelfDuration, "reverse");
      }

      const progress =
        time >= startTime + shelfDuration
          ? 1
          : (time - startTime) / shelfDuration;
      const eased = progress * progress * (3 - 2 * progress);
      this.levelBuilder.setRoom1TutorialPlatformProgress(shelf, 1 - eased);

      if (progress === 1) {
        shelf.extended = false;
      }
    }

    return (
      shelves.length === 0 ||
      time >= (shelves.length - 1) * shelfDelay + shelfDuration
    );
  }

  // ==========================================
  // СИНХРОНИЗАЦИЯ ДИСПЛЕЯ ВЫХОДНОГО ЛИФТА
  // ==========================================

  updateExitElevatorDisplay() {
    if (
      !this.isGameActive ||
      this.isPreparingGame ||
      this.isResetting ||
      this.isExitingToMenu ||
      this.isElevatorSequenceActive
    ) {
      return;
    }

    const builder = this.levelBuilder;

    const config = this.getCurrentLevelConfig();

    const doorId = config.exitElevator?.doorId;

    if (!builder || !doorId) return;

    const elevator = builder.getRoomElevator(doorId);

    if (!elevator?.displayState) return;

    // Получаем реальный прогресс комнаты.

    const progress = this.getRoomProgress();

    // У комнаты пока нет настроенных этапов.

    if (progress.total <= 0) return;

    // Не перезаписываем уже активированный
    // дисплей NEXT.

    const mode = elevator.displayState.mode;

    if (mode === "next" || mode === "transition" || mode === "blocked") {
      return;
    }

    builder.setElevatorDisplayState(doorId, {
      mode: progress.isComplete ? "complete" : "locked",

      completed: progress.completed,

      total: progress.total,

      nextLevelNumber: config.nextLevelId,
    });
  }

  // ==========================================
  // ОБЩИЙ ИГРОВОЙ ПРОГРЕСС КОМНАТЫ
  // ==========================================

  getRoomProgress(levelId = this.currentLevelId) {
    const config = this.levelConfigs[levelId];

    const total = config?.stageCount || 0;

    let completed = 0;

    // ROOM 1

    if (levelId === 1) {
      completed = this.room1Tutorial?.completedStages || 0;
    }

    // ROOM 2
    else if (levelId === 2) {
      completed =
        this.levelBuilder?.currentRoomId === 2 &&
        this.levelBuilder.room2CompletionFlame?.userData.collected === true
          ? 1
          : 0;
    }

    completed = Math.max(0, Math.min(total, completed));

    return {
      completed,
      total,

      isComplete: total > 0 && completed === total,
    };
  }

  // ==========================================
  // ФИКСАЦИЯ ЗАВЕРШЕНИЯ ЭТАПА ROOM 1
  // ==========================================

  completeRoom1Stage() {
    const tutorial = this.room1Tutorial;

    const total = this.levelConfigs[1]?.stageCount || 0;

    if (!tutorial || total <= 0) {
      return;
    }

    tutorial.completedStages = Math.min(
      total,

      Math.max(tutorial.completedStages, tutorial.step),
    );
  }

  // ==========================================
  // ЗАВЕРШЕНИЕ ТЕКУЩЕЙ ЗАДАЧИ HUD
  // ==========================================

  finishRoom1HUDStage() {
    if (!this.hud) return;

    const step = this.room1Tutorial.step;

    // Один этап — одна анимация завершения.
    if (this.hudCompletion?.step === step) {
      return;
    }

    const duration = this.hud.playCompletion("crystals", step - 1);

    // На последнем этапе подложка исчезает
    // одновременно с перелётом пламени.

    const stageCount = this.levelConfigs[this.currentLevelId]?.stageCount || 0;

    if (stageCount > 0 && step === stageCount) {
      this.hud.fadeOutModule("crystals");
    }

    this.hudCompletion = {
      step,
      until: performance.now() + duration,
      released: false,
    };
  }

  // ==========================================
  // СИНХРОНИЗАЦИЯ ИГРОВОГО HUD
  // ==========================================

  updateGameHUD() {
    if (!this.hud) return;

    // HUD отображается только во время игры.
    const visible =
      this.isGameActive &&
      !this.isPaused &&
      !this.isIntroPlaying &&
      !this.isPreparingGame &&
      !this.isResetting &&
      !this.isExitingToMenu &&
      !this.isElevatorSequenceActive;

    this.hud.setVisible(visible);

    if (!visible) {
      if (this.hudCompletion && !this.hudCompletion.released) {
        if (this.hudCompletion.step === 5) {
          this.hud.removeModule("crystals");
        } else {
          this.hud.emptyModule("crystals");
        }

        this.hudCompletion.released = true;
      }

      return;
    }

    // ==========================================
    // ROOM 1
    // ==========================================

    if (this.currentLevelId === 1) {
      const tutorial = this.room1Tutorial;
      const builder = this.levelBuilder;

      if (!tutorial || !builder) return;

      // ==========================================
      // РАННЕЕ ОТОБРАЖЕНИЕ HUD STAGE 4
      // ==========================================

      const stage4Cubes = builder.room1TutorialStage4Cubes || [];

      const showStage4DuringTransition =
        tutorial.state === "stage3_to_4" &&
        stage4Cubes.length === 4 &&
        stage4Cubes.every((cube) => cube.hasLanded === true);

      // ==========================================
      // ОБЩИЙ ПРОГРЕСС ROOM 1
      // ==========================================

      // Получаем реальный прогресс комнаты.

      const roomProgress = this.getRoomProgress();

      const stageCount = roomProgress.total;

      const completedStages = roomProgress.completed;

      // HUD самостоятельно управляет
      // визуальной задержкой отображения.

      const completion = this.hudCompletion;

      // ==========================================
      // ОЖИДАНИЕ ПОСАДКИ ПЛАМЕНИ
      // ==========================================

      if (
        completion &&
        !completion.released &&
        performance.now() < completion.until
      ) {
        // Пока огонёк летит, его целевая
        // ячейка должна оставаться пустой.

        this.hud.setRoomProgress(
          stageCount,

          Math.min(completedStages, completion.step - 1),
        );

        return;
      }

      // ==========================================
      // ОБНОВЛЕНИЕ ЦЕНТРАЛЬНОГО ПРОГРЕССА
      // ==========================================

      this.hud.setRoomProgress(stageCount, completedStages);

      // ==========================================
      // ЗАВЕРШЕНИЕ ВИЗУАЛЬНОГО ПЕРЕХОДА
      // ==========================================

      if (completion) {
        if (!completion.released) {
          // Центральный огонёк уже заполнен.
          // Запускаем эффект посадки.

          this.hud.finishStageFlight();

          if (completion.step === stageCount) {
            // ======================================
            // ФИНАЛЬНОЕ ЗАВЕРШЕНИЕ КОМНАТЫ
            // ======================================

            // Волна по всем собранным огонькам.

            this.hud.playRoomCompletion();
          } else {
            // Сохраняем пустую подложку
            // для следующей задачи.

            this.hud.emptyModule("crystals");
          }

          completion.released = true;
        }

        // Ожидаем начала следующего этапа.
        // Исключение — переход Stage 3 -> Stage 4,
        // когда все кубы уже приземлились.

        if (tutorial.step === completion.step) {
          if (!showStage4DuringTransition) {
            return;
          }
        } else {
          this.hudCompletion = null;
        }
      }
      // ==========================================
      // ПЕРЕХОД STAGE 4 -> STAGE 5
      // ==========================================

      if (tutorial.state === "stage4_to_5") {
        this.hud.emptyModule("crystals");
        return;
      }

      // ==========================================
      // STAGE 4 — ЦВЕТНЫЕ КУБЫ
      // ==========================================

      if (tutorial.step === 4 || showStage4DuringTransition) {
        const zones = builder.room1TutorialStage4Zones || [];

        if (zones.length !== 4) {
          this.hud.emptyModule("crystals");
          return;
        }

        // Постоянный порядок делений.
        // Не зависит от порядка установки кубов.

        const colorOrder = ["red", "blue", "green", "yellow"];

        const items = colorOrder.map((id) => {
          const zone = zones.find((item) => item.id === id);

          return {
            // Получаем цвет непосредственно
            // из материала игровой площадки.

            color: zone?.targetColor
              ? `#${zone.targetColor.getHexString()}`
              : "#79dcff",

            active: zone?.occupiedByCorrectCube === true,
          };
        });

        // Используем существующую подложку.

        this.hud.addModule("crystals", {
          icon: "cubes",
          showLabel: false,
          finalIcon: "flame",
        });

        this.hud.setModuleIcon("crystals", "cubes");

        this.hud.setColoredSegments("crystals", items);

        // ========================================
        // СОСТОЯНИЕ ПЛАМЕНИ STAGE 4
        // ========================================

        const goal = builder.room1TutorialGoal;

        const flameActive =
          items.every((item) => item.active) &&
          goal?.visible === true &&
          (goal?.userData.active === true ||
            tutorial.state === "goal_approaching");

        this.hud.setFinalIconActive("crystals", flameActive);

        this.hud.showModuleContent("crystals");

        return;
      }

      let current = 0;
      let total = 0;

      // ==========================================
      // STAGE 1, 2, 3
      // ==========================================

      if (tutorial.step >= 1 && tutorial.step <= 3) {
        current = tutorial.collected;
        total = tutorial.targetCount;
      }

      // ==========================================
      // STAGE 5
      // Только два нижних кристалла.
      // ==========================================

      if (tutorial.step === 5) {
        const markers = builder.room1TutorialMarkers || [];

        const lowerMarkers = markers.filter(
          (marker) =>
            marker.userData.stage5Role === "lowerLeft" ||
            marker.userData.stage5Role === "lowerRight",
        );

        total = lowerMarkers.length;

        current = lowerMarkers.filter(
          (marker) => marker.userData.collected === true,
        ).length;
      }

      // Нет активного условия — нет модуля.
      if (total <= 0) {
        this.hud.emptyModule("crystals");
        return;
      }

      // Создаём модуль, если его ещё нет.
      this.hud.addModule("crystals", {
        icon: "crystals",

        labelEN: "CRYSTALS",
        labelRU: "КРИСТАЛЛЫ",

        showLabel: false,

        finalIcon: "flame",
      });

      this.hud.setModuleIcon("crystals", "crystals");

      this.hud.setCounter("crystals", current, total);

      // ==========================================
      // СОСТОЯНИЕ ФИНАЛЬНОГО ПЛАМЕНИ
      // ==========================================

      const goal = builder.room1TutorialGoal;

      const flameActive =
        total > 0 &&
        current === total &&
        goal?.visible === true &&
        (goal?.userData.active === true ||
          tutorial.state === "goal_approaching");

      this.hud.setFinalIconActive("crystals", flameActive);

      // Плавно заполняем существующую панель
      // данными новой задачи.

      this.hud.showModuleContent("crystals");

      return;
    }

    // ==========================================
    // ROOM 2
    // ==========================================

    if (this.currentLevelId === 2) {
      const builder = this.levelBuilder;

      if (!builder) return;

      const solved = builder.room2PuzzleSolved === true;
      const flame = builder.room2CompletionFlame;
      const completed = flame?.userData.collected === true;

      // Пока пламя летит, центральная ячейка остаётся пустой.
      if (completed && performance.now() < flame.userData.hudCompletionUntil) {
        this.hud.setRoomProgress(1, 0);
        return;
      }

      this.hud.setRoomProgress(1, completed ? 1 : 0);

      if (completed) {
        if (!flame.userData.hudCompletionReleased) {
          this.hud.finishStageFlight();
          this.hud.playRoomCompletion();

          flame.userData.hudCompletionReleased = true;
        }

        this.hud.removeModule("crystals");
        return;
      }

      this.hud.addModule("crystals", {
        icon: "cubes",
        showLabel: false,
        finalIcon: "flame",
      });

      this.hud.setModuleIcon("crystals", "cubes");

      this.hud.setColoredSegments("crystals", [
        {
          color: "#ff4949",
          active: solved,
        },
      ]);

      this.hud.setFinalIconActive(
        "crystals",
        solved && flame?.visible === true,
      );

      this.hud.showModuleContent("crystals");

      return;
    }

    // В остальных комнатах пока нет
    // подключённых HUD-индикаторов.

    this.hud.removeModule("crystals");
    this.hud.removeRoomProgress();
  }

  isPlayerInsideRoomMarker(marker) {
    if (!marker) return false;
    if (!marker.visible) return false;
    if (!marker.userData.active) return false;

    const playerBody = this.playerController?.body;
    if (!playerBody) return false;

    const dx = playerBody.position.x - marker.position.x;
    const dz = playerBody.position.z - marker.position.z;

    const radius = marker.userData.radius ?? 1.5;

    const triggerY =
      marker.userData.triggerY ??
      marker.position.y + (CONFIG.PLAYER.RADIUS || 1.5);

    const dy = playerBody.position.y - triggerY;

    const insideHorizontal = dx * dx + dz * dz <= radius * radius;

    const insideVertical = Math.abs(dy) <= 0.9;

    return insideHorizontal && insideVertical;
  }

  updateRoomExitCrystal() {
    // Room 1 пока использует существующий
    // механизм подбора внутри обучения.
    if (this.currentLevelId === 1) return;

    if (!this.isGameActive) return;
    if (this.isPaused) return;
    if (this.isExitingToMenu) return;
    if (this.roomFinale) return;
    if (this.isElevatorSequenceActive) return;

    const marker = this.exitElevatorMarker;

    if (!this.isPlayerInsideRoomMarker(marker)) return;

    marker.userData.active = false;
    marker.userData.collected = true;
    marker.visible = false;

    this.unlockExitElevator(this.currentLevelId);
  }

  updateRoom2Completion(dt) {
    if (this.currentLevelId !== 2) return;
    if (!this.isGameActive) return;
    if (this.isPaused) return;
    if (this.isExitingToMenu) return;
    if (this.isElevatorSequenceActive) return;

    const flame = this.levelBuilder?.room2CompletionFlame;

    if (!flame?.visible) return;

    // Анимация пламени.
    if (flame.userData.powerHaloTime) {
      flame.userData.powerHaloTime.value += dt;
    }

    // Проверка подбора.
    if (!this.isPlayerInsideRoomMarker(flame)) return;

    flame.userData.active = false;
    flame.userData.collected = true;
    flame.visible = false;

    audioManager?.playFlameCollect();

    // Запускаем анимацию завершения задания в HUD.
    const duration = this.hud.playCompletion("crystals", 0);

    this.hud.fadeOutModule("crystals");

    flame.userData.hudCompletionUntil = performance.now() + duration;

    flame.userData.hudCompletionReleased = false;

    this.startRoomFinale();
  }

  updateRoom1Tutorial(dt) {
    if (this.currentLevelId !== 1) return;

    if (!this.isGameActive) return;
    if (this.isPaused) return;
    if (this.isExitingToMenu) return;
    if (this.isElevatorSequenceActive) return;

    if (!this.playerController?.body) return;
    if (!this.levelBuilder) return;

    const tutorial = this.room1Tutorial;
    const playerBody = this.playerController.body;
    for (const marker of this.levelBuilder.room1TutorialMarkers) {
      const hover = marker.userData.hover;
      if (!marker.visible || !hover) continue;

      hover.time += dt;
      marker.rotation.y = (hover.time * Math.PI * 2) / 8;
      marker.position.y =
        hover.baseY + 0.12 * Math.sin((hover.time * Math.PI * 2) / 2.5);
    }
    if (
      tutorial.state === "collecting" &&
      this.levelBuilder.updateRoom1TutorialPowerDisk(dt)
    ) {
      tutorial.state = "goal";
      this.levelBuilder.showRoom1TutorialGoal();
    }

    const powerGoal = this.levelBuilder.room1TutorialGoal;
    if (powerGoal?.visible && powerGoal.userData.powerHaloTime) {
      powerGoal.userData.powerHaloTime.value += dt;
    }
    if (
      tutorial.step === 4 &&
      (tutorial.state === "collecting" || tutorial.state === "goal")
    ) {
      const allCorrect = this.levelBuilder.updateRoom1TutorialStage4Zones();

      if (allCorrect !== tutorial.stage4Solved) {
        tutorial.stage4Solved = allCorrect;
        this.levelBuilder.setRoom1TutorialStage4GoalActive(allCorrect);
        tutorial.state = allCorrect ? "goal" : "collecting";
      }
    }

    // ==========================================
    // ОБЩАЯ АНИМАЦИЯ ПЛАТФОРМ ROOM 1
    // ==========================================

    const platformAnimation = tutorial.platformAnimation;

    if (
      tutorial.step === 3 &&
      tutorial.collected > 0 &&
      !platformAnimation.active &&
      ["collecting", "goal", "goal_approaching"].includes(tutorial.state) &&
      this.playerController.isGrounded === true &&
      playerBody.position.y <=
        this.levelBuilder.floorY + (CONFIG.PLAYER.RADIUS || 1.5) + 0.25
    ) {
      tutorial.state = "rebuilding";
      tutorial.collected = 0;
      tutorial.stage3CurrentShelfIndex = 0;
      tutorial.stage3PendingShelfIndex = -1;

      for (const marker of this.levelBuilder.room1TutorialMarkers) {
        marker.visible = false;
        marker.userData.active = false;
        marker.userData.collected = false;
      }

      const goal = this.levelBuilder.room1TutorialGoal;
      if (goal) {
        goal.visible = false;
        goal.userData.active = false;

        if (goal.userData.powerHaloTime) {
          goal.userData.powerHaloTime.value = 0;
        }
      }

      const shelves = this.levelBuilder.room1TutorialStage3Shelves
        .slice(1)
        .filter((shelf) => shelf.extended)
        .reverse();

      this.startRoom1PlatformAnimation({
        platforms: shelves,
        direction: "reverse",
        completionAction: "stage3_reset_shelf_ready",
      });
      return;
    }

    if (platformAnimation.active) {
      const previousTime = platformAnimation.time;
      platformAnimation.time += dt;

      const platforms = platformAnimation.platforms;
      const isStage3Reset =
        platformAnimation.completionAction === "stage3_reset_shelf_ready";
      let finished;

      if (isStage3Reset) {
        finished = this.updateRoom1Stage3ShelfRetraction(
          platforms,
          previousTime,
          platformAnimation.time,
        );
      } else {
        const progress = THREE.MathUtils.clamp(
          platformAnimation.time / platformAnimation.duration,
          0,
          1,
        );
        const eased = progress * progress * (3 - 2 * progress);
        const movementProgress =
          platformAnimation.direction === "reverse" ? 1 - eased : eased;

        for (const platform of platforms) {
          if (platform) {
            this.levelBuilder.setRoom1TutorialPlatformProgress(
              platform,
              movementProgress,
            );
          }
        }

        finished = progress >= 1;
      }

      if (finished) {
        const completionAction = platformAnimation.completionAction;

        platformAnimation.active = false;
        platformAnimation.time = 0;

        platformAnimation.platforms = [];
        platformAnimation.completionAction = null;

        // ========================================
        // ОБЫЧНОЕ ЗАВЕРШЕНИЕ АНИМАЦИИ
        // ========================================

        if (completionAction === "unlock_player") {
          if (tutorial.step === 2) {
            for (const marker of this.levelBuilder.room1TutorialMarkers) {
              marker.visible = true;
            }
          }
          if (this.playerController) {
            this.playerController.isLocked = false;
          }
        }

        // ========================================
        // ЭТАП 2 УЕХАЛ ПОД ПОЛ
        // ========================================
        else if (completionAction === "start_step_3") {
          this.startRoom1TutorialStep(3);
        }

        // ========================================
        // ПЕРВЫЕ ДВЕ ПОЛКИ ЭТАПА 3 ГОТОВЫ
        // ========================================
        else if (completionAction === "stage3_initial_shelves_ready") {
          const firstShelf = this.levelBuilder.room1TutorialStage3Shelves.find(
            (shelf) => shelf.role === "route",
          );

          if (firstShelf?.marker) {
            firstShelf.extended = true;
            firstShelf.marker.visible = true;
            firstShelf.marker.userData.active = true;
          }

          tutorial.stage3CurrentShelfIndex = 0;
          tutorial.stage3PendingShelfIndex = -1;
          tutorial.state = "collecting";

          if (this.playerController) {
            this.playerController.isLocked = false;
          }
        } else if (completionAction === "stage3_finish_shelf_ready") {
          const finishShelf = this.levelBuilder.room1TutorialStage3FinishShelf;
          finishShelf.extended = true;

          tutorial.state = "goal";
          this.levelBuilder.showRoom1TutorialGoal();
        } else if (completionAction === "stage3_reset_shelf_ready") {
          const firstMarker = this.levelBuilder.room1TutorialMarkers[0];
          firstMarker.userData.stage3Indicator?.color.setHex(0x48565f);
          firstMarker.visible = true;
          firstMarker.userData.active = true;

          tutorial.state = "collecting";
          this.playerController.isLocked = false;
        } else if (completionAction === "stage3_next_shelf_ready") {
          const shelves = this.levelBuilder.room1TutorialStage3Shelves || [];

          const routeShelves = shelves.filter(
            (shelf) => shelf.role === "route",
          );

          const nextIndex = tutorial.stage3PendingShelfIndex;

          const nextShelf = routeShelves[nextIndex];
          if (nextShelf) {
            nextShelf.extended = true;
          }

          if (nextShelf?.marker) {
            nextShelf.marker.visible = true;
            nextShelf.marker.userData.active = true;
          }

          tutorial.stage3CurrentShelfIndex = nextIndex;

          tutorial.stage3PendingShelfIndex = -1;

          tutorial.state = "collecting";

          console.log(`[ROOM 1] Stage 3: shelf ${nextIndex + 1} ready.`);
        }
      }

      // Пока помещение перестраивается,
      // никакие маркеры не проверяем.
      return;
    }

    // ==========================================
    // КАТ-СЦЕНА 3 → 4
    // ==========================================

    if (tutorial.state === "stage3_to_4") {
      const transition = tutorial.stage4Transition;
      const previousTime = transition.time;
      transition.time += dt;

      const time = transition.time;
  const liftEndTime = transition.borderDuration;

      // ==========================================
      // ЗВУК ОСНОВНОГО ПОДЪЁМА БОРДЮРА
      // ==========================================

   if (previousTime <= 0 && time > 0) {
        for (const border of this.levelBuilder.room1TutorialStage4Borders) {
          const position = border.mesh.getWorldPosition(new THREE.Vector3());

          position.y = this.levelBuilder.floorY;

          audioManager?.playBorderSound(
            "borderRise",
            position,
            transition.borderDuration,
          );
        }
      }

      if (previousTime < liftEndTime) {
      const progress = THREE.MathUtils.smoothstep(
  time,
  0,
  liftEndTime
);

        for (const border of this.levelBuilder.room1TutorialStage4Borders) {
          this.levelBuilder.setRoom1TutorialPlatformProgress(border, progress);
        }

        this.levelBuilder.setRoom1TutorialStage4TestPlatformProgress(progress);

        if (time >= liftEndTime) {
          this.levelBuilder.activateRoom1TutorialStage4TestCube();
        }
      }

      if (this.playerController.isLocked) {
        if (time < liftEndTime) return;

        const cubes = this.levelBuilder.room1TutorialStage4Cubes;
        for (const cube of cubes) {
          const body = cube.body;
          if (!body || cube.hasLanded) continue;

          cube.hasLanded = this.world.contacts.some(
            ({ bi, bj, ni, enabled }) =>
              enabled !== false &&
              ((bi === body && ni.y < -0.5) || (bj === body && ni.y > 0.5)),
          );
        }

        if (!cubes.every((cube) => cube.hasLanded)) return;
        this.playerController.isLocked = false;
      }

      // ==========================================
      // ОЖИДАНИЕ БЕЗОПАСНОГО СПУСКА С ПОЛОК
      // ==========================================

      if (transition.shelfTime === null) {
        const shelves = this.levelBuilder.room1TutorialStage3Shelves || [];

        let standingOnShelf = false;
        let standingOnOtherSurface = false;

        for (const contact of this.world.contacts) {
          const { bi, bj, ni, enabled } = contact;

          if (enabled === false) continue;

          let supportBody = null;

          // Проверяем только контакты,
          // которые поддерживают шар снизу.

          if (bi === playerBody && ni.y < -0.5) {
            supportBody = bj;
          } else if (bj === playerBody && ni.y > 0.5) {
            supportBody = bi;
          }

          if (!supportBody) continue;

          const isShelf = shelves.some((shelf) => shelf.body === supportBody);

          if (isShelf) {
            standingOnShelf = true;
          } else {
            standingOnOtherSurface = true;
          }
        }

        // Игрок покинул все полки
        // и уже находится на другой опоре.

        if (!standingOnShelf && standingOnOtherSurface) {
          transition.shelfTime = 0;
        }
      }

      if (transition.shelfTime !== null) {
        const previousShelfTime = transition.shelfTime;
        transition.shelfTime += dt;

        const shelvesFinished = this.updateRoom1Stage3ShelfRetraction(
          this.levelBuilder.room1TutorialStage3Shelves,
          previousShelfTime,
          transition.shelfTime,
        );

        if (shelvesFinished && time >= liftEndTime) {
          tutorial.step = 4;
          tutorial.state = "collecting";
        }
      }

      return;
    }

    // ==========================================
    // ПЕРЕХОД 4 → 5
    // Бордюр уходит вниз,
    // цветные зоны плавно исчезают.
    // ==========================================

    if (tutorial.state === "stage4_to_5") {
      const transition = tutorial.stage5Transition;

      const previousTime = transition.time;

      transition.time += dt;

      // Пауза после подбора пламени.

      if (transition.time < 0) return;

      // ==========================================
      // НАЧАЛО ОПУСКАНИЯ БОРДЮРА
      // ==========================================

      if (previousTime <= 0 && transition.time > 0) {
        for (const border of this.levelBuilder.room1TutorialStage4Borders) {
          // Отключаем физическую опору.

          if (border.body) {
            border.body.collisionFilterMask = 0;
          }

          // Пространственный звук механизма.

          const position = border.mesh.getWorldPosition(new THREE.Vector3());

          position.y = this.levelBuilder.floorY;

          audioManager?.playBorderSound(
            "borderLower",
            position,
            transition.duration,
          );
        }
      }

      const rawProgress = transition.time / transition.duration;

      const progress = THREE.MathUtils.clamp(rawProgress, 0, 1);

      const eased = progress * progress * (3 - 2 * progress);

      // ------------------------------------------
      // БОРДЮР ОПУСКАЕТСЯ
      // ------------------------------------------

      const borders = this.levelBuilder.room1TutorialStage4Borders || [];

      const borderProgress = 1 - eased;

      for (const border of borders) {
        this.levelBuilder.setRoom1TutorialPlatformProgress(
          border,
          borderProgress,
        );
      }

      // Будим кубы каждый кадр опускания бордюра
      const stage4Cubes = this.levelBuilder.room1TutorialStage4Cubes || [];
      for (const cube of stage4Cubes) {
        if (cube?.body) {
          cube.body.wakeUp();
        }
      }

      // ------------------------------------------
      // ЦВЕТНЫЕ ЗОНЫ ГАСНУТ
      // ------------------------------------------

      this.levelBuilder.setRoom1TutorialStage4TestPlatformProgress(1 - eased);

      // ------------------------------------------
      // ПЕРЕХОД ЗАВЕРШЁН
      // ------------------------------------------

      if (progress >= 1) {
        // ==========================================
        // ФИКСАЦИЯ БОРДЮРА В ПАЗАХ ПОЛА
        // ==========================================

        for (const border of this.levelBuilder.room1TutorialStage4Borders) {
          const position = border.mesh.getWorldPosition(new THREE.Vector3());

          position.y = this.levelBuilder.floorY;

          audioManager?.playBorderSound("borderLock", position);
        }

        this.levelBuilder.createRoom1TutorialStage5Shelves();

        tutorial.state = "stage5_shelves_opening";

        tutorial.stage5ShelvesAnimation.time = 0;

        if (this.playerController) {
          this.playerController.isLocked = true;
        }

        console.log("[ROOM 1] Stage 5 shelves opening.");
      }

      return;
    }

    // ==========================================
    // ЭТАП 5 — ПОЛКИ ВЫЕЗЖАЮТ ПО ОЧЕРЕДИ
    // ==========================================

    if (tutorial.state === "stage5_shelves_opening") {
      const animation = tutorial.stage5ShelvesAnimation;

      animation.time += dt;

      const allShelves = this.levelBuilder.room1TutorialStage5Shelves || [];

      const shelves = allShelves.filter(
        (shelf) => shelf.name === "LowerLeft" || shelf.name === "LowerRight",
      );

      for (let index = 0; index < shelves.length; index++) {
        const shelf = shelves[index];

        const startTime = index * animation.shelfDelay;

        const localTime = animation.time - startTime;

        if (localTime >= 0 && !shelf.stage5SoundPlayed) {
          shelf.stage5SoundPlayed = true;

          const position = shelf.mesh.getWorldPosition(new THREE.Vector3());

          audioManager?.playShelfExtend(position, animation.shelfDuration);
        }

        const rawProgress = localTime / animation.shelfDuration;

        const progress = THREE.MathUtils.clamp(rawProgress, 0, 1);

        this.levelBuilder.setRoom1TutorialPlatformProgress(shelf, progress);
      }

      const finishTime =
        shelves.length > 0
          ? (shelves.length - 1) * animation.shelfDelay +
            animation.shelfDuration
          : 0;

      if (animation.time >= finishTime) {
        tutorial.state = "collecting";

        if (this.playerController) {
          this.playerController.isLocked = false;
        }

        console.log("[ROOM 1] Stage 5 shelves ready.");
      }

      return;
    }

    // ==========================================
    // ЭТАП 5 — ВЫЕЗЖАЕТ ВЕРХНЯЯ ПОЛКА
    // ==========================================

    if (tutorial.state === "stage5_upper_shelf_opening") {
      const animation = tutorial.stage5ShelvesAnimation;

      animation.time += dt;

      const upperShelf = this.levelBuilder.room1TutorialStage5Shelves?.find(
        (shelf) => shelf.name === "UpperCenter",
      );

      if (!upperShelf) {
        return;
      }

      if (!upperShelf.stage5SoundPlayed) {
        upperShelf.stage5SoundPlayed = true;

        const position = upperShelf.mesh.getWorldPosition(new THREE.Vector3());

        audioManager?.playShelfExtend(position, animation.shelfDuration);
      }

      const rawProgress = animation.time / animation.shelfDuration;

      const progress = THREE.MathUtils.clamp(rawProgress, 0, 1);

      this.levelBuilder.setRoom1TutorialPlatformProgress(upperShelf, progress);

      if (progress >= 1) {
        const upperMarker = upperShelf.marker;

        if (upperMarker && !upperMarker.userData.collected) {
          const wasVisible = upperMarker.visible;

          upperMarker.visible = true;
          upperMarker.userData.active = true;

          if (!wasVisible) {
            audioManager.playFlameSpawn(
              upperMarker.getWorldPosition(new THREE.Vector3()),
            );
          }
        }

        tutorial.state = "collecting";

        console.log("[ROOM 1] Stage 5: upper shelf ready.");
      }

      return;
    }

    // ==========================================
    // ДОКАТЫВАНИЕ К ЦЕНТРУ ЗЕЛЁНОГО МАРКЕРА
    // ==========================================

    if (tutorial.state === "goal_approaching") {
      const goal = this.levelBuilder.room1TutorialGoal;

      if (!goal) {
        return;
      }

      // Если шар ещё в воздухе, не перехватываем его.
      // Пусть сначала естественно приземлится.
      if (this.playerController.isGrounded !== true) {
        return;
      }

      const reachedGoalCenter = this.movePlayerHorizontallyToTarget(
        {
          x: goal.position.x,
          z: goal.position.z,
        },
        {
          stopDistance: 0.06,
          maxSpeed: 3.5,
          minSpeed: 0.45,
          acceleration: 3.5,
        },
      );

      if (reachedGoalCenter) {
        const body = this.playerController.body;

        // Финально гасим движение.
        body.velocity.x = 0;
        body.velocity.z = 0;

        body.angularVelocity.x = 0;
        body.angularVelocity.z = 0;

        // Запоминаем точную текущую позицию интерполяции,
        // чтобы камера и меш не получили скачок.
        body.previousPosition.copy(body.position);
        body.interpolatedPosition.copy(body.position);

        if (this.playerController.mesh) {
          this.playerController.mesh.position.copy(body.position);
          this.playerController.mesh.quaternion.copy(body.quaternion);
        }

        // Теперь скрываем зелёный маркер.
        goal.visible = false;

        // Звук подбора пламени.
        audioManager.playFlameCollect();

        // Фиксируем реальное завершение этапа.
        this.completeRoom1Stage();

        // Запускаем визуальную реакцию HUD.
        this.finishRoom1HUDStage();

        if (tutorial.step === 3) {
          this.levelBuilder.createRoom1TutorialStage4Goal();

          const transition = tutorial.stage4Transition;
          transition.time = -0.5;
          transition.shelfTime = null;
          tutorial.state = "stage3_to_4";
          return;
        }

        // Теперь этап действительно завершён.
        tutorial.state = "transition";
        tutorial.transitionTimer = 0;

        console.log(
          `[ROOM 1] Tutorial step ${tutorial.step} centered and completed.`,
        );
      }

      return;
    }

    if (tutorial.state === "transition") {
      tutorial.transitionTimer += dt;

      const isPowerStage = tutorial.step === 1 || tutorial.step === 2;
      const powerDownDelay = 0.1;
      const powerDownDuration = 0.85;

      const transitionDuration = isPowerStage
        ? powerDownDelay + powerDownDuration
        : 0.55;
      const finished = tutorial.transitionTimer >= transitionDuration;

      if (isPowerStage) {
        const progress = finished
          ? 1
          : Math.max(
              0,
              (tutorial.transitionTimer - powerDownDelay) / powerDownDuration,
            );
        this.levelBuilder.setRoom1TutorialPowerDownProgress(progress);
      }

      if (finished) {
        const nextStep = tutorial.step + 1;

        // ==========================================
        // ОСОБЫЙ ПЕРЕХОД 2 → 3
        // Сначала старые ступени уходят под пол.
        // ==========================================

        if (tutorial.step === 2 && nextStep === 3) {
          tutorial.state = "rebuilding";
          this.playerController.isLocked = false;

          const oldPlatforms = this.levelBuilder.room1TutorialPlatforms || [];

          // Пространственные звуки опускания платформ.

          oldPlatforms.forEach((platform, index) => {
            const position = platform.mesh.getWorldPosition(
              new THREE.Vector3(),
            );

            position.y = this.levelBuilder.floorY;

            audioManager.playPlatformMove(position, index * 0.05, "reverse");
          });

          this.startRoom1PlatformAnimation({
            platforms: oldPlatforms,

            direction: "reverse",
            duration: 1.1,

            completionAction: "start_step_3",
          });

          return;
        }

        // ==========================================
        // ОСОБЫЙ ПЕРЕХОД 4 → 5
        // Опускаем бордюр и гасим цветные зоны.
        // Кубы остаются в комнате.
        // ==========================================

        if (tutorial.step === 4 && nextStep === 5) {
          tutorial.step = 5;

          tutorial.state = "stage4_to_5";

          tutorial.stage5Transition.time = -0.5;
          this.levelBuilder.setRoom1TutorialStage4GoalActive(false);

          // Пробуждаем кубы после отключения столкновений.
          const cubes = this.levelBuilder.room1TutorialStage4Cubes || [];

          for (const cube of cubes) {
            cube.body?.wakeUp();
          }

          if (this.playerController) {
            this.playerController.isLocked = true;
          }

          console.log("[ROOM 1] Starting transition 4 -> 5.");

          return;
        }

        // ==========================================
        // ОБЫЧНЫЙ ПЕРЕХОД
        // ==========================================

        if (nextStep <= tutorial.maxImplementedStep) {
          this.startRoom1TutorialStep(nextStep);
        } else {
          tutorial.state = "finished";

          if (this.playerController) {
            this.playerController.isLocked = false;
          }

          console.log(
            "[ROOM 1] All currently implemented tutorial steps completed.",
          );
        }
      }

      return;
    }

    const isPlayerInsideMarker = (marker) =>
      this.isPlayerInsideRoomMarker(marker);

    // ==========================================
    // СБОР СИНИХ МАРКЕРОВ
    // ==========================================

    if (tutorial.state === "collecting") {
      const markers = this.levelBuilder.room1TutorialMarkers || [];

      for (const marker of markers) {
        if (isPlayerInsideMarker(marker)) {
          this.collectRoom1TutorialMarker(marker);

          // За один физический кадр собираем максимум один.
          break;
        }
      }

      return;
    }

    // ==========================================
    // ЗЕЛЁНЫЙ ФИНАЛЬНЫЙ МАРКЕР
    // ==========================================

    if (tutorial.state === "goal") {
      const goal = this.levelBuilder.room1TutorialGoal;

      if (isPlayerInsideMarker(goal)) {
        this.completeRoom1TutorialStep();
      }
    }
  }

  movePlayerHorizontallyToTarget(
    targetPoint,
    {
      stopDistance = 0.08,
      maxSpeed = 6.2,
      minSpeed = 0.75,
      acceleration = 4.2,
    } = {},
  ) {
    const playerRef = this.playerController;

    if (!playerRef?.body) {
      return false;
    }

    const body = playerRef.body;

    const radius = this.playerController.radius || CONFIG.PLAYER.RADIUS || 1.5;

    const dx = targetPoint.x - body.position.x;

    const dz = targetPoint.z - body.position.z;

    const distance = Math.hypot(dx, dz);

    // Уже достаточно близко.
    if (distance <= stopDistance) {
      body.velocity.x = 0;
      body.velocity.z = 0;

      body.angularVelocity.x = 0;
      body.angularVelocity.z = 0;

      return true;
    }

    const dirX = dx / distance;
    const dirZ = dz / distance;

    // Чем ближе к цели, тем мягче скорость.
    const speed = THREE.MathUtils.clamp(
      distance * acceleration,
      minSpeed,
      maxSpeed,
    );

    const vx = dirX * speed;
    const vz = dirZ * speed;

    body.velocity.x = vx;
    body.velocity.z = vz;

    // Шар именно катится.
    body.angularVelocity.x = vz / radius;
    body.angularVelocity.z = -vx / radius;

    return false;
  }

  resetPlayerForLevel(levelId) {
    if (!this.playerController || !this.playerController.body) return;

    const startPos = this.getLevelStartPosition(levelId);
    const body = this.playerController.body;

    body.velocity.set(0, 0, 0);
    body.angularVelocity.set(0, 0, 0);
    const playerRadius =
      this.playerController.radius || CONFIG.PLAYER.RADIUS || 1.5;

    // Точная высота центра шара, когда он лежит на полу.
    const spawnY = CONFIG.WORLD.FLOOR_LEVEL + playerRadius;

    body.position.set(startPos.x, spawnY, startPos.z);
    body.quaternion.set(0, 0, 0, 1);

    body.previousPosition.copy(body.position);
    body.interpolatedPosition.copy(body.position);
    body.previousQuaternion.copy(body.quaternion);
    body.interpolatedQuaternion.copy(body.quaternion);

    body.wakeUp();

    if (this.playerController.mesh) {
      this.playerController.mesh.position.copy(body.position);
      this.playerController.mesh.quaternion.copy(body.quaternion);
    }

    if (this.playerController.shadowMesh) {
      this.playerController.shadowMesh.visible = true;
    }
  }

  resetElevatorForLevel(levelId) {
    if (!this.levelBuilder) return;

    this.isExitDoorClosingPending = false;

    // После buildRoom() в roomElevators находятся только лифты
    // текущего сектора, потому что clearCurrentRoom()
    // очищает карту перед построением новой комнаты.
    const elevators = this.levelBuilder.roomElevators;

    if (elevators) {
      for (const elevator of elevators.values()) {
        elevator.openState = 0;
        elevator.targetOpenState = 0;
        elevator.closeAnimation = null;
      }
    }

    // Сектор 2 начинается внутри room2_start.
    if (levelId === 2) {
      const startElevator = this.levelBuilder.getRoomElevator?.("room2_start");

      if (startElevator) {
        startElevator.openState = 1;
        startElevator.targetOpenState = 1;
      }

      this.levelBuilder.openElevator("room2_start");
      this.levelBuilder.closeElevator("room2_exit");
    }

    // Сектор 3 начинается внутри room3_start.
    if (levelId === 3) {
      const startElevator = this.levelBuilder.getRoomElevator?.("room3_start");

      if (startElevator) {
        startElevator.openState = 1;
        startElevator.targetOpenState = 1;
      }

      this.levelBuilder.openElevator("room3_start");
    }

    // Немедленно применяем положение створок и коллайдеров.
    this.levelBuilder.updateDoors?.(0);
  }

  resetCameraForLevel(levelId) {
    if (!this.cameraPivot || !this.camera) return;

    const startPos = this.getLevelStartPosition(levelId);

    if (levelId > 1) {
      this.cameraPivot.position.set(startPos.x, startPos.y + 5.5, startPos.z);

      this.cameraPivot.rotation.set(-0.3, 0, 0);

      if (this.cameraController) {
        this.cameraController.currentZoom = 15.0;
        this.cameraController.targetZoom = 15.0;
      }

      this.camera.position.set(0, 0, 15.0);
      this.camera.rotation.set(0, 0, 0);

      return;
    }

    // Уровень 1 оставляем как раньше.
    this.cameraPivot.position.set(startPos.x, startPos.y + 4.0, startPos.z);
    this.cameraPivot.rotation.set(-0.3, 0, 0);

    if (this.cameraController) {
      this.cameraController.currentZoom = 15.0;
      this.cameraController.targetZoom = 15.0;
    }

    this.camera.position.set(0, 0, 15.0);
    this.camera.rotation.set(0, 0, 0);
  }

  startDirectLevelTransition(nextLevelId) {
    if (!nextLevelId || !this.levelBuilder || !this.playerController) return;

    const playerRef = this.playerController;

    const arrivalDoorId =
      this.activeExitElevator?.arrivalDoorId || `room${nextLevelId}_start`;

    this.targetLevelId = nextLevelId;
    this.isElevatorSequenceActive = true;
    this.elevatorPhase = "level_direct_transition";

    playerRef.isLocked = true;
    this.lockGameplayCamera();

    playerRef.body.velocity.set(0, 0, 0);
    playerRef.body.angularVelocity.set(0, 0, 0);

    this.fadeScreen.style.opacity = "1";

    setTimeout(() => {
      setTimeout(async () => {
        // Начинается настоящая подготовка следующего сектора.
        const overlay = document.getElementById("sector-transfer-overlay");

        if (overlay) {
          const source = document.getElementById("sector-transfer-source");
          const target = document.getElementById("sector-transfer-target");

          if (source) source.textContent = this.currentLevelId;
          if (target) target.textContent = nextLevelId;

          overlay.classList.add("is-visible");
          overlay.setAttribute("aria-hidden", "false");
        }

        // Даём браузеру отрисовать стрелку перед тяжёлой работой.
        await new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
          });
        });

        // ДИАГНОСТИКА: ждём первый рендер новой комнаты.
        this.roomFirstRenderStart = performance.now();
        this.roomFirstRenderPending = nextLevelId;

        // В темноте строим следующий уровень.
        const roomBuildStart = performance.now();

        this.levelBuilder.buildRoom(nextLevelId);

        console.log(
          `[ROOM LOAD] Построение Room ${nextLevelId}: ${Math.round(
            performance.now() - roomBuildStart,
          )} ms`,
        );

        this.loadLevel(nextLevelId);

        // Сбрасываем лифт и ставим игрока в стартовую позицию нового уровня.
        this.resetElevatorForLevel(nextLevelId);
        this.resetPlayerForLevel(nextLevelId);
        this.resetCameraForLevel(nextLevelId);

        // Подготавливаем матрицы и шейдеры новой комнаты,
        // пока экран ещё полностью чёрный.
        this.scene.updateMatrixWorld(true);
        this.camera.updateMatrixWorld(true);
        // Временно отключено для проверки стартового прогрева.
        // this.renderer.compile(this.scene, this.camera);

        if (this.cameraController) {
          this.cameraController.invalidateWallsCache();
          this.cameraController.currentZoom = 15.0;
          this.cameraController.targetZoom = 15.0;
        }

        if (nextLevelId > 1 && this.levelBuilder) {
          // Двери прибытия должны быть закрыты уже в первом видимом кадре.
          // resetElevatorForLevel() оставляет выходную сторону открытой,
          // поэтому сбрасываем не только target, но и текущее состояние.
          this.levelBuilder.closeElevator(arrivalDoorId);

          const arrivalElevator =
            this.levelBuilder.getRoomElevator?.(arrivalDoorId);

          if (arrivalElevator) {
            arrivalElevator.openState = 0;
            arrivalElevator.targetOpenState = 0;
          }

          // Немедленно применяем закрытое положение к мешам и коллайдерам,
          // пока экран ещё полностью чёрный.
          this.levelBuilder.updateDoors(0);
        }
        this.elevatorPhase = "opening_doors";

        requestAnimationFrame(() => {
          const overlay = document.getElementById("sector-transfer-overlay");

          if (overlay) {
            overlay.classList.remove("is-visible");
            overlay.setAttribute("aria-hidden", "true");
          }

          this.fadeScreen.style.opacity = "0";
        });
      });

      setTimeout(() => {
        if (this.levelBuilder) {
          this.levelBuilder.openElevator(arrivalDoorId);
        }

        // Ждём, пока створки разъедутся, и только потом возвращаем управление.
        setTimeout(() => {
          playerRef.isLocked = false;
          this.unlockGameplayCamera();

          this.isElevatorSequenceActive = false;
          this.elevatorPhase = "";
          this.targetLevelId = null;
          this.activeExitElevator = null;
          this.elevatorSettlingTime = 0;
          this.elevatorCameraInitialized = false;
          this.activeRoomExitElevatorId = null;
          this.elevatorHoldPos = null;
        }, 1200);
      }, 600);
    }, 2200);
  }

  resetToLevel(levelId) {
    this.loadLevel(levelId);

    this.isElevatorSequenceActive = false;
    this.elevatorPhase = "";
    this.isExitDoorClosingPending = false;

    if (this.fadeScreen) {
      this.fadeScreen.style.opacity = "0";
    }

    const overlay = document.getElementById("sector-transfer-overlay");

    if (overlay) {
      overlay.classList.remove("is-visible");
      overlay.setAttribute("aria-hidden", "true");
    }

    if (this.playerController) {
      this.playerController.isLocked = false;
    }

    this.resetElevatorForLevel(levelId);
    this.resetPlayerForLevel(levelId);
    this.resetCameraForLevel(levelId);
  }

  start3DIntro() {
    this.isIntroPlaying = true;
    if (this.controls) this.controls.enabled = false;

    if (this.introTimeout) clearTimeout(this.introTimeout);
    if (this.introImpactCheck) clearInterval(this.introImpactCheck);
    this.shakeIntensity = 0; // Сбрасываем тряску при новом запуске

    const dropX = 0; // Бросаем ровно по центру
    const dropZ = 30;
    const impactY = CONFIG.WORLD.FLOOR_LEVEL + CONFIG.PLAYER.RADIUS;

    this.playerController.shadowMesh.visible = false;
    this.playerController.body.mass = 0;
    this.playerController.body.type = CANNON.Body.STATIC;
    this.playerController.body.position.set(dropX, 25, dropZ);
    this.playerController.body.velocity.set(0, 0, 0);
    this.playerController.body.angularVelocity.set(0, 0, 0);
    this.playerController.body.updateMassProperties();

    this.cameraPivot.position.set(dropX, impactY + 4.0, dropZ);

    this.introTimeout = setTimeout(() => {
      this.playerController.body.mass = CONFIG.PLAYER.MASS;
      this.playerController.body.type = CANNON.Body.DYNAMIC;
      this.playerController.body.updateMassProperties();
      this.playerController.body.wakeUp();

      this.introImpactCheck = setInterval(() => {
        // Ждем самого момента касания (+ 0.2)
        if (this.playerController.body.position.y <= impactY + 0.2) {
          clearInterval(this.introImpactCheck);

          // ФИКС РЫВКА: Гасим инерцию, чтобы тяжелый шар не отскакивал как мячик.
          // Он тяжело шлепнется и останется ровно в координатах приземления!
          this.playerController.body.velocity.set(0, 0, 0);

          this.playSeamlessIntroTransition();
        }
      }, 16);
    }, 1500);
  }

  playSeamlessIntroTransition() {
    this.playerController.shadowMesh.visible = true;
    this.createDustExplosion(this.playerController.body.position, 1.5);

    // ЗАДАЕМ СИЛУ ТРЯСКИ (0.8 - это довольно сильный удар, можешь менять)
    this.shakeIntensity = 0.8;

    setTimeout(() => {
      // Отключаем режим интро и отдаем управление мыши
      this.isIntroPlaying = false;
      if (this.controls) this.controls.enabled = true;
    }, 200);
  }

  initSceneObjects() {
    // 1. Уровень
    this.levelBuilder = new LevelBuilder(
      this.sceneManager,
      this.physicsManager,
    );

    // Головоломка комнаты 2 разблокирует её выходной лифт.
    this.levelBuilder.onRoom2PuzzleSolved = () => {
      console.log("[ROOM 2] Completion flame activated.");
    };
    this.levelBuilder.build();

    // 2. Мелкие шарики (инстансы оставляем как есть, это эффективно)
    const ballGeo = new THREE.SphereGeometry(
      CONFIG.PHYSICS.BALL_RADIUS,
      16,
      16,
    );
    this.ballShape = new CANNON.Sphere(CONFIG.PHYSICS.BALL_RADIUS);
    this.ballInstancedMesh = new THREE.InstancedMesh(
      ballGeo,
      this.ballMat,
      CONFIG.PHYSICS.MAX_BALLS,
    );
    this.ballInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ballInstancedMesh.castShadow = true;
    this.ballInstancedMesh.receiveShadow = true;
    this.scene.add(this.ballInstancedMesh);

    this.dummyObj = new THREE.Object3D();
    this.dummyObj.scale.set(0, 0, 0);
    this.dummyObj.updateMatrix();
    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      this.ballInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
      this.ballInstancedMesh.setColorAt(i, new THREE.Color(0xffffff));
    }

    this.interactivePlatforms = [];
  }

  createExitElevatorMarker(exitElevator, zone, markerZ = zone.z) {
    const exitMarker = this.levelBuilder.createRoom1TutorialMarker({
      x: zone.x,
      z: markerZ,
      surfaceY: this.levelBuilder.floorY,
      type: "goal",
      cartridge: true,
    });
    exitMarker.visible = false;
    exitMarker.userData.active = false;
    exitMarker.userData.levelId = this.currentLevelId;

    // ==========================================
    // УВЕЛИЧЕННЫЙ КРИСТАЛЛ ВЫХОДА
    // ==========================================

    const exitCrystalSizeMultiplier = 1.5;

    const originalScale = exitMarker.scale.x;
    const newScale = originalScale * exitCrystalSizeMultiplier;

    exitMarker.scale.setScalar(newScale);

    // Сохраняем расстояние нижней вершины от пола.

    const heightCorrection = 0.535 * (newScale - originalScale);

    exitMarker.position.y += heightCorrection;

    exitMarker.userData.hover.baseY = exitMarker.position.y;

    // ==========================================
    // СТЕКЛЯННАЯ ОБОЛОЧКА КРИСТАЛЛА ВЫХОДА
    // ==========================================

    const crystal = exitMarker.children[0];

    crystal.material.metalness = 0.0;
    crystal.material.roughness = 0.12;
    crystal.material.transparent = true;
    crystal.material.opacity = 0.25;
    crystal.material.depthWrite = false;

    crystal.material.needsUpdate = true;

    exitMarker.userData.faceOpacity = 0.25;

    // ==========================================
    // ОБЪЁМНЫЕ РЁБРА ВЫХОДНОГО КРИСТАЛЛА
    // ==========================================

    const exitEdges = exitMarker.children[1];

    exitEdges.material.metalness = 0.25;
    exitEdges.material.roughness = 0.32;
    exitEdges.material.flatShading = true;

    exitEdges.material.needsUpdate = true;

    // Собственное свечение стеклянной оболочки.

    crystal.material.emissive.setHex(0x98ffb8);
    crystal.material.emissiveIntensity = 0.0;

    // ==========================================
    // ЭНЕРГЕТИЧЕСКОЕ ЯДРО И МЯГКИЙ ОРЕОЛ
    // ==========================================

    const createEnergyGlow = (width, height) => {
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({
          map: lampGlowTex,
          color: 0x98ffb8,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: true,
          toneMapped: false,
        }),
      );

      glow.position.set(0, 0.13375, 0);

      exitMarker.add(glow);

      return glow;
    };

    // Маленький концентрированный источник.

    exitMarker.userData.energyCore = createEnergyGlow(0.2, 0.2);

    // Мягкое рассеивание вокруг источника.

    exitMarker.userData.energyInnerGlow = createEnergyGlow(0.55, 0.55);

    // Широкое свечение вокруг оболочки.

    exitMarker.userData.energyAura = createEnergyGlow(1.15, 1.65);

    // Вспомогательные данные для ориентации
    // свечения относительно камеры.

    exitMarker.userData.glowQuaternion = new THREE.Quaternion();

    exitMarker.userData.glowParentQuaternion = new THREE.Quaternion();

    // ==========================================
    // МЯГКОЕ СВЕЧЕНИЕ НА ПОЛУ
    // ==========================================

    const floorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.5, 3.5),
      new THREE.MeshBasicMaterial({
        map: lampGlowTex,
        color: 0x98ffb8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      }),
    );

    floorGlow.rotation.x = -Math.PI / 2;

    exitMarker.add(floorGlow);
    exitMarker.userData.floorGlow = floorGlow;

    // Дополнительные рёбра для случая,
    // когда выходной кристалл перекрыт.

    exitMarker.userData.occludedEdges =
      this.levelBuilder.createOccludedCrystalEdges(exitMarker);

    const door = this.getExitDoorFrame(exitElevator);
    const style = this.levelBuilder.getElevatorStyle();
    const markerHalfWidth = (CONFIG.PLAYER.RADIUS || 1.5) + 0.15;
    const passage = {
      ...door,
      markerDistance:
        (zone.x - door.x) * door.normalX +
        (markerZ - door.z) * door.normalZ +
        markerHalfWidth,
      doorHalfWidth: style.doorW / 2,
      markerHalfWidth,
      cabinHalfWidth: style.cabinW / 2,
      cabinDepth: style.cabinDepth + 0.7,
    };

   const floorOffset =
  this.getCurrentLevelConfig().exitOutlineOffset ?? 0.04;
    const y = this.levelBuilder.floorY + floorOffset;
    const point = (side, depth) =>
      new THREE.Vector3(
        door.x + side * door.normalZ + depth * door.normalX,
        y,
        door.z - side * door.normalX + depth * door.normalZ,
      );

    const geometry = new THREE.BufferGeometry().setFromPoints([
      point(-passage.doorHalfWidth, 0),
      point(passage.doorHalfWidth, 0),
      point(passage.markerHalfWidth, passage.markerDistance),
      point(-passage.markerHalfWidth, passage.markerDistance),
    ]);
    geometry.setIndex([0, 2, 1, 0, 3, 2]);

    const outline = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: 0xffe58a,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        toneMapped: false,
      }),
    );

    const rimMaterial = new THREE.MeshStandardMaterial({
      color: 0xb68b32,
      emissive: 0xffc65c,
      emissiveIntensity: 0.45,
      metalness: 0.2,
      roughness: 0.5,
    });

    const corners = geometry.getAttribute("position");
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();

    for (let index = 0; index < corners.count; index++) {
      start.fromBufferAttribute(corners, index);
      end.fromBufferAttribute(corners, (index + 1) % corners.count);

      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(Math.hypot(dx, dz), 0.024, 0.065),
        rimMaterial,
      );

      strip.position.copy(start).lerp(end, 0.5);
      strip.rotation.y = Math.atan2(-dz, dx);
      outline.add(strip);
    }

    outline.visible = false;
    exitMarker.parent.add(outline);
    exitMarker.userData.passage = passage;
    exitMarker.userData.outline = outline;

    this.exitElevatorMarker = exitMarker;
    return exitMarker;
  }

  clearBalls() {
    if (this.activeBallsCount === 0) return;

    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      const body = this.ballsPool[i];
      if (body) {
        if (Math.random() < 0.3) {
          this.createDustExplosion(body.position, 0.15);
        }

        this.world.removeBody(body);
        this.ballsPool[i] = null;
      }

      this.dummyObj.scale.set(0, 0, 0);
      this.dummyObj.updateMatrix();
      this.ballInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
    }

    this.updateBeadsBlinking();
    this.ballInstancedMesh.instanceMatrix.needsUpdate = true;
    this.activeBallsCount = 0;
    this.ballSpawnIndex = 0;
  }

  flickerLights() {
    const sequence = [100, 150, 50, 200, 50, 500]; // Паузы между вспышками в мс
    let currentStep = 0;

    const nextFlicker = () => {
      if (currentStep >= sequence.length) {
        document.body.classList.add("lights-on"); // Финальное включение
        return;
      }

      // Переключаем класс туда-сюда для вспышки
      document.body.classList.toggle("lights-on");

      setTimeout(() => {
        nextFlicker();
      }, sequence[currentStep++]);
    };

    nextFlicker();
  }

  async warmupFinalRoomForStart() {
    if (!this.renderer || !this.scene || !this.camera || !this.composer) {
      return;
    }

    const nextFrame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));

    const startTime = performance.now();

    console.log(
      `[FINAL WARMUP] Starting room ${this.currentLevelId} warmup...`,
    );

    this.isPreparingGame = true;

    try {
      // Финальные позиции игрока, камеры, дверей и объектов
      // уже должны быть выставлены ДО вызова этого метода.
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);

      // Даём браузеру применить изменения сцены.
      await nextFrame();

      const previousRenderTarget = this.renderer.getRenderTarget();

      const composerRenderTarget =
        this.composer?.readBuffer || this.composer?.renderTarget1 || null;

      try {
        // Компилируем сцену именно под тот render target,
        // через который затем реально работает EffectComposer.
        if (composerRenderTarget) {
          this.renderer.setRenderTarget(composerRenderTarget);
        }

        if (typeof this.renderer.compileAsync === "function") {
          await this.renderer.compileAsync(this.scene, this.camera);
        } else {
          this.renderer.compile(this.scene, this.camera);
        }
      } finally {
        this.renderer.setRenderTarget(previousRenderTarget);
      }

      // Очень важная часть:
      // не только compileAsync, а настоящий первый рендер.
      this.renderer.info.reset();
      this.composer.render();

      await nextFrame();

      // Второй скрытый кадр — чтобы добить ленивую GPU-инициализацию,
      // которая могла не произойти на первом проходе.
      this.renderer.info.reset();
      this.composer.render();

      await nextFrame();

      console.log(
        `[FINAL WARMUP] Room ${this.currentLevelId} ready in ${Math.round(
          performance.now() - startTime,
        )} ms`,
      );
    } catch (error) {
      console.error("[FINAL WARMUP] Failed:", error);
    } finally {
      this.isPreparingGame = false;

      // После тяжёлой подготовки не передаём её время физике.
      this.lastTime = performance.now();
    }
  }

  resetScene(options = {}) {
    const { rebuildRoom = true, levelId = this.currentLevelId || 1 } = options;
    // Сбрасываем HUD и любые незавершённые
    // визуальные переходы предыдущей сессии.

    this.hudCompletion = null;

    this.hud?.clear();

    // Если до reset активной игровой сессии не было,
    // значит сектор сейчас запускается именно из главного меню.
    const startingFromMenu = !this.hasStartedGame && !this.isGameActive;

    this.hardResetTransitions();

    // Считаем, что после reset игра должна оказаться именно
    // в том уровне, который нам передали.
    this.currentLevelId = levelId;
    this.targetLevelId = null;

    // ==========================================
    // СБРОС ОБУЧЕНИЯ КОМНАТЫ 1
    // ==========================================

    if (levelId === 1) {
      this.room1TutorialStep = 1;
      this.room1TutorialCompleting = false;
      this.room1TutorialCompleteTimer = 0;
    }

    // Сбрасываем runtime-состояние выбранного сектора
    // и всех следующих уже существующих секторов.
    //
    // Если начинаем с комнаты 1 — комната 2 тоже должна
    // снова быть непройденной.
  for (const id of Object.keys(this.levelConfigs).map(Number)) {
  if (id >= levelId && this.levelConfigs[id].exitElevator) {
    this.lockExitElevator(id);
  }
}

    if (this.levelBuilder && rebuildRoom) {
      this.levelBuilder.buildRoom(levelId);

      if (this.cameraController) {
        this.cameraController.invalidateWallsCache();
      }
    }
    if (levelId === 1) {
      this.resetRoom1Tutorial();
    }
    // === 1. СБРОС ЛИФТА И КАТ-СЦЕНЫ ===
    this.resetElevatorForLevel(levelId);

    this.isElevatorSequenceActive = false;
    this.elevatorPhase = "";
    this.isExitDoorClosingPending = false;

    if (this.fadeScreen) {
      this.fadeScreen.style.opacity = "0";
    }

    if (this.playerController) {
      // При запуске из меню шар физически существует,
      // но не принимает управление игрока.
      this.playerController.isLocked = startingFromMenu;
    }

    if (this.cameraPivot) {
      this.cameraPivot.rotation.set(0, 0, 0);
    }

    if (this.controls) {
      // Из меню мышь пока не управляет камерой.
      // При обычном рестарте внутри игры управление остаётся доступным.
      this.controls.enabled = !startingFromMenu;
    }

    // Сам CameraController НЕ замораживаем.
    // Он должен рассчитать правильное положение камеры
    // относительно пола, потолка и стен ещё во время открытия хаба.
    if (this.cameraController) {
      this.cameraController.enabled = true;
    }
    // === СБРОС ШАРИКА-ИГРОКА ===
    // Ставим игрока в spawn текущего/выбранного уровня.
    this.resetPlayerForLevel(levelId);

    // === СБРОС КАМЕРЫ ПОД ЭТОТ УРОВЕНЬ ===
    this.resetCameraForLevel(levelId);

    // === СБРОС ИНТЕРАКТИВНЫХ ПЛАТФОРМ (ЯЩИКОВ) ===
    // Смотри, как чисто! Вся логика спрятана внутри класса InteractiveBox
    if (this.interactivePlatforms) {
      this.interactivePlatforms.forEach((platform) => platform.reset());
    }

    // Сброс UI и стейта
    if (store && typeof store.get === "function") {
      const currentState = store.get();

      if (typeof store.set === "function") {
        store.set({ ...currentState, currentTool: -1, paintToolColor: -1 });
      } else if (typeof store.update === "function") {
        store.update({ currentTool: -1, paintToolColor: -1 });
      }
    }

    document.body.classList.remove("is-pressing");

    document
      .querySelectorAll(".mag-main-btn, .paint-btn, .palette-item")
      .forEach((btn) => {
        btn.classList.remove("active", "active-state", "is-selecting");
      });

    if (typeof isSlowMo === "function" && isSlowMo()) {
      const btnSlow = document.getElementById("btn-slow");
      if (btnSlow) btnSlow.click();
    }

    if (this.fansActive) {
      const btnFans = document.getElementById("btn-fans");
      if (btnFans) {
        btnFans.click();
      } else {
        this.fansActive = false;
      }
    }
    this.fanLevel = 0.0;

    this.startShrinkingBalls();

    // Сбрасываем цвета букв через новый WordManager
    if (this.wordManager && this.wordManager.letterObjects) {
      this.wordManager.letterObjects.forEach((obj, i) => {
        const palette = CONFIG.COLORS.GOOGLE_PALETTE;
        obj.body.userData.googleColor = palette[i % palette.length];
      });

      // Если буквы уже открыты (по сюжету) — возвращаем их на старт.
      if (this.wordManager.lettersEnabled) {
        this.wordManager.returnLettersToStart();
      }
    }
    // При запуске сектора из главного меню сначала полностью
    // подготавливаем финально построенную комнату.
    //
    // Пока идёт GPU-прогрев:
    // - физика не работает;
    // - игрок не двигается;
    // - экран остаётся чёрным.
    if (startingFromMenu) {
      this.isGameActive = false;
      this.isPaused = true;

      if (this.playerController) {
        this.playerController.isLocked = true;

        if (this.playerController.keys) {
          for (const key in this.playerController.keys) {
            this.playerController.keys[key] = false;
          }
        }
      }

      // Показываем чёрный экран мгновенно, без анимации затемнения.
      if (this.fadeScreen) {
        this.fadeScreen.style.transition = "none";
        this.fadeScreen.style.opacity = "1";

        // Форсируем применение opacity: 1.
        void this.fadeScreen.offsetWidth;

        // Следующее изменение opacity уже снова будет плавным.
        this.fadeScreen.style.transition = "opacity 0.9s ease-in-out";
      }

      this.lastTime = performance.now();

      // Запоминаем Promise.
      // startGameplaySession() дождётся его перед передачей управления.
      this.finalRoomWarmupPromise = this.warmupFinalRoomForStart();
    }
  }

  setupStateReactions() {
    let lastTool = store.get().currentTool;

    store.subscribe((state) => {
      this.sceneManager.setAtmosphere();

      for (const l of this.wordManager.letterObjects) {
        l.mesh.material.emissiveIntensity = 0.0;
        l.mesh.material.roughness = 0.5;
        l.mesh.material.color.setHex(l.body.userData.googleColor);
      }

      this.setBallGlow(false);

      if (state.currentTool !== lastTool) {
        const wasMagnet = lastTool !== -1;
        const isMagnet = state.currentTool !== -1;

        if (wasMagnet !== isMagnet) {
          if (isMagnet) {
            if (this.wordManager.lettersEnabled) {
              this.wordManager.hideLettersSmoothly();
              this.lettersHiddenByMagnet = true;
            }
          } else {
            if (this.lettersHiddenByMagnet) {
              this.wordManager.showLettersSmoothly();
              this.lettersHiddenByMagnet = false;
            }
          }
          this.updateBeadsBlinking();
        }
        lastTool = state.currentTool;
      }
    });
  }

  setBallGlow(enabled) {
    if (enabled) {
      this.ballMat.emissive.setHex(0x000000);
      this.ballMat.emissiveIntensity = 0.0;
      this.ballMat.metalness = 0.75;
      this.ballMat.roughness = 0.15;
    } else {
      this.ballMat.emissive.setHex(0x000000);
      this.ballMat.emissiveIntensity = 0.0;
      this.ballMat.metalness = 0.3;
      this.ballMat.roughness = 0.15;
    }
    this.ballMat.needsUpdate = true;
    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      const body = this.ballsPool[i];
      if (body) {
        this.ballInstancedMesh.setColorAt(
          i,
          new THREE.Color(body.userData.originalColorHex),
        );
      }
    }
    if (this.ballInstancedMesh.instanceColor)
      this.ballInstancedMesh.instanceColor.needsUpdate = true;
  }

  startShrinkingBalls() {
    if (this.activeBallsCount === 0) return;

    const shrinkDuration = 0.8;
    const startTime = performance.now();

    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      const body = this.ballsPool[i];
      if (body) {
        body.userData.isShrinking = true;
        body.userData.shrinkStartTime = startTime;
        body.userData.shrinkDuration = shrinkDuration * 1000;

        body.collisionFilterMask = 0;
      }
    }

    this.activeBallsCount = 0;
    this.ballSpawnIndex = 0;

    this.updateBeadsBlinking();
  }

  turnOnLabLights() {
    this.sceneManager.labPanels.forEach((panel, index) => {
      if (panel.group.userData.isAnimating) return;
      panel.group.userData.isAnimating = true;

      // Сценарий вспышек: val - яркость, delay - время до следующего шага
      const sequence = [
        { val: 0.2, delay: 100 },
        { val: 0.0, delay: 50 + Math.random() * 50 }, // Случайная пауза для реализма
        { val: 0.6, delay: 150 },
        { val: 0.0, delay: 50 },
        { val: 1.0, delay: 0 },
      ];

      let currentStep = 0;

      // Делаем задержку: вторая лампа начнет моргать на четверть секунды позже первой
      setTimeout(() => {
        const flicker = () => {
          if (currentStep < sequence.length) {
            panel.group.userData.intensity = sequence[currentStep].val;

            // Заготовка: когда добавим звук, он будет воспроизводиться на каждой вспышке
            if (
              sequence[currentStep].val > 0 &&
              typeof audioManager !== "undefined" &&
              audioManager.playFlickerSound
            ) {
              audioManager.playFlickerSound();
            }

            setTimeout(
              () => {
                currentStep++;
                flicker();
              },
              sequence[currentStep - 1]?.delay || 0,
            );
          } else {
            panel.group.userData.isAnimating = false;
          }
        };
        flicker();
      }, index * 250);
    });
  }

  spawnBalls() {
    for (let i = 0; i < 40; i++) {
      const idx = this.ballSpawnIndex;
      const oldBody = this.ballsPool[idx];

      if (oldBody) {
        this.createDustExplosion(oldBody.position, 0.2);
        this.world.removeBody(oldBody);
      } else {
        this.activeBallsCount++;
      }

      const colorHex =
        CONFIG.COLORS.GOOGLE_UNIQUE[
          Math.floor(Math.random() * CONFIG.COLORS.GOOGLE_UNIQUE.length)
        ];
      const x = (Math.random() - 0.5) * 20,
        y = 8 + Math.random() * 5,
        z = (Math.random() - 0.5) * 10;

      const body = new CANNON.Body({
        mass: CONFIG.PHYSICS.BALL_MASS,
        material: this.matBouncy,
        angularDamping: 0.1,
        linearDamping: 0.01,
        collisionFilterGroup: CONFIG.PHYSICS.GROUPS.OBJECTS,
        collisionFilterMask:
          CONFIG.PHYSICS.GROUPS.SCENE | CONFIG.PHYSICS.GROUPS.OBJECTS,
      });
      body.addShape(this.ballShape);
      body.position.set(x, y, z);
      this.world.addBody(body);
      body.userData = { originalColorHex: colorHex, instanceId: idx };
      this.ballsPool[idx] = body;
      this.ballSpawnIndex =
        (this.ballSpawnIndex + 1) % CONFIG.PHYSICS.MAX_BALLS;
    }

    this.setBallGlow(false);

    this.updateBeadsBlinking();
  }

  paintRoom(colorIndex) {
    const colors = CONFIG.COLORS.GOOGLE_UNIQUE;
    const targetColor = colors[colorIndex];

    const camPos = this.camera.position;
    const sprayDir = new THREE.Vector3()
      .subVectors(this.inputManager.interactionTarget, camPos)
      .normalize();

    // 1. ОБРАБОТКА БУКВ (Высокая чувствительность, без физической отдачи)
    if (this.wordManager && this.wordManager.letterObjects) {
      this.wordManager.letterObjects.forEach((obj) => {
        if (
          !this.wordManager.lettersEnabled ||
          obj.body.collisionFilterMask === 0
        )
          return;

        const v = new THREE.Vector3().subVectors(obj.body.position, camPos);
        const distAlongRay = v.dot(sprayDir);

        if (distAlongRay > 0 && distAlongRay < 40) {
          const perpDist = v.clone().cross(sprayDir).length();

          // Увеличенный радиус захвата специально для букв (было ~0.5, стало 1.8)
          const letterSensitivity = 1.8 + distAlongRay * 0.12;

          if (perpDist < letterSensitivity) {
            obj.body.userData.googleColor = targetColor;
            // Физический импульс (applyImpulse) удален, чтобы буквы оставались на месте
          }
        }
      });
    }

    // 2. ОБРАБОТКА ШАРИКОВ (Старая логика: малый радиус и физический отброс)
    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      const body = this.ballsPool[i];
      if (body) {
        this._tempVec.subVectors(body.position, camPos);
        const distAlongRay = this._tempVec.dot(sprayDir);

        if (distAlongRay > 0 && distAlongRay < 40) {
          const perpDist = this._tempVec.cross(sprayDir).length();
          const ballRadius = 0.5 + distAlongRay * 0.075;

          if (perpDist < ballRadius) {
            body.userData.originalColorHex = targetColor;
            this.ballInstancedMesh.setColorAt(i, new THREE.Color(targetColor));

            const pushForce = 1.0 - distAlongRay / 40.0;
            this._tempSpread.set(
              (Math.random() - 0.5) * 0.6,
              (Math.random() - 0.5) * 0.6,
              (Math.random() - 0.5) * 0.6,
            );

            this._tempDir
              .copy(sprayDir)
              .add(this._tempSpread)
              .normalize()
              .multiplyScalar(pushForce * 0.0005);
            this._tempCannonVec.set(
              this._tempDir.x,
              this._tempDir.y,
              this._tempDir.z,
            );

            body.applyImpulse(this._tempCannonVec, body.position);
          }
        }
      }
    }

    if (this.ballInstancedMesh.instanceColor) {
      this.ballInstancedMesh.instanceColor.needsUpdate = true;
    }
    if (
      Math.random() < 0.1 &&
      typeof audioManager !== "undefined" &&
      audioManager.playPuffSound
    ) {
      audioManager.playPuffSound(0.2);
    }
  }

  updateBeadsBlinking() {
    const isMagnet = store.get().currentTool !== -1;
    const hasNoBalls = this.activeBallsCount === 0;

    const btn = this.uiManager.elements.btnBalls;

    if (isMagnet && hasNoBalls) {
      if (!btn.classList.contains("needs-attention")) {
        btn.classList.add("needs-attention");
      }
    } else {
      btn.classList.remove("needs-attention");
    }
  }

  spawnMiniBeads(pos, colorHex) {
    for (let i = 0; i < 12; i++) {
      this.miniBeadPool.spawn(pos, colorHex);
    }
  }

  createDustExplosion(pos, intensity01) {
    // Уменьшили количество частиц в 2.5 раза (было 60 + 40, стало 25 + 15)
    const cloudCount = 25 + Math.floor(15 * intensity01);

    for (let i = 0; i < cloudCount; i++) {
      const angle = Math.random() * Math.PI * 2;

      // Скорость разлета стала еще меньше
      const speed = 0.15 + Math.random() * 0.2;

      const spawnRadius = 0.3 + Math.random() * 0.6;
      const spawnPos = new THREE.Vector3(
        pos.x + Math.cos(angle) * spawnRadius,
        pos.y - 0.8 + Math.random() * 0.2,
        pos.z + Math.sin(angle) * spawnRadius,
      );

      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        0.01 + Math.random() * 0.03, // Практически не поднимается вверх
        Math.sin(angle) * speed,
      );

      // Масштаб немного убавили, чтобы они не перекрывали весь экран
      const scale = 1.5 + Math.random() * 1.5;

      // Время жизни (скорость затухания)
      const decay = 0.006 + Math.random() * 0.006;

      this.dustPool.spawn(spawnPos, vel, scale, 1.0, decay);
    }
  }

  createHeatAirPuff(x, z, env) {
    const spawnPos = new THREE.Vector3(
      x + (Math.random() - 0.5) * 0.8,
      CONFIG.WORLD.FLOOR_LEVEL + 0.18,
      z + (Math.random() - 0.5) * 0.8,
    );
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 0.08,
      0.55 + Math.random() * 0.7,
      (Math.random() - 0.5) * 0.08,
    );
    if (isSlowMo()) vel.multiplyScalar(0.75);
    const scale = 0.55 + Math.random() * 0.7;

    this.heatPool.spawn(spawnPos, vel, scale, 1.0 * env, 0.032);
  }

// ==========================================
// END TEMP
// ==========================================

tick(currentTime) {
  requestAnimationFrame(this.tick);

  // Управление фоновой музыкой комнаты.

  let musicState = "stop";

  if (
    this.currentLevelId === 1 &&
    this.hasStartedGame &&
    this.isGameActive &&
    !this.isPreparingGame
  ) {
    if (
      this.isExitingToMenu ||
      this.isElevatorSequenceActive
    ) {
      musicState = "fade";
    } else if (this.isPaused) {
      musicState = "pause";
    } else if (!this.isIntroPlaying) {
      musicState = "play";
    }
  }

  audioManager.updateRoomMusic("stop");

  // Атмосферный фон первой комнаты.

// Акустическая изоляция при закрытии лифта.

const labElevatorIsolation =
  this.isElevatorSequenceActive &&
  (
    this.elevatorPhase === "elevator_doors_closing" ||
    this.elevatorPhase === "elevator_transition" ||
    this.elevatorPhase === "level_direct_transition"
  );

const labAmbienceActive =
  this.currentLevelId === 1 &&
  this.hasStartedGame &&
  this.isGameActive &&
  !this.isPaused &&
  !this.isIntroPlaying &&
  !this.isPreparingGame &&
  !this.isExitingToMenu &&
  !labElevatorIsolation;

if (labAmbienceActive) {
  audioManager.startLabAmbience(
    this.levelBuilder.ventilationPanels
  );
} else {
audioManager.stopLabAmbience(
  this.isPaused ? 0.15 :
  labElevatorIsolation ? 3.5 : 0.8
);
}
// Случайные звуки работающей лаборатории.

const labEventsAllowed =
  labAmbienceActive &&
  !this.isElevatorSequenceActive &&
  !this.roomFinale &&
  !this.room1Tutorial.platformAnimation.active &&
  (
    this.room1Tutorial.state === "collecting" ||
    this.room1Tutorial.state === "goal"
  );

audioManager.updateLabEvents(
  labAmbienceActive ? this.currentLevelId : null,
  labEventsAllowed
);

  this.updateGameHUD();
  this.updateExitElevatorDisplay();
    if (this.isPreparingGame) {
      return;
    }

    // Пока хаб-двери полностью закрыты и игрок в главном меню,
    // не считаем физику, инпут, лифты и триггеры.
    // Рендер оставляем, чтобы фон/сцена под меню отображались.
    if (!this.isGameActive && !this.isExitingToMenu) {
      this.lastTime = currentTime;

      this.renderer.info.reset();
      this.composer.render();

      return;
    }

    this.fpsFrameCount++;

    if (!this.isPaused) {
      let dt = (currentTime - this.lastTime) / 1000;
      this.lastTime = currentTime;
      if (dt > 0.1) dt = 0.1;

      const timeSec = currentTime / 1000;

      // 1. Считаем физику
      this.physicsManager.step(dt, isSlowMo());

      // 2. Считаем глобальный инпут мыши (магнит, краска)
      this.inputManager.update(dt);

      // 3 и 4. Обновляем игрока и камеру
      if (!this.isIntroPlaying) {
        this.playerController.update(dt);

        const activeElevatorCamera = this.activeExitElevator;

        if (
          this.isElevatorSequenceActive &&
          activeElevatorCamera?.cameraPoint &&
          activeElevatorCamera?.cameraLookPoint &&
          this.elevatorPhase !== "opening_doors"
        ) {
          // При первом кадре кат-сцены сохраняем фактическое мировое
          // положение камеры. После этого отвязываем её от игрового плеча.
          // Благодаря этому камера не телепортируется при начале сцены.
          if (!this.elevatorCameraInitialized) {
            const currentCameraWorldPosition = new THREE.Vector3();

            this.camera.getWorldPosition(currentCameraWorldPosition);

            this.cameraPivot.position.copy(currentCameraWorldPosition);

            this.camera.position.set(0, 0, 0);
            this.camera.rotation.set(0, 0, 0);

            this.elevatorCameraInitialized = true;
          }

          const cameraPoint = activeElevatorCamera.cameraPoint;
          const cameraLookPoint = activeElevatorCamera.cameraLookPoint;

          const targetCameraPosition = new THREE.Vector3(
            cameraPoint.x,
            cameraPoint.y,
            cameraPoint.z,
          );

          const targetLookPosition = new THREE.Vector3(
            cameraLookPoint.x,
            cameraLookPoint.y,
            cameraLookPoint.z,
          );

          // Камера плавно перелетает в постановочную точку.
          const positionLerp = 1 - Math.exp(-2.2 * dt);

          this.cameraPivot.position.lerp(targetCameraPosition, positionLerp);

          // На вспомогательном объекте рассчитываем нужный поворот.
          this.elevatorCameraTarget.position.copy(this.cameraPivot.position);

          this.elevatorCameraTarget.quaternion.copy(
            this.cameraPivot.quaternion,
          );

          this.elevatorCameraTarget.lookAt(targetLookPosition);

          // Камера является дочерним объектом cameraPivot,
          // поэтому для правильного направления нужен разворот на 180°.
          this.elevatorCameraTarget.rotateY(Math.PI);

          const rotationLerp = 1 - Math.exp(-3.0 * dt);

          this.cameraPivot.quaternion.slerp(
            this.elevatorCameraTarget.quaternion,
            rotationLerp,
          );

          this.cameraPivot.rotation.z = 0;
        } else if (this.roomFinale) {
          this.updateRoomFinaleCamera(dt);
        } else {
          // Обычная игровая камера и камера после прибытия в новый сектор.
          this.cameraController.update(dt, this.playerController.mesh.position);
        }
      } else {
        // Синхронизируем графику падающего шара (Интро)
        this.playerController.mesh.position.copy(
          this.playerController.body.position,
        );
        this.playerController.mesh.quaternion.copy(
          this.playerController.body.quaternion,
        );

        // ИДЕАЛЬНЫЙ ТРЮК: скармливаем камере точку приземления
        const impactY = CONFIG.WORLD.FLOOR_LEVEL + CONFIG.PLAYER.RADIUS;

        // Было x = -4.
        // Из-за этого при передаче управления камера могла дёргаться,
        // потому что шар реально падает в x = 0.
        const landingPos = new THREE.Vector3(0, impactY, 30);

        // Было 15.0.
        // Чуть приближаем камеру к шару, чтобы переход к игровой камере был мягче.
        this.cameraController.currentZoom = 13.0;
        this.cameraController.targetZoom = 13.0;
        this.cameraController.update(dt, landingPos);

        // Было 0.15.
        // Чуть сильнее опускаем взгляд вниз, чтобы потолочные лампы меньше попадали в кадр.
        this.cameraPivot.rotation.set(-0.05, Math.PI / 2, 0);
      }

      // === ПРАВИЛЬНАЯ ТРЯСКА ЭКРАНА ===
      // Срабатывает каждый кадр, сдвигая камеру, а затем плавно затухает
      if (this.shakeIntensity > 0) {
        this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
        this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;

        // Уменьшаем силу тряски (затухание)
        this.shakeIntensity -= dt * 3.5;
        if (this.shakeIntensity < 0) this.shakeIntensity = 0;
      }

      // 5. Обновляем партиклы, магниты и окружение
      const state = this.updateEnvironment(dt, timeSec);
      this.updatePhysics(
        dt,
        timeSec,
        state.isMagnetEquipped,
        state.isMagnetPulling,
        state.activeColor,
      );

      this.dustPool.update(isSlowMo());
      this.heatPool.update(isSlowMo());
      this.paintPools.forEach((pool) => pool.update(isSlowMo()));
      this.miniBeadPool.update(dt);

      // Обновляем двери лифта
      if (this.levelBuilder) {
        this.levelBuilder.updateDoors(dt);
      }

      const exitWaiting = this.updateExitPassage(dt);
      this.updateRoom1Tutorial(dt);
      this.updateRoom2Completion(dt);
      this.updateRoomExitCrystal();

      // === 1. ТРИГГЕР ВЫХОДНОГО ЛИФТА ===
      // Доступность берётся из общей конфигурации exitElevator.
      // Позже комната 2 сможет вызвать unlockExitElevator(2)
      // после решения головоломки.
      const isElevatorUnlocked =
        !this.roomFinale && this.isExitElevatorUnlocked();

      if (
        this.isGameActive &&
        !this.isExitingToMenu &&
        !this.isElevatorSequenceActive &&
        this.levelBuilder &&
        this.playerController &&
        isElevatorUnlocked
      ) {
        const pPos = this.playerController.body.position;

        const marker = this.exitElevatorMarker;
        const exitZone = marker?.userData.collected
          ? {
              x: marker.position.x,
              z: marker.position.z,
              radius: marker.userData.radius,
            }
          : this.getCurrentExitActivationZone();

        let isPlayerInLevelExit = false;

        if (exitZone) {
          const dx = pPos.x - exitZone.x;
          const dz = pPos.z - exitZone.z;

          isPlayerInLevelExit =
            dx * dx + dz * dz <= exitZone.radius * exitZone.radius;
        }

        if (isPlayerInLevelExit && !exitWaiting) {
          const nextLevelId = this.getNextLevelId();

          // Если следующего уровня ещё нет, переход не запускаем.
          // ВАЖНО: не делаем return из tick(), иначе игра визуально "зависает".
          if (!nextLevelId) {
            if (!this.noNextLevelWarningShown) {
              console.warn(
                "[LEVEL] Next level does not exist yet. Level exit is disabled.",
              );
              this.noNextLevelWarningShown = true;
            }
          } else {
            this.noNextLevelWarningShown = false;

            const exitElevator = this.getCurrentExitElevator();

            if (!exitElevator) {
              console.warn(
                `[ELEVATOR] Missing exitElevator config for level ${this.currentLevelId}.`,
              );
            } else {
              this.targetLevelId = nextLevelId;

              // Запоминаем конфигурацию именно в момент запуска кат-сцены.
              // После смены уровня getCurrentExitElevator() уже вернёт другой конфиг.
              const { x, z, normalX, normalZ } =
                this.getExitDoorFrame(exitElevator);

              this.activeExitElevator = {
                ...exitElevator,
                cameraPoint: {
                  x: x + normalX * 14,
                  y: 9.0,
                  z: z + normalZ * 14,
                },
                cameraLookPoint: {
                  x: x - normalX,
                  y: 3.5,
                  z: z - normalZ,
                },
              };

              this.isElevatorSequenceActive = true;

              this.elevatorPhase = "elevator_chime_wait";

              this.elevatorChimeTime = 0;
              this.elevatorChimePlayed = false;
              this.elevatorDoorSoundPlayed = false;

              this.elevatorHoldPos = null;
              this.elevatorCameraInitialized = false;
              this.elevatorSettlingTime = 0;

              // Управление блокируем сразу, но скорость шара не обнуляем.
              // Если он вошёл в триггер в прыжке, физика спокойно завершит падение.
              this.playerController.isLocked = true;
              this.lockGameplayCamera();
            }
          }
        } else {
          this.noNextLevelWarningShown = false;
        }
      }

      // === 2. КАТ-СЦЕНА И АВТОПИЛОТ ===
      if (
        this.isGameActive &&
        !this.isExitingToMenu &&
        this.isElevatorSequenceActive &&
        this.levelBuilder
      ) {
        const playerRef = this.playerController;

        // === ЕДИНАЯ ЛИФТОВАЯ КАТ-СЦЕНА ===
        //
        // Фазы:

        // elevator_approaching    — естественное приземление и движение к точке перед дверями;
        // elevator_settling       — короткая устойчивая остановка перед лифтом;
        // elevator_entering       — въезд внутрь кабины;
        // elevator_doors_closing  — фиксация шара и закрытие дверей;
        // elevator_transition     — запуск перехода в следующий сектор.

        const exitElevator = this.activeExitElevator;

        if (
          exitElevator &&
          exitWaiting &&
          this.elevatorPhase !== "level_direct_transition"
        ) {
          this.levelBuilder.openElevator(exitElevator.doorId);
          this.isElevatorSequenceActive = false;
          this.elevatorPhase = "";
          this.activeExitElevator = null;
          this.targetLevelId = null;
          this.elevatorHoldPos = null;
          this.elevatorCameraInitialized = false;
          this.elevatorSettlingTime = 0;
          playerRef.body.velocity.x = 0;
          playerRef.body.velocity.z = 0;
          playerRef.isLocked = false;
          this.unlockGameplayCamera();
        }

        if (this.isElevatorSequenceActive && exitElevator && playerRef?.body) {
          const body = playerRef.body;
          const radius = CONFIG.PLAYER.RADIUS || 1.5;

          // === ФАЗА 0: ОЖИДАНИЕ ЛИФТОВОГО ЗВОНКА ===

          if (this.elevatorPhase === "elevator_chime_wait") {
            // Шар неподвижен.
            // Вертикальную физику не трогаем.

            body.velocity.x = 0;
            body.velocity.z = 0;

            body.angularVelocity.set(0, 0, 0);

            this.elevatorChimeTime += dt;

            // Через полсекунды запускаем звонок.

            if (this.elevatorChimeTime >= 0.5 && !this.elevatorChimePlayed) {
              this.elevatorChimePlayed = true;

              const elevator = this.levelBuilder.getRoomElevator(
                exitElevator.doorId,
              );

              const soundPosition = elevator?.soundPosition || body.position;

              audioManager?.playExitCrystalCollect(soundPosition);
            }

            // Звук разблокировки и открытия дверей.

            if (
              this.elevatorChimeTime >= 1.95 &&
              !this.elevatorDoorSoundPlayed
            ) {
              this.elevatorDoorSoundPlayed = true;

              const elevator = this.levelBuilder.getRoomElevator(
                exitElevator.doorId,
              );

              const soundPosition = elevator?.soundPosition || body.position;

              audioManager?.playElevatorDoorOpen(soundPosition);
            }

            // Через секунду после подбора открываем двери.

            if (this.elevatorChimeTime >= 2.1) {
              this.levelBuilder.openElevator(exitElevator.doorId);

              this.elevatorPhase = "elevator_wait_doors";
            }
          }

          // === ФАЗА 0.1: ОЖИДАНИЕ ОТКРЫТИЯ ДВЕРЕЙ ===

          if (this.elevatorPhase === "elevator_wait_doors") {
            body.velocity.x = 0;
            body.velocity.z = 0;

            body.angularVelocity.set(0, 0, 0);

            const doorOpenState = this.levelBuilder.getElevatorOpenState(
              exitElevator.doorId,
            );

            // Ждём практически полного открытия дверей.

            if (doorOpenState >= 0.92 && playerRef.isGrounded === true) {
              this.elevatorSettlingTime = 0;

              this.elevatorPhase = "elevator_entering";
            }
          }
          // === ФАЗА 1: ПОДХОД К ЛИФТУ ===
          if (this.elevatorPhase === "elevator_approaching") {
            // Пока шар находится в воздухе, горизонтальную и вертикальную
            // скорость не трогаем. Он должен естественно приземлиться.
            if (playerRef.isGrounded === true) {
              const reachedApproach = this.movePlayerHorizontallyToTarget(
                exitElevator.approachPoint,
                {
                  stopDistance: 0.12,
                  maxSpeed: 5.2,
                },
              );

              if (reachedApproach) {
                // Шар дошёл до точки перед дверями.
                // Теперь отдельно даём ему полностью успокоиться.
                body.velocity.x = 0;
                body.velocity.z = 0;

                body.angularVelocity.x = 0;
                body.angularVelocity.z = 0;

                this.elevatorSettlingTime = 0;
                this.elevatorPhase = "elevator_settling";
              }
            }
          }

          // === ФАЗА 2: СТАБИЛИЗАЦИЯ ПЕРЕД ЛИФТОМ ===
          if (this.elevatorPhase === "elevator_settling") {
            const approachPoint = exitElevator.approachPoint;

            const dx = approachPoint.x - body.position.x;
            const dz = approachPoint.z - body.position.z;
            const distanceToApproach = Math.hypot(dx, dz);

            // Если физика слегка сдвинула шар от точки,
            // мягко возвращаем его, не телепортируя.
            if (distanceToApproach > 0.1) {
              this.movePlayerHorizontallyToTarget(approachPoint, {
                stopDistance: 0.08,
                maxSpeed: 1.6,
              });

              this.elevatorSettlingTime = 0;
            } else {
              // Гасим только горизонтальное движение.
              // Вертикальную физику не трогаем.
              body.velocity.x = 0;
              body.velocity.z = 0;

              body.angularVelocity.x = 0;
              body.angularVelocity.z = 0;

              const horizontalSpeed = Math.hypot(
                body.velocity.x,
                body.velocity.z,
              );

              const angularSpeed = Math.hypot(
                body.angularVelocity.x,
                body.angularVelocity.z,
              );

              const isStable =
                playerRef.isGrounded === true &&
                horizontalSpeed < 0.05 &&
                angularSpeed < 0.1;

              if (isStable) {
                this.elevatorSettlingTime += dt;
              } else {
                this.elevatorSettlingTime = 0;
              }

              const doorOpenState = this.levelBuilder.getElevatorOpenState(
                exitElevator.doorId,
              );

              // Въезд начинается только при выполнении двух условий:
              // шар устойчиво остановился, а двери достаточно открыты.
              if (this.elevatorSettlingTime >= 0.3 && doorOpenState >= 0.82) {
                this.elevatorSettlingTime = 0;
                this.elevatorPhase = "elevator_entering";
              }
            }
          }

          // === ФАЗА 3: ВЪЕЗД В КАБИНУ ===
          if (this.elevatorPhase === "elevator_entering") {
            const reachedCabin = this.movePlayerHorizontallyToTarget(
              exitElevator.cabinPoint,
              {
                stopDistance: 0.08,
                maxSpeed: 6.2,
              },
            );

            if (reachedCabin) {
              body.velocity.set(0, 0, 0);
              body.angularVelocity.set(0, 0, 0);

              // Запоминаем реальную позицию остановки.
              // Шар не телепортируется точно в cabinPoint.
              this.elevatorHoldPos = new CANNON.Vec3(
                body.position.x,
                body.position.y,
                body.position.z,
              );

              body.previousPosition.copy(body.position);
              body.interpolatedPosition.copy(body.position);

              if (playerRef.mesh) {
                playerRef.mesh.position.copy(body.position);
                playerRef.mesh.quaternion.copy(body.quaternion);
              }

              this.elevatorPhase = "elevator_doors_closing";

              // Звук закрытия выходного лифта.

              const elevator = this.levelBuilder.getRoomElevator(
                exitElevator.doorId,
              );

              const soundPosition = elevator?.soundPosition || body.position;

              audioManager?.playElevatorDoorClose(soundPosition);

              this.levelBuilder.closeElevator(exitElevator.doorId);
            }
          }

          // === ФАЗА 4: ЗАКРЫТИЕ ДВЕРЕЙ ===
          if (this.elevatorPhase === "elevator_doors_closing") {
            body.velocity.set(0, 0, 0);
            body.angularVelocity.set(0, 0, 0);

            if (this.elevatorHoldPos) {
              body.position.copy(this.elevatorHoldPos);
            }

            body.previousPosition.copy(body.position);
            body.interpolatedPosition.copy(body.position);

            if (playerRef.mesh) {
              playerRef.mesh.position.copy(body.position);
              playerRef.mesh.quaternion.copy(body.quaternion);
            }

            const doorOpenState = this.levelBuilder.getElevatorOpenState(
              exitElevator.doorId,
            );

           const closedThreshold = 0;

            if (doorOpenState <= closedThreshold) {
              this.elevatorPhase = "elevator_transition";
            }
          }

          // === ФАЗА 5: ПЕРЕХОД В СЛЕДУЮЩИЙ СЕКТОР ===
          if (this.elevatorPhase === "elevator_transition") {
            const nextLevelId = this.targetLevelId;

            if (!nextLevelId) {
              console.warn("[ELEVATOR] Missing target level for transition.");

              this.isElevatorSequenceActive = false;
              this.elevatorPhase = "";
              this.activeExitElevator = null;
              this.elevatorHoldPos = null;
              this.elevatorSettlingTime = 0;

              playerRef.isLocked = false;
              this.unlockGameplayCamera();
            } else {
              // Метод сразу сменит фазу на level_direct_transition,
              // поэтому повторный запуск в следующем кадре не произойдёт.
              this.startDirectLevelTransition(nextLevelId);
            }
          }
        }
      }

      // === 3. СЕНСОР ЗАКРЫТИЯ СТАРТОВОГО ЛИФТА ЗА ИГРОКОМ ===
      //
      // Начиная со второго сектора игрок появляется внутри
      // обычного универсального лифта roomN_start.
      //
      // Когда и шар, и камера полностью выехали из кабины,
      // закрываем именно стартовый лифт текущего сектора.
      if (
        !this.isElevatorSequenceActive &&
        this.currentLevelId > 1 &&
        this.levelBuilder &&
        this.playerController &&
        this.camera
      ) {
        const pPos = this.playerController.body.position;

        const cameraWorldPos = new THREE.Vector3();
        this.camera.getWorldPosition(cameraWorldPos);

        // Стартовый проём находится у z = 7.5,
        // а игровая комната уходит в сторону -Z.
        const playerLeftElevator = pPos.z < 5.0;
        const cameraLeftElevator = cameraWorldPos.z < 7.0;

        // Единое соглашение:
        // room2_start, room3_start, room4_start...
        const startElevatorId = `room${this.currentLevelId}_start`;

        const startElevatorOpenState =
          this.levelBuilder.getElevatorOpenState(startElevatorId);

        if (
          playerLeftElevator &&
          cameraLeftElevator &&
          startElevatorOpenState > 0.05
        ) {
          this.levelBuilder.closeElevator(startElevatorId);
        }
      }

      // 6. Синхронизация интерактивных объектов
      if (this.interactivePlatforms) {
        this.interactivePlatforms.forEach((platform) => platform.update());
      }
    } else {
      this.lastTime = currentTime;
    }

    this.wordManager.updateAnimations(currentTime);
    this.updateBallInstances(currentTime);

    // ==========================================
    // ЛОГИКА НЕЗАВИСИМОГО СВЕТА (ЛАБОРАТОРИЯ И КОРИДОР)
    // ==========================================
    const allLightPanels = [
      ...this.sceneManager.labPanels,
      ...(this.sceneManager.corridorPanels || []),
    ];

    allLightPanels.forEach((panel) => {
      const intensity = panel.group.userData.intensity;
      const isCorridor = panel.group.userData.isCorridor;
      const isOn = intensity > 0.01;

      // Перекрашиваем сам пластик диффузора: белый если включен, светло-серый если выключен
      panel.diffuser.material.color.setHex(isOn ? 0xffffff : 0xdddddd);
      // Управляем свечением строго пропорционально включенности
      panel.diffuser.material.emissiveIntensity = 2.0 * intensity;

      // Управляем основным светом
      if (panel.rectLight) {
        panel.rectLight.intensity = (isCorridor ? 5.0 : 9.0) * intensity;
        panel.rectLight.visible = isOn;
      }

      // Управляем теневым прожектором
      if (panel.shadowLight) {
        panel.shadowLight.intensity = 0;
        panel.shadowLight.visible = false;
      }
    });

    // Временно отключаем старую голографическую подсветку пола
    this.sceneManager.holoLight.intensity = 0;
    this.sceneManager.floorLight.intensity = 0;
    this.sceneManager.ringMesh.material.emissiveIntensity = 0;
    this.sceneManager.ringMesh.material.opacity = 0;

    // ==========================================
    // === ЖЕСТКАЯ ЗАЩИТА КАМЕРЫ ОТ ПРОХОЖДЕНИЯ СКВОЗЬ ПОЛ ===
    // ==========================================
    const camWorldPos = new THREE.Vector3();
    this.camera.getWorldPosition(camWorldPos);

    // Безопасная высота: уровень пола + 0.3 метра (чтобы линза не цепляла текстуру)
    const safeFloorY = CONFIG.WORLD.FLOOR_LEVEL + 0.3;

    if (camWorldPos.y < safeFloorY) {
      camWorldPos.y = safeFloorY;
      // Конвертируем обратно в локальные координаты штатива
      this.cameraPivot.worldToLocal(camWorldPos);
      this.camera.position.copy(camWorldPos);
    }
    // ========================================================

    // ==========================================
    // ОБНОВЛЕНИЕ ПРОСТРАНСТВЕННОГО ЗВУКА
    // ==========================================

    if (this.playerController?.body) {
      this.camera.getWorldQuaternion(this._audioQuaternion);

      this._audioForward.set(0, 0, -1).applyQuaternion(this._audioQuaternion);

      this._audioUp.set(0, 1, 0).applyQuaternion(this._audioQuaternion);

      audioManager.updateSpatialListener(
        this.playerController.body.position,
        this._audioForward,
        this._audioUp,
      );
    }

    if (!this.isPreparingGame) {
      const measuringRoom = this.roomFirstRenderPending;

      if (measuringRoom) {
        const renderStart = performance.now();

        this.composer.render();

        const renderEnd = performance.now();

        console.log(
          `[ROOM RENDER] Room ${measuringRoom}: ` +
            `первый вызов render() — ${(renderEnd - renderStart).toFixed(1)} ms`,
        );

        console.log(
          `[ROOM RENDER] От начала перестройки до первого render(): ` +
            `${(renderEnd - this.roomFirstRenderStart).toFixed(1)} ms`,
        );

        this.roomFirstRenderPending = null;
      } else {
        this.composer.render();
      }
    }
  }

  updateEnvironment(dt, timeSec) {
    this.platformImpact = THREE.MathUtils.lerp(this.platformImpact, 0, 0.05);
    const tool = store.get().currentTool;
    const isMagnetEquipped = tool !== -1;
    const isMagnetPulling =
      isMagnetEquipped &&
      this.inputManager.isMouseDown &&
      this.inputManager.hasInteractionTarget;
    const TOOL_COLORS = { 0: 0x34a853, 1: 0xfbbc05, 2: 0xea4335, 3: 0x4285f4 };
    const activeColor = isMagnetEquipped ? TOOL_COLORS[tool] : null;

    this.sceneManager.updateAtmosphere(
      timeSec,
      this.platformImpact,
      this.fanLevel,
      isMagnetEquipped,
      activeColor,
      isMagnetPulling,
    );

    if (isMagnetEquipped && this.inputManager.hasInteractionTarget) {
      this.sceneManager.magnetReticle.position.copy(
        this.inputManager.interactionTarget,
      );
      this.sceneManager.magnetReticle.position.addScaledVector(
        this.inputManager.interactionNormal,
        0.05,
      );
      const lookPos = this.sceneManager.magnetReticle.position
        .clone()
        .add(this.inputManager.interactionNormal);
      this.sceneManager.magnetReticle.lookAt(lookPos);
    }

    if (this.fansActive) {
      this.fanLevel += dt / 1.0;
    } else {
      this.fanLevel -= dt / (this.isResetting ? 0.8 : 2.0);
    }
    this.fanLevel = Math.max(0, Math.min(1, this.fanLevel));

    const env = -(Math.cos(Math.PI * this.fanLevel) - 1) / 2;
    if (env > 0) {
      const tries = isSlowMo() ? 2 : 4;
      for (let k = 0; k < tries; k++) {
        const spawnChance = 0.85;
        if (Math.random() < spawnChance)
          this.createHeatAirPuff(
            (Math.random() - 0.5) * 26,
            (Math.random() - 0.5) * 18,
            env,
          );
      }
    }
    return { isMagnetEquipped, isMagnetPulling, activeColor };
  }

  updatePhysics(dt, timeSec, isMagnetEquipped, isMagnetPulling, activeColor) {
    const limit = 30;

    if (this.wordManager && this.wordManager.letterObjects) {
      for (const obj of this.wordManager.letterObjects) {
        // --- ПРЕДОХРАНИТЕЛЬ ЗДЕСЬ ---
        if (!obj || !obj.body) continue;

        const pos = obj.body.position;
        if (!pos) continue;

        if (
          pos.y < -5 ||
          pos.y > 40 ||
          pos.x < -limit ||
          pos.x > limit ||
          pos.z < -limit ||
          pos.z > limit
        ) {
          obj.body.velocity.set(0, 0, 0);
          obj.body.angularVelocity.set(0, 0, 0);

          obj.body.position.set(
            (Math.random() - 0.5) * 5,
            10,
            (Math.random() - 0.5) * 5,
          );

          if (
            this.inputManager &&
            this.inputManager.isDragging &&
            this.inputManager.dragConstraint &&
            this.inputManager.dragConstraint.bodyA === obj.body
          ) {
            this.inputManager.cancelDrag();
          }
        }
      }
    }

    this.physicsManager.applyEnvironmentForces(
      this.wordManager && this.wordManager.lettersEnabled
        ? this.wordManager.letterObjects.map((obj) => obj.body)
        : [],
      this.ballsPool,
      this.fanLevel,
      timeSec,
      isMagnetEquipped,
    );

    const interactionTarget = this.inputManager.interactionTarget;
    const hasInteractionTarget = this.inputManager.hasInteractionTarget;
    const isPaintingStreamActive = this.inputManager.isPaintingStreamActive;
    const interactionNormal = this.inputManager.interactionNormal;
    const sprayColorIdx =
      store.get().paintToolColor !== undefined
        ? store.get().paintToolColor
        : -1;

    if (
      isPaintingStreamActive &&
      hasInteractionTarget &&
      sprayColorIdx !== -1
    ) {
      // Физическое перекрашивание объектов
      if (Math.random() < 0.4) {
        this.paintRoom(sprayColorIdx);
      }

      // Генерация визуального облака аэрозоли
      const camPos = this.camera.position;
      const sprayDir = new THREE.Vector3()
        .subVectors(interactionTarget, camPos)
        .normalize();

      // Точка спавна чуть впереди игрока
      const spawnPos = camPos.clone().addScaledVector(sprayDir, 1.2);
      const intensity = isSlowMo() ? 1 : 3;

      for (let i = 0; i < intensity; i++) {
        // Формируем конус распыления
        const spread = new THREE.Vector3(
          (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.15,
        );

        const randomizedDir = sprayDir.clone().add(spread).normalize();

        // Разная скорость и размер для "рваного" эффекта дыма
        const vel = randomizedDir.multiplyScalar(0.7 + Math.random() * 0.6);
        const scale = 0.6 + Math.random() * 1.4;

        this.paintPools[sprayColorIdx].spawn(spawnPos, vel, scale, 1.0, 0.03);
      }
    } else {
      this.paintParticleTime = 0;
    }

    if (isMagnetPulling) {
      const magCenter = interactionTarget.clone();
      magCenter.addScaledVector(interactionNormal, 0.4);
      const normalVec = new CANNON.Vec3(
        interactionNormal.x,
        interactionNormal.y,
        interactionNormal.z,
      );

      const applyMagnetForce = (body, colorHex) => {
        if (!body || colorHex !== activeColor) return;
        body.wakeUp();

        const toBall = new CANNON.Vec3(
          body.position.x - magCenter.x,
          body.position.y - magCenter.y,
          body.position.z - magCenter.z,
        );
        const dist = toBall.length();

        if (dist < 40.0) {
          const distFromPlane = toBall.dot(normalVec);
          const radialVec = new CANNON.Vec3(
            toBall.x - normalVec.x * distFromPlane,
            toBall.y - normalVec.y * distFromPlane,
            toBall.z - normalVec.z * distFromPlane,
          );

          const radiusDist = radialVec.length();
          const flattenForce = -distFromPlane * 15.0;

          body.velocity.x += normalVec.x * flattenForce * dt;
          body.velocity.y += normalVec.y * flattenForce * dt;
          body.velocity.z += normalVec.z * flattenForce * dt;

          if (radiusDist > 0.01) {
            radialVec.normalize();
            const orbitRadius = 0.8;
            const maxPullDist = Math.min(
              Math.abs(orbitRadius - radiusDist),
              5.0,
            );
            const pullDirection = orbitRadius - radiusDist > 0 ? 1 : -1;
            let radialPull = pullDirection * maxPullDist * 12.0;

            if (radiusDist < orbitRadius * 0.6) {
              radialPull *= 2.0;
            }

            body.velocity.x += radialVec.x * radialPull * dt;
            body.velocity.y += radialVec.y * radialPull * dt;
            body.velocity.z += radialVec.z * radialPull * dt;

            const tangent = normalVec.cross(radialVec);
            const orbitSpeed = 45.0;
            body.velocity.x += tangent.x * orbitSpeed * dt;
            body.velocity.y += tangent.y * orbitSpeed * dt;
            body.velocity.z += tangent.z * orbitSpeed * dt;
          } else {
            let kick = normalVec.cross(new CANNON.Vec3(0, 1, 0));
            if (kick.lengthSquared() < 0.01) kick.set(1, 0, 0);
            kick.normalize();
            body.velocity.x += kick.x * 15.0 * dt;
            body.velocity.y += kick.y * 15.0 * dt;
            body.velocity.z += kick.z * 15.0 * dt;
          }

          const currentSpeed = body.velocity.length();
          const MAX_SPEED = 25.0;
          if (currentSpeed > MAX_SPEED) {
            body.velocity.scale(MAX_SPEED / currentSpeed, body.velocity);
          }

          body.velocity.scale(0.93, body.velocity);
        }
      };

      this.ballsPool.forEach((b) => {
        if (b) applyMagnetForce(b, b.userData.originalColorHex);
      });
    }
  }

  updateBallInstances(currentTime) {
    for (let i = 0; i < CONFIG.PHYSICS.MAX_BALLS; i++) {
      const body = this.ballsPool[i];
      if (body) {
        let scale = 1.0;
        if (body.userData.isShrinking) {
          const elapsed = currentTime - body.userData.shrinkStartTime;
          const progress = Math.min(
            elapsed / body.userData.shrinkDuration,
            1.0,
          );
          scale = 1.0 - THREE.MathUtils.smoothstep(progress, 0, 1);
          if (progress >= 1.0) {
            this.world.removeBody(body);
            this.ballsPool[i] = null;
            scale = 0;
          }
        }
        this.dummyObj.position.copy(body.position);
        this.dummyObj.quaternion.copy(body.quaternion);
        this.dummyObj.scale.set(scale, scale, scale);
        this.dummyObj.updateMatrix();
        this.ballInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
      } else {
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.ballInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
      }
    }
    this.ballInstancedMesh.instanceMatrix.needsUpdate = true;
  }
}

function updatePreparationStatus(stage, percent) {
  const status = document.getElementById("game-preparation-status");
  const stageElement = document.getElementById("preparation-stage");
  const percentElement = document.getElementById("preparation-percent");
  const progressFill = document.getElementById("preparation-progress-fill");

  const safePercent = THREE.MathUtils.clamp(Math.round(percent), 0, 100);

  if (status) {
    status.classList.add("visible");
  }
  if (stageElement) {
    stageElement.textContent = stage;
  }

  if (percentElement) {
    percentElement.textContent = `${safePercent}%`;
  }

  if (progressFill) {
    progressFill.style.width = `${safePercent}%`;
  }

  const coreSubtext = document.querySelector(".core-subtext");

  if (coreSubtext) {
    coreSubtext.textContent = `${safePercent}%`;
  }
}

function setPreparationMode(enabled) {
  const loaderDoors = document.getElementById("loader-doors");

  if (!loaderDoors) return;

  loaderDoors.classList.toggle("is-preparing", enabled);
}

window.addEventListener("mousedown", (e) => {
  if (document.activeElement.tagName === "INPUT") {
    document.activeElement.blur();
  }
  // Фейковый кулак удален!
});

// Элемент для отображения процентов на двери A.I.C.E.
const progressText = document.querySelector(".core-subtext");

loadGameAssets(
  // Коллбек прогресса
  (progress) => {
    if (progressText) {
      progressText.innerText = `ЗАГРУЗКА: ${Math.floor(progress * 100)}%`;
    }
  },
  // Коллбек завершения
  () => {
    if (progressText) {
      progressText.innerText = "SYSTEMS";
    }

    document.body.classList.remove("loading");

    window.app = new GoogleRoomApp();
  },
);