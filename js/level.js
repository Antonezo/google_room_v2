import * as THREE from "three";
import * as CANNON from "cannon-es";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CONFIG } from "./config.js";
import { audioManager } from "./audio.js";
import {
  tileTex,
  tileNormalTex,
  tileRoughTex,
  plasticYellowBaseTex,
  plasticYellowNormalTex,
  plasticYellowRoughTex,
  plasticGreenBaseTex,
  plasticGreenNormalTex,
  plasticGreenRoughTex,
  rubberBaseTex,
  rubberNormalTex,
  rubberRoughTex,
  shelfColorTex,
  shelfNormalTex,
  shelfRoughTex,
  stage5RubberColorTex,
  stage5RubberNormalTex,
stage5RubberRoughTex,
floorMetalColorTex,
floorMetalNormalTex,
  floorMetalRoughTex,
  ventilationGridTex,
} from "./scene.js";
const ROOM1_STAGE4_BORDER_WIDTH = 4.0;
export class LevelBuilder {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.world = physicsManager.world;
    this.scene = sceneManager.scene;

    // Ссылки на материалы для удобства
    this.matStandard = physicsManager.matStandard;
    this.matSlippery = physicsManager.matSlippery;
    this.matBox = physicsManager.matBox || physicsManager.matStandard;
    this.matBoxTop = physicsManager.matBoxTop || this.matBox;
    this.matTutorialShelf =
      physicsManager.matTutorialShelf || physicsManager.matStandard;

    // Параметры комнаты
    this.h = CONFIG.WORLD.ROOM_SIZE;
    this.w = CONFIG.WORLD.ROOM_SIZE;
    this.floorY = CONFIG.WORLD.FLOOR_LEVEL;
    this.ceilingY = CONFIG.WORLD.CEILING_HEIGHT;

    // === НОВАЯ СТРУКТУРА УРОВНЕЙ ===
    // Пока ничего не удаляем и не пересобираем.
    // Просто начинаем складывать объекты по категориям.
    this.currentRoomId = 1;

    // Корневой контейнер всего уровня.
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = "LevelRoot";
    this.scene.add(this.rootGroup);

    this.currentRoomGroup = new THREE.Group();
    this.currentRoomGroup.name = "CurrentRoom";

    this.staticLevelGroup = new THREE.Group();
    this.staticLevelGroup.name = "StaticLevel";

    this.rootGroup.add(this.currentRoomGroup);
    this.rootGroup.add(this.staticLevelGroup);

    this.currentRoomBodies = [];
    this.staticBodies = [];
    this.pushableObjects = [];
    this.ventilationPanels = [];

    // Материалы комнат, сохранённые во время предварительного прогрева.
    //
    // Они больше не привязаны к видимым мешам, но остаются живыми,
    // чтобы Three.js не удалял уже скомпилированные WebGL-программы.
    this.preservePrewarmedMaterials = false;
    this.prewarmedMaterialKeepAlive = new Set();

    // ==========================================
    // ОБУЧЕНИЕ КОМНАТЫ 1
    // ==========================================

    // Отдельная группа для временных объектов текущего под-уровня.
    this.room1TutorialGroup = null;

    // Физические тела ступеней / платформ текущего под-уровня.
    this.room1TutorialBodies = [];

    // Активные синие маркеры.
    this.room1TutorialMarkers = [];

    // Зелёный финальный маркер под-уровня.
    this.room1TutorialGoal = null;

    // Платформа с диском
    this.room1TutorialPowerDisk = null;

    // Платформы текущего под-уровня.
    // Нужны в том числе для анимации их появления.
    this.room1TutorialPlatforms = [];

    // Этап 3 — маршрут по выдвижным полкам.
    this.room1TutorialStage3Shelves = [];
    this.room1TutorialStage3FinishShelf = null;
    // Этап 4 — поднимающийся бордюр по периметру.
    this.room1TutorialStage4Borders = [];

    // Этап 4 — цветные зоны и падающие кубы.
    this.room1TutorialStage4Zones = [];
    this.room1TutorialStage4Cubes = [];
    // Этап 5 — финальные полки у дальней стены.
    this.room1TutorialStage5Shelves = [];
    this.room1Stage3Modules = new Map();
    this.room1Stage1InsetBodies = [];

    // Временно оставляем старые ссылки,
    // пока переводим механику на массивы.
    this.room1TutorialStage4TestPlatform = null;
    this.room1TutorialStage4TestCube = null;
    this.room2GoalMarkerMesh = null;
    this.room2GoalMarkerBody = null;

    // Отдельное состояние головоломки комнаты 2.
    // Оно больше не связано со старой промежуточной дверью.
    this.room2PuzzleSolved = false;

    // Пульсация красного дна ячейки комнаты 2.
    this.room2SocketFloorMaterial = null;
    this.room2SocketPulseTime = 0;
    this.room2SocketGlowLight = null;

    // Ждём настоящий цикл:
    // стартовый лифт открылся -> затем полностью закрылся.
    this.room2SocketSawStartElevatorOpen = false;
    this.room2SocketCountdownStarted = false;

    // Комнатные лифты.
    this.roomElevators = new Map();

    // Callback завершения головоломки комнаты 2.
    // Назначается снаружи, в main.js.
    this.onRoom2PuzzleSolved = null;

    this.buildTarget = "static";
    this.elevatorDoorPulseTime = 0;
  }

  setBuildTarget(target) {
    // target: "room" | "static"
    this.buildTarget = target;
  }

  build() {
    // 1. Общее окружение: небо, базовый свет, декоративные группы.
    this.setBuildTarget("static");
    this.sceneManager.buildEnvironment();

    // 2. Свет остаётся общим/статическим.
    this.setBuildTarget("static");

    // 3. Каждый сектор теперь сам создаёт нужные ему лифты.
    // Специального постоянного двустороннего MainElevator больше нет.
    this.buildRoom(1);

    // Возвращаем безопасный режим по умолчанию.
    this.setBuildTarget("static");
  }

  getBuildGroup() {
    if (this.buildTarget === "room") {
      return this.currentRoomGroup;
    }

    return this.staticLevelGroup;
  }

  registerMesh(mesh) {
    if (!mesh) return mesh;

    const group = this.getBuildGroup();

    // Если объект уже где-то в сцене, аккуратно переподключаем его в нужную группу.
    if (mesh.parent && mesh.parent !== group) {
      mesh.parent.remove(mesh);
    }

    group.add(mesh);
    return mesh;
  }

  registerBody(body) {
    if (!body) return body;

    if (this.buildTarget === "room") {
      this.currentRoomBodies.push(body);
    } else {
      this.staticBodies.push(body);
    }

    return body;
  }

  addBody(body) {
    this.world.addBody(body);
    this.registerBody(body);
    return body;
  }

  disposeObject3D(object) {
    if (!object) return;

   object.traverse((child) => {
  if (!child.isMesh && !child.isLine) return;
      if (child.isInstancedMesh) child.dispose();

      if (child.geometry) {
        child.geometry.dispose();
      }

      if (child.material) {
        const materials = Array.isArray(child.material)
          ? child.material
          : [child.material];

        materials.forEach((material) => {
          if (!material) return;

          if (this.preservePrewarmedMaterials) {
            // Во время стартового прогрева материал сохраняем живым.
            // Это удерживает связанную WebGL-программу в кеше Three.js,
            // даже когда временный меш комнаты уже удалён.
            this.prewarmedMaterialKeepAlive.add(material);
            return;
          }

          // При обычной игровой пересборке материал по-прежнему освобождаем.
          material.dispose();
        });
      }
    });
  }

  clearGroup(group) {
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0];

      // Удаляем все меши этой группы из sceneManager.walls,
      // иначе камера/raycast будет видеть уже удалённые "призрачные" стены.
      if (this.sceneManager && Array.isArray(this.sceneManager.walls)) {
        child.traverse((obj) => {
          if (!obj.isMesh) return;

          this.sceneManager.walls = this.sceneManager.walls.filter(
            (wall) => wall.mesh !== obj,
          );
        });
      }

      this.disposeObject3D(child);
      group.remove(child);
    }
  }

  clearBodies(bodies) {
    if (!bodies) return;

    bodies.forEach((body) => {
      if (body && this.world.bodies.includes(body)) {
        this.world.removeBody(body);
      }
    });

    bodies.length = 0;
  }

  clearCurrentRoom() {
    // Удаляем ссылки на вентиляцию предыдущей комнаты.
this.ventilationPanels.length = 0;
    // ==========================================
    // ОСВОБОЖДЕНИЕ СОБСТВЕННЫХ ТЕКСТУР ЛИФТОВ
    // ==========================================

    if (this.roomElevators) {

      const textures = new Set();

      for (const elevator of this.roomElevators.values()) {

        const material = elevator.displayScreenMaterial;

        // Текстуры дисплея.

        if (material) {
          if (material.map) {
            textures.add(material.map);
          }

          if (material.emissiveMap) {
            textures.add(material.emissiveMap);
          }
        }

        // Индивидуальные текстуры лифта.

        for (const texture of elevator.ownedTextures || []) {
          if (texture) {
            textures.add(texture);
          }
        }

      }

      // Освобождаем каждую текстуру только один раз.

      for (const texture of textures) {
        texture.dispose();
      }

    }
    // Сначала удаляем временные объекты и физику обучения Room 1.
    this.clearRoom1TutorialContent();
    this.room1TutorialStage4Borders = [];

    if (this.room1Stage3Modules) {
      this.room1Stage3Modules.clear();
    }
    this.room1Stage1InsetBodies = [];

    this.room1TutorialStage3Shelves = [];
    this.room1TutorialStage3FinishShelf = null;

    this.room1TutorialGroup = null;
    this.clearGroup(this.currentRoomGroup);
    this.room1TutorialPowerDisk = null;
    this.clearBodies(this.currentRoomBodies);

    if (this.pushableObjects) {
      this.pushableObjects.length = 0;
    }

    this.room2GoalMarkerMesh = null;
    this.room2GoalMarkerBody = null;
    this.room1TutorialMarker = null;

    // При полной перестройке комнаты её головоломка
    // снова считается нерешённой.
    this.room2PuzzleSolved = false;
    this.room2CompletionFlame = null;
    this.room2SocketFloorMaterial = null;
    this.room2SocketPulseTime = 0;
    this.room2SocketGlowLight = null;

    this.room2SocketSawStartElevatorOpen = false;
    this.room2SocketCountdownStarted = false;

    if (audioManager?.stopBoxSlide) {
      audioManager.stopBoxSlide();
    }

    // Все лифты, которые были частью текущей комнаты,
    // больше не должны обновляться после пересборки комнаты.
    if (this.roomElevators) {
      this.roomElevators.clear();
    }

    console.log("[LEVEL] Current room cleared");
  }

  buildRoom(levelId) {
    // Строит только одну активную комнату.
    // Лифт, двери и общее окружение здесь не создаются.
    this.clearCurrentRoom();

    this.currentRoomId = levelId;
    this.setBuildTarget("room");

    if (levelId === 1) {
      this.buildRoom1VisualWalls();
      this.buildRoom1Physics();
    } else if (levelId === 2) {
      this.buildSecondRoom();
      this.buildRoom2Physics();
    } else if (levelId === 3) {
      this.buildThirdRoom();
      this.buildRoom3Physics();
    } else {
      console.warn(
        `[LEVEL] Unknown room id: ${levelId}. Falling back to room 1.`,
      );
      this.currentRoomId = 1;
      this.buildRoom1VisualWalls();
      this.buildRoom1Physics();
    }

    // Освещение принадлежит именно текущей комнате.
    // Пока buildTarget === "room", светильники попадут
    // в currentRoomGroup и удалятся вместе с комнатой.
    this.buildLightingPanels(this.currentRoomId);
    this.setBuildTarget("static");

    console.log(`[LEVEL] Room ${this.currentRoomId} built`);
  }

  // --- ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ---
  addTiledWall(
    width,
    height,
    pos,
    rot,
    uvOffsetX = 0,
    uvOffsetY = 0,
    color = 0xffffff,
  ) {
    // Плитка должна быть только на вертикальных белых стенах.
    // Полы и потолки обычно имеют rotation.x = +/- Math.PI / 2,
    // поэтому их не текстурируем плиткой.
    const isVerticalWall = Math.abs(rot.x) < 0.01;
    const useTileTexture = color === 0xffffff && isVerticalWall;

    const mat = new THREE.MeshStandardMaterial({
      color: color,
      map: useTileTexture ? tileTex : null,
      normalMap: useTileTexture ? tileNormalTex : null,
      roughnessMap: useTileTexture ? tileRoughTex : null,
      side: THREE.DoubleSide,
      roughness: useTileTexture ? 0.35 : 0.7,
      metalness: 0.0,
      dithering: true,
    });

    const mesh = this.sceneManager.createWallMesh(width, height, pos, rot, mat);
    this.registerMesh(mesh);

    if (uvOffsetX !== 0 || uvOffsetY !== 0) {
      const uvArray = mesh.geometry.attributes.uv.array;

      for (let i = 0; i < uvArray.length; i += 2) {
        uvArray[i] += uvOffsetX;
        uvArray[i + 1] += uvOffsetY;
      }

      mesh.geometry.attributes.uv.needsUpdate = true;
    }
    return mesh;
  }

  addSciFiFloor({
    width,
    depth,
    centerZ,

    panelSize = 5.0,

    baseColor = 0xbfc5c8,
    panelColor = 0xd8dddf,

    seamColor = 0x667078,
    glowColor = 0xb8f4ff,
  }) {
    const root = new THREE.Group();
    root.name = "SciFiFloor";

    // ==========================================
    // НИЖНЯЯ ОСНОВА
    // ==========================================

    const baseMaterial = new THREE.MeshStandardMaterial({
      color: baseColor,

      roughness: 0.72,
      metalness: 0.08,

      side: THREE.DoubleSide,
      dithering: true,
    });

    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      baseMaterial,
    );

    base.rotation.x = -Math.PI / 2;

    base.position.set(0, this.floorY, centerZ);

    base.receiveShadow = true;
    base.userData.skipWallMaterialUpdate = true;

    root.add(base);

    // ==========================================
    // МАТЕРИАЛЫ ПАНЕЛЕЙ
    // ==========================================

    const panelMaterial = new THREE.MeshStandardMaterial({
      color: panelColor,

      roughness: 0.56,
      metalness: 0.1,

      dithering: true,
    });

    const insetMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xd7dde0,

      roughness: 0.32,
      metalness: 0.02,

      clearcoat: 0.5,
      clearcoatRoughness: 0.22,

      reflectivity: 0.34,

      dithering: true,
    });

    const seamMaterial = new THREE.MeshStandardMaterial({
      color: 0x4e5961,

      roughness: 0.62,
      metalness: 0.25,

      dithering: true,
    });

    const glowMaterial = new THREE.MeshStandardMaterial({
      color: 0xcdf6ff,

      emissive: 0xcdf6ff,
      emissiveIntensity: 0.34,

      roughness: 0.5,
      metalness: 0.04,

      toneMapped: false,
    });

    // ==========================================
    // РАЗМЕРЫ
    // ==========================================

    const columns = Math.round(width / panelSize);

    const rows = Math.round(depth / panelSize);

    const gap = 0.18;

    const panelWidth = panelSize - gap;

    const panelDepth = panelSize - gap;

    // Небольшая высота панели над основой.
    const panelHeight = 0.06;

    const startX = -width / 2 + panelSize / 2;

    const startZ = centerZ - depth / 2 + panelSize / 2;

    // ==========================================
    // ПАНЕЛИ
    // ==========================================

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = startX + column * panelSize;

        const z = startZ + row * panelSize;

        // ------------------------------
        // ОСНОВНАЯ ПАНЕЛЬ
        // ------------------------------
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(panelWidth, panelHeight, panelDepth),
          panelMaterial,
        );

        panel.position.set(x, this.floorY + panelHeight / 2 + 0.01, z);

        panel.castShadow = false;
        panel.receiveShadow = true;

        panel.userData.skipWallMaterialUpdate = true;

        root.add(panel);

        // ------------------------------
        // ВНУТРЕННЯЯ ВСТАВКА / РАМКА
        // ------------------------------
        const insetMargin = 0.34;
        const insetHeight = 0.012;

        const inset = new THREE.Mesh(
          new THREE.BoxGeometry(
            panelWidth - insetMargin * 2,
            insetHeight,
            panelDepth - insetMargin * 2,
          ),
          insetMaterial,
        );

        inset.position.set(
          x,
          this.floorY + panelHeight + insetHeight / 2 + 0.012,
          z,
        );

        inset.castShadow = false;
        inset.receiveShadow = true;

        inset.userData.skipWallMaterialUpdate = true;

        root.add(inset);
      }
    }

    // ==========================================
    // ТЁМНЫЕ ШВЫ ПО X
    // ==========================================

    const seamWidth = 0.1;
    const seamHeight = 0.025;

    for (let column = 1; column < columns; column++) {
      const x = -width / 2 + column * panelSize;

      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(seamWidth, seamHeight, depth),
        seamMaterial,
      );

      seam.position.set(x, this.floorY + 0.025, centerZ);

      seam.userData.skipWallMaterialUpdate = true;

      root.add(seam);
    }

    // ==========================================
    // ТЁМНЫЕ ШВЫ ПО Z
    // ==========================================

    for (let row = 1; row < rows; row++) {
      const z = centerZ - depth / 2 + row * panelSize;

      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(width, seamHeight, seamWidth),
        seamMaterial,
      );

      seam.position.set(0, this.floorY + 0.025, z);

      seam.userData.skipWallMaterialUpdate = true;

      root.add(seam);
    }

    // ==========================================
    // СВЕТЯЩИЕСЯ ЛИНИИ
    // ==========================================

    const glowWidth = 0.035;
    const glowHeight = 0.012;

    for (let column = 1; column < columns; column++) {
      const x = -width / 2 + column * panelSize;

      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(glowWidth, glowHeight, depth),
        glowMaterial,
      );

      glow.position.set(x, this.floorY + 0.075, centerZ);

      glow.userData.skipWallMaterialUpdate = true;

      root.add(glow);
    }

    for (let row = 1; row < rows; row++) {
      const z = centerZ - depth / 2 + row * panelSize;

      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(width, glowHeight, glowWidth),
        glowMaterial,
      );

      glow.position.set(0, this.floorY + 0.075, z);

      glow.userData.skipWallMaterialUpdate = true;

      root.add(glow);
    }

    this.registerMesh(root);

    return root;
  }

  addPanelWall(
    width,
    height,
    pos,
    rot,

    // Положение начала этого куска внутри общей сетки стены.
    // 0 = кусок начинается с самого начала полной стены.
    gridStart = 0,

    color = 0xe4e7e9,
    panelWidth = 5.0,
  ) {
    // ==========================================
    // ОСНОВНАЯ ГЛАДКАЯ СТЕНА
    // ==========================================

    const wallMat = new THREE.MeshStandardMaterial({
      color,
      side: THREE.DoubleSide,

      roughness: 0.48,
      metalness: 0.06,

      dithering: true,
    });

    const mesh = this.sceneManager.createWallMesh(
      width,
      height,
      pos,
      rot,
      wallMat,
    );

    mesh.userData.skipWallMaterialUpdate = true;
    // Для Room 1 декоративная сетка
    // создаётся отдельно от геометрии стен.
    if (this.currentRoomId === 1) {
      this.registerMesh(mesh);
      return mesh;
    }

    // ==========================================
    // ОБЩАЯ СЕТКА ПАНЕЛЕЙ
    // ==========================================

    const seamMaterial = new THREE.MeshStandardMaterial({
      color: 0x899196,

      roughness: 0.65,
      metalness: 0.12,

      side: THREE.DoubleSide,
    });

    const seamWidth = 0.045;

    // Этот кусок стены занимает диапазон
    // gridStart ... gridStart + width
    // внутри общей стены.
    const segmentStart = gridStart;
    const segmentEnd = gridStart + width;

    const epsilon = 0.0001;

    // Ищем первый настоящий шов сетки 5.0,
    // который попадает в этот кусок стены.
    let seamGridPos =
      Math.ceil((segmentStart - epsilon) / panelWidth) * panelWidth;

    while (seamGridPos <= segmentEnd + epsilon) {
      // Переводим координату общей сетки
      // в локальную координату текущего меша.
      const localX = seamGridPos - segmentStart - width / 2;

      const seam = new THREE.Mesh(
        new THREE.PlaneGeometry(seamWidth, height),
        seamMaterial,
      );
      seam.position.set(localX, 0, 0.006);

      seam.castShadow = false;
      seam.receiveShadow = false;

      seam.userData.skipWallMaterialUpdate = true;

      mesh.add(seam);

      seamGridPos += panelWidth;
    }

    this.registerMesh(mesh);

    return mesh;
  }

  addPanelWallWithElevatorOpening({
    wallWidth,
    wallHeight,
    wallZ,
    rotationY = 0,

    openingWidth = 7.5,
    openingHeight = 10.0,

    reverseGrid = false,
  }) {
    const sideW = (wallWidth - openingWidth) / 2;

    const leftX = -(openingWidth / 2) - sideW / 2;

    const rightX = openingWidth / 2 + sideW / 2;

    const topH = wallHeight - openingHeight;

    const topCenterY = this.floorY + openingHeight + topH / 2;

    const wallCenterY = this.floorY + wallHeight / 2;

    // При развороте стены на PI
    // сетка панелей идёт в обратную сторону.
    const leftGridStart = reverseGrid ? sideW + openingWidth : 0;

    const rightGridStart = reverseGrid ? 0 : sideW + openingWidth;

    // Левая часть стены
    this.addPanelWall(
      sideW,
      wallHeight,
      new THREE.Vector3(leftX, wallCenterY, wallZ),
      new THREE.Vector3(0, rotationY, 0),
      leftGridStart,
    );

    // Правая часть стены
    this.addPanelWall(
      sideW,
      wallHeight,
      new THREE.Vector3(rightX, wallCenterY, wallZ),
      new THREE.Vector3(0, rotationY, 0),
      rightGridStart,
    );

    // Перемычка над лифтом
    this.addPanelWall(
      openingWidth,
      topH,
      new THREE.Vector3(0, topCenterY, wallZ),
      new THREE.Vector3(0, rotationY, 0),
      sideW,
    );
  }

  addAlwaysTiledSurface(
    width,
    height,
    pos,
    rot,
    uvOffsetX = 0,
    uvOffsetY = 0,
    color = 0xffffff,
  ) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: tileTex,
      normalMap: tileNormalTex,
      roughnessMap: tileRoughTex,
      side: THREE.DoubleSide,
      roughness: 0.35,
      metalness: 0.0,
      dithering: true,
    });

    const mesh = this.sceneManager.createWallMesh(width, height, pos, rot, mat);
    mesh.userData.skipWallMaterialUpdate = true;

    this.registerMesh(mesh);

    if (uvOffsetX !== 0 || uvOffsetY !== 0) {
      const uvArray = mesh.geometry.attributes.uv.array;

      for (let i = 0; i < uvArray.length; i += 2) {
        uvArray[i] += uvOffsetX;
        uvArray[i + 1] += uvOffsetY;
      }

      mesh.geometry.attributes.uv.needsUpdate = true;
    }

    return mesh;
  }

  addPlainSurface(
    width,
    height,
    pos,
    rot,
    {
      color = 0xe4e7e9,
      roughness = 0.45,
      metalness = 0.08,
      emissive = 0x000000,
      emissiveIntensity = 0.0,
      side = THREE.DoubleSide,
    } = {},
  ) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      side,

      roughness,
      metalness,

      emissive,
      emissiveIntensity,

      dithering: true,
    });

    const mesh = this.sceneManager.createWallMesh(width, height, pos, rot, mat);

    mesh.userData.skipWallMaterialUpdate = true;

    this.registerMesh(mesh);

    return mesh;
  }

  createPhysicsWall(
    x,
    y,
    z,
    halfX,
    halfY,
    halfZ,
    customMaterial = this.matSlippery,
  ) {
    const wallBody = new CANNON.Body({
      mass: 0,
      material: customMaterial,
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
    });

    wallBody.addShape(new CANNON.Box(new CANNON.Vec3(halfX, halfY, halfZ)));
    wallBody.position.set(x, y, z);

    this.addBody(wallBody);
    return wallBody;
  }

  createPlasticBlockMaterial(
    baseTex,
    normalTex,
    roughTex,
    fallbackColor = 0xffffff,
  ) {
    const material = new THREE.MeshStandardMaterial({
      color: fallbackColor,
      map: baseTex || null,
      normalMap: normalTex || null,
      roughnessMap: roughTex || null,
      roughness: 0.75,
      metalness: 0.0,
      normalScale: new THREE.Vector2(1.6, 1.6),
    });

    material.needsUpdate = true;
    return material;
  }

  attachCubeImpactSound(
    body,
    {
      objectMaterial = "rubber",
      soundTag = null,
      pitchMultiplier = 1.0,
      minImpactSpeed = 1.1,
    } = {},
  ) {
    if (!body) return;

    body.userData = body.userData || {};
    body.userData.objectMaterial = objectMaterial;
    body.userData.soundTag = soundTag;
    if (soundTag) {
      body.userData.surfaceMaterial = soundTag;
    }
    body.userData.lastCubeImpactSoundTime = -Infinity;

    body.addEventListener("collide", (event) => {
      const otherBody = event.body;
      const contact = event.contact;
      if (!otherBody || !contact) return;

      if (otherBody.material === this.physicsManager?.matHeavy) return;

      const r = contact.bi === body ? contact.ri : contact.rj;
      const wx = body.angularVelocity.x;
      const wy = body.angularVelocity.y;
      const wz = body.angularVelocity.z;

      const pointVx = body.velocity.x + (wy * r.z - wz * r.y);
      const pointVy = body.velocity.y + (wz * r.x - wx * r.z);
      const pointVz = body.velocity.z + (wx * r.y - wy * r.x);

      const relVx = pointVx - otherBody.velocity.x;
      const relVy = pointVy - otherBody.velocity.y;
      const relVz = pointVz - otherBody.velocity.z;

      const impactSpeed = Math.abs(
        relVx * contact.ni.x + relVy * contact.ni.y + relVz * contact.ni.z,
      );

      if (impactSpeed < minImpactSpeed) return;

      const now = performance.now();
      if (now - body.userData.lastCubeImpactSoundTime < 180) return;
      body.userData.lastCubeImpactSoundTime = now;

      // Определяем поверхность (если удар сверху и задан topSurfaceMaterial — берём его)
      const isTopHit = Math.abs(contact.ni.y) > 0.7;

let surfaceMaterial =
  (isTopHit && otherBody.userData?.topSurfaceMaterial) ||
  otherBody.userData?.surfaceMaterial ||
  otherBody.userData?.objectMaterial ||
  "ceramic";

// ==========================================
// АКУСТИЧЕСКОЕ ОПРЕДЕЛЕНИЕ ОБОДКА
// ==========================================

const acousticRim = otherBody.userData?.acousticRim;

if (acousticRim) {

  const contactOffset =
    contact.bi === otherBody
      ? contact.ri
      : contact.rj;

  const localContact =
    otherBody.quaternion.conjugate().vmult(
      contactOffset
    );

  const onRim =
    Math.abs(localContact.x) >=
      acousticRim.halfX - acousticRim.rimWidth ||

    Math.abs(localContact.z) >=
      acousticRim.halfZ - acousticRim.rimWidth;

  if (onRim) {

    surfaceMaterial = acousticRim.material;

  }
}

      audioManager?.playCubeImpact(impactSpeed, {
        objectMaterial,
        soundTag,
        surfaceMaterial,
        pitchMultiplier,
        sourceBody: body,
      });
    });
  }

  createPushableBlock({
    name,
    size,
    position,
    mass,
    material,
    slideResistance = 8.0,
    impactTurnSensitivity = 1.4,
  }) {
    const halfX = size.x / 2;
    const halfY = size.y / 2;
    const halfZ = size.z / 2;

    const y = position.y ?? this.floorY + halfY;

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, size.y, size.z),
      material,
    );

    mesh.name = name;
    mesh.position.set(position.x, y, position.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.skipWallMaterialUpdate = true;

    this.registerMesh(mesh);

    // Основной блок — скользкий для шара.
    // Это нужно, чтобы шар не карабкался по боковой стенке.
    const body = new CANNON.Body({
      mass,
      material: this.matBox,
      position: new CANNON.Vec3(position.x, y, position.z),
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.OBJECTS,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.SCENE |
        CONFIG.PHYSICS.GROUPS.OBJECTS |
        CONFIG.PHYSICS.GROUPS.TINY,
    });

    body.addShape(new CANNON.Box(new CANNON.Vec3(halfX, halfY, halfZ)));

    // Разрешаем естественное вращение по всем трём осям.
    // При обычном толчке блок должен в основном скользить и поворачиваться,
    // но при падении или сильном ударе он может наклониться и перевернуться.
    body.fixedRotation = false;
    body.angularFactor = new CANNON.Vec3(1, 1, 1);
    body.updateMassProperties();

    body.linearDamping = 0.55;
    body.angularDamping = 0.85;
    body.sleepSpeedLimit = 0.03;
    body.sleepTimeLimit = 0.8;

    this.addBody(body);
    this.attachCubeImpactSound(body, {
      objectMaterial: "plastic",
      pitchMultiplier: 0.95,
    });

    body.addEventListener("collide", (event) => {
      const otherBody = event.body;

      if (!otherBody) return;
      if (otherBody.mass <= 0) return;

      const offsetX = otherBody.position.x - body.position.x;
      const offsetZ = otherBody.position.z - body.position.z;

      const relVelX = otherBody.velocity.x - body.velocity.x;
      const relVelZ = otherBody.velocity.z - body.velocity.z;

      const torqueY = offsetX * relVelZ - offsetZ * relVelX;

      const turnStrength = 0.035 * impactTurnSensitivity;

      body.angularVelocity.y += torqueY * turnStrength;
    });

    if (!this.pushableObjects) {
      this.pushableObjects = [];
    }

    this.pushableObjects.push({
      mesh,
      body,
      slideResistance,
      impactTurnSensitivity,
      slideSound: true,
      soundMaterial: "plastic",
    });
    return { mesh, body };
  }

  buildRoom2PushableBlocks() {
    // Размер плитки берём из лифта:
    // 7.5 = 3 плитки, 10.0 = 4 плитки → 1 плитка = 2.5 единицы.
    const TILE = 2.5;

    const blockW = TILE * 2; // 5.0
    const blockD = TILE * 2; // 5.0

    const yellowMat = this.createPlasticBlockMaterial(
      null,
      plasticYellowNormalTex,
      plasticYellowRoughTex,
      0xf2c76b, // пастельный светло-жёлтый
    );

    const greenMat = this.createPlasticBlockMaterial(
      null,
      plasticGreenNormalTex,
      plasticGreenRoughTex,
      0x86c98a, // пастельный светло-зелёный
    );

    // Маленький блок: высота 1 плитка
    this.createPushableBlock({
      name: "Room2_PushableBlock_Yellow_1Tile",
      size: {
        x: blockW,
        y: TILE,
        z: blockD,
      },
      position: {
        x: -4.5,
        z: -10.0,
      },
      mass: 39,
      slideResistance: 7.5,
      material: yellowMat,
    });

    // Большой блок: высота 2 плитки
    this.createPushableBlock({
      name: "Room2_PushableBlock_Green_2Tiles",
      size: {
        x: blockW,
        y: TILE * 2,
        z: blockD,
      },
      position: {
        x: 4.5,
        z: -16.0,
      },
      mass: 55,
      slideResistance: 8.5,
      material: greenMat,
    });
  }

  syncPushableObjects(dt) {
    if (!this.pushableObjects || this.pushableObjects.length === 0) {
      if (audioManager?.updateBoxSlide) audioManager.updateBoxSlide(0);
      return;
    }
    let maxSlideSpeed = 0;
    let dominantSlideMaterial = "rubber";
    let dominantSlideBody = null;
    let activeSlidingObjects = 0;

    for (const obj of this.pushableObjects) {
      if (!obj || !obj.mesh || !obj.body) continue;
      // ==========================================
      // ВРЕМЕННЫЙ "РЕЗИНОВЫЙ" РЕЖИМ
      // ==========================================

      if (obj.rubberUntilSettled) {
        const body = obj.body;

        let touchingFloor = false;

        // Проверяем реальный физический контакт
        // именно с обычным полом.
        for (const contact of this.world.contacts) {
          const isOurBody = contact.bi === body || contact.bj === body;

          if (!isOurBody) continue;

          const otherBody = contact.bi === body ? contact.bj : contact.bi;

          if (
            otherBody &&
            otherBody.mass === 0 &&
            otherBody.material === this.matStandard
          ) {
            touchingFloor = true;
            break;
          }
        }

        const linearSpeed = Math.hypot(
          body.velocity.x,
          body.velocity.y,
          body.velocity.z,
        );

        const angularSpeed = Math.hypot(
          body.angularVelocity.x,
          body.angularVelocity.y,
          body.angularVelocity.z,
        );

        const isAlmostStill = linearSpeed < 0.28 && angularSpeed < 0.35;

        if (touchingFloor && isAlmostStill) {
          obj.settleTimer += dt;
        } else {
          obj.settleTimer = 0;
        }

        // Куб должен спокойно пролежать некоторое время,
        // а не просто на мгновение пройти через нулевую скорость.
        if (obj.settleTimer >= 0.45) {
          obj.rubberUntilSettled = false;

          body.material = this.matBox;

          body.linearDamping = 0.55;
          body.angularDamping = 0.42;

          body.wakeUp();

          console.log("[ROOM 1] Stage 4 cube settled.");
        }
      }

      // ==========================================
      // СОПРОТИВЛЕНИЕ СКОЛЬЖЕНИЮ БОЛЬШИХ БЛОКОВ
      // ==========================================
      //
      // Не используем большое ContactMaterial.friction,
      // потому что оно заставляло Cannon подбрасывать блок.
      //
      // Вместо этого гасим только горизонтальную скорость X/Z.
      // Вертикальную velocity.y вообще не трогаем.
      if (!obj.rubberUntilSettled && obj.slideResistance > 0 && dt > 0) {
        // Проверяем, стоит ли сверху на этом кубе тяжелый шар игрока
        let pressedFromTop = false;
        for (const contact of this.world.contacts) {
          const isBi = contact.bi === obj.body;
          const isBj = contact.bj === obj.body;
          if (!isBi && !isBj) continue;

          const other = isBi ? contact.bj : contact.bi;
          if (other && other.material === this.physicsManager.matHeavy) {
            // Нормаль от куба к шару смотрит вверх
            const ny = isBi ? contact.ni.y : -contact.ni.y;
            if (ny > 0.65) {
              pressedFromTop = true;
              break;
            }
          }
        }

        const vx = obj.body.velocity.x;
        const vz = obj.body.velocity.z;

        const horizontalSpeed = Math.hypot(vx, vz);

        if (horizontalSpeed > 0.0001) {
          const baseResistance = obj.slideResistance ?? 0;
          const frictionDeceleration = pressedFromTop
            ? baseResistance * 4.5
            : baseResistance;

          // Ниже этой скорости считаем, что тяжёлый блок
          // уже практически остановился.
          const stopSpeed = 0.05; // было 0.45

          if (horizontalSpeed <= stopSpeed) {
            obj.body.velocity.x = 0;
            obj.body.velocity.z = 0;
          } else {
            const newSpeed = Math.max(
              0,
              horizontalSpeed - frictionDeceleration * dt,
            );

            const scale = newSpeed / horizontalSpeed;

            obj.body.velocity.x *= scale;
            obj.body.velocity.z *= scale;
          }

          // Гасим опрокидывание на ровном полу, чтобы блок не прыгал на рёбрах,
          // но оставляем разворот (y) и падение с уступов (когда velocity.y != 0)

          if (
            !obj.disableEdgeSpinDamping &&
            Math.abs(obj.body.velocity.y) < 0.2
          ) {
            obj.body.angularVelocity.x *= 0.7;
            obj.body.angularVelocity.z *= 0.7;
          }
        }
      }

      obj.mesh.position.copy(obj.body.position);
      obj.mesh.quaternion.copy(obj.body.quaternion);

      // ==========================================
      // ЗВУК СКОЛЬЖЕНИЯ В ТОЧКАХ КОНТАКТА
      // ==========================================

      if (obj.slideSound && obj.body && !obj.rubberUntilSettled) {
        const body = obj.body;
        let objectMaxSlipSpeed = 0;
        for (const contact of this.world.contacts) {
          const isBi = contact.bi === body;
          const isBj = contact.bj === body;

          if (!isBi && !isBj) continue;

          const other = isBi ? contact.bj : contact.bi;

          // Озвучиваем контакт с неподвижным окружением:
          // полом, стенами и бордюром.
          if (!other || other.mass !== 0) continue;

          // Радиус-вектор точки контакта от центра куба.
          const r = isBi ? contact.ri : contact.rj;

          // Скорость точки контакта с учётом вращения.
          const wx = body.angularVelocity.x;
          const wy = body.angularVelocity.y;
          const wz = body.angularVelocity.z;

          const vx = body.velocity.x + wy * r.z - wz * r.y;
          const vy = body.velocity.y + wz * r.x - wx * r.z;
          const vz = body.velocity.z + wx * r.y - wy * r.x;

          // Нормаль контакта.
          const nx = contact.ni.x;
          const ny = contact.ni.y;
          const nz = contact.ni.z;

          // Убираем скорость, направленную
          // перпендикулярно поверхности.
          const normalSpeed = vx * nx + vy * ny + vz * nz;

          const tangentX = vx - normalSpeed * nx;
          const tangentY = vy - normalSpeed * ny;
          const tangentZ = vz - normalSpeed * nz;

          const slipSpeed = Math.hypot(tangentX, tangentY, tangentZ);

          objectMaxSlipSpeed = Math.max(objectMaxSlipSpeed, slipSpeed);

          if (slipSpeed > maxSlideSpeed) {
            maxSlideSpeed = slipSpeed;
            dominantSlideMaterial = obj.soundMaterial || "rubber";
            dominantSlideBody = body;
          }
        }

        // Даже самое лёгкое движение засчитываем
        if (objectMaxSlipSpeed > 0.02) {
          activeSlidingObjects++;
        }
      }
    }

    if (audioManager?.updateBoxSlide) {
      // Защита звука от кратковременной потери контакта.
      if (maxSlideSpeed > 0.02) {
        this._heldSlideSpeed = maxSlideSpeed;
        this._heldSlideMaterial = dominantSlideMaterial;
        this._heldSlideBody = dominantSlideBody;
        this._slideContactGraceTimer = 0.09;
      } else if (
        (this._slideContactGraceTimer || 0) > 0 &&
        this.pushableObjects.some((obj) => obj.body === this._heldSlideBody)
      ) {
        this._slideContactGraceTimer = Math.max(
          0,
          this._slideContactGraceTimer - dt,
        );

        maxSlideSpeed = this._heldSlideSpeed || 0;
        dominantSlideMaterial = this._heldSlideMaterial;
        dominantSlideBody = this._heldSlideBody;
      } else {
        this._heldSlideSpeed = 0;
        this._heldSlideMaterial = null;
        this._heldSlideBody = null;
        this._slideContactGraceTimer = 0;
      }

      const minSlipSpeed = 0.02;
      const effectiveSpeed = Math.max(0, maxSlideSpeed - minSlipSpeed);

      // Растягиваем шкалу: теперь интенсивность плавно растёт вплоть до скорости 12-14
      const intensity = 1 - Math.exp(-effectiveSpeed / 5.5);

      audioManager.updateBoxSlide(
        intensity,
        dominantSlideMaterial,
        dominantSlideBody,
      );
    }
  }

  // ==========================================
  // ROOM 1 — ЕДИНАЯ СЕТКА ДЕКОРАТИВНЫХ ШВОВ
  // ==========================================

  buildRoom1WallSeams(openings = []) {
    const floorY = this.floorY;
    const ceilingY = this.ceilingY;

    const seamMaterial = new THREE.MeshStandardMaterial({
      color: 0x899196,
      roughness: 0.65,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });

    const seamWidth = 0.045;

    // Создаём вертикальный отрезок шва.
    const addSeam = (wall, along, bottomY, topY) => {
      const height = topY - bottomY;

      if (height <= 0.01) return;

      const seam = new THREE.Mesh(
        new THREE.PlaneGeometry(seamWidth, height),
        seamMaterial,
      );

      const centerY = (bottomY + topY) / 2;

      switch (wall) {
        case "left":
          seam.position.set(-14.975, centerY, along);
          seam.rotation.y = Math.PI / 2;
          break;

        case "right":
          seam.position.set(14.975, centerY, along);
          seam.rotation.y = -Math.PI / 2;
          break;

        case "back":
          seam.position.set(along, centerY, 44.975);
          seam.rotation.y = Math.PI;
          break;

        case "front":
          seam.position.set(along, centerY, 15.025);
          break;
      }

      seam.name = "Room1_WallSeam";
      seam.castShadow = false;
      seam.receiveShadow = false;
      seam.userData.skipWallMaterialUpdate = true;

      this.registerMesh(seam);
    };

    // Четыре стены с одинаковым шагом сетки.
    const walls = [
      { name: "left", from: 15, to: 45 },
      { name: "right", from: 15, to: 45 },
      { name: "back", from: -15, to: 15 },
      { name: "front", from: -15, to: 15 },
    ];

    for (const wall of walls) {
      // Не создаём швы на углах —
      // угловые стыки добавим отдельно.
      for (let along = wall.from + 5; along < wall.to; along += 5) {
        // Сначала линия занимает всю высоту стены.
        let segments = [[floorY, ceilingY]];

        // Вырезаем из линии участки проёмов.
        for (const opening of openings) {
          if (opening.wall !== wall.name) continue;

          const minAlong = opening.along - opening.width / 2;

          const maxAlong = opening.along + opening.width / 2;

          if (
            along + seamWidth / 2 <= minAlong ||
            along - seamWidth / 2 >= maxAlong
          ) {
            continue;
          }

          const nextSegments = [];

          for (const [bottom, top] of segments) {
            // Часть ниже проёма.
            if (bottom < opening.bottomY) {
              nextSegments.push([bottom, Math.min(top, opening.bottomY)]);
            }

            // Часть выше проёма.
            if (top > opening.topY) {
              nextSegments.push([Math.max(bottom, opening.topY), top]);
            }
          }

          segments = nextSegments;
        }

        // Создаём только оставшиеся отрезки.
        for (const [bottom, top] of segments) {
          addSeam(wall.name, along, bottom, top);
        }
      }
    }

    // ==========================================
    // ROOM 1 — УГЛОВЫЕ ШВЫ
    // ПЛОСКИЕ, КАК ОБЫЧНЫЕ ШВЫ СТЕН
    // ==========================================

    const cornerInset = 0.045;

    const cornerSeams = [
      { x: -15 + cornerInset, z: 15.025, rotation: 0 },
      { x: 15 - cornerInset, z: 15.025, rotation: 0 },

      { x: -15 + cornerInset, z: 44.975, rotation: Math.PI },
      { x: 15 - cornerInset, z: 44.975, rotation: Math.PI },
    ];

    for (const corner of cornerSeams) {
      const seam = new THREE.Mesh(
        new THREE.PlaneGeometry(seamWidth, ceilingY - floorY),
        seamMaterial,
      );

      seam.position.set(corner.x, (floorY + ceilingY) / 2, corner.z);

      seam.rotation.y = corner.rotation;

      seam.name = "Room1_CornerSeam";

      seam.castShadow = false;
      seam.receiveShadow = false;
      seam.userData.skipWallMaterialUpdate = true;

      this.registerMesh(seam);
    }
  }

  // --- ЭТАПЫ СТРОИТЕЛЬСТВА ---

  getRoom1Stage3ShelvesConfig() {
    return [
      {
        id: "left_0",
        wall: "left",
        along: 27.0,
        topY: this.floorY + 2.0,
        shelfWidth: 5.0,
        shelfDepth: 3.8,
        nicheWidth: 5.4,
        nicheHeight: 3.8,
        role: "route",
      },
      {
        id: "left_1",
        wall: "left",
        along: 32.5,
        topY: this.floorY + 4.0,
        shelfWidth: 5.0,
        shelfDepth: 3.8,
        nicheWidth: 5.4,
        nicheHeight: 3.8,
        role: "route",
      },
      {
        id: "left_2",
        wall: "left",
        along: 38.5,
        topY: this.floorY + 6.0,
        shelfWidth: 5.0,
        shelfDepth: 3.8,
        nicheWidth: 5.4,
        nicheHeight: 3.8,
        role: "route",
      },
      {
        id: "back_3",
        wall: "back",
        along: -12.5,
        topY: this.floorY + 8.0,
        shelfWidth: 5.0,
        shelfDepth: 3.8,
        nicheWidth: 5.0, // Ровно до угла x = -15, чтобы ниша не вылезала за стену
        nicheHeight: 3.8,
        role: "route",
      },
      {
        id: "back_finish",
        wall: "back",
        along: -6.0,
        topY: this.floorY + 10.5,
        shelfWidth: 5.5,
        shelfDepth: 4.0,
        nicheWidth: 5.9,
        nicheHeight: 3.8,
        role: "finish",
      },
    ];
  }

  buildRoom1WallWithOpenings(wall, openings = []) {
    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    const wallStyle = {
      color: 0xe4e7e9,
      roughness: 0.48,
      metalness: 0.06,
    };

    const startAlong = wall === "left" ? 15.0 : -15.0;
    const endAlong = wall === "left" ? 45.0 : 15.0;

    const cameraBlockerMat = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      colorWrite: false,
      depthWrite: false,
    });

    const placeCameraBlocker = (width, height, alongCenter, centerY) => {
      if (width <= 0.01 || height <= 0.01) return;

      const blocker = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        cameraBlockerMat,
      );

      if (wall === "left") {
        blocker.position.set(-15, centerY, alongCenter);
        blocker.rotation.set(0, Math.PI / 2, 0);
      } else {
        blocker.position.set(alongCenter, centerY, 45);
        blocker.rotation.set(0, Math.PI, 0);
      }

      blocker.userData.skipWallMaterialUpdate = true;
      this.registerMesh(blocker);

      if (this.sceneManager && Array.isArray(this.sceneManager.walls)) {
        this.sceneManager.walls.push({
          mesh: blocker,
          skipMaterialUpdate: true,
        });
      }
    };

    const placeSegment = (width, height, alongCenter, centerY) => {
      if (width <= 0.01 || height <= 0.01) return;

      const pos =
        wall === "left"
          ? new THREE.Vector3(-15, centerY, alongCenter)
          : new THREE.Vector3(alongCenter, centerY, 45);

      const rot =
        wall === "left"
          ? new THREE.Vector3(0, Math.PI / 2, 0)
          : new THREE.Vector3(0, Math.PI, 0);

      this.addPlainSurface(width, height, pos, rot, wallStyle);
    };

    const sorted = [...openings].sort((a, b) => a.along - b.along);
    let cursor = startAlong;

    for (const op of sorted) {
      const minA = op.along - op.width / 2;
      const maxA = op.along + op.width / 2;

      // Сплошной участок стены до проёма
      if (minA > cursor) {
        placeSegment(minA - cursor, wallH, (cursor + minA) / 2, wallCenterY);
      }

      // Участок под проёмом
      const bottomH = op.bottomY - this.floorY;
      if (bottomH > 0.01) {
        placeSegment(op.width, bottomH, op.along, this.floorY + bottomH / 2);
      }

      // Участок над проёмом
      const topH = this.ceilingY - op.topY;
      if (topH > 0.01) {
        placeSegment(op.width, topH, op.along, op.topY + topH / 2);
      }

      // Невидимая плоскость в проёме ниши, чтобы камера не проваливалась за стену
      const openingH = op.topY - op.bottomY;
      placeCameraBlocker(
        op.width,
        openingH,
        op.along,
        (op.bottomY + op.topY) / 2,
      );

      cursor = Math.max(cursor, maxA);
    }

    // Остаток стены после последнего проёма
    if (endAlong > cursor) {
      placeSegment(
        endAlong - cursor,
        wallH,
        (cursor + endAlong) / 2,
        wallCenterY,
      );
    }
  }

  // ==========================================
