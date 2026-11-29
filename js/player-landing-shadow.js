import * as THREE from "three";
import * as CANNON from "cannon-es";

const MAX_FACES = 24;
const MIN_UP = 0.35;
const SURFACE_OFFSET = 0.05;
const CONTACT_RADIUS_SCALE = 1.45;
const AXES = ["x", "y", "z"];
const AXIS_VECTORS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, 1),
];
const QUAD_CORNERS = [
  [-1, -1], [-1, 1], [1, 1],
  [-1, -1], [1, 1], [1, -1],
];

export class PlayerLandingShadow extends THREE.Mesh {
  constructor() {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(
      new Float32Array(MAX_FACES * 6 * 3),
      3,
    ).setUsage(THREE.DynamicDrawUsage);

    const faceIndices = new Float32Array(MAX_FACES * 6);
    for (let face = 0; face < MAX_FACES; face++) {
      faceIndices.fill(face, face * 6, (face + 1) * 6);
    }

    geometry.setAttribute("position", positions);
    geometry.setAttribute(
      "shadowFace",
      new THREE.BufferAttribute(faceIndices, 1),
    );
    geometry.setDrawRange(0, 0);

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        playerPosition: { value: new THREE.Vector3() },
        playerRadius: { value: 1 },
        faceCount: { value: 0 },
        faceCenters: { value: new Float32Array(MAX_FACES * 4) },
        faceAxesU: { value: new Float32Array(MAX_FACES * 4) },
        faceAxesV: { value: new Float32Array(MAX_FACES * 4) },
        facePlanes: { value: new Float32Array(MAX_FACES * 4) },
      },
      vertexShader: `
        attribute float shadowFace;
        varying vec3 receiverPosition;
        varying float receiverFace;

        void main() {
          receiverPosition = position;
          receiverFace = shadowFace;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        #define MAX_FACES ${MAX_FACES}
        varying vec3 receiverPosition;
        varying float receiverFace;
        uniform vec3 playerPosition;
        uniform float playerRadius;
        uniform int faceCount;
        uniform vec4 faceCenters[MAX_FACES];
        uniform vec4 faceAxesU[MAX_FACES];
        uniform vec4 faceAxesV[MAX_FACES];
        uniform vec4 facePlanes[MAX_FACES];

        bool withinFace(int i, vec3 point) {
          vec3 relative = point - faceCenters[i].xyz;
          return abs(dot(relative, faceAxesU[i].xyz)) <= faceAxesU[i].w &&
                 abs(dot(relative, faceAxesV[i].xyz)) <= faceAxesV[i].w;
        }

        void main() {
          vec3 point = receiverPosition;
          point.y -= ${SURFACE_OFFSET};
          int face = int(receiverFace + 0.5);

          if (point.y > playerPosition.y || !withinFace(face, point)) discard;

          float gap = max(0.0, playerPosition.y - playerRadius - point.y);
                   float fade = clamp(gap / 7.0, 0.0, 1.0);
          float radius = playerRadius * mix(${CONTACT_RADIUS_SCALE}, 0.45, fade);
          vec2 relative = (point.xz - playerPosition.xz) / radius;
          float radiusSquared = dot(relative, relative);
          if (radiusSquared >= 1.0) discard;

          // Если в этой точке есть поверхность выше, тень ложится на неё.
          for (int i = 0; i < MAX_FACES; i++) {
            if (i >= faceCount) break;
            if (i == face) continue;

            vec4 plane = facePlanes[i];
            float height = -(dot(plane.xz, point.xz) + plane.w) / plane.y;
            bool higher = height > point.y + 0.002;
            bool sameHeight = abs(height - point.y) <= 0.002 && i < face;

            if (height <= playerPosition.y && (higher || sameHeight) &&
                withinFace(i, vec3(point.x, height, point.z))) discard;
          }

                 float gaussian = exp(-1.5 * radiusSquared);
          float edge = 1.0 - smoothstep(0.64, 1.0, radiusSquared);
          float opacity = mix(0.70, 0.08, pow(fade, 0.30)) * gaussian * edge;
          gl_FragColor = vec4(0.0, 0.0, 0.0, opacity);
        }
      `,
    });

    super(geometry, material);
    this.frustumCulled = false;

    this.searchBounds = new CANNON.AABB();
    this.nearbyBodies = [];
    this.bodyRotation = new THREE.Quaternion();
    this.shapeRotation = new THREE.Quaternion();
    this.shapeCenter = new THREE.Vector3();
    this.faceCenter = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.axisU = new THREE.Vector3();
    this.axisV = new THREE.Vector3();
  }

  update(world, player, radius, floorY) {
    if (!this.visible) return;

    const uniforms = this.material.uniforms;
    const center = uniforms.playerPosition.value.copy(player.interpolatedPosition);
    uniforms.playerRadius.value = radius;
    uniforms.faceCount.value = 0;

    // Ищем поверхности под всем пятном, включая участок за краем полки.
    const minY = Math.min(center.y - radius - 12, floorY - 2);
       const footprint = radius * CONTACT_RADIUS_SCALE;
    this.searchBounds.lowerBound.set(
      center.x - footprint, minY, center.z - footprint,
    );
    this.searchBounds.upperBound.set(
      center.x + footprint, center.y, center.z + footprint,
    );
    this.nearbyBodies.length = 0;
    world.broadphase.aabbQuery(world, this.searchBounds, this.nearbyBodies);

    for (const body of this.nearbyBodies) {
      if (
        body === player ||
        body.isTrigger ||
        !body.collisionResponse ||
        !(body.collisionFilterGroup & player.collisionFilterMask) ||
        !(body.collisionFilterMask & player.collisionFilterGroup)
      ) continue;

      this.bodyRotation.copy(body.quaternion);

      body.shapes.forEach((shape, index) => {
        if (
          !shape.collisionResponse ||
          !(shape.collisionFilterGroup & player.collisionFilterMask) ||
          !(shape.collisionFilterMask & player.collisionFilterGroup)
        ) return;

        if (!(shape instanceof CANNON.Box || shape instanceof CANNON.Plane)) {
          return;
        }

        this.shapeCenter.copy(body.shapeOffsets[index])
          .applyQuaternion(this.bodyRotation).add(body.position);

        const orientation = body.shapeOrientations[index];
        this.shapeRotation
          .set(orientation.x, orientation.y, orientation.z, orientation.w)
          .premultiply(this.bodyRotation);

        if (shape instanceof CANNON.Plane) {
          this.normal.copy(AXIS_VECTORS[2]).applyQuaternion(this.shapeRotation);
          if (this.normal.y <= MIN_UP) return;

          this.axisU.copy(AXIS_VECTORS[0]).applyQuaternion(this.shapeRotation);
          this.axisV.copy(AXIS_VECTORS[1]).applyQuaternion(this.shapeRotation);
          this.faceCenter.copy(this.shapeCenter);
          this.addReceiverFace(100000, 100000);
          return;
        }

        for (let axis = 0; axis < 3; axis++) {
          this.normal.copy(AXIS_VECTORS[axis]).applyQuaternion(this.shapeRotation);
          if (Math.abs(this.normal.y) <= MIN_UP) continue;
          if (this.normal.y < 0) this.normal.negate();

          const axisU = (axis + 1) % 3;
          const axisV = (axis + 2) % 3;
          this.axisU.copy(AXIS_VECTORS[axisU]).applyQuaternion(this.shapeRotation);
          this.axisV.copy(AXIS_VECTORS[axisV]).applyQuaternion(this.shapeRotation);
          this.faceCenter.copy(this.shapeCenter)
            .addScaledVector(this.normal, shape.halfExtents[AXES[axis]]);

          this.addReceiverFace(
            shape.halfExtents[AXES[axisU]],
            shape.halfExtents[AXES[axisV]],
          );
        }
      });
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.setDrawRange(0, uniforms.faceCount.value * 6);
    this.material.uniformsNeedUpdate = true;
  }

  addReceiverFace(halfU, halfV) {
    const uniforms = this.material.uniforms;
    const face = uniforms.faceCount.value;
    const center = uniforms.playerPosition.value;
        const radius = uniforms.playerRadius.value * CONTACT_RADIUS_SCALE;
    const { faceCenter, axisU, axisV, normal } = this;

    const halfWidth = Math.abs(axisU.x) * halfU + Math.abs(axisV.x) * halfV;
    const halfHeight = Math.abs(axisU.y) * halfU + Math.abs(axisV.y) * halfV;
    const halfDepth = Math.abs(axisU.z) * halfU + Math.abs(axisV.z) * halfV;

    if (
      face >= MAX_FACES ||
      faceCenter.y - halfHeight > center.y ||
      Math.abs(faceCenter.x - center.x) > radius + halfWidth ||
      Math.abs(faceCenter.z - center.z) > radius + halfDepth
    ) return;

    const constant = -normal.dot(faceCenter);
    const offset = face * 4;

    uniforms.faceCenters.value.set(
      [faceCenter.x, faceCenter.y, faceCenter.z, 0],
      offset,
    );
    uniforms.faceAxesU.value.set([axisU.x, axisU.y, axisU.z, halfU], offset);
    uniforms.faceAxesV.value.set([axisV.x, axisV.y, axisV.z, halfV], offset);
    uniforms.facePlanes.value.set([normal.x, normal.y, normal.z, constant], offset);

    const positions = this.geometry.attributes.position;
    QUAD_CORNERS.forEach(([dx, dz], vertex) => {
      const x = center.x + dx * radius;
      const z = center.z + dz * radius;
      const y = -(normal.x * x + normal.z * z + constant) / normal.y;
      positions.setXYZ(face * 6 + vertex, x, y + SURFACE_OFFSET, z);
    });

    uniforms.faceCount.value++;
  }
}