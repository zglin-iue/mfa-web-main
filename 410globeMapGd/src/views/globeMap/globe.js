import {
  PlaneGeometry,
  Mesh,
  RepeatWrapping,
  DoubleSide,
  Color,
  PointsMaterial,
  Points,
  BufferGeometry,
  SRGBColorSpace,
  Vector3,
  Matrix3,
  Sprite,
  SpriteMaterial,
  MeshBasicMaterial,
  AdditiveBlending,
  SphereGeometry,
  LineBasicMaterial,
  Group,
  LineSegments,
  BufferAttribute,
  CubicBezierCurve3,
  CatmullRomCurve3,
  TubeGeometry,
  Fog,
  NearestFilter,
  Raycaster,
  MathUtils,
} from "three"
import {
  Mini3d,
  latLongToVector3,
  RippleCirle,
  Focus,
  transfromMapGeoJSON,
  CircleLineGeometry,
  Label3d,
  Label2d,
} from "@/mini3d"
import { InteractionManager } from "three.interactive"
import { DiffuseShader } from "./globe/DiffuseShader"
import { PathLine } from "./globe/PathLine"
import { createCountryMergeSphereLine, checkDistance } from "./globe/utils"
import countryFlyLineData from "./globe/countryFlyLineData"
import gsap from "gsap"
const GLOBE_RADIUS = 100
const tempV = new Vector3()
const cameraToPoint = new Vector3()
const cameraPosition = new Vector3()
const normalMatrix = new Matrix3()
export class World extends Mini3d {
  constructor(canvas, assets) {
    super(canvas, { isOrthographic: true })
    this.GLOBE_RADIUS = GLOBE_RADIUS
    this.raycaster = new Raycaster()
    this.assets = assets.instance
    this.scene.fog = new Fog(0x000000, 0, 700)
    this.camera.instance.position.set(0, 0, 300)
    this.camera.instance.near = 0.01
    this.camera.instance.far = 10000
    this.camera.instance.lookAt(0, 0, 0)
    this.camera.instance.updateProjectionMatrix()
    this.camera.controls.enableDamping = false
    this.renderer.instance.setClearColor(0x000000, 0)
    this.focusDataName = countryFlyLineData[0].name
    this.init()
    this.initModel()
  }
  init() {
    this.globeScene = new Group()
    this.scene.add(this.globeScene)
    // 波动圆环
    this.rippleGroup = new Group()
    this.globeScene.add(this.rippleGroup)
    // 飞线
    this.flyLineGroup = new Group()
    this.globeScene.add(this.flyLineGroup)
    // 标签组
    this.label3d = new Label3d(this)
    this.labelGroup = new Group()
    this.label3d.setRenderLevel(3)
    this.globeScene.add(this.labelGroup)
    // dialog组
    this.dialog2d = new Label2d(this)
    this.dialog2d.setRenderLevel(9)
    this.dialogGroup = new Group()
    this.globeScene.add(this.dialogGroup)

    // 陆地线
    this.landLineGroup = new Group()
    this.globeScene.add(this.landLineGroup)
    // 海岸线
    this.coastLineGroup = new Group()
    this.globeScene.add(this.coastLineGroup)
    // 粒子光环
    this.particleHaloGroup = new Group()
    this.globeScene.add(this.particleHaloGroup)

    // 创建交互管理
    this.interactionManager = new InteractionManager(this.renderer.instance, this.camera.instance, this.canvas)
  }
  initModel() {
    // 创建地球
    this.createGlobe()
    // 创建地球高光
    this.createGlobeGaoguang()
    // 创建地球线
    this.createGlobeLine()
    // 创建中国墙
    this.createChinaWall()
    // 创建中国阴影
    this.createChinaGlowShadowBg()
    // 创建中国发光背景
    this.createChinaGlowBg()
    // 创建地球大气层
    this.createAtmosphere()
    // 创建地球云层
    this.createCloud()
    // 创建弧线
    this.createArcAll()
    // 创建柱状图和波动光圈
    this.createRippleCirle()
    // 创建网格
    this.createGrid()
    // 创建中国描边
    this.createStorke()
    // 创建海岸陆地路径
    this.createCoastLine()
    this.createLandLine1()
    this.createLandLine2()
    // 创建标签
    this.createLabel()
    // 创建焦点标签
    this.createFocus()
    // 粒子光环
    let ring = this.createGlobeRing(GLOBE_RADIUS + 150)
    // 创建卫星
    this.createGPS(ring.curve)
    // 创建光环粒子
    this.createStar()
    this.createStar2()
    // 动画
    this.initAnimate()
  }

