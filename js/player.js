import * as THREE from "three";
import * as CANNON from "cannon-es";
import { CONFIG } from "./config.js";
import { audioManager } from "./audio.js";

export class PlayerController {
  constructor(
    world,
    scene,
    sceneManager,
    physicsManager,
    cameraPivot,
    startPos,
    interactivePlatforms = [],
  ) {
    this.world = world;
    this.scene = scene;
    this.cameraPivot = cameraPivot;

    const playerRadius = CONFIG.PLAYER.RADIUS || 1.5;

    // Инкапсулированное создание игрока
    this.mesh = sceneManager.createPlayerMesh(playerRadius);
    this.body = physicsManager.createPlayerBody(
      playerRadius,
      CONFIG.PLAYER.MASS,
      startPos,
    );
    audioManager?.setSpatialContext?.(
      this.world,
      this.body,
      new CANNON.RaycastResult(),
    );
    this.body.addEventListener("collide", (event) => {
      const otherBody = event.body;
      const contact = event.contact;
      if (!otherBody || !contact) return;

      // Считаем скорость столкновения строго перпендикулярно поверхности удара
      const relVx = this.body.velocity.x - otherBody.velocity.x;
      const relVy = this.body.velocity.y - otherBody.velocity.y;
      const relVz = this.body.velocity.z - otherBody.velocity.z;

      const impactSpeed = Math.abs(
        relVx * contact.ni.x +
        relVy * contact.ni.y +
        relVz * contact.ni.z,
      );

      // Отсекаем плавное качение, оставляем только реальные удары и падения
      if (impactSpeed < 1.5) return;

   // Если ударились сверху (нормаль по Y > 0.7) и у объекта задан отдельный материал верха — берём его
      const isTopHit = Math.abs(contact.ni.y) > 0.7;
      const surfaceMaterial =
        (isTopHit && otherBody.userData?.topSurfaceMaterial) ||
        otherBody.userData?.surfaceMaterial ||
        otherBody.userData?.objectMaterial ||
        "ceramic";

   audioManager?.playHitSound(impactSpeed, false, surfaceMaterial, this.body);
    });

    // Инкапсулированная тень
    const shadowGeo = new THREE.CircleGeometry(playerRadius, 32);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.scene.add(this.shadowMesh);

    this.interactivePlatforms = interactivePlatforms;
    // ДОБАВИЛИ КЕШ ТАЙМЕРОВ ДЛЯ ПЛАТФОРМ
    this.platformTimers = new Map();

   this.keys = { w: false, a: false, s: false, d: false, space: false };
this.jumpRequested = false;
this.jumpBufferTimer = 0;
this.initInput();
    this.isLocked = false; // Блокировка управления (например, во время кат-сцены)

    this.isGrounded = false;
    this.coyoteTimer = 0;
    this.jumpCooldown = 0;
this._rayFrom = new CANNON.Vec3();
this._rayTo = new CANNON.Vec3();
this._rayResult = new CANNON.RaycastResult();
    this.hasGroundContact = false;

    this.radius = CONFIG.PLAYER.RADIUS || 1.5;
    // Нормаль поверхности под шаром.
    // На ровном полу это (0, 1, 0).
    this.groundNormal = new CANNON.Vec3(0, 1, 0);

    this._torqueVec = new CANNON.Vec3();
    this._forceVec = new CANNON.Vec3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._torqueAxis = new THREE.Vector3();
  }

  initInput() {
    window.addEventListener("keydown", (e) => {
      if (document.activeElement.tagName === "INPUT") return;
      const key = e.code.replace("Key", "").toLowerCase();
   
if (key !== "space" && this.keys.hasOwnProperty(key)) {
  this.keys[key] = true;
}


if (e.code === "Space") {
  console.log("Пойман Space! Повторение:", e.repeat);
  e.preventDefault();
  if (e.repeat) return;

  if (!this.keys.space && this.isGrounded && !this.isLocked) {
    this.jumpRequested = true;
  }

  this.keys.space = true;
}
    });

  window.addEventListener("keyup", (e) => {
  const key = e.code.replace("Key", "").toLowerCase();
  if (this.keys.hasOwnProperty(key)) this.keys[key] = false;
if (e.code === "Space") {
  this.keys.space = false;
  if (this.body.velocity.y > 0) {
    this.body.velocity.y *= 0.6;
  }
}
});

    window.addEventListener("blur", () => {
      for (let k in this.keys) this.keys[k] = false;
    });
  }

