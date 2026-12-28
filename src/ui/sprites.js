// Placeholder art, drawn in code: each unit seen from above, facing right, body radius = 1.
const TEAM = {
  hero: { ring: '#0fa89c', glow: '#35dccb', body: '#11736d', trim: '#7ff0e4', head: '#f1d9c3', hair: '#2b2320' },
  enemy: { ring: '#d8432a', glow: '#ff7a5c', body: '#96301f', trim: '#ffb39b', head: '#f0a58e', hair: '#3a120c' },
};
const HAIR = { sword: '#7a3b22', shield: '#3a3f46', spear: '#c9a24a', bow: '#e8e4dc' };
const STEEL = '#c8d2d6';
const WOOD = '#8a5a33';

const WEAPONS = {
  sword(g) {
    line(g, STEEL, 0.17, [[0.45, 0.62], [1.75, 0.42]]);
    line(g, WOOD, 0.16, [[0.62, 0.36], [0.68, 0.84]]);
  },
  shield(g) {
    g.fillStyle = '#0fa89c';
    g.strokeStyle = STEEL;
    g.lineWidth = 0.12;
    g.beginPath();
    g.ellipse(0.72, 0, 0.27, 0.86, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    dot(g, STEEL, 0.76, 0, 0.17);
  },
  spear(g) {
    line(g, WOOD, 0.13, [[-0.9, 0.62], [1.7, 0.5]]);
    shape(g, STEEL, [[1.6, 0.26], [2.2, 0.47], [1.62, 0.74]]);
  },
  bow(g) {
    g.strokeStyle = WOOD;
    g.lineWidth = 0.15;
    g.beginPath();
    g.arc(0.25, 0, 1.02, -0.95, 0.95);
    g.stroke();
    line(g, STEEL, 0.05, [[0.84, -0.83], [0.5, 0], [0.84, 0.83]]);
    line(g, STEEL, 0.08, [[0.45, 0], [1.6, 0]]);
  },
  claw(g) {
    for (const s of [-1, 1]) for (const k of [0.42, 0.62, 0.82]) line(g, '#ffd9c9', 0.09, [[0.55, s * k], [1.12, s * (k - 0.12)]]);
  },
  hammer(g) {
    line(g, WOOD, 0.16, [[-0.2, 0.75], [1.15, 0.5]]);
    shape(g, '#8d979c', [[0.95, 0.1], [1.45, 0.02], [1.55, 0.92], [1.05, 1.0]]);
  },
  gun(g) {
    line(g, '#8d979c', 0.3, [[0.3, 0.42], [1.05, 0.34]]);
    line(g, STEEL, 0.15, [[1, 0.34], [1.7, 0.28]]);
  },
  crown(g) {
    line(g, STEEL, 0.13, [[0.1, 0.86], [1.55, 0.6]]);
    shape(g, '#ff8c6b', [[1.15, 0.24], [1.75, 0.55], [1.2, 1.02], [1.4, 0.62]]);
  },
};

function line(g, color, width, points) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
  g.stroke();
}
function shape(g, color, points) {
  g.fillStyle = color;
  g.beginPath();
  points.forEach((p) => g.lineTo(...p));
  g.closePath();
  g.fill();
}
function dot(g, color, x, y, r) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

// `size` = body radius in pixels.
export function drawSprite(g, stats, x, y, size, facing = 0, { flash = 0, ring = true, fade = 1 } = {}) {
  const t = TEAM[stats.side];
  const boss = stats.icon === 'crown';
  g.save();
  g.globalAlpha *= fade;
  g.translate(x, y);
  g.scale(size, size);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (ring) {
    dot(g, 'rgba(10,16,20,.28)', 0.1, 0.16, 1.04);
    dot(g, stats.side === 'hero' ? '#e9f7f4' : '#f7e2da', 0, 0, 1);
    g.strokeStyle = t.ring;
    g.lineWidth = 0.13;
    g.beginPath();
    g.arc(0, 0, 0.94, 0, Math.PI * 2);
    g.stroke();
  }
  g.rotate(facing);
  if (boss) for (const a of [-2.5, -2, 2, 2.5]) shape(g, t.trim, [[Math.cos(a - 0.16) * 0.6, Math.sin(a - 0.16) * 0.6], [Math.cos(a) * 1.2, Math.sin(a) * 1.2], [Math.cos(a + 0.16) * 0.6, Math.sin(a + 0.16) * 0.6]]);
  // Shoulders, lit from the top left.
  g.fillStyle = t.body;
  g.beginPath();
  g.ellipse(-0.08, 0, 0.5, stats.icon === 'hammer' || boss ? 0.86 : 0.74, 0, 0, Math.PI * 2);
  g.fill();
  line(g, t.trim, 0.09, [[-0.34, -0.42], [-0.42, 0], [-0.34, 0.42]]);
  WEAPONS[stats.icon](g);
  dot(g, 'rgba(10,16,20,.35)', 0.02, 0.05, 0.35);
  dot(g, t.head, 0.06, 0, 0.31);
  g.fillStyle = HAIR[stats.icon] || t.hair;
  g.beginPath();
  g.arc(0.01, 0, 0.32, Math.PI * 0.38, Math.PI * 1.62);
  g.closePath();
  g.fill();
  if (boss) shape(g, '#f2b632', [[-0.3, -0.34], [0.1, -0.46], [0.02, -0.18], [0.34, 0], [0.02, 0.18], [0.1, 0.46], [-0.3, 0.34]]);
  if (flash > 0) {
    g.globalAlpha *= flash;
    dot(g, '#fff', 0, 0, 1.02);
  }
  g.restore();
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
  } else if (kind === 'buff') {
    line(g, dark, 0.24, [[-0.36, 0.02], [0, -0.36], [0.36, 0.02]]);
    line(g, dark, 0.24, [[-0.36, 0.42], [0, 0.04], [0.36, 0.42]]);
  } else {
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