// ВЕНТИЛЯЦИОННАЯ ПАНЕЛЬ
// ==========================================

createVentilationPanel({
  x,
  y,
  z,
  width = 4.0,
  height = 2.0,
  rotationY = 0
}) {
const material = new THREE.MeshStandardMaterial({
  map: ventilationGridTex,
  color: 0xffffff,
  roughness: 0.65,
  metalness: 0.1
});

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    material
  );

  mesh.name = "VentilationPanel";

  mesh.position.set(x, y, z);
  mesh.rotation.y = rotationY;

  mesh.userData.skipWallMaterialUpdate = true;

this.registerMesh(mesh);

// Регистрируем источник пространственного звука.
this.ventilationPanels.push(mesh);

return mesh;
}

  buildRoom1VisualWalls() {
    const roomW = 30;
    const roomD = 30;
    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    const elW = 7.5; // Лифт: ширина 3 плитки
    const elH = 10.0; // Лифт: высота 4 плитки

    // ==========================================
    // ПОЛ И ПОТОЛОК
    // ==========================================

    this.createRoom1Floor(roomW, roomD);

    this.addTiledWall(
      roomW,
      roomD,
      new THREE.Vector3(0, this.ceilingY, 30),
      new THREE.Vector3(Math.PI / 2, 0, 0),
    );

    const shelvesCfg = this.getRoom1Stage3ShelvesConfig();

    const shelfOpenings = shelvesCfg.map((cfg) => {
      const centerY = cfg.topY + cfg.nicheHeight / 2 - 0.8;
      return {
        wall: cfg.wall,
        along: cfg.along,
        width: cfg.nicheWidth,
        bottomY: centerY - cfg.nicheHeight / 2,
        topY: centerY + cfg.nicheHeight / 2,
      };
    });

    // Левая и задняя стены с автоматическими проёмами под все 5 ниш
    this.buildRoom1WallWithOpenings(
      "left",
      shelfOpenings.filter((o) => o.wall === "left"),
    );
    this.buildRoom1WallWithOpenings(
      "back",
      shelfOpenings.filter((o) => o.wall === "back"),
    );

    // Правая стена
    this.addPanelWall(
      roomD,
      wallH,
      new THREE.Vector3(15, wallCenterY, 30),
      new THREE.Vector3(0, -Math.PI / 2, 0),
    );

// Вентиляционная панель Room 1.

this.createVentilationPanel({
  x: 14.95,
  y: this.ceilingY - 2.5,
  z: 17.5,

  width: 4.0,
  height: 2.0,

  rotationY: -Math.PI / 2
});

    this.addPanelWallWithElevatorOpening({
      wallWidth: roomW,
      wallHeight: wallH,
      wallZ: 15,
      rotationY: 0,
      openingWidth: elW,
      openingHeight: elH,
      reverseGrid: false,
    });

    // Общая сетка швов с учётом всех 5 ниш и проёма лифта
    this.buildRoom1WallSeams([
      ...shelfOpenings,
      {
        wall: "front",
        along: 0,
        width: elW,
        bottomY: this.floorY,
        topY: this.floorY + elH,
      },
    ]);

    // Финишный лифт сектора 1
    this.room1ExitElevator = this.createRoomElevator({
      id: "room1_exit",
      name: "Room1ExitElevator",
      wall: "front",
      x: 0,
      z: 15,
      levelNumber: 1,
      elevatorRole: "exit",
    });

    // Создаём все 5 стеклянных ниш с подсветкой и кронштейнами
    for (const cfg of shelvesCfg) {
      this.createRoom1ShelfWallModule({
        id: cfg.id,
        wall: cfg.wall,
        along: cfg.along,
        topY: cfg.topY,
        width: cfg.nicheWidth,
        height: cfg.nicheHeight,
        shelfDepth: cfg.shelfDepth,
      });
    }

    // Создаём сами полки в задвинутом состоянии, чтобы их сразу было видно в нишах
    this.buildRoom1Stage3Shelves();

    // Начальное состояние обучающей комнаты
    this.buildRoom1TutorialStep(1);
  }

  createRoom1ShelfWallModule({
    id = null,
    wall,
    along,
    topY,

    width = 5.4,
    height = 3.8,
    shelfDepth = 3.8,
  }) {
    const root = new THREE.Group();

    root.name = "Room1_ShelfWallModule_Test";

    // ==========================================
    // ЧИСТАЯ БАЗОВАЯ НИША
    // ==========================================

    const recessDepth = 2.0;

    // Цвет почти как у стен Room 1.
    const backMaterial = new THREE.MeshStandardMaterial({
      color: 0xe4e7e9,
      roughness: 0.48,
      metalness: 0.06,
    });

    // Боковины чуть темнее,
    // чтобы глубина хорошо читалась.
    const sideMaterial = new THREE.MeshStandardMaterial({
      color: 0xd6dadd,
      roughness: 0.52,
      metalness: 0.06,
    });

    // ==========================================
    // ЗАДНЯЯ СТЕНКА НИШИ
    // ==========================================

    const recessBack = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      backMaterial,
    );

    recessBack.position.z = -recessDepth;

    root.add(recessBack);

    // ==========================================
    // ВНУТРЕННИЕ СТЕНКИ НИШИ
    // ==========================================

    const sideThickness = 0.08;

    const recessTop = new THREE.Mesh(
      new THREE.BoxGeometry(width, sideThickness, recessDepth),
      sideMaterial,
    );

    const recessBottom = recessTop.clone();

    const recessLeft = new THREE.Mesh(
      new THREE.BoxGeometry(sideThickness, height, recessDepth),
      sideMaterial,
    );

    const recessRight = recessLeft.clone();

    recessTop.position.set(0, height / 2 - sideThickness / 2, -recessDepth / 2);

    recessBottom.position.set(
      0,
      -height / 2 + sideThickness / 2,
      -recessDepth / 2,
    );

    recessLeft.position.set(
      -width / 2 + sideThickness / 2,
      0,
      -recessDepth / 2,
    );

    recessRight.position.set(
      width / 2 - sideThickness / 2,
      0,
      -recessDepth / 2,
    );

    root.add(recessTop, recessBottom, recessLeft, recessRight);

    // ==========================================
    // ВНУТРЕННЯЯ ДЕКОРАТИВНАЯ ПОДСВЕТКА НИШИ
    // БЕЗ ДОПОЛНИТЕЛЬНЫХ ИСТОЧНИКОВ СВЕТА
    // ==========================================

    const lightStripMaterial = new THREE.MeshStandardMaterial({
      color: 0xf7fbff,
      emissive: 0xf7fbff,
      emissiveIntensity: 1.0,
      roughness: 0.28,
      metalness: 0.0,
      toneMapped: false,
    });

    // Размеры тонких вертикальных световых полос.
    const stripWidth = 0.045;
    const stripHeight = height - 0.82;
    const stripDepth = 0.03;

    // Полосы ставим чуть внутри проёма,
    // чтобы они не сливались с рамкой.
    const stripInsetX = width / 2 - 0.3;
    const stripY = 0.02;
    const stripZ = -0.1;

    const leftLightStrip = new THREE.Mesh(
      new THREE.BoxGeometry(stripWidth, stripHeight, stripDepth),
      lightStripMaterial,
    );

    leftLightStrip.position.set(-stripInsetX, stripY, stripZ);

    leftLightStrip.name = "Room1_ShelfModule_LeftLightStrip";

    const rightLightStrip = leftLightStrip.clone();

    rightLightStrip.position.set(stripInsetX, stripY, stripZ);

    rightLightStrip.name = "Room1_ShelfModule_RightLightStrip";

    // Верхняя горизонтальная полоса
    const topLightStrip = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.82, 0.045, 0.03),
      lightStripMaterial,
    );

    topLightStrip.position.set(0, height / 2 - 0.3, stripZ);

    topLightStrip.name = "Room1_ShelfModule_TopLightStrip";

    root.add(leftLightStrip, rightLightStrip, topLightStrip);

    // ==========================================
    // МЯГКАЯ ЗЕЛЁНАЯ ПОДСВЕТКА НИШИ
    // РЕАЛЬНЫЕ ИСТОЧНИКИ СВЕТА, НО БЕЗ ТЕНЕЙ
    // ==========================================

    const nicheGlowColor = 0x98ffb8;

    // Левый источник
    const leftNicheLight = new THREE.PointLight(
      nicheGlowColor,
      0.38,
      4.6,
      1.15,
    );

    leftNicheLight.position.set(
      -width / 2 + 0.52,
      0.2,
      -recessDepth / 2 + 0.18,
    );

    leftNicheLight.castShadow = false;
    leftNicheLight.name = "Room1_ShelfModule_LeftNicheLight";

    // Правый источник
    const rightNicheLight = new THREE.PointLight(
      nicheGlowColor,
      0.38,
      4.6,
      1.15,
    );

    rightNicheLight.position.set(
      width / 2 - 0.52,
      0.2,
      -recessDepth / 2 + 0.18,
    );

    rightNicheLight.castShadow = false;
    rightNicheLight.name = "Room1_ShelfModule_RightNicheLight";

    root.add(leftNicheLight, rightNicheLight);

    // ==========================================
    // ТОНКАЯ ТЁМНАЯ ОКАНТОВКА НА ФАСАДЕ
    // ==========================================

    const trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x343b3f,
      roughness: 0.42,
      metalness: 0.22,
      side: THREE.DoubleSide,
    });

    // Рамка немного меньше самого проёма.
    const trimInset = 0.12;

    // Очень тонкая линия, как на референсе.
    const trimThickness = 0.07;

    // Хорошо заметное скругление углов.
    const outerRadius = 0.3;

    const trimWidth = width - trimInset * 2;

    const trimHeight = height - trimInset * 2;

    const innerWidth = trimWidth - trimThickness * 2;

    const innerHeight = trimHeight - trimThickness * 2;

    const innerRadius = Math.max(0.04, outerRadius - trimThickness);

    // ------------------------------------------
    // ВНЕШНИЙ СКРУГЛЁННЫЙ КОНТУР
    // ------------------------------------------

    const trimShape = new THREE.Shape();

    const halfW = trimWidth / 2;
    const halfH = trimHeight / 2;

    trimShape.moveTo(-halfW + outerRadius, -halfH);

    trimShape.lineTo(halfW - outerRadius, -halfH);

    trimShape.quadraticCurveTo(halfW, -halfH, halfW, -halfH + outerRadius);

    trimShape.lineTo(halfW, halfH - outerRadius);

    trimShape.quadraticCurveTo(halfW, halfH, halfW - outerRadius, halfH);

    trimShape.lineTo(-halfW + outerRadius, halfH);

    trimShape.quadraticCurveTo(-halfW, halfH, -halfW, halfH - outerRadius);

    trimShape.lineTo(-halfW, -halfH + outerRadius);

    trimShape.quadraticCurveTo(-halfW, -halfH, -halfW + outerRadius, -halfH);

    // ------------------------------------------
    // ВНУТРЕННЕЕ СКРУГЛЁННОЕ ОТВЕРСТИЕ
    // ------------------------------------------

    const trimHole = new THREE.Path();

    const innerHalfW = innerWidth / 2;

    const innerHalfH = innerHeight / 2;

    // Для отверстия идём в обратную сторону.
    trimHole.moveTo(-innerHalfW + innerRadius, -innerHalfH);

    trimHole.quadraticCurveTo(
      -innerHalfW,
      -innerHalfH,
      -innerHalfW,
      -innerHalfH + innerRadius,
    );

    trimHole.lineTo(-innerHalfW, innerHalfH - innerRadius);

    trimHole.quadraticCurveTo(
      -innerHalfW,
      innerHalfH,
      -innerHalfW + innerRadius,
      innerHalfH,
    );

    trimHole.lineTo(innerHalfW - innerRadius, innerHalfH);

    trimHole.quadraticCurveTo(
      innerHalfW,
      innerHalfH,
      innerHalfW,
      innerHalfH - innerRadius,
    );

    trimHole.lineTo(innerHalfW, -innerHalfH + innerRadius);

    trimHole.quadraticCurveTo(
      innerHalfW,
      -innerHalfH,
      innerHalfW - innerRadius,
      -innerHalfH,
    );

    trimHole.lineTo(-innerHalfW + innerRadius, -innerHalfH);

    trimShape.holes.push(trimHole);

    const trimGeometry = new THREE.ShapeGeometry(trimShape, 12);

    const trim = new THREE.Mesh(trimGeometry, trimMaterial);

    // КЛЮЧЕВОЙ МОМЕНТ:
    // рамка находится ПЕРЕД нишей,
    // а не внутри неё.
    trim.position.z = 0.035;

    trim.name = "Room1_ShelfModule_DarkTrim";

    root.add(trim);

    // ==========================================
    // БОКОВЫЕ ДЕРЖАТЕЛИ / НАПРАВЛЯЮЩИЕ ПОЛКИ
    // ==========================================

    const holderBaseMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xc7cfd4,
      roughness: 0.18,
      metalness: 0.62,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
    });

    const holderRailMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xe3e8eb,
      roughness: 0.1,
      metalness: 0.72,
      clearcoat: 0.75,
      clearcoatRoughness: 0.12,
    });

    // Держатели располагаются ближе
    // к нижней части ниши.
    const holderY = -height / 2 + 0.78;

    // Почти у боковых стенок.
    const holderX = width / 2 - 0.42;

    // ------------------------------------------
    // ОДИН ДЕРЖАТЕЛЬ
    // ------------------------------------------

    const createHolder = (side) => {
      const holder = new THREE.Group();

      // Вертикальное крепление
      // на задней стенке ниши.
      const mount = new THREE.Mesh(
        new RoundedBoxGeometry(0.46, 0.9, 0.28, 4, 0.05),
        holderBaseMaterial,
      );

      mount.position.set(0, 0.06, -recessDepth + 0.14);

      // Продольная направляющая,
      // которая идёт от задней стенки
      // в сторону полки.
      const railDepth = 1.35;

      const rail = new THREE.Mesh(
        new RoundedBoxGeometry(0.44, 0.3, railDepth, 4, 0.05),
        holderRailMaterial,
      );

      rail.position.set(
        0,
        -0.12,

        -recessDepth + railDepth / 2 + 0.14,
      );

      // Небольшой передний упор.
      const frontStop = new THREE.Mesh(
        new RoundedBoxGeometry(0.46, 0.38, 0.28, 4, 0.05),
        holderBaseMaterial,
      );

      frontStop.position.set(-side * 0.04, -0.07, -0.66);

      holder.add(mount, rail, frontStop);

      holder.position.set(side * holderX, holderY, 0);

      return holder;
    };

    // Левая и правая стороны.
    const leftHolder = createHolder(-1);

    const rightHolder = createHolder(1);

    // ==========================================
    // ЕДИНЫЙ МЕХАНИЗМ КРОНШТЕЙНОВ
    // ==========================================

    const holderAssembly = new THREE.Group();

    holderAssembly.name = "Room1_ShelfHolderAssembly";

    holderAssembly.add(leftHolder, rightHolder);

    // Вся конструкция выдвинута
    // в сторону полки.
    holderAssembly.position.z = 0.55;

    root.add(holderAssembly);

    // Сохраняем ссылку на подвижную
    // конструкцию кронштейнов.
    root.userData.holderAssembly = holderAssembly;

    // Запоминаем положение полностью
    // выдвинутого механизма.
    holderAssembly.userData.extendedZ = holderAssembly.position.z;

    // ==========================================
    // НАЧАЛЬНОЕ ПОЛОЖЕНИЕ МЕХАНИЗМА
    // ==========================================

    // Полный ход первой полки Stage 3:
    // глубина полки 3.8 + скрытый отступ 0.08.
    const holderHiddenTravel = shelfDepth + 0.08;

    // Сохраняем полностью выдвинутое положение,
    // но начинаем игру со спрятанным механизмом.
    holderAssembly.position.z =
      holderAssembly.userData.extendedZ - holderHiddenTravel;

    // ==========================================
    // ЗАДНЯЯ ПОПЕРЕЧНАЯ ПЕРЕКЛАДИНА
    // ==========================================

    const crossbar = new THREE.Mesh(
      new RoundedBoxGeometry(holderX * 2, 0.24, 0.52, 4, 0.05),
      holderRailMaterial,
    );

    crossbar.position.set(0, holderY - 0.12, -recessDepth + 0.3);

    crossbar.name = "Room1_ShelfModule_Crossbar";

    holderAssembly.add(crossbar);

    // ==========================================
    // РАЗМЕЩЕНИЕ НА СТЕНЕ
    // ==========================================

    if (wall === "left") {
      root.position.set(-14.89, topY + height / 2 - 0.8, along);
      root.rotation.y = Math.PI / 2;
    } else if (wall === "back") {
      root.position.set(along, topY + height / 2 - 0.8, 44.89);
      root.rotation.y = Math.PI;
    } else {
      console.warn(`[ROOM 1] Unsupported shelf module wall: ${wall}`);
      return null;
    }

    root.userData.skipWallMaterialUpdate = true;
    this.currentRoomGroup.add(root);

    if (id && this.room1Stage3Modules) {
      this.room1Stage3Modules.set(id, root);
    }

    return root;
  }

  ensureRoom1TutorialGroup() {
    if (
      this.room1TutorialGroup &&
      this.room1TutorialGroup.parent === this.currentRoomGroup
    ) {
      return this.room1TutorialGroup;
    }

    const group = new THREE.Group();
    group.name = "Room1Tutorial";

    this.currentRoomGroup.add(group);

    this.room1TutorialGroup = group;

    return group;
  }

  clearRoom1TutorialContent() {
    for (const route of this.room1TutorialPowerRoutes ?? []) {
      if (route.rim) route.rim.emissiveIntensity = 0;
    }
    this.room1TutorialPowerRoutes = null;
    this.setRoom1TutorialStage4TestPlatformProgress(0);

    const disk = this.room1TutorialPowerDisk;
    if (disk) {
      disk.lensMaterial.emissiveIntensity = 0;
      for (const { dash } of disk.dashes) {
        dash.material.color.setHex(0x48565f);
      }
    }
    // ------------------------------------------
    // Визуальные объекты
    // ------------------------------------------

    if (this.room1TutorialGroup) {
      while (this.room1TutorialGroup.children.length > 0) {
        const child = this.room1TutorialGroup.children[0];

        this.disposeObject3D(child);
        this.room1TutorialGroup.remove(child);
      }
    }

    // ------------------------------------------
    // Физика
    // ------------------------------------------

    if (Array.isArray(this.room1TutorialBodies)) {
      for (const body of this.room1TutorialBodies) {
        if (body && this.world.bodies.includes(body)) {
          this.world.removeBody(body);
        }
      }

      this.room1TutorialBodies.length = 0;
    }

    this.room1TutorialMarkers = [];
    this.room1TutorialPlatforms = [];

    if (Array.isArray(this.room1TutorialStage3Shelves)) {
      for (const shelf of this.room1TutorialStage3Shelves) {
        shelf.stage3Indicator?.color.setHex(0x48565f);
        shelf.marker = null;
        shelf.extended = false;
        this.setRoom1TutorialPlatformProgress(shelf, 0);
      }
    }

    for (const border of this.room1TutorialStage4Borders) {
      border.body.collisionFilterMask = -1;
      this.setRoom1TutorialPlatformProgress(border, 0);
    }
    this.room1TutorialStage4Zones = [];
    this.room1TutorialStage4Cubes = [];
    this.room1TutorialStage5Shelves = [];

    this.room1TutorialStage4TestPlatform = null;
    this.room1TutorialStage4TestCube = null;

    this.room1TutorialGoal = null;
  }

  createRoom1TutorialCartridge(isGoal = false) {
    const cartridge = new THREE.Group();

    const radius = 0.535;
    const heightScale = 1.25;
    const geometry = new THREE.OctahedronGeometry(radius);
    geometry.scale(0.65, heightScale, 0.65);
    geometry.translate(0, radius * (heightScale - 1), 0);

    const crystal = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: this.getElevatorStyle().doorColor,
        metalness: 0.28,
        roughness: 0.52,
        flatShading: true,
        transparent: true,
        opacity: 0.8,
      }),
    );

    const edgeGeometry = new THREE.EdgesGeometry(geometry);
    const points = edgeGeometry.getAttribute("position");

    const edges = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.014, 0.014, 1, 6),
      new THREE.MeshStandardMaterial({
        color: isGoal ? 0xd1ffdc : 0xbfefff,
        emissive: isGoal ? 0x58e88b : 0x79dcff,
        emissiveIntensity: 0.45,
      }),
      points.count / 2,
    );

    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const segment = new THREE.Object3D();

    for (let i = 0; i < points.count; i += 2) {
      start.fromBufferAttribute(points, i);
      end.fromBufferAttribute(points, i + 1);
      direction.subVectors(end, start);

      segment.position.copy(start).lerp(end, 0.5);
      segment.scale.set(1, direction.length() + 0.01, 1);
      segment.quaternion.setFromUnitVectors(up, direction.normalize());
      segment.updateMatrix();

      edges.setMatrixAt(i / 2, segment.matrix);
    }

    edges.instanceMatrix.needsUpdate = true;
    edgeGeometry.dispose();

    cartridge.add(crystal, edges);
    return cartridge;
  }

  // ==========================================
  // СКРЫТЫЕ ПУНКТИРНЫЕ РЁБРА КРИСТАЛЛА
  // ==========================================

  createOccludedCrystalEdges(marker) {
    const crystal = marker.children[0];

    if (!crystal?.geometry) return null;

    const edgeGeometry = new THREE.EdgesGeometry(crystal.geometry);

    const points = edgeGeometry.getAttribute("position");

    // ========================================
    // НАСТРОЙКИ ПУНКТИРА
    // ========================================

    const dashLength = 0.075;
    const gapLength = 0.045;
    const thickness = 0.012;

    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    const direction = new THREE.Vector3();

    const up = new THREE.Vector3(0, 1, 0);
    const segment = new THREE.Object3D();

    const matrices = [];

    // Разделяем каждое ребро
    // на отдельные короткие штрихи.

    for (let i = 0; i < points.count; i += 2) {
      start.fromBufferAttribute(points, i);
      end.fromBufferAttribute(points, i + 1);

      direction.subVectors(end, start);

      const length = direction.length();

      direction.normalize();

      for (let offset = 0; offset < length; offset += dashLength + gapLength) {
        const currentLength = Math.min(dashLength, length - offset);

        segment.position
          .copy(start)
          .addScaledVector(direction, offset + currentLength / 2);

        segment.scale.set(1, currentLength, 1);

        segment.quaternion.setFromUnitVectors(up, direction);

        segment.updateMatrix();

        matrices.push(segment.matrix.clone());
      }
    }

    edgeGeometry.dispose();

    // ========================================
    // МАТЕРИАЛ СКРЫТЫХ РЁБЕР
    // ========================================

    const material = new THREE.MeshBasicMaterial({
      color: 0xffdf85,

      transparent: true,
      opacity: 0.65,

      depthTest: true,
      depthWrite: false,

      depthFunc: THREE.GreaterDepth,

      toneMapped: false,
    });

    const dashedEdges = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(thickness, thickness, 1, 6),

      material,

      matrices.length,
    );

    matrices.forEach((matrix, index) => {
      dashedEdges.setMatrixAt(index, matrix);
    });

    dashedEdges.instanceMatrix.needsUpdate = true;

    dashedEdges.name = "OccludedCrystalEdges";

    dashedEdges.renderOrder = 10;
    dashedEdges.visible = false;

    dashedEdges.userData.skipWallMaterialUpdate = true;

    marker.add(dashedEdges);

    return dashedEdges;
  }

   createRoomMarker({
    parent = this.currentRoomGroup,
    x,
    z,
    surfaceY = this.floorY,
    type = "collect",
    powerHalo = false,
    cartridge = false,
  }) {
    const isGoal = type === "goal";
    const radius = isGoal ? 1.8 : 1.35;
    const playerRadius = CONFIG.PLAYER.RADIUS || 1.5;
    let marker;

    if (powerHalo) {
      marker = new THREE.Group();
      const height = (CONFIG.PLAYER.RADIUS || 1.5) * 2;

      const flame = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.78, height, 64, 16, true),
        new THREE.ShaderMaterial({
          uniforms: {
            time: { value: 0 },
          },
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          vertexShader: `
            uniform float time;
            varying vec2 flameUv;

            void main() {
              flameUv = uv;
              float angle = uv.x * 6.2831853;
              float rise = uv.y;
              float wobble =
                sin(angle * 5.0 + time * 2.0 - rise * 7.0) * 0.09 +
                sin(angle * 9.0 - time * 1.4 - rise * 11.0) * 0.045;

              vec3 point = position;
              point.xz *= 1.0 + wobble * rise;
              gl_Position = projectionMatrix * modelViewMatrix *
                vec4(point, 1.0);
            }
          `,
          fragmentShader: `
            uniform float time;
            varying vec2 flameUv;

            void main() {
              float angle = flameUv.x * 6.2831853;
              float rise = flameUv.y;

              float tongueHeight = 0.63
                + sin(angle * 5.0 + time * 1.9) * 0.15
                + sin(angle * 9.0 - time * 1.3) * 0.10;

              float upperFade =
                1.0 - smoothstep(tongueHeight - 0.3, tongueHeight, rise);
              float upwardMotion =
                0.65 + 0.35 * sin(rise * 16.0 - time * 5.0 + sin(angle * 4.0));
              float base = 1.0 - smoothstep(0.0, 0.22, rise);
              float opacity = upperFade *
                (0.16 * upwardMotion + 0.19 * base);

              vec3 color = mix(
                vec3(0.16, 0.57, 1.0),
                vec3(0.60, 0.91, 1.0),
                base
              );
              gl_FragColor = vec4(color, opacity);
            }
          `,
        }),
      );

      flame.position.y = height / 2;
      marker.add(flame);
      marker.userData.powerHaloTime = flame.material.uniforms.time;
      marker.position.set(x, surfaceY + 0.03, z);
    } else if (cartridge) {
      marker = this.createRoom1TutorialCartridge(isGoal);
      const cartridgeScale = 1.9;
      marker.scale.setScalar(cartridgeScale);

      const baseY =
        surfaceY + playerRadius * 0.68 + 0.535 * (cartridgeScale - 1) + 0.25;
      marker.position.set(x, baseY, z);
      marker.userData.hover = { baseY, time: 0 };
    } else {
      marker = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 48),
        new THREE.MeshStandardMaterial({
          color: isGoal ? 0x58e88b : 0x67e8ff,
          emissive: isGoal ? 0x16a84f : 0x1da7c9,
          emissiveIntensity: isGoal ? 1.1 : 0.9,
          transparent: true,
          opacity: 0.88,
          roughness: 0.45,
          metalness: 0.05,
          depthWrite: false,
        }),
      );
      marker.position.set(x, surfaceY + 0.03, z);
      marker.rotation.x = -Math.PI / 2;
      marker.renderOrder = 2;
    }

    marker.name = isGoal ? "Room1_TutorialGoal" : "Room1_TutorialCollect";
    marker.userData.type = type;
    marker.userData.radius = radius;
    marker.userData.triggerY = surfaceY + playerRadius;
    marker.userData.active = true;
    marker.userData.collected = false;
    marker.userData.skipWallMaterialUpdate = true;

     parent.add(marker);
    return marker;
  }

  createRoom1TutorialMarker(options) {
    return this.createRoomMarker({
      ...options,
      parent: this.ensureRoom1TutorialGroup(),
    });
  }
  ensureRoom1TutorialPowerDisk(corners) {
    if (this.room1TutorialPowerDisk) return;

    const disk = new THREE.Group();
    disk.position.set(0, this.floorY, 30);
    this.currentRoomGroup.add(disk);

    const addDiskLayer = (radius, topY, color, metalness) => {
      const layer = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, 0.18, 64),
        new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.45 }),
      );
      layer.position.y = topY - 0.09;
      disk.add(layer);
    };

    addDiskLayer(2.07, 0.035, 0x343c42, 0.25);
    addDiskLayer(1.98, 0.045, 0xd6dbe0, 0.45);
    addDiskLayer(0.58, 0.05, 0x505960, 0.25);
    const bevel = new THREE.Mesh(
      new THREE.TorusGeometry(1.99, 0.035, 8, 64),
      new THREE.MeshStandardMaterial({
        color: 0x899aa5,
        metalness: 0.55,
        roughness: 0.32,
      }),
    );
    bevel.rotation.x = -Math.PI / 2;
    bevel.position.y = 0.045;
    disk.add(bevel);

    const glowRows = 32;
    const glowPixels = new Uint8Array(glowRows * 4);

    for (let row = 0; row < glowRows; row++) {
      const height = row / (glowRows - 1);
      const value = Math.round(255 * (0.16 + 0.84 * height));
      glowPixels.set([value, value, value, 255], row * 4);
    }

    const buttonGlowMap = new THREE.DataTexture(
      glowPixels,
      1,
      glowRows,
      THREE.RGBAFormat,
    );
    buttonGlowMap.minFilter = THREE.LinearFilter;
    buttonGlowMap.magFilter = THREE.LinearFilter;
    buttonGlowMap.needsUpdate = true;

    const lensMaterial = new THREE.MeshStandardMaterial({
      color: 0x26343e,
      roughness: 0.16,
      metalness: 0.2,
      emissive: 0x56beff,
      emissiveMap: buttonGlowMap,
      emissiveIntensity: 0,
    });
    lensMaterial.addEventListener("dispose", () => buttonGlowMap.dispose());

    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(0.58, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      lensMaterial,
    );
    lens.scale.y = 0.24;
    lens.position.y = 0.05;
    disk.add(lens);

    const dashes = corners.map(({ x, z }) => {
      const direction = new THREE.Vector2(
        x - disk.position.x,
        z - disk.position.z,
      ).normalize();

      const dash = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.014, 0.55),
        new THREE.MeshBasicMaterial({ color: 0x48565f }),
      );
      dash.position.set(direction.x * 1.4, 0.054, direction.y * 1.4);
      dash.rotation.y = Math.atan2(direction.x, direction.y);

      const slot = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.012, 0.65),
        new THREE.MeshStandardMaterial({ color: 0x29343d, roughness: 0.6 }),
      );
      slot.position.copy(dash.position);
      slot.position.y = 0.049;
      slot.rotation.y = dash.rotation.y;
      const light = new THREE.PointLight(0xffffff, 0, 0.9, 2);
      light.position.copy(dash.position);
      light.position.y += 0.204;
      light.castShadow = false;

      disk.add(slot, dash, light);
      return { x, z, dash, light };
    });

    this.room1TutorialPowerDisk = {
      mesh: disk,
      lensMaterial: lens.material,
      dashes,
    };
  }

  createRoom1TutorialPowerDisk(step) {
    const { mesh: disk, lensMaterial, dashes } = this.room1TutorialPowerDisk;
    const goal = this.createRoom1TutorialMarker({
      x: disk.position.x,
      z: disk.position.z,
      surfaceY: this.floorY,
      type: "goal",
      powerHalo: true,
    });
    goal.visible = false;
    goal.userData.active = false;
    goal.userData.powerLensMaterial = lensMaterial;
    this.room1TutorialGoal = goal;

    const floorLights = new THREE.Group();
    floorLights.position.copy(disk.position);
    this.ensureRoom1TutorialGroup().add(floorLights);

    const off = new THREE.Color(0x48565f);
    const on = new THREE.Color(0x9de8ff);
    this.room1TutorialPowerRoutes = this.room1TutorialMarkers.map(
      (marker, index) => {
        const { x, z } = marker.position;
        const { dash } = dashes.find((item) => item.x === x && item.z === z);
        const delta = new THREE.Vector2(
          x - disk.position.x,
          z - disk.position.z,
        );
        const distance = delta.length();
        const direction = delta.normalize();

        const pad =
          step === 2
            ? this.room1TutorialPlatforms[index].mesh
            : this.currentRoomGroup.children.find(
                (child) =>
                  child.userData.isRoom1FloorInset &&
                  child.position.x === x &&
                  child.position.z === z,
              );
        const rim = pad?.userData.stage4RimMaterial;

        const nearPad =
          distance -
          2.25 / Math.max(Math.abs(direction.x), Math.abs(direction.y)) -
          0.22;
        const nearDisk = 2.24;
        const count = Math.max(1, Math.floor((nearPad - nearDisk) / 0.26) + 1);
        const dots = new THREE.InstancedMesh(
          new THREE.SphereGeometry(
            0.065,
            12,
            6,
            0,
            Math.PI * 2,
            0,
            Math.PI / 2,
          ).scale(1, 0.28, 1),
          new THREE.MeshBasicMaterial(),
          count,
        );

        const haloGeometry = new THREE.PlaneGeometry(0.48, 0.48);
        haloGeometry.rotateX(-Math.PI / 2);
        const glow = new THREE.InstancedBufferAttribute(
          new Float32Array(count),
          1,
        );
        haloGeometry.setAttribute("ledGlow", glow);

        const halos = new THREE.InstancedMesh(
          haloGeometry,
          new THREE.ShaderMaterial({
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            vertexShader: `
            attribute float ledGlow;
            varying vec2 glowUv;
            varying float glowStrength;

            void main() {
              glowUv = uv;
              glowStrength = ledGlow;
              gl_Position = projectionMatrix * modelViewMatrix *
                instanceMatrix * vec4(position, 1.0);
            }
          `,
            fragmentShader: `
            varying vec2 glowUv;
            varying float glowStrength;

            void main() {
              float radius = length(glowUv - vec2(0.5)) * 2.0;
              float fade = 1.0 - smoothstep(0.05, 1.0, radius);
              gl_FragColor = vec4(0.22, 0.66, 1.0, glowStrength * fade * fade);
            }
          `,
          }),
          count,
        );

        const matrix = new THREE.Matrix4();
        for (let i = 0; i < count; i++) {
          const fraction = i / Math.max(1, count - 1);
          const radius = THREE.MathUtils.lerp(nearPad, nearDisk, fraction);
          const x = direction.x * radius;
          const z = direction.y * radius;

          matrix.makeTranslation(x, 0.045, z);
          dots.setMatrixAt(i, matrix);
          dots.setColorAt(i, off);

          matrix.makeTranslation(x, 0.044, z);
          halos.setMatrixAt(i, matrix);
        }

        dots.computeBoundingSphere();
        dots.count = 0;
        floorLights.add(dots, halos);

        const route = { rim, dash, dots, glow, on, time: null, lit: 0 };
        marker.userData.powerRoute = route;
        return route;
      },
    );
  }

  updateRoom1TutorialPowerDisk(dt) {
    const routes = this.room1TutorialPowerRoutes;
    if (!routes?.length) return false;

    const duration = 0.85;
    const trailColor = new THREE.Color(0x72b9d2);
    const peakColor = new THREE.Color(0xe0faff);
    const tint = new THREE.Color();

    for (const route of routes) {
      const { dots, glow } = route;
      if (route.time === null || route.lit === glow.count) continue;

      route.time = Math.min(duration, route.time + dt);
      const count = Math.floor((route.time / duration) * glow.count);
      if (count === route.lit) continue;

      const finished = count === glow.count;
      for (let i = Math.max(0, route.lit - 3); i < count; i++) {
        const distanceFromHead = count - 1 - i;
        const head = finished ? 0 : Math.max(0, 1 - distanceFromHead / 3);

        tint.copy(trailColor).lerp(peakColor, head);
        dots.setColorAt(i, tint);
        glow.setX(i, 0.22 + 0.72 * head);
      }

      dots.instanceColor.needsUpdate = true;
      glow.needsUpdate = true;
      route.lit = count;
      dots.count = count;

      if (finished) route.dash.material.color.copy(route.on);
    }

    const ready = routes.every((route) => route.lit === route.glow.count);
    if (ready) {
      this.room1TutorialGoal.userData.powerLensMaterial.emissiveIntensity = 0.8;
    }

    return ready;
  }

  setRoom1TutorialPowerDownProgress(progress) {
    const routes = this.room1TutorialPowerRoutes ?? [];
    const lens = this.room1TutorialGoal?.userData.powerLensMaterial;
    if (lens) lens.emissiveIntensity = 0;

    const trailColor = new THREE.Color(0x72b9d2);
    const peakColor = new THREE.Color(0xe0faff);
    const tint = new THREE.Color();

    for (const route of routes) {
      const { dots, glow } = route;
      route.dash.material.color.setHex(0x48565f);

      const remaining = Math.ceil((1 - progress) * glow.count);
      if (remaining === route.lit) continue;

      // Точки пронумерованы от площадки к диску. Гасим с конца.
      for (let index = remaining; index < route.lit; index++) {
        glow.setX(index, 0);
      }

      for (let index = Math.max(0, remaining - 3); index < remaining; index++) {
        const head = 1 - (remaining - 1 - index) / 3;
        tint.copy(trailColor).lerp(peakColor, head);
        dots.setColorAt(index, tint);
        glow.setX(index, 0.22 + 0.72 * head);
      }

      glow.needsUpdate = true;
      dots.instanceColor.needsUpdate = true;
      dots.count = remaining;
      route.lit = remaining;

      if (remaining === 0 && route.rim) {
        route.rim.emissiveIntensity = 0;
      }
    }
  }

  createRoom1TutorialStepPlatform({
    x,
    z,
    width = 4.5,
    depth = 4.5,
    height = 1.6,
    animated = false,
    decorativeOnly = false,
  }) {
    // ==========================================
    // МАТЕРИАЛЫ — В СТИЛЕ STAGE 5
    // ==========================================

    // Светлые боковины без текстуры
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe9edf1,
      roughness: 0.42,
      metalness: 0.1,
    });

    // Серая металлическая рамка
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xbfefff,
      map: shelfColorTex,
      normalMap: shelfNormalTex,
      roughnessMap: shelfRoughTex,
      metalness: 0.32,
      roughness: 0.46,
      normalScale: new THREE.Vector2(0.3, 0.3),
    });

    // То же покрытие, что на полках Stage 5
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stage5RubberColorTex,
      normalMap: stage5RubberNormalTex,
      roughnessMap: stage5RubberRoughTex,
      roughness: 0.78,
      metalness: 0.02,
      normalScale: new THREE.Vector2(1.1, 1.1),
    });

    // ==========================================
    // ПОЛОЖЕНИЯ
    // ==========================================

    const targetY = this.floorY + height / 2;

    // В начале верх корпуса совпадает с полом.
    const riseDistance = height;

    const startY = animated ? targetY - riseDistance : targetY;

    // ==========================================
    // ВИЗУАЛЬНАЯ ГРУППА
    // ==========================================

    const mesh = new THREE.Group();
    mesh.name = "Room1_TutorialStepPlatform";
    mesh.position.set(x, startY, z);
    mesh.userData.stage4RimMaterial = rimMat;

    const core = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      bodyMat,
    );

    core.castShadow = true;
    core.receiveShadow = true;
    core.userData.skipWallMaterialUpdate = true;
    mesh.add(core);

    const rimW = 0.24;
    const rimH = 0.075;
    const rubberH = 0.035;
    const topLocalY = height / 2;

    const addPart = (w, h, d, px, py, pz, mat) => {
      const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

      part.position.set(px, py, pz);
      part.castShadow = true;
      part.receiveShadow = true;
      part.userData.skipWallMaterialUpdate = true;

      mesh.add(part);
    };

    // Покрытие внутри рамки
    addPart(
      width - rimW * 2,
      rubberH,
      depth - rimW * 2,
      0,
      topLocalY + rubberH / 2,
      0,
      rubberMat,
    );

    const rimY = topLocalY + rimH / 2;

    // Передний и задний бортики
    addPart(width, rimH, rimW, 0, rimY, -(depth / 2 - rimW / 2), rimMat);

    addPart(width, rimH, rimW, 0, rimY, depth / 2 - rimW / 2, rimMat);

    // Левый и правый бортики
    addPart(
      rimW,
      rimH,
      depth - rimW * 2,
      -(width / 2 - rimW / 2),
      rimY,
      0,
      rimMat,
    );

    addPart(
      rimW,
      rimH,
      depth - rimW * 2,
      width / 2 - rimW / 2,
      rimY,
      0,
      rimMat,
    );

    this.ensureRoom1TutorialGroup().add(mesh);

    // ==========================================
    // ФИЗИКА
    // ==========================================

    // На Stage 1 достаточно визуальной вставки:
    // обычный пол уже имеет свои коллизии.
    let body = null;

    if (!decorativeOnly) {
      body = new CANNON.Body({
        mass: 0,
        material: this.matStandard,
      });

      body.addShape(
        new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2)),
      );

      body.position.set(x, startY, z);

      this.world.addBody(body);
