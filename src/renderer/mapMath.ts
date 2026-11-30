// Map maths for the mini and full map: game coordinates → map units → pixels.
// Plain browser script (no imports), loaded before renderer.js. The guarded module.exports at the
// bottom lets the tests require it from Node; in the overlay it does nothing.

type MapCfg = import("../shared/types").MapConfig;

/** Game (x, z) → map units. Mirrors tarkov.dev's Leaflet CRS: rotate, then [a, b, c, d] transform. */
function project(cfg: MapCfg, x: number, z: number): [number, number] {
  const r = (cfg.coordinateRotation * Math.PI) / 180;
  const rx = x * Math.cos(r) - z * Math.sin(r);
  const ry = x * Math.sin(r) + z * Math.cos(r);
  const [a, b, c, d] = cfg.transform;
  return [a * rx + b, -c * ry + d];
}

/** The rectangle (in map units) the SVG is stretched over, like Leaflet's svgOverlay. */
function mapBox(cfg: MapCfg) {
  const [[x1, z1], [x2, z2]] = cfg.bounds;
  const nw = project(cfg, Math.min(x1, x2), Math.max(z1, z2));
  const se = project(cfg, Math.max(x1, x2), Math.min(z1, z2));
  return { minX: Math.min(nw[0], se[0]), minY: Math.min(nw[1], se[1]), w: Math.abs(se[0] - nw[0]), h: Math.abs(se[1] - nw[1]) };
}

/** Arrow rotation in CSS degrees, same correction tarkov.dev applies for 90°/270° maps. */
function arrowDeg(cfg: MapCfg, yaw: number): number {
  let add = cfg.coordinateRotation;
  if (add === 90 || add === 270) add += 180;
  return yaw + add;
}

/**
 * Where to put a layer of size lw×lh inside a W×H viewport so the layer point (cx, cy) (pixels) is
 * centred, without showing empty space past the map's edges.
 */
function panOffset(W: number, H: number, lw: number, lh: number, cx: number, cy: number): [number, number] {
  const tx = Math.min(0, Math.max(W - lw, W / 2 - cx));
  const ty = Math.min(0, Math.max(H - lh, H / 2 - cy));
  return [tx, ty];
}

/**
 * Wheel zoom around the cursor: the map point under (mx, my) stays under it. `view` is the current
 * full-map geometry (k0 = pixels per map unit at 1×). Returns the new zoom and centre (map units).
 */
function zoomAround(
  view: { tx: number; ty: number; k0: number; zoom: number; W: number; H: number; minX: number; minY: number },
  mx: number,
  my: number,
  zoomIn: boolean,
): { zoom: number; center: [number, number] } {
  const k = view.k0 * view.zoom;
  const px = view.minX + (mx - view.tx) / k;
  const py = view.minY + (my - view.ty) / k;
  const zoom = Math.min(6, Math.max(1, view.zoom * (zoomIn ? 1.25 : 0.8)));
  const k2 = view.k0 * zoom;
  return { zoom, center: [px + (view.W / 2 - mx) / k2, py + (view.H / 2 - my) / k2] };
}

if (typeof module !== "undefined") module.exports = { project, mapBox, arrowDeg, panOffset, zoomAround };
