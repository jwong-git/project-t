// Contour-map background, the same look as the Project page. Decoration only.
function noise(seed) {
  const h = (x, y) => {
    let n = Math.imul((x * 374761393 + y * 668265263 + seed * 1442695041) | 0, 1274126177);
    n = Math.imul(n ^ (n >>> 15), 2246822519);
    return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
  };
  const s = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const v = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = s(x - i);
    const w = s(y - j);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - w) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * w;
  };
  return (x, y) => v(x / 330, y / 250) * 0.7 + v(x / 150 + 9, y / 130 + 4) * 0.3;
}

// `place` moves each point, for example onto a tilted floor.
export function drawContours(g, width, height, seed, color, step = 0.036, place = (x, y) => [x, y]) {
  const f = noise(seed);
  const c = 10;
  const nx = Math.ceil(width / c) + 1;
  const ny = Math.ceil(height / c) + 1;
  const z = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) z.push(f(i * c, j * c));
  const N = nx + 1;
  const paths = [new Path2D(), new Path2D()];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const [a, b, d, e] = [z[j * N + i], z[j * N + i + 1], z[(j + 1) * N + i + 1], z[(j + 1) * N + i]];
      const top = Math.max(a, b, d, e);
      for (let k = Math.ceil(Math.min(a, b, d, e) / step); k * step < top; k++) {
        const L = k * step;
        const q = [];
        if (a < L !== b < L) q.push([(i + (L - a) / (b - a)) * c, j * c]);
        if (b < L !== d < L) q.push([(i + 1) * c, (j + (L - b) / (d - b)) * c]);
        if (e < L !== d < L) q.push([(i + (L - e) / (d - e)) * c, (j + 1) * c]);
        if (a < L !== e < L) q.push([i * c, (j + (L - a) / (e - a)) * c]);
        for (let n = 0; n + 1 < q.length; n += 2) {
          paths[k % 5 ? 0 : 1].moveTo(...place(...q[n]));
          paths[k % 5 ? 0 : 1].lineTo(...place(...q[n + 1]));
        }
      }
    }
  }
  g.strokeStyle = color;
  g.lineWidth = 0.7;
  g.stroke(paths[0]);
  g.lineWidth = 1.5;
  g.stroke(paths[1]);
}
