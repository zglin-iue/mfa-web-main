import gsap from "gsap"
/**
 * 云层移动
 */
export class Clouds {
  constructor() {
    this.init()
  }
  init() {
    this.cloudsWrap = document.querySelector(".clouds-wrap")
    this.tl = gsap.timeline()
    this.tl.pause()
    let cloudsItems = gsap.utils.toArray(".clouds-item")
    let width = window.innerWidth
    let height = window.innerHeight
    // 设置随机位置，翻转，透明度
    cloudsItems.forEach((cloud, index) => {
      let x = Math.random() * width - (width / 2) * index * 0.4
      let y = Math.random() * height - height / 2
      gsap.set(cloud, {
        x: x,
        y: y,
        scaleX: index % 2 == 0 ? -1 : 1,
        translateY: -(index + 1) * 1000 + "px",
        opacity: 0,
      })
    })
    this.tl.to(cloudsItems, {
      x: 3000,
      translateY: 0,
      opacity: 1,
      duration: 4,
    })
  }
  play() {
    this.tl.play()
  }
  reverse() {
    this.tl.reverse()
  }
  destroy() {}
}
