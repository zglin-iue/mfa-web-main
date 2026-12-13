import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0023;
const FLAT_Z = 0.0017;

function lonLatToVec3(lon, lat, radius, globeLonOffset = 0) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    -radius * Math.sin(phi) * Math.sin(theta)
  );
}

function lonToFlatX(lon, seamLon) {
  const relative = ((lon - seamLon) % 360 + 360) % 360;
  return relative / 180 - 1;
}

function createCloudGeometry(globeLonOffset, seamLon) {
  const lonSegments = 192;
  const latSegments = 96;
  const seamU = (((seamLon + 180) % 360) + 360) % 360 / 360;
  const positions = [];
  const flatPositions = [];
  const mapUvs = [];
  const flatEdgeUvs = [];
  const indices = [];

  for (let y = 0; y <= latSegments; y += 1) {
    const v = y / latSegments;
    const lat = 90 - v * 180;
    for (let x = 0; x <= lonSegments; x += 1) {
      const u = x / lonSegments;
      const lon = seamLon + u * 360;
      const sphere = lonLatToVec3(
        lon,
        lat,
        SURFACE_RADIUS,
        globeLonOffset
      );
      positions.push(sphere.x, sphere.y, sphere.z);
      flatPositions.push(
        x === lonSegments ? 1 : lonToFlatX(lon, seamLon),
        latToFlatY(lat),
        FLAT_Z
      );
      mapUvs.push(seamU + u, 1 - v);
      flatEdgeUvs.push(u, v);
    }
  }

  const row = lonSegments + 1;
  for (let y = 0; y < latSegments; y += 1) {
    for (let x = 0; x < lonSegments; x += 1) {
      const a = y * row + x;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );
  geometry.setAttribute(
    'aMapUv',
    new THREE.Float32BufferAttribute(mapUvs, 2)
  );
  geometry.setAttribute(
    'aFlatEdgeUv',
    new THREE.Float32BufferAttribute(flatEdgeUvs, 2)
  );
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function createPlaceholderTexture(value = 0) {
  const texture = new THREE.DataTexture(
    new Uint8Array([value, value, value, 255]),
    1,
    1,
    THREE.RGBAFormat
  );
  texture.needsUpdate = true;
  return texture;
}

function configureCloudTexture(texture, wrapT = THREE.ClampToEdgeWrapping) {
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = wrapT;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createCloudLayer({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  lightingUniforms,
  settings
}) {
  const group = new THREE.Group();
  group.name = 'animated-cloud-layer';
  const placeholderBase = createPlaceholderTexture(0);
  const placeholderClump = createPlaceholderTexture(0);
  const placeholderParams = createPlaceholderTexture(0);
  const placeholderBlur = createPlaceholderTexture(0);
  const placeholderDetailNoise = createPlaceholderTexture(128);
  const placeholderClumpLabels = createPlaceholderTexture(0);

  const uniforms = {
    uMorph: morphUniform,
    uSplit: splitUniform,
    uCloudMap: { value: placeholderBase },
    uClumpMap: { value: placeholderClump },
    uClumpLabelMap: { value: placeholderClumpLabels },
    uShowClumpIds: { value: 0 },
    uClumpParams: { value: placeholderParams },
    uCloudBlurMap: { value: placeholderBlur },
    uDetailNoiseMap: { value: placeholderDetailNoise },
    uNoiseScale: { value: settings.noiseScale },
    uNoiseInfluence: { value: settings.noiseInfluence },
    uNoiseSpeed: { value: settings.noiseSpeed },
    uFlatEdgeWidth: { value: settings.flatEdgeFadeWidth },
    uParamSize: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uCoverage: { value: settings.coverage },
    uOpacity: { value: settings.opacity },
    uWindSpeed: { value: settings.windSpeed * 0.0022 },
    uWindDirection: { value: settings.windDirection },
    uEvolutionSpeed: { value: settings.evolutionSpeed * 0.18 },
    uScale: { value: settings.scale },
    uSoftness: { value: settings.softness },
    uHeight: { value: settings.height },
    uLightStrength: { value: settings.lightStrength },
    uDayColor: { value: new THREE.Color(settings.dayColor) },
    uNightColor: { value: new THREE.Color(settings.nightColor) },
    uTerminatorColor: {
      value: new THREE.Color(settings.terminatorColor)
    },
    uSunDirection: lightingUniforms.uCountrySunDirection
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute vec2 aMapUv;
      attribute vec2 aFlatEdgeUv;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uHeight;
      uniform vec3 uSunDirection;
      varying vec2 vMapUv;
      varying vec2 vFlatEdgeUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      varying float vDotNL;

      void main() {
        vec3 radial = normalize(position);
        vec3 transformed = mix(position, aFlatPosition, uMorph);
        transformed.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vec3 cloudNormal = normalize(
          mix(radial, vec3(0.0, 0.0, 1.0), uMorph)
        );
        transformed += cloudNormal * uHeight;
        vMapUv = aMapUv;
        vFlatEdgeUv = aFlatEdgeUv;
        vWorldNormal = normalize(mat3(modelMatrix) * cloudNormal);
        vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDotNL = dot(
          normalize(mat3(modelMatrix) * radial),
          normalize(uSunDirection)
        );
        gl_Position = projectionMatrix * modelViewMatrix *
          vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uCloudMap;
      uniform sampler2D uClumpMap;
      uniform sampler2D uClumpLabelMap;
      uniform float uShowClumpIds;
      uniform sampler2D uClumpParams;
      uniform sampler2D uCloudBlurMap;
      uniform sampler2D uDetailNoiseMap;
      uniform vec2 uParamSize;
      uniform float uNoiseScale;
      uniform float uNoiseInfluence;
      uniform float uNoiseSpeed;
      uniform float uMorph;
      uniform float uFlatEdgeWidth;
      uniform float uTime;
      uniform float uCoverage;
      uniform float uOpacity;
      uniform float uWindSpeed;
      uniform float uWindDirection;
      uniform float uEvolutionSpeed;
      uniform float uScale;
      uniform float uSoftness;
      uniform float uLightStrength;
      uniform vec3 uDayColor;
      uniform vec3 uNightColor;
      uniform vec3 uTerminatorColor;
      varying vec2 vMapUv;
      varying vec2 vFlatEdgeUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      varying float vDotNL;

      vec4 sampleTriplanarNoise(
        vec2 flowUv,
        vec2 timeOffset,
        float frequencyMultiplier
      ) {
        float longitude = flowUv.x * 6.283185307179586;
        float latitude = (flowUv.y - 0.5) * 3.141592653589793;
        vec3 direction = vec3(
          cos(latitude) * cos(longitude),
          sin(latitude),
          cos(latitude) * sin(longitude)
        );
        vec3 blendWeights = pow(abs(direction), vec3(4.0));
        blendWeights /= max(
          blendWeights.x + blendWeights.y + blendWeights.z,
          1e-5
        );
        float scale = max(uNoiseScale, 0.1) * frequencyMultiplier;
        vec4 noiseX = texture2D(
          uDetailNoiseMap,
          (direction.zy * 0.5 + 0.5) * scale + timeOffset
        );
        vec4 noiseY = texture2D(
          uDetailNoiseMap,
          (direction.xz * 0.5 + 0.5) * scale + timeOffset
        );
        vec4 noiseZ = texture2D(
          uDetailNoiseMap,
          (direction.xy * 0.5 + 0.5) * scale + timeOffset
        );
        vec4 sphericalNoise =
          noiseX * blendWeights.x +
          noiseY * blendWeights.y +
          noiseZ * blendWeights.z;
        vec4 flatNoise = texture2D(
          uDetailNoiseMap,
          flowUv * scale + timeOffset
        );
        float flatBlend = smoothstep(0.35, 0.65, clamp(uMorph, 0.0, 1.0));
        return mix(sphericalNoise, flatNoise, flatBlend);
      }

      float sampleClumpDensity(vec2 flowUv, float fineNoise) {
        vec3 encodedId = texture2D(uClumpMap, flowUv).rgb;
        float clumpId =
          floor(encodedId.r * 255.0 + 0.5) +
          floor(encodedId.g * 255.0 + 0.5) * 256.0 +
          floor(encodedId.b * 255.0 + 0.5) * 65536.0;
        if (clumpId < 0.5) return 0.0;

        vec2 paramUv = (
          vec2(
            mod(clumpId, uParamSize.x),
            floor(clumpId / uParamSize.x)
          ) + 0.5
        ) / uParamSize;
        vec4 clumpParams = texture2D(uClumpParams, paramUv);
        float phase = clumpParams.r * 6.283185307179586;
        float period = mix(4.0, 12.0, clumpParams.g);
        // Each clump oscillates between the configured 0-80% minimum
        // coverage and a fixed 100% maximum. At 100%, the density threshold
        // reaches 1.0, so the clump is guaranteed to disappear once per cycle.
        float cyclePhase = 6.283185307179586 * (
          uTime * uEvolutionSpeed / period + clumpParams.r
        );
        float coverageWave = 0.5 - 0.5 * cos(cyclePhase);
        float minimumCoverage = clamp(
          uCoverage +
            (clumpParams.b - 0.5) * 0.3 * clamp(uScale, 0.0, 1.0),
          0.0,
          0.8
        );
        float dynamicThreshold = mix(
          minimumCoverage,
          1.0,
          coverageWave
        );
        float localThreshold = clamp(
          dynamicThreshold +
            (fineNoise - 0.5) * uNoiseInfluence * (1.0 - coverageWave),
          0.0,
          1.0
        );
        float cloud = texture2D(uCloudMap, flowUv).r;
        float density = smoothstep(
          localThreshold,
          clamp(localThreshold + uSoftness, 0.001, 1.0),
          cloud
        );
        float blurredCloud = texture2D(uCloudBlurMap, flowUv).r;
        density *= smoothstep(0.015, 0.16, blurredCloud);
        return density;
      }

      void main() {
        float windAngle = uWindDirection * 0.017453292519943295;
        vec2 windDirection = vec2(cos(windAngle), sin(windAngle));
        vec2 windOffset = windDirection * uTime * uWindSpeed;
        // Sampling with a negative offset moves the cloud map eastward.
        vec2 firstFlowUv = vMapUv - windOffset;

        vec2 noiseOffsetA = vec2(
          uTime * uNoiseSpeed * 0.027,
          uTime * uNoiseSpeed * 0.011
        );
        vec2 noiseOffsetB = vec2(
          -uTime * uNoiseSpeed * 0.019,
          uTime * uNoiseSpeed * 0.023
        );
        vec4 noiseA = sampleTriplanarNoise(
          firstFlowUv,
          noiseOffsetA,
          1.0
        );
        vec4 noiseB = sampleTriplanarNoise(
          firstFlowUv,
          noiseOffsetB,
          1.71
        );
        float fineNoise =
          noiseA.r * 0.56 + noiseB.g * 0.29 + noiseB.b * 0.15;

        float density = sampleClumpDensity(firstFlowUv, fineNoise);
        vec4 clumpLabel = vec4(0.0);
        if (uShowClumpIds > 0.5) {
          clumpLabel = texture2D(uClumpLabelMap, firstFlowUv);
        }
        if (density <= 0.002 && clumpLabel.a <= 0.001) discard;

        vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
        float facing = dot(normalize(vWorldNormal), viewDirection);
        float faceFade = smoothstep(-0.08, 0.2, facing);
        if (faceFade <= 0.001) discard;

        float morphFlat = smoothstep(
          0.35,
          0.65,
          clamp(uMorph, 0.0, 1.0)
        );
        float daylight = mix(
          smoothstep(-0.16, 0.3, vDotNL),
          1.0,
          morphFlat
        );
        vec3 color = mix(uNightColor, uDayColor, daylight);
        float terminator = exp(-pow(vDotNL / 0.22, 2.0)) *
          (1.0 - morphFlat);
        color = mix(color, uTerminatorColor, terminator * 0.16);
        float lit = mix(
          mix(1.0 - uLightStrength * 0.35, 1.0, daylight),
          1.0,
          morphFlat
        );
        color *= lit;

        vec2 edgeDistance = min(vFlatEdgeUv, 1.0 - vFlatEdgeUv);
        float flatEdgeFade = smoothstep(
          0.0,
          max(uFlatEdgeWidth, 0.001),
          min(edgeDistance.x, edgeDistance.y)
        );
        float edgeFade = mix(1.0, flatEdgeFade, morphFlat);

        // Hide Antarctic clouds only while the globe is opening into a plane.
        float southPolarLatitude = vMapUv.y * 180.0 - 90.0;
        float southCloudFade = smoothstep(
          -58.0,
          -40.0,
          southPolarLatitude
        );
        float polarFade = mix(1.0, southCloudFade, morphFlat);

        float cloudAlpha =
          density * uOpacity * faceFade * edgeFade * polarFade;
        float labelAlpha = clumpLabel.a * faceFade * edgeFade * polarFade;
        vec3 finalColor = mix(color, clumpLabel.rgb, clumpLabel.a);
        gl_FragColor = vec4(finalColor, max(cloudAlpha, labelAlpha));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    toneMapped: false,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.Mesh(
    createCloudGeometry(globeLonOffset, seamLon),
    material
  );
  mesh.name = 'animated-cloud-mesh';
  mesh.renderOrder = 2.95;
  mesh.frustumCulled = false;
  group.add(mesh);

  let elapsed = 0;
  let loaded = false;

  const loadTextures = async ({
    baseUrl,
    clumpUrl,
    paramsUrl,
    blurUrl,
    noiseUrl,
    anisotropy = 1
  }) => {
    const loader = new THREE.TextureLoader();
    const [
      baseTexture,
      clumpTexture,
      paramsTexture,
      blurTexture,
      detailNoiseTexture
    ] = await Promise.all([
      loader.loadAsync(baseUrl),
      loader.loadAsync(clumpUrl),
      loader.loadAsync(paramsUrl),
      loader.loadAsync(blurUrl),
      loader.loadAsync(noiseUrl)
    ]);
    configureCloudTexture(baseTexture, THREE.ClampToEdgeWrapping);
    clumpTexture.colorSpace = THREE.NoColorSpace;
    clumpTexture.wrapS = THREE.RepeatWrapping;
    clumpTexture.wrapT = THREE.ClampToEdgeWrapping;
    clumpTexture.minFilter = THREE.NearestFilter;
    clumpTexture.magFilter = THREE.NearestFilter;
    clumpTexture.generateMipmaps = false;
    paramsTexture.colorSpace = THREE.NoColorSpace;
    paramsTexture.wrapS = THREE.ClampToEdgeWrapping;
    paramsTexture.wrapT = THREE.ClampToEdgeWrapping;
    paramsTexture.minFilter = THREE.NearestFilter;
    paramsTexture.magFilter = THREE.NearestFilter;
    paramsTexture.generateMipmaps = false;
    configureCloudTexture(blurTexture, THREE.RepeatWrapping);
    configureCloudTexture(detailNoiseTexture, THREE.RepeatWrapping);
    baseTexture.anisotropy = anisotropy;
    blurTexture.anisotropy = anisotropy;
    detailNoiseTexture.anisotropy = anisotropy;
    uniforms.uCloudMap.value?.dispose();
    uniforms.uClumpMap.value?.dispose();
    uniforms.uClumpLabelMap.value?.dispose();
    uniforms.uClumpParams.value?.dispose();
    uniforms.uCloudBlurMap.value?.dispose();
    uniforms.uDetailNoiseMap.value?.dispose();
    uniforms.uCloudMap.value = baseTexture;
    uniforms.uClumpMap.value = clumpTexture;
    uniforms.uClumpParams.value = paramsTexture;
    uniforms.uCloudBlurMap.value = blurTexture;
    uniforms.uDetailNoiseMap.value = detailNoiseTexture;
    uniforms.uParamSize.value.set(
      paramsTexture.image.width,
      paramsTexture.image.height
    );
    uniforms.uCloudMap.value.needsUpdate = true;
    uniforms.uClumpMap.value.needsUpdate = true;
    uniforms.uClumpParams.value.needsUpdate = true;
    uniforms.uCloudBlurMap.value.needsUpdate = true;
    uniforms.uDetailNoiseMap.value.needsUpdate = true;
    loaded = true;
    return {
      baseTexture,
      clumpTexture,
      paramsTexture,
      blurTexture,
      detailNoiseTexture
    };
  };

  let clumpLabelTexture = null;
  let clumpLabelPromise = null;

  const loadClumpLabels = async (url, anisotropy = 1) => {
    if (clumpLabelTexture) return clumpLabelTexture;
    if (clumpLabelPromise) return clumpLabelPromise;
    clumpLabelPromise = new THREE.TextureLoader().loadAsync(url).then((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      clumpLabelTexture = texture;
      uniforms.uClumpLabelMap.value = texture;
      return texture;
    }).finally(() => {
      clumpLabelPromise = null;
    });
    return clumpLabelPromise;
  };

  const setClumpLabelsVisible = (visible) => {
    uniforms.uShowClumpIds.value = visible ? 1 : 0;
  };

  const applySettings = (nextSettings) => {
    group.visible = Boolean(nextSettings.visible);
    uniforms.uCoverage.value = nextSettings.coverage;
    uniforms.uOpacity.value = nextSettings.opacity;
    uniforms.uWindSpeed.value = nextSettings.windSpeed * 0.0022;
    uniforms.uWindDirection.value = nextSettings.windDirection;
    uniforms.uEvolutionSpeed.value = nextSettings.evolutionSpeed;
    uniforms.uScale.value = nextSettings.scale;
    uniforms.uSoftness.value = nextSettings.softness;
    uniforms.uHeight.value = nextSettings.height;
    uniforms.uLightStrength.value = nextSettings.lightStrength;
    uniforms.uNoiseScale.value = nextSettings.noiseScale;
    uniforms.uNoiseInfluence.value = nextSettings.noiseInfluence;
    uniforms.uNoiseSpeed.value = nextSettings.noiseSpeed;
    uniforms.uFlatEdgeWidth.value = nextSettings.flatEdgeFadeWidth;
    uniforms.uDayColor.value.set(nextSettings.dayColor);
    uniforms.uNightColor.value.set(nextSettings.nightColor);
    uniforms.uTerminatorColor.value.set(nextSettings.terminatorColor);
  };

  const update = (delta) => {
    elapsed += Math.max(0, Number(delta) || 0);
    uniforms.uTime.value = elapsed;
  };

  const dispose = () => {
    group.remove(mesh);
    mesh.geometry.dispose();
    material.dispose();
    uniforms.uCloudMap.value?.dispose();
    uniforms.uClumpMap.value?.dispose();
    uniforms.uClumpLabelMap.value?.dispose();
    uniforms.uClumpParams.value?.dispose();
    uniforms.uCloudBlurMap.value?.dispose();
    uniforms.uDetailNoiseMap.value?.dispose();
    group.clear();
  };

  return {
    group,
    mesh,
    uniforms,
    loadTextures,
    loadClumpLabels,
    setClumpLabelsVisible,
    hasClumpLabels: () => Boolean(clumpLabelTexture),
    getClumpLabelTexture: () => clumpLabelTexture,
    applySettings,
    update,
    dispose,
    isLoaded: () => loaded
  };
}