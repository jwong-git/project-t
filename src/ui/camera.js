// The tilted 2.5D camera: turns arena metres into screen pixels and back.
// A shot is { x, y: the arena point in the middle, tilt: radians away from looking straight down, distance: metres,
// focal: how large things are, atX, atY: the pixel of the middle point }.
const mix = (a, b, t) => a + (b - a) * t;

export class Camera {
  turned = false; // on upright phones the field stands on its short side, with the left end nearest

  set(shot) {
    this.shot = shot;
    this.sin = Math.sin(shot.tilt);
    this.cos = Math.cos(shot.tilt);
  }

  // How near a point is: larger is nearer. Things are drawn in this order.
  depth(x, y) {
    return this.turned ? -x : y;
  }

  // The pixel of an arena point, `height` metres above the floor, and `s`, how many pixels a metre is there.
  project(x, y, height = 0) {
    const { shot, sin, cos } = this;
    const across = this.turned ? y - shot.y : x - shot.x;
    const forward = this.turned ? shot.x - x : y - shot.y;
    const s = shot.focal / (shot.distance - forward * sin - height * cos);
    return { x: shot.atX + across * s, y: shot.atY + (forward * cos - height * sin) * s, s };
  }

  // The point on the floor under a pixel.
  unproject(px, py) {
    const { shot, sin, cos } = this;
    const v = (py - shot.atY) / shot.focal;
    const forward = (v * shot.distance) / (cos + v * sin);
    const across = ((px - shot.atX) * (shot.distance - forward * sin)) / shot.focal;
    return this.turned ? { x: shot.x - forward, y: shot.y + across } : { x: shot.x + across, y: shot.y + forward };
  }

  get #distance() {
    return this.turned ? 60 : 25;
  }

  // Close up: the arena point `spot` lands on the pixel `at`, where a metre is `scale` pixels.
  near(spot, at, scale) {
    const distance = this.#distance;
    return { x: spot.x, y: spot.y, tilt: this.turned ? 0.72 : 0.86, distance, focal: scale * distance, atX: at.x, atY: at.y };
  }

  // The whole arena inside the box `safe` (x, y, w, h in pixels). `tall`: room for figures standing at the far edge.
  // It looks down more steeply where that lets the field fill the height as well as the width.
  wide(world, safe, tall) {
    let best = null;
    for (let tilt = 0.9; tilt >= 0.5; tilt -= 0.02) {
      const shot = this.#fit(world, safe, tall, tilt);
      if (!best || shot.focal > best.focal * 0.995) best = shot;
      if (shot.fillsHeight) break;
    }
    return best;
  }

  #fit({ bounds: o, polygon }, safe, tall, tilt) {
    const shot = { x: o.x + o.w / 2, y: o.y + o.h / 2, tilt, distance: this.#distance, focal: 1, atX: 0, atY: 0 };
    const probe = new Camera();
    probe.turned = this.turned;
    probe.set(shot);
    // A little room around the edge, for a unit there and the HP bar below it.
    const out = (v, low, size) => v + (v < low + size / 2 ? -0.3 : 0.3);
    const spots = polygon.flatMap(([x, y]) => {
      const p = probe.project(out(x, o.x, o.w), out(y, o.y, o.h));
      return [{ x: p.x, y: p.y - tall * p.s }, { x: p.x, y: p.y + 0.4 * p.s }];
    });
    const range = (key) => [Math.min(...spots.map((p) => p[key])), Math.max(...spots.map((p) => p[key]))];
    const [left, right] = range('x');
    const [top, bottom] = range('y');
    const [byWidth, byHeight] = [safe.w / (right - left), safe.h / (bottom - top)];
    shot.focal = Math.min(byWidth, byHeight);
    shot.fillsHeight = byHeight <= byWidth;
    shot.atX = safe.x + safe.w / 2 - ((left + right) / 2) * shot.focal;
    shot.atY = safe.y + safe.h / 2 - ((top + bottom) / 2) * shot.focal;
    return shot;
  }
}

// The shot part of the way from one to another. The size grows evenly to the eye.
export function between(a, b, t) {
  const shot = { distance: b.distance, focal: a.focal * (b.focal / a.focal) ** t };
  for (const key of ['x', 'y', 'tilt', 'atX', 'atY']) shot[key] = mix(a[key], b[key], t);
  return shot;
}
