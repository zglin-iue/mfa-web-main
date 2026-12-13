import * as THREE from 'three';
import './styles.css';
import './hero-layout.css';
import './home-embed.css';

const assetUrl = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

const planetData = {
  earth: {
    name: 'EARTH',
    map: 'earth-day.jpg',
    still: '/media/earth-still.png',
    glow: '#398bff',
    rotation: 2.43,
    tilt: -0.88,
    speed: 0.025,
    isEarth: true,
  },
  venus: {
    name: 'VENUS',
    map: 'venus.jpg',
    still: '/media/venus-still.png',
    glow: '#dab787',
    rotation: 1.3,
    tilt: 0.12,
    speed: -0.009,
    isVenus: true,
  },
  mars: {
    name: 'MARS',
    map: 'mars.jpg',
    still: '/media/mars-still.png',
    glow: '#ca7850',
    rotation: 2.4,
    tilt: 0.18,
    speed: 0.012,
  },
};

const stage = document.querySelector('.stage');
const sky = document.querySelector('.sky');
const canvasHost = sky;
const interaction = document.querySelector('.planet-interaction');
const title = document.querySelector('h1.title .ent-line');
const lede = document.querySelector('.lede');
const planetSlots = {
  l: { button: document.querySelector('.planet-l'), label: document.querySelector('.label-l') },
  r: { button: document.querySelector('.planet-r'), label: document.querySelector('.label-r') },
};

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const pointerFine = window.matchMedia('(pointer: fine)');
let renderer;
let scene;
let camera;
let sphereGeometry;
let starField;
let nebula;
let activePlanet = 'earth';
let planetCache = new Map();
let textureCache = new Map();
let frameTime = 0;
let elapsed = 0;
let disposed = false;
let visible = true;
let viewLayout = { halfHeight: 6.2, radius: 3.35, x: 4.55, y: 0 };
const pointer = new THREE.Vector2();
const easedPointer = new THREE.Vector2();
const clock = new THREE.Clock();
const loader = new THREE.TextureLoader();

function loadTexture(file, srgb = false) {
  if (!textureCache.has(file)) {
    const promise = loader.loadAsync(assetUrl(`/textures/${file}`)).then((texture) => {
      if (disposed) {
        texture.dispose();
        throw new Error('Planet scene was disposed while loading a texture.');
      }
      texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
      return texture;
    }).catch((error) => {
      textureCache.delete(file);
      throw error;
    });
    textureCache.set(file, promise);
  }
  return textureCache.get(file);
}

