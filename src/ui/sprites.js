// Bubbles to pick up, drawn in code.
import { drawEffect } from './icons.js';

function line(g, color, width, points) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
  g.stroke();
}

function dot(g, color, x, y, r) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

const BUBBLES = { heal: ['#2fae66', '#d6f7e2'], buff: ['#e39a12', '#fff0cc'], mp: ['#2f7fe0', '#dcebff'] };

export function drawBubble(g, kind, x, y, r) {
  const [dark, light] = BUBBLES[kind];
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  dot(g, 'rgba(10,16,20,.2)', 0.12, 0.2, 1);
  dot(g, dark, 0, 0, 1);
  dot(g, light, 0, 0, 0.8);
  g.lineCap = 'round';
  if (kind === 'heal') {
    line(g, dark, 0.28, [[-0.4, 0], [0.4, 0]]);
    line(g, dark, 0.28, [[0, -0.4], [0, 0.4]]);
  } else if (kind === 'buff') drawEffect(g, 'buff', 0, -0.03, 1.15, dark);
  else {
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(0, -0.52);
    g.bezierCurveTo(0.55, 0.05, 0.4, 0.5, 0, 0.5);
    g.bezierCurveTo(-0.4, 0.5, -0.55, 0.05, 0, -0.52);
    g.fill();
  }
  dot(g, '#fff', -0.42, -0.46, 0.13);
  g.restore();
}
