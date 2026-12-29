// The tilted camera: every pixel must lead back to the spot that was drawn there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { createWorld } from '../src/engine/geometry.js';
import { between, Camera } from '../src/ui/camera.js';

const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} is not ${b}`);

for (const [index, { arena }] of data.battles.entries()) {
  for (const turned of [false, true]) {
    test(`battle ${index + 1}${turned ? ', upright on a phone' : ''}: spots and pixels match, far, close up and on the way`, () => {
      const world = createWorld(arena);
      const { bounds } = world;
      const camera = new Camera();
      camera.turned = turned;
      const safe = turned ? { x: 6, y: 80, w: 378, h: 380 } : { x: 18, y: 96, w: 1244, h: 500 };
      const wide = camera.wide(world, safe, 2.2);
      camera.set(wide);
      for (const [x, y] of world.polygon) {
        const p = camera.project(x, y);
        assert.ok(p.x >= safe.x && p.x <= safe.x + safe.w && p.y - 2.2 * p.s >= safe.y - 0.1 && p.y <= safe.y + safe.h, 'the arena and the figures in it fit');
      }
      const spot = { x: bounds.x + 5, y: bounds.y + 6 };
      const close = camera.near(spot, { x: 300, y: 250 }, 70);
      camera.set(close);
      const focus = camera.project(spot.x, spot.y);
      near(focus.x, 300, 'focus');
      near(focus.y, 250, 'focus');
      near(focus.s, 70, 'size');
      for (const shot of [wide, between(wide, close, 0.5), close]) {
        camera.set(shot);
        for (let x = bounds.x; x <= bounds.x + bounds.w; x += 1) {
          for (let y = bounds.y; y <= bounds.y + bounds.h; y += 1) {
            const p = camera.project(x, y);
            const back = camera.unproject(p.x, p.y);
            near(back.x, x, 'x');
            near(back.y, y, 'y');
          }
        }
      }
    });
  }
}