function vertexShader() {
  return `
    varying vec2 vUv;
    varying vec3 vNormal;
    void main() {
      vUv = uv;
      vNormal = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;
}

const globeFragment = `
  uniform sampler2D uMap;
  uniform sampler2D uClouds;
  uniform float uEarth;
  uniform float uVenus;
  uniform float uOpacity;
  uniform float uCloudOffset;
  uniform vec3 uAtmosphere;
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 light = normalize(vec3(-.27, .8, 1.15));
    float daylight = max(dot(n, light), 0.0);
    vec3 albedo = texture2D(uMap, vUv).rgb;
    if (uVenus > .5) {
      float grey = dot(albedo, vec3(.2126,.7152,.0722));
      albedo = mix(albedo, vec3(grey*.9, grey*.91, grey*.87), .65) * .72;
    }
    vec3 color = albedo * (.14 + daylight * 1.02);
    if (uEarth > .5) {
      float cloud = texture2D(uClouds, vUv + vec2(uCloudOffset - .0015, .001)).r;
      color *= 1.0 - smoothstep(.22, .85, cloud) * .24;
      float ocean = smoothstep(.01, .12, albedo.b - max(albedo.r, albedo.g));
      float sun = pow(max(dot(n, normalize(light + vec3(0.,0.,1.))), 0.), 65.);
      color += vec3(.64,.8,1.) * sun * ocean * .58;
      color = mix(color, color * vec3(.24,.46,.76), ocean * .82);
    }
    float rim = pow(1.0 - max(n.z, 0.), 7.);
    color += uAtmosphere * rim * (.22 + .65 * daylight) * mix(.4,1.,uEarth);
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

const cloudFragment = `
  uniform sampler2D uClouds;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    float cloud = texture2D(uClouds, vUv).r;
    float alpha = smoothstep(.08, .76, cloud);
    float light = max(dot(normalize(vNormal), normalize(vec3(-.27,.8,1.15))), 0.);
    vec3 color = vec3(.82,.9,1.) * (.35 + light * 1.05);
    gl_FragColor = vec4(color, alpha * .94 * uOpacity);
    #include <colorspace_fragment>
  }
`;

const atmosphereFragment = `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal);
    float mu = max(n.z, 0.);
    float light = .35 + .65 * max(dot(n, normalize(vec3(-.27,.8,1.15))),0.);
    float halo = exp(-pow((mu-.215)/.11,2.)) * smoothstep(0.,.08,mu);
    gl_FragColor = vec4(uColor * 1.45, halo * light * uOpacity);
    #include <colorspace_fragment>
  }
`;

const nebulaFragment = `
  varying vec2 vUv;
  uniform float uAspect;
  uniform float uTime;
  uniform vec2 uPointer;
  float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p) {
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float fbm(vec2 p) {
    float v=0.,a=.5;
    for(int i=0;i<5;i++){v+=a*noise(p);p=mat2(1.6,-1.2,1.2,1.6)*p+7.1;a*=.5;}
    return v;
  }
  void main() {
    vec2 p=(vUv-.5)*vec2(uAspect,1.)*3.4+uPointer*.012;
    p.x+=uTime*.0005;
    float fog=fbm(p*2.0+vec2(fbm(p*1.4),fbm(p*1.4+9.)));
    float filament=pow(fbm(p*8.+fog*4.),2.8);
    float band=exp(-pow((p.x+.52+p.y*.53)*1.32,2.));
    float second=exp(-pow((p.x-1.65-p.y*.4)*1.85,2.));
    float veil=(band+second*.65)*smoothstep(.27,.76,fog);
    vec3 color=vec3(.00035,.0008,.0024);
    color+=vec3(.006,.018,.058)*veil*(.22+filament*2.);
    float center=exp(-dot(p-vec2(0.,.65),p-vec2(0.,.65))*.85);
    color*=1.-center*.5;
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }
`;

function makeNebula() {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uPointer: { value: easedPointer },
    },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,.999,1.);}`,
    fragmentShader: nebulaFragment,
  });
  nebula = new THREE.Mesh(geometry, material);
  nebula.frustumCulled = false;
  nebula.renderOrder = -10;
  scene.add(nebula);
}

function makeStars() {
  const positions = [];
  const sizes = [];
  const colors = [];
  const phases = [];
  let seed = 24681357;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6200; i += 1) {
    positions.push((random() - .5) * 38, (random() - .5) * 22, -12 - random() * 60);
    const bright = random() > .982;
    sizes.push(bright ? 2.8 + random() * 2.3 : .7 + random() * 1.35);
    const intensity = bright ? .65 + random() * .35 : .15 + random() * .35;
    colors.push(intensity * (.7 + random() * .3), intensity * (.82 + random() * .18), intensity);
    phases.push(random() * Math.PI * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
    vertexShader: `
      attribute float aSize, aPhase;
      uniform float uTime, uPixelRatio;
      varying vec3 vColor;
      void main(){
        vColor=color*(.90+.10*sin(uTime*.45+aPhase));
        vec4 pos=modelViewMatrix*vec4(position,1.);
        gl_PointSize=aSize*uPixelRatio;
        gl_Position=projectionMatrix*pos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float alpha=exp(-r*r*3.8)*(1.-smoothstep(.6,1.,r));
        gl_FragColor=vec4(vColor,alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  starField = new THREE.Points(geometry, material);
  starField.frustumCulled = false;
  starField.renderOrder = -5;
  scene.add(starField);
}

async function createPlanet(key) {
  if (planetCache.has(key)) return planetCache.get(key);
  const details = planetData[key];
  const [map, clouds] = await Promise.all([
    loadTexture(details.map, true),
    key === 'earth' ? loadTexture('earth-clouds.jpg') : Promise.resolve(null),
  ]);
  const root = new THREE.Group();
  const spin = new THREE.Group();
  const globe = new THREE.Mesh(sphereGeometry, new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uClouds: { value: clouds || map },
      uEarth: { value: Number(Boolean(details.isEarth)) },
      uVenus: { value: Number(Boolean(details.isVenus)) },
      uOpacity: { value: 0 },
      uAtmosphere: { value: new THREE.Color(details.glow) },
      uCloudOffset: { value: 0 },
    },
    vertexShader: vertexShader(),
    fragmentShader: globeFragment,
    transparent: true,
    depthWrite: false,
  }));
  globe.rotation.set(details.tilt, details.rotation, -.12);
  spin.add(globe);
  let cloudLayer = null;
  if (clouds) {
    cloudLayer = new THREE.Mesh(sphereGeometry, new THREE.ShaderMaterial({
      uniforms: { uClouds: { value: clouds }, uOpacity: { value: 0 } },
      vertexShader: vertexShader(),
      fragmentShader: cloudFragment,
      transparent: true,
      depthWrite: false,
    }));
    cloudLayer.scale.setScalar(1.003);
    cloudLayer.renderOrder = 2;
    spin.add(cloudLayer);
  }
  const atmosphere = new THREE.Mesh(sphereGeometry, new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(details.glow) }, uOpacity: { value: 0 } },
    vertexShader: vertexShader(),
    fragmentShader: atmosphereFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  atmosphere.scale.setScalar(key === 'mars' ? 1.015 : 1.025);
  atmosphere.renderOrder = 3;
  spin.add(atmosphere);
  root.add(spin);
  root.visible = false;
  root.userData = { key, spin, globe, cloudLayer, atmosphere, opacity: 0, angularVelocity: new THREE.Vector3() };
  scene.add(root);
  const world = root.userData;
  world.root = root;
  planetCache.set(key, world);
  applyPlanetLayout(world);
  return world;
}