  initAnimate() {
    this.animateIn()
  }
  animateIn() {
    let tl = gsap.timeline()
    tl.to(this.globeScene.rotation, {
      duration: 3,
      y: 3 * Math.PI,
      ease: "power1.inOut",
    })
    tl.to(
      this.globeScene.scale,
      {
        duration: 2,
        x: 0.8,
        y: 0.8,
        z: 0.8,
        ease: "power1.inOut",
      },
      "-=2"
    )
  }
  animateInOut() {
    this.globeDom = document.querySelector(".globe")
    this.globeDom.tlInOut = gsap.timeline()
    this.globeDom.tlInOut
      .to(this.globeScene.rotation, {
        duration: 2,
        y: 9 * Math.PI,
        ease: "power1.inOut",
      })
      .to(
        this.globeScene.scale,
        {
          duration: 2,
          x: 3,
          y: 3,
          z: 3,
          ease: "power1.inOut",
          onComplete: () => {
            this.globeDom.style.display = "none"
            this.config.hasUpdate = false
            this.star1Tween.pause()
            this.star2Tween.pause()
            this.globeScene.rotation.y = 3 * Math.PI
          },
        },
        "<"
      )
      .to(
        this.globeDom,
        {
          opacity: 0,
        },
        "-=1"
      )
    return this.globeDom.tlInOut
  }
  animateOutIn() {
    this.globeDom.style.display = "block"
    this.config.hasUpdate = true
    this.globeDom.tlOutIn = gsap.timeline()
    this.globeDom.tlOutIn
      .to(this.globeDom, {
        opacity: 1,
        duration: 0.5,
      })
      .to(
        this.globeScene.scale,
        {
          duration: 2,
          x: 0.8,
          y: 0.8,
          z: 0.8,
          ease: "power4.out",
        },
        "<"
      )
      .to(
        this.globeScene.rotation,
        {
          duration: 2,
          y: 9 * Math.PI,
          ease: "power4.out",
          onComplete: () => {
            this.globeScene.rotation.y = 3 * Math.PI
            this.star1Tween.play()
            this.star2Tween.play()
          },
        },
        "<"
      )
  }
  createGlobe() {
    const earthAtoms = this.assets.getResource("earthAtoms")
    earthAtoms.colorSpace = SRGBColorSpace
    let geometry = new SphereGeometry(this.GLOBE_RADIUS, 60, 60)
    let material = new MeshBasicMaterial({
      color: 0xffffff,
      map: earthAtoms,
      fog: false,
    })
    let mesh = new Mesh(geometry, material)
    mesh.name = "earth"
    this.earthMesh = mesh
    this.globeScene.add(mesh)
    this.globeScene.rotation.y = Math.PI
    this.globeScene.rotation.x = Math.PI / 30
    this.globeScene.scale.set(0.3, 0.3, 0.3)
    this.globeScene.position.set(0, -5, 0)
    this.setDayNight(material)
  }
  setDayNight(material) {
    const globeImage = this.assets.getResource("earthAtoms")
    const globeNightImage = this.assets.getResource("earthNight")
    globeImage.colorSpace = SRGBColorSpace
    globeNightImage.colorSpace = SRGBColorSpace
    material.onBeforeCompile = (shader) => {
      this.shader = shader
      shader.uniforms = {
        ...shader.uniforms,
        uColor: {
          value: new Color(0xffffff),
        },
        sunDirection: {
          value: new Vector3(1, 1, 0),
        },
        dayTexture: {
          value: globeImage,
        },
        nightTexture: {
          value: globeNightImage,
        },
      }
      shader.vertexShader = shader.vertexShader.replace(
        "void main() {",
        `
        varying vec2 vUv;
        varying vec3 vNormall;
        void main() {
          vUv = uv;
          vNormall = normalMatrix * normal;
              `
      )
      shader.fragmentShader = shader.fragmentShader.replace(
        "void main() {",
        `
          uniform sampler2D dayTexture;
          uniform sampler2D nightTexture;
          uniform vec3 sunDirection;
          uniform vec3 uColor;
          varying vec2 vUv;
          varying vec3 vNormall;
          void main() {
        `
      )
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
              #ifdef OPAQUE
              diffuseColor.a = 1.0;
              #endif
              #ifdef USE_TRANSMISSION
              diffuseColor.a *= material.transmissionAlpha;
              #endif
              vec3 dayColor = texture2D(dayTexture, vUv).rgb;
              vec3 nightColor = texture2D(nightTexture, vUv).rgb;
              float cosineAngleSunToNormal = dot(normalize(vNormall), sunDirection);
              cosineAngleSunToNormal = clamp(cosineAngleSunToNormal * 1.0, -1.0, 1.0);
              float mixAmount = cosineAngleSunToNormal * 0.5 + 0.5;
              vec3 color = mix(nightColor, dayColor, mixAmount);
              color *= mix(outgoingLight, uColor, 1.2);
              gl_FragColor = vec4(color , diffuseColor.a );
              `
      )
    }
  }
  createAtmosphere() {
    const huiguang = this.assets.getResource("globeHuiguang")
    const radius = GLOBE_RADIUS
    const material = new SpriteMaterial({
      map: huiguang,
      color: new Color("#06FF31"),
      transparent: true,
      fog: false,
      depthWrite: false,
    })
    const sprite = new Sprite(material)
    let scale = radius * 3.53
    sprite.scale.set(scale, scale, scale)
    this.globeScene.add(sprite)
  }
  createGlobeGaoguang() {
    const highLight = this.assets.getResource("highLight")
    highLight.colorSpace = SRGBColorSpace
    let gaoguang = new Sprite(
      new SpriteMaterial({
        color: 0x396ee0,
        map: highLight,
        transparent: true,
        fog: false,
        alphaMap: highLight,
        depthTest: false,
        blending: AdditiveBlending,
      })
    )
    gaoguang.position.set(0, 0, 0)
    gaoguang.scale.set(GLOBE_RADIUS * 2.5, GLOBE_RADIUS * 2.5, 0)
    gaoguang.renderOrder = 2
    this.globeScene.add(gaoguang)
  }
  createGlobeLine() {
    const earthAtomsLine = this.assets.getResource("earthAtomsLine")
    const geometry = new SphereGeometry(GLOBE_RADIUS * 1.001, 60, 60)
    const material = new MeshBasicMaterial({
      color: 0xffffff,
      fog: false,
      alphaMap: earthAtomsLine,
      transparent: true,
      opacity: 1,
    })
    const mesh = new Mesh(geometry, material)
    this.globeScene.add(mesh)
  }
  createCloud() {
    const CLOUDS_ALT = 1.004
    const CLOUDS_ROTATION_SPEED = -0.04
    const earthClouds = this.assets.getResource("earthClouds")
    const geometry = new SphereGeometry(GLOBE_RADIUS * CLOUDS_ALT, 60, 60)
    const material = new MeshBasicMaterial({
      color: 0xffffff,
      map: earthClouds,
      fog: false,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
    })
    const mesh = new Mesh(geometry, material)
    this.globeScene.add(mesh)
    this.time.on("tick", () => {
      mesh.rotation.y += (CLOUDS_ROTATION_SPEED * Math.PI) / 180
    })
  }
  createChinaWall() {
    let wallGroup = new Group()
    let geoJson = this.assets.getResource("chinaStorke")
    let worldData = transfromMapGeoJSON(geoJson)
    for (let i = 0; i < 40; i++) {
      let line = createCountryMergeSphereLine(100 + i * 0.1, worldData, {
        color: 0x016035,
        transparent: true,
        opacity: 1,
      })
      wallGroup.add(line)
    }
    let chinaJsonData = this.assets.getResource("china")
    chinaJsonData = transfromMapGeoJSON(chinaJsonData)
    let chinaProvinceLine = createCountryMergeSphereLine(104.2, chinaJsonData, {
      color: 0x32ffa3,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: AdditiveBlending,
    })
    chinaProvinceLine.renderOrder = 100
    wallGroup.add(chinaProvinceLine)
    this.globeScene.add(wallGroup)
  }
  createChinaGlowBg() {
    let chinaGlow = this.assets.getResource("chinaGlow")
    chinaGlow.colorSpace = SRGBColorSpace
    let geometry = new SphereGeometry(GLOBE_RADIUS + 4.25, 60, 60)
    let material = new MeshBasicMaterial({
      map: chinaGlow,
      transparent: true,
      fog: false,
      opacity: 1,
      depthWrite: false,
    })
    let mesh = new Mesh(geometry, material)
    mesh.renderOrder = 98
    this.globeScene.add(mesh)
  }
  createChinaGlowShadowBg() {
    let chinaGlow = this.assets.getResource("chinaGlowShadow")
    chinaGlow.colorSpace = SRGBColorSpace
    let geometry = new SphereGeometry(GLOBE_RADIUS + 0.25, 60, 60)
    let material = new MeshBasicMaterial({
      map: chinaGlow,
      transparent: true,
      fog: false,
      opacity: 1,
    })
    let mesh = new Mesh(geometry, material)
    this.globeScene.add(mesh)
  }
  createLabel() {
    countryFlyLineData.map((item) => {
      let tpl = `<div class="globe-label-content">${item.name}</div>`
      let label = this.label3d.create(tpl, "globe-label", true)
      let { x, y, z } = latLongToVector3(...item.centroid, 101)
      label.init(tpl, new Vector3(x - 10, y, z))
      this.label3d.setLabelStyle(label, 0.22)
      label.setParent(this.labelGroup)
    })
  }
  createStorke() {
    const texture = this.assets.getResource("pathLine").clone()
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(2, 0.25)
    let mapJsonData = this.assets.getResource("chinaStorke")
    mapJsonData = JSON.parse(mapJsonData)
    let data = mapJsonData.features.map((path) => {
      return {
        geometry: path.geometry,
      }
    })
    let pathLine = new PathLine(this, {
      data: data,
      texture: texture,
      renderOrder: 99,
      speed: 0.15,
      radius: 0.2,
      segments: 256 * 10,
      radialSegments: 4,
      globeRadius: 104.55,
      material: new MeshBasicMaterial({
        color: 0xffffff,
        map: texture,
        fog: false,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    })
    pathLine.run = true
    pathLine.setParent(this.globeScene)
    this.storkePath = pathLine
  }
  createCoastLine() {
    const texture = this.assets.getResource("pathLine3").clone()
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.colorSpace = SRGBColorSpace
    texture.repeat.set(70, 1)
    texture.generateMipmaps = false
    texture.magFilter = NearestFilter
    let mapJsonData = this.assets.getResource("haianxian")
    mapJsonData = JSON.parse(mapJsonData)
    let data = mapJsonData.features.map((path) => {
      return {
        geometry: path.geometry,
      }
    })
    let pathLine = new PathLine(this, {
      data: data,
      texture: texture,
      renderOrder: 99,
      speed: -0.6,
      radius: 0.2,
      segments: 256 * 10,
      radialSegments: 4,
      globeRadius: 100.55,
      material: new MeshBasicMaterial({
        color: 0xffffff,
        map: texture,
        fog: false,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    })
    pathLine.run = true
    pathLine.setParent(this.coastLineGroup)
    this.createMoveIcon(this.coastLineGroup, pathLine.instance.curve)
  }
  createLandLine1() {
    const texture = this.assets.getResource("pathLine2").clone()
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.colorSpace = SRGBColorSpace
    texture.repeat.set(30, 1)
    texture.generateMipmaps = false
    texture.magFilter = NearestFilter
    let mapJsonData = this.assets.getResource("ludixian1")
    mapJsonData = JSON.parse(mapJsonData)
    let data = mapJsonData.features.map((path) => {
      return {
        geometry: path.geometry,
      }
    })
    let pathLine = new PathLine(this, {
      data: data,
      texture: texture,
      renderOrder: 99,
      speed: -0.6,
      radius: 0.2,
      segments: 256 * 10,
      radialSegments: 4,
      globeRadius: 100.55,
      material: new MeshBasicMaterial({
        color: 0xffffff,
        map: texture,
        fog: false,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    })
    pathLine.run = true
    pathLine.setParent(this.landLineGroup)
    this.createMoveIcon(this.landLineGroup, pathLine.instance.curve, "luyunIcon", "yellow", 0.0003)
  }
  createLandLine2() {
    const texture = this.assets.getResource("pathLine2").clone()
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.colorSpace = SRGBColorSpace
    texture.repeat.set(30, 1)
    texture.generateMipmaps = false
    texture.magFilter = NearestFilter
    let mapJsonData = this.assets.getResource("ludixian2")
    mapJsonData = JSON.parse(mapJsonData)
    let data = mapJsonData.features.map((path) => {
      return {
        geometry: path.geometry,
      }
    })
    let pathLine = new PathLine(this, {
      data: data,
      texture: texture,
      renderOrder: 99,
      speed: -0.6,
      radius: 0.2,
      segments: 256 * 10,
      radialSegments: 4,
      globeRadius: 100.55,
      material: new MeshBasicMaterial({
        color: 0xffffff,
        map: texture,
        fog: false,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    })
    pathLine.run = true
    pathLine.setParent(this.landLineGroup)
    this.createMoveIcon(this.landLineGroup, pathLine.instance.curve, "luyunIcon", 0x32ffa3, 0.001)
  }
  createMoveIcon(group, curve, iconName = "haiyunIcon", color = 0x32ffa3, speed = 0.0001) {
    const icon = this.assets.getResource(iconName).clone()
    icon.wrapS = icon.wrapT = RepeatWrapping
    icon.colorSpace = SRGBColorSpace
    icon.rotation = -Math.PI / 2
    const geometry = new PlaneGeometry(1, 1)
    const material = new MeshBasicMaterial({
      color: new Color(color),
      map: icon,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: false,
    })
    const mesh = new Mesh(geometry, material)
    mesh.renderOrder = 130
    group.add(mesh)
    this.addIconEvent(mesh)
    mesh.scale.set(10, 10, 10)
    var percent = 0.0
    this.time.on("tick", () => {
      var pos = curve.getPointAt(percent)
      mesh.position.copy(pos)
      var coordVec3 = new Vector3(pos.x, pos.y, pos.z).normalize()
      var meshNormal = new Vector3(0, 0, 1)
      mesh.quaternion.setFromUnitVectors(meshNormal, coordVec3)
      mesh.rotation.z = -Math.PI / 2
      percent += speed
      if (percent > 0.9999) percent = 0.0
    })
  }
  addIconEvent(mesh) {
    this.interactionManager.add(mesh)
    mesh.addEventListener("click", (ev) => {
      this.createDialog(ev.target)
    })
    mesh.addEventListener("mouseover", (event) => {
      document.body.style.cursor = "pointer"
    })
    mesh.addEventListener("mouseout", (event) => {
      document.body.style.cursor = "default"
    })
  }
  createDialog(mesh) {
    let tpl = `
        <div class="globe-dialog">
          <div class="globe-dialog-title">
            <span class="zh">标题内容</span>
            <span class="en">TITLE CONTENT</span>
          </div>
          <div class="globe-dialog-content">
            <div class="online">
              <div class="online-icon"></div>
              <div class="online-content">
                <span class="zh">在线</span>
                <span class="en">ONLINE</span>
              </div>
            </div>
            <div class="event">
              <div class="event-item">
                <div class="label">事件名称</div>
                <div class="value">标题名称内容详情</div>
              </div>
              <div class="event-item">
                <div class="label">发生时间</div>
                <div class="value">2024.02.18</div>
              </div>
              <div class="event-item">
                <div class="label">处理进度</div>
                <div class="value">32%</div>
              </div>
            </div>
          </div>
          <div class="globe-dialog-close">关闭</div>
        </div>
      `
    let label = this.dialog2d.create(tpl, "globe-dialog-wrap", true)
    label.init(tpl, mesh.position)
    label.setParent(this.dialogGroup)
    let closeBtn = label.element.querySelector(".globe-dialog-close")
    closeBtn.addEventListener("click", () => {
      label.remove()
    })
  }
  createArcAll() {
    let dataMap = [...countryFlyLineData]
    let focusData = dataMap[0]
    dataMap.splice(0, 1)
    let globeRadius = 101
    let lineBufferDivisions = 25
    let arcAllVerticesArray = []
    let arcRocketDetailsArray = []
    /**
     *  1.创建组，承载弧线ALL
     */
    let arcAllObject = new Group()
    arcAllObject.name = "arcAll"
    const geoProjection = (item = [], radius = globeRadius) => {
      let pos = latLongToVector3(...item, radius)
      return new Vector3(pos.x, pos.y, pos.z)
    }
    /**
     *  2.循环构建所有弧线的点和透明度信息
     */
    for (let i = 0; i < dataMap.length; i++) {
      var startPoint = geoProjection([focusData.centroid[0], focusData.centroid[1]], 104.26)
      var endPoint = geoProjection([dataMap[i].centroid[0], dataMap[i].centroid[1]])
      var distance = 1 + 0.005 * checkDistance(startPoint, endPoint)
      var middlePoint = new Vector3()
      middlePoint.addVectors(startPoint, endPoint)
      middlePoint.normalize().multiplyScalar(globeRadius * distance)
      var vDistance = 1 + 0.005 * checkDistance(startPoint, middlePoint)
      var v1 = new Vector3()
      v1.addVectors(startPoint, middlePoint)
      v1.normalize().multiplyScalar(globeRadius * vDistance)
      var v2 = new Vector3()
      v2.addVectors(middlePoint, endPoint)
      v2.normalize().multiplyScalar(globeRadius * vDistance)
      var curve = new CubicBezierCurve3(startPoint, v1, v2, endPoint)
      var points = curve.getPoints(lineBufferDivisions)
      for (let p = 0; p < lineBufferDivisions; p++) {
        arcAllVerticesArray.push(points[p])
        arcAllVerticesArray.push(points[p + 1])
        arcRocketDetailsArray.push({ alpha: 1 })
        arcRocketDetailsArray.push({ alpha: 1 })
      }
    }
    /**
     *  3.创建弧线
     */
    let arcAllBufferGeometry = new BufferGeometry()
    let arcAllMaterial = new LineBasicMaterial({
      linewidth: 1,
      color: new Color("#ffffff"),
      blending: AdditiveBlending,
      opacity: 1,
      transparent: true,
    })
    var posArr = new Float32Array(3 * arcAllVerticesArray.length)
    var alphaArr = new Float32Array(arcAllVerticesArray.length)
    for (let c = 0; c < arcAllVerticesArray.length; c++) {
      posArr[3 * c] = arcAllVerticesArray[c].x
      posArr[3 * c + 1] = arcAllVerticesArray[c].y
      posArr[3 * c + 2] = arcAllVerticesArray[c].z
      alphaArr[c] = 1
    }
    arcAllBufferGeometry.setAttribute("position", new BufferAttribute(posArr, 3))
    let arcAllMesh = new LineSegments(arcAllBufferGeometry, arcAllMaterial)
    arcAllObject.add(arcAllMesh)
    arcAllObject.visible = false
    this.flyLineGroup.add(arcAllObject)
    let arcRocketMaterial = new LineBasicMaterial({
      color: 0xffffff,
      blending: AdditiveBlending,
      opacity: 0.5,
      transparent: true,
    })
    arcRocketMaterial.onBeforeCompile = (shader) => {
      shader.uniforms = {
        ...shader.uniforms,
        color: {
          value: new Color("#ffffff"),
        },
      }
      shader.vertexShader = shader.vertexShader.replace(
        "void main() {",
        /* glsl */ `
          attribute float alpha;
              varying float vAlpha;
          void main() {
            vAlpha = alpha;
                `
      )
      shader.fragmentShader = shader.fragmentShader.replace(
        "void main() {",
        /* glsl */ `
            uniform vec3 color;
            varying float vAlpha;
            void main() {
          `
      )
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        /* glsl */ `
                #ifdef OPAQUE
                diffuseColor.a = 1.0;
                #endif
                #ifdef USE_TRANSMISSION
                diffuseColor.a *= material.transmissionAlpha;
                #endif
                gl_FragColor = vec4( outgoingLight, diffuseColor.a );
                gl_FragColor = vec4(  color, diffuseColor.a * vAlpha );
                                `
      )
    }
    let arcRocketObject = new Group()
    arcRocketObject.name = "Rocket"
    let arcRocketeMesh = arcAllMesh.clone()
    arcRocketeMesh.geometry = arcAllMesh.geometry.clone()
    arcRocketeMesh.geometry.setAttribute("position", new BufferAttribute(posArr, 3))
    arcRocketeMesh.geometry.setAttribute("alpha", new BufferAttribute(alphaArr, 1))
    arcRocketeMesh.material = arcRocketMaterial
    arcRocketeMesh.renderOrder = 100
    arcRocketObject.add(arcRocketeMesh)
    arcRocketObject.visible = true
    this.arcRocketObject = arcRocketObject
    this.flyLineGroup.add(arcRocketObject)
    this.createFlyLine(dataMap, arcRocketeMesh, lineBufferDivisions)
  }
  createFlyLine(dataMap, arcRocketeMesh, lineBufferDivisions) {
    let flyLineData = []
    let flyALLPosition = arcRocketeMesh.geometry.attributes.position.array
    let numSize = lineBufferDivisions * 2
    let allPoints = []
    for (let i = 0; i < flyALLPosition.length; i += 3) {
      let x = flyALLPosition[i]
      let y = flyALLPosition[i + 1]
      let z = flyALLPosition[i + 2]
      allPoints.push(new Vector3(x, y, z))
    }
    dataMap.map((item, index) => {
      let lineData = allPoints.slice(index * numSize, numSize * (index + 1))
      flyLineData.push(lineData)
    })
    const texture = this.assets.getResource("pathLine").clone()
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(1, 1)
    texture.magFilter = NearestFilter
    texture.minFilter = NearestFilter
    const material = new MeshBasicMaterial({
      color: new Color("#f60"),
      map: texture,
      alphaMap: texture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      blending: AdditiveBlending,
    })
    this.flyLineMaterial = material
    this.flyLineArr = []
    flyLineData.map((lineData) => {
      let points = lineData
      let curve = new CatmullRomCurve3(points)
      let option = {
        segments: 64,
        radius: 0.3,
        radialSegments: 8,
      }
      const tubeGeometry = new TubeGeometry(curve, option.segments, option.radius, option.radialSegments, false)
      const mesh = new Mesh(tubeGeometry, material)
      mesh.renderOrder = 110
      this.flyLineArr.push(mesh)
      this.flyLineGroup.add(mesh)
    })
    gsap.to(this.flyLineMaterial, { opacity: 1, ease: "power1.inOut" })
    this.time.on("tick", (delta, elapsedTime) => {
      material.opacity += delta
      if (material.opacity > 1) {
        material.opacity = 1
      }
      texture.offset.x -= 0.4 * delta
    })
  }
  createGrid() {
    const grid = this.assets.getResource("gridBlack")
    const gridBlack = this.assets.getResource("gridBlack")
    gridBlack.wrapS = gridBlack.wrapT = grid.wrapS = grid.wrapT = RepeatWrapping
    grid.repeat.set(220 / 2, 256 / 2)
    gridBlack.repeat.set(220 / 2, 256 / 2)
    let geometry = new SphereGeometry(GLOBE_RADIUS + 20.1, 60, 60)
    let material = new MeshBasicMaterial({
      color: 0x6e879d,
      map: grid,
      alphaMap: gridBlack,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0,
      blending: AdditiveBlending,
    })
    new DiffuseShader({
      material,
      time: this.time,
      size: 520,
      diffuseSpeed: 150.0,
      diffuseColor: 0xffffff,
      diffuseHeight: 820.0,
      diffuseStart: 110,
    })
    let points = new Mesh(geometry, material)
    setTimeout(() => {
      this.globeScene.add(points)
    }, 0)
  }
  createRippleCirle() {
    let rippleGroup = this.rippleGroup
    const gData = countryFlyLineData.map((item, index) => ({
      lat: item.centroid[0],
      lng: item.centroid[1],
      color: new Color(0x5eefa7),
      name: item.name,
    }))
    gData.forEach((data, index) => {
      if (data.name != this.focusDataName) {
        let R = GLOBE_RADIUS + 0.32
        let rippleCirle = new RippleCirle(this, {
          number: 3,
          radius: Math.random() * 3 + 1,
          frequency: Math.floor(Math.random() * 3) + 1,
          color: data.color,
        })
        rippleCirle.instance.userData = data
        rippleCirle.setParent(rippleGroup)
        rippleCirle.instance.traverse((obj) => {
          if (obj.name === "CircleLine") {
            obj.renderOrder = 110
          }
        })
        let p = latLongToVector3(data.lat, data.lng, R)
        rippleCirle.setPosition(new Vector3(p.x, p.y, p.z))
        var coordVec3 = new Vector3(p.x, p.y, p.z).normalize()
        var meshNormal = new Vector3(0, 0, 1)
        rippleCirle.instance.quaternion.setFromUnitVectors(meshNormal, coordVec3)
        let point = this.createPointLight(data, 4)
        let lightPollar = this.createLightPillar(4, data.color)
        rippleCirle.instance.add(lightPollar)
        rippleCirle.instance.add(point)
      }
    })
    return rippleGroup
  }
  createPointLight(data, size) {
    const texture = this.assets.getResource("pointLight")
    const geometry = new PlaneGeometry(size, size)
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      color: data.color,
      blending: AdditiveBlending,
    })
    const mesh = new Mesh(geometry, material)
    mesh.scale.set(0.5, 0.5, 0.5)
    mesh.renderOrder = 110
    return mesh
  }
  createLightPillar(size, color) {
    const group = new Group()
    const texture = this.assets.getResource("lightPillar")
    let rate = 41 / 200
    let height = size / rate
    const geometry = new PlaneGeometry(size, height)
    geometry.rotateX(Math.PI / 2)
    geometry.translate(0, 0, height / 2)
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
      color: color,
    })
    const mesh = new Mesh(geometry, material)
    mesh.renderOrder = 110
    const mesh2 = mesh.clone()
    mesh2.rotation.z = Math.PI / 2
    group.add(mesh, mesh2)
    return group
  }
  createFocus() {
    countryFlyLineData.map((item, index) => {
      if (item.name === this.focusDataName) {
        let focusObj = new Focus(this)
        let { x, y, z } = latLongToVector3(...item.centroid, GLOBE_RADIUS + 4.26)
        focusObj.position.set(x, y, z)
        focusObj.scale.set(15, 15, 15)
        this.rippleGroup.add(focusObj)
        this.focusObj = focusObj
        var coordVec3 = new Vector3(x, y, z).normalize()
        var meshNormal = new Vector3(0, 0, 1)
        focusObj.quaternion.setFromUnitVectors(meshNormal, coordVec3)
      }
    })
  }
  createGlobeRing(radius = 100, rotation = -Math.PI / 2) {
    let flyline = this.assets.getResource("flyline")
    flyline.wrapT = flyline.wrapS = RepeatWrapping
    flyline.repeat.set(1, 2)
    let geometry = new CircleLineGeometry(radius, 100)
    let allPoints = []
    let arcPositions = geometry.attributes.position.array
    for (let i = 0; i < arcPositions.length; i += 3) {
      let x = arcPositions[i]
      let y = arcPositions[i + 1]
      let z = arcPositions[i + 2]
      allPoints.push(new Vector3(x, y, z))
    }
    const material = new MeshBasicMaterial({
      color: new Color("#449378"),
      map: flyline,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      opacity: 0.2,
    })
    let curve = new CatmullRomCurve3(allPoints)
    let option = {
      segments: 100,
      radius: 4,
      radialSegments: 2,
    }
    const tubeGeometry = new TubeGeometry(curve, option.segments, option.radius, option.radialSegments, false)
    const mesh = new Mesh(tubeGeometry, material)
    mesh.rotation.x = rotation
    this.particleHaloGroup.add(mesh)
    mesh.curve = curve
    return mesh
  }
  createGPS(curve) {
    let group = new Group()
    group.rotation.x = -Math.PI / 2
    const gps = this.assets.getResource("gps")
    const gpsModel = gps.scene.getObjectByName("gps").clone()
    gpsModel.rotation.z = -Math.PI / 2
    gpsModel.scale.set(0.8, 0.8, 0.8)
    gpsModel.material = new MeshBasicMaterial({
      color: 0x5eefa7,
      wireframe: true,
      transparent: true,
      opacity: 0.5,
    })
    group.add(gpsModel)
    this.particleHaloGroup.add(group)
    var percent = 1.0
    this.time.on("tick", () => {
      var pos = curve.getPointAt(percent)
      gpsModel.position.copy(pos)
      percent += 0.0005
      if (percent > 1.0) percent = 0.0
    })
  }
  createStar() {
    const TAU = Math.PI * 2
    const params = {
      count: 200,
      size: 3.0,
      radius: 260,
      thickness: 0.1,
      color: "#bef9e5",
    }
    let geometry = new BufferGeometry()
    let positions = new Float32Array(params.count * 3)
    const dotBlur = this.assets.getResource("dotBlur")
    for (let i = 0; i < params.count; i++) {
      let distance = MathUtils.randFloat(0.9, 1.0) * params.radius
      let randomX = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 200
      let randomY = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 200
      let randomZ = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 200
      let angle = (i / params.count) * TAU
      let u = Math.cos(angle)
      let v = Math.sin(angle)
      positions[i * 3] = distance * u + randomX
      positions[i * 3 + 1] = params.thickness * v + randomY
      positions[i * 3 + 2] = distance * v + randomZ
    }
    let material = new PointsMaterial({
      map: dotBlur,
      size: params.size,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      color: new Color(params.color),
    })
    geometry.setAttribute("position", new BufferAttribute(positions, 3))
    let points = new Points(geometry, material)
    this.star1Tween = gsap.to(points.rotation, { y: 2 * Math.PI, repeat: -1, duration: 100, ease: "none" })
    this.particleHaloGroup.add(points)
  }
  createStar2() {
    const TAU = Math.PI * 2
    const params = {
      count: 300,
      size: 1.0,
      radius: 260,
      thickness: 0.1,
      color: "#449378",
    }
    let geometry = new BufferGeometry()
    let positions = new Float32Array(params.count * 3)
    const dotBlur = this.assets.getResource("dotBlur")
    for (let i = 0; i < params.count; i++) {
      let distance = MathUtils.randFloat(0.8, 1.2) * params.radius
      let randomX = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 100
      let randomY = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 100
      let randomZ = (Math.pow(MathUtils.randFloat(-3, 3), 3) * distance) / 100
      let angle = (i / params.count) * TAU
      let u = Math.cos(angle)
      let v = Math.sin(angle)
      positions[i * 3] = distance * u + randomX
      positions[i * 3 + 1] = params.thickness * v + randomY
      positions[i * 3 + 2] = distance * v + randomZ
    }
    let material = new PointsMaterial({
      map: dotBlur,
      size: params.size,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      color: new Color(params.color),
    })
    geometry.setAttribute("position", new BufferAttribute(positions, 3))
    let points = new Points(geometry, material)
    this.star2Tween = gsap.to(points.rotation, { y: 2 * Math.PI, repeat: -1, duration: 300, ease: "none" })
    this.particleHaloGroup.add(points)
  }
  update() {
    super.update()
    this.interactionManager && this.interactionManager.update()
    if (this.labelGroup && this.labelGroup.children.length) {
      this.updateLabel()
    }
  }
  updateLabel() {
    let camera = this.camera.instance
    normalMatrix.getNormalMatrix(camera.matrixWorldInverse)
    camera.getWorldPosition(cameraPosition)
    this.labelGroup.children.map((label) => {
      let localPosition = label.position.clone()
      tempV.copy(localPosition)
      tempV.applyMatrix4(this.globeScene.matrixWorld)
      tempV.applyMatrix3(normalMatrix)
      cameraToPoint.copy(localPosition)
      cameraToPoint.applyMatrix4(camera.matrixWorldInverse).normalize()
      const dot = tempV.dot(cameraToPoint)
      if (dot > -0.22) {
        label.scaleHide()
        return
      }
      label.show()
      tempV.copy(localPosition)
      tempV.project(camera)
    })
  }
  destroy() {
    super.destroy()
    this.interactionManager && this.interactionManager.dispose()
    this.chinaMap && this.chinaMap.destroy()
  }
}
