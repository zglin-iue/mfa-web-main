import * as THREE from 'three';

const BLUR_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLUR_FRAGMENT_SHADER = `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;
  uniform float uBlurScale;
  varying vec2 vUv;

  void main() {
    vec2 texelStep = uTexelSize * uDirection * max(uBlurScale, 0.0);
    vec3 color = texture2D(tDiffuse, vUv).rgb * 0.227027;
    color += texture2D(tDiffuse, vUv + texelStep * 1.384615).rgb * 0.316216;
    color += texture2D(tDiffuse, vUv - texelStep * 1.384615).rgb * 0.316216;
    color += texture2D(tDiffuse, vUv + texelStep * 3.230769).rgb * 0.070270;
    color += texture2D(tDiffuse, vUv - texelStep * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(color, 1.0);
  }
`;

const COMPOSITE_FRAGMENT_SHADER = `
  uniform sampler2D tBloom;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    gl_FragColor = vec4(bloom * uIntensity, 1.0);
  }
`;

export function createSelectiveBloom(renderer, {
  layer = 2,
  occluderLayer = 3,
  resolutionScale = 0.5,
  blurIterations = 2,
  blurScale = 1,
  composite = true,
  msaaSamples = 0,
  withDepthTexture = false,
  depthRootGetter = null
} = {}) {
  const drawingSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(drawingSize);

  const targetSize = new THREE.Vector2(
    Math.max(1, Math.floor(drawingSize.x * resolutionScale)),
    Math.max(1, Math.floor(drawingSize.y * resolutionScale))
  );
  const depthTexture = withDepthTexture
    ? new THREE.DepthTexture(
        targetSize.x,
        targetSize.y,
        THREE.UnsignedIntType
      )
    : null;
  if (depthTexture) {
    depthTexture.format = THREE.DepthFormat;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
  }
  const createTarget = (samples = 0, attachDepth = false) => {
    return new THREE.WebGLRenderTarget(
      targetSize.x,
      targetSize.y,
      {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: false,
        samples,
        depthTexture: attachDepth ? depthTexture : null
      }
    );
  };

  let targetA = createTarget(msaaSamples, true);
  let targetB = createTarget();
  let targetC = withDepthTexture ? createTarget() : null;
  let lastTexture = null;

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
  quad.frustumCulled = false;
  quadScene.add(quad);

  const blurMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / targetSize.x, 1 / targetSize.y) },
      uDirection: { value: new THREE.Vector2(1, 0) },
      uBlurScale: { value: Math.max(0, Number(blurScale) || 0) }
    },
    vertexShader: BLUR_VERTEX_SHADER,
    fragmentShader: BLUR_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });

  const compositeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tBloom: { value: null },
      uIntensity: { value: 1 }
    },
    vertexShader: BLUR_VERTEX_SHADER,
    fragmentShader: COMPOSITE_FRAGMENT_SHADER,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  const previousClearColor = new THREE.Color();

  function resizeTargets() {
    renderer.getDrawingBufferSize(drawingSize);
    const width = Math.max(1, Math.floor(drawingSize.x * resolutionScale));
    const height = Math.max(1, Math.floor(drawingSize.y * resolutionScale));
    if (width === targetSize.x && height === targetSize.y) return;

    targetSize.set(width, height);
    targetA.setSize(width, height);
    targetB.setSize(width, height);
    targetC?.setSize(width, height);
    if (depthTexture) {
      depthTexture.image.width = width;
      depthTexture.image.height = height;
      depthTexture.needsUpdate = true;
    }
    blurMaterial.uniforms.uTexelSize.value.set(1 / width, 1 / height);
  }

  function render(scene, camera, intensity = 1) {
    if (!scene || !camera || intensity <= 0.001) return;

    resizeTargets();

    const previousLayerMask = camera.layers.mask;
    const previousAutoClear = renderer.autoClear;
    const previousClearAlpha = renderer.getClearAlpha();
    const previousBackground = scene.background;
    renderer.getClearColor(previousClearColor);

    scene.background = null;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(targetA);
    renderer.clear(true, true, true);
    renderer.autoClear = false;

    // Depth-only pass for the solid Earth. Without this, the bloom target
    // contains only glowing attack objects and their glow is composited even
    // when the geometry itself is behind the globe.
    if (occluderLayer >= 0) {
      camera.layers.set(occluderLayer);
      renderer.render(scene, camera);
      // Preserve the depth buffer while clearing the occluder's (disabled)
      // color output before drawing the glow layer.
      renderer.clear(true, false, false);
    }

    camera.layers.set(layer);
    renderer.render(scene, camera);

    if (withDepthTexture) {
      // Transparent glow materials do not write depth by default. Render the
      // reflection layer once more with color output disabled so the depth
      // texture contains the actual mirrored geometry rather than an empty
      // far-plane buffer.
      const depthMaterials = new Set();
      const depthRoot = depthRootGetter?.() || scene;
      depthRoot.traverse((object) => {
        if (!object.material || !object.layers.isEnabled(layer)) return;
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((material) => depthMaterials.add(material));
      });
      const materialStates = [];
      depthMaterials.forEach((material) => {
        materialStates.push({
          material,
          colorWrite: material.colorWrite,
          depthWrite: material.depthWrite,
          depthTest: material.depthTest
        });
        material.colorWrite = false;
        material.depthWrite = true;
        material.depthTest = true;
      });
      renderer.setRenderTarget(targetA);
      renderer.clearDepth();
      renderer.render(scene, camera);
      materialStates.forEach((state) => {
        state.material.colorWrite = state.colorWrite;
        state.material.depthWrite = state.depthWrite;
        state.material.depthTest = state.depthTest;
      });
    }

    camera.layers.mask = previousLayerMask;
    scene.background = previousBackground;


    let readTarget = targetA;
    let writeTarget = targetB;
    const alternateTarget = targetC || targetA;
    quad.material = blurMaterial;

    for (let iteration = 0; iteration < blurIterations; iteration += 1) {
      blurMaterial.uniforms.tDiffuse.value = readTarget.texture;
      blurMaterial.uniforms.uDirection.value.set(1, 0);
      renderer.setRenderTarget(writeTarget);
      renderer.clear();
      renderer.render(quadScene, quadCamera);
      [readTarget, writeTarget] = [
        writeTarget,
        writeTarget === targetB ? alternateTarget : targetB
      ];

      blurMaterial.uniforms.tDiffuse.value = readTarget.texture;
      blurMaterial.uniforms.uDirection.value.set(0, 1);
      renderer.setRenderTarget(writeTarget);
      renderer.clear();
      renderer.render(quadScene, quadCamera);
      [readTarget, writeTarget] = [
        writeTarget,
        writeTarget === targetB ? alternateTarget : targetB
      ];
    }

    lastTexture = readTarget.texture;
    renderer.setRenderTarget(null);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    if (!composite) {
      renderer.autoClear = previousAutoClear;
      return;
    }
    renderer.autoClear = false;
    compositeMaterial.uniforms.tBloom.value = readTarget.texture;
    compositeMaterial.uniforms.uIntensity.value = intensity;
    quad.material = compositeMaterial;
    renderer.render(quadScene, quadCamera);
    renderer.autoClear = previousAutoClear;
  }

  function dispose() {
    targetA.dispose();
    targetB.dispose();
    targetC?.dispose();
    depthTexture?.dispose();
    blurMaterial.dispose();
    compositeMaterial.dispose();
    quad.geometry.dispose();
  }

  return {
    render,
    getTexture() {
      return lastTexture;
    },
    getDepthTexture() {
      return depthTexture;
    },
    setBlurScale(value) {
      blurMaterial.uniforms.uBlurScale.value = Math.max(
        0,
        Number(value) || 0
      );
    },
    dispose
  };
}