import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

function lonLatToVec3(lon, lat, radius) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = lon * Math.PI / 180;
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

function sampleColor(stops, density, target) {
  const value = Math.max(0, Math.min(1, density));
  if (stops.length === 0) return target.set('#ffffff');
  if (value <= stops[0].position) return target.copy(stops[0].color);

  for (let index = 0; index < stops.length - 1; index += 1) {
    const left = stops[index];
    const right = stops[index + 1];
    if (value <= right.position) {
      const span = right.position - left.position;
      const amount = span > 0 ? (value - left.position) / span : 0;
      return target.copy(left.color).lerp(right.color, amount);
    }
  }

  return target.copy(stops[stops.length - 1].color);
}

function aggregateCells(cells, maxBars, baseHalfWidth) {
  if (cells.length <= maxBars) {
    return { cells, halfWidth: baseHalfWidth, gridStep: 0 };
  }

  let gridStep = 0.05;
  let grouped = new Map();

  while (true) {
    grouped = new Map();

    for (const cell of cells) {
      const key = `${Math.floor(cell.lon / gridStep)}:${Math.floor(cell.lat / gridStep)}`;
      let group = grouped.get(key);
      if (!group) {
        group = { lonSum: 0, latSum: 0, populationSum: 0, count: 0 };
        grouped.set(key, group);
      }
      group.lonSum += cell.lon;
      group.latSum += cell.lat;
      group.populationSum += cell.population;
      group.count += 1;
    }

    if (grouped.size <= maxBars || gridStep >= 5) break;
    gridStep += 0.002;
  }

  const stepRadians = gridStep * Math.PI / 180;
  const halfWidth = Math.max(baseHalfWidth, stepRadians * 0.26);
  const aggregated = [...grouped.values()].map((group) => {
    const averagePopulation = group.populationSum / group.count;
    return {
      lon: group.lonSum / group.count,
      lat: group.latSum / group.count,
      population: averagePopulation,
      density: Math.min(1, Math.sqrt(Math.max(0, averagePopulation) / 50000))
    };
  });

  return { cells: aggregated, halfWidth, gridStep };
}