body.userData = {
  surfaceMaterial: "ceramic",
  topSurfaceMaterial: "rubber_platform",

  acousticRim: {
    halfX: width / 2,
    halfZ: depth / 2,
    rimWidth: 0.24,
    material: "metal_floor",
  },
};
      this.room1TutorialBodies.push(body);
    }

    const platform = {
      mesh,
      body,

      startY,
      targetY,

      startTopY: startY + height / 2,
      targetTopY: targetY + height / 2,

      startPosition: new THREE.Vector3(x, startY, z),
      targetPosition: new THREE.Vector3(x, targetY, z),

      topOffsetY: height / 2,

      marker: null,
      kind: "floorStep",
    };

    // Декоративные вставки не участвуют в анимации.
    if (!decorativeOnly) {
      this.room1TutorialPlatforms.push(platform);
    }

    return platform;
  }

  createRoom1TutorialStage4Goal() {
    const { mesh: disk } = this.room1TutorialPowerDisk;
    const goal = this.createRoom1TutorialMarker({
      x: disk.position.x,
      z: disk.position.z,
      surfaceY: this.floorY,
      type: "goal",
      powerHalo: true,
    });
    goal.visible = false;
    goal.userData.active = false;
    this.room1TutorialGoal = goal;
  }

 setRoom1TutorialStage4GoalActive(active) {
  const goal = this.room1TutorialGoal;

  if (!goal) return;

  const wasVisible = goal.visible;

  goal.visible = active;
  goal.userData.active = active;

  if (!active) {
    goal.userData.powerHaloTime.value = 0;
  }

  this.room1TutorialPowerDisk.lensMaterial.emissiveIntensity =
    active ? 0.8 : 0;

  // Звук при появлении пламени.

  if (active && !wasVisible) {

    audioManager.playFlameSpawn(
      goal.getWorldPosition(new THREE.Vector3())
    );

  }
}

  setRoom1TutorialPlatformProgress(platform, progress) {
    if (!platform?.mesh || !platform?.body) {
      return;
    }

    const rawT = THREE.MathUtils.clamp(progress, 0, 1);
    const t =
      platform.kind === "stage5Shelf" ? 1 - Math.pow(1 - rawT, 3) : rawT;

    const position = new THREE.Vector3().lerpVectors(
      platform.startPosition,
      platform.targetPosition,
      t,
    );

    // Визуал.
    platform.mesh.position.copy(position);

    // ==========================================
    // СИНХРОННОЕ ДВИЖЕНИЕ КРОНШТЕЙНОВ
    // ==========================================

    // ==========================================
    // ПОЛКА И КРОНШТЕЙНЫ ДВИГАЮТСЯ ВМЕСТЕ
    // ==========================================

    if (platform.holderAssembly) {
      const assembly = platform.holderAssembly;

      // Реальное расстояние выдвижения полки.
      const travelDistance = platform.startPosition.distanceTo(
        platform.targetPosition,
      );

      const extendedZ = assembly.userData.extendedZ;

      // При t = 0 механизм полностью за стеной.
      // При t = 1 механизм выдвинут вместе с полкой.
      assembly.position.z = extendedZ - travelDistance * (1 - t);
    }

    // Физика.
    platform.body.position.set(position.x, position.y, position.z);

    platform.body.aabbNeedsUpdate = true;
    if (platform.kind === "stage4Border") {
      platform.body.collisionResponse = rawT > 0;
    }

    // Если маркер связан с этой платформой —
    // он едет вместе с ней.
    if (platform.marker) {
      const marker = platform.marker;
      const surfaceY = position.y + (platform.topOffsetY ?? 0);
      const triggerY = surfaceY + (CONFIG.PLAYER.RADIUS || 1.5);
      const hover = marker.userData.hover;

      if (hover) {
        const heightChange = triggerY - marker.userData.triggerY;
        hover.baseY += heightChange;
        marker.position.set(
          position.x,
          marker.position.y + heightChange,
          position.z,
        );
      } else {
        marker.position.set(position.x, surfaceY + 0.03, position.z);
      }

      marker.userData.triggerY = triggerY;
      if (platform.kind === "stage5Shelf" && hover) {
        const ready = rawT === 1 && !marker.userData.collected;
        marker.visible = ready;
        marker.userData.active = ready;
      }
    }
  }

  createRoom1Stage3NicheIndicator(shelf) {
    const niche = shelf.stage3Niche;
    if (!niche) return null;

    // Собираем границы ниши без выдвижных кронштейнов.
    niche.updateWorldMatrix(true, true);

    const bounds = new THREE.Box3();
    const partBounds = new THREE.Box3();

    const measure = (object) => {
      if (object === shelf.holderAssembly) return;

      if (object.isMesh && object.geometry) {
        const geometry = object.geometry;
        if (!geometry.boundingBox) geometry.computeBoundingBox();

        partBounds.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
        bounds.union(partBounds);
      }

      for (const child of object.children) {
        measure(child);
      }
    };

    measure(niche);
    if (bounds.isEmpty()) return null;

    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());

    // Полка выезжает от стены внутрь комнаты.
    const inward = new THREE.Vector3()
      .subVectors(shelf.targetPosition, shelf.startPosition)
      .normalize();

    const sideWall = Math.abs(inward.x) > 0.5;
    const width = sideWall ? size.z : size.x;
    const finish = shelf.role === "finish";

    const indicator = new THREE.Group();
    indicator.rotation.y = Math.atan2(inward.x, inward.z);
    indicator.position.copy(center);

    // Ставим подсветку с видимой, обращённой в комнату стороны.
    if (sideWall) {
      indicator.position.x =
        (inward.x > 0 ? bounds.max.x : bounds.min.x) + inward.x * 0.04;
    } else {
      indicator.position.z =
        (inward.z > 0 ? bounds.max.z : bounds.min.z) + inward.z * 0.04;
    }

    const parent = finish
      ? this.ensureRoom1TutorialGroup()
      : this.currentRoomGroup;
    parent.add(indicator);

    const addBar = (barWidth, barHeight, x, y, z, material) => {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(barWidth, barHeight, 0.025),
        material,
      );
      bar.position.set(x, y, z);
      bar.userData.skipWallMaterialUpdate = true;
      indicator.add(bar);
    };

    if (finish) {
      const outline = new THREE.MeshBasicMaterial({ color: 0x7fb8ca });
      const halfWidth = width / 2 + 0.035;
      const halfHeight = size.y / 2 + 0.035;
      const line = 0.035;

      addBar(halfWidth * 2 + line, line, 0, halfHeight, 0, outline);
      addBar(halfWidth * 2 + line, line, 0, -halfHeight, 0, outline);
      addBar(line, halfHeight * 2, -halfWidth, 0, 0, outline);
      addBar(line, halfHeight * 2, halfWidth, 0, 0, outline);
      return null;
    }

    const y = size.y / 2 + 0.21;
    const dashWidth = width * 0.23;

    const housing = new THREE.MeshBasicMaterial({ color: 0x29343d });
    const led = new THREE.MeshBasicMaterial({ color: 0x48565f });

    addBar(dashWidth + 0.1, 0.24, 0, y, 0, housing);
    addBar(dashWidth, 0.13, 0, y, 0.018, led);
    return led;
  }

  createRoom1TutorialWallShelf({
    moduleId = null,
    wall,
    along = 30,
    topY,
    width = 5.0,
    depth = 3.6,
    thickness = 0.65,
    role = "route",
  }) {
    const material = this.sharedTileMaterial
      ? this.sharedTileMaterial.clone()
      : new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.4,
          metalness: 0.0,
        });

    material.color.setHex(0xffffff);

    material.map = shelfColorTex;

    material.normalMap = shelfNormalTex;

    material.roughnessMap = shelfRoughTex;

    // Вся поверхность является металлом.
    // Белая Metalness-карта дала бы ровно тот же результат.
    material.metalness = 0.0;
    // Roughness-карта сама определяет,
    // где металл матовее или глаже.
    material.roughness = 0.85;

    material.normalScale = new THREE.Vector2(0.35, 0.35);

    material.needsUpdate = true;

    let sizeX;
    let sizeZ;

    let startX;
    let startZ;

    let targetX;
    let targetZ;

    // Чуть утапливаем спрятанную полку за стену,
    // чтобы её грань не совпадала с плоскостью стены.
    const hiddenInset = 0.08;

    // ==========================================
    // ЛЕВАЯ СТЕНА
    // ==========================================

    if (wall === "left") {
      sizeX = depth;
      sizeZ = width;

      startX = -15 - depth / 2 - hiddenInset;

      targetX = -15 + depth / 2;

      startZ = along;
      targetZ = along;
    } else if (wall === "right") {
      sizeX = depth;
      sizeZ = width;

      startX = 15 + depth / 2 + hiddenInset;

      targetX = 15 - depth / 2;

      startZ = along;
      targetZ = along;
    } else if (wall === "back") {
      sizeX = width;
      sizeZ = depth;

      startX = along;
      targetX = along;

      startZ = 45 + depth / 2 + hiddenInset;

      targetZ = 45 - depth / 2;
    } else {
      console.warn(`[ROOM 1] Unknown shelf wall: ${wall}`);

      return null;
    }

    const centerY = topY - thickness / 2;

    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(sizeX, thickness, sizeZ, 2, 0.05),
      material,
    );

    mesh.name = `Room1_TutorialShelf_${role}`;

    // Полка сначала полностью спрятана за стеной.
    mesh.position.set(startX, centerY, startZ);

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    mesh.userData.skipWallMaterialUpdate = true;

    this.currentRoomGroup.add(mesh);

    // ==========================================
    // ФИЗИКА
    // ==========================================

    const body = new CANNON.Body({
      mass: 0,
      material: this.matTutorialShelf,
    });

    body.addShape(
      new CANNON.Box(new CANNON.Vec3(sizeX / 2, thickness / 2, sizeZ / 2)),
    );

    body.position.set(startX, centerY, startZ);

    this.addBody(body);
   body.userData = { surfaceMaterial: "ceramic_shelf" };
    const shelf = {
      mesh,
      body,

      stage3Niche: this.room1Stage3Modules?.get(moduleId) ?? null,
      holderAssembly: moduleId
        ? (this.room1Stage3Modules?.get(moduleId)?.userData.holderAssembly ??
          null)
        : null,

      startPosition: new THREE.Vector3(startX, centerY, startZ),

      targetPosition: new THREE.Vector3(targetX, centerY, targetZ),

      topOffsetY: thickness / 2,

      marker: null,

      kind: "wallShelf",
      role,

      extended: false,
    };

    this.room1TutorialStage3Shelves.push(shelf);

    // Сразу устанавливаем исходное положение
    // полки и её кронштейнов.
    this.setRoom1TutorialPlatformProgress(shelf, 0);

    return shelf;
  }

  buildRoom1Stage3Shelves() {
    this.room1TutorialStage3Shelves = [];
    this.room1TutorialStage3FinishShelf = null;

    const shelvesCfg = this.getRoom1Stage3ShelvesConfig();
    const routeConfigs = shelvesCfg.filter((cfg) => cfg.role === "route");
    const finishConfig = shelvesCfg.find((cfg) => cfg.role === "finish");

    routeConfigs.forEach((config, index) => {
      const shelf = this.createRoom1TutorialWallShelf({
        moduleId: config.id,
        wall: config.wall,
        along: config.along,
        topY: config.topY,
        width: config.shelfWidth,
        depth: config.shelfDepth,
        role: "route",
      });
      shelf.stage3ShelfIndex = index;
      shelf.stage3Indicator = this.createRoom1Stage3NicheIndicator(shelf);
    });

    if (finishConfig) {
      this.room1TutorialStage3FinishShelf = this.createRoom1TutorialWallShelf({
        moduleId: finishConfig.id,
        wall: finishConfig.wall,
        along: finishConfig.along,
        topY: finishConfig.topY,
        width: finishConfig.shelfWidth,
        depth: finishConfig.shelfDepth,
        role: "finish",
      });
    }
  }

  createRoom1Floor(roomWidth, roomDepth) {
    const halfX = roomWidth / 2;
    const halfZ = roomDepth / 2;
    const innerX = halfX - ROOM1_STAGE4_BORDER_WIDTH;
    const innerZ = halfZ - ROOM1_STAGE4_BORDER_WIDTH;

    const floor = this.addTiledWall(
      innerX * 2,
      innerZ * 2,
      new THREE.Vector3(0, this.floorY, 30),
      new THREE.Vector3(-Math.PI / 2, 0, 0),
    );

    const borderPanels = [
      [-halfX, -innerX, -halfZ, halfZ],
      [innerX, halfX, -halfZ, halfZ],
      [-innerX, innerX, -halfZ, -innerZ],
      [-innerX, innerX, innerZ, halfZ],
    ];

  
    // ==========================================
// МЕТАЛЛИЧЕСКАЯ ПОВЕРХНОСТЬ ПОЛА ROOM 1
// ==========================================

floor.material.map = floorMetalColorTex;
floor.material.normalMap = floorMetalNormalTex;
floor.material.roughnessMap = floorMetalRoughTex;

floor.material.color.setHex(0xffffff);

floor.material.metalness = 0.25;
floor.material.roughness = 0.85;

floor.material.normalScale.set(0.15, 0.15);

floor.material.needsUpdate = true;

floor.userData.skipWallMaterialUpdate = true;

  this.createRoom1TutorialStage4Border(borderPanels, floor.material);
  }

  createRoom1TutorialStage4Border(borderPanels, floorMaterial) {
    const rise = 1.25;
    const height = rise + 0.05;
    const startY = this.floorY - height / 2;
    const targetY = startY + rise;
    const names = ["Left", "Right", "Front", "Back"];

    this.room1TutorialStage4Borders = borderPanels.map(
      ([x0, x1, z0, z1], index) => {
        const width = x1 - x0;
        const depth = z1 - z0;
        const x = (x0 + x1) / 2;
        const z = 30 + (z0 + z1) / 2;

     const geometry = new THREE.BoxGeometry(width, height, depth);
const positions = geometry.getAttribute("position");
const normals = geometry.getAttribute("normal");
const uv = geometry.getAttribute("uv");

const innerHalfSize = 15 - ROOM1_STAGE4_BORDER_WIDTH;

// ==========================================
// НЕПРЕРЫВНЫЕ UV-КООРДИНАТЫ БОРДЮРА
// ==========================================

for (let i = 0; i < positions.count; i++) {

  const worldX = x + positions.getX(i);
  const worldZ = z + positions.getZ(i);
  const localY = positions.getY(i) + height / 2;

  if (Math.abs(normals.getY(i)) > 0.5) {

    // Горизонтальные поверхности.
    // Совпадают с UV основного пола.

    uv.setXY(
      i,
      worldX + innerHalfSize,
      30 + innerHalfSize - worldZ
    );

  } else if (Math.abs(normals.getX(i)) > 0.5) {

    // Боковины вдоль оси Z.

    uv.setXY(i, -worldZ, localY);

  } else {

    // Боковины вдоль оси X.

    uv.setXY(i, worldX, localY);

  }
}

uv.needsUpdate = true;

const colors = [];

        for (let i = 0; i < positions.count; i++) {
          const normal = index < 2 ? normals.getX(i) : normals.getZ(i);
          const inwardSign = index % 2 === 0 ? 1 : -1;
          const facesGroove = normal * inwardSign > 0.5;

          const depthFromTop = 0.5 - positions.getY(i) / height;
          const shade = facesGroove ? 0.98 - 0.20 * depthFromTop : 1;
          colors.push(shade, shade, shade);
        }

        geometry.setAttribute(
          "color",
          new THREE.Float32BufferAttribute(colors, 3),
        );
      // ==========================================
// МАТЕРИАЛЫ ПОДЪЁМНОГО БОРДЮРА
// ==========================================

// Верхняя поверхность идентична полу.

const topMaterial = floorMaterial.clone();
topMaterial.vertexColors = false;

// Более тёмный металлический корпус.

const sideMaterial = floorMaterial.clone();

sideMaterial.color.setHex(0xe0e4e7);
sideMaterial.metalness = 0.30;
sideMaterial.roughness = 0.65;
sideMaterial.normalScale.set(0.15, 0.15);

sideMaterial.vertexColors = true;

// Порядок граней BoxGeometry:
// +X, -X, +Y, -Y, +Z, -Z.

const mesh = new THREE.Mesh(geometry, [
  sideMaterial,
  sideMaterial,
  topMaterial,
  sideMaterial,
  sideMaterial,
  sideMaterial,
]);
        mesh.name = `Room1_TutorialStage4Border_${names[index]}`;
        mesh.position.set(x, startY, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.skipWallMaterialUpdate = true;
        this.registerMesh(mesh);

        const body = new CANNON.Body({
          mass: 0,
          material: this.matStandard,
          collisionResponse: false,
        });
        body.addShape(
          new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2)),
        );
        body.position.set(x, startY, z);
body.userData = {
  isRoom1Stage4Border: true,
  surfaceMaterial: "metal_floor"
};
        this.addBody(body);

        return {
          mesh,
          body,
          startPosition: new THREE.Vector3(x, startY, z),
          targetPosition: new THREE.Vector3(x, targetY, z),
          topOffsetY: height / 2,
          marker: null,
          kind: "stage4Border",
          role: "border",
        };
      },
    );
  }

  createRoom1TutorialStage5Shelf({
    name,
    x,
    topY,

    width = 4.8,
    depth = 3.6,
    thickness = 0.65,
  }) {
    // ==========================================
    // МАТЕРИАЛЫ
    // ==========================================

    // Основной светлый корпус полки
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe9edf1,
      map: shelfColorTex,
      normalMap: shelfNormalTex,
      roughnessMap: shelfRoughTex,
      metalness: 0.1,
      roughness: 0.42,
      normalScale: new THREE.Vector2(0.3, 0.3),
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xa7afb5,
      map: shelfColorTex,
      normalMap: shelfNormalTex,
      roughnessMap: shelfRoughTex,
      metalness: 0.32,
      roughness: 0.46,
      normalScale: new THREE.Vector2(0.3, 0.3),
    });

    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stage5RubberColorTex,
      normalMap: stage5RubberNormalTex,
      roughnessMap: stage5RubberRoughTex,
      roughness: 0.78,
      metalness: 0.02,
      normalScale: new THREE.Vector2(1.1, 1.1),
    });

    // ==========================================
    // ПОЗИЦИИ
    // ==========================================

    const hiddenInset = 0.08;
    const startZ = 45 + depth / 2 + hiddenInset;
    const targetZ = 45 - depth / 2;
    const centerY = topY - thickness / 2;

    // ==========================================
    // ОСНОВНОЙ КОРПУС
    // ==========================================

    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(width, thickness, depth, 2, 0.07),
      bodyMat,
    );

    mesh.name = `Room1_Stage5Shelf_${name}`;
    mesh.position.set(x, centerY, startZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.skipWallMaterialUpdate = true;

    // ==========================================
    // ДЕТАЛИ ВЕРХНЕЙ ЧАСТИ
    // ==========================================

    const rimW = 0.24; // ширина бортика
    const rimH = 0.075; // высота бортика
    const rubberH = 0.035; // толщина резины
    const topLocalY = thickness / 2;

    const addPart = (w, h, d, px, py, pz, mat) => {
      const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      part.position.set(px, py, pz);
      part.castShadow = true;
      part.receiveShadow = true;
      part.userData.skipWallMaterialUpdate = true;
      mesh.add(part);
      return part;
    };

    // Верхний прорезиненный коврик
    addPart(
      width - rimW * 2,
      rubberH,
      depth - rimW * 2,
      0,
      topLocalY + rubberH / 2,
      0,
      rubberMat,
    );

    // Передний/задний бортик
    const rimY = topLocalY + rimH / 2;
    addPart(width, rimH, rimW, 0, rimY, -(depth / 2 - rimW / 2), rimMat);
    addPart(width, rimH, rimW, 0, rimY, depth / 2 - rimW / 2, rimMat);

    // Левый/правый бортик
    addPart(
      rimW,
      rimH,
      depth - rimW * 2,
      -(width / 2 - rimW / 2),
      rimY,
      0,
      rimMat,
    );
    addPart(
      rimW,
      rimH,
      depth - rimW * 2,
      width / 2 - rimW / 2,
      rimY,
      0,
      rimMat,
    );

    this.ensureRoom1TutorialGroup().add(mesh);

    // ==========================================
    // ФИЗИКА
    // ==========================================

    const body = new CANNON.Body({
      mass: 0,
      material: this.matTutorialShelf,
    });

    body.addShape(
      new CANNON.Box(new CANNON.Vec3(width / 2, thickness / 2, depth / 2)),
    );

    body.position.set(x, centerY, startZ);

    this.world.addBody(body);
   body.userData = {
  surfaceMaterial: "ceramic",
  topSurfaceMaterial: "rubber_platform",

  acousticRim: {
    halfX: width / 2,
    halfZ: depth / 2,
    rimWidth: 0.24,
    material: "metal_floor",
  },
};
    this.room1TutorialBodies.push(body);

    const shelf = {
      name,
      mesh,
      body,

      startPosition: new THREE.Vector3(x, centerY, startZ),
      targetPosition: new THREE.Vector3(x, centerY, targetZ),

      topOffsetY: thickness / 2,

      marker: null,

      kind: "stage5Shelf",
    };

    this.room1TutorialStage5Shelves.push(shelf);

    return shelf;
  }

  createRoom1TutorialStage5Shelves() {
    // Защита от повторного создания.
    if (this.room1TutorialStage5Shelves?.length > 0) {
      return this.room1TutorialStage5Shelves;
    }

    const lowerTopY = this.floorY + 5.5;

    const upperTopY = this.floorY + 8.5;

    const lowerLeft = this.createRoom1TutorialStage5Shelf({
      name: "LowerLeft",
      x: -9.25,
      topY: lowerTopY,
      width: 4.5,
      depth: 4.0,
    });

    const lowerRight = this.createRoom1TutorialStage5Shelf({
      name: "LowerRight",
      x: 9.25,
      topY: lowerTopY,
      width: 4.5,
      depth: 4.0,
    });

    const upperCenter = this.createRoom1TutorialStage5Shelf({
      name: "UpperCenter",

      x: 0,
      topY: upperTopY,

      width: 10.0,
      depth: 4.0,
    });

    // ==========================================
    // ЭТАП 5 — МАРКЕРЫ НА ПОЛКАХ
    // ==========================================

    // Левая нижняя полка.
    const lowerLeftMarker = this.createRoom1TutorialMarker({
      x: lowerLeft.targetPosition.x,
      z: lowerLeft.targetPosition.z,

      surfaceY: lowerLeft.targetPosition.y + lowerLeft.topOffsetY,

      type: "collect",
      cartridge: true,
    });

    lowerLeftMarker.visible = true;
    lowerLeftMarker.userData.active = true;
    lowerLeftMarker.userData.collected = false;

    lowerLeftMarker.userData.stage5Role = "lowerLeft";

    lowerLeft.marker = lowerLeftMarker;

    this.room1TutorialMarkers.push(lowerLeftMarker);

    this.setRoom1TutorialPlatformProgress(lowerLeft, 0);

    // Правая нижняя полка.
    const lowerRightMarker = this.createRoom1TutorialMarker({
      x: lowerRight.targetPosition.x,
      z: lowerRight.targetPosition.z,

      surfaceY: lowerRight.targetPosition.y + lowerRight.topOffsetY,

      type: "collect",
      cartridge: true,
    });

    lowerRightMarker.visible = true;
    lowerRightMarker.userData.active = true;
    lowerRightMarker.userData.collected = false;

    lowerRightMarker.userData.stage5Role = "lowerRight";

    lowerRight.marker = lowerRightMarker;

    this.room1TutorialMarkers.push(lowerRightMarker);

    this.setRoom1TutorialPlatformProgress(lowerRight, 0);

    // Верхняя центральная полка.
    const upperMarker = this.createRoom1TutorialMarker({
      x: upperCenter.targetPosition.x,
      z: upperCenter.targetPosition.z,

      surfaceY: upperCenter.targetPosition.y + upperCenter.topOffsetY,

      type: "goal",
      powerHalo: true,
    });

    // Пока верхний маркер закрыт.
    upperMarker.visible = false;
    upperMarker.userData.active = false;
    upperMarker.userData.collected = false;

    upperMarker.userData.stage5Role = "upper";

    upperCenter.marker = upperMarker;
    this.room1TutorialGoal = upperMarker;

    this.room1TutorialMarkers.push(upperMarker);

    this.setRoom1TutorialPlatformProgress(upperCenter, 0);

    return this.room1TutorialStage5Shelves;
  }

  createRoom1TutorialStage4TestPlatform({
    corner = "backRight",

    zoneId = "red",
    zoneColor = 0xf0a08c,

    cubeId = "blue",
    cubeColor = 0x6f98d8,
  } = {}) {
    const zoneSize = 4.5;
    const cubeSize = 3.5;

    // ==========================================
    // STAGE 4 — ЦЕНТРЫ ПОСТОЯННЫХ ПЛАТФОРМ
    // ==========================================

    // Совпадают с corners в buildRoom1TutorialStep().
    const frontZ = 21.25;
    const backZ = 38.75;
    const leftX = -8.75;
    const rightX = 8.75;

    let x;
    let z;

    if (corner === "backRight") {
      x = rightX;
      z = backZ;
    } else if (corner === "backLeft") {
      x = leftX;
      z = backZ;
    } else if (corner === "frontRight") {
      x = rightX;
      z = frontZ;
    } else {
      x = leftX;
      z = frontZ;
    }

    const floorInset = this.currentRoomGroup.children.find(
      (child) =>
        child.userData.isRoom1FloorInset &&
        Math.abs(child.position.x - x) < 0.01 &&
        Math.abs(child.position.z - z) < 0.01,
    );
    const rimMaterial = floorInset?.userData.stage4RimMaterial;
    const disk = this.room1TutorialPowerDisk;
    const { dash, light: dashLight } =
      disk.dashes.find((item) => item.x === x && item.z === z) ?? {};

    const targetColor = new THREE.Color(zoneColor);
    let dashLens = null;

    if (dash && dashLight) {
      dashLens = new THREE.Mesh(
        dash.geometry.clone(),
        new THREE.MeshStandardMaterial({
          color: targetColor.clone().multiplyScalar(0.4),
          emissive: targetColor,
          emissiveIntensity: 0,
          roughness: 0.32,
          metalness: 0.1,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      dashLens.position.copy(disk.mesh.position).add(dash.position);
      dashLens.position.y += 0.004;
      dashLens.rotation.copy(dash.rotation);
      dashLens.visible = false;

      dashLight.color.setHex(zoneColor);
      dashLight.intensity = 0;
      this.ensureRoom1TutorialGroup().add(dashLens);
    }
    const zone = {
      id: zoneId,
      x,
      z,
      size: zoneSize,
      targetColor,
      rimMaterial,
      rimBaseColor: rimMaterial?.color.clone(),
      dashLens,
      dashLight,
      rimIdleColor: new THREE.Color(0xaab5bc).lerp(targetColor, 0.38),
      occupiedByCorrectCube: false,
      insideSince: null,
      confirmedAt: null,
      activationProgress: 0,
    };

    this.room1TutorialStage4TestPlatform = zone;

    this.room1TutorialStage4Zones.push(zone);

    // ==========================================
    // СИНИЙ ТЕСТОВЫЙ КУБ
    // Пока только визуальный меш.
    // Физическое тело создадим в момент падения.
    // ==========================================

    const dropOffset = 1.3;

    // Точка падения немного смещена
    // от бордюра внутрь комнаты.
    let cubeX = x;
    let cubeZ = z;

    if (corner === "backRight") {
      cubeX -= dropOffset;
      cubeZ -= dropOffset;
    } else if (corner === "backLeft") {
      cubeX += dropOffset;
      cubeZ -= dropOffset;
    } else if (corner === "frontRight") {
      cubeX -= dropOffset;
      cubeZ += dropOffset;
    } else {
      cubeX += dropOffset;
      cubeZ += dropOffset;
    }

    // Стартуем чуть ниже потолка,
    // чтобы куб не пересекал его геометрически.
    const cubeStartY = this.ceilingY - cubeSize * 0.75;

    const cubeMaterial = new THREE.MeshStandardMaterial({
      color: cubeColor,

      map: rubberBaseTex,
      normalMap: rubberNormalTex,

      roughness: 0.9,
      metalness: 0.0,

      normalScale: new THREE.Vector2(0.18, 0.18),
    });

    const cubeMesh = new THREE.Mesh(
      new RoundedBoxGeometry(
        cubeSize,
        cubeSize,
        cubeSize,

        // Количество сегментов скругления.
        // 3 достаточно для такого небольшого bevel.
        3,

        // Радиус скругления.
        0.12,
      ),
      cubeMaterial,
    );

    cubeMesh.name = "Room1_Stage4TestCube_Blue";

    cubeMesh.position.set(cubeX, cubeStartY, cubeZ);

    // Намеренно ставим куб углом вниз.
    cubeMesh.rotation.set(
      THREE.MathUtils.degToRad(35),
      THREE.MathUtils.degToRad(45),
      THREE.MathUtils.degToRad(-35),
    );

    cubeMesh.castShadow = true;
    cubeMesh.receiveShadow = true;

    // Пока этап 4 не начался — куб вообще не видно.
    cubeMesh.visible = false;

    cubeMesh.userData.skipWallMaterialUpdate = true;

    this.ensureRoom1TutorialGroup().add(cubeMesh);

    const cube = {
      id: cubeId,

      mesh: cubeMesh,
      body: null,

      activated: false,

      startPosition: new THREE.Vector3(cubeX, cubeStartY, cubeZ),
    };

    this.room1TutorialStage4TestCube = cube;

    this.room1TutorialStage4Cubes.push(cube);
  }

  buildRoom1TutorialStep(step) {
    this.ensureRoom1TutorialGroup();
    this.clearRoom1TutorialContent();

    // Четыре угла обучающей зоны.

    const corners = [
      { x: -8.75, z: 21.25 },
      { x: 8.75, z: 21.25 },
      { x: -8.75, z: 38.75 },
      { x: 8.75, z: 38.75 },
    ];

    this.ensureRoom1TutorialPowerDisk(corners);

    // ==========================================
    // ЭТАП 1
    // 4 маркера просто лежат на полу.
    // ==========================================

    if (step === 1) {
      for (const corner of corners) {
        // Площадка уже видна на первом этапе,
        // но пока находится вровень с полом.

        const existingInset = this.currentRoomGroup.children.find(
          (child) =>
            child.userData.isRoom1FloorInset &&
            Math.abs(child.position.x - corner.x) < 0.01 &&
            Math.abs(child.position.z - corner.z) < 0.01,
        );

        if (existingInset) {
          existingInset.visible = true;
        } else {
          const inset = this.createRoom1TutorialStepPlatform({
            x: corner.x,
            z: corner.z,
            width: 4.5,
            depth: 4.5,
            height: 1.6,
            animated: true,
            decorativeOnly: true,
          });

          inset.mesh.userData.isRoom1FloorInset = true;

          // Переносим из временной группы
          // в постоянную группу комнаты.
          this.currentRoomGroup.add(inset.mesh);

          const insetBody = new CANNON.Body({
            mass: 0,
            material: this.matStandard,
          });
          insetBody.addShape(
            new CANNON.Box(new CANNON.Vec3(4.5 / 2, 1.6 / 2, 4.5 / 2)),
          );
          insetBody.position.set(corner.x, inset.startY + 0.02, corner.z);
         insetBody.userData = {
  surfaceMaterial: "ceramic",
  topSurfaceMaterial: "rubber_platform",

  acousticRim: {
    halfX: 4.5 / 2,
    halfZ: 4.5 / 2,
    rimWidth: 0.24,
    material: "metal_floor",
  },
};
          this.addBody(insetBody);
          this.room1Stage1InsetBodies.push(insetBody);
        }

        const marker = this.createRoom1TutorialMarker({
          x: corner.x,
          z: corner.z,
          surfaceY: this.floorY,
          type: "collect",
          cartridge: true,
        });

        this.room1TutorialMarkers.push(marker);
      }
    }

    // ==========================================
    // ЭТАП 2
    // Те же 4 маркера, но уже на ступеньках.
    // ==========================================
    else if (step === 2) {
      if (this.room1Stage1InsetBodies) {
        this.room1Stage1InsetBodies.forEach((b) => {
          b.position.y = this.floorY - 5;
        });
      }
      // Постоянные площадки временно скрываем.
      // Их место занимают поднимающиеся ступени.
      for (const child of this.currentRoomGroup.children) {
        if (child.userData.isRoom1FloorInset) {
          child.visible = false;
        }
      }

      for (const corner of corners) {
        const platform = this.createRoom1TutorialStepPlatform({
          x: corner.x,
          z: corner.z,

          width: 4.5,
          depth: 4.5,
          height: 1.6,

          animated: true,
        });

        const marker = this.createRoom1TutorialMarker({
          x: corner.x,
          z: corner.z,
          surfaceY: platform.startTopY,
          type: "collect",
          cartridge: true,
        });

        marker.visible = false;

        // Связываем маркер с его платформой.
        platform.marker = marker;

        this.room1TutorialMarkers.push(marker);
      }
    }

    // ==========================================
    // ЭТАП 3
    // МАРШРУТ ПО ВЫДВИЖНЫМ ПОЛКАМ
    // ==========================================
       else if (step === 3) {
      // Ступени Stage 2 опустились.
      // Возвращаем физические тела постоянных площадок.
      for (const body of this.room1Stage1InsetBodies) {
        body.position.y = this.floorY - 1.6 / 2 + 0.02;
        body.aabbNeedsUpdate = true;
      }

      // Снова показываем постоянные площадки в полу.
      for (const child of this.currentRoomGroup.children) {
        if (child.userData.isRoom1FloorInset) {
          child.visible = true;
        }
      }

      // ==========================================
      // ЭТАП 3
      // ПОСЛЕДОВАТЕЛЬНАЯ ЛЕСТНИЦА ПО ПЕРИМЕТРУ
      // ==========================================

      if (!this.room1TutorialStage3Shelves?.length) {
        this.buildRoom1Stage3Shelves();
      }

      const routeShelves = this.room1TutorialStage3Shelves.filter(
        (shelf) => shelf.role === "route",
      );

      for (const shelf of this.room1TutorialStage3Shelves) {
        shelf.extended = false;
        this.setRoom1TutorialPlatformProgress(shelf, 0);
        this.room1TutorialPlatforms.push(shelf);
      }

      // ==========================================
      // СИНИЕ МАРКЕРЫ
      // ==========================================

      routeShelves.forEach((shelf, index) => {
        const marker = this.createRoom1TutorialMarker({
          x: shelf.targetPosition.x,
          z: shelf.targetPosition.z,
          surfaceY: shelf.targetPosition.y + shelf.topOffsetY,
          type: "collect",
          cartridge: true,
        });

        marker.visible = false;
        marker.userData.active = false;
        marker.userData.stage3ShelfIndex = index;
        marker.userData.stage3Indicator = shelf.stage3Indicator;

        shelf.marker = marker;
        this.room1TutorialMarkers.push(marker);
      });

      // ==========================================
      // ФИНИШНАЯ ПОЛКА
      // ==========================================

      const finishShelf = this.room1TutorialStage3FinishShelf;
      const showFinishOutline = true;
      if (showFinishOutline) {
        this.createRoom1Stage3NicheIndicator(finishShelf);
      }

      // ==========================================
      // ЗЕЛЁНЫЙ ФИНИШ
      // ==========================================

      const goal = this.createRoom1TutorialMarker({
        x: finishShelf.targetPosition.x,
        z: finishShelf.targetPosition.z,

        surfaceY: finishShelf.targetPosition.y + finishShelf.topOffsetY,

        type: "goal",
        powerHalo: true,
      });

      goal.visible = false;
      goal.userData.active = false;

      this.room1TutorialGoal = goal;
      // Бордюр этапа 4 уже существует,
      // но пока полностью спрятан под полом.

      this.createRoom1TutorialStage4TestPlatform({
        corner: "backRight",

        zoneId: "red",
        zoneColor: 0xdc534b,

        cubeId: "blue",
        cubeColor: 0x6f98d8,
      });

      this.createRoom1TutorialStage4TestPlatform({
        corner: "backLeft",

        zoneId: "blue",
        zoneColor: 0x4f8fe9,

        cubeId: "green",
        cubeColor: 0x8fd19e,
      });

      this.createRoom1TutorialStage4TestPlatform({
        corner: "frontRight",

        zoneId: "green",
        zoneColor: 0x49b575,

        cubeId: "yellow",
        cubeColor: 0xf2cf6b,
      });

      this.createRoom1TutorialStage4TestPlatform({
        corner: "frontLeft",

        zoneId: "yellow",
        zoneColor: 0xe6bf47,

        cubeId: "red",
        cubeColor: 0xe98678,
      });
      return;
    }

    if (step === 1 || step === 2) {
      this.createRoom1TutorialPowerDisk(step);
      return;
    }
    // ==========================================
    // ЗЕЛЁНЫЙ ФИНАЛЬНЫЙ МАРКЕР
    // ==========================================

    const goal = this.createRoom1TutorialMarker({
      x: 0,
      z: 30,
      surfaceY: this.floorY,
      type: "goal",
    });

    // До сбора всех синих он выключен.
    goal.visible = false;
    goal.userData.active = false;

    this.room1TutorialGoal = goal;
  }

  setRoom1TutorialStage4TestPlatformProgress(progress) {
    const t = THREE.MathUtils.clamp(progress, 0, 1);
    const now = performance.now();

    for (const zone of this.room1TutorialStage4Zones) {
      zone.activationProgress = t;
      this.updateRoom1TutorialStage4ZoneVisual(zone, now);
    }
  }

  updateRoom1TutorialStage4ZoneVisual(zone, now) {
    const { rimMaterial, occupiedByCorrectCube, activationProgress } = zone;
    const flash =
      zone.confirmedAt === null
        ? 0
        : Math.max(0, 1 - (now - zone.confirmedAt) / 400);

    if (rimMaterial) {
      const rimColor = occupiedByCorrectCube
        ? zone.targetColor
        : zone.rimIdleColor;

      rimMaterial.color.lerpColors(
        zone.rimBaseColor,
        rimColor,
        activationProgress,
      );
      rimMaterial.emissive.copy(zone.targetColor);
      rimMaterial.emissiveIntensity = occupiedByCorrectCube
        ? activationProgress * (0.32 + 0.62 * flash)
        : 0;
    }

    if (zone.dashLens && zone.dashLight) {
      zone.dashLens.visible = activationProgress > 0;
      zone.dashLens.material.opacity = activationProgress;
      zone.dashLens.material.emissiveIntensity = occupiedByCorrectCube
        ? 0.6 * activationProgress
        : 0;

      const phase = ((now - (zone.confirmedAt ?? now)) / 3000) * Math.PI * 2;
      const pulse = (1 - Math.cos(phase)) / 2;

      zone.dashLight.intensity = occupiedByCorrectCube
        ? (0.1 + 0.12 * pulse) * activationProgress
        : 0;
    }
  }

  updateRoom1TutorialStage4Zones() {
    const zones = this.room1TutorialStage4Zones;
    const cubes = this.room1TutorialStage4Cubes;
    const now = performance.now();

    for (const zone of zones) {
      const cube = cubes.find((item) => item.id === zone.id && item.body);
      const halfSize = zone.size / 2;
      const inside =
        cube &&
        Math.abs(cube.body.position.x - zone.x) <= halfSize &&
        Math.abs(cube.body.position.z - zone.z) <= halfSize;

      if (inside) {
        zone.insideSince ??= now;
        if (!zone.occupiedByCorrectCube && now - zone.insideSince >= 300) {
          zone.occupiedByCorrectCube = true;
          zone.confirmedAt = now;
          audioManager.playStage4Confirm();
        }
      } else {
        zone.insideSince = null;
        zone.confirmedAt = null;
        zone.occupiedByCorrectCube = false;
      }

      this.updateRoom1TutorialStage4ZoneVisual(zone, now);
    }

    return (
      zones.length === 4 && zones.every((zone) => zone.occupiedByCorrectCube)
    );
  }

  activateRoom1TutorialStage4TestCube() {
    const cubes = this.room1TutorialStage4Cubes || [];

    for (const cube of cubes) {
      this.activateRoom1TutorialStage4Cube(cube);
    }
  }

  activateRoom1TutorialStage4Cube(cube) {
    if (!cube?.mesh || cube.activated) {
      return;
    }

    cube.activated = true;

    const mesh = cube.mesh;

    mesh.visible = true;

    // Размер берём прямо из геометрии.
    mesh.geometry.computeBoundingBox();

    const box = mesh.geometry.boundingBox;

    const sizeX = box.max.x - box.min.x;

    const sizeY = box.max.y - box.min.y;

    const sizeZ = box.max.z - box.min.z;

    // ==========================================
    // ВРЕМЕННЫЙ ПРУГИЙ МАТЕРИАЛ ДЛЯ ПАДЕНИЯ
    // ==========================================

    const dropMaterial = new CANNON.Material("room1Stage4DropCube");

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(dropMaterial, this.matStandard, {
        friction: 0.01,
        restitution: 0.65,

        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 3,
      }),
    );

    // ==========================================
    // ФИЗИЧЕСКОЕ ТЕЛО КУБА
    // ==========================================

    const body = new CANNON.Body({
      mass: 18,

      material: dropMaterial,

      position: new CANNON.Vec3(
        mesh.position.x,
        mesh.position.y,
        mesh.position.z,
      ),

      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.OBJECTS,

      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.SCENE |
        CONFIG.PHYSICS.GROUPS.OBJECTS |
        CONFIG.PHYSICS.GROUPS.TINY,
    });

    body.addShape(
      new CANNON.Box(new CANNON.Vec3(sizeX / 2, sizeY / 2, sizeZ / 2)),
    );

    // Копируем наклон меша.
    body.quaternion.copy(mesh.quaternion);

    body.fixedRotation = false;

    body.angularFactor = new CANNON.Vec3(1, 1, 1);

    body.linearDamping = 0.08;
    body.angularDamping = 0.1;

    body.sleepSpeedLimit = 0.03;
    body.sleepTimeLimit = 0.8;

    // Небольшое движение от угла к центру комнаты.
    body.velocity.set(-0.75, 0, -0.75);

    this.world.addBody(body);
    let hasLanded = false;

    body.addEventListener("collide", (event) => {
      if (hasLanded) return;

      const otherBody = event.body;

      if (!otherBody) return;

      const isFloor = otherBody.material === this.matStandard;

      if (!isFloor) return;

      hasLanded = true;
      // Первый удар должен выглядеть как брошенная игрушка.

      body.wakeUp();
    });

    body.userData = body.userData || {};

    body.userData.lastCubeImpactSoundTime = -Infinity;

    body.userData.allowDropImpactSound = true;

    this.attachCubeImpactSound(body, {
      objectMaterial: "rubber",
      pitchMultiplier: 1.0,
    });

    this.room1TutorialBodies.push(body);

    cube.body = body;

    this.pushableObjects.push({
      mesh,
      body,
      disableEdgeSpinDamping: true,
      slideResistance: 0,
      impactTurnSensitivity: 0.4,
      soundMaterial: "rubber",
      slideSound: true,

      rubberUntilSettled: true,
      settleTimer: 0,
    });

    body.wakeUp();

    console.log("[ROOM 1] Stage 4 test cube dropped.");
  }

 showRoom1TutorialGoal() {
  const goal = this.room1TutorialGoal;

  if (!goal) return;

  const wasVisible = goal.visible;

  goal.visible = true;
  goal.userData.active = true;

  // Звук только при фактическом появлении.

  if (!wasVisible) {

    audioManager.playFlameSpawn(
      goal.getWorldPosition(new THREE.Vector3())
    );

  }
}

  buildSecondRoom() {
    const roomW = 30;
    const roomD = 45; // Было 30. Удлиняем комнату примерно в 1.5 раза.
    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    // Передняя граница комнаты остаётся у лифта на z = 7.5.
    // При глубине 45 центр комнаты уходит дальше: 7.5 - 22.5 = -15.
    const frontZ = 7.5;
    const centerZ = -15.0;
    const backZ = frontZ - roomD; // -37.5

    // SCI-FI ПОЛ ВТОРОЙ КОМНАТЫ
    this.addSciFiFloor({
      width: roomW,
      depth: roomD,
      centerZ,

      panelSize: 5.0,

      baseColor: 0xaeb5b9,
      panelColor: 0xd9dfe2,

      seamColor: 0x4e5961,
      glowColor: 0xcdf6ff,
    });
    // ПОТОЛОК второй комнаты
    this.addTiledWall(
      roomW,
      roomD,
      new THREE.Vector3(0, this.ceilingY, centerZ),
      new THREE.Vector3(Math.PI / 2, 0, 0),
    );

    // ЛЕВАЯ СТЕНА С ЯЧЕЙКОЙ ДЛЯ БЕЛОГО КУБИКА
    this.buildRoom2LeftWallWithSocketVisual(wallH);

    // ПРАВАЯ СТЕНА КОМНАТЫ №2
    this.addPanelWall(
      roomD,
      wallH,
      new THREE.Vector3(15, wallCenterY, centerZ),
      new THREE.Vector3(0, -Math.PI / 2, 0),
    );

    // === ДАЛЬНЯЯ СТЕНА С ПРОЁМОМ ПОД НОВЫЙ ЛИФТ 2 → 3 ===//
    const exitElW = 7.5;
    const exitElH = 10.0;

    this.addPanelWallWithElevatorOpening({
      wallWidth: roomW,
      wallHeight: wallH,

      wallZ: backZ,
      rotationY: 0,

      openingWidth: exitElW,
      openingHeight: exitElH,

      reverseGrid: false,
    });

    // ПЕРЕДНЯЯ СТЕНА С ПРОЁМОМ ПОД СТАРТОВЫЙ ЛИФТ
    const elW = 7.5;
    const elH = 10.0;

    this.addPanelWallWithElevatorOpening({
      wallWidth: roomW,
      wallHeight: wallH,

      wallZ: frontZ,
      rotationY: Math.PI,

      openingWidth: elW,
      openingHeight: elH,

      reverseGrid: true,
    });

    // === СТАРТОВЫЙ ЛИФТ СЕКТОРА 2 ===
    //
    // После перехода игрок появляется внутри этой кабины,
    // а затем двери открываются в комнату.
    this.room2StartElevator = this.createRoomElevator({
      id: "room2_start",
      name: "Room2StartElevator",

      wall: "front_out",

      x: 0,
      z: frontZ,

      levelNumber: 2,
      elevatorRole: "start",
    });

    // Толкаемые блоки-ступеньки комнаты №2.
    this.buildRoom2PushableBlocks();

    // Финальная часть комнаты 2.
    // Полка-цель в правом углу комнаты.
    this.buildRoom2GoalShelfVisual();

    // === НОВЫЙ ВЫХОДНОЙ ЛИФТ КОМНАТЫ 2 → 3 ===
    // Стоит по центру дальней стены.
    // Кабина уходит наружу комнаты по -Z.
    this.room2ExitElevator = this.createRoomElevator({
      id: "room2_exit",
      name: "Room2ExitElevator",

      wall: "back",

      x: 0,
      z: backZ,

      levelNumber: 2,
      elevatorRole: "exit",
    });
  }

  getRoom2GoalShelfConfig() {
    const TILE = 2.5;

    return {
      TILE,

      // Размер верхней площадки полки: 2x2 плитки
      shelfW: TILE * 3, // по Z
      shelfD: TILE * 3, // по X (вылет в комнату)

      // Высота самой полки: 1 плитка
      shelfH: TILE * 0.7,

      // Белый кубик-цель на полке: 0.9x0.9x0.9 плитки
      markerSize: TILE * 0.9,

      // Верх полки на той же высоте, где был "пол" у ниши.
      topY: this.floorY + TILE * 3, // = 2.5 при floorY = -5

      // Если смотреть на стартовый лифт (передняя стена, z = 7.5),
      // полка должна быть в правом углу комнаты.
      // Значит она примыкает к правой стене x = 15
      // и к передней стене z = 7.5.
      rightWallX: 15.0,
      frontWallZ: 7.5,
    };
  }

  buildRoom2GoalShelfVisual() {
    const cfg = this.getRoom2GoalShelfConfig();

    const centerX = cfg.rightWallX - cfg.shelfD / 2;
    const centerY = cfg.topY - cfg.shelfH / 2;
    const centerZ = cfg.frontWallZ - cfg.shelfW / 2;

    // Верх полки — матовый тёмный пластик/резина.
    // На нём белый кубик будет хорошо виден, и не будет пересветов.
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x2f3438,
      roughness: 0.82,
      metalness: 0.05,
    });

    // Боковины — чуть более металлический графит.
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x3f464d,
      roughness: 0.62,
      metalness: 0.22,
    });

    // Низ делаем темнее, чтобы полка визуально не светилась снизу.
    const bottomMat = new THREE.MeshStandardMaterial({
      color: 0x202428,
      roughness: 0.9,
      metalness: 0.05,
    });

    // Порядок материалов для BoxGeometry:
    // +X, -X, +Y, -Y, +Z, -Z
    const shelfMaterials = [
      sideMat,
      sideMat,
      topMat,
      bottomMat,
      sideMat,
      sideMat,
    ];

    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.shelfD, cfg.shelfH, cfg.shelfW),
      shelfMaterials,
    );

    shelf.name = "Room2GoalShelf";
    shelf.position.set(centerX, centerY, centerZ);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    shelf.userData.skipWallMaterialUpdate = true;

    this.registerMesh(shelf);

    // Тонкая светлая окантовка сверху, чтобы платформа читалась как цель.
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xbfc7cc,
      roughness: 0.45,
      metalness: 0.25,
    });

    const rimThickness = 0.08;
    const rimHeight = 0.08;
    const rimY = cfg.topY + 0.045;

    const createRim = (name, size, pos) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size.x, size.y, size.z),
        rimMat,
      );

      mesh.name = name;
      mesh.position.copy(pos);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      this.registerMesh(mesh);
      return mesh;
    };

    // Передняя планка
    createRim(
      "Room2GoalShelf_RimFront",
      new THREE.Vector3(cfg.shelfD, rimHeight, rimThickness),
      new THREE.Vector3(
        centerX,
        rimY,
        centerZ - cfg.shelfW / 2 + rimThickness / 2,
      ),
    );

    // Левая планка
    createRim(
      "Room2GoalShelf_RimLeft",
      new THREE.Vector3(rimThickness, rimHeight, cfg.shelfW),
      new THREE.Vector3(
        centerX - cfg.shelfD / 2 + rimThickness / 2,
        rimY,
        centerZ,
      ),
    );

    // Правая планка у стены
    createRim(
      "Room2GoalShelf_RimRight",
      new THREE.Vector3(rimThickness, rimHeight, cfg.shelfW),
      new THREE.Vector3(
        centerX + cfg.shelfD / 2 - rimThickness / 2,
        rimY,
        centerZ,
      ),
    );

    // Задняя планка у стены
    createRim(
      "Room2GoalShelf_RimBack",
      new THREE.Vector3(cfg.shelfD, rimHeight, rimThickness),
      new THREE.Vector3(
        centerX,
        rimY,
        centerZ + cfg.shelfW / 2 - rimThickness / 2,
      ),
    );
    // ==========================================
    // ДЕКОРАТИВНАЯ ОПОРА ПОЛКИ — 2 ШТАНГИ К ЗАДНЕЙ СТЕНЕ
    // ==========================================

    const supportGroup = new THREE.Group();
    supportGroup.name = "Room2GoalShelfSupport";

    // Светлый металл для штанг
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0xb7c0c8,

      roughness: 0.3,
      metalness: 0.88,

      dithering: true,
    });

    // Чуть темнее для креплений
    const mountMat = new THREE.MeshStandardMaterial({
      color: 0x7f8991,

      roughness: 0.4,
      metalness: 0.76,

      dithering: true,
    });

    const shelfBottomY = cfg.topY - cfg.shelfH;

    const wallX = centerX + cfg.shelfD / 2;
    const wallZ = centerZ + cfg.shelfW / 2;

    const shelfMinX = centerX - cfg.shelfD / 2;
    const shelfMinZ = centerZ - cfg.shelfW / 2;

    // ------------------------------------------
    // ПАРАМЕТРЫ ШТАНГ
    // ------------------------------------------

    // Теперь штанги идут вдоль Z
    // и крепятся к задней стене (+Z).
    const rodRadius = 0.13;

    // Небольшой отступ от задней стены,
    // чтобы крепление не "врезалось" некрасиво.
    const rodWallInset = 0.22;

    // Насколько штанга доходит до открытого края полки.
    const rodFrontInset = 0.55;

    // Начало и конец вдоль Z
    const rodStartZ = shelfMinZ + rodFrontInset;
    const rodEndZ = wallZ - rodWallInset;

    const rodLength = rodEndZ - rodStartZ;
    const rodCenterZ = (rodStartZ + rodEndZ) / 2;

    // Штанги должны почти касаться низа полки.
    // Ставим их так, чтобы верх цилиндра был почти вплотную снизу.
    const rodY = shelfBottomY - rodRadius + 0.015;

    // Положение двух штанг по X
    const rodX1 = centerX - cfg.shelfD * 0.18;
    const rodX2 = centerX + cfg.shelfD * 0.18;

    // ------------------------------------------
    // ШТАНГА 1
    // ------------------------------------------
    const rod1 = new THREE.Mesh(
      new THREE.CylinderGeometry(rodRadius, rodRadius, rodLength, 20),
      rodMat,
    );

    // Cylinder по умолчанию идёт по Y,
    // поворачиваем вдоль Z.
    rod1.rotation.x = Math.PI / 2;

    rod1.position.set(rodX1, rodY, rodCenterZ);

    rod1.userData.skipWallMaterialUpdate = true;
    supportGroup.add(rod1);

    // ------------------------------------------
    // ШТАНГА 2
    // ------------------------------------------
    const rod2 = new THREE.Mesh(
      new THREE.CylinderGeometry(rodRadius, rodRadius, rodLength, 20),
      rodMat,
    );

    rod2.rotation.x = Math.PI / 2;

    rod2.position.set(rodX2, rodY, rodCenterZ);

    rod2.userData.skipWallMaterialUpdate = true;
    supportGroup.add(rod2);

    // ------------------------------------------
    // КРЕПЛЕНИЕ 1 НА ЗАДНЕЙ СТЕНЕ
    // ------------------------------------------
    const mount1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.22, 0.16),
      mountMat,
    );

    mount1.position.set(rodX1, rodY, wallZ - 0.08);

    mount1.userData.skipWallMaterialUpdate = true;
    supportGroup.add(mount1);

    // ------------------------------------------
    // КРЕПЛЕНИЕ 2 НА ЗАДНЕЙ СТЕНЕ
    // ------------------------------------------
    const mount2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.22, 0.16),
      mountMat,
    );

    mount2.position.set(rodX2, rodY, wallZ - 0.08);

    mount2.userData.skipWallMaterialUpdate = true;
    supportGroup.add(mount2);

    // ------------------------------------------
    // ВЕРХНИЕ КОНТАКТНЫЕ ПЛОЩАДКИ
    // Чтобы было видно, что штанги реально упираются в полку.
    // ------------------------------------------
    const contactPadY = shelfBottomY - 0.03;

    const contactPad1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.06, 0.5),
      mountMat,
    );

    contactPad1.position.set(rodX1, contactPadY, centerZ + cfg.shelfW * 0.12);

    contactPad1.userData.skipWallMaterialUpdate = true;
    supportGroup.add(contactPad1);

    const contactPad2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.06, 0.5),
      mountMat,
    );

    contactPad2.position.set(rodX2, contactPadY, centerZ + cfg.shelfW * 0.12);

    contactPad2.userData.skipWallMaterialUpdate = true;
    supportGroup.add(contactPad2);

    this.registerMesh(supportGroup);

    // ==========================================
    // КРАСНЫЙ КУБ — У ОТКРЫТОГО КРАЯ ПОЛКИ
    // ==========================================

    const cubeHalf = cfg.markerSize / 2;

    // Небольшой безопасный отступ,
    // чтобы куб не сваливался сам.
    const cubeEdgeMargin = 0.7;

    // Полка находится в правом переднем углу.
    // Открытый угол для игрока — направление -X / -Z.
    const cubeX = centerX - cfg.shelfD / 2 + cubeHalf + cubeEdgeMargin;

    const cubeZ = centerZ - cfg.shelfW / 2 + cubeHalf + cubeEdgeMargin;

    this.createRoom2GoalMarkerCube(cubeX, cubeZ, cfg.topY);
  }

  createRedMetalCubeTexture() {
    const canvas = document.createElement("canvas");

    canvas.width = 512;
    canvas.height = 512;

    const ctx = canvas.getContext("2d");

    // ==========================================
    // БАЗОВЫЙ КРАСНЫЙ МЕТАЛЛ
    // ==========================================

    const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);

    gradient.addColorStop(0.0, "#A61F24");
    gradient.addColorStop(0.18, "#D53138");
    gradient.addColorStop(0.5, "#F04A50");
    gradient.addColorStop(0.82, "#D53138");
    gradient.addColorStop(1.0, "#95191E");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // ==========================================
    // ШЛИФОВКА МЕТАЛЛА
    // ==========================================

    for (let y = 0; y < canvas.height; y += 2) {
      const alpha = 0.025 + Math.random() * 0.035;

      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.fillRect(0, y, canvas.width, 1);
    }

    for (let y = 1; y < canvas.height; y += 4) {
      const alpha = 0.015 + Math.random() * 0.018;

      ctx.fillStyle = `rgba(40,0,0,${alpha})`;
      ctx.fillRect(0, y, canvas.width, 1);
    }

    // Несколько очень слабых царапин
    for (let i = 0; i < 35; i++) {
      const y = Math.random() * canvas.height;
      const x = Math.random() * canvas.width;
      const length = 20 + Math.random() * 100;

      ctx.strokeStyle = "rgba(255,210,210,0.05)";
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(Math.min(canvas.width, x + length), y);
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;

    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;

    texture.repeat.set(1.4, 1.4);

    texture.needsUpdate = true;

    return texture;
  }

  createRoom2GoalMarkerCube(centerX, centerZ, shelfTopY) {
    const cfg = this.getRoom2GoalShelfConfig();

    const size = cfg.markerSize;
    const half = size / 2;

    const redMetalTexture = this.createRedMetalCubeTexture();

    const markerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,

      map: redMetalTexture,

      metalness: 0.72,
      roughness: 0.32,

      dithering: true,
    });

    const marker = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, size),
      markerMat,
    );

    marker.name = "Room2GoalMarkerCube";

    // ==========================================
    // МЕТАЛЛИЧЕСКИЕ РЁБРА ПО КРАЯМ КУБА
    // ==========================================

    const edgeMat = new THREE.MeshStandardMaterial({
      // Светлый алюминий
      color: 0xc4c9cc,

      metalness: 0.88,
      roughness: 0.3,

      dithering: true,
    });

    const edgeThickness = 0.11;

    // Рёбра немного выступают наружу,
    // поэтому визуально куб выглядит более массивным.
    const edgeLength = size + edgeThickness * 0.35;

    const addEdge = (name, sx, sy, sz, x, y, z) => {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), edgeMat);

      edge.name = name;
      edge.position.set(x, y, z);

      edge.castShadow = true;
      edge.receiveShadow = true;
      edge.userData.skipWallMaterialUpdate = true;

      marker.add(edge);

      return edge;
    };

    const h = size / 2;

    // ==========================================
    // 4 РЕБРА ВДОЛЬ X
    // ==========================================

    for (const y of [-h, h]) {
      for (const z of [-h, h]) {
        addEdge(
          "GoalCube_Edge_X",
          edgeLength,
          edgeThickness,
          edgeThickness,
          0,
          y,
          z,
        );
      }
    }

    // ==========================================
    // 4 РЕБРА ВДОЛЬ Y
    // ==========================================

    for (const x of [-h, h]) {
      for (const z of [-h, h]) {
        addEdge(
          "GoalCube_Edge_Y",
          edgeThickness,
          edgeLength,
          edgeThickness,
          x,
          0,
          z,
        );
      }
    }

    // ==========================================
    // 4 РЕБРА ВДОЛЬ Z
    // ==========================================

    for (const x of [-h, h]) {
      for (const y of [-h, h]) {
        addEdge(
          "GoalCube_Edge_Z",
          edgeThickness,
          edgeThickness,
          edgeLength,
          x,
          y,
          0,
        );
      }
    }

    // Ставим кубик чуть выше физической верхней площадки полки,
    // чтобы он не пересекался с ней при старте.
    marker.position.set(centerX, shelfTopY + half + 0.08, centerZ);

    marker.castShadow = true;
    marker.receiveShadow = true;
    marker.userData.skipWallMaterialUpdate = true;

    this.registerMesh(marker);

    const body = new CANNON.Body({
      mass: 90,
      material: this.matBox,
      position: new CANNON.Vec3(
        marker.position.x,
        marker.position.y,
        marker.position.z,
      ),
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.OBJECTS,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.SCENE |
        CONFIG.PHYSICS.GROUPS.OBJECTS |
        CONFIG.PHYSICS.GROUPS.TINY,
    });

    const physicsHalf = half + edgeThickness / 2;

    body.addShape(
      new CANNON.Box(new CANNON.Vec3(physicsHalf, physicsHalf, physicsHalf)),
    );

    body.linearDamping = 0.18;
    body.angularDamping = 0.48;
    body.sleepSpeedLimit = 0.03;
    body.sleepTimeLimit = 0.8;

    this.addBody(body);
    this.attachCubeImpactSound(body, {
      objectMaterial: "metal",
      soundTag: "red_cube",
      pitchMultiplier: 0.95,
      minImpactSpeed: 0.9,
    });

    if (!this.pushableObjects) {
      this.pushableObjects = [];
    }

    this.pushableObjects.push({
      mesh: marker,
      body,
      slideSound: true,
      soundMaterial: "red_cube",
    });

    // Сохраняем ссылку на кубик.
    // Потом по нему будем проверять активацию гнезда.
    this.room2GoalMarkerMesh = marker;
    this.room2GoalMarkerBody = body;

    return { mesh: marker, body };
  }

  buildRoom2GoalShelfPhysics() {
    const cfg = this.getRoom2GoalShelfConfig();

    const centerX = cfg.rightWallX - cfg.shelfD / 2;
    const centerY = cfg.topY - cfg.shelfH / 2;
    const centerZ = cfg.frontWallZ - cfg.shelfW / 2;

    // === ОСНОВНОЙ КОРПУС ПОЛКИ ===
    const shelfBase = this.createPhysicsWall(
      centerX,
      centerY,
      centerZ,
      cfg.shelfD / 2,
      cfg.shelfH / 2,
      cfg.shelfW / 2,
      this.matBox,
    );
    shelfBase.userData = { surfaceMaterial: "metal" };

    // === ТОНКАЯ ЦЕПКАЯ ВЕРХНЯЯ ПЛОЩАДКА ===
    const topInset = 0.18;
    const topThickness = 0.04;
    const topGap = 0.01;

    const shelfTop = this.createPhysicsWall(
      centerX,
      cfg.topY + topGap + topThickness / 2,
      centerZ,
      cfg.shelfD / 2 - topInset,
      topThickness / 2,
      cfg.shelfW / 2 - topInset,
      this.matBoxTop,
    );
    shelfTop.userData = { surfaceMaterial: "metal" };
  }

  isRoom2GoalCubeInSocket() {
    if (!this.room2GoalMarkerBody) return false;

    const cfg = this.getRoom2LeftWallSocketConfig();
    const p = this.room2GoalMarkerBody.position;

    // Кубик должен находиться внутри ячейки левой стены.
    // Делаем проверку чуть мягче, чтобы не требовать идеального центра.
    const insideX = p.x <= cfg.wallX - 0.15 && p.x >= cfg.socketBackX - 0.35;

    const insideZ =
      p.z >= cfg.socketZMin + 0.15 && p.z <= cfg.socketZMax - 0.15;

    const insideY = p.y >= this.floorY + 0.4 && p.y <= cfg.socketTopY + 0.35;

    return insideX && insideZ && insideY;
  }

  updateRoom2SocketPulse(dt) {
    if (this.currentRoomId !== 2) return;
    if (!this.room2SocketFloorMaterial) return;

    const minIntensity = 0.04;
    const maxIntensity = 0.42;

    // Интенсивность реального света.
    const minLightIntensity = 0.0;
    const maxLightIntensity = 0.75;

    // ==========================================
    // ЗАДАНИЕ УЖЕ ВЫПОЛНЕНО
    // ==========================================

    if (this.room2PuzzleSolved) {
      // Дно возвращаем в спокойное бордовое состояние.
      this.room2SocketFloorMaterial.emissiveIntensity = minIntensity;

      // Настоящее свечение полностью выключаем.
      if (this.room2SocketGlowLight) {
        this.room2SocketGlowLight.intensity = 0;
      }

      return;
    }

    // ==========================================
    // ЖДЁМ СТАРТОВЫЙ ЛИФТ
    // ==========================================

    const startElevator = this.getRoomElevator("room2_start");

    if (!startElevator) {
      this.room2SocketFloorMaterial.emissiveIntensity = minIntensity;

      if (this.room2SocketGlowLight) {
        this.room2SocketGlowLight.intensity = 0;
      }

      return;
    }

    // Сначала убеждаемся, что двери действительно открывались.
    if (startElevator.openState > 0.9) {
      this.room2SocketSawStartElevatorOpen = true;
    }

    // После открытия ждём полного закрытия.
    if (
      this.room2SocketSawStartElevatorOpen &&
      !this.room2SocketCountdownStarted &&
      startElevator.targetOpenState === 0.0 &&
      startElevator.openState < 0.03
    ) {
      this.room2SocketCountdownStarted = true;
      this.room2SocketPulseTime = 0;
    }

    // Пока лифт ещё не завершил цикл —
    // никакой подсказки.
    if (!this.room2SocketCountdownStarted) {
      this.room2SocketFloorMaterial.emissiveIntensity = minIntensity;

      if (this.room2SocketGlowLight) {
        this.room2SocketGlowLight.intensity = 0;
      }

      return;
    }

    // ==========================================
    // 10 СЕКУНД БЕЗ ПОДСКАЗКИ
    // ==========================================

    this.room2SocketPulseTime += dt;

    const pulseDelay = 10.0;

    if (this.room2SocketPulseTime < pulseDelay) {
      this.room2SocketFloorMaterial.emissiveIntensity = minIntensity;

      if (this.room2SocketGlowLight) {
        this.room2SocketGlowLight.intensity = 0;
      }

      return;
    }

    // ==========================================
    // ПУЛЬСАЦИЯ
    // ==========================================

    const pulseTime = this.room2SocketPulseTime - pulseDelay;

    const pulse =
      0.5 + 0.5 * Math.sin(pulseTime * ((Math.PI * 2) / 2.8) - Math.PI / 2);

    // Пульсирует сама поверхность.
    this.room2SocketFloorMaterial.emissiveIntensity = THREE.MathUtils.lerp(
      minIntensity,
      maxIntensity,
      pulse,
    );

    // И одновременно реальный красный свет.
    if (this.room2SocketGlowLight) {
      this.room2SocketGlowLight.intensity = THREE.MathUtils.lerp(
        minLightIntensity,
        maxLightIntensity,
        pulse,
      );
    }
  }

  updateRoom2Puzzle() {
    if (this.currentRoomId !== 2) {
      return;
    }

    // Callback должен сработать только один раз
    // за текущее прохождение комнаты.
    if (this.room2PuzzleSolved) {
      return;
    }

    // ==========================================
// TEST — КУБ СРАЗУ В ЯЧЕЙКЕ ROOM 2
// УДАЛИТЬ ПОСЛЕ ТЕСТИРОВАНИЯ
// ==========================================

const testRoom2 = false;

if (testRoom2 && this.room2GoalMarkerBody) {
  const cfg = this.getRoom2LeftWallSocketConfig();
  const body = this.room2GoalMarkerBody;

  body.position.set(
    cfg.wallX - 1.25,
    this.floorY + 0.45,
    cfg.socketZ
  );

  body.quaternion.set(0, 0, 0, 1);
  body.velocity.set(0, 0, 0);
  body.angularVelocity.set(0, 0, 0);
  body.aabbNeedsUpdate = true;
  body.wakeUp();
}

// ==========================================
// END TEST
// ==========================================

    if (!this.isRoom2GoalCubeInSocket()) {
      return;
    }
    this.room2PuzzleSolved = true;

    // Создаём пламя завершения головоломки.
    const socket = this.getRoom2LeftWallSocketConfig();

    this.room2CompletionFlame = this.createRoomMarker({
     x: socket.wallX + 7.5,
      z: socket.socketZ,
      surfaceY: this.floorY,
      type: "goal",
      powerHalo: true,
    });

    audioManager?.playFlameSpawn(
      this.room2CompletionFlame.position
    );

    if (typeof this.onRoom2PuzzleSolved === "function") {
      this.onRoom2PuzzleSolved();
    } else {
      console.warn(
        "[ROOM 2] Puzzle solved, but onRoom2PuzzleSolved callback is missing.",
      );
    }

    console.log("[ROOM 2] Cube socket activated. Exit elevator unlocked.");
  }

  getRoom2LeftWallSocketConfig() {
    const TILE = 2.5;

    // Левая несущая стена комнаты №2.
    const wallX = -15.0;

    // Физическая стена чуть снаружи комнаты:
    // раньше она была x = -16, halfX = 1.
    const wallBodyX = -16.0;
    const wallHalfX = 1.0;

    const roomFrontZ = 7.5;
    const roomBackZ = -37.5;

    // Отверстие ставим в левой несущей стене, рядом с проходом у перегородки.
    const socketFrameThickness = 0.05;

    // Сдвигаем всю ячейку чуть вправо по стене,
    // чтобы левый край рамки лёг по шву панели.
    const socketShiftRight = socketFrameThickness;

    const socketZ = -13.75 - socketShiftRight;

    // Размер отверстия: 1x1 плитка.
    const socketSize = TILE;

    // Глубина ячейки в стену.
    const socketDepth = TILE;

    const socketZMin = socketZ - socketSize / 2;
    const socketZMax = socketZ + socketSize / 2;

    const socketBottomY = this.floorY;
    const socketTopY = this.floorY + socketSize;
    const socketCenterY = this.floorY + socketSize / 2;

    // Ячейка уходит наружу за левую стену, в минус по X.
    const socketCenterX = wallX - socketDepth / 2;
    const socketBackX = wallX - socketDepth;

    return {
      TILE,

      wallX,
      wallBodyX,
      wallHalfX,

      roomFrontZ,
      roomBackZ,

      socketZ,
      socketSize,
      socketDepth,

      socketFrameThickness,
      socketShiftRight,

      socketZMin,
      socketZMax,

      socketBottomY,
      socketTopY,
      socketCenterY,

      socketCenterX,
      socketBackX,
    };
  }

  buildRoom2LeftWallWithSocketVisual(wallH) {
    const cfg = this.getRoom2LeftWallSocketConfig();
    const wallCenterY = this.floorY + wallH / 2;
    // ==========================================
    // ОБЩАЯ СЕТКА ПАНЕЛЕЙ ДЛЯ ЛЕВОЙ СТЕНЫ
    // ==========================================
    //
    // Важно:
    // эта стена повёрнута на Math.PI / 2,
    // поэтому для неё удобнее считать сетку
    // от ПЕРЕДНЕГО края стены (roomFrontZ),
    // а не от дальнего.
    //
    // Тогда все 3 куска стены будут ссылаться
    // на одну и ту же 45-единичную сетку.
    const frontGridOriginZ = cfg.roomFrontZ;

    // === ЛЕВАЯ СТЕНА ВОКРУГ ОТВЕРСТИЯ ===

    // Участок стены от дальней стены до отверстия
    const backLen = cfg.socketZMin - cfg.roomBackZ;
    const backCenterZ = cfg.roomBackZ + backLen / 2;

    if (backLen > 0.01) {
      const backGridStart = frontGridOriginZ - cfg.socketZMin;

      this.addPanelWall(
        backLen,
        wallH,
        new THREE.Vector3(cfg.wallX, wallCenterY, backCenterZ),
        new THREE.Vector3(0, Math.PI / 2, 0),

        backGridStart,
      );
    }
    // Участок стены от отверстия до передней стены
    const frontLen = cfg.roomFrontZ - cfg.socketZMax;
    const frontCenterZ = cfg.socketZMax + frontLen / 2;

    if (frontLen > 0.01) {
      const frontGridStart = 0;

      this.addPanelWall(
        frontLen,
        wallH,
        new THREE.Vector3(cfg.wallX, wallCenterY, frontCenterZ),
        new THREE.Vector3(0, Math.PI / 2, 0),

        frontGridStart,
      );
    }

    // Часть стены над отверстием
    const topH = this.ceilingY - cfg.socketTopY;
    const topCenterY = cfg.socketTopY + topH / 2;

    if (topH > 0.01) {
      const topGridStart = frontGridOriginZ - cfg.socketZMax;

      this.addPanelWall(
        cfg.socketSize,
        topH,
        new THREE.Vector3(cfg.wallX, topCenterY, cfg.socketZ),
        new THREE.Vector3(0, Math.PI / 2, 0),

        topGridStart,
      );
    }
    // === ВНУТРЕННОСТИ ЯЧЕЙКИ ===

    // Общий стиль для внутренних стенок ячейки.
    // Светлый гладкий тех-материал без плитки.
    const socketInnerWallStyle = {
      color: 0xdfe4e7,
      roughness: 0.42,
      metalness: 0.08,
    };

    const socketInnerCeilingStyle = {
      color: 0xcfd6db,
      roughness: 0.48,
      metalness: 0.1,
    };

    const socketFloorStyle = {
      // Глубокий бордовый основной цвет.
      color: 0x68151a,

      roughness: 0.58,
      metalness: 0.02,

      // Тоже тёмно-красное свечение,
      // чтобы даже максимум не уходил в ярко-алый.
      emissive: 0xa81218,
      emissiveIntensity: 0.04,
    };
    // Задняя стенка ячейки
    this.addPlainSurface(
      cfg.socketSize,
      cfg.socketSize,
      new THREE.Vector3(cfg.socketBackX - 0.03, cfg.socketCenterY, cfg.socketZ),
      new THREE.Vector3(0, Math.PI / 2, 0),
      socketInnerWallStyle,
    );

    // Дальняя внутренняя боковина ячейки
    this.addPlainSurface(
      cfg.socketDepth,
      cfg.socketSize,
      new THREE.Vector3(cfg.socketCenterX, cfg.socketCenterY, cfg.socketZMin),
      new THREE.Vector3(0, 0, 0),
      socketInnerWallStyle,
    );

    // Ближняя внутренняя боковина ячейки
    this.addPlainSurface(
      cfg.socketDepth,
      cfg.socketSize,
      new THREE.Vector3(cfg.socketCenterX, cfg.socketCenterY, cfg.socketZMax),
      new THREE.Vector3(0, Math.PI, 0),
      socketInnerWallStyle,
    );

    // Потолок ячейки
    this.addPlainSurface(
      cfg.socketDepth,
      cfg.socketSize,
      new THREE.Vector3(cfg.socketCenterX, cfg.socketTopY, cfg.socketZ),
      new THREE.Vector3(Math.PI / 2, 0, Math.PI / 2),
      socketInnerCeilingStyle,
    );

    // Красный квадрат на дне ячейки
    const socketFloor = this.addPlainSurface(
      cfg.socketDepth,
      cfg.socketSize,
      new THREE.Vector3(cfg.socketCenterX, this.floorY + 0.01, cfg.socketZ),
      new THREE.Vector3(-Math.PI / 2, 0, Math.PI / 2),
      socketFloorStyle,
    );

    // Сохраняем материал, чтобы затем мягко пульсировать emissiveIntensity.
    this.room2SocketFloorMaterial = socketFloor.material;
    this.room2SocketPulseTime = 0;

    // ==========================================
    // МЯГКОЕ КРАСНОЕ СВЕЧЕНИЕ НАД ЯЧЕЙКОЙ
    // ==========================================

    const socketGlowLight = new THREE.PointLight(
      0xff2630, // красный оттенок
      0.0, // интенсивность управляется пульсацией
      3.2, // радиус действия
      2.0, // затухание
    );

    socketGlowLight.name = "Room2SocketGlowLight";

    // Ставим источник немного выше красного дна,
    // внутри самой ячейки.
    socketGlowLight.position.set(
      cfg.socketCenterX,
      this.floorY + 0.35,
      cfg.socketZ,
    );

    socketGlowLight.castShadow = false;

    this.room2SocketGlowLight = socketGlowLight;

    // Добавляем в группу текущей комнаты,
    // чтобы свет автоматически удалялся при смене сектора.
    this.registerMesh(socketGlowLight);

    this.room2SocketSawStartElevatorOpen = false;
    this.room2SocketCountdownStarted = false;
    // ==========================================
    // П-ОБРАЗНАЯ СЕРАЯ РАМКА У ВХОДА В ЯЧЕЙКУ
    // ==========================================

    const socketFrameStyle = {
      color: 0x899196,
      roughness: 0.46,
      metalness: 0.12,
    };

    const frameThickness = cfg.socketFrameThickness ?? 0.14;

    // Чуть выдвигаем рамку в сторону комнаты,
    // чтобы она лежала поверх стены.
    const frameFrontX = cfg.wallX + 0.012;

    // Высота боковых стоек:
    // от пола ячейки до верхнего внешнего края рамки.
    const sideFrameHeight = cfg.socketSize + frameThickness;
    const sideFrameCenterY = this.floorY + sideFrameHeight / 2;

    // Левая вертикальная стойка
    this.addPlainSurface(
      frameThickness,
      sideFrameHeight,
      new THREE.Vector3(
        frameFrontX,
        sideFrameCenterY,
        cfg.socketZMin - frameThickness / 2,
      ),
      new THREE.Vector3(0, Math.PI / 2, 0),
      socketFrameStyle,
    );

    // Правая вертикальная стойка
    this.addPlainSurface(
      frameThickness,
      sideFrameHeight,
      new THREE.Vector3(
        frameFrontX,
        sideFrameCenterY,
        cfg.socketZMax + frameThickness / 2,
      ),
      new THREE.Vector3(0, Math.PI / 2, 0),
      socketFrameStyle,
    );

    // Верхняя перекладина
    this.addPlainSurface(
      cfg.socketSize + frameThickness * 2,
      frameThickness,
      new THREE.Vector3(
        frameFrontX,
        cfg.socketTopY + frameThickness / 2,
        cfg.socketZ,
      ),
      new THREE.Vector3(0, Math.PI / 2, 0),
      socketFrameStyle,
    );
  }

  buildRoom2LeftWallWithSocketPhysics(wallH, wallCenterY) {
    const cfg = this.getRoom2LeftWallSocketConfig();

    // Участок стены от дальней стены до отверстия
    const backLen = cfg.socketZMin - cfg.roomBackZ;
    const backCenterZ = cfg.roomBackZ + backLen / 2;

    if (backLen > 0.01) {
      this.createPhysicsWall(
        cfg.wallBodyX,
        wallCenterY,
        backCenterZ,
        cfg.wallHalfX,
        wallH / 2,
        backLen / 2,
        this.matStandard,
      );
    }

    // Участок стены от отверстия до передней стены
    const frontLen = cfg.roomFrontZ - cfg.socketZMax;
    const frontCenterZ = cfg.socketZMax + frontLen / 2;

    if (frontLen > 0.01) {
      this.createPhysicsWall(
        cfg.wallBodyX,
        wallCenterY,
        frontCenterZ,
        cfg.wallHalfX,
        wallH / 2,
        frontLen / 2,
        this.matStandard,
      );
    }

    // Верхняя часть стены над отверстием
    const topH = this.ceilingY - cfg.socketTopY;
    const topCenterY = cfg.socketTopY + topH / 2;

    if (topH > 0.01) {
      this.createPhysicsWall(
        cfg.wallBodyX,
        topCenterY,
        cfg.socketZ,
        cfg.wallHalfX,
        topH / 2,
        cfg.socketSize / 2,
        this.matStandard,
      );
    }

    // Задний ограничитель ячейки.
    // Кубик заедет внутрь, но не пролетит наружу за стену.
    this.createPhysicsWall(
      cfg.socketBackX - 0.05,
      cfg.socketCenterY,
      cfg.socketZ,
      0.05,
      cfg.socketSize / 2,
      cfg.socketSize / 2,
      this.matStandard,
    );

    // Дальняя внутренняя стенка ячейки
    this.createPhysicsWall(
      cfg.socketCenterX,
      cfg.socketCenterY,
      cfg.socketZMin - 0.05,
      cfg.socketDepth / 2,
      cfg.socketSize / 2,
      0.05,
      this.matStandard,
    );

    // Ближняя внутренняя стенка ячейки
    this.createPhysicsWall(
      cfg.socketCenterX,
      cfg.socketCenterY,
      cfg.socketZMax + 0.05,
      cfg.socketDepth / 2,
      cfg.socketSize / 2,
      0.05,
      this.matStandard,
    );

    // Потолок ячейки
    this.createPhysicsWall(
      cfg.socketCenterX,
      cfg.socketTopY + 0.05,
      cfg.socketZ,
      cfg.socketDepth / 2,
      0.05,
      cfg.socketSize / 2,
      this.matStandard,
    );

    // Физический пол ячейки.
    // Без него белый кубик проваливается сквозь визуальный белый квадрат.
    this.createPhysicsWall(
      cfg.socketCenterX,
      this.floorY - 0.04,
      cfg.socketZ,
      cfg.socketDepth / 2,
      0.04,
      cfg.socketSize / 2,
      this.matStandard,
    );
  }

  getElevatorStyle() {
    // Единый стиль для всех лифтов.
    // Базовые размеры единого шаблона лифта.
    return {
      doorW: 3.8,
      doorH: 10.0,
      doorD: 0.4,

      // Старая простая рама.
      frameOuterW: 8.1,
      frameSideW: 0.6,
      frameThinH: 0.1,

      closedOffset: 1.9,

      // Створки уходят немного дальше за боковые стойки рамы,
      // чтобы их светлые внутренние края не выглядывали в проём.
      openOffset: 5.25,

      // Размеры кабины.
      cabinDepth: 5.0,
      cabinW: 7.5,
      cabinH: 10.0,

      // Материалы лифта.
      doorColor: 0xd6dbe0,
      seamColor: 0x3e4449,
      frameColor: 0x333333,

      cabinWallColor: 0xd9dde0,
      cabinFloorColor: 0x4b5256,

      // Потолок.
      cabinCeilingColor: 0xd4d9dd,

      // Металлические декоративные элементы.
      cabinTrimColor: 0xa2aab0,

      // Светлая внутренняя потолочная/стеновая кассета.
      cabinPanelColor: 0xe3e7ea,
    };
  }

  createElevatorWallGradientTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;

    const ctx = canvas.getContext("2d");

    // ==========================================
    // БАЗОВЫЙ ГРАДИЕНТ
    // ==========================================
    //
    // Делаем мягкий металлический переход:
    // светлее по центру, темнее по краям.
    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);

    // Делаем стены заметно светлее — ближе к цвету плинтусов.
    grad.addColorStop(0.0, "#C9D1D6");
    grad.addColorStop(0.22, "#D9E0E4");
    grad.addColorStop(0.5, "#EEF2F4");
    grad.addColorStop(0.78, "#D9E0E4");
    grad.addColorStop(1.0, "#C9D1D6");

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // ==========================================
    // ЭФФЕКТ ШЛИФОВАННОГО МЕТАЛЛА
    // ==========================================
    //
    // Очень лёгкие горизонтальные штрихи.
    // Не делаем их слишком контрастными.
    for (let y = 0; y < canvas.height; y += 2) {
      const alpha = 0.016 + Math.random() * 0.02;
      const shift = Math.floor(Math.random() * 18) - 9;

      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.fillRect(0, y, canvas.width + shift, 1);
    }

    for (let y = 1; y < canvas.height; y += 4) {
      const alpha = 0.008 + Math.random() * 0.012;

      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      ctx.fillRect(0, y, canvas.width, 1);
    }

    const texture = new THREE.CanvasTexture(canvas);

    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.RepeatWrapping;

    // Повторяем по высоте, чтобы шлифовка выглядела плотнее.
    texture.repeat.set(1, 2);

    texture.needsUpdate = true;

    return texture;
  }

  createElevatorDoorCircuitPngTextures() {
    const loader = new THREE.TextureLoader();

    const setupTexture = (texture, mirrorX = false) => {
      texture.colorSpace = THREE.SRGBColorSpace;

      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;

      // Показываем ВЕСЬ PNG на створке.
      texture.repeat.set(mirrorX ? -1 : 1, 1);
      texture.offset.set(mirrorX ? 1 : 0, 0);

      texture.anisotropy = 4;

      return texture;
    };

    const left = setupTexture(loader.load("Image/elevator-circuit.png"), false);
    const right = setupTexture(loader.load("Image/elevator-circuit.png"), true);

    return { left, right };
  }

  createElevatorDoorCircuitTextures(flipX = false) {
    const size = 1024;

    const baseCanvas = document.createElement("canvas");
    baseCanvas.width = size;
    baseCanvas.height = size;
    const baseCtx = baseCanvas.getContext("2d");

    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = size;
    glowCanvas.height = size;
    const glowCtx = glowCanvas.getContext("2d");

    const mapX = (x) => (flipX ? size - x : x);

    const drawRoundedTrack = (
      ctx,
      points,
      width,
      color,
      alpha = 1,
      radius = 28,
      shadowBlur = 0,
      shadowColor = color,
    ) => {
      if (!points || points.length < 2) return;

      const pts = points.map(([x, y]) => [mapX(x), y]);

      ctx.save();
      ctx.beginPath();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;

      if (shadowBlur > 0) {
        ctx.shadowBlur = shadowBlur;
        ctx.shadowColor = shadowColor;
      }

      ctx.moveTo(pts[0][0], pts[0][1]);

      if (pts.length === 2) {
        ctx.lineTo(pts[1][0], pts[1][1]);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const [cx, cy] = pts[i];
          const [nx, ny] = pts[i + 1];
          ctx.arcTo(cx, cy, nx, ny, radius);
        }

        const last = pts[pts.length - 1];
        ctx.lineTo(last[0], last[1]);
      }

      ctx.stroke();
      ctx.restore();
    };

    const drawNode = (
      ctx,
      x,
      y,
      radius,
      strokeColor,
      fillColor = "transparent",
      alpha = 1,
      shadowBlur = 0,
      shadowColor = strokeColor,
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = fillColor;

      if (shadowBlur > 0) {
        ctx.shadowBlur = shadowBlur;
        ctx.shadowColor = shadowColor;
      }

      ctx.arc(mapX(x), y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // ==========================================
    // БАЗА ДВЕРИ: СВЕТЛЫЙ МЕТАЛЛ
    // ==========================================
    const grad = baseCtx.createLinearGradient(0, 0, size, 0);
    grad.addColorStop(0.0, "#A5ADB4");
    grad.addColorStop(0.18, "#BCC4CA");
    grad.addColorStop(0.5, "#D9E0E4");
    grad.addColorStop(0.82, "#BCC4CA");
    grad.addColorStop(1.0, "#A5ADB4");

    baseCtx.fillStyle = grad;
    baseCtx.fillRect(0, 0, size, size);

    // Лёгкая шлифовка металла
    for (let y = 0; y < size; y += 2) {
      const alpha = 0.012 + Math.random() * 0.014;
      baseCtx.fillStyle = `rgba(255,255,255,${alpha})`;
      baseCtx.fillRect(0, y, size, 1);
    }

    for (let y = 1; y < size; y += 4) {
      const alpha = 0.006 + Math.random() * 0.01;
      baseCtx.fillStyle = `rgba(0,0,0,${alpha})`;
      baseCtx.fillRect(0, y, size, 1);
    }

    // ==========================================
    // ОСНОВНОЙ УЗОР "ПЛАТА" НА ВСЮ ПЛОЩАДЬ СТВОРКИ
    // ==========================================
    const mainTracks = [
      // Верхняя внешняя Г-образная дорожка
      [
        [90, 120],
        [250, 120],
        [250, 210],
      ],

      // Верхняя внутренняя вертикаль
      [
        [370, 150],
        [370, 260],
      ],

      // Средняя ломаная дорожка
      [
        [150, 290],
        [150, 390],
        [250, 390],
        [250, 470],
      ],

      // Нижняя крупная дорожка
      [
        [160, 560],
        [160, 660],
        [250, 660],
        [250, 760],
        [340, 760],
      ],

      // Нижняя короткая горизонталь
      [
        [330, 720],
        [430, 720],
      ],
    ];

    const secondaryTracks = [
      // Тонкие верхние ответвления
      [
        [430, 180],
        [430, 250],
      ],
      [
        [520, 160],
        [520, 230],
      ],

      // Малые ответвления у середины
      [
        [300, 360],
        [360, 360],
      ],
      [
        [300, 440],
        [360, 440],
      ],

      // Нижние тонкие ответвления
      [
        [300, 620],
        [360, 620],
      ],
      [
        [300, 700],
        [360, 700],
      ],

      // Еле заметные дополнительные линии
      [
        [110, 430],
        [110, 500],
      ],
      [
        [120, 780],
        [220, 780],
      ],
    ];

    // ==========================================
    // РИСУЕМ ОСНОВНЫЕ ДОРОЖКИ
    // ==========================================
    for (const points of mainTracks) {
      // Тонкая серая подложка
      drawRoundedTrack(baseCtx, points, 4, "#A8B0B7", 0.14, 16);

      // Основная светящаяся линия — уже намного тоньше
      drawRoundedTrack(
        glowCtx,
        points,
        1.8,
        "rgba(190,245,255,0.95)",
        1,
        16,
        2,
        "rgba(150,225,255,0.28)",
      );
    }

    for (const points of secondaryTracks) {
      drawRoundedTrack(baseCtx, points, 2.5, "#A8B0B7", 0.1, 12);

      drawRoundedTrack(
        glowCtx,
        points,
        1.1,
        "rgba(190,245,255,0.85)",
        1,
        12,
        1,
        "rgba(150,225,255,0.18)",
      );
    }

    // ==========================================
    // КОНТАКТНЫЕ ТОЧКИ / УЗЛЫ
    // ==========================================
    const nodeMap = new Map();

    const addNode = (x, y, r) => {
      const key = `${x}_${y}`;
      const old = nodeMap.get(key);
      if (!old || r > old) {
        nodeMap.set(key, r);
      }
    };

    for (const track of mainTracks) {
      for (let i = 0; i < track.length; i++) {
        const [x, y] = track[i];
        addNode(x, y, i === 0 || i === track.length - 1 ? 10 : 8);
      }
    }

    for (const track of secondaryTracks) {
      for (let i = 0; i < track.length; i++) {
        const [x, y] = track[i];
        addNode(x, y, i === 0 || i === track.length - 1 ? 7 : 6);
      }
    }

    for (const [key, r] of nodeMap.entries()) {
      const [x, y] = key.split("_").map(Number);

      drawNode(baseCtx, x, y, r, "#66717A", "rgba(220,228,233,0.18)", 1);

      drawNode(
        glowCtx,
        x,
        y,
        r,
        "rgba(255,255,255,0.92)",
        "rgba(180,240,255,0.34)",
        1,
        8,
        "rgba(120,220,255,0.95)",
      );
    }

    const baseTexture = new THREE.CanvasTexture(baseCanvas);
    baseTexture.wrapS = THREE.ClampToEdgeWrapping;
    baseTexture.wrapT = THREE.ClampToEdgeWrapping;
    baseTexture.needsUpdate = true;

    const glowTexture = new THREE.CanvasTexture(glowCanvas);
    glowTexture.wrapS = THREE.ClampToEdgeWrapping;
    glowTexture.wrapT = THREE.ClampToEdgeWrapping;
    glowTexture.needsUpdate = true;

    return {
      baseTexture,
      glowTexture,
    };
  }

  // ==========================================
  // ЭНЕРГЕТИЧЕСКАЯ ВОЛНА НА ДОРОЖКАХ ДВЕРИ
  // ==========================================

  setupDoorCircuitEnergyMaterial(material) {
    if (!material) return;

    const uniforms = {
      uEnergyPosition: { value: -0.3 },
      uEnergyStrength: { value: 0.0 },
      uEnergyWidth: { value: 0.12 },
    };

    material.userData.energyUniforms = uniforms;

    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `
        #include <common>

        uniform float uEnergyPosition;
        uniform float uEnergyStrength;
        uniform float uEnergyWidth;
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `
        #include <emissivemap_fragment>

        #ifdef USE_EMISSIVEMAP

          float energyDistance = abs(
            vEmissiveMapUv.y - uEnergyPosition
          );

          float energyWave = 1.0 - smoothstep(
            0.0,
            uEnergyWidth,
            energyDistance
          );

          vec3 circuitMask = texture2D(
            emissiveMap,
            vEmissiveMapUv
          ).rgb;

          totalEmissiveRadiance +=
            circuitMask *
            vec3(0.48, 0.86, 1.0) *
            energyWave *
            uEnergyStrength;

        #endif
        `,
      );
    };

    material.customProgramCacheKey = () => "elevator-circuit-energy-v1";

    material.needsUpdate = true;
  }

  createElevatorMaterials(style = this.getElevatorStyle()) {
    const wallGradientTexture = this.createElevatorWallGradientTexture();
    const circuitTextures = this.createElevatorDoorCircuitPngTextures();

    const backWallGradientTexture = wallGradientTexture.clone();
    backWallGradientTexture.needsUpdate = true;

    return {
      doorMatLeft: new THREE.MeshStandardMaterial({
        color: style.doorColor,
        roughness: 0.52,
        metalness: 0.28,
      }),

      doorMatRight: new THREE.MeshStandardMaterial({
        color: style.doorColor,
        roughness: 0.52,
        metalness: 0.28,
      }),

      doorCircuitMatLeft: new THREE.MeshStandardMaterial({
        map: circuitTextures.left,
        alphaMap: circuitTextures.left,
        emissiveMap: circuitTextures.left,
        color: 0xbfefff,
        emissive: new THREE.Color(0x79dcff),
        emissiveIntensity: 0.22,
        transparent: true,
        depthWrite: false,
        roughness: 0.2,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),

      doorCircuitMatRight: new THREE.MeshStandardMaterial({
        map: circuitTextures.right,
        alphaMap: circuitTextures.right,
        emissiveMap: circuitTextures.right,
        color: 0xbfefff,
        emissive: new THREE.Color(0x79dcff),
        emissiveIntensity: 0.22,
        transparent: true,
        depthWrite: false,
        roughness: 0.2,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),

      doorAccentMat: new THREE.MeshStandardMaterial({
        color: style.cabinTrimColor,
        roughness: 0.48,
        metalness: 0.58,
      }),

      seamMat: new THREE.MeshStandardMaterial({
        color: style.seamColor,
        roughness: 0.8,
        metalness: 0.15,
      }),

      frameMat: new THREE.MeshStandardMaterial({
        color: style.frameColor,

        // Раму пока делаем более матовой.
        // Высокая металличность давала яркие блики на узких боковых гранях,
        // которые при движении камеры выглядели как дрожащие светлые полосы.
        roughness: 0.85,
        metalness: 0.08,
      }),

      outerFrameMat: new THREE.MeshStandardMaterial({
        color: 0xb8bfc5,
        roughness: 0.56,
        metalness: 0.22,
      }),

      cabinSideWallMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: wallGradientTexture,
        roughness: 0.34,
        metalness: 0.62,
      }),

      cabinBackWallMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: wallGradientTexture.clone(),
        roughness: 0.34,
        metalness: 0.62,
      }),

      cabinFloorMat: new THREE.MeshStandardMaterial({
        color: style.cabinFloorColor,
        roughness: 0.72,
        metalness: 0.22,
      }),

      cabinCeilingMat: new THREE.MeshStandardMaterial({
        color: style.cabinCeilingColor,
        roughness: 0.48,
        metalness: 0.16,
      }),

      cabinTrimMat: new THREE.MeshStandardMaterial({
        color: style.cabinTrimColor,
        roughness: 0.22,
        metalness: 0.88,
      }),

      cabinPanelMat: new THREE.MeshStandardMaterial({
        color: style.cabinPanelColor,
        roughness: 0.46,
        metalness: 0.1,
      }),

      cabinSkirtingMat: new THREE.MeshStandardMaterial({
        // Чуть темнее стен, чтобы плинтус не светился
        // и смотрелся как спокойная нижняя окантовка.
        color: 0xaeb6bc,
        roughness: 0.58,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: true,
      }),
    };
  }

  getElevatorBasis(wall) {
    // normal — направление, куда уходит кабина от комнаты.
    // slide — направление, вдоль которого разъезжаются створки.
    // axis — имя оси для Cannon/Three position: "x" или "z".
    //
    // right:
    //   стена x = +15
    //   кабина уходит по +X
    //   створки ездят по Z
    //
    // left:
    //   стена x = -15
    //   кабина уходит по -X
    //   створки ездят по Z
    //
    // front:
    //   стена смотрит к комнате со стороны +Z
    //   кабина уходит по -Z
    //   створки ездят по X
    //
    // back:
    //   дальняя стена
    //   кабина уходит наружу комнаты по -Z
    //   створки ездят по X

    if (wall === "right") {
      return {
        wall,
        normal: new THREE.Vector3(1, 0, 0),
        slide: new THREE.Vector3(0, 0, 1),
        slideAxis: "z",
        depthAxis: "x",
        isSideWall: true,
      };
    }

    if (wall === "left") {
      return {
        wall,
        normal: new THREE.Vector3(-1, 0, 0),
        slide: new THREE.Vector3(0, 0, 1),
        slideAxis: "z",
        depthAxis: "x",
        isSideWall: true,
      };
    }

    if (wall === "front") {
      return {
        wall,
        normal: new THREE.Vector3(0, 0, -1),
        slide: new THREE.Vector3(1, 0, 0),
        slideAxis: "x",
        depthAxis: "z",
        isSideWall: false,
      };
    }

    if (wall === "front_out") {
      return {
        wall,

        // Кабина находится с внешней стороны стартовой стены
        // и уходит от комнаты по +Z.
        normal: new THREE.Vector3(0, 0, 1),

        // Створки по-прежнему разъезжаются по X.
        slide: new THREE.Vector3(1, 0, 0),

        slideAxis: "x",
        depthAxis: "z",
        isSideWall: false,
      };
    }

    if (wall === "back") {
      return {
        wall,
        normal: new THREE.Vector3(0, 0, -1),
        slide: new THREE.Vector3(1, 0, 0),
        slideAxis: "x",
        depthAxis: "z",
        isSideWall: false,
      };
    }

    console.warn(`[ELEVATOR] Unknown wall "${wall}", fallback to "front".`);

    return {
      wall: "front",
      normal: new THREE.Vector3(0, 0, -1),
      slide: new THREE.Vector3(1, 0, 0),
      slideAxis: "x",
      depthAxis: "z",
      isSideWall: false,
    };
  }

  createElevatorLevelDisplayTexture(
    levelNumber = 1,
    label = "SECTOR",
    existingTexture = null,
    progress = null,
  ) {
    const canvas = existingTexture?.image || document.createElement("canvas");

    if (canvas.width !== 1024) canvas.width = 1024;
    if (canvas.height !== 320) canvas.height = 320;

    if (progress !== null) {
      this.drawElevatorProgressScreen(
        canvas,
        progress.completed,
        progress.total,
      );
    } else {
      this.drawElevatorScreenBase(canvas);

 if (label === "NEXT") {

  this.drawElevatorNextScreen(canvas, levelNumber);

} else if (label === "BLOCKED") {

  this.drawElevatorBlockedScreen(canvas);

} else if (label) {
        const ctx = canvas.getContext("2d");
        const w = canvas.width;

        ctx.save();

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        // Верхняя подпись NEXT / SECTOR.

        ctx.fillStyle = "#B9E5F2";
        ctx.font = "400 48px Consolas, monospace";

        ctx.fillText(label, w / 2, 65, w - 120);

        // Номер сектора.

        ctx.font = "400 164px Consolas, monospace";
        ctx.fillStyle = "#D6FAFF";

        ctx.shadowColor = "rgba(121,220,255,0.4)";
        ctx.shadowBlur = 3;

        ctx.fillText(String(levelNumber).padStart(2, "0"), w / 2, 198, w - 120);

        ctx.restore();
      }
    }

    // Повторно используем существующую текстуру.

    const texture = existingTexture || new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;

    texture.needsUpdate = true;

    return texture;
  }

  // ==========================================
  // ДИСПЛЕЙ ПРОГРЕССА КОМНАТЫ
  // ==========================================

  // ==========================================
  // ДИСПЛЕЙ АКТИВИРОВАННОГО ВЫХОДА
  // ==========================================

  drawElevatorNextScreen(canvas, levelNumber, phase = 1) {
    this.drawElevatorScreenBase(canvas);

    const ctx = canvas.getContext("2d");
    const w = canvas.width;

    ctx.save();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Назначение дисплея.

    ctx.font = "400 58px Consolas, monospace";
    ctx.fillStyle = "#A5EAFF";

    ctx.fillText("NEXT SECTOR", w / 2, 62);

    // Крупный номер следующего сектора.

    ctx.font = "400 210px Consolas, monospace";
    ctx.fillStyle = "#D6FAFF";

    ctx.shadowColor = "rgba(121,220,255,0.5)";
    ctx.shadowBlur = 4;

    ctx.fillText(String(levelNumber).padStart(2, "0"), w / 2, 195);

    ctx.shadowBlur = 0;

    // ==========================================
    // НАПРАВЛЕННЫЕ СТРЕЛКИ
    // ==========================================

    ctx.strokeStyle = "#A5EAFF";
    ctx.lineWidth = 7;
    ctx.lineJoin = "miter";

    for (const sideX of [115, w - 245]) {
      for (let i = 0; i < 3; i++) {
        const x = sideX + i * 42;

        // Последовательное появление стрелок.

        const reveal = Math.max(0, Math.min(1, phase * 2 - i * 0.35));

        ctx.globalAlpha = (0.35 + i * 0.3) * reveal;

        ctx.beginPath();

        ctx.moveTo(x, 159);
        ctx.lineTo(x + 29, 195);
        ctx.lineTo(x, 231);

        ctx.stroke();
      }
    }

    ctx.restore();
  }

  drawElevatorBlockedScreen(canvas) {

  this.drawElevatorScreenBase(canvas);

  const ctx = canvas.getContext("2d");
  const w = canvas.width;

  ctx.save();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Верхняя подпись.

  ctx.font = "400 58px Consolas, monospace";
  ctx.fillStyle = "#FFDB83";

  ctx.fillText("EXIT", w / 2, 62);

  // Основное предупреждение.

  ctx.font = "400 142px Consolas, monospace";
  ctx.fillStyle = "#FFCA54";

  ctx.shadowColor = "rgba(255,202,84,0.5)";
  ctx.shadowBlur = 4;

  ctx.fillText(
    "BLOCKED",
    w / 2,
    195,
    w - 120
  );

  ctx.restore();

}

  drawElevatorScreenBase(canvas) {
    const ctx = canvas.getContext("2d");

    const w = canvas.width;
    const h = canvas.height;

    ctx.save();

    ctx.clearRect(0, 0, w, h);

    // Общий тёмный фон всех дисплеев.

    ctx.fillStyle = "#080F14";
    ctx.fillRect(0, 0, w, h);

    // ==========================================
    // ОБЩИЕ УГЛОВЫЕ МЕТКИ
    // ==========================================

    const inset = 22;
    const cornerLength = 42;

    ctx.strokeStyle = "rgba(121,220,255,0.65)";
    ctx.lineWidth = 3;

    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const x = sx === 1 ? inset : w - inset;
        const y = sy === 1 ? inset : h - inset;

        ctx.beginPath();

        ctx.moveTo(x + sx * cornerLength, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + sy * cornerLength);

        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // ==========================================
  // ДИСПЛЕЙ ПРОГРЕССА КОМНАТЫ
  // ==========================================

  drawElevatorProgressScreen(canvas, completed, total, animation = null) {
    this.drawElevatorScreenBase(canvas);

    const ctx = canvas.getContext("2d");
    const w = canvas.width;

    ctx.save();

    // ==========================================
    // ЧИСЛОВОЙ ПРОГРЕСС
    // ==========================================

    const currentText = String(completed).padStart(2, "0");

    const totalText = String(total).padStart(2, "0");

    const digits = `${currentText}/${totalText}`;

    ctx.font = "400 148px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.fillStyle = "#D6FAFF";

    ctx.shadowColor = "rgba(121,220,255,0.4)";
    ctx.shadowBlur = 3;

    if (animation && animation.progress < 1) {
      const t = animation.progress;

      // Плавное ускорение и замедление.
      const eased = t * t * (3 - 2 * t);

      const charWidth = ctx.measureText("0").width;
      const currentWidth = currentText.length * charWidth;

      const startX = w / 2 - ctx.measureText(digits).width / 2;

      const numberX = startX + currentWidth / 2;

      // Разделитель и общее число неподвижны.

      ctx.textAlign = "left";

      ctx.fillText(`/${totalText}`, startX + currentWidth, 133);

      // Ограничиваем область прокрутки.

      ctx.save();

      ctx.beginPath();
      ctx.rect(startX - 6, 35, currentWidth + 12, 185);
      ctx.clip();

      ctx.textAlign = "center";

      // Старое число уходит вверх.

      ctx.globalAlpha = 1 - eased;

      ctx.fillText(
        String(animation.from).padStart(2, "0"),
        numberX,
        133 - eased * 150,
      );

      // Новое число появляется снизу.

      ctx.globalAlpha = eased;

      ctx.fillText(currentText, numberX, 133 + (1 - eased) * 150);

      ctx.restore();
    } else {
      ctx.fillText(digits, w / 2, 133, w - 120);
    }

    ctx.shadowBlur = 0;

    // ==========================================
    // СЕГМЕНТНАЯ ШКАЛА
    // ==========================================

    const barX = 85;
    const barY = 230;
    const barWidth = w - barX * 2;
    const barHeight = 25;
    const gap = 12;

    // Новый сегмент загорается после
    // завершения прокрутки числа.

    const visibleCompleted =
      animation && animation.progress < 1 ? animation.from : completed;

    if (total > 0 && total <= 12) {
      const segmentWidth = (barWidth - gap * (total - 1)) / total;

      for (let i = 0; i < total; i++) {
        const active = i < visibleCompleted;

        const x = barX + i * (segmentWidth + gap);

        ctx.fillStyle = active ? "#A5EAFF" : "#1B303A";

        ctx.fillRect(x, barY, segmentWidth, barHeight);

        ctx.strokeStyle = active ? "#C9F6FF" : "rgba(121,220,255,0.55)";

        ctx.lineWidth = 3;

        ctx.strokeRect(x, barY, segmentWidth, barHeight);
      }
    } else if (total > 12) {
      // Для большого количества этапов
      // используем непрерывную шкалу.

      ctx.fillStyle = "#14242D";

      ctx.fillRect(barX, barY, barWidth, barHeight);

      ctx.fillStyle = "#A5EAFF";

      ctx.fillRect(
        barX,
        barY,
        barWidth * (visibleCompleted / total),
        barHeight,
      );
    }

    ctx.restore();
  }

  createElevatorRunningDotsTexture({
    vertical = false,
    count = 5,
    radius = 8.5,
  } = {}) {
    const canvas = document.createElement("canvas");

    if (vertical) {
      canvas.width = 24;
      canvas.height = 256;
    } else {
      canvas.width = 256;
      canvas.height = 24;
    }

    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;

      const x = vertical ? canvas.width / 2 : t * canvas.width;

      const y = vertical ? t * canvas.height : canvas.height / 2;

      ctx.save();

      ctx.shadowColor = "rgba(120, 235, 255, 0.95)";
      ctx.shadowBlur = 10;

      ctx.fillStyle = "rgba(185, 250, 255, 0.98)";

      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;

    return texture;
  }

  createRoomElevator(config) {
    if (!config || !config.id) {
      console.warn("[ELEVATOR] createRoomElevator: missing config.id");
      return null;
    }

    const style = {
      ...this.getElevatorStyle(),
      ...(config.style || {}),
    };

    const materials = this.createElevatorMaterials(style);

    // Подключаем энергетические волны
    // к материалам обеих створок.

    this.setupDoorCircuitEnergyMaterial(materials.doorCircuitMatLeft);

    this.setupDoorCircuitEnergyMaterial(materials.doorCircuitMatRight);

    const basis = this.getElevatorBasis(config.wall || "front");

    const wallX = config.x ?? 0;
    const wallZ = config.z ?? 0;

    const doorY = this.floorY + style.doorH / 2;
    const cabinY = doorY;

    // Вся геометрия считается в двух направлениях:
    // normal — глубина кабины от стены,
    // slide — направление разъезда створок.
    const normal = basis.normal.clone();
    const slide = basis.slide.clone();

    const makePos = (normalOffset, slideOffset, y) => {
      return new THREE.Vector3(
        wallX + normal.x * normalOffset + slide.x * slideOffset,
        y,
        wallZ + normal.z * normalOffset + slide.z * slideOffset,
      );
    };

    const addDoorCircuitOverlay = (mesh, side) => {
      const overlayMaterial =
        side === -1
          ? materials.doorCircuitMatLeft
          : materials.doorCircuitMatRight;

      // Размер светящейся накладки.
      // Эти числа тоже можно потом чуть подкрутить.
      const overlayWidth = style.doorW * 0.92;
      const overlayHeight = style.doorH * 0.94;

      // Насколько накладка выступает над поверхностью двери.
      const overlayDepthOffset = style.doorD / 2 + 0.006;

      const addOverlayFace = (normalSign) => {
        const overlay = new THREE.Mesh(
          new THREE.PlaneGeometry(overlayWidth, overlayHeight),
          overlayMaterial,
        );

        if (basis.slideAxis === "x") {
          // Обычные фронтальные лифты:
          // створка лежит в плоскости XY, поэтому PlaneGeometry
          // вообще не нужно поворачивать вокруг Y.
          overlay.rotation.set(0, normalSign > 0 ? 0 : Math.PI, 0);

          // Толщина двери здесь идёт по Z.
          overlay.position.set(0, 0, normalSign * overlayDepthOffset);
        } else {
          // Боковая ориентация:
          // ширина створки идёт по Z, поэтому плоскость XY
          // действительно нужно повернуть на 90° вокруг Y.
          overlay.rotation.set(
            0,
            normalSign > 0 ? Math.PI / 2 : -Math.PI / 2,
            0,
          );

          // Толщина двери здесь идёт по X.
          overlay.position.set(normalSign * overlayDepthOffset, 0, 0);
        }

        overlay.renderOrder = 3;
        overlay.castShadow = false;
        overlay.receiveShadow = false;

        mesh.add(overlay);
      };

      // basis.normal указывает от стены внутрь кабины.
      // Наружная сторона двери (со стороны комнаты)
      // всегда находится в противоположном направлении.
      let exteriorFaceSign;

      if (basis.depthAxis === "z") {
        exteriorFaceSign = -Math.sign(basis.normal.z);
      } else {
        exteriorFaceSign = -Math.sign(basis.normal.x);
      }

      addOverlayFace(exteriorFaceSign);

      return overlayMaterial;
    };

    // Создаёт BoxGeometry, где:
    // normalSize — толщина/глубина по направлению кабины,
    // slideSize — ширина по направлению движения створок.
    const makeBoxGeometry = (normalSize, height, slideSize) => {
      if (basis.depthAxis === "x") {
        // Боковые стены: глубина по X, ширина по Z.
        return new THREE.BoxGeometry(normalSize, height, slideSize);
      }

      // Передняя/задняя стены: ширина по X, глубина по Z.
      return new THREE.BoxGeometry(slideSize, height, normalSize);
    };

    const makeCannonHalfExtents = (normalSize, height, slideSize) => {
      if (basis.depthAxis === "x") {
        return new CANNON.Vec3(normalSize / 2, height / 2, slideSize / 2);
      }

      return new CANNON.Vec3(slideSize / 2, height / 2, normalSize / 2);
    };

    const group = new THREE.Group();
    group.name = config.name || config.id;

    const addCameraWall = (mesh) => {
      if (this.sceneManager && Array.isArray(this.sceneManager.walls)) {
        this.sceneManager.walls.push({
          mesh,
          isElevatorCabinWall: true,
          skipMaterialUpdate: true,
        });
      }
    };

    const addBoxMesh = (
      name,
      normalSize,
      height,
      slideSize,
      normalOffset,
      slideOffset,
      y,
      material,
      cameraWall = true,
    ) => {
      const mesh = new THREE.Mesh(
        makeBoxGeometry(normalSize, height, slideSize),
        material,
      );

      mesh.name = name;
      mesh.position.copy(makePos(normalOffset, slideOffset, y));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      group.add(mesh);

      if (cameraWall) {
        addCameraWall(mesh);
      }

      return mesh;
    };

    const addRotatedBoxMesh = (
      name,
      normalSize,
      height,
      slideSize,
      normalOffset,
      slideOffset,
      y,
      material,
      rotationX = 0,
      rotationY = 0,
      rotationZ = 0,
    ) => {
      const mesh = new THREE.Mesh(
        makeBoxGeometry(normalSize, height, slideSize),
        material,
      );

      mesh.name = name;
      mesh.position.copy(makePos(normalOffset, slideOffset, y));
      mesh.rotation.set(rotationX, rotationY, rotationZ);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      group.add(mesh);

      return mesh;
    };

    // Создаёт плинтус с треугольным профилем
    // и, при необходимости, с запилом торцов под 45°.
    const addMiteredSkirtingMesh = ({
      name,
      start,
      end,
      inward,
      size,
      material,
      miterStart = false,
      miterEnd = false,
    }) => {
      const direction = end.clone().sub(start).normalize();
      const up = new THREE.Vector3(0, 1, 0);

      // Точки внутреннего края у пола.
      const startInner = start.clone().addScaledVector(inward, size);

      const endInner = end.clone().addScaledVector(inward, size);

      // Запил под 45°.
      //
      // В начале внутренний край уходит вперёд,
      // в конце — назад. Получается диагональная плоскость стыка.
      if (miterStart) {
        startInner.addScaledVector(direction, size);
      }

      if (miterEnd) {
        endInner.addScaledVector(direction, -size);
      }

      // Поперечное сечение плинтуса — треугольник:
      //
      // стенка
      // │\
      // │ \
      // │__\ пол
      //
      const points = [
        // Начало
        start.clone(), // 0: низ у стены
        start.clone().addScaledVector(up, size), // 1: верх у стены
        startInner, // 2: край на полу

        // Конец
        end.clone(), // 3
        end.clone().addScaledVector(up, size), // 4
        endInner, // 5
      ];

      const vertices = [];

      for (const p of points) {
        vertices.push(p.x, p.y, p.z);
      }

      const indices = [];

      // Прямые торцы закрываем.
      // Скошенные торцы специально не закрываем — там плинтусы
      // сходятся друг с другом запилом.
      if (!miterStart) {
        indices.push(0, 2, 1);
      }

      if (!miterEnd) {
        indices.push(3, 4, 5);
      }

      // Оставляем только ВИДИМУЮ наклонную лицевую поверхность.
      // Поверхности, лежащие на стене и полу, не рисуем вообще,
      // чтобы не было z-fighting.
      indices.push(1, 2, 5, 1, 5, 4);

      const geometry = new THREE.BufferGeometry();

      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );

      geometry.setIndex(indices);
      geometry.computeVertexNormals();

      const mesh = new THREE.Mesh(geometry, material);

      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      group.add(mesh);

      return mesh;
    };

    // === КАБИНА ===

    // Расстояние между плоскостью стены комнаты
    // и настоящим началом кабины.
    //
    // В этом пространстве ниже построим короткий портал.
    const cabinStartOffset = 0.7;

    // ВАЖНО:
    // глубина самой кабины НЕ уменьшается.
    // Мы просто целиком переносим её дальше от комнаты.
    const cabinCenterOffset = cabinStartOffset + style.cabinDepth / 2;

    const cabinBackOffset = cabinStartOffset + style.cabinDepth;

    // Раньше 0.42 был нужен, чтобы скрывать торцы у самого входа.
    // Теперь у нас есть отдельный портал, поэтому можем
    // начать внутреннюю обшивку почти сразу за ним.
    const cabinVisualInset = 0.08;

    const cabinVisualDepth = style.cabinDepth - cabinVisualInset;

    const cabinVisualCenterOffset =
      cabinStartOffset + cabinVisualInset + cabinVisualDepth / 2;

    addBoxMesh(
      `${config.id}_floor`,
      style.cabinDepth,
      0.08,
      style.cabinW,
      cabinCenterOffset,
      0,
      this.floorY + 0.04,
      materials.cabinFloorMat,
      false,
    );

    addBoxMesh(
      `${config.id}_ceiling`,
      cabinVisualDepth,
      0.08,
      style.cabinW,
      cabinVisualCenterOffset,
      0,
      this.floorY + style.cabinH - 0.04,
      materials.cabinCeilingMat,
      true,
    );

    // ==========================================
    // ДЕКОРАТИВНЫЙ ПОТОЛОЧНЫЙ МОДУЛЬ
    // ==========================================
    //
    // Вместо одной тёмной плоскости делаем светлую кассету
    // с тёмной рамкой вокруг центрального светильника.

    const ceilingDecorY = this.floorY + style.cabinH - 0.1;

    // Размер центральной потолочной кассеты.
    const ceilingPanelDepth = 3.5;
    const ceilingPanelWidth = 5.7;
    // Центр декоративной потолочной кассеты.
    // Она должна ехать вместе с кабиной.
    const ceilingDecorCenterOffset = cabinStartOffset + style.cabinDepth * 0.48;

    // Светлая внутренняя панель.
    addBoxMesh(
      `${config.id}_ceiling_panel`,
      ceilingPanelDepth,
      0.055,
      ceilingPanelWidth,
      ceilingDecorCenterOffset,
      0,
      ceilingDecorY,
      materials.cabinPanelMat,
      false,
    );

    // Тёмная рамка по четырём сторонам кассеты.
    const ceilingTrimThickness = 0.16;

    // Передняя поперечина.
    addBoxMesh(
      `${config.id}_ceiling_trim_front`,
      ceilingTrimThickness,
      0.08,
      ceilingPanelWidth + 0.32,
      ceilingDecorCenterOffset - ceilingPanelDepth / 2,
      0,
      ceilingDecorY - 0.015,
      materials.cabinTrimMat,
      false,
    );

    // Задняя поперечина.
    addBoxMesh(
      `${config.id}_ceiling_trim_back`,
      ceilingTrimThickness,
      0.08,
      ceilingPanelWidth + 0.32,
      ceilingDecorCenterOffset + ceilingPanelDepth / 2,
      0,
      ceilingDecorY - 0.015,
      materials.cabinTrimMat,
      false,
    );

    // Левая продольная рейка.
    addBoxMesh(
      `${config.id}_ceiling_trim_left`,
      ceilingPanelDepth,
      0.08,
      ceilingTrimThickness,
      ceilingDecorCenterOffset,
      -(ceilingPanelWidth / 2 + ceilingTrimThickness / 2),
      ceilingDecorY - 0.015,
      materials.cabinTrimMat,
      false,
    );

    // Правая продольная рейка.
    addBoxMesh(
      `${config.id}_ceiling_trim_right`,
      ceilingPanelDepth,
      0.08,
      ceilingTrimThickness,
      ceilingDecorCenterOffset,
      ceilingPanelWidth / 2 + ceilingTrimThickness / 2,
      ceilingDecorY - 0.015,
      materials.cabinTrimMat,
      false,
    );

    // === ФИЗИКА КАБИНЫ ===

    const addCabinPhysics = (
      normalSize,
      height,
      slideSize,
      normalOffset,
      slideOffset,
      y,
    ) => {
      const body = new CANNON.Body({
        mass: 0,
        material: this.matStandard,
        collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
        collisionFilterMask:
          CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
      });

      body.addShape(
        new CANNON.Box(makeCannonHalfExtents(normalSize, height, slideSize)),
      );

      body.position.copy(makePos(normalOffset, slideOffset, y));

      this.addBody(body);

      return body;
    };

    // Пол кабины
    addCabinPhysics(
      style.cabinDepth,
      0.08,
      style.cabinW,
      cabinCenterOffset,
      0,
      this.floorY + 0.04,
    );

    // Левая боковая стенка
    addCabinPhysics(
      style.cabinDepth,
      style.cabinH,
      0.08,
      cabinCenterOffset,
      -style.cabinW / 2,
      cabinY,
    );

    // Правая боковая стенка
    addCabinPhysics(
      style.cabinDepth,
      style.cabinH,
      0.08,
      cabinCenterOffset,
      style.cabinW / 2,
      cabinY,
    );

    // Задняя стенка
    addCabinPhysics(
      0.08,
      style.cabinH,
      style.cabinW,
      cabinBackOffset,
      0,
      cabinY,
    );

    const cabinSideA = addBoxMesh(
      `${config.id}_side_a`,
      cabinVisualDepth,
      style.cabinH,
      0.08,
      cabinVisualCenterOffset,
      -style.cabinW / 2,
      cabinY,
      materials.cabinSideWallMat,
      true,
    );

    const cabinSideB = addBoxMesh(
      `${config.id}_side_b`,
      cabinVisualDepth,
      style.cabinH,
      0.08,
      cabinVisualCenterOffset,
      style.cabinW / 2,
      cabinY,
      materials.cabinSideWallMat,
      true,
    );

    addBoxMesh(
      `${config.id}_back_wall`,

      0.08,
      style.cabinH,
      style.cabinW,
      cabinBackOffset,
      0,
      cabinY,
      materials.cabinBackWallMat,
      true,
    );

    // ==========================================
    // ПЛИНТУСЫ КАБИНЫ
    // С НАСТОЯЩИМ ЗАПИЛОМ УГЛОВ ПОД 45°
    // ==========================================

    const skirtingSize = 0.3;

    // Верх поверхности пола.
    // Сам пол имеет толщину 0.08 и центр стоит на floorY + 0.04.
    const skirtingFloorY = this.floorY + 0.08;

    // Внутренняя поверхность боковой стенки.
    // Стенка имеет толщину 0.08.
    const sideWallInnerOffset = style.cabinW / 2 - 0.04;

    // Внутренняя поверхность задней стенки.
    const backWallInnerOffset = cabinBackOffset - 0.04;

    // Передний край.
    // После предыдущей правки внутренняя обшивка начинается
    // с cabinVisualInset. Плинтус начинаем ещё немного глубже,
    // чтобы возле двери вообще ничего не торчало.
    const skirtingFrontOffset = cabinStartOffset + cabinVisualInset + 0.15;

    // ------------------------------------------
    // ЛЕВЫЙ БОКОВОЙ ПЛИНТУС
    // ------------------------------------------

    const leftSkirtingStart = makePos(
      skirtingFrontOffset,
      -sideWallInnerOffset,
      skirtingFloorY,
    );

    const leftSkirtingEnd = makePos(
      backWallInnerOffset,
      -sideWallInnerOffset,
      skirtingFloorY,
    );

    addMiteredSkirtingMesh({
      name: `${config.id}_skirting_left`,

      start: leftSkirtingStart,
      end: leftSkirtingEnd,

      // От левой стенки внутрь кабины.
      inward: slide.clone(),

      size: skirtingSize,
      material: materials.cabinSkirtingMat,

      // Передний торец прямой,
      // задний запилен под 45°.
      miterStart: false,
      miterEnd: true,
    });

    // ------------------------------------------
    // ПРАВЫЙ БОКОВОЙ ПЛИНТУС
    // ------------------------------------------

    const rightSkirtingStart = makePos(
      skirtingFrontOffset,
      sideWallInnerOffset,
      skirtingFloorY,
    );

    const rightSkirtingEnd = makePos(
      backWallInnerOffset,
      sideWallInnerOffset,
      skirtingFloorY,
    );

    addMiteredSkirtingMesh({
      name: `${config.id}_skirting_right`,

      start: rightSkirtingStart,
      end: rightSkirtingEnd,

      // От правой стенки внутрь кабины.
      inward: slide.clone().multiplyScalar(-1),

      size: skirtingSize,
      material: materials.cabinSkirtingMat,

      miterStart: false,
      miterEnd: true,
    });

    // ------------------------------------------
    // ЗАДНИЙ ПЛИНТУС
    // ------------------------------------------

    const backSkirtingStart = makePos(
      backWallInnerOffset,
      -sideWallInnerOffset,
      skirtingFloorY,
    );

    const backSkirtingEnd = makePos(
      backWallInnerOffset,
      sideWallInnerOffset,
      skirtingFloorY,
    );

    addMiteredSkirtingMesh({
      name: `${config.id}_skirting_back`,

      start: backSkirtingStart,
      end: backSkirtingEnd,

      // От задней стены внутрь кабины,
      // то есть в сторону, противоположную normal.
      inward: normal.clone().multiplyScalar(-1),

      size: skirtingSize,
      material: materials.cabinSkirtingMat,

      // Оба конца заднего плинтуса запилены.
      miterStart: true,
      miterEnd: true,
    });

    // === ОСВЕЩЕНИЕ КАБИНЫ ===
    // То же RectAreaLight, что используется в центральном лифте.

    const cabinLamp = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.08, 2.8),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 1.0,
        roughness: 0.2,
        metalness: 0.0,
      }),
    );

    cabinLamp.position.copy(
      makePos(ceilingDecorCenterOffset, 0, this.floorY + style.cabinH - 0.17),
    );
    group.add(cabinLamp);

    // ==========================================
    // КОРОТКИЙ ВХОДНОЙ ПОРТАЛ
    // ==========================================
    //
    // Кабина начинается на cabinStartOffset.
    // Портал соединяет плоскость комнаты с кабиной,
    // не уменьшая внутренний объём лифта.

    const portalDepth = cabinStartOffset - 0.02;
    const portalCenterOffset = portalDepth / 2;

    const portalWallThickness = 0.12;

    // Левая внутренняя стенка портала.
    addBoxMesh(
      `${config.id}_portal_left`,
      portalDepth,
      style.cabinH,
      portalWallThickness,
      portalCenterOffset,
      -style.cabinW / 2 + portalWallThickness / 2,
      cabinY,
      materials.outerFrameMat,
      true,
    );

    // Правая внутренняя стенка портала.
    addBoxMesh(
      `${config.id}_portal_right`,
      portalDepth,
      style.cabinH,
      portalWallThickness,
      portalCenterOffset,
      style.cabinW / 2 - portalWallThickness / 2,
      cabinY,
      materials.outerFrameMat,
      true,
    );

    // Потолок портала.
    addBoxMesh(
      `${config.id}_portal_top`,
      portalDepth,
      portalWallThickness,
      style.cabinW,
      portalCenterOffset,
      0,
      this.floorY + style.cabinH - portalWallThickness / 2,
      materials.outerFrameMat,
      true,
    );

    // Пол короткого входного портала.
    // Соединяет пол комнаты с отодвинутой назад кабиной.
    addBoxMesh(
      `${config.id}_portal_floor`,
      cabinStartOffset,
      0.08,
      style.cabinW,
      cabinStartOffset / 2,
      0,
      this.floorY + 0.04,
      materials.outerFrameMat,
      false,
    );

    // Физический пол портала.
    addCabinPhysics(
      cabinStartOffset,
      0.08,
      style.cabinW,
      cabinStartOffset / 2,
      0,
      this.floorY + 0.04,
    );

    // ==========================================
    // ВНЕШНЯЯ ОБЪЁМНАЯ РАМА ПОРТАЛА
    // ==========================================
    //
    // Рама строится от реального внутреннего проёма портала,
    // поэтому её размеры автоматически связаны с кабиной.

    // Чистая ширина прохода между внутренними стенками портала.
    const frameInnerWidth = style.cabinW - portalWallThickness * 2;

    // Насколько широкими будут боковые стойки рамы.
    const outerFrameSideWidth = 0.62;

    // Высота верхней перемычки.
    const outerFrameTopHeight = 0.62;

    // Полная наружная ширина рамы.
    const outerFrameWidth = frameInnerWidth + outerFrameSideWidth * 2;

    // Глубина рамы.
    // Часть выступает в комнату, часть слегка заходит в портал.
    const outerFrameDepth = 0.24;
    const outerFrameOffset = -0.05;

    // Общая высота вместе с верхней перемычкой.
    const outerFrameHeight = style.doorH + outerFrameTopHeight;

    // ------------------------------------------
    // ЛЕВАЯ СТОЙКА
    // ------------------------------------------

    addBoxMesh(
      `${config.id}_outer_frame_left`,
      outerFrameDepth,
      outerFrameHeight,
      outerFrameSideWidth,
      outerFrameOffset,

      -(frameInnerWidth / 2 + outerFrameSideWidth / 2),

      this.floorY + outerFrameHeight / 2,
      materials.outerFrameMat,
      false,
    );

    // ------------------------------------------
    // ПРАВАЯ СТОЙКА
    // ------------------------------------------

    addBoxMesh(
      `${config.id}_outer_frame_right`,
      outerFrameDepth,
      outerFrameHeight,
      outerFrameSideWidth,
      outerFrameOffset,

      frameInnerWidth / 2 + outerFrameSideWidth / 2,

      this.floorY + outerFrameHeight / 2,
      materials.outerFrameMat,
      false,
    );

    // ------------------------------------------
    // ВЕРХНЯЯ ПЕРЕМЫЧКА
    // ------------------------------------------

    addBoxMesh(
      `${config.id}_outer_frame_top`,
      outerFrameDepth,
      outerFrameTopHeight,
      outerFrameWidth,
      outerFrameOffset,
      0,

      this.floorY + style.doorH + outerFrameTopHeight / 2,

      materials.outerFrameMat,
      false,
    );

    // ==========================================
    // ДИСПЛЕЙ НОМЕРА УРОВНЯ
    // ==========================================
    const levelNumber = config.levelNumber ?? this.currentRoomId;

    const elevatorRole = config.elevatorRole ?? "start";

    const displayLabel = elevatorRole === "exit" ? "" : "SECTOR";

    // Временный макет для проверки дизайна.

    const displayTexture = this.createElevatorLevelDisplayTexture(
      levelNumber,
      displayLabel,
    );

    // Размеры дисплея
    const displayWidth = 3.25;
    const displayHeight = 1.12;
    const displayDepth = 0.18;

    // Немного опускаем ближе к раме, чтобы не "висел" слишком высоко
    const displayY =
      this.floorY + style.doorH + outerFrameTopHeight + displayHeight / 2 + 0.1;

    // Центр корпуса дисплея
    const displayNormalOffset =
      outerFrameOffset - outerFrameDepth / 2 - displayDepth / 2 - 0.02;

      // ==========================================
// СОЕДИНИТЕЛЬНЫЕ ЭНЕРГЕТИЧЕСКИЕ ДОРОЖКИ
// ==========================================

let connectorUniforms = null;

if (elevatorRole === "exit") {

connectorUniforms = {
  uPosition: { value: -1 },
  uStrength: { value: 0 },
  uBasePulse: { value: 1.0 }
};

  const connectorMaterial =
    new THREE.ShaderMaterial({

      uniforms: connectorUniforms,

      vertexShader: `
        varying vec2 vConnectorUv;

        void main() {
          vConnectorUv = uv;

          gl_Position =
            projectionMatrix *
            modelViewMatrix *
            vec4(position, 1.0);
        }
      `,

fragmentShader: `
  varying vec2 vConnectorUv;

  uniform float uPosition;
  uniform float uStrength;
  uniform float uBasePulse;

  void main() {

    // ==========================================
    // ЭНЕРГЕТИЧЕСКИЙ ИМПУЛЬС
    // ==========================================

    float distanceToWave =
      abs(vConnectorUv.x - uPosition);

    float wave = 1.0 - smoothstep(
      0.0,
      0.35,
      distanceToWave
    );

    // ==========================================
    // ПОПЕРЕЧНЫЙ ПРОФИЛЬ ПРОВОДНИКА
    // ==========================================

    float across =
      vConnectorUv.y * 2.0 - 1.0;

    float edgeDistance = abs(across);

    // Видимая часть проводника.

    float wireMask = 1.0 - smoothstep(
      0.43,
      0.50,
      edgeDistance
    );

    // Имитация округлой поверхности.

    float rounded = sqrt(
      max(
        0.0,
        1.0 - pow(across / 0.50, 2.0)
      )
    );

    // Мягкий продольный блик.

    float highlight = exp(
      -pow((across + 0.16) * 8.0, 2.0)
    );

    vec3 baseColor =
      vec3(0.18, 0.34, 0.40);

    vec3 wireColor =
      baseColor *
      (0.55 + rounded * 0.65) *
      uBasePulse;

    wireColor +=
      vec3(0.20, 0.29, 0.32) *
      highlight * 0.35;

    // Энергия проходит внутри проводника.

    vec3 energyColor =
      vec3(0.48, 0.86, 1.0);

    wireColor +=
      energyColor *
      wave *
      uStrength *
      (0.65 + rounded * 0.35);

    // ==========================================
    // МЯГКАЯ ТЕНЬ ВОКРУГ ПРОВОДНИКА
    // ==========================================

    float shadow = (
      1.0 - smoothstep(
        0.20,
        0.98,
        abs(across - 0.12)
      )
    ) * 0.35;

    vec3 shadowColor =
      vec3(0.035, 0.045, 0.055);

    float alpha =
      wireMask +
      shadow * (1.0 - wireMask);

    vec3 color = (
      wireColor * wireMask +
      shadowColor * shadow *
      (1.0 - wireMask)
    ) / max(alpha, 0.0001);

    gl_FragColor = vec4(color, alpha);

    #include <colorspace_fragment>
  }
`,

      transparent: true,
depthWrite: false,
toneMapped: false
    });

const frameFront =
  outerFrameOffset - outerFrameDepth / 2 - 0.018;

// Поверхность стены со стороны комнаты.
// Учитываем также выступающие декоративные швы.

const wallFront = -0.047;

const frameBottomY =
  this.floorY + style.doorH;

const frameTopY =
  frameBottomY + outerFrameTopHeight;

const displayBottomY =
  displayY - displayHeight / 2;

const displayBack =
  displayNormalOffset + displayDepth / 2;

// ==========================================
// ПАРАМЕТРЫ ЭНЕРГЕТИЧЕСКИХ ДОРОЖЕК
// ==========================================

const frameTrackWidth = 0.145;
const wallTrackWidth = 0.145;

const positions = [];
const uvs = [];
const indices = [];

// ==========================================
// ПОСТРОЕНИЕ ПЛОСКОЙ ЛОМАНОЙ ДОРОЖКИ
// ==========================================

const addEnergyTrack = (points, width) => {

  if (points.length < 2) return;

  const first = positions.length / 3;

  const distances = [0];
  const directions = [];

  let totalLength = 0;

  for (let i = 1; i < points.length; i++) {

    const a = points[i - 1];
    const b = points[i];

    totalLength += Math.hypot(
      b.x - a.x,
      b.y - a.y,
      b.depth - a.depth
    );

    distances.push(totalLength);

    directions.push(
      new THREE.Vector2(
        b.x - a.x,
        b.y - a.y
      ).normalize()
    );
  }

  if (totalLength < 0.001) return;

  const halfWidth = width / 2;

  for (let i = 0; i < points.length; i++) {

    const point = points[i];

    const before =
      directions[Math.max(0, i - 1)];

    const after =
      directions[Math.min(
        directions.length - 1,
        i
      )];

    const normalA =
      new THREE.Vector2(-before.y, before.x);

    const normalB =
      new THREE.Vector2(-after.y, after.x);

    // Аккуратный угловой стык полос.

    const miter = normalA
      .clone()
      .add(normalB)
      .normalize();

    const miterScale =
      halfWidth /
      Math.max(0.35, miter.dot(normalB));

    const offsetX = miter.x * miterScale;
    const offsetY = miter.y * miterScale;

    // Две стороны плоской дорожки.

    for (const sign of [-1, 1]) {

      const p = makePos(
        point.depth,
        point.x + offsetX * sign,
        point.y + offsetY * sign
      );

      positions.push(p.x, p.y, p.z);

      // 0 — начало маршрута.
      // 1 — дисплей.
      // Импульс следует вдоль всей ломаной.

      uvs.push(
        distances[i] / totalLength,
        sign === -1 ? 0 : 1
      );
    }
  }

  for (let i = 0; i < points.length - 1; i++) {

    const a = first + i * 2;

    indices.push(
      a,
      a + 1,
      a + 2,

      a + 1,
      a + 3,
      a + 2
    );
  }
};

// ==========================================
// ДОРОЖКИ НА ВЕРХНЕЙ ПЕРЕМЫЧКЕ
// ==========================================

// Координаты в локальной плоскости лифта.
// От нижней части рамы к дисплею.

const frameRoutes = [
  [
    [2.85, 0.035],
    [2.85, 0.28],
    [2.73, 0.40],
    [1.10, 0.40],
    [0.96, 0.54]
  ],
  [
    [2.05, 0.035],
    [2.05, 0.14],
    [1.93, 0.26],
    [0.83, 0.26],
    [0.65, 0.44]
  ],
  [
    [1.20, 0.035],
    [1.20, 0.06],
    [1.14, 0.12],
    [0.72, 0.12],
    [0.35, 0.49]
  ]
];

for (const side of [-1, 1]) {

  for (const route of frameRoutes) {

    const points = route.map(([x, y]) => ({
      x: x * side,
      y: frameBottomY + y,
      depth: frameFront
    }));

    const last = points[points.length - 1];

    // Поднимаемся к верхней границе рамы.

    points.push({
      x: last.x,
      y: frameTopY,
      depth: frameFront
    });

    // Соединяем дорожку с корпусом дисплея.

    points.push({
      x: last.x,
      y: displayBottomY + 0.02,
      depth: displayBack
    });

    addEnergyTrack(
      points,
      frameTrackWidth
    );
  }
}

// ==========================================
// ВНЕШНИЕ ДОРОЖКИ НА СТЕНАХ
// ==========================================

for (const side of [-1, 1]) {

  for (let i = 0; i < 2; i++) {

    const screenTrackY =
      displayY - 0.22 + i * 0.44;

    const outerX =
      outerFrameWidth / 2 + 0.65 + i * 0.44;

    const lowerY =
      this.floorY + 5.8 + i * 0.8;

    const endX = 8.8 + i * 0.45;

    const screenEdge =
      displayWidth / 2;

    const points = [

      // Внешний конец маршрута.

      {
        x: side * endX,
        y: lowerY - 0.65,
        depth: wallFront
      },

      {
        x: side * (outerX + 1.30),
        y: lowerY - 0.65,
        depth: wallFront
      },

      {
        x: side * outerX,
        y: lowerY + 0.65,
        depth: wallFront
      },

      // Вертикальный участок вдоль лифта.

      {
        x: side * outerX,
        y: screenTrackY - 0.75,
        depth: wallFront
      },

      // Диагональный поворот к дисплею.

      {
        x: side * (outerX - 0.75),
        y: screenTrackY,
        depth: wallFront
      },

      // Горизонтальная дорожка по стене.

      {
        x: side * (screenEdge + 0.15),
        y: screenTrackY,
        depth: wallFront
      },

      // Соединение с боковой частью дисплея.

      {
        x: side * (screenEdge - 0.03),
        y: screenTrackY,
        depth: displayBack
      }
    ];

    addEnergyTrack(
      points,
      wallTrackWidth
    );
  }
}

// ==========================================
// ЕДИНЫЙ МЕШ ЭНЕРГЕТИЧЕСКОЙ СЕТИ
// ==========================================

const geometry = new THREE.BufferGeometry();

geometry.setAttribute(
  "position",
  new THREE.Float32BufferAttribute(
    positions,
    3
  )
);

geometry.setAttribute(
  "uv",
  new THREE.Float32BufferAttribute(
    uvs,
    2
  )
);

geometry.setIndex(indices);

connectorMaterial.side = THREE.DoubleSide;

const connector = new THREE.Mesh(
  geometry,
  connectorMaterial
);

connector.name =
  `${config.id}_energy_network`;

connector.castShadow = false;
connector.receiveShadow = false;

connector.userData.skipWallMaterialUpdate = true;

group.add(connector);
}

    // Корпус и внешняя рамка дисплея
    // соответствуют материалу рамы лифта.

    const displayBodyMat = materials.outerFrameMat.clone();

    const displayBezelMat = materials.outerFrameMat.clone();

    // ЭТО ГЛАВНЫЙ ЭКРАН С ТЕКСТОМ.
    // Он НЕ стеклянный, а именно яркая световая панель.
    // Поэтому текст будет чётче.
    const displayScreenMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: displayTexture,

      emissive: 0xffffff,
      emissiveMap: displayTexture,
      emissiveIntensity: 0.82,

      roughness: 0.16,
      metalness: 0.0,

      transparent: false,
      toneMapped: false,
    });

    // ЭТО ОТДЕЛЬНОЕ ПЕРЕДНЕЕ СТЕКЛО.
    // На нём НЕТ текста.
    const displayGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.04,
      metalness: 0.0,

      transparent: true,
      opacity: 0.18,

      transmission: 0.0,
      thickness: 0.0,

      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });

    const displayGlowBaseMat = new THREE.MeshStandardMaterial({
      color: 0x11181c,
      roughness: 0.35,
      metalness: 0.15,
    });

    const antsTextureTop = this.createElevatorRunningDotsTexture({
      vertical: false,
      count: 6,
      radius: 8.5,
    });
    antsTextureTop.repeat.set(4.0, 1);

    const antsTextureBottom = this.createElevatorRunningDotsTexture({
      vertical: false,
      count: 6,
      radius: 8.5,
    });
    antsTextureBottom.repeat.set(4.0, 1);

    const antsTextureLeft = this.createElevatorRunningDotsTexture({
      vertical: true,
      count: 5,
      radius: 11.5,
    });
    antsTextureLeft.repeat.set(1, 1.5);

    const antsTextureRight = this.createElevatorRunningDotsTexture({
      vertical: true,
      count: 5,
      radius: 11.5,
    });
    antsTextureRight.repeat.set(1, 1.5);

    const createAntMaterial = (texture) =>
      new THREE.MeshBasicMaterial({
        color: 0x9eefff,
        map: texture,

        transparent: true,
        opacity: 1.0,

        depthWrite: false,
        blending: THREE.AdditiveBlending,

        toneMapped: false,
      });

    const displayAntsMatTop = createAntMaterial(antsTextureTop);
    const displayAntsMatBottom = createAntMaterial(antsTextureBottom);
    const displayAntsMatLeft = createAntMaterial(antsTextureLeft);
    const displayAntsMatRight = createAntMaterial(antsTextureRight);

    // ------------------------------------------
    // ОСНОВНОЙ КОРПУС
    // ------------------------------------------

    addBoxMesh(
      `${config.id}_level_display_body`,
      displayDepth,
      displayHeight,
      displayWidth,
      displayNormalOffset,
      0,
      displayY,
      displayBodyMat,
      false,
    );

    // ------------------------------------------
    // ПЕРЕДНЯЯ МЕТАЛЛИЧЕСКАЯ РАМКА
    // ------------------------------------------

    const bezelThickness = 0.09;
    const bezelDepth = 0.03;
    const bezelNormalOffset =
      displayNormalOffset - displayDepth / 2 - bezelDepth / 2 - 0.004;

    // Верх
    addBoxMesh(
      `${config.id}_level_display_bezel_top`,
      bezelDepth,
      bezelThickness,
      displayWidth,
      bezelNormalOffset,
      0,
      displayY + displayHeight / 2 - bezelThickness / 2,
      displayBezelMat,
      false,
    );

    // Низ
    addBoxMesh(
      `${config.id}_level_display_bezel_bottom`,
      bezelDepth,
      bezelThickness,
      displayWidth,
      bezelNormalOffset,
      0,
      displayY - displayHeight / 2 + bezelThickness / 2,
      displayBezelMat,
      false,
    );

    // Левая сторона
    addBoxMesh(
      `${config.id}_level_display_bezel_left`,
      bezelDepth,
      displayHeight - bezelThickness * 2,
      bezelThickness,
      bezelNormalOffset,
      -(displayWidth / 2 - bezelThickness / 2),
      displayY,
      displayBezelMat,
      false,
    );

    // Правая сторона
    addBoxMesh(
      `${config.id}_level_display_bezel_right`,
      bezelDepth,
      displayHeight - bezelThickness * 2,
      bezelThickness,
      bezelNormalOffset,
      displayWidth / 2 - bezelThickness / 2,
      displayY,
      displayBezelMat,
      false,
    );

    // ------------------------------------------
    // ЯРКИЙ ЭКРАН С ТЕКСТУРОЙ
    // ------------------------------------------

    const screenWidth = displayWidth - bezelThickness * 2 - 0.05;
    const screenHeight = displayHeight - bezelThickness * 2 - 0.05;
    const screenDepth = 0.03;

    const screenNormalOffset =
      displayNormalOffset - displayDepth / 2 - screenDepth / 2 + 0.012;

    addBoxMesh(
      `${config.id}_level_display_screen`,
      screenDepth,
      screenHeight,
      screenWidth,
      screenNormalOffset,
      0,
      displayY,
      displayScreenMat,
      false,
    );

    // ------------------------------------------
    // ПЕРЕДНЕЕ ТОНКОЕ СТЕКЛО
    // ------------------------------------------

    const glassWidth = screenWidth;
    const glassHeight = screenHeight;
    const glassDepth = 0.012;

    const glassNormalOffset =
      screenNormalOffset - screenDepth / 2 - glassDepth / 2 - 0.003;

    addBoxMesh(
      `${config.id}_level_display_glass`,
      glassDepth,
      glassHeight,
      glassWidth,
      glassNormalOffset,
      0,
      displayY,
      displayGlassMat,
      false,
    );

    // ------------------------------------------
    // ТЁМНАЯ ВНУТРЕННЯЯ ОКАНТОВКА
    // ------------------------------------------

    const glowDepth = 0.016;
    const glowThickness = 0.04;
    const glowNormalOffset =
      glassNormalOffset - glassDepth / 2 - glowDepth / 2 - 0.001;

    // Тёмная база под "муравьёв"
    addBoxMesh(
      `${config.id}_level_display_glow_top_base`,
      glowDepth,
      glowThickness,
      glassWidth - 0.06,
      glowNormalOffset,
      0,
      displayY + glassHeight / 2 - glowThickness / 2,
      displayGlowBaseMat,
      false,
    );

    addBoxMesh(
      `${config.id}_level_display_glow_bottom_base`,
      glowDepth,
      glowThickness,
      glassWidth - 0.06,
      glowNormalOffset,
      0,
      displayY - glassHeight / 2 + glowThickness / 2,
      displayGlowBaseMat,
      false,
    );

    addBoxMesh(
      `${config.id}_level_display_glow_left_base`,
      glowDepth,
      glassHeight - glowThickness * 2 - 0.02,
      glowThickness,
      glowNormalOffset,
      -(glassWidth / 2 - glowThickness / 2),
      displayY,
      displayGlowBaseMat,
      false,
    );

    addBoxMesh(
      `${config.id}_level_display_glow_right_base`,
      glowDepth,
      glassHeight - glowThickness * 2 - 0.02,
      glowThickness,
      glowNormalOffset,
      glassWidth / 2 - glowThickness / 2,
      displayY,
      displayGlowBaseMat,
      false,
    );

    // ------------------------------------------
    // БЕГУЩИЕ ГОЛУБЫЕ ТОЧКИ
    // ------------------------------------------

    const antsDepth = 0.008;
    const antsThickness = 0.045;

    const antsNormalOffset =
      glowNormalOffset - glowDepth / 2 - antsDepth / 2 - 0.0015;

    const antsTop = addBoxMesh(
      `${config.id}_level_display_ants_top`,
      antsDepth,
      antsThickness,
      glassWidth - 0.08,
      antsNormalOffset,
      0,
      displayY + glassHeight / 2 - antsThickness / 2,
      displayAntsMatTop,
      false,
    );

    const antsBottom = addBoxMesh(
      `${config.id}_level_display_ants_bottom`,
      antsDepth,
      antsThickness,
      glassWidth - 0.08,
      antsNormalOffset,
      0,
      displayY - glassHeight / 2 + antsThickness / 2,
      displayAntsMatBottom,
      false,
    );

    const antsLeft = addBoxMesh(
      `${config.id}_level_display_ants_left`,
      antsDepth,
      glassHeight - antsThickness * 2 - 0.02,
      antsThickness,
      antsNormalOffset,
      -(glassWidth / 2 - antsThickness / 2),
      displayY,
      displayAntsMatLeft,
      false,
    );

    const antsRight = addBoxMesh(
      `${config.id}_level_display_ants_right`,
      antsDepth,
      glassHeight - antsThickness * 2 - 0.02,
      antsThickness,
      antsNormalOffset,
      glassWidth / 2 - antsThickness / 2,
      displayY,
      displayAntsMatRight,
      false,
    );
    // ==========================================
    // ДЕКОРАТИВНЫЙ ПОРОГ У ВХОДА
    // ==========================================
    //
    // Он закрывает чёрную полоску пола у входа,
    // но не влияет на физику.

    const thresholdDepth = 0.22;
    const thresholdHeight = 0.035;
    const thresholdWidth = style.cabinW - 0.04;

    // Ставим порог почти у плоскости комнаты.
    const thresholdOffset = thresholdDepth / 2 + 0.01;

    // === ДВЕРИ ===

    const doorOffset = config.doorOffset ?? 0.7;
    const slideDistance = style.openOffset - style.closedOffset;

    const addDoorSeams = (mesh, side) => {
      const seamWidth = 0.05;
      const seamHeight = style.doorH + 0.02;
      const seamThickness = 0.01;
      const edgeCapThickness = 0.022;

      if (basis.slideAxis === "x") {
        // Обычная ориентация: створки едут по X.
        const isLeftLeaf = side === -1;
        const innerEdgeX = isLeftLeaf ? style.doorW / 2 : -style.doorW / 2;
        const edgeDir = isLeftLeaf ? 1 : -1;

        const edgeCap = new THREE.Mesh(
          new THREE.BoxGeometry(
            edgeCapThickness,
            seamHeight,
            style.doorD + 0.02,
          ),
          materials.seamMat,
        );

        edgeCap.position.set(
          innerEdgeX + edgeDir * (edgeCapThickness / 2 + 0.002),
          0,
          0,
        );

        edgeCap.castShadow = true;
        edgeCap.receiveShadow = true;
        mesh.add(edgeCap);

        const seamOffsetZ = style.doorD / 2 + seamThickness / 2 + 0.003;

        const createSeamStrip = (zOffset) => {
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(seamWidth, seamHeight, seamThickness),
            materials.seamMat,
          );

          strip.position.set(
            innerEdgeX - edgeDir * (seamWidth / 2 - 0.01),
            0,
            zOffset,
          );

          strip.castShadow = true;
          strip.receiveShadow = true;
          mesh.add(strip);
        };

        createSeamStrip(seamOffsetZ);
        createSeamStrip(-seamOffsetZ);

        return;
      }

      // Повернутая ориентация: створки едут по Z.
      const isNegativeLeaf = side === -1;
      const innerEdgeZ = isNegativeLeaf ? style.doorW / 2 : -style.doorW / 2;
      const edgeDir = isNegativeLeaf ? 1 : -1;

      const edgeCap = new THREE.Mesh(
        new THREE.BoxGeometry(style.doorD + 0.02, seamHeight, edgeCapThickness),
        materials.seamMat,
      );

      edgeCap.position.set(
        0,
        0,
        innerEdgeZ + edgeDir * (edgeCapThickness / 2 + 0.002),
      );

      edgeCap.castShadow = true;
      edgeCap.receiveShadow = true;
      mesh.add(edgeCap);

      const seamOffsetX = style.doorD / 2 + seamThickness / 2 + 0.003;

      const createSeamStrip = (xOffset) => {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(seamThickness, seamHeight, seamWidth),
          materials.seamMat,
        );

        strip.position.set(
          xOffset,
          0,
          innerEdgeZ - edgeDir * (seamWidth / 2 - 0.01),
        );

        strip.castShadow = true;
        strip.receiveShadow = true;
        mesh.add(strip);
      };

      createSeamStrip(seamOffsetX);
      createSeamStrip(-seamOffsetX);
    };

    const createLeaf = (side) => {
      const doorMaterial =
        side === -1 ? materials.doorMatLeft : materials.doorMatRight;
      const mesh = new THREE.Mesh(
        makeBoxGeometry(style.doorD, style.doorH, style.doorW),
        doorMaterial,
      );

      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      addDoorSeams(mesh, side);
      const glowMaterial = addDoorCircuitOverlay(mesh, side);

      const closedPosition = side * style.closedOffset;
      mesh.position.copy(makePos(doorOffset, closedPosition, doorY));

      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
        material: this.matStandard,
        collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
        collisionFilterMask:
          CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
      });

      body.addShape(
        new CANNON.Box(
          makeCannonHalfExtents(style.doorD, style.doorH, style.doorW),
        ),
      );

      body.position.copy(mesh.position);
      this.addBody(body);

      group.add(mesh);

      if (this.sceneManager && Array.isArray(this.sceneManager.walls)) {
        this.sceneManager.walls.push({
          mesh,
          isElevatorDoor: true,
          skipMaterialUpdate: true,
        });
      }

      return {
        mesh,
        body,
        side,
        glowMaterial,
        closedPosition: body.position[basis.slideAxis],
      };
    };

    const leafA = createLeaf(-1);
    const leafB = createLeaf(1);

    this.registerRoomElevator({
      id: config.id,
      // Пространственный источник звука лифта.
soundPosition: makePos(
  -0.15,
  0,
  displayY
),

      levelNumber,
      elevatorRole,

      displayActive: elevatorRole !== "exit",

      slideAxis: basis.slideAxis,
      slideDistance,

      openState: 0.0,
      targetOpenState: 0.0,

      leaves: [leafA, leafB],

      glowMaterials: [leafA.glowMaterial, leafB.glowMaterial],
      connectorUniforms: connectorUniforms,

      displayScreenMaterial: displayScreenMat,
            ownedTextures: [
        materials.cabinSideWallMat.map,
        materials.cabinBackWallMat.map,

        materials.doorCircuitMatLeft.map,
        materials.doorCircuitMatRight.map,

        antsTextureTop,
        antsTextureBottom,
        antsTextureLeft,
        antsTextureRight,
      ],

      antMaterials: [
        {
          material: displayAntsMatTop,
          texture: antsTextureTop,
          axis: "x",
          direction: 1,
          speedMultiplier: 1.0,
        },
        {
          material: displayAntsMatBottom,
          texture: antsTextureBottom,
          axis: "x",
          direction: -1,
          speedMultiplier: 1.0,
        },
        {
          material: displayAntsMatLeft,
          texture: antsTextureLeft,
          axis: "y",
          direction: elevatorRole === "exit" ? 1 : -1,
          speedMultiplier: 1.2,
        },
        {
          material: displayAntsMatRight,
          texture: antsTextureRight,
          axis: "y",
          direction: elevatorRole === "exit" ? -1 : 1,
          speedMultiplier: 1.2,
        },
      ],
    });

    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    this.registerMesh(group);

    if (config.id === "room2_exit") {
      this.scene.updateMatrixWorld(true);

      const centralPos = new THREE.Vector3(0, 4.88, 11.25);

      const newExitPos = new THREE.Vector3(0, 4.88, -39.75);

      const lights = [];

      this.scene.traverse((obj) => {
        if (!obj.isLight) return;

        const worldPos = new THREE.Vector3();
        obj.getWorldPosition(worldPos);

        lights.push({
          name: obj.name || "(no name)",
          type: obj.type,
          intensity: obj.intensity,
          visible: obj.visible,

          worldPosition: worldPos.toArray(),

          distanceToCentral: worldPos.distanceTo(centralPos),

          distanceToNewExit: worldPos.distanceTo(newExitPos),

          parent: obj.parent?.name || "(no name)",
        });
      });

      console.log("============ ALL LIGHTS NEAR ELEVATORS ============");

      console.table(
        lights
          .filter(
            (light) =>
              light.distanceToCentral < 12 || light.distanceToNewExit < 12,
          )
          .sort(
            (a, b) =>
              Math.min(a.distanceToCentral, a.distanceToNewExit) -
              Math.min(b.distanceToCentral, b.distanceToNewExit),
          ),
      );
    }

    return {
      id: config.id,
      group,
      leafA,
      leafB,
      basis,
    };
  }

  createRoom2ExitCabinVisual({
    parent,
    frontX,
    centerZ,
    depth = 5.0,
    width = 7.5,
    height = 10.0,
  }) {
    const group = new THREE.Group();
    group.name = "Room2ExitCabin";

    const centerX = frontX + depth / 2;
    const centerY = this.floorY + height / 2;
    const backX = frontX + depth;

    const wallThickness = 0.08;
    const floorThickness = 0.08;
    const ceilingThickness = 0.08;

    // === МАТЕРИАЛЫ ===

    const sideWallMat = new THREE.MeshStandardMaterial({
      color: 0x6f777c,
      roughness: 0.58,
      metalness: 0.32,
      emissive: 0x24282b,
      emissiveIntensity: 0.18,
    });

    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0x6f777c,
      roughness: 0.58,
      metalness: 0.32,
      emissive: 0x6f777c,
      emissiveIntensity: 0.32,
    });

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x4b5256,
      roughness: 0.72,
      metalness: 0.22,
    });

    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x1c2730,
      roughness: 0.65,
      metalness: 0.2,
    });

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.0,
    });

    const addPart = ({
      name,
      geometry,
      position,
      material,
      cameraWall = true,
    }) => {
      const mesh = new THREE.Mesh(geometry, material);

      mesh.name = name;
      mesh.position.copy(position);

      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.skipWallMaterialUpdate = true;

      group.add(mesh);

      if (
        cameraWall &&
        this.sceneManager &&
        Array.isArray(this.sceneManager.walls)
      ) {
        this.sceneManager.walls.push({
          mesh,
          isElevatorCabinWall: true,
          skipMaterialUpdate: true,
        });
      }

      return mesh;
    };

    // === ПОЛ ===

    addPart({
      name: "Room2ExitCabin_Floor",
      geometry: new THREE.BoxGeometry(depth, floorThickness, width),
      position: new THREE.Vector3(
        centerX,
        this.floorY + floorThickness / 2,
        centerZ,
      ),
      material: floorMat,
      cameraWall: false,
    });

    // === ПОТОЛОК ===

    addPart({
      name: "Room2ExitCabin_Ceiling",
      geometry: new THREE.BoxGeometry(depth, ceilingThickness, width),
      position: new THREE.Vector3(
        centerX,
        this.floorY + height - ceilingThickness / 2,
        centerZ,
      ),
      material: ceilingMat,
    });

    // === БОКОВЫЕ СТЕНЫ ===
    //
    // Кабина идёт вдоль X.
    // Поэтому боковины стоят по Z.

    addPart({
      name: "Room2ExitCabin_SideA",
      geometry: new THREE.BoxGeometry(depth, height, wallThickness),
      position: new THREE.Vector3(centerX, centerY, centerZ - width / 2),
      material: sideWallMat,
    });

    addPart({
      name: "Room2ExitCabin_SideB",
      geometry: new THREE.BoxGeometry(depth, height, wallThickness),
      position: new THREE.Vector3(centerX, centerY, centerZ + width / 2),
      material: sideWallMat,
    });

    // === ЗАДНЯЯ СТЕНА ===
    //
    // Передняя сторона на x = frontX остаётся открытой:
    // там находятся двери.
    //
    // Дальний торец — x = backX.

    addPart({
      name: "Room2ExitCabin_BackWall",
      geometry: new THREE.BoxGeometry(wallThickness, height, width),
      position: new THREE.Vector3(backX - wallThickness / 2, centerY, centerZ),
      material: backWallMat,
    });

    // === СВЕТИЛЬНИК ===

    const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 2.8), lampMat);

    lamp.name = "Room2ExitCabin_Lamp";

    lamp.position.set(centerX, this.floorY + height - 0.08, centerZ);

    lamp.userData.skipWallMaterialUpdate = true;

    group.add(lamp);

    // === РЕАЛЬНЫЙ СВЕТ ===
    //
    // Такой же тип, цвет и интенсивность,
    // как у центральной кабины.

    const light = new THREE.RectAreaLight(0xfff0dd, 4.0, 3.2, 3.2);

    light.name = "Room2ExitCabin_Light";

    light.position.set(centerX, this.floorY + height - 0.12, centerZ);

    light.rotation.x = -Math.PI / 2;

    group.add(light);

    parent.add(group);

    return group;
  }

  buildThirdRoom() {
    // Черновик уровня 3:
    // длинная комната, ниша на дальней стене и две простые фигуры.
    const roomW = 30;
    const roomD = 45;
    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    const frontZ = 7.5;
    const centerZ = -15.0;
    const backZ = frontZ - roomD; // -37.5

    // Пол уровня 3
    this.addTiledWall(
      roomW,
      roomD,
      new THREE.Vector3(0, this.floorY, centerZ),
      new THREE.Vector3(-Math.PI / 2, 0, 0),
      0,
      0,
      0x34495e,
    );

    // Потолок
    this.addTiledWall(
      roomW,
      roomD,
      new THREE.Vector3(0, this.ceilingY, centerZ),
      new THREE.Vector3(Math.PI / 2, 0, 0),
    );

    // Левая стена
    this.addPanelWall(
      roomD,
      wallH,
      new THREE.Vector3(-15, wallCenterY, centerZ),
      new THREE.Vector3(0, Math.PI / 2, 0),
    );

    // Правая стена
    this.addPanelWall(
      roomD,
      wallH,
      new THREE.Vector3(15, wallCenterY, centerZ),
      new THREE.Vector3(0, -Math.PI / 2, 0),
    );

    // Дальняя стена
    this.addPanelWall(
      roomW,
      wallH,
      new THREE.Vector3(0, wallCenterY, backZ),
      new THREE.Vector3(0, 0, 0),
    );

    // Передняя стена с проёмом под стартовый лифт
    const elW = 7.5;
    const elH = 10.0;

    this.addPanelWallWithElevatorOpening({
      wallWidth: roomW,
      wallHeight: wallH,

      wallZ: frontZ,
      rotationY: Math.PI,

      openingWidth: elW,
      openingHeight: elH,

      reverseGrid: true,
    });
    // === СТАРТОВЫЙ ЛИФТ СЕКТОРА 3 ===
    this.room3StartElevator = this.createRoomElevator({
      id: "room3_start",
      name: "Room3StartElevator",

      wall: "front_out",

      x: 0,
      z: frontZ,

      levelNumber: 3,
      elevatorRole: "start",
    });

    // === НИША НА ДАЛЬНЕЙ СТЕНЕ ===
    this.buildRoom3NicheVisual();
    this.buildRoom3DraftFiguresVisual();
  }

  createRoom3ChalkTextMesh(text = "Coming soon...") {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;

    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();

    // Небольшой наклон всей надписи, будто написано рукой.
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(-0.055);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Более тонкий рукописный стиль.
    // На Windows обычно есть Segoe Print / Comic Sans MS.
    ctx.font = 'italic 82px "Segoe Print", "Comic Sans MS", cursive';

    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.shadowColor = "rgba(255,255,255,0.08)";
    ctx.shadowBlur = 2;

    const drawChalkLine = (str, x, y) => {
      // Не 6 проходов, а 2-3, чтобы текст был тоньше.
      for (let i = 0; i < 3; i++) {
        const dx = (Math.random() - 0.5) * 1.4;
        const dy = (Math.random() - 0.5) * 1.4;
        ctx.fillText(str, x + dx, y + dy);
      }
    };

    drawChalkLine("Coming", 0, -48);
    drawChalkLine("soon...", 0, 48);

    // Лёгкая меловая пыль, но не слишком много.
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 0.8;

    for (let i = 0; i < 60; i++) {
      const x = -360 + Math.random() * 720;
      const y = -120 + Math.random() * 240;
      const len = 2 + Math.random() * 7;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + (Math.random() - 0.5) * 1.5);
      ctx.stroke();
    }

    ctx.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.5), material);

    mesh.name = "Room3ChalkText";
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.skipWallMaterialUpdate = true;

    return mesh;
  }

  buildRoom3NicheVisual() {
    const backZ = -37.38;
    const nicheY = this.floorY + 5.0;

    const nicheMat = new THREE.MeshStandardMaterial({
      color: 0x111820,
      roughness: 0.9,
      metalness: 0.1,
      emissive: 0x001122,
      emissiveIntensity: 0.12,
    });

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2b3035,
      roughness: 0.55,
      metalness: 0.45,
    });

    const group = new THREE.Group();
    group.name = "Room3NicheVisual";

    // Тёмная внутренняя плоскость ниши
    const nicheBack = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 5.0, 0.16),
      nicheMat,
    );
    nicheBack.position.set(0, nicheY, backZ);
    group.add(nicheBack);
    // Надпись мелом на доске
    const chalkText = this.createRoom3ChalkTextMesh("Coming soon...");
    chalkText.position.set(0, nicheY, backZ + 0.095);
    group.add(chalkText);

    // Рама вокруг ниши
    const frameTop = new THREE.Mesh(
      new THREE.BoxGeometry(9.8, 0.35, 0.3),
      frameMat,
    );
    frameTop.position.set(0, nicheY + 2.65, backZ + 0.05);
    group.add(frameTop);

    const frameBottom = new THREE.Mesh(
      new THREE.BoxGeometry(9.8, 0.35, 0.3),
      frameMat,
    );
    frameBottom.position.set(0, nicheY - 2.65, backZ + 0.05);
    group.add(frameBottom);

    const frameLeft = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 5.35, 0.3),
      frameMat,
    );
    frameLeft.position.set(-4.9, nicheY, backZ + 0.05);
    group.add(frameLeft);

    const frameRight = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 5.35, 0.3),
      frameMat,
    );
    frameRight.position.set(4.9, nicheY, backZ + 0.05);
    group.add(frameRight);

    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    this.registerMesh(group);
  }

  buildRoom3DraftFiguresVisual() {
    // Две временные фигуры перед нишей.
    // Потом заменим их на нормальные интерактивные объекты.
    const cubeMat = new THREE.MeshStandardMaterial({
      color: 0x8e44ad,
      roughness: 0.55,
      metalness: 0.1,
    });

    const cylMat = new THREE.MeshStandardMaterial({
      color: 0xe67e22,
      roughness: 0.55,
      metalness: 0.1,
    });

    const group = new THREE.Group();
    group.name = "Room3DraftFiguresVisual";

    const cube = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), cubeMat);
    cube.position.set(-3.0, this.floorY + 1.2, -29.5);
    cube.castShadow = true;
    cube.receiveShadow = true;
    group.add(cube);

    const cylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.25, 2.6, 32),
      cylMat,
    );
    cylinder.position.set(3.0, this.floorY + 1.3, -29.5);
    cylinder.castShadow = true;
    cylinder.receiveShadow = true;
    group.add(cylinder);

    this.registerMesh(group);
  }

  buildGlassWall() {
    const wallThickness = 2.0;
    const holeWidth = 24;
    const holeHeight = 11;
    const cornerRadius = 1.5;
    const wallPos = new THREE.Vector3(0, 2.5, 14);

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transmission: 1.0,
      transparent: true,
      opacity: 1,
      thickness: 0.1,
      ior: 1.0,
      specularIntensity: 0.0,
    });

    // Графика
    const glassWallGroup = this.sceneManager.createWallWithWindow(
      this.w,
      20,
      wallThickness,
      holeWidth,
      holeHeight,
      cornerRadius,
      wallPos,
      null,
      wallMat,
      glassMat,
    );

    glassWallGroup.children.forEach((child) => {
      if (child.material === glassMat) child.userData.isGlass = true;
    });

    // Физика стены
    this.physicsManager.createWallWithHole(
      this.w,
      20,
      wallThickness,
      holeWidth,
      holeHeight,
      wallPos,
      null,
      CONFIG.PHYSICS.GROUPS,
    );

    // Физика самого стекла
    const glassPhysicsShape = new CANNON.Box(
      new CANNON.Vec3(holeWidth / 2, holeHeight / 2, 0.1),
    );
    const glassBody = new CANNON.Body({
      mass: 0,
      material: this.matSlippery,
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
    });
    glassBody.addShape(glassPhysicsShape);
    glassBody.position.set(wallPos.x, wallPos.y, wallPos.z);
    this.world.addBody(glassBody);
  }

  buildRoom1Physics() {
    this.setBuildTarget("room");

    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    // === ФИЗИКА КОМНАТЫ №1 ===

    // Пол комнаты №1
    const floor1Body = new CANNON.Body({ mass: 0, material: this.matStandard });
    floor1Body.addShape(new CANNON.Box(new CANNON.Vec3(15, 10, 15)));
    floor1Body.position.set(0, this.floorY - 10, 30);
floor1Body.userData = {
  isRoom1Floor: true,
  surfaceMaterial: "metal_floor"
};
    this.addBody(floor1Body);

    // Внешние стены комнаты №1
    this.createPhysicsWall(-16, wallCenterY, 30, 1, wallH / 2, 15); // Левая
    this.createPhysicsWall(16, wallCenterY, 30, 1, wallH / 2, 15); // Правая
    this.createPhysicsWall(0, wallCenterY, 46, 15, wallH / 2, 1); // Дальняя

    // Фасад комнаты №1 с проёмом под лифт, Z = 15
    this.createPhysicsWall(-9.375, wallCenterY, 15, 5.625, wallH / 2, 0.1);
    this.createPhysicsWall(9.375, wallCenterY, 15, 5.625, wallH / 2, 0.1);
    this.createPhysicsWall(0, 7.5, 15, 3.75, 5, 0.1); // Козырек
  }

  buildRoom2Physics() {
    this.setBuildTarget("room");

    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    const roomW = 30;
    const roomD = 45;
    const frontZ = 7.5;
    const centerZ = -15.0;
    const backZ = frontZ - roomD; // -37.5

    // === ФИЗИКА КОМНАТЫ №2 ===

    // Пол комнаты №2
    const floor2Body = new CANNON.Body({ mass: 0, material: this.matStandard });
    floor2Body.addShape(
      new CANNON.Box(new CANNON.Vec3(roomW / 2, 10, roomD / 2)),
    );
    floor2Body.position.set(0, this.floorY - 10, centerZ);
    this.addBody(floor2Body);

    // Левая стена с физическим отверстием под белый кубик
    this.buildRoom2LeftWallWithSocketPhysics(wallH, wallCenterY);

    // ПРАВАЯ СТЕНА КОМНАТЫ №2
    // Старого бокового физического проёма больше нет.
    this.createPhysicsWall(16, wallCenterY, centerZ, 1, wallH / 2, roomD / 2);

    // === ДАЛЬНЯЯ ФИЗИЧЕСКАЯ СТЕНА С ПРОЁМОМ ПОД НОВЫЙ ЛИФТ ===

    const exitElW = 7.5;
    const exitElH = 10.0;

    const exitSideW = (roomW - exitElW) / 2;

    const exitLeftX = -(exitElW / 2) - exitSideW / 2;

    const exitRightX = exitElW / 2 + exitSideW / 2;

    // Левая часть дальней стены
    this.createPhysicsWall(
      exitLeftX,
      wallCenterY,
      backZ - 1,
      exitSideW / 2,
      wallH / 2,
      1,
    );

    // Правая часть дальней стены
    this.createPhysicsWall(
      exitRightX,
      wallCenterY,
      backZ - 1,
      exitSideW / 2,
      wallH / 2,
      1,
    );

    // Верхняя перемычка над проёмом
    const exitTopH = wallH - exitElH;

    const exitTopCenterY = this.floorY + exitElH + exitTopH / 2;

    this.createPhysicsWall(
      0,
      exitTopCenterY,
      backZ - 1,
      exitElW / 2,
      exitTopH / 2,
      1,
    );

    // Полка-цель в правом углу комнаты
    this.buildRoom2GoalShelfPhysics();

    // Фасад комнаты №2 с проёмом под стартовый лифт, Z = 7.5
    this.createPhysicsWall(-9.375, wallCenterY, frontZ, 5.625, wallH / 2, 0.1);
    this.createPhysicsWall(9.375, wallCenterY, frontZ, 5.625, wallH / 2, 0.1);
  }

  buildRoom3Physics() {
    this.setBuildTarget("room");

    const wallH = this.ceilingY - this.floorY;
    const wallCenterY = this.floorY + wallH / 2;

    const roomW = 30;
    const roomD = 45;
    const frontZ = 7.5;
    const centerZ = -15.0;
    const backZ = frontZ - roomD; // -37.5

    // Пол комнаты №3
    const floor3Body = new CANNON.Body({ mass: 0, material: this.matStandard });
    floor3Body.addShape(
      new CANNON.Box(new CANNON.Vec3(roomW / 2, 10, roomD / 2)),
    );
    floor3Body.position.set(0, this.floorY - 10, centerZ);
    this.addBody(floor3Body);

    // Внешние стены комнаты №3
    this.createPhysicsWall(-16, wallCenterY, centerZ, 1, wallH / 2, roomD / 2);
    this.createPhysicsWall(16, wallCenterY, centerZ, 1, wallH / 2, roomD / 2);
    this.createPhysicsWall(0, wallCenterY, backZ - 1, roomW / 2, wallH / 2, 1);

    // Фасад комнаты №3 с проёмом под стартовый лифт
    this.createPhysicsWall(-9.375, wallCenterY, frontZ, 5.625, wallH / 2, 0.1);
    this.createPhysicsWall(9.375, wallCenterY, frontZ, 5.625, wallH / 2, 0.1);

    // Черновая физика двух фигур.
    // Пока они статичные, чтобы проверить коллизии и масштаб.
    const cubeBody = new CANNON.Body({
      mass: 0,
      material: this.matStandard,
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
    });
    cubeBody.addShape(new CANNON.Box(new CANNON.Vec3(1.2, 1.2, 1.2)));
    cubeBody.position.set(-3.0, this.floorY + 1.2, -29.5);
    this.addBody(cubeBody);

    const cylApproxBody = new CANNON.Body({
      mass: 0,
      material: this.matStandard,
      collisionFilterGroup: CONFIG.PHYSICS.GROUPS.SCENE,
      collisionFilterMask:
        CONFIG.PHYSICS.GROUPS.OBJECTS | CONFIG.PHYSICS.GROUPS.TINY,
    });
    // Пока цилиндр аппроксимируем коробкой для простоты.
    cylApproxBody.addShape(new CANNON.Box(new CANNON.Vec3(1.25, 1.3, 1.25)));
    cylApproxBody.position.set(3.0, this.floorY + 1.3, -29.5);
    this.addBody(cylApproxBody);
  }

  registerRoomElevator(elevator) {
    if (!elevator || !elevator.id) {
      console.warn("[ELEVATOR] Tried to register room elevator without id.");
      return null;
    }

    if (!this.roomElevators) {
      this.roomElevators = new Map();
    }

    const normalizedElevator = {
      id: elevator.id,

      // Номер сектора, к которому относится этот лифт.
      levelNumber: elevator.levelNumber ?? this.currentRoomId,

      // Роль лифта:
      // "start" -> показывает SECTOR XX
      // "exit"  -> до прохождения пустой
      elevatorRole: elevator.elevatorRole ?? "start",

      openState: elevator.openState ?? 0.0,

      targetOpenState: elevator.targetOpenState ?? 0.0,

      // Ось, вдоль которой разъезжаются створки: "x" или "z".
      slideAxis: elevator.slideAxis || "x",

      // Насколько далеко створки уходят в открытом состоянии.
      slideDistance: elevator.slideDistance ?? 3.4,

      // [{ mesh, body?, side, closedPosition }]
      // side: -1 для левой/нижней створки,
      // +1 для правой/верхней.
      leaves: elevator.leaves || [],

      glowMaterials: elevator.glowMaterials || [],
      connectorUniforms: elevator.connectorUniforms || null,
      soundPosition: elevator.soundPosition || null,

      // Материал экрана нужен,
      // чтобы потом менять пустой дисплей на NEXT XX.
      displayScreenMaterial: elevator.displayScreenMaterial || null,

      // Активен ли дисплей сейчас.
      // У start-лифтов — да.
      // У exit-лифтов — нет, пока не выполнена задача.
      displayActive: elevator.displayActive ?? true,

      // ==========================================
      // СОСТОЯНИЕ ДИСПЛЕЯ ЛИФТА
      // ==========================================

      displayState: {
        mode: elevator.elevatorRole === "exit" ? "locked" : "sector",

        completed: 0,
        total: 0,

        nextLevelNumber: null,

        renderedKey: null,
      },

      antMaterials: elevator.antMaterials || [],
            ownedTextures: elevator.ownedTextures || [],
    };

    this.roomElevators.set(normalizedElevator.id, normalizedElevator);

    return normalizedElevator;
  }

 setRoomElevatorOpen(id, isOpen) {

  if (!this.roomElevators) return;

  const elevator = this.roomElevators.get(id);

  if (!elevator) return;

  const target = isOpen ? 1.0 : 0.0;

  // Не перезапускаем уже начатую анимацию.

  if (elevator.targetOpenState === target) return;

  elevator.targetOpenState = target;
  elevator.closeAnimation = null;

// Закрытие любого выходного лифта
// с фиксированной продолжительностью.

if (!isOpen && elevator.elevatorRole === "exit") {

    elevator.closeAnimation = {
      elapsed: 0,
      duration: 1.25,
      startState: elevator.openState
    };

  }

}

  openRoomElevator(id) {
    this.setRoomElevatorOpen(id, true);
  }

  closeRoomElevator(id) {
    this.setRoomElevatorOpen(id, false);
  }

  getRoomElevator(id) {
    if (!this.roomElevators) return null;
    return this.roomElevators.get(id) || null;
  }

  getRoomElevatorOpenState(id) {
    const elevator = this.getRoomElevator(id);
    return elevator ? elevator.openState : 0.0;
  }

  // ==========================================
  // УНИВЕРСАЛЬНОЕ СОСТОЯНИЕ ДИСПЛЕЯ
  // ==========================================

  setElevatorDisplayState(id, options = {}) {
    const elevator = this.getRoomElevator(id);

    if (!elevator?.displayState) return false;

    const state = elevator.displayState;

    const mode = options.mode ?? state.mode;

    const allowedModes = [
      "sector",
      "locked",
      "complete",
      "blocked",
      "next",
      "transition",
    ];

    if (!allowedModes.includes(mode)) {
      console.warn("[ELEVATOR DISPLAY] Unknown mode:", mode);

      return false;
    }

    const total = Math.max(0, Math.floor(options.total ?? state.total));

    const completed = Math.max(
      0,
      Math.min(total, Math.floor(options.completed ?? state.completed)),
    );

    const nextLevelNumber = options.nextLevelNumber ?? state.nextLevelNumber;

    const key = [mode, completed, total, nextLevelNumber].join("|");

    // Не обновляем дисплей,
    // если его состояние не изменилось.

    if (state.renderedKey === key) {
      return false;
    }

    // Анимируем только реальное увеличение
    // прогресса уже работающего дисплея.

    const shouldAnimate =
      state.renderedKey !== null &&
      state.mode === "locked" &&
      (mode === "locked" || mode === "complete") &&
      state.total === total &&
      completed > state.completed;

    const previousCompleted = state.completed;

    // Запускаем финальную реакцию только
    // при первом переходе в режим NEXT.

    const shouldActivateNext =
      mode === "next" && state.mode !== "next" && state.mode !== "transition";

elevator.nextActivation = null;

// При переходе в NEXT позволяем последней
// анимации прогресса полностью завершиться.

if (!shouldActivateNext) {
  elevator.progressAnimation = null;
}

if (elevator.displayScreenMaterial) {
  const material = elevator.displayScreenMaterial;

  material.color.setScalar(1);
  material.emissive.setScalar(1);
  material.emissiveIntensity = 0.82;
}

    state.mode = mode;
    state.completed = completed;
    state.total = total;
    state.nextLevelNumber = nextLevelNumber;

    if (shouldAnimate) {
      this.startElevatorEnergyWave(elevator, false);
      elevator.progressAnimation = {
        from: previousCompleted,
        to: completed,
        total: total,

      
elapsed: 0,

        rollDuration: 0.32,
        pulseDuration: 0.28,
      };

      state.renderedKey = key;

      return true;
    }

    // Пока поддерживаем существующие
    // визуальные режимы дисплея.

    // Рабочий дисплей прогресса комнаты.

    if (mode === "locked" || mode === "complete") {
      const material = elevator.displayScreenMaterial;

      if (material && total > 0) {
        const texture = this.createElevatorLevelDisplayTexture(
          elevator.levelNumber,
          "",
          material.map,
          {
            completed,
            total,
          },
        );

        if (material.map !== texture || material.emissiveMap !== texture) {
          material.map = texture;
          material.emissiveMap = texture;
          material.needsUpdate = true;
        }

        elevator.displayActive = false;
      }
    }

    if (mode === "next" || mode === "transition") {
  if (nextLevelNumber !== null) {

    if (shouldActivateNext) {

      elevator.displayActive = false;

      elevator.nextActivation = {
        elapsed: 0,

        fadeOutDuration: 0.18,
        darkDuration: 0.07,
        fadeInDuration: 0.22,

        duration: 0.75,

        lastFrame: -1,
        switched: false,
        energyStarted: false,

        levelNumber: nextLevelNumber
      };

    } else {

      this.setRoomElevatorDisplay(
        id,
        "NEXT",
        nextLevelNumber
      );

      elevator.displayActive = true;
    }
  }
}

// Выход заблокирован препятствием.

if (mode === "blocked") {

  this.setRoomElevatorDisplay(
    id,
    "BLOCKED",
    nextLevelNumber
  );

  elevator.displayActive = false;

}

    if (mode === "sector") {
      this.setRoomElevatorDisplay(id, "SECTOR", elevator.levelNumber);

      elevator.displayActive = true;
    }

    state.renderedKey = key;

    return true;
  }

  setRoomElevatorDisplay(id, label, levelNumber) {
    const elevator = this.getRoomElevator(id);

    if (!elevator || !elevator.displayScreenMaterial) {
      return;
    }

    const material = elevator.displayScreenMaterial;

    // Текущая текстура экрана.

    const existingTexture = material.map;

    // Перерисовываем существующий Canvas.

    const texture = this.createElevatorLevelDisplayTexture(
      levelNumber,
      label,
      existingTexture,
    );

    // Назначаем текстуру материалу только
    // при её первоначальном создании.

    if (material.map !== texture || material.emissiveMap !== texture) {
      material.map = texture;
      material.emissiveMap = texture;
      material.needsUpdate = true;
    }
  }

  activateExitElevator(levelNumber) {
    if (!this.roomElevators) return null;

    // Находим выходной лифт именно текущего сектора.
    const exitElevator = [...this.roomElevators.values()].find(
      (elevator) =>
        elevator.elevatorRole === "exit" &&
        elevator.levelNumber === levelNumber,
    );

    if (!exitElevator) {
      console.warn(
        `[ELEVATOR] Exit elevator for sector ${levelNumber} not found.`,
      );

      return null;
    }

    const nextLevelNumber = levelNumber + 1;

    this.setElevatorDisplayState(exitElevator.id, {
      mode: "next",
      nextLevelNumber,
    });

    return exitElevator;
  }

  // === ЕДИНЫЙ API ДВЕРЕЙ ЛИФТОВ ===
  //
  // Все лифты создаются через createRoomElevator()
  // и хранятся в roomElevators.

  setElevatorOpen(id, isOpen) {
    this.setRoomElevatorOpen(id, isOpen);
  }

  openElevator(id) {
    this.setElevatorOpen(id, true);
  }

  closeElevator(id) {
    this.setElevatorOpen(id, false);
  }

  getElevatorOpenState(id) {
    return this.getRoomElevatorOpenState(id);
  }

  // ==========================================
  // АНИМАЦИЯ ПРОГРЕССА ДИСПЛЕЯ
  // ==========================================

  updateElevatorProgressAnimation(elevator, dt) {
    const animation = elevator.progressAnimation;

    if (!animation) return;

    const material = elevator.displayScreenMaterial;
    const texture = material?.map;
    const canvas = texture?.image;

    if (!material || !canvas) {
      elevator.progressAnimation = null;
      return;
    }

// Ждём фактического завершения
// всей передачи энергии.

if (elevator.energyWave) return;



animation.elapsed += Math.max(0, dt);

    const rollDuration = animation.rollDuration;
    const pulseDuration = animation.pulseDuration;

    // ==========================================
    // ПРОКРУЧИВАНИЕ ЧИСЛА
    // ==========================================

    if (animation.elapsed < rollDuration) {
      this.drawElevatorProgressScreen(canvas, animation.to, animation.total, {
        from: animation.from,
        progress: animation.elapsed / rollDuration,
      });

      texture.needsUpdate = true;

      return;
    }

    // Один раз рисуем окончательное значение.

    if (!animation.finalRendered) {
      this.drawElevatorProgressScreen(canvas, animation.to, animation.total);

      texture.needsUpdate = true;

      animation.finalRendered = true;
    }

    // ==========================================
    // КОРОТКИЙ СВЕТОВОЙ ИМПУЛЬС
    // ==========================================

    const pulseProgress = Math.min(
      1,
      (animation.elapsed - rollDuration) / pulseDuration,
    );

    const pulse = Math.sin(Math.PI * pulseProgress);

    material.emissiveIntensity = 0.82 + pulse * 0.55;

    // Полное завершение анимации.

    if (pulseProgress >= 1) {
      material.emissiveIntensity = 0.82;

      elevator.progressAnimation = null;
    }
  }

  // ==========================================
  // ФИНАЛЬНАЯ АКТИВАЦИЯ ДИСПЛЕЯ
  // ==========================================

  // ==========================================
  // ЗАПУСК ЭНЕРГЕТИЧЕСКОЙ ВОЛНЫ
  // ==========================================

  startElevatorEnergyWave(elevator, isFinal = false) {
    if (!elevator || elevator.elevatorRole !== "exit") {
      return;
    }

// Звук обычной энергетической волны.

if (!isFinal && elevator.soundPosition) {

  audioManager.playEnergyTravel(
    elevator.soundPosition,
    elevator.soundPosition,
    1.0
  );

}

    elevator.energyWave = {
      elapsed: 0,

     duration: isFinal ? 0.35 : 0.85,
      connectorDuration: 0.15,

      strength: isFinal ? 3.5 : 2.0,

     width: isFinal ? 0.14 : 0.12,

      direction: isFinal ? -1 : 1,
    };
  }

  // ==========================================
  // ОБНОВЛЕНИЕ ЭНЕРГЕТИЧЕСКОЙ ВОЛНЫ
  // ==========================================

 updateElevatorEnergyWave(elevator, dt) {
  const wave = elevator.energyWave;

  if (!wave) return;

  wave.elapsed += Math.max(0, dt);

  const doorDuration = wave.duration;
  const connectorDuration = wave.connectorDuration;

  const totalDuration =
    doorDuration + connectorDuration;

  const isFinal = wave.direction === -1;

  let doorPosition = 0;
  let doorStrength = 0;

  let connectorPosition = 0;
  let connectorStrength = 0;

  const clamp = (value) =>
    Math.max(0, Math.min(1, value));

  // ==========================================
  // ОБЫЧНЫЙ ЭТАП — ОТ ДВЕРИ К ДИСПЛЕЮ
  // ==========================================

if (!isFinal) {

  // Единый прогресс для створок
  // и соединительных проводников.

  const t = clamp(
    wave.elapsed / totalDuration
  );

  // Энергия поднимается по створкам.

  doorPosition = THREE.MathUtils.lerp(
    -wave.width,
    1,
    t
  );

  doorStrength = wave.strength;

  // Одновременно энергия движется
  // по соединительным проводникам.

  connectorPosition = t;
  connectorStrength = wave.strength;

  // ==========================================
  // ФИНАЛ — ОТ ДИСПЛЕЯ К ДВЕРИ
  // ==========================================

  } else {

    if (wave.elapsed < connectorDuration) {

      const t = clamp(
        wave.elapsed / connectorDuration
      );

      connectorPosition = 1 - t;
      connectorStrength = wave.strength;

    } else {

      const t = clamp(
        (wave.elapsed - connectorDuration) /
        doorDuration
      );

      doorPosition = THREE.MathUtils.lerp(
        1,
        -wave.width,
        t
      );

      doorStrength = wave.strength;

      // Остаточное свечение соединения
      // плавно исчезает.

      connectorPosition = 0;

      connectorStrength =
        wave.strength *
        Math.max(0, 1 - t * 12);
    }
  }

  // ==========================================
  // ЗАВЕРШЕНИЕ ПЕРЕДАЧИ ЭНЕРГИИ
  // ==========================================

  const finished =
    wave.elapsed >= totalDuration;

  if (finished) {
    doorStrength = 0;
    connectorStrength = 0;
  }

  // Передаём параметры створкам.

  for (const material of elevator.glowMaterials || []) {

    const uniforms =
      material?.userData?.energyUniforms;

    if (!uniforms) continue;

    uniforms.uEnergyPosition.value =
      doorPosition;

    uniforms.uEnergyStrength.value =
      doorStrength;

    uniforms.uEnergyWidth.value =
      wave.width;
  }

  // Передаём параметры соединительным дорожкам.

  const connector = elevator.connectorUniforms;

  if (connector) {

    connector.uPosition.value =
      connectorPosition;

    connector.uStrength.value =
      connectorStrength;
  }

 if (finished) {
  elevator.energyWave = null;

  // Финальная энергия достигла конца схемы.
  // Начинаем переключение питания.

  if (isFinal) {
    elevator.relayElapsed = 0;
  }
}
}

updateElevatorNextActivation(elevator, dt) {
  const animation = elevator.nextActivation;

  if (!animation) return;

  // Дожидаемся завершения последнего
  // обновления прогресса.

  if (elevator.progressAnimation) return;

  const material = elevator.displayScreenMaterial;
  const texture = material?.map;
  const canvas = texture?.image;

  if (!material || !canvas) {
    elevator.nextActivation = null;
    return;
  }

  animation.elapsed += Math.max(0, dt);

  const fadeOut = animation.fadeOutDuration;
  const darkEnd = fadeOut + animation.darkDuration;

  // ==========================================
  // ФАЗА 1 — ЗАТУХАНИЕ СТАРОГО ЭКРАНА
  // ==========================================

  if (animation.elapsed < fadeOut) {

    const t = animation.elapsed / fadeOut;
    const brightness = 1 - t;

    material.color.setScalar(brightness);
    material.emissive.setScalar(brightness);

    return;
  }

  // ==========================================
  // ФАЗА 2 — ПОЛНОСТЬЮ ЧЁРНЫЙ ЭКРАН
  // ==========================================

  if (!animation.switched) {

    material.color.setScalar(0);
    material.emissive.setScalar(0);

    this.drawElevatorNextScreen(
      canvas,
      animation.levelNumber,
      0
    );

    texture.needsUpdate = true;

    animation.switched = true;
  }

  if (animation.elapsed < darkEnd) {
    return;
  }

  // ==========================================
  // ФАЗА 3 — ПОЯВЛЕНИЕ NEXT SECTOR
  // ==========================================

  const activeTime =
    animation.elapsed - darkEnd;

  const visibility = Math.min(
    1,
    activeTime / animation.fadeInDuration
  );

  material.color.setScalar(visibility);
  material.emissive.setScalar(visibility);

  // Отправляем энергию только при появлении
  // нового изображения.

  if (!animation.energyStarted) {

    this.startElevatorEnergyWave(elevator, true);

    animation.energyStarted = true;

    elevator.displayActive = true;
  }

  // ==========================================
  // ФАЗА 4 — СВЕТОВАЯ АКТИВАЦИЯ
  // ==========================================

  const t = Math.min(
    1,
    activeTime / animation.duration
  );

  const pulse = Math.sin(Math.PI * t);

  material.emissiveIntensity =
    0.82 + pulse * 1.2;

  const frame = Math.floor(activeTime * 30);

  if (frame !== animation.lastFrame || t >= 1) {

    this.drawElevatorNextScreen(
      canvas,
      animation.levelNumber,
      t
    );

    texture.needsUpdate = true;

    animation.lastFrame = frame;
  }

  if (t >= 1) {

    material.color.setScalar(1);
    material.emissive.setScalar(1);

    material.emissiveIntensity = 0.82;

    elevator.nextActivation = null;
  }
}

// ==========================================
// ЭНЕРГЕТИЧЕСКОЕ СОСТОЯНИЕ ЛИФТА
// ==========================================

updateElevatorPowerState(elevator, dt, doorGlowPulse) {

  let doorIntensity = doorGlowPulse;
  let networkIntensity = 0.25 + doorGlowPulse * 1.8;

  let doorOpacity = 1.0;

  const connector = elevator.connectorUniforms;

  // Входные лифты сохраняют обычное поведение.

  if (elevator.elevatorRole === "exit") {

    const mode = elevator.displayState?.mode;

    const nextMode =
      mode === "next" ||
      mode === "transition";

    const ready =
      nextMode &&
      elevator.displayActive &&
      !elevator.energyWave &&
      !elevator.progressAnimation;

    // ==========================================
    // СТАБИЛЬНОЕ ПИТАНИЕ АКТИВНОГО ВЫХОДА
    // ==========================================

    if (ready) {

      doorIntensity = 0.53;
      networkIntensity = 1.204;

      // ==========================================
      // КРАТКОВРЕМЕННОЕ ПЕРЕКЛЮЧЕНИЕ РЕЛЕ
      // ==========================================

      if (elevator.relayElapsed != null) {

        elevator.relayElapsed += Math.max(0, dt);

        const relayDuration = 0.20;

        const t = Math.min(
          1,
          elevator.relayElapsed / relayDuration
        );

        // Провал яркости до 40% и восстановление.

        const power =
          1 - Math.sin(Math.PI * t) * 0.60;

        doorOpacity *= power;
        networkIntensity *= power;

        if (t >= 1) {
          elevator.relayElapsed = null;
        }
      }

    } else if (!nextMode) {

      elevator.relayElapsed = null;
    }

    // ==========================================
    // ЗАТУХАНИЕ ПРИ ДВИЖЕНИИ СТВОРОК
    // ==========================================

    const openness = THREE.MathUtils.clamp(
      elevator.openState,
      0,
      1
    );

    // Чем шире открыты двери,
    // тем слабее светится их рисунок.

    doorOpacity *= 1.0 - openness * 0.70;

    // ==========================================
    // СБРОС ОСТАТОЧНОЙ ЭНЕРГИИ
    // ==========================================

    const opening =
      elevator.targetOpenState > 0.5 &&
      openness > 0.02;

    if (
      opening &&
      ready &&
      !elevator.dischargePlayed
    ) {

      elevator.dischargePlayed = true;

      elevator.discharge = {
        elapsed: 0,
        count: 2,
        period: 0.50,
        pulseDuration: 0.38
      };
    }

    if (!opening) {
      elevator.dischargePlayed = false;
    }

    const discharge = elevator.discharge;

    // Остаточные импульсы не должны
    // перебивать основную энергетическую волну.

    if (discharge && !elevator.energyWave) {

      discharge.elapsed += Math.max(0, dt);

      const totalDuration =
        discharge.count * discharge.period;

      if (discharge.elapsed >= totalDuration) {

        if (connector) {
          connector.uStrength.value = 0;
        }

        elevator.discharge = null;

      } else {

        const localTime =
          discharge.elapsed % discharge.period;

        if (connector) {

          if (localTime < discharge.pulseDuration) {

            const t =
              localTime / discharge.pulseDuration;

            // UV: от внешнего конца к дисплею.

            connector.uPosition.value = t;

            connector.uStrength.value =
              Math.sin(Math.PI * t) * 1.4;

          } else {

            connector.uStrength.value = 0;
          }
        }
      }
    }
  }

  // ==========================================
  // ПРИМЕНЕНИЕ ЯРКОСТИ
  // ==========================================

  for (const material of elevator.glowMaterials || []) {

    if (!material) continue;

    material.emissiveIntensity = doorIntensity;
    material.opacity = doorOpacity;
  }

  if (connector?.uBasePulse) {

    connector.uBasePulse.value =
      networkIntensity;
  }
}

  updateRoomElevators(dt, doorSpeed = 1.6) {
    if (!this.roomElevators || this.roomElevators.size === 0) return;
    this.elevatorDoorPulseTime += dt * 1.9;

    const doorGlowPulse =
      0.05 + 0.48 * (0.5 + 0.5 * Math.sin(this.elevatorDoorPulseTime));

    for (const elevator of this.roomElevators.values()) {
      this.updateElevatorProgressAnimation(elevator, dt);
      this.updateElevatorNextActivation(elevator, dt);
      this.updateElevatorEnergyWave(elevator, dt);

   if (
  elevator.closeAnimation &&
  elevator.targetOpenState === 0 &&
  elevator.openState > 0
) {

  const animation = elevator.closeAnimation;

  animation.elapsed += dt;

  const progress = Math.min(
    1,
    animation.elapsed / animation.duration
  );

  // Плавный разгон и короткое торможение.

 const eased = 1 - Math.pow(1 - progress, 2.2);

  elevator.openState =
    animation.startState * (1 - eased);

  // Полное физическое закрытие створок.

  if (progress >= 1) {

    elevator.openState = 0;
    elevator.closeAnimation = null;

  }

} else {

  elevator.closeAnimation = null;

  // Прежняя анимация открытия и остальных дверей.

  elevator.openState = THREE.MathUtils.lerp(
    elevator.openState,
    elevator.targetOpenState,
    dt * doorSpeed
  );

}

      const axis = elevator.slideAxis;
      const slideDistance = elevator.slideDistance;
this.updateElevatorPowerState(
  elevator,
  dt,
  doorGlowPulse
);
      if (Array.isArray(elevator.antMaterials)) {
        for (const ant of elevator.antMaterials) {
          if (!ant || !ant.texture) continue;

          // Если дисплей неактивен, муравьи не бегут и не светятся.
          if (!elevator.displayActive) {
            if (ant.material) {
              ant.material.opacity = 0.0;
            }
            continue;
          }

          const speed =
            0.65 * dt * (ant.direction ?? 1) * (ant.speedMultiplier ?? 1.0);

          if (ant.axis === "y") {
            ant.texture.offset.y = (ant.texture.offset.y + speed) % 1;
          } else {
            ant.texture.offset.x = (ant.texture.offset.x + speed) % 1;
          }

          if (ant.material) {
            ant.material.opacity =
              0.8 +
              0.2 * (0.5 + 0.5 * Math.sin(this.elevatorDoorPulseTime * 1.4));
          }
        }
      }

      for (const leaf of elevator.leaves) {
        if (!leaf || !leaf.mesh) continue;

        const closedPosition = leaf.closedPosition;
        const side = leaf.side || 1;

        const nextPosition =
          closedPosition + side * slideDistance * elevator.openState;

        if (leaf.body) {
          leaf.body.position[axis] = nextPosition;
          leaf.body.aabbNeedsUpdate = true;
          leaf.mesh.position.copy(leaf.body.position);
        } else {
          leaf.mesh.position[axis] = nextPosition;
        }
      }
    }
  }

  updateDoors(dt) {
    // Общие обновления комнаты.
    this.syncPushableObjects(dt);

    // Постоянная мягкая пульсация ячейки.
    this.updateRoom2SocketPulse(dt);

    this.updateRoom2Puzzle();

    // Единая скорость створок для всех универсальных лифтов.
    const doorSpeed = 1.6;

    this.updateRoomElevators(dt, doorSpeed);
  }

  buildLightingPanels(levelId = this.currentRoomId) {
    // В этих массивах должны находиться только светильники
    // текущей активной комнаты.
    this.sceneManager.corridorPanels = [];
    this.sceneManager.labPanels = [];

    const createLightPanel = (x, y, z, isCorridor = false) => {
      // Общий контейнер одного потолочного светильника.
      // Внутри него находятся и геометрия, и реальные источники света.
      // Благодаря этому весь светильник удаляется вместе с currentRoomGroup.
      const root = new THREE.Group();
      root.name = `Room${levelId}_Light_${x}_${z}`;
      root.position.set(x, y, z);

      root.userData = {
        intensity: isCorridor ? 1.0 : 0.0,
        isCorridor,
        isAnimating: false,
      };

      // === КОРПУС ===
      const housingGeo = new THREE.BoxGeometry(4.2, 0.2, 4.2);

      const housingMat = new THREE.MeshStandardMaterial({
        color: 0xd0d0d0,
        roughness: 0.6,
        metalness: 0.3,
      });

      const housing = new THREE.Mesh(housingGeo, housingMat);
      housing.position.set(0, -0.1, 0);
      housing.castShadow = false;
      housing.receiveShadow = true;

      root.add(housing);

      // === СВЕТЯЩИЙСЯ ДИФФУЗОР ===
      const diffuserGeo = new THREE.PlaneGeometry(3.8, 3.8);

      const diffuserMat = new THREE.MeshStandardMaterial({
        color: 0xdddddd,
        emissive: 0xffffff,
        emissiveIntensity: isCorridor ? 0.8 : 0.0,
        roughness: 0.6,
        metalness: 0.1,
      });

      const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat);

      diffuser.rotation.x = Math.PI / 2;
      diffuser.position.set(0, -0.201, 0);

      root.add(diffuser);

      // === ОСНОВНОЙ СВЕТ ===
      const rectLight = new THREE.RectAreaLight(
        0xffffff,
        isCorridor ? 8.0 : 0.0,
        3.8,
        3.8,
      );

      rectLight.position.set(0, -0.21, 0);
      rectLight.rotation.x = -Math.PI / 2;
      rectLight.visible = isCorridor;

      root.add(rectLight);

      // === СВЕТ ДЛЯ ТЕНЕЙ ===
      const shadowLight = new THREE.SpotLight(0xffffff, 0.0);

      shadowLight.position.set(0, -0.25, 0);
      shadowLight.angle = Math.PI / 3.5;
      shadowLight.penumbra = 1.0;
      shadowLight.decay = 1.5;
      shadowLight.distance = 40;

      shadowLight.castShadow = true;
      shadowLight.shadow.mapSize.set(1024, 1024);
      shadowLight.shadow.bias = -0.0001;
      shadowLight.visible = isCorridor;

      // Цель прожектора находится непосредственно под лампой.
      const targetObj = new THREE.Object3D();
      targetObj.position.set(0, -20, 0);

      root.add(targetObj);

      shadowLight.target = targetObj;

      root.add(shadowLight);

      // ВАЖНО:
      // светильник является частью текущей комнаты,
      // а не глобальной сцены.
      this.currentRoomGroup.add(root);

      return {
        group: root,
        diffuser,
        rectLight,
        shadowLight,
      };
    };

    // ==========================================
    // КОНФИГУРАЦИЯ СВЕТА КАЖДОГО СЕКТОРА
    // ==========================================

    let positions = [];

    if (levelId === 1) {
      positions = [
        { x: -7.5, z: 22.5 },
        { x: 7.5, z: 22.5 },
        { x: -7.5, z: 37.5 },
        { x: 7.5, z: 37.5 },
      ];
    }

    if (levelId === 2) {
      positions = [
        // 2-я панель
        { x: -7.5, z: 0.0 },
        { x: 7.5, z: 0.0 },

        // 5-я панель
        { x: -7.5, z: -15.0 },
        { x: 7.5, z: -15.0 },

        // 8-я панель
        { x: -7.5, z: -30.0 },
        { x: 7.5, z: -30.0 },
      ];
    }

    if (levelId === 3) {
      positions = [
        // 2-я панель
        { x: -7.5, z: 0.0 },
        { x: 7.5, z: 0.0 },

        // 5-я панель
        { x: -7.5, z: -15.0 },
        { x: 7.5, z: -15.0 },

        // 8-я панель
        { x: -7.5, z: -30.0 },
        { x: 7.5, z: -30.0 },
      ];
    }

    positions.forEach((pos) => {
      this.sceneManager.corridorPanels.push(
        createLightPanel(pos.x, this.ceilingY, pos.z, true),
      );
    });
  }
}
