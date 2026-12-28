// The tilted 2.5D camera: turns arena metres into screen pixels and back.
const PITCH = 0.86; // radians away from looking straight down
const DISTANCE = 25; // metres from the middle of the arena
const SIN = Math.sin(PITCH);
const COS = Math.cos(PITCH);

export class Camera {
  // Zoom and pan on top of the fitted picture.
  zoom = 1;
  panX = 0;
  panY = 0;

  // Shows the whole arena in a box of w x h pixels. `tall`: how high figures stand, `deep`: the arena's thick edge.
  fit({ polygon, bounds }, w, h, pad, tall, deep) {
    this.middle = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
    this.focal = 1;
    this.originX = this.originY = 0;
    this.lookAt(1);
    const spots = polygon.flatMap(([x, y]) => {
      const floor = this.project(x, y);
      return [{ x: floor.x, y: floor.y - tall * floor.s }, floor, this.project(x, y, -deep)];
    });
    const range = (key) => [Math.min(...spots.map((p) => p[key])), Math.max(...spots.map((p) => p[key]))];
    const [left, right] = range('x');
    const [top, bottom] = range('y');
    this.focal = Math.min((w - pad * 2) / (right - left), (h - pad * 2) / (bottom - top));
    this.originX = (w - (left + right) * this.focal) / 2;
    this.originY = (h - (top + bottom) * this.focal) / 2;
  }

  // Zooms so that the arena point `spot` lands on the pixel `at`. With no spot: back to the whole arena.
  lookAt(zoom, spot, at) {
    this.zoom = 1;
    this.panX = this.panY = 0;
    if (!spot) return;
    const p = this.project(spot.x, spot.y);
    this.zoom = zoom;
    this.panX = at.x - p.x * zoom;
    this.panY = at.y - p.y * zoom;
  }

  // The pixel of an arena point, `height` metres above the floor, and `s`, how many pixels a metre is there.
  project(x, y, height = 0) {
    const forward = y - this.middle.y;
    const s = this.focal / (DISTANCE - forward * SIN - height * COS);
    return {
      x: (this.originX + (x - this.middle.x) * s) * this.zoom + this.panX,
      y: (this.originY + (forward * COS - height * SIN) * s) * this.zoom + this.panY,
      s: s * this.zoom,
    };
  }

  // The point on the floor under a pixel.
  unproject(px, py) {
    const u = ((px - this.panX) / this.zoom - this.originX) / this.focal;
    const v = ((py - this.panY) / this.zoom - this.originY) / this.focal;
    const forward = (v * DISTANCE) / (COS + v * SIN);
    return { x: this.middle.x + u * (DISTANCE - forward * SIN), y: this.middle.y + forward };
  }
}
