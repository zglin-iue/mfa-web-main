// The flat map keeps the longitude span fixed at [-1, 1]. Changing the
// aspect therefore only changes the latitude scale.
export const FLAT_MAP_ASPECT = 1.5;
export const FLAT_MAP_HALF_HEIGHT = 1 / FLAT_MAP_ASPECT;

export function latToFlatY(lat) {
  return (Number(lat) / 90) * FLAT_MAP_HALF_HEIGHT;
}