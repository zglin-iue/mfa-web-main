<template>
  <div class="large-screen">
    <!-- 地球 -->
    <globeScene ref="globeScene"></globeScene>
    <!-- 地图 -->
    <mapScene ref="mapScene"></mapScene>
    <!-- 云层 -->
    <div class="clouds-wrap">
      <div class="clouds-item" v-for="item in 30" :key="item"></div>
    </div>
    <!-- 切换按钮 -->
    <div class="btn-group main-btn-group" :class="{ disabled: disabedClick }">
      <div class="btn" :class="{ active: sceneName === 'globe' && !disabedClick }" @click="backGlobe">中国</div>
      <div class="btn" :class="{ active: sceneName === 'map' && !disabedClick }" @click="toMap">广东</div>
    </div>
    <!-- loading动画 -->
    <div class="loading">
      <div class="loading-text">
        <span style="--index: 1">L</span>
        <span style="--index: 2">O</span>
        <span style="--index: 3">A</span>
        <span style="--index: 4">D</span>
        <span style="--index: 5">I</span>
        <span style="--index: 6">N</span>
        <span style="--index: 7">G</span>
      </div>
      <div class="loading-progress">
        <span class="value">{{ this.progress }}</span>
        <span class="unit">%</span>
      </div>
    </div>
  </div>
</template>
<script>
import globeScene from "./globe.vue"
import mapScene from "./map.vue"
import { Clouds } from "./clouds.js"
import { Assets } from "./assets.js"
import { sleep } from "@/utils"
import emitter from "@/utils/emitter"
import gsap from "gsap"
export default {
  components: {
    globeScene,
    mapScene,
  },
  data() {
    this.clouds = null
    this.assets = null
    return {
      sceneName: "globe",
      disabedClick: false,
      progress: 0,
    }
  },
  mounted() {
    this.clouds = new Clouds()
    this.initAssets(async () => {
      emitter.$emit("loadGlobe", this.assets)
      emitter.$emit("loadMap", this.assets)
      this.hideLoading()
    })
  },
  beforeUnmount() {
    this.assets = null
    this.clouds = null
  },
  methods: {
    initAssets(onLoadCallback) {
      this.assets = new Assets()
      // 资源加载进度
      let params = {
        progress: 0,
      }
      this.assets.instance.on("onProgress", (path, itemsLoaded, itemsTotal) => {
        let progress = Math.floor(itemsLoaded / itemsTotal) * 100

        gsap.to(params, {
          progress: progress,
          onUpdate: () => {
            this.progress = Math.floor(params.progress)
          },
        })
      })
      // 资源加载完成
      this.assets.instance.on("onLoad", () => {
        onLoadCallback && onLoadCallback()
      })
    },

    // 跳转到地图
    async toMap() {
      if (this.sceneName === "map" || this.disabedClick) return false
      this.disabedClick = true
      this.sceneName = "map"
      this.$refs["globeScene"].animateInOut()
      this.clouds.play()
      // 1.5s后，地图进场
      await sleep(1500)
      this.$refs["mapScene"].play()
      await sleep(4000)
      this.disabedClick = false
    },
    // 返回地球
    async backGlobe() {
      if (this.sceneName === "globe" || this.disabedClick) return false
      this.disabedClick = true
      this.sceneName = "globe"
      this.$refs["mapScene"].reverse()
      //云层倒退
      this.clouds.reverse()
      await sleep(2500)
      this.$refs["globeScene"].animateOutIn()
      await sleep(2000)
      this.disabedClick = false
    },
    // 隐藏loading
    hideLoading() {
      let tl = gsap.timeline()
      tl.to(".loading-text span", { y: "200%", opacity: 0, ease: "power4.inOut", duration: 2, stagger: 0.2 })
      tl.to(".loading-progress", { opacity: 0, ease: "power4.inOut", duration: 2 }, "<")
      tl.to(".loading", { opacity: 0, ease: "power4.inOut" }, "-=1")
    },
  },
}
</script>

<style lang="scss">
@import "~@/assets/style/home.scss";
.main-btn-group {
  display: flex;
  left: 50%;
  transform: translateX(-50%);
  bottom: 10px;
  z-index: 999;
  &.disabled {
    pointer-events: none;
  }
  .btn {
    margin-right: 10px;
  }
}
.loading {
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: #000;
  pointer-events: none;
  z-index: 9999;
  &-text {
    display: flex;
    justify-content: center;
    align-items: center;
    width: 100%;
    height: 100%;
    color: #fff;
    font-family: "D-DIN", Arial, sans-serif;
    letter-spacing: 10px;
    span {
      font-size: 2vw;
      animation: blurAni 1.5s calc(var(--index) / 5 * 1s) alternate infinite;
    }
  }
  &-progress {
    font-size: 2vw;
    color: #fff;
    font-family: "D-DIN", Arial, sans-serif;
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    transform-origin: center;
    margin-top: -3vw;
    .unit {
      padding-left: 10px;
      font-size: 1vw;
    }
  }
}
@keyframes blurAni {
  to {
    filter: blur(3px);
  }
}
</style>