export function createChinaPopulationBars({
  cells,
  gradientStops,
  barHeightScale = 1,
  heightUniform = null,
  maxBars = 20000,
  radius,
  halfWidth,
  seamLon,
  seamLonAtLat = null,
  morphUniform,
  splitUniform,
  opacity
}) {
  const aggregated = aggregateCells(cells, maxBars, halfWidth);
  cells = aggregated.cells;
  halfWidth = aggregated.halfWidth;

  const positions = [];
  const flatPositions = [];
  const topOffsets = [];
  const flatTopOffsets = [];
  const colors = [];
  const indices = [];
  const densities = [];
  const populations = [];
  const populationVertices = [];

  const color = new THREE.Color();
  const radial = new THREE.Vector3();
  const east = new THREE.Vector3();
  const north = new THREE.Vector3();
  const barHeightUniform = heightUniform || { value: barHeightScale };
  const populationMinUniform = { value: 0 };
  const populationMaxUniform = { value: 1e9 };

  const corners = [
    [-halfWidth, -halfWidth],
    [halfWidth, -halfWidth],
    [halfWidth, halfWidth],
    [-halfWidth, halfWidth]
  ];

  for (const cell of cells) {
    // cell.population is the WorldPop 1 km cell population, i.e. people/km².
    // A square-root mapping keeps ordinary and very dense cells readable
    // without letting a handful of megacities flatten every other bar.
    const normalized = Math.min(
      1,
      Math.sqrt(Math.max(0, cell.population) / 50000)
    );
    const height = 0.0004 + normalized * 0.0295;
    const theta = cell.lon * Math.PI / 180;

    radial.copy(lonLatToVec3(cell.lon, cell.lat, 1)).normalize();
    east.set(-Math.sin(theta), 0, -Math.cos(theta)).normalize();
    north.crossVectors(radial, east).normalize();

    const baseX = radial.x * radius;
    const baseY = radial.y * radius;
    const baseZ = radial.z * radius;
    const seam = typeof seamLonAtLat === "function" ? seamLonAtLat(cell.lat) : seamLon;
    const flatX = lonToFlatX(cell.lon, seam);
    const flatY = latToFlatY(cell.lat);
    const flatBaseZ = 0.004;

    for (const [eastOffset, northOffset] of corners) {
      positions.push(
        baseX + east.x * eastOffset + north.x * northOffset,
        baseY + east.y * eastOffset + north.y * northOffset,
        baseZ + east.z * eastOffset + north.z * northOffset
      );
    }
    for (const [eastOffset, northOffset] of corners) {
      positions.push(
        baseX + east.x * eastOffset + north.x * northOffset,
        baseY + east.y * eastOffset + north.y * northOffset,
        baseZ + east.z * eastOffset + north.z * northOffset
      );
    }

    const zeroOffset = [0, 0, 0];
    for (let vertex = 0; vertex < 4; vertex += 1) {
      topOffsets.push(...zeroOffset);
      flatTopOffsets.push(...zeroOffset);
    }
    for (let vertex = 0; vertex < 4; vertex += 1) {
      topOffsets.push(radial.x * height, radial.y * height, radial.z * height);
      flatTopOffsets.push(0, 0, height);
    }

    for (const [xOffset, yOffset] of corners) {
      flatPositions.push(flatX + xOffset, flatY + yOffset, flatBaseZ);
    }
    for (const [xOffset, yOffset] of corners) {
      flatPositions.push(flatX + xOffset, flatY + yOffset, flatBaseZ);
    }

    sampleColor(gradientStops, cell.density, color);
    const baseShade = 0.5 + cell.density * 0.18;
    const topShade = 0.94 + cell.density * 0.06;

    for (let vertex = 0; vertex < 4; vertex += 1) {
      colors.push(
        color.r * baseShade,
        color.g * baseShade,
        color.b * baseShade
      );
    }
    for (let vertex = 0; vertex < 4; vertex += 1) {
      colors.push(
        color.r * topShade,
        color.g * topShade,
        color.b * topShade
      );
    }

    const base = densities.length * 8;
    indices.push(
      base + 0, base + 2, base + 1,
      base + 0, base + 3, base + 2,
      base + 4, base + 5, base + 6,
      base + 4, base + 6, base + 7,
      base + 0, base + 1, base + 5,
      base + 0, base + 5, base + 4,
      base + 1, base + 2, base + 6,
      base + 1, base + 6, base + 5,
      base + 2, base + 3, base + 7,
      base + 2, base + 7, base + 6,
      base + 3, base + 0, base + 4,
      base + 3, base + 4, base + 7
    );
    densities.push(cell.density);
    populations.push(cell.population);
    for (let vertex = 0; vertex < 8; vertex += 1) {
      populationVertices.push(cell.population);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aFlatPosition', new THREE.Float32BufferAttribute(flatPositions, 3));
  geometry.setAttribute('aTopOffset', new THREE.Float32BufferAttribute(topOffsets, 3));
  geometry.setAttribute('aFlatTopOffset', new THREE.Float32BufferAttribute(flatTopOffsets, 3));
  geometry.setAttribute('aPopulation', new THREE.Float32BufferAttribute(populationVertices, 1));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
    toneMapped: false
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = morphUniform;
    shader.uniforms.uSplit = splitUniform;
    shader.uniforms.uBarHeight = barHeightUniform;
    shader.uniforms.uPopulationMin = populationMinUniform;
    shader.uniforms.uPopulationMax = populationMaxUniform;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      uniform float uBarHeight;
      attribute vec3 aFlatPosition;
      attribute vec3 aTopOffset;
      attribute vec3 aFlatTopOffset;
      attribute float aPopulation;
      varying float vPopulation;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition;
      flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph);
      vec3 basePosition = mix(position, flatPosition, uMorph);
      vec3 topOffset = mix(aTopOffset, aFlatTopOffset, uMorph);
      transformed = basePosition + topOffset * uBarHeight;
      vPopulation = aPopulation;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uPopulationMin;
      uniform float uPopulationMax;
      varying float vPopulation;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      if (vPopulation < uPopulationMin || vPopulation > uPopulationMax) discard;`
    );
  };
  material.customProgramCacheKey = () => 'china-population-bars-v3';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.densities = densities;
  mesh.userData.populations = populations;
  mesh.userData.barHeightUniform = barHeightUniform;
  mesh.userData.populationRange = {
    min: populationMinUniform,
    max: populationMaxUniform
  };
  mesh.userData.barCount = cells.length;
  mesh.userData.gridStep = aggregated.gridStep;
  mesh.userData.barHalfWidth = halfWidth;
  return mesh;
}
