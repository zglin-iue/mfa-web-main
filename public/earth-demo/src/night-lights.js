// 夜间灯光动效：NASA Black Marble（2012 年合成，3600×1800 等经纬度）城市灯光。
//
// 做法是一层贴着地表的球壳（半径 1.0007，在国界线/国家着色下面），只在**夜半球**
// 加色叠加城市灯光；白天完全看不出来。闪烁来自每个 uv 小格的伪随机相位——
// 所以画面像「一片灯在各自呼吸」，而不是整体明暗变化。
// 球体/平面两套坐标 + uMorph 插值，和国界、人口那套完全同步。
import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0007;
const FLAT_Z = 0.0016;
const LON_SEGMENTS = 256;
const LAT_SEGMENTS = 128;

export function createNightLightsEffect({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  lightingUniforms,
  textureUrl = './tex/earth-night-lights-3600.jpg?v=black-marble-2012-1'
}) {
  const group = new THREE.Group();
  group.name = 'night-lights-effect';

  function lonToFlatX(lon) {
    const relative = (((lon - seamLon) % 360) + 360) % 360;
    return relative / 180 - 1;
  }

  function buildSphereGeometry() {
    const positions = [];
    const flatPositions = [];
    const uvs = [];
    const indices = [];
    const rows = LAT_SEGMENTS + 1;
    const cols = LON_SEGMENTS + 1;
    for (let iy = 0; iy < rows; iy += 1) {
      const lat = -90 + (iy / LAT_SEGMENTS) * 180;
      const phi = (90 - lat) * DEG2RAD;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      for (let ix = 0; ix < cols; ix += 1) {
        const lon = -180 + (ix / LON_SEGMENTS) * 360;
        const theta = (lon + globeLonOffset) * DEG2RAD;
        positions.push(
          SURFACE_RADIUS * sinPhi * Math.cos(theta),
          SURFACE_RADIUS * cosPhi,
          -SURFACE_RADIUS * sinPhi * Math.sin(theta)
        );
        flatPositions.push(lonToFlatX(lon), latToFlatY(lat), FLAT_Z);
        uvs.push(ix / LON_SEGMENTS, iy / LAT_SEGMENTS);
      }
    }
    for (let iy = 0; iy < LAT_SEGMENTS; iy += 1) {
      for (let ix = 0; ix < LON_SEGMENTS; ix += 1) {
        const a = iy * cols + ix;
        const b = a + 1;
        const o = a + cols;
        const d = o + 1;
        indices.push(a, o, b, b, o, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aFlatPosition', new THREE.Float32BufferAttribute(flatPositions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
  }

  const uniforms = {
    uMap: { value: null },
    uHasMap: { value: 0 },
    uTime: { value: 0 },
    uIntensity: { value: 1 },
    uShimmer: { value: 0.45 },
    uSpeed: { value: 0.8 },
    uColor: { value: new THREE.Color('#ffd9a0') },
    uMorph: morphUniform,
    uSplit: splitUniform,
    uCountrySunDirection: lightingUniforms?.uCountrySunDirection || {
      value: new THREE.Vector3(1, 0, 0)
    },
    uCountryLightStrength: lightingUniforms?.uCountryLightStrength || { value: 1 },
    uCountryLightAmbient: lightingUniforms?.uCountryLightAmbient || { value: 0.1 }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aFlatPosition;
      uniform float uMorph;
      uniform float uSplit;
      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 flatPosition = aFlatPosition;
        flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph) * uMorph;
        vec3 morphed = mix(position, flatPosition, uMorph);
        vSphereNormal = normalize(mat3(modelMatrix) * position);
        vWorldPosition = (modelMatrix * vec4(morphed, 1.0)).xyz;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(morphed, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uShimmer;
      uniform float uSpeed;
      uniform vec3 uColor;
      uniform float uMorph;
      uniform vec3 uCountrySunDirection;
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      varying vec2 vUv;
      varying vec3 vSphereNormal;
      varying vec3 vWorldPosition;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        if (uHasMap < 0.5) discard;
        vec3 texel = texture2D(uMap, vUv).rgb;
        float lum = max(texel.r, max(texel.g, texel.b));
        // 只留城市灯光，压掉极暗的底噪（海面/极光边缘）。
        lum = pow(lum, 1.35);
        if (lum <= 0.004) discard;

        vec3 normal = normalize(vSphereNormal);
        float dotNL = dot(normal, normalize(uCountrySunDirection));
        float shaded = mix(uCountryLightAmbient, 1.0, pow(max(dotNL, 0.0), 0.72));
        float lightFactor = mix(0.94, shaded, uCountryLightStrength);
        lightFactor = mix(lightFactor, 1.0, smoothstep(0.35, 0.65, uMorph));

        // 夜半球遮罩：夜面全亮、晨昏线渐变，白天一侧保留一层淡光。
        // 默认光照是「相对视角」的（主光基本对着镜头），夜半球整片在背面，
        // 只按夜面画的话这一层在默认视角下等于看不见，所以白面留 22%。
        float night = 1.0 - smoothstep(-0.30, 0.42, dotNL);
        float dayGlow = 0.22 * smoothstep(-0.05, 0.55, dotNL);
        float nightMask = max(night, dayGlow);
        nightMask = mix(nightMask, 1.0, smoothstep(0.35, 0.65, uMorph));

        // 每个 1/512 经度格一个相位：城市灯各自闪，不是整块一起亮。
        vec2 cell = floor(vUv * vec2(1024.0, 512.0));
        float phase = hash21(cell) * 6.2831853;
        float twinkle = 0.5 + 0.5 * sin(uTime * uSpeed * (0.55 + hash21(cell + 7.3) * 1.6) + phase);
        float shimmer = mix(1.0, 0.45 + 1.1 * twinkle, clamp(uShimmer, 0.0, 1.0));
        float breathe = 1.0 + 0.10 * sin(uTime * 0.55);

        // 边缘朝向淡出，避免地球轮廓处贴图被拉成硬边。
        vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
        float limbFade = smoothstep(0.02, 0.22, dot(normal, viewDirection));
        limbFade = mix(1.0, limbFade, 1.0 - smoothstep(0.02, 0.35, uMorph));

        float energy = lum * uIntensity * nightMask * shimmer * breathe * limbFade;
        float alpha = clamp(energy, 0.0, 1.0);
        if (alpha <= 0.004) discard;
        vec3 color = uColor * (0.82 + 0.45 * twinkle);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false
  });

  const mesh = new THREE.Mesh(buildSphereGeometry(), material);
  mesh.name = 'night-lights';
  mesh.renderOrder = 2.6;
  mesh.frustumCulled = false;
  mesh.visible = false;
  group.add(mesh);

  let texture = null;
  let textureState = 'idle';

  function loadTexture() {
    if (textureState === 'loading' || textureState === 'ready') return;
    textureState = 'loading';
    const loader = new THREE.TextureLoader();
    loader.load(
      textureUrl,
      (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.minFilter = THREE.LinearMipmapLinearFilter;
        loaded.magFilter = THREE.LinearFilter;
        loaded.generateMipmaps = true;
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.ClampToEdgeWrapping;
        texture = loaded;
        uniforms.uMap.value = loaded;
        uniforms.uHasMap.value = 1;
        textureState = 'ready';
      },
      undefined,
      () => {
        textureState = 'error';
      }
    );
  }

  function apply(settings = {}) {
    const visible = settings.visible !== false;
    uniforms.uIntensity.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.intensity) ? settings.intensity : 1,
      0,
      4
    );
    uniforms.uShimmer.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.shimmer) ? settings.shimmer : 0.45,
      0,
      1
    );
    uniforms.uSpeed.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.speed) ? settings.speed : 0.8,
      0,
      4
    );
    if (typeof settings.color === 'string') uniforms.uColor.value.set(settings.color);
    mesh.visible = visible && textureState === 'ready';
    return getInfo();
  }

  let elapsed = 0;
  function update({ delta = 0 } = {}) {
    const step = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
    elapsed = (elapsed + step) % 100000;
    uniforms.uTime.value = elapsed;
  }

  function getInfo() {
    return {
      ready: textureState === 'ready',
      textureState,
      textureUrl,
      textureSize: texture ? { width: texture.image?.width || 0, height: texture.image?.height || 0 } : null,
      radius: SURFACE_RADIUS,
      segments: { lon: LON_SEGMENTS, lat: LAT_SEGMENTS },
      uniforms: {
        intensity: uniforms.uIntensity.value,
        shimmer: uniforms.uShimmer.value,
        speed: uniforms.uSpeed.value,
        color: `#${uniforms.uColor.value.getHexString()}`,
        hasMap: uniforms.uHasMap.value,
        morph: uniforms.uMorph.value,
        sun: uniforms.uCountrySunDirection.value.toArray(),
        nightMask:
          '夜面 1.0 → 晨昏线渐变 → 白面 0.22（默认主光对着镜头，纯夜面看不见）'
      },
      visible: mesh.visible,
      time: elapsed,
      drawCalls: mesh.visible ? 1 : 0
    };
  }

  function dispose() {
    texture?.dispose();
    mesh.geometry.dispose();
    material.dispose();
  }

  return { group, mesh, load: loadTexture, apply, update, getInfo, dispose };
}
