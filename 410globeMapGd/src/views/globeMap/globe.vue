<template>
  <div class="globe">
    <canvas id="canvasGlobe"></canvas>
    <!-- 按钮组 -->
    <div class="btn-group globe-btn-group">
      <div
        class="btn"
        :class="{ active: item.checked }"
        v-for="(item, index) in btnList"
        :key="index"
        @click="changeBtnChecked(item.name, index)"
      >
        {{ item.name }}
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
        checked: true,
      },
      {
        name: "飞线",
        checked: true,
      },
      {
        name: "标签",
        checked: true,
      },
      {
        name: "陆运线",
        checked: true,
      },
      {
        name: "海航线",
        checked: true,
      },
      {
        name: "粒子光环",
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
  .globe-btn-group {
    top: 50%;
    transform: translateY(-50%);
    left: 10px;
    .btn {
      transform: translateX(-150%);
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
