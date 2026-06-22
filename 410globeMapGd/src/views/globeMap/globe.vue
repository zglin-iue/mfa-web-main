<template>
  <div class="globe">
    <div class="scene-viewport">
      <canvas id="canvasGlobe"></canvas>
    </div>
    <!-- 按钮组 -->
    <div class="btn-group globe-btn-group">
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
        <span class="btn-text">{{ item.label }}</span>
      </div>
    </div>
  </div>
</template>

<script>
import { World } from "./globe.js"
import emitter from "@/utils/emitter"
import gsap from "gsap"
import { sleep } from "@/utils/index.js"
import { deepClone } from "@/mini3d/index.js"

export default {
  data() {
    this.canvasGlobe = null
    this.initBtnList = [
      {
        name: "柱状图",
        label: "地球视图",
        hero: true,
        iconPaths: ["M3 3v18h18", "M18 17V9", "M13 17V5", "M8 17v-3"],
        checked: true,
      },
      {
        name: "飞线",
        label: "飞线",
        iconPaths: ["M3 7c4 0 5 10 9 10s5-10 9-10", "M5 7h.01", "M19 7h.01"],
        checked: true,
      },
      {
        name: "标签",
        label: "标签",
        iconPaths: ["M20.59 13.41 12 22l-9-9V4h9l8.59 8.59a2 2 0 0 1 0 2.82Z", "M7 8h.01"],
        checked: true,
      },
      {
        name: "陆运线",
        label: "陆运线",
        iconPaths: ["M10 17h4", "M4 17h2", "M18 17h2", "M6 17V7h12v10", "M8 7V5h8v2", "M7 20h.01", "M17 20h.01"],
        checked: true,
      },
      {
        name: "海航线",
        label: "海航线",
        iconPaths: ["M3 18h18", "M6 18l2-9h8l2 9", "M9 9V5h6v4", "M4 21c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1"],
        checked: true,
      },
      {
        name: "粒子光环",
        label: "粒子光环",
        iconPaths: ["M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M3 12c2.5-5.5 15.5-5.5 18 0", "M3 12c2.5 5.5 15.5 5.5 18 0"],
        checked: true,
      },
    ]

    return {
      // 按钮列表
      btnList: deepClone(this.initBtnList),
    }
  },
  mounted() {
    emitter.$on("loadGlobe", this.loadGlobe)
  },
  beforeUnmount() {
    this.canvasGlobe && this.canvasGlobe.destroy()
  },
  methods: {
    // 加载地球
    async loadGlobe(assets) {
      this.canvasGlobe = new World(document.getElementById("canvasGlobe"), assets)
      await sleep(3000)
      this.showBtn()
    },
    // 地球离开动画
    async animateInOut() {
      this.canvasGlobe && this.canvasGlobe.animateInOut()

      this.hideBtn()
    },
    // 地球返回动画
    animateOutIn() {
      this.canvasGlobe && this.canvasGlobe.animateOutIn()
      this.showBtn()
    },
    // 显示按钮
    showBtn() {
      gsap.to(".globe-btn-group .btn", {
        x: 0,
        stagger: 0.1,
      })
    },
    // 隐藏按钮
    async hideBtn() {
      gsap.to(".globe-btn-group .btn", {
        x: "-150%",
        stagger: 0.1,
      })
      await sleep(3000)
      // 还原状态
      this.btnList = deepClone(this.initBtnList)
      this.initBtnList.map((item) => {
        this.changeGroupVisible(item.name, item.checked)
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
        柱状图: "rippleGroup",
        飞线: "flyLineGroup",
        标签: "labelGroup",
        陆运线: "landLineGroup",
        海航线: "coastLineGroup",
        粒子光环: "particleHaloGroup",
      }
      if (this.canvasGlobe) {
        if (name === "标签") {
          this.canvasGlobe[actions[name]].children.map((label) => {
            label.visible = checked
          })
        }
        this.canvasGlobe[actions[name]].visible = checked
      }
    },
  },
}
</script>
<style lang="scss">
.globe {
  position: absolute;
  z-index: 2;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: url("~@/assets/earth/starsBg.jpg");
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
  .globe-btn-group.btn-group {
    z-index: 120;
    top: 16px;
    bottom: 16px;
    left: 8px;
    width: 78px;
    padding: 0;
    box-sizing: border-box;
    overflow: hidden;
    border: 1px solid rgba(33, 230, 199, 0.14);
    border-right-color: rgba(33, 230, 199, 0.18);
    border-radius: 18px;
    background:
      linear-gradient(180deg, rgba(3, 25, 26, 0.94), rgba(1, 12, 14, 0.96)),
      rgba(1, 14, 16, 0.92);
    box-shadow: 18px 0 42px rgba(0, 0, 0, 0.34), 0 0 22px rgba(33, 230, 199, 0.08);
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
      transform: translateX(-150%);
      transition: background 0.25s, color 0.25s, box-shadow 0.25s, opacity 0.25s;
      &:before {
        content: "";
        position: absolute;
        left: 0;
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
  .globe-label {
    &-content {
      padding: 5px 10px;
      border-top: 3px solid #17e5c3;
      color: #fff;
      background: rgba(0, 0, 0, 0.6);
      transition: 0.3s;
    }
    &.scale-hidden {
      .globe-label-content {
        transform: scale(0);
        opacity: 0;
      }
    }
  }
  .globe-dialog {
    position: relative;
    pointer-events: all;
    width: 246px;
    height: 262px;
    padding-left: 28px;
    padding-right: 28px;
    background: url("~@/assets/images/dialogBg.svg");
    transform: scale(0.7) translate(52%, 52%);
    transform-origin: center;
    &-title {
      height: 42px;
      padding-top: 10px;
      line-height: 42px;
      .zh {
        text-shadow: 0px 0px 10px rgba(61, 204, 73, 0.5), 0px 0px 10px rgba(61, 204, 73, 0.5);
        font-size: 16px;
        font-weight: 700;
        letter-spacing: 0px;
        color: rgba(80, 238, 170, 1);
        padding-right: 10px;
      }
      .en {
        font-size: 12px;
        font-weight: 400;
        color: rgba(143, 178, 149, 1);
      }
    }
    &-close {
      color: #fff;
      font-size: 12px;
      position: absolute;
      right: 28px;
      top: 24px;
      cursor: pointer;
    }
    .online {
      display: flex;
      height: 50px;
      padding-top: 10px;
      align-items: center;
      &-icon {
        width: 37px;
        height: 37px;
        background: url("~@/assets/images/onlineIcon.svg");
      }
      &-content {
        display: flex;
        flex-direction: column;
        padding-left: 10px;
        .zh {
          font-size: 14px;
          font-weight: 700;
          color: rgba(255, 255, 255, 1);
          padding-bottom: 3px;
        }
        .en {
          font-size: 12px;
          font-weight: 400;
          color: rgba(115, 128, 115, 1);
        }
      }
    }
    .event {
      &-item {
        display: flex;
        padding-top: 20px;
        align-items: center;
        &:before {
          content: "";
          display: block;
          width: 2px;
          height: 2px;
          background: rgba(212, 255, 204, 1);
          border: 1px solid rgba(255, 255, 255, 0.34);
          border-radius: 100%;
          box-shadow: 0px 0px 4px 1px rgba(0, 255, 106, 0.6);
        }
        .label {
          width: 70px;
          font-size: 12px;
          font-weight: 900;
          padding-left: 5px;
          color: rgba(208, 229, 207, 1);
        }
        .value {
          font-size: 12px;
          font-weight: 700;
          color: rgba(255, 255, 255, 1);
        }
      }
    }
  }
}
</style>
