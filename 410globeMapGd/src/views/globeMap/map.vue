<template>
  <div class="map">
    <div class="scene-viewport">
      <canvas id="canvasMap"></canvas>
    </div>
    <video
      class="map-video map-video1"
      width="250"
      height="100"
      loop
      crossorigin="anonymous"
      playsinline
      style="display: none"
    >
      <source src="@/assets/texture/animate.mov" />
    </video>
    <video
      class="map-video map-video2"
      width="250"
      height="100"
      loop
      crossorigin="anonymous"
      playsinline
      style="display: none"
    >
      <source src="@/assets/texture/animate2.mov" />
    </video>
    <div class="btn-group map-btn-group">
      <div
        class="btn"
        :class="{ 'is-on': item.checked, hero: item.hero }"
        v-for="(item, index) in btnList"
        :key="index"
        @click="changeBtnChecked(item.name, index)"
      >
        <span class="rail-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path v-for="path in item.iconPaths" :key="path" :d="path"></path>
          </svg>
        </span>
        <span class="btn-text">{{ item.name }}</span>
      </div>
    </div>
  </div>
</template>

<script>
import { World } from "./map.js"
import emitter from "@/utils/emitter"
import gsap from "gsap"
import { deepClone } from "@/mini3d/index.js"
export default {
  data() {
    this.canvasMap = null
    this.initBtnList = [
      {
        name: "飞线",
        hero: true,
        iconPaths: ["M3 7c4 0 5 10 9 10s5-10 9-10", "M5 7h.01", "M19 7h.01"],
        checked: false,
      },
      {
        name: "散点图",
        iconPaths: ["M8 8h.01", "M16 8h.01", "M12 12h.01", "M7 16h.01", "M17 16h.01"],
        checked: false,
      },
      {
        name: "重点点位",
        iconPaths: ["M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11Z", "M12 10m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0"],
        checked: false,
      },
      {
        name: "粒子特效",
        iconPaths: ["M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M3 12c2.5-5.5 15.5-5.5 18 0", "M3 12c2.5 5.5 15.5 5.5 18 0"],
        checked: false,
      },
    ]
    return {
      // 按钮列表
      btnList: deepClone(this.initBtnList),
    }
  },
  mounted() {
    emitter.$on("loadMap", this.loadMap)
  },
  beforeUnmount() {
    this.canvasMap && this.canvasMap.destroy()
  },
  methods: {
    loadMap(assets) {
      this.canvasMap = new World(document.getElementById("canvasMap"), assets)
      this.canvasMap.config.hasUpdate = false
    },
    async play() {
      this.canvasMap.config.hasUpdate = true
      this.canvasMap.animateTl.timeScale(1) // 设置播放速度正常
      this.canvasMap.animateTl.play()
      this.showBtn()
    },
    async reverse() {
      await this.hideBtn()
      this.canvasMap.animateTl.timeScale(1.7) // 设置播放速度1.7倍速
      this.canvasMap.animateTl.reverse()
    },
    pause() {
      this.canvasMap.config.hasUpdate = false
    },
    // 显示按钮
    showBtn() {
      gsap.to(".map-btn-group .btn", {
        x: 0,
        stagger: 0.1,
      })
    },
    // 隐藏按钮
    async hideBtn() {
      // 还原状态
      this.btnList = deepClone(this.initBtnList)
      this.initBtnList.map((item) => {
        this.changeGroupVisible(item.name, item.checked)
      })
      gsap.to(".map-btn-group .btn", {
        x: "150%",
        stagger: 0.1,
      })
    },
    // 改变按钮状态
    changeBtnChecked(name, index) {
      let checked = !this.btnList[index].checked
      this.btnList[index].checked = checked
      this.changeGroupVisible(name, checked)
    },
    // 改变场景组的显示隐藏
    changeGroupVisible(name, checked) {
      let actions = {
        飞线: "flyLineGroup",
        散点图: "scatterGroup",
        重点点位: "InfoPointGroup",
        粒子特效: "particleGroup",
      }

      if (name === "粒子特效") {
        this.canvasMap.particles.enable = checked
      }
      if (name === "飞线") {
        this.canvasMap.flyLineFocusGroup.visible = checked
      }

      if (name === "重点点位") {
        this.canvasMap[actions[name]].visible = checked
        if (!checked) {
          clearInterval(this.canvasMap.infoPointLabelTime)
          this.canvasMap.infoLabelElement.map((label) => {
            label.visible = false
          })
        } else {
          this.canvasMap.createInfoPointLabelLoop()
        }
      }
      if (this.canvasMap) {
        this.canvasMap[actions[name]].visible = checked
      }
    },
  },
}
</script>
<style lang="scss">
.map {
  position: absolute;
  z-index: 1;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background-color: #000;
  .scene-viewport {
    position: absolute;
    left: var(--scene-inset-left, 0px);
    top: 0;
    right: 0;
    bottom: 0;
    overflow: hidden;
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  }
  .info-point {
    background: rgba(0, 0, 0, 0.5);
    color: #a3dcde;
    font-size: 14px;
    width: 170px;
    height: 106px;
    padding: 16px 12px 0;
    margin-bottom: 30px;
    will-change: transform;
    &-wrap {
      &:after,
      &:before {
        display: block;
        content: "";
        position: absolute;
        top: 0;
        width: 15px;
        height: 15px;
        border-top: 1px solid #4b87a6;
      }
      &:before {
        left: 0;
        border-left: 1px solid #4b87a6;
      }
      &:after {
        right: 0;
        border-right: 1px solid #4b87a6;
      }
      &-inner {
        &:after,
        &:before {
          display: block;
          content: "";
          position: absolute;
          bottom: 0;
          width: 15px;
          height: 15px;
          border-bottom: 1px solid #4b87a6;
        }
        &:before {
          left: 0;
          border-left: 1px solid #4b87a6;
        }
        &:after {
          right: 0;
          border-right: 1px solid #4b87a6;
        }
      }
    }
    &-line {
      position: absolute;
      top: 7px;
      right: 12px;
      display: flex;
      .line {
        width: 5px;
        height: 2px;
        margin-right: 5px;
        background: #17e5c3;
      }
    }
    &-content {
      .content-item {
        display: flex;
        height: 28px;
        line-height: 28px;
        background: rgba(35, 47, 58, 0.6);
        margin-bottom: 5px;
        .label {
          width: 60px;
          padding-left: 10px;
        }
        .value {
          color: #ffffff;
        }
      }
    }
  }
  .provinces-label {
    &-wrap {
      transform: translate(50%, 200%);
      opacity: 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0 18px;
      width: 200px;
      height: 53px;
      border-radius: 30px 30px 30px 0px;
      background: rgba(0, 0, 0, 0.4);
    }
    .number {
      color: #fff;
      font-size: 30px;
      font-weight: 700;

      .unit {
        color: #fff;
        font-size: 12px;
        font-weight: 400;
        opacity: 0.5;
        padding-left: 5px;
      }
    }
    .name {
      color: #fff;
      font-size: 16px;
      font-weight: 700;
      span {
        display: block;
      }
      .en {
        color: #fff;
        font-size: 10px;
        opacity: 0.5;
        font-weight: 700;
      }
    }
    .no {
      color: #7efbf6;
      text-shadow: 0 0 5px #7efbf6, 0 0 10px #7efbf6;
      font-size: 30px;
      font-weight: 700;
    }
    .yellow {
      .no {
        color: #fef99e !important;
        text-shadow: 0 0 5px #fef99e, 0 0 10px #fef99e !important;
      }
    }
  }
  .map-video {
    position: absolute;
    z-index: 9999;
    top: 0;
    left: 0;
  }

  .china-label {
    color: #fff;

    font-size: 12px;
    will-change: transform;
    .other-label {
      display: flex;
      align-items: center;
      padding: 5px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.6);
      will-change: transform;
    }

    &.blur {
      filter: blur(2px);
      opacity: 0.5;
    }
    .label-icon {
      display: block;
      width: 20px;
      height: 20px;
      margin: 0 10px 0 0;
    }
  }
  .map-label {
    padding: 5px;
    color: #fff;
    will-change: transform;
    font-size: 36px;
    font-weight: bold;
    letter-spacing: 4.5px;
    -webkit-box-reflect: below 0 -webkit-linear-gradient(transparent, transparent 20%, rgba(255, 255, 255, 0.3));
    .other-label {
      display: flex;
      flex-direction: column;
    }
    span {
      font-size: 46px;
      &:last-child {
        font-size: 12px;
        font-weight: normal;
        letter-spacing: 0px;
        color: #a7d5ef;
      }
    }
  }
  .decoration-label {
    &.reflect {
      -webkit-box-reflect: below 0 -webkit-linear-gradient(transparent, transparent 20%, rgba(255, 255, 255, 0.3));
    }
    padding-bottom: 10px;
    .label-icon {
      display: block;
      width: 40px;
      height: 40px;
    }
  }
  .other-label {
    transform: translateY(200%);
    opacity: 0;
    background: none;
    will-change: transform;
  }
  .map-btn-group.btn-group {
    z-index: 120;
    top: 16px;
    bottom: 16px;
    right: 8px;
    width: 78px;
    padding: 0;
    box-sizing: border-box;
    overflow: hidden;
    border: 1px solid rgba(33, 230, 199, 0.14);
    border-left-color: rgba(33, 230, 199, 0.18);
    border-radius: 18px;
    background:
      linear-gradient(180deg, rgba(3, 25, 26, 0.94), rgba(1, 12, 14, 0.96)),
      rgba(1, 14, 16, 0.92);
    box-shadow: -18px 0 42px rgba(0, 0, 0, 0.34), 0 0 22px rgba(33, 230, 199, 0.08);
    backdrop-filter: blur(20px);
    .btn {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100px;
      margin: 0;
      padding: 12px 8px 10px;
      box-sizing: border-box;
      border: 0;
      border-bottom: 1px solid rgba(91, 232, 224, 0.06);
      border-radius: 0;
      background: transparent;
      color: rgba(204, 214, 221, 0.76);
      font-size: 11px;
      font-weight: 700;
      line-height: 1.2;
      opacity: 1;
      transform: translateX(150%);
      transition: background 0.25s, color 0.25s, box-shadow 0.25s, opacity 0.25s;
      &:before {
        content: "";
        position: absolute;
        right: 0;
        top: 0;
        bottom: 0;
        width: 3px;
        background: transparent;
      }
      .rail-icon {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        margin-bottom: 10px;
        color: rgba(197, 206, 214, 0.82);
        svg {
          width: 28px;
          height: 28px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.7;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
      }
      .btn-text {
        display: block;
        max-width: 4.4em;
        text-align: center;
      }
      &.hero {
        background:
          linear-gradient(180deg, rgba(5, 48, 50, 0.92), rgba(4, 30, 31, 0.86)),
          rgba(7, 46, 49, 0.92);
        color: #28ead2;
        .rail-icon {
          color: #28ead2;
          filter: drop-shadow(0 0 10px rgba(40, 234, 210, 0.34));
        }
        &:before {
          background: #25e6cf;
          box-shadow: 0 0 14px rgba(37, 230, 207, 0.7);
        }
      }
      &.is-on:not(.hero) {
        color: rgba(225, 234, 239, 0.92);
        .rail-icon {
          color: rgba(226, 235, 240, 0.88);
        }
      }
      &:hover:not(.hero) {
        background: linear-gradient(180deg, rgba(8, 22, 23, 0.88), rgba(4, 16, 18, 0.92));
        color: #21f0d0;
        .rail-icon {
          color: #21f0d0;
          filter: drop-shadow(0 0 8px rgba(33, 230, 199, 0.32));
        }
      }
    }
  }
}
</style>
