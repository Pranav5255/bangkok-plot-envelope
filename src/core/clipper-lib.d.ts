// Minimal typings for the parts of clipper-lib (Angus Johnson's Clipper 6.4.2, Boost licence) that src/core uses.
declare module "clipper-lib" {
  export interface IntPoint { X: number; Y: number }
  export type Path = IntPoint[];
  export type Paths = Path[];
  interface ClipperLibNS {
    Clipper: {
      new (initOptions?: number): {
        AddPaths(paths: Paths, polyType: number, closed: boolean): boolean;
        Execute(clipType: number, solution: Paths, subjFillType: number, clipFillType: number): boolean;
      };
      Area(path: Path): number;
    };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number; ctXor: number };
    PolyType: { ptSubject: number; ptClip: number };
    PolyFillType: { pftEvenOdd: number; pftNonZero: number; pftPositive: number; pftNegative: number };
  }
  const ClipperLib: ClipperLibNS;
  export default ClipperLib;
}