function getResponsiveLayout() {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const aspect = width / Math.max(height, 1);
  const mobile = width < 580;
  const tablet = !mobile && (width <= 1050 || aspect < 1.35);
  const halfHeight = mobile ? 6.8 : 6.2;
  const halfWidth = halfHeight * aspect;
  const radius = halfHeight * 1.6;
  const x = 0;
  const y = -halfHeight * 1.778;
  return { halfHeight, halfWidth, radius, x, y, width, height, mobile, tablet };
}

function applyPlanetLayout(world) {
  world.root.scale.setScalar(viewLayout.radius);
  world.root.position.set(viewLayout.x, viewLayout.y, 0);
}

function resize() {
  if (!renderer || !stage.clientWidth || !stage.clientHeight) return;
  viewLayout = getResponsiveLayout();
  const { width, height, halfWidth, halfHeight } = viewLayout;
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.updateProjectionMatrix();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, width < 600 ? 1.5 : 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  nebula.material.uniforms.uAspect.value = width / height;
  starField.material.uniforms.uPixelRatio.value = pixelRatio;
  for (const world of planetCache.values()) applyPlanetLayout(world);
  positionInteraction();
  render(performance.now());
}

function positionInteraction() {
  const world = planetCache.get(activePlanet);
  if (!world || !interaction) return;
  const projected = world.root.position.clone().project(camera);
  const pxPerUnit = stage.clientHeight / (2 * viewLayout.halfHeight);
  const radius = viewLayout.radius * pxPerUnit * 1.025;
  const centerX = (projected.x + 1) * stage.clientWidth / 2;
  const centerY = (1 - projected.y) * stage.clientHeight / 2;
  interaction.style.width = `${radius * 2}px`;
  interaction.style.height = `${radius * 2}px`;
  interaction.style.left = `${centerX - radius}px`;
  interaction.style.top = `${centerY - radius}px`;
  interaction.hidden = false;
  interaction.setAttribute('aria-label', `${activePlanet}. Drag to spin. Arrow keys rotate; Home resets the view.`);
}

function visiblePlanetsFor(next) {
  const rest = ['earth', 'venus', 'mars'].filter((planet) => planet !== next);
  ['l', 'r'].forEach((side, index) => {
    const slot = planetSlots[side];
    const planet = rest[index];
    slot.button.dataset.planet = planet;
    slot.button.setAttribute('aria-label', `Show ${planetData[planet].name}`);
    slot.button.querySelectorAll('img').forEach((img) => {
      img.classList.toggle('is-shown', img.dataset.planet === planet);
    });
    slot.label.textContent = planetData[planet].name;
  });
}

async function showPlanet(key) {
  if (!planetData[key] || disposed || key === activePlanet) return;
  activePlanet = key;
  const details = planetData[key];
  sky.dataset.planet = key;
  sky.dataset.renderedPlanet = key;
  sky.style.backgroundImage = `url('${assetUrl(details.still)}')`;
  document.title = `全球原材料碳溯源平台 | ${details.name}`;
  title.textContent = details.name;
  if (key === 'earth') {
    lede.textContent = '“Nothing is lost, nothing is created, everything is transformed.”';
  } else if (key === 'venus') {
    lede.innerHTML = 'The hottest world in our solar system, wrapped in clouds of sulfuric acid. Course enrollment <br>starts today. Early Bird tickets typically last a week, don’t miss out!';
  } else {
    lede.innerHTML = 'The rust-red desert world, home to the tallest volcano we know of. Course enrollment <br>starts today. Early Bird tickets typically last a week, don’t miss out!';
  }
  visiblePlanetsFor(key);
  document.dispatchEvent(new CustomEvent('planet-change', { detail: { planet: key } }));
  try {
    const world = await createPlanet(key);
    if (disposed || activePlanet !== key) return;
    for (const candidate of planetCache.values()) candidate.root.visible = candidate.opacity > .002 || candidate === world;
    world.root.visible = true;
    positionInteraction();
    sky.dataset.renderer = 'webgl';
    if (!reducedMotion.matches) renderer.setAnimationLoop(render);
    else render(performance.now());
  } catch (error) {
    console.warn('3D planet unavailable; displaying its local fallback image.', error);
    if (key === activePlanet) sky.dataset.renderer = 'fallback';
  }
}

function trackballPoint(event, bounds, target) {
  const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
  const y = (bounds.top + bounds.height / 2 - event.clientY) / (bounds.height / 2);
  const distance = x * x + y * y;
  const z = distance <= .5 ? Math.sqrt(1 - distance) : .5 / Math.sqrt(distance);
  return target.set(x, y, z).normalize();
}

let drag = null;
const dragStart = new THREE.Vector3();
const dragPoint = new THREE.Vector3();
const dragAxis = new THREE.Vector3();
const dragQuaternion = new THREE.Quaternion();

function stopDrag(stopInertia = true) {
  if (!drag) return;
  if (stopInertia || reducedMotion.matches || performance.now() - drag.lastMove > 100) {
    drag.world.angularVelocity.set(0, 0, 0);
  }
  interaction.dataset.dragging = 'false';
  if (interaction.hasPointerCapture(drag.pointerId)) interaction.releasePointerCapture(drag.pointerId);
  drag = null;
}

interaction.addEventListener('pointerdown', (event) => {
  const world = planetCache.get(activePlanet);
  if (!event.isPrimary || event.button !== 0 || !world || drag) return;
  event.preventDefault();
  interaction.focus({ preventScroll: true });
  interaction.setPointerCapture(event.pointerId);
  trackballPoint(event, interaction.getBoundingClientRect(), dragStart);
  world.angularVelocity.set(0, 0, 0);
  drag = { world, pointerId: event.pointerId, lastMove: performance.now(), previous: dragStart.clone() };
  interaction.dataset.dragging = 'true';
});
interaction.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
    stopDrag(true);
    return;
  }
  trackballPoint(event, interaction.getBoundingClientRect(), dragPoint);
  dragQuaternion.setFromUnitVectors(drag.previous, dragPoint);
  drag.world.spin.quaternion.premultiply(dragQuaternion).normalize();
  const now = performance.now();
  const dt = THREE.MathUtils.clamp((now - drag.lastMove) / 1000, 1 / 240, .05);
  const angle = 2 * Math.acos(THREE.MathUtils.clamp(dragQuaternion.w, -1, 1));
  dragAxis.set(dragQuaternion.x, dragQuaternion.y, dragQuaternion.z);
  if (dragAxis.lengthSq() > 1e-12) {
    dragAxis.normalize().multiplyScalar(Math.min(angle / dt, 5));
    drag.world.angularVelocity.lerp(dragAxis, .55);
  } else {
    drag.world.angularVelocity.multiplyScalar(.5);
  }
  drag.previous.copy(dragPoint);
  drag.lastMove = now;
  if (reducedMotion.matches) render(now);
});
interaction.addEventListener('pointerup', (event) => {
  if (drag?.pointerId === event.pointerId) stopDrag();
});
interaction.addEventListener('pointercancel', () => stopDrag(true));
interaction.addEventListener('lostpointercapture', () => stopDrag(true));
window.addEventListener('blur', () => stopDrag(true));

interaction.addEventListener('keydown', (event) => {
  const world = planetCache.get(activePlanet);
  if (!world) return;
  const axes = {
    ArrowLeft: new THREE.Vector3(0, -1, 0),
    ArrowRight: new THREE.Vector3(0, 1, 0),
    ArrowUp: new THREE.Vector3(-1, 0, 0),
    ArrowDown: new THREE.Vector3(1, 0, 0),
  };
  if (event.key === 'Home') {
    event.preventDefault();
    stopDrag(true);
    world.spin.quaternion.identity();
    world.globe.rotation.set(planetData[activePlanet].tilt, planetData[activePlanet].rotation, -.12);
    world.angularVelocity.set(0, 0, 0);
    render(performance.now());
  } else if (axes[event.key]) {
    event.preventDefault();
    stopDrag(true);
    dragQuaternion.setFromAxisAngle(axes[event.key], event.shiftKey ? .2 : .09);
    world.spin.quaternion.premultiply(dragQuaternion).normalize();
    render(performance.now());
  }
});

function render(now = performance.now()) {
  if (disposed || !renderer || !visible) return;
  const dt = frameTime ? Math.min((now - frameTime) / 1000, .05) : 0;
  frameTime = now;
  if (!reducedMotion.matches && document.visibilityState === 'visible') elapsed += dt;
  const damping = 1 - Math.exp(-dt * 3);
  easedPointer.lerp(reducedMotion.matches ? new THREE.Vector2(0, 0) : pointer, damping);
  for (const world of planetCache.values()) {
    const target = world.root.userData.key === activePlanet ? 1 : 0;
    world.opacity = THREE.MathUtils.damp(world.opacity, target, 5, dt);
    world.root.visible = world.opacity > .002 || target > 0;
    world.globe.material.uniforms.uOpacity.value = world.opacity;
    world.atmosphere.material.uniforms.uOpacity.value = world.opacity;
    if (world.cloudLayer) world.cloudLayer.material.uniforms.uOpacity.value = world.opacity;
    if (world.root.visible) {
      if (!reducedMotion.matches && !document.hidden) {
        if (drag?.world !== world) {
          world.globe.rotation.y += dt * planetData[world.root.userData.key].speed;
          if (world.cloudLayer) {
            world.cloudLayer.rotation.y += dt * .0022;
            world.globe.material.uniforms.uCloudOffset.value = -world.cloudLayer.rotation.y / (Math.PI * 2);
          }
          const velocity = world.angularVelocity.length();
          if (velocity > .001) {
            dragAxis.copy(world.angularVelocity).divideScalar(velocity);
            const decay = Math.exp(-2.8 * dt);
            dragQuaternion.setFromAxisAngle(dragAxis, velocity * (1 - decay) / 2.8);
            world.spin.quaternion.premultiply(dragQuaternion).normalize();
            world.angularVelocity.multiplyScalar(decay);
          } else {
            world.angularVelocity.set(0, 0, 0);
          }
        }
      }
      world.root.position.x = viewLayout.x + easedPointer.x * .085;
      world.root.position.y = viewLayout.y + easedPointer.y * .055;
    }
  }
  starField.material.uniforms.uTime.value = elapsed;
  nebula.material.uniforms.uTime.value = elapsed;
  renderer.render(scene, camera);
  positionInteraction();
}

function setMotionState() {
  if (!renderer) return;
  if (document.hidden || reducedMotion.matches || !visible) {
    stopDrag(true);
    for (const world of planetCache.values()) world.angularVelocity.set(0, 0, 0);
    renderer.setAnimationLoop(null);
    render(performance.now());
  } else if (planetCache.has(activePlanet)) {
    frameTime = 0;
    renderer.setAnimationLoop(render);
  }
}

function initRenderer() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power', alpha: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x040e1c, 1);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.dataset.engine = `three.js r${THREE.REVISION}`;
    canvasHost.append(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-8, 8, 5, -5, .1, 180);
    camera.position.z = 40;
    sphereGeometry = new THREE.SphereGeometry(1, 160, 96);
    makeNebula();
    makeStars();
    resize();
    sky.dataset.renderer = 'webgl';
    createPlanet('earth').then((world) => {
      if (disposed) return;
      world.opacity = 1;
      world.root.visible = true;
      sky.dataset.renderedPlanet = 'earth';
      positionInteraction();
      setMotionState();
    }).catch((error) => {
      console.warn('3D planet unavailable; displaying its local fallback image.', error);
      sky.dataset.renderer = 'fallback';
      interaction.hidden = true;
    });
  } catch (error) {
    console.warn('WebGL unavailable; displaying the local fallback image.', error);
    sky.dataset.renderer = 'fallback';
  }
}

for (const side of ['l', 'r']) {
  planetSlots[side].button.addEventListener('click', () => showPlanet(planetSlots[side].button.dataset.planet));
  planetSlots[side].button.addEventListener('pointerenter', () => {
    const key = planetSlots[side].button.dataset.planet;
    createPlanet(key).catch(() => {});
  });
  planetSlots[side].button.addEventListener('focus', () => {
    const key = planetSlots[side].button.dataset.planet;
    createPlanet(key).catch(() => {});
  });
}

document.querySelectorAll('[data-explore]').forEach((link) => {
  link.addEventListener('click', () => {
    const key = link.dataset.explore;
    showPlanet(key);
  });
});

document.addEventListener('pointermove', (event) => {
  if (drag || reducedMotion.matches || !pointerFine.matches) return;
  pointer.set((event.clientX / window.innerWidth - .5) * 2, -(event.clientY / window.innerHeight - .5) * 2);
});
document.addEventListener('pointerleave', () => pointer.set(0, 0));
document.addEventListener('visibilitychange', setMotionState);
reducedMotion.addEventListener('change', setMotionState);
window.addEventListener('resize', resize);
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) dispose();
});

function dispose() {
  disposed = true;
  if (renderer) {
    renderer.setAnimationLoop(null);
    scene?.traverse((object) => {
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
      else object.material?.dispose();
    });
    for (const promise of textureCache.values()) promise.then((texture) => texture.dispose()).catch(() => {});
    renderer.dispose();
    renderer.domElement.remove();
  }
}

const navRow = document.querySelector('.navrow');
const burger = document.querySelector('.burger');
const menu = document.querySelector('#site-nav');
function setMenu(open) {
  navRow.dataset.open = String(open);
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
burger.addEventListener('click', (event) => {
  event.stopPropagation();
  setMenu(navRow.dataset.open !== 'true');
});
document.addEventListener('click', (event) => {
  if (navRow.dataset.open === 'true' && !menu.contains(event.target) && event.target !== burger) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navRow.dataset.open === 'true') {
    setMenu(false);
    burger.focus();
  }
});
menu.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});

const lessonDialog = document.querySelector('.lesson-dialog');
const lessonContent = {
  earth: {
    title: 'A world in motion',
    kicker: '01 / EARTH',
    body: 'Earth rotates once about every 24 hours. As our planet turns, different places face the Sun and move into night. That familiar rhythm shapes the way we experience time and the sky.',
    question: 'What causes day and night?',
    answers: ['Earth rotating on its axis', 'Earth orbiting the Sun', 'The Moon passing overhead'],
    correct: 0,
    source: 'https://science.nasa.gov/earth/facts/',
  },
  venus: {
    title: 'A world under clouds',
    kicker: '02 / VENUS',
    body: 'Venus is wrapped in thick clouds that hide its surface from ordinary view. Its atmosphere traps heat so effectively that the planet’s surface is hotter than Mercury’s.',
    question: 'What makes Venus so hot?',
    answers: ['A strong greenhouse effect', 'It is closest to the Sun', 'Its fast rotation'],
    correct: 0,
    source: 'https://science.nasa.gov/venus/',
  },
  mars: {
    title: 'Reading a red planet',
    kicker: '04 / MARS',
    body: 'Iron minerals in Martian dust have oxidized, giving the planet its rusty color. From orbit, layers of color and shape help scientists read its long history.',
    question: 'Why does Mars look red?',
    answers: ['Rusty iron-rich dust', 'Red light from the Sun', 'Its thin atmosphere'],
    correct: 0,
    source: 'https://science.nasa.gov/mars/',
  },
};

function openLesson(key) {
  const lesson = lessonContent[key] || lessonContent.earth;
  document.querySelector('#lesson-kicker').innerHTML = `<span>${lesson.kicker.slice(0, 2)}</span> ${lesson.kicker.slice(5)}`;
  document.querySelector('#lesson-title').textContent = lesson.title;
  document.querySelector('#lesson-reading').innerHTML = `<p>${lesson.body}</p>`;
  document.querySelector('#lesson-question').textContent = lesson.question;
  document.querySelector('.lesson-feedback').textContent = '';
  const answers = document.querySelector('#lesson-answers');
  answers.replaceChildren(...lesson.answers.map((answer, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = answer;
    button.addEventListener('click', () => {
      const correct = index === lesson.correct;
      button.dataset.correct = String(correct);
      document.querySelector('.lesson-feedback').textContent = correct ? 'That’s right. Keep exploring.' : 'Not quite. Take another look at the planet.';
    });
    return button;
  }));
  const source = document.querySelector('#lesson-source');
  source.href = lesson.source;
  lessonDialog.showModal();
}

document.querySelectorAll('[data-lesson]').forEach((button) => {
  button.addEventListener('click', () => openLesson(button.dataset.lesson));
});
document.querySelector('.dialog-close').addEventListener('click', () => lessonDialog.close());
document.querySelector('[data-close-lesson]').addEventListener('click', () => lessonDialog.close());
lessonDialog.addEventListener('click', (event) => {
  if (event.target === lessonDialog) lessonDialog.close();
});
document.querySelector('.start-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const selected = document.querySelector('input[name="starting-world"]:checked')?.value || 'earth';
  showPlanet(selected);
  document.querySelector('[data-lesson]').dataset.lesson = selected;
  document.querySelector('#top').scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

initRenderer();
