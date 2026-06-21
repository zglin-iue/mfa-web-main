import { Resource } from "@/mini3d"
import { FileLoader } from "three"

import earthAtoms from "@/assets/earth/earth_atmos_2048_3.jpg"
import earthNight from "@/assets/earth/earth_night2.jpg"
import earthAtomsLine from "@/assets/earth/earth_atmos_line.jpg"
import earthClouds from "@/assets/earth/earth_clouds_1024.png"
import chinaGlow from "@/assets/earth/china-glow2.png"
import chinaGlowShadow from "@/assets/earth/china-glow2-shadow.png"
import highLight from "@/assets/earth/高光2.jpg"
import flyline from "@/assets/earth/flyline2.png"
import pathLine from "@/assets/earth/pathLine4.png"
import pathLine3 from "@/assets/earth/pathLine3.png"
import pathLine2 from "@/assets/earth/pathLine.png"
import gridBlack from "@/assets/earth/gridBlack.png"
import globeHuiguang from "@/assets/earth/light.png"
import lightPillar from "@/assets/texture/光柱.png"
import pointLight from "@/assets/earth/point.png"
import dotBlur from "@/assets/texture/dot_blur.png"
import haiyunIcon from "@/assets/earth/haiyun_icon.png"
import luyunIcon from "@/assets/earth/luyun_icon.png"
import watermark from "@/assets/szxs_logo.png"
import gps from "@/assets/model/gps.glb"

// 焦点贴图
import focusArrowsTexture from "@/assets/texture/focus/focus_arrows.png"
import focusBarTexture from "@/assets/texture/focus/focus_bar.png"
import focusBgTexture from "@/assets/texture/focus/focus_bg.png"
import focusMidQuanTexture from "@/assets/texture/focus/focus_mid_quan.png"
import focusMoveBgTexture from "@/assets/texture/focus/focus_move_bg.png"

import side from "@/assets/texture/side.png"
import ocean from "@/assets/texture/ocean-bg.png"
import rotationBorder1 from "@/assets/texture/rotationBorder1.png"
import rotationBorder2 from "@/assets/texture/rotationBorder2.png"
import chinaBlurLine from "@/assets/texture/chinaBlurLine.png"
import guangquan1 from "@/assets/texture/guangquan01.png"
import guangquan2 from "@/assets/texture/guangquan02.png"
import huiguang from "@/assets/texture/huiguang.png"
import arrow from "@/assets/texture/arrow.png"
import point from "@/assets/texture/point1.png"
import flyLineFocus from "@/assets/texture/guangquan01.png"
import mapFlyline from "@/assets/texture/flyLine2.png"
export class Assets {
  constructor() {
    this.init()
  }
  init() {
    this.instance = new Resource()
    // 添加Fileloader
    this.instance.addLoader(FileLoader, "FileLoader")

    // 资源加载
    let base_url = import.meta.env.BASE_URL
    let assets = [
      { type: "Texture", name: "watermark", path: watermark },
      { type: "Texture", name: "earthAtoms", path: earthAtoms },
      { type: "Texture", name: "earthNight", path: earthNight },
      { type: "Texture", name: "earthAtomsLine", path: earthAtomsLine },
      { type: "Texture", name: "earthClouds", path: earthClouds },
      { type: "Texture", name: "highLight", path: highLight },
      { type: "Texture", name: "globeHuiguang", path: globeHuiguang },
      { type: "Texture", name: "lightPillar", path: lightPillar },
      { type: "Texture", name: "chinaGlow", path: chinaGlow },
      { type: "Texture", name: "chinaGlowShadow", path: chinaGlowShadow },
      { type: "Texture", name: "flyline", path: flyline },
      { type: "Texture", name: "pathLine", path: pathLine },
      { type: "Texture", name: "pathLine2", path: pathLine2 },
      { type: "Texture", name: "pathLine3", path: pathLine3 },
      { type: "Texture", name: "gridBlack", path: gridBlack },
      { type: "Texture", name: "pointLight", path: pointLight },
      { type: "Texture", name: "dotBlur", path: dotBlur },
      { type: "Texture", name: "haiyunIcon", path: haiyunIcon },
      { type: "Texture", name: "luyunIcon", path: luyunIcon },
      { type: "GLTF", name: "gps", path: gps },
      {
        type: "File",
        name: "chinaStorke",
        path: base_url + "assets/json/中华人民共和国-轮廓-地球.json",
      },

      {
        type: "File",
        name: "china",
        path: base_url + "assets/json/中华人民共和国.json",
      },
      {
        type: "File",
        name: "haianxian",
        path: base_url + "assets/json/海岸线.json",
      },
      {
        type: "File",
        name: "ludixian1",
        path: base_url + "assets/json/陆地线1.json",
      },
      {
        type: "File",
        name: "ludixian2",
        path: base_url + "assets/json/陆地线2.json",
      },
      {
        type: "File",
        name: "mapJson",
        path: base_url + "assets/json/广东省.json",
      },

      { type: "Texture", name: "huiguang", path: huiguang },
      { type: "Texture", name: "rotationBorder1", path: rotationBorder1 },
      { type: "Texture", name: "rotationBorder2", path: rotationBorder2 },
      { type: "Texture", name: "guangquan1", path: guangquan1 },
      { type: "Texture", name: "guangquan2", path: guangquan2 },
      { type: "Texture", name: "chinaBlurLine", path: chinaBlurLine },
      { type: "Texture", name: "ocean", path: ocean },
      { type: "Texture", name: "side", path: side },
      { type: "Texture", name: "flyLineFocus", path: flyLineFocus },
      { type: "Texture", name: "mapFlyline", path: mapFlyline },
      { type: "Texture", name: "arrow", path: arrow },
      { type: "Texture", name: "point", path: point },

      { type: "Texture", name: "focusArrows", path: focusArrowsTexture },
      { type: "Texture", name: "focusBar", path: focusBarTexture },
      { type: "Texture", name: "focusBg", path: focusBgTexture },
      { type: "Texture", name: "focusMidQuan", path: focusMidQuanTexture },
      { type: "Texture", name: "focusMoveBg", path: focusMoveBgTexture },
    ]
    // 资源加载
    this.instance.loadAll(assets)
  }
}
