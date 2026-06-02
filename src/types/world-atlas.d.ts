declare module "world-atlas/countries-110m.json" {
  const content: {
    type: "Topology";
    objects: {
      countries: {
        type: "GeometryCollection";
        geometries: Array<{
          type: string;
          arcs: number[][];
          id: number;
          properties: { name: string };
        }>;
      };
    };
    arcs: number[][][];
    bbox: [number, number, number, number];
    transform: {
      scale: [number, number];
      translate: [number, number];
    };
  };
  export default content;
}
