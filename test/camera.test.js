// The tilted camera: every pixel must lead back to the spot that was drawn there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { createWorld } from '../src/engine/geometry.js';
import { Camera } from '../src/ui/camera.js';

const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} is not ${b}`);

for (const [index, { arena }] of data.battles.entries()) {
  test(`battle ${index + 1}: spots and pixels match, zoomed out and zoomed in`, () => {
    const world = createWorld(arena);
    const { bounds } = world;
    for (const [w, h] of [[852, 590], [390, 310], [1500, 800]]) {
      const camera = new Camera();
      camera.fit(world, w, h, 20, 2.2, 0.8);
      for (const [x, y] of world.polygon) {
        const p = camera.project(x, y);
        assert.ok(p.x >= 19.9 && p.x <= w - 19.9 && p.y - 2.2 * p.s >= 19.9 && p.y <= h - 19.9, 'the arena and the figures in it fit');
      }
      for (const zoom of [1, 2.2]) {
        camera.lookAt(zoom, { x: bounds.x + 5, y: bounds.y + 6 }, { x: w / 2, y: h / 2 });
        const focus = camera.project(bounds.x + 5, bounds.y + 6);
        near(focus.x, w / 2, 'focus');
        near(focus.y, h / 2, 'focus');
        for (let x = bounds.x; x <= bounds.x + bounds.w; x += 1) {
          for (let y = bounds.y; y <= bounds.y + bounds.h; y += 1) {
            const p = camera.project(x, y);
            const back = camera.unproject(p.x, p.y);
            near(back.x, x, 'x');
            near(back.y, y, 'y');
          }
        }
      }
    }
  });
}