 checkGround(dt) {
  if (this.jumpCooldown > 0) {
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
  }

  let actualGroundContact = false;
  let platformsPlayerIsOn = new Set();
  let bestGroundNormalY = -Infinity;
  let bestGroundNormal = null;

  for (let i = 0; i < this.world.contacts.length; i++) {
    const contact = this.world.contacts[i];
    if (contact.bi === this.body || contact.bj === this.body) {
      const sign = contact.bi === this.body ? -1 : 1;
      const nx = contact.ni.x * sign;
      const ny = contact.ni.y * sign;
      const nz = contact.ni.z * sign;

   if (ny > 0.55 && ny > bestGroundNormalY) {
        bestGroundNormalY = ny;
        bestGroundNormal = { x: nx, y: ny, z: nz };
      }

      if (ny > 0.55) {
        actualGroundContact = true;
      }

      if (this.interactivePlatforms) {
        this.interactivePlatforms.forEach((platform) => {
          if ((contact.bi === platform.body || contact.bj === platform.body) && ny > 0.5) {
            platformsPlayerIsOn.add(platform);
          }
        });
      }
    }
  }

  if (!actualGroundContact && this.jumpCooldown <= 0) {
    this._rayFrom.copy(this.body.position);
    this._rayTo.set(
      this.body.position.x,
      this.body.position.y - (this.radius + 0.18),
      this.body.position.z
    );
    this._rayResult.reset();

    this.world.raycastClosest(
      this._rayFrom,
      this._rayTo,
      {
        collisionFilterMask: CONFIG.PHYSICS.GROUPS.SCENE | CONFIG.PHYSICS.GROUPS.OBJECTS,
        skipBackfaces: true,
      },
      this._rayResult
    );

    if (this._rayResult.hasHit && this._rayResult.body !== this.body && this._rayResult.hitNormalWorld.y > 0.35) {
      actualGroundContact = true;
      if (!bestGroundNormal) {
        bestGroundNormal = {
          x: this._rayResult.hitNormalWorld.x,
          y: this._rayResult.hitNormalWorld.y,
          z: this._rayResult.hitNormalWorld.z,
        };
      }
    }
  }

  if (bestGroundNormal) {
    this.groundNormal.set(bestGroundNormal.x, bestGroundNormal.y, bestGroundNormal.z);
    this.groundNormal.normalize();
  } else {
    this.groundNormal.set(0, 1, 0);
  }

  if (this.jumpCooldown > 0) {
    this.hasGroundContact = false;
    this.coyoteTimer = 0;
    this.isGrounded = false;
  } else {
    this.hasGroundContact = actualGroundContact;
    if (actualGroundContact) {
      this.coyoteTimer = 0.15;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    this.isGrounded = this.coyoteTimer > 0;
  }

  if (this.interactivePlatforms) {
    this.interactivePlatforms.forEach((platform) => {
      if (platformsPlayerIsOn.has(platform)) {
        this.platformTimers.set(platform, 0.2);
        platform.onPlayerLanded();
      } else {
        let timeLeft = (this.platformTimers.get(platform) || 0) - dt;
        this.platformTimers.set(platform, timeLeft);
        if (timeLeft <= 0) platform.onPlayerLeft();
      }
    });
  }
}

  update(dt) {


    this.mesh.position.copy(this.body.interpolatedPosition);
    this.mesh.quaternion.copy(this.body.interpolatedQuaternion);

    this.checkGround(dt);

    let inputX = (this.keys.d ? 1 : 0) - (this.keys.a ? 1 : 0);
    let inputZ = (this.keys.s ? 1 : 0) - (this.keys.w ? 1 : 0);

    // === НОВОЕ: БЛОКИРОВКА УПРАВЛЕНИЯ ДЛЯ КАТ-СЦЕН ===
    if (this.isLocked) {
      inputX = 0;
      inputZ = 0;
      this.keys.space = false;
      this.jumpRequested = false;
      this.jumpBufferTimer = 0;
    }

 
const hasMoveInput = inputX !== 0 || inputZ !== 0;

const wantsJump = this.jumpRequested && this.isGrounded;
this.jumpRequested = false;


    // ==========================================
    // ПАРАМЕТРЫ ТЕКУЩЕГО СКЛОНА
    // ==========================================

    const groundNormalY = THREE.MathUtils.clamp(this.groundNormal.y, -1, 1);

    const slopeAngle = Math.acos(groundNormalY);

    // 0 на горизонтальном полу.
    // 1 примерно на склоне 45° и круче.
    const slopeStrength = THREE.MathUtils.clamp(
      slopeAngle / (Math.PI / 4),
      0,
      1,
    );

    const downhillDir = new THREE.Vector3(
      this.groundNormal.x,
      0,
      this.groundNormal.z,
    );

    if (downhillDir.lengthSq() > 0.0001) {
      downhillDir.normalize();
    }

    const uphillDir = downhillDir.clone().multiplyScalar(-1);

    if (hasMoveInput) {
      this._forward.set(0, 0, -1).applyQuaternion(this.cameraPivot.quaternion);
      this._forward.y = 0;
      this._forward.normalize();

      this._right.set(1, 0, 0).applyQuaternion(this.cameraPivot.quaternion);
      this._right.y = 0;
      this._right.normalize();

      this._moveDir
        .set(0, 0, 0)
        .addScaledVector(this._right, inputX)
        .addScaledVector(this._forward, -inputZ)
        .normalize();

      this._torqueAxis.crossVectors(this._moveDir, new THREE.Vector3(0, 1, 0));

      // ==========================================
      // СОПРОТИВЛЕНИЕ ПОДЪЁМУ
      // ==========================================

      let torqueMultiplier = 1.0;

      if (
        this.hasGroundContact &&
        slopeStrength > 0.01 &&
        downhillDir.lengthSq() > 0.0001
      ) {
        // Насколько направление игрока совпадает с подъёмом.
        // 1 = точно вверх
        // 0 = поперёк
        // -1 = точно вниз
        const uphillAmount = this._moveDir.dot(uphillDir);

        if (uphillAmount > 0) {
          // Скорость вдоль склона со знаком:
          //
          // > 0 — движемся вверх
          // < 0 — скатываемся вниз
          const signedUphillSpeed =
            this.body.velocity.x * uphillDir.x +
            this.body.velocity.z * uphillDir.z;

          // ==========================================
          // 1. ТОРМОЖЕНИЕ ПРИ СКАТЫВАНИИ
          // ==========================================

          if (signedUphillSpeed < -0.2) {
            /*
      Здесь НЕ увеличиваем торможение вместе со скоростью.

      Поэтому быстро разогнавшийся шар имеет большую
      кинетическую энергию и требует большего расстояния,
      чтобы остановиться.
    */

            const brakeAcceleration =
              20.0 *
              THREE.MathUtils.lerp(1.0, 0.82, slopeStrength) *
              uphillAmount;

            this._forceVec.set(
              uphillDir.x * brakeAcceleration * this.body.mass,

              0,

              uphillDir.z * brakeAcceleration * this.body.mass,
            );

            this.body.applyForce(this._forceVec, new CANNON.Vec3(0, 0, 0));

            // В режиме торможения обычный вращающий момент
            // сильно уменьшаем, иначе он тормозит слишком резко.
            torqueMultiplier *= 0.55;
          }

          // ==========================================
          // 2. ДВИЖЕНИЕ ВВЕРХ
          // ==========================================
          else {
            const uphillSpeed = Math.max(0, signedUphillSpeed);

            // Скорость, которую шар способен поддерживать
            // при обычном движении вверх.
            // Чем круче склон — тем она меньше.
            const sustainedUphillSpeed = THREE.MathUtils.lerp(
              7.5,
              2.2,
              slopeStrength,
            );

            // Насколько текущая скорость близка
            // к нормальной скорости подъёма.
            const speedRatio = THREE.MathUtils.clamp(
              uphillSpeed / sustainedUphillSpeed,
              0,
              1,
            );

            // На крутом склоне тяга слабее.
            const baseUphillTorque = THREE.MathUtils.lerp(
              0.82,
              0.24,
              slopeStrength,
            );

            // При маленькой скорости немного помогаем,
            // чтобы шар мог продолжать карабкаться.
            const lowSpeedAssist = THREE.MathUtils.lerp(2.2, 1.0, speedRatio);

            torqueMultiplier *=
              baseUphillTorque * lowSpeedAssist * uphillAmount +
              (1.0 - uphillAmount);
          }
        }
      }

      const horizontalSpeed = Math.hypot(
        this.body.velocity.x,
        this.body.velocity.z,
      );

      const speedRatio = THREE.MathUtils.clamp(horizontalSpeed / 10.0, 0, 1);

      const driveFactor = THREE.MathUtils.lerp(0.55, 1.0, speedRatio);

      const torqueForce = -7200.0 * torqueMultiplier * driveFactor;

      this._torqueVec.set(
        this._torqueAxis.x * torqueForce,
        this._torqueAxis.y * torqueForce,
        this._torqueAxis.z * torqueForce,
      );

      // Управление в воздухе должно быть слабым,
      // иначе шар перелетает маленькие платформы и ступени.
      const airForce = 320.0;
      this._forceVec.set(
        this._moveDir.x * airForce,
        0,
        this._moveDir.z * airForce,
      );
    }

    if (this.hasGroundContact) {
      // ==========================================
      // ДОПОЛНИТЕЛЬНАЯ ГРАВИТАЦИЯ ВДОЛЬ СКЛОНА
      // ==========================================

      if (slopeStrength > 0.01 && downhillDir.lengthSq() > 0.0001) {
        const downhillSpeed = Math.max(
          0,
          this.body.velocity.x * downhillDir.x +
            this.body.velocity.z * downhillDir.z,
        );

        // Скорость слегка усиливает дальнейший разгон,
        // но коэффициент жёстко ограничен.
        const speedBoost = THREE.MathUtils.clamp(downhillSpeed / 10.5, 0, 1);

        // Нелинейная зависимость от угла:
        // маленькие наклоны почти не затрагиваем,
        // крутые становятся заметно "тяжелее".
        const angleBoost = Math.pow(slopeStrength, 1.45);

        const extraDownhillAcceleration =
          7.0 * angleBoost * (1.0 + speedBoost * 0.35);

        this._forceVec.set(
          downhillDir.x * extraDownhillAcceleration * this.body.mass,

          0,

          downhillDir.z * extraDownhillAcceleration * this.body.mass,
        );

        this.body.applyForce(this._forceVec, new CANNON.Vec3(0, 0, 0));
      }

      const hasEffectiveDrive =
        hasMoveInput && this._torqueAxis.lengthSq() > 0.0001;

      if (hasEffectiveDrive && !wantsJump) {
        this.body.wakeUp();
        this.body.applyTorque(this._torqueVec);
      } else {
        // На почти горизонтальной поверхности сохраняем привычное торможение.
        // На склоне не мешаем гравитации естественно разгонять шар вниз.
        const isNearlyFlat = this.groundNormal.y > 0.995;

        if (isNearlyFlat) {
          this.body.angularVelocity.scale(0.96, this.body.angularVelocity);

          this.body.velocity.x *= 0.98;
          this.body.velocity.z *= 0.98;
        }
      }

      // Максимальная скорость шара по земле.
      // Ограничиваем только горизонтальное движение,
      // чтобы не затрагивать прыжки и падение.
      const maxGroundHorizontalSpeed = 15.0;

      const groundHorizontalSpeed = Math.hypot(
        this.body.velocity.x,
        this.body.velocity.z,
      );

      if (groundHorizontalSpeed > maxGroundHorizontalSpeed) {
        const k = maxGroundHorizontalSpeed / groundHorizontalSpeed;
        this.body.velocity.x *= k;
        this.body.velocity.z *= k;
      }
    } else {
      if (inputX !== 0 || inputZ !== 0) {
        this.body.wakeUp();
        this.body.applyForce(this._forceVec, new CANNON.Vec3(0, 0, 0));
      }

      // Небольшое воздушное сопротивление по горизонтали.
      // Помогает не перелетать маленькие блоки.
      this.body.velocity.x *= 0.992;
      this.body.velocity.z *= 0.992;

      // Жёсткий лимит горизонтальной скорости в воздухе.
      // Вертикальную скорость не трогаем, чтобы прыжок остался нормальным.
const maxAirHorizontalSpeed = 10.2;
      const horizontalSpeed = Math.hypot(
        this.body.velocity.x,
        this.body.velocity.z,
      );

      if (horizontalSpeed > maxAirHorizontalSpeed) {
        const k = maxAirHorizontalSpeed / horizontalSpeed;
        this.body.velocity.x *= k;
        this.body.velocity.z *= k;
      }
    }

if (wantsJump) {
      this.body.wakeUp();

      const horizontalTakeoffSpeed = Math.hypot(
        this.body.velocity.x,
        this.body.velocity.z,
      );

      const speedRatio = THREE.MathUtils.clamp(
        horizontalTakeoffSpeed / 15.0,
        0,
        1,
      );

      // От 13.9 с места (для стандартных полок) до 13.7 с полного разбега
      this.body.velocity.y = THREE.MathUtils.lerp(13.9, 14.7 , speedRatio);

      this.jumpCooldown = 0.18;
      this.isGrounded = false;
      this.hasGroundContact = false;
      this.coyoteTimer = 0;

      if (horizontalTakeoffSpeed > 0.01) {
        const airSpinFactor = THREE.MathUtils.lerp(0.72, 0.38, speedRatio);

        this.body.angularVelocity.set(
          (this.body.velocity.z / this.radius) * airSpinFactor,
          0,
          (-this.body.velocity.x / this.radius) * airSpinFactor,
        );
      } else {
        this.body.angularVelocity.set(0, 0, 0);
      }

      this.isGrounded = false;
      this.coyoteTimer = 0;
    }

    this.updateShadow();
  }

  updateShadow() {
    if (!this.shadowMesh) return;
    const floorY = CONFIG.WORLD.FLOOR_LEVEL;
    this.shadowMesh.position.set(
      this.body.interpolatedPosition.x,
      floorY + 0.05,
      this.body.interpolatedPosition.z,
    );

    const heightOffset =
      this.body.interpolatedPosition.y - this.radius - floorY;
    let shadowScale = Math.max(0.2, 1.0 - heightOffset / 12.0);

    this.shadowMesh.scale.set(shadowScale, shadowScale, shadowScale);
    this.shadowMesh.material.opacity = 0.5 * shadowScale;
  }
}
