import * as THREE from 'three';

// 与 GLB 来自同一 Blender 网格；单材质实例化，238 颗卫星只增加一次绘制。
export function createSatelliteModelInstances({ count, morphUniform, sunDirection }) {
  const group = new THREE.Group();
  group.name = 'qianfan-textured-models';
  let mesh = null;
  let disposed = false;
  let error = null;
  let texture = null;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: null },
      uMorph: morphUniform,
      uSunDirection: { value: sunDirection },
      uOpacity: { value: 1 }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vColor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uSunDirection;
      uniform float uMorph;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vColor;
      void main() {
        vec3 base = texture2D(uMap, vUv).rgb;
        float daylight = max(dot(normalize(vNormal), normalize(uSunDirection)), 0.0);
        float light = mix(0.40 + 0.85 * daylight, 1.0, uMorph);
        gl_FragColor = vec4(base * vColor * light, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  const ready = (async () => {
    try {
      const response = await fetch(new URL('../assets/satellite/satellite-mesh.json?v=silver-metal-1', import.meta.url));
      if (!response.ok) throw new Error(`模型网格 HTTP ${response.status}`);
      const data = await response.json();
      texture = await new THREE.TextureLoader().loadAsync(new URL(`../assets/satellite/${data.texture}?v=silver-metal-1`, import.meta.url).href);
      if (disposed) { texture.dispose(); return; }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
      geometry.setIndex(data.indices);
      material.uniforms.uMap.value = texture;
      mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.name = 'qianfan-satellite-model-instances';
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 7.2;
      // 初始化为零尺度，下一次位置更新后才显示。
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < count; i += 1) {
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      }
      group.add(mesh);
    } catch (cause) {
      error = String(cause.message || cause);
      console.warn('卫星模型加载失败，继续显示点位', cause);
    }
  })();
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const front = new THREE.Vector3(0, 0, 1);
  const rotation = new THREE.Quaternion();
  const flatRotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const white = new THREE.Color(1, 1, 1);
  let positionError = 0;
  let finite = true;
  return {
    group,
    ready,
    update({ sphere, flat, active, morph, split, settings }) {
      if (!mesh) return;
      const width = 0.018 * settings.pointSize;
      material.uniforms.uOpacity.value = settings.opacity;
      positionError = 0;
      finite = true;
      for (let i = 0; i < count; i += 1) {
        const offset = i * 3;
        position.fromArray(sphere, offset).lerp(normal.fromArray(flat, offset), morph);
        position.x += Math.sign(flat[offset]) * split * Math.sin(Math.PI * morph) * morph;
        normal.fromArray(sphere, offset).normalize();
        rotation.setFromUnitVectors(front, normal).slerp(flatRotation, morph);
        scale.setScalar(width);
        matrix.compose(position, rotation, scale);
        mesh.setMatrixAt(i, matrix);
        const brightness = active[i] > 0.5 ? 1 : 0.68;
        color.set(settings.satelliteColor).lerp(white, 0.84).multiplyScalar(brightness);
        mesh.setColorAt(i, color);
        finite = finite && matrix.elements.every(Number.isFinite);
        positionError = Math.max(positionError, Math.abs(matrix.elements[12] - position.x), Math.abs(matrix.elements[13] - position.y), Math.abs(matrix.elements[14] - position.z));
      }
      // 验证真正提交给 GPU 的 Float32 矩阵，包含位置量化误差。
      const uploaded = mesh.instanceMatrix.array;
      for (let i = 0; i < count; i += 1) {
        const offset = i * 3;
        for (let axis = 0; axis < 3; axis += 1) {
          let expected = THREE.MathUtils.lerp(sphere[offset + axis], flat[offset + axis], morph);
          if (axis === 0) expected += Math.sign(flat[offset]) * split * Math.sin(Math.PI * morph) * morph;
          const actual = uploaded[i * 16 + 12 + axis];
          finite = finite && Number.isFinite(actual);
          positionError = Math.max(positionError, Math.abs(actual - expected));
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
    getStatus() {
      return { ready: Boolean(mesh), error, instances: mesh?.count ?? 0, trianglesPerModel: mesh ? mesh.geometry.index.count / 3 : 0, textureSize: texture?.image ? [texture.image.width, texture.image.height] : null, finiteMatrices: finite, positionError, lighting: morphUniform.value > 0.999 ? 'flat-uniform' : 'globe-day-night' };
    },
    dispose() {
      disposed = true;
      mesh?.geometry.dispose();
      mesh?.dispose();
      material.dispose();
      texture?.dispose();
      group.clear();
    }
  };
}
