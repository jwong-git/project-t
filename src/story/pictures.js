// Stand-in pictures for the story, drawn in code until the finished ones lie in src/story/pictures/. The room, the shelf and the
// first four panels are by the Designer (design/v0.4.0).
import { drawFigure, faceOf } from '../ui/figures.js';

const INK = '#2a190b';
const pieces = {};
function piece(icon) {
  if (pieces[icon]) return pieces[icon];
  const c = document.createElement('canvas'); c.width = 480; c.height = 400;
  drawFigure(c.getContext('2d'), icon, 240, 352, 160, { density: 1 });
  return (pieces[icon] = c.toDataURL());
}
// A piece with its feet at x, y; one figure unit is s pixels.
const pieceAt = (icon, x, y, s, more = '') => `<image href="${piece(icon)}" x="${x - 1.5 * s}" y="${y - 2.2 * s}" width="${3 * s}" height="${2.5 * s}" ${more}/>`;
const skull = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" stroke-linejoin="round"><path d="M-30-14C-34-52 34-52 30-14C30-4 20-4 18 4V14H-18V4C-20-4-30-4-30-14Z" fill="#fffdf6" stroke="#fffdf6" stroke-width="13"/><path d="M-30-14C-34-52 34-52 30-14C30-4 20-4 18 4V14H-18V4C-20-4-30-4-30-14Z" fill="#f3ead6" stroke="${INK}" stroke-width="5"/><path d="M0-42C24-42 32-30 30-14C30-4 20-4 18 4V14H0Z" fill="#33210f" opacity=".13"/><path d="M-20-20h13v13h-13zM7-20h13v13h-13zM-3 0L0-6L3 0Z" fill="${INK}"/><path d="M-7 6V13M0 6V13M7 6V13" stroke="${INK}" stroke-width="2.5"/><path d="M0 22L-18 14V31ZM0 22L18 14V31Z" fill="#b83a26" stroke="${INK}" stroke-width="4"/></g>`;
const die = (x, y, s, r, n) => { const p = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] }[n]; return `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><rect x="-10" y="-10" width="20" height="20" rx="4" fill="#fffaf0" stroke="${INK}" stroke-width="2"/>${p.map(([a, b]) => `<circle cx="${a * 5}" cy="${b * 5}" r="2" fill="${INK}"/>`).join('')}</g>`; };
const box = (x, y, open) => `<g transform="translate(${x} ${y})" stroke="${INK}" stroke-width="4" stroke-linejoin="round">
  <ellipse cx="6" cy="6" rx="128" ry="17" fill="#1c0f05" opacity=".35" stroke="none"/>
  <path d="M-110-64L-84-98H84L110-64V0H-110Z" fill="#5b2c4a"/><path d="M-110-64H110V0H-110Z" fill="#7b3a5e"/><path d="M0-64H110V0H0Z" fill="#33210f" opacity=".2" stroke="none"/>
  ${open ? `<path d="M-98-68L-76-92H76L98-68Z" fill="#1d0f1c"/><path d="M-76-82L-118-150H118L76-82Z" fill="#ffd257" opacity=".22" stroke="none"/>` : `<path d="M-110-64L-84-98H84L110-64Z" fill="#96507a"/><path d="M0-98H84L110-64H0Z" fill="#33210f" opacity=".16" stroke="none"/>`}
  <path d="M-96-50H96V-12H-96Z" fill="none" stroke="#e0b252" stroke-width="3"/><path d="M0-48L20-31L0-14L-20-31Z" fill="#e0b252"/><circle cx="0" cy="-31" r="5" fill="${INK}" stroke="none"/></g>
  ${open ? `<g transform="translate(${x + 158} ${y - 2}) rotate(-14)" stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M-14-96L12-104L24 0L-4 4Z" fill="#96507a"/></g>` : ''}`;
const cup = (x, y, c) => `<g transform="translate(${x} ${y})" stroke="${INK}" stroke-width="3.5"><path d="M16-22C30-24 30-6 15-7" fill="none"/><path d="M-17-28L-13 0Q0 6 13 0L17-28Z" fill="${c}"/><path d="M0-28H17L13 0Q8 3 0 3Z" fill="#33210f" opacity=".18" stroke="none"/><ellipse cx="0" cy="-28" rx="17" ry="5" fill="#4a2a17"/></g>`;
const CUPS = [[640, 548, '#f0644a'], [718, 598, '#35b8a6'], [1010, 602, '#f2c037'], [1088, 550, '#5a9bf0'], [716, 532, '#e9e2d3'], [846, 622, '#a98be8']];
const book = (x, y) => `<g transform="translate(${x} ${y})" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"><path d="M-62 14L-46-22Q-20-32 0-20Q22-32 48-22L64 14Q28 2 0 16Q-28 2-62 14Z" fill="#7b2f22"/><path d="M-54 8L-41-24Q-18-32 0-20V10Q-24-2-54 8Z" fill="#fbf3df"/><path d="M56 8L43-24Q20-32 0-20V10Q26-2 56 8Z" fill="#efe2c4"/><path d="M-36-16L-10-15M-39-8L-9-7M12-15L38-16M11-7L41-8" stroke-width="2.5" opacity=".6"/></g>`;
const shelfThings = `<g stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M936 206H1096V220H936ZM936 306H1096V320H936Z" fill="#8a5a33"/>
  <path d="M958 206Q938 170 962 156V142H986V156Q1010 170 990 206Z" fill="#4f8fb8"/><path d="M948 182H1000" stroke="#e9dcbd"/>
  <path d="M1026 206V150Q1050 130 1076 150V206Q1051 218 1026 206Z" fill="#c98a3c"/><path d="M1036 170H1046M1056 170H1066M1040 190H1062" stroke-width="5"/>
  <path d="M952 306V276H988V306ZM958 276V262H982V276Z" fill="#b8c4b4"/><path d="M1010 306L1030 256L1050 306Z" fill="#d6b04f"/><path d="M1062 306V270H1088V306Z" fill="#96507a"/><path d="M1062 284H1088" /></g>`;
const contour = 'fill="none" stroke="#a99370" stroke-width="3"';
// state: new, lost1, lost2, lost3, home, good
function room(state = 'new', { cups = state === 'good' ? 6 : 5, noBox = false } = {}) {
  const day = state === 'good', lost = +(state.match(/lost(\d)/)?.[1] ?? 0);
  const wall = day ? '#4f9382' : '#234f48', wall2 = day ? '#478776' : '#1e4640', gold = '#c9a24a';
  const px = (u, v) => 640 + (u - 640) * (1 + v * 1.15), py = (v) => 470 + 290 * v; // the floor, seen from above
  const rows = [0, .1, .23, .39, .58, .8, 1.06], cols = Array.from({ length: 21 }, (_, i) => -160 + i * 80);
  let floor = '';
  if (lost) rows.slice(0, -1).forEach((v, r) => cols.slice(0, -1).forEach((u, c) => { floor += `<path d="M${px(u, v)} ${py(v)}L${px(u + 80, v)} ${py(v)}L${px(u + 80, rows[r + 1])} ${py(rows[r + 1])}L${px(u, rows[r + 1])} ${py(rows[r + 1])}Z" fill="${(r + c) % 2 ? '#cbb994' : '#2a6157'}" stroke="${INK}" stroke-width="2"/>`; }));
  else for (const [i, v] of rows.slice(0, -1).entries()) floor += `<path d="M0 ${py(v)}H1280" stroke="#33210f" stroke-opacity=".35" stroke-width="3"/><path d="M${200 + ((i * 370) % 900)} ${py(v)}V${py(rows[i + 1])}" stroke="#33210f" stroke-opacity=".3" stroke-width="3"/>`;
  // The big window: the city at night or by day, or the giant board.
  const towers = [[330, 236, 46], [382, 196, 40], [430, 252, 54], [492, 170, 44], [544, 226, 52], [604, 256, 40], [650, 188, 46], [704, 240, 40], [752, 210, 54]];
  const city = (tone, lit) => towers.map(([x, y, w], i) => `<path d="M${x} ${y}h${w}V322h${-w}Z" fill="${tone}"/>${lit ? [0, 1, 2, 3, 4, 5].filter((k) => (i * 5 + k * 3) % 4 < 2 && y + k * 13 < 292).map((k) => `<path d="M${x + 9 + (k % 2) * 16} ${y + 12 + k * 13}h9v7h-9z" fill="#ffd257"/>`).join('') : ''}`).join('');
  const view = lost >= 3
    ? `<path d="M330 90H806V322H330Z" fill="#e8b98a"/><path d="M330 192H806V322H330Z" fill="#c1af95"/><path d="M330 186H806V198H330Z" fill="#1f4a42"/><path ${contour} d="M330 268Q450 220 570 254T806 236M330 304Q480 264 640 296T806 284"/>${pieceAt('crown', 690, 290, 56)}${pieceAt('claw', 450, 246, 28)}${pieceAt('claw', 520, 236, 24)}`
    : day ? `<path d="M330 90H806V322H330Z" fill="#9fd8ee"/><circle cx="744" cy="134" r="24" fill="#fff0b0"/><path d="M400 150q16-24 38-8q22-14 32 8zM590 130q12-18 28-6q16-10 24 6z" fill="#fff"/>${city('#7fb3c4')}`
      : `<path d="M330 90H806V322H330Z" fill="#16264a"/><circle cx="742" cy="140" r="25" fill="#ffeeb8"/><circle cx="731" cy="134" r="22" fill="#16264a"/><g fill="#fff"><circle cx="370" cy="130" r="2.5"/><circle cx="460" cy="144" r="2"/><circle cx="570" cy="122" r="2.5"/><circle cx="626" cy="150" r="2"/><circle cx="690" cy="116" r="2"/></g>${city('#0d1830', true)}`;
  // The gaming corner: desk, two screens, a glowing PC and the chair.
  const gaming = `<g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M44 520V384H62V520ZM300 520V384H318V520Z" fill="#23262e"/><path d="M30 366H332V386H30Z" fill="#3b3f4c"/>
    <path d="M60 262H176V338H60ZM184 262H284V338H184Z" fill="#23262e"/><path d="M68 270H168V330H68Z" fill="${day ? '#7fd3c6' : '#9a78e8'}" stroke="none"/><path d="M192 270H276V330H192Z" fill="${day ? '#9fd8ee' : '#35d8c3'}" stroke="none"/><path d="M110 338V366M234 338V366" stroke-width="9"/>
    <path d="M254 402H314V506H254Z" fill="#23262e"/><circle cx="284" cy="432" r="14" fill="#35d8c3"/><circle cx="284" cy="474" r="14" fill="#f0644a"/>
    <path d="M118 318Q118 300 136 300H192Q210 300 210 318L206 438H122Z" fill="#23262e"/><path d="M134 314H194V356Q164 368 134 356Z" fill="#f0644a"/><path d="M152 366H176V430H152Z" fill="#f0644a" stroke="none"/><path d="M106 436H222V462H106Z" fill="#23262e"/><path d="M164 462V506M164 500L112 524M164 500L216 524M164 500V530" fill="none" stroke-width="10"/></g>`;
  const clock = lost >= 2 ? [[0, -29, 6], [29, 0, 3], [0, 29, 2], [-29, 0, 5]].map(([x, y, n]) => die(880 + x, 146 + y, .92, x + y, n)).join('')
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => `<path d="M880 ${h % 3 ? 112 : 110}V${h % 3 ? 117 : 121}" transform="rotate(${h * 30} 880 146)" stroke="${INK}" stroke-width="4"/>`).join('');
  const lights = Array.from({ length: 17 }, (_, i) => { const x = i * 80 + 10, y = 34 + 22 * Math.sin(((i % 4) / 4) * Math.PI); return [x, y, ['#ffd257', '#f0644a', '#35d8c3', '#9a78e8'][i % 4]]; });
  return `<rect width="1280" height="480" fill="${wall}"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 80}" width="40" height="480" fill="${wall2}"/>`).join('')}
  <path d="M0 74H1280" stroke="${gold}" stroke-width="4"/><path d="M0 446H1280V472H0Z" fill="#5b351d" stroke="${INK}" stroke-width="4"/>
  <rect y="470" width="1280" height="290" fill="#8a5632"/>${floor}
  ${day ? '' : `<path d="M${lights.map(([x, y]) => `${x} ${y}`).join('L')}" fill="none" stroke="${INK}" stroke-width="3"/>${lights.map(([x, y, c]) => `<circle cx="${x}" cy="${y + 8}" r="19" fill="${c}" opacity=".22"/><circle cx="${x}" cy="${y + 8}" r="7.5" fill="${c}" stroke="${INK}" stroke-width="2"/>`).join('')}`}
  ${view}<g fill="none" stroke="#23262e"><path d="M330 90H806V322H330Z" stroke-width="13"/><path d="M489 90V322M647 90V322" stroke-width="8"/></g>
  ${gaming}
  <circle cx="880" cy="146" r="50" fill="#5b351d" stroke="${INK}" stroke-width="4"/><circle cx="880" cy="146" r="41" fill="#fffaf0" stroke="${INK}" stroke-width="3"/>${clock}<path d="M880 146L880 ${lost >= 2 ? 130 : 122}M880 146L${lost >= 2 ? 892 : 896} 154" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
  ${shelfThings}
  <g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M1128 472V130H1254V472Z" fill="#5b351d"/><path d="M1140 472V142H1242V472Z" fill="#a8693a"/><path d="M1156 160H1226V280H1156ZM1156 302H1226V450H1156Z" fill="#8a5230" stroke-width="4"/><circle cx="1230" cy="296" r="7" fill="#e0b252"/></g>
  <ellipse cx="866" cy="694" rx="420" ry="52" fill="#1c0f05" opacity=".3"/>
  <g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M566 640V716H604V640ZM1128 640V716H1166V640Z" fill="#5b351d"/><path d="M520 634V662Q866 700 1212 662V634Z" fill="#6b3f22"/><path d="M604 496H1128L1212 634Q866 674 520 634Z" fill="#b87a48"/></g><path d="M610 520H1122M584 556H1148M552 598H1180" stroke="#8a5632" stroke-width="3" opacity=".6"/>
  ${day ? `<path d="M330 90L806 90L1130 760H560Z" fill="#fff3c0" opacity=".17"/>` : ''}
  ${CUPS.slice(0, cups).sort((a, b) => a[1] - b[1]).filter((c) => c[1] < 580).map((c) => cup(...c)).join('')}
  ${noBox ? '' : box(860, 596, lost > 0)}
  ${CUPS.slice(0, cups).filter((c) => c[1] > 580).map((c) => cup(...c)).join('')}
  ${state === 'home' || lost ? book(860, 642) : ''}
  ${day ? '' : `<rect width="1280" height="760" fill="#160b22" opacity=".2"/>`}`;
}
function shelf() {
  const smile = (x, y, s) => `<path d="M${x - .07 * s} ${y - .9 * s}Q${x + .02 * s} ${y - .82 * s} ${x + .12 * s} ${y - .9 * s}" fill="none" stroke="${INK}" stroke-width="${s * .045}" stroke-linecap="round"/>`;
  const at = [[584, 'sword'], [722, 'staff'], [866, 'wand'], [1002, 'shield']];
  return `<rect y="-100" width="1280" height="960" fill="#17302f"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 80}" y="-100" width="40" height="700" fill="#142a29"/>`).join('')}
  <path d="M480-100H1240V600H480Z" fill="#ffdf9a" opacity=".1"/><path d="M690-100H1010L1240 600H480Z" fill="#ffdf9a" opacity=".13"/>
  <g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M0 566H1280V640H0Z" fill="#8a5632"/><path d="M0 520H1280V566H0Z" fill="#b87a48"/><path d="M0 640H1280V860H0Z" fill="#0d1c1b" stroke="none"/></g>
  ${at.map(([x]) => `<ellipse cx="${x + 10}" cy="548" rx="58" ry="12" fill="#33210f" opacity=".4"/>`).join('')}<ellipse cx="1146" cy="548" rx="56" ry="12" fill="#33210f" opacity=".4"/>
  ${at.map(([x, k]) => pieceAt(k, x, 546, 150) + smile(x, 546, 150)).join('')}${skull(1136, 510, 1.35)}`;
}
const parcel = (x, y, w, h, c) => `<path d="M${x} ${y}h${w}v${h}h${-w}z" fill="${c}"/><path d="M${x + w * .45} ${y}v${h}" stroke="#fffaf0" stroke-width="7"/><path d="M${x} ${y}h${w}v${h}h${-w}z" fill="none"/>`;
const PANELS = {
  parcels: () => `<svg viewBox="430 40 830 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${room('new', { noBox: true })}<g transform="translate(20 0)" stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M985 330Q990 300 1040 296H1110Q1160 300 1166 330L1180 520H970Z" fill="#23262e"/><path d="M1054 298L1076 380L1098 298Z" fill="#fffaf0"/><path d="M1076 318L1060 308V330ZM1076 318L1092 308V330Z" fill="#b83a26" stroke-width="3"/>${parcel(990, 330, 180, 66, '#c98a3c')}${parcel(1004, 276, 150, 54, '#5a9bf0')}${parcel(1020, 216, 124, 60, '#f0644a')}${parcel(1010, 170, 140, 46, '#58bd70')}<path d="M1024 128H1136V170H1024Z" fill="#7b3a5e"/><path d="M1034 138H1126V160H1034Z" fill="none" stroke="#e0b252" stroke-width="3"/></g></svg>`,
  head: () => `<svg viewBox="0 0 520 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="520" height="470" fill="#2b1838"/>${Array.from({ length: 12 }, (_, i) => `<path d="M260 440L${260 + 700 * Math.cos((i * 15 + 7) * Math.PI / 180 + Math.PI)} ${440 + 700 * Math.sin((i * 15 + 7) * Math.PI / 180 + Math.PI)}L${260 + 700 * Math.cos((i * 15 + 14) * Math.PI / 180 + Math.PI)} ${440 + 700 * Math.sin((i * 15 + 14) * Math.PI / 180 + Math.PI)}Z" fill="#ffd257" opacity=".13"/>`).join('')}${skull(262, 268, 2.5)}<path d="M136 250l-26-14M134 210l-28 2M388 250l26-14M390 210l28 2" stroke="#fffaf0" stroke-width="7" stroke-linecap="round"/><g transform="translate(260 470) scale(1.3)" >${box(0, 0, false).replace('translate(0 0)', 'translate(0 26)')}</g></svg>`,
  dice: () => `<svg viewBox="0 0 520 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="520" height="470" fill="#e79a13"/>${Array.from({ length: 14 }, (_, i) => `<path d="M330 210L${330 + 800 * Math.cos(i * .449)} ${210 + 800 * Math.sin(i * .449)}L${330 + 800 * Math.cos(i * .449 + .2)} ${210 + 800 * Math.sin(i * .449 + .2)}Z" fill="#ffd257"/>`).join('')}<g transform="translate(150 400) scale(2.4) rotate(-6)">${book(0, 0)}</g>${die(300, 210, 5, -18, 6)}${die(424, 300, 4, 24, 5)}</svg>`,
  board: () => `<svg viewBox="0 0 830 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="830" height="470" fill="#8cc9d8"/><path d="M0 150Q200 90 420 140T830 120V470H0Z" fill="#1f4a42"/><path d="M0 172Q200 112 420 162T830 142V470H0Z" fill="#c9b897"/><g ${contour}><path d="M40 260Q240 200 440 250T830 220M0 330Q260 270 480 320T830 300M560 190Q660 170 720 200T830 190"/></g><g transform="translate(650 230)" stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M-80 0V-30H80V0Z" fill="#3a6ea0"/><path d="M-64-30V-62H70V-30Z" fill="#a8412f"/><path d="M-74-62V-90H54V-62Z" fill="#e0b252"/></g>${[[190, 'sword'], [320, 'staff'], [452, 'shield'], [580, 'wand']].map(([x, k]) => `<ellipse cx="${x + 8}" cy="420" rx="58" ry="13" fill="#33210f" opacity=".3"/>${pieceAt(k, x, 418, 126)}`).join('')}${skull(706, 404, .85)}</svg>`,
};

// Stand-in for the memory "The supermarket": Shouta and Reaper both hold the last pack, Nana waits behind them.
export const market = () => { const row = (y, seed) => Array.from({ length: 22 }, (_, i) => { const h = 34 + ((i * 17 + seed) % 5) * 7, c = ['#d9886a', '#7fa8b8', '#d8b765', '#8fae83', '#b79ac0'][(i * 3 + seed) % 5]; return (i + seed) % 7 ? `<rect x="${20 + i * 57}" y="${y - h}" width="40" height="${h}" rx="4" fill="${c}"/>` : ''; }).join('');
  return `<rect width="1280" height="900" y="-90" fill="#e7d3a6"/><g stroke="${INK}" stroke-width="4">${[190, 300, 410].map((y, k) => row(y, k + 1) + `<rect x="-10" y="${y}" width="1300" height="16" fill="#b98f5e"/>`).join('')}<path d="M-10 500H1290V900H-10Z" fill="#c9ad7c"/></g>
  <ellipse cx="900" cy="552" rx="270" ry="22" fill="#8a6c40" opacity=".45"/>${pieceAt('wand', 1076, 508, 70)}${pieceAt('staff', 770, 552, 104)}
  <g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M950 552L958 400Q1000 372 1042 400L1050 552Z" fill="#2d2a38"/><path d="M984 390L1000 460L1016 390Z" fill="#fffaf0"/><path d="M988 396L1000 404L1012 396V412L1000 404L988 412Z" fill="#b5332a"/><path d="M962 420L902 452" stroke="#2d2a38" stroke-width="22" stroke-linecap="round"/><path d="M850 436H914V476H850Z" fill="#fffaf0"/><path d="M860 446H904V466H860Z" fill="#e98f86"/><path d="M890 428H924V446H890Z" fill="#ffd257"/></g>${skull(1000, 348, 1.25)}`; };

const svg = (w, h, inner, x = 0, y = 0) => `<svg viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${inner}</svg>`;
const shade = (x, y, w = 58) => `<ellipse cx="${x + w * 0.14}" cy="${y + 2}" rx="${w}" ry="${w * 0.22}" fill="#33210f" opacity=".3"/>`;
const stand = (icon, x, y, s, more) => shade(x, y, s * 0.45) + pieceAt(icon, x, y, s, more);
const rays = (x, y, c, o = 1) => Array.from({ length: 14 }, (_, i) => `<path d="M${x} ${y}L${x + 1100 * Math.cos(i * 0.449)} ${y + 1100 * Math.sin(i * 0.449)}L${x + 1100 * Math.cos(i * 0.449 + 0.2)} ${y + 1100 * Math.sin(i * 0.449 + 0.2)}Z" fill="${c}" opacity="${o}"/>`).join('');
// Reaper as a person: tall, broad, in a butler's suit. `head`: false after his head has come off.
const butler = (x, y, s, { head = true, arm = '' } = {}) => `${shade(x, y, 62 * s)}<g transform="translate(${x} ${y}) scale(${s})" stroke="${INK}" stroke-width="5" stroke-linejoin="round">
  <path d="M-34 0L-30-120H30L34 0H6L0-90L-6 0Z" fill="#1b1d24"/><path d="M-62-210Q-58-240-24-246H24Q58-240 62-210L54-96H-54Z" fill="#23262e"/><path d="M-20-246L0-160L20-246Z" fill="#fffaf0"/><path d="M0-226L-15-236V-216ZM0-226L15-236V-216Z" fill="#b83a26" stroke-width="3"/>
  <path d="M-62-210L-76-118L-54-112L-46-190Z" fill="#23262e"/>${arm || '<path d="M62-210L76-118L54-112L46-190Z" fill="#23262e"/>'}
  ${head ? '<path d="M-30-300Q-32-252 0-248Q32-252 30-300Z" fill="#f0c9a4"/><path d="M-36-292Q-42-346 0-346Q42-346 36-292Q22-318-4-318Q-26-316-36-292Z" fill="#2d2a33"/><path d="M-14-290V-280M14-290V-280" stroke-width="6" stroke-linecap="round"/><path d="M-7-264H7" stroke-width="4"/>' : ''}</g>`;
const field = (w, h) => `<rect width="${w}" height="${h}" fill="#8cc9d8"/><path d="M0 ${h * 0.34}Q${w * 0.25} ${h * 0.24} ${w * 0.5} ${h * 0.34}T${w} ${h * 0.3}V${h}H0Z" fill="#c9b897"/><g ${contour}><path d="M20 ${h * 0.6}Q${w * 0.3} ${h * 0.46} ${w * 0.55} ${h * 0.58}T${w} ${h * 0.5}M0 ${h * 0.8}Q${w * 0.3} ${h * 0.66} ${w * 0.6} ${h * 0.78}T${w} ${h * 0.7}"/></g>`;
const block = (x, y, r, c) => `<g transform="translate(${x} ${y}) rotate(${r})" stroke="${INK}" stroke-width="4" stroke-linejoin="round"><path d="M-46-46H46V46H-46Z" fill="${c}"/><path d="M0-46H46V46H0Z" fill="#33210f" opacity=".16" stroke="none"/><path d="M0-24L22 0L0 24L-22 0Z" fill="#fffaf0"/></g>`;
const plates = (w, h, size, gap) => { let out = ''; for (let y = 24; y < h; y += size * 0.42 + gap) for (let x = 20 + ((y / gap) % 2) * 18; x < w; x += size + gap) out += `<g transform="translate(${x} ${y})"><path d="M0 0H${size}V${size * 0.42}H0Z" fill="#e8c56a" stroke="${INK}" stroke-width="3"/><path d="M4 4H${size - 4}V${size * 0.2}H4Z" fill="#fff" opacity=".25"/><circle cx="7" cy="${size * 0.21}" r="2.5" fill="${INK}"/><circle cx="${size - 7}" cy="${size * 0.21}" r="2.5" fill="${INK}"/></g>`; return out; };
const boxes = (x, y, list) => { let top = y; return list.map(([w, h, c]) => { top -= h; return parcel(x - w / 2, top, w, h, c); }).join(''); };
const group = (inner) => `<g stroke="${INK}" stroke-width="5" stroke-linejoin="round">${inner}</g>`;
const COLORS = ['#c98a3c', '#5a9bf0', '#f0644a', '#58bd70', '#e0b252', '#9a78e8'];
const tower = (x, y, k = 1) => group(boxes(x, y, [[170, 60, 0], [140, 54, 1], [150, 48, 2], [112, 58, 3], [128, 44, 4], [90, 46, 5]].map(([w, h, c]) => [w * k, h * k, COLORS[c]])));
const aisle = () => { let out = '<rect width="1280" height="760" fill="#dcebe4"/><path d="M0 560H1280V760H0Z" fill="#c4b79c"/>'; for (let r = 0; r < 4; r++) { const y = 60 + r * 128; out += group(`<path d="M60 ${y + 96}H1220V${y + 110}H60Z" fill="#8fa39b"/>`); for (let i = 0; i < 17; i++) { if (r === 2 && i > 5 && i < 11) continue; const h = 46 + ((i * 29 + r * 17) % 34); out += group(`<path d="M${84 + i * 66} ${y + 96}V${y + 96 - h}H${134 + i * 66}V${y + 96}Z" fill="${COLORS[(i + r * 2) % 6]}"/>`); } } return out; };

const DRAWN = {
  room: () => svg(1280, 760, room('new')),
  'lost-1': () => svg(1280, 760, room('lost1')),
  'lost-2': () => svg(1280, 760, room('lost2')),
  'lost-3': () => svg(1280, 760, room('lost3')),
  home: () => svg(1280, 760, `${room('home', { noBox: true })}<g stroke="#fff6df" stroke-width="2" opacity=".35"><path d="M0 24H1280M0 50H1280${Array.from({ length: 16 }, (_, i) => `M${i * 80 + 40} 0V72`).join('')}"/></g>${group('<ellipse cx="866" cy="596" rx="120" ry="30" fill="#fffaf0"/><path d="M786 590Q800 530 866 528Q932 530 946 590Q866 612 786 590Z" fill="#e79a13"/><path d="M812 566L840 548M860 560L888 540M900 572L920 556" stroke="#fff0b0" stroke-width="8"/>')}<rect width="1280" height="760" fill="#ffd98a" opacity=".16"/>${[[420, 'sword'], [560, 'staff'], [1120, 'shield'], [1010, 'wand']].map(([x, k]) => stand(k, x, k === 'wand' || k === 'staff' ? 500 : 640, 170)).join('')}${skull(720, 470, 1.2)}`),
  round: () => svg(1280, 760, shelf()),
  good: () => svg(1280, 760, room('good')),
  'opening-1': PANELS.parcels,
  'opening-2': PANELS.head,
  'opening-3': PANELS.dice,
  'opening-4': PANELS.board,
  'after-stage-1-1': () => svg(830, 470, `${field(830, 470)}${block(110, 250, 18, '#f0644a')}${block(700, 220, -24, '#5a9bf0')}${block(610, 300, 8, '#e0b252')}${[[230, 'sword', 390], [370, 'staff', 420], [510, 'wand', 390], [690, 'shield', 430]].map(([x, k, y]) => stand(k, x, y, 124)).join('')}`),
  'after-stage-1-2': () => svg(520, 470, `${field(520, 470)}<g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M176 300L160 362H184M330 300L356 356H380" fill="none" stroke-width="9"/><path d="M140 300V120H168V240H338V120H366V300Z" fill="#fffaf0"/>${Array.from({ length: 12 }, (_, i) => `<path d="M${140 + (i % 6) * 38} ${120 + (i > 5) * 30 + (i % 2) * 0}h19v30h-19z" transform="translate(${i > 5 ? 19 : 0} 0)" fill="${INK}" stroke="none"/>`).join('')}<path d="M140 120H366V180H140Z" fill="none"/></g><path d="M84 200h-40M92 240h-52M84 280h-34" stroke="#fffaf0" stroke-width="7" stroke-linecap="round"/>${stand('shield', 440, 440, 100)}`),
  'after-stage-1-3': () => svg(830, 470, `<rect width="830" height="470" fill="#7b2f22"/>${rays(560, 210, '#f0644a', 0.5)}<g transform="translate(590 210)"><path d="M0-190L46-140L110-160L112-94L172-70L140-10L172 50L108 70L96 134L36 112L-20 156L-56 100L-122 100L-112 36L-166-4L-120-52L-134-118L-68-118L-46-176Z" fill="#33120c" opacity=".75"/><path d="M-60-30L-14-14L-58 4ZM70-30L24-14L68 4Z" fill="#ffd257"/><path d="M-50 50L-34 80L-16 52L4 82L24 52L42 80L60 50Z" fill="#fffaf0"/></g>${stand('sword', 560, 400, 150)}<g transform="translate(210 400) scale(3.1) rotate(-4)">${book(0, 0)}</g>`),
  'after-stage-2-1': () => svg(830, 470, `<rect width="830" height="470" fill="#1f4a42"/>${rays(520, 210, '#35d8c3', 0.12)}<path d="M330 50H730V350H330Z" fill="#0d2b2a" stroke="${INK}" stroke-width="8"/><g transform="translate(338 46)">${plates(374, 290, 54, 14)}</g><path d="M330 50H730V350H330Z" fill="#ffe9a0" opacity=".18"/><path d="M0 400H830V470H0Z" fill="#c9b897"/>${group('<path d="M70 210L300 150L316 420L96 440Z" fill="#8a5632"/><circle cx="98" cy="226" r="8" fill="#b8c4b4"/><circle cx="282" cy="178" r="8" fill="#b8c4b4"/>')}${stand('staff', 390, 440, 128)}${stand('shield', 660, 446, 122)}`),
  'after-stage-2-2': () => svg(520, 470, `<rect width="520" height="470" fill="#0d2b2a"/>${plates(520, 470, 150, 26)}<path d="M0 0H520V470H0Z" fill="#ffe9a0" opacity=".1"/>`),
  'after-stage-2-3': () => svg(830, 470, `<rect width="830" height="470" fill="#17302f"/>${plates(830, 330, 86, 20)}<path d="M0 0H830V470H0Z" fill="#0d1c1b" opacity=".45"/>${butler(330, 520, 1.35, { arm: '<path d="M46-220L128-262L138-240L58-178Z" fill="#23262e"/><circle cx="142" cy="-256" r="13" fill="#f0c9a4"/>' })}${stand('wand', 560, 440, 128)}<g transform="translate(714 430) scale(1.9)"><path d="M-46 10V-4L46-10V6L-46 22Z" fill="#7b2f22" stroke="${INK}" stroke-width="3.5"/></g>`),
  'memory-1': () => svg(1280, 760, `${aisle()}${stand('staff', 500, 700, 230)}${butler(800, 720, 1.25)}${group('<path d="M590 476H710V540H590Z" fill="#fffaf0"/><path d="M604 490H696V526H604Z" fill="#e8b06a"/>')}${stand('wand', 1040, 690, 190)}<g stroke="${INK}" stroke-width="5"><path d="M960 640V596"/><circle cx="960" cy="584" r="17" fill="#f0644a"/></g>`),
  'memory-2': () => svg(1280, 760, `${room('new', { noBox: true, cups: 0 })}${stand('staff', 380, 660, 180)}${stand('sword', 760, 560, 190)}${stand('wand', 880, 566, 180)}${stand('shield', 1190, 520, 180)}`),
  'memory-3': () => svg(1280, 760, `<rect width="1280" height="760" fill="#4f9382"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 80}" width="40" height="540" fill="#478776"/>`).join('')}<path d="M0 540H1280V760H0Z" fill="#8a5632"/>${group('<path d="M0 520H1280V544H0Z" fill="#5b351d"/><path d="M130 520V130H320V520Z" fill="#a8693a"/>')}${tower(90, 690, 0.9)}${butler(520, 730, 1.35, { arm: '<path d="M46-214L142-206L142-180L50-176Z" fill="#23262e"/><circle cx="152" cy="-194" r="13" fill="#f0c9a4"/>' })}${tower(724, 446, 1.15)}${stand('shield', 1020, 700, 220)}${group('<path d="M870 720L884 690L908 700L914 724ZM1130 724L1146 694L1176 706L1168 728ZM1090 742L1110 726L1126 744Z" fill="#b8c4b4"/>')}`),
  'memory-4': () => svg(1280, 760, `${room('new', { noBox: true, cups: 4 })}${butler(360, 740, 1.4, { head: false })}${group('<path d="M790 566H942Q936 632 866 634Q796 632 790 566Z" fill="#5a9bf0"/>')}${skull(866, 552, 1.7)}${stand('sword', 640, 540, 180)}${stand('staff', 1080, 540, 180)}${stand('shield', 1190, 660, 190)}${stand('wand', 560, 730, 180)}`),
  'memory-5': () => svg(1280, 760, `${room('new', { noBox: true, cups: 1 })}${butler(1000, 560, 1.15)}${stand('wand', 860, 540, 190)}<rect width="1280" height="760" fill="#101a3a" opacity=".28"/>`),
};
export const NAMES = Object.keys(DRAWN);
const faces = {};
const faceUrl = (icon) => (faces[icon] ??= faceOf(icon, 90).toDataURL());
export const PORTRAITS = { yukino: 'sword', shouta: 'staff', nana: 'wand', kotori: 'shield' };

// Finished pictures by name, put in by the build. Tests in Node have none.
const FILES = typeof __PICTURES__ === 'undefined' ? {} : __PICTURES__;
const image = (name, alt) => `<img src="${FILES[name]}" alt="${alt}" draggable="false">`;

// The picture as HTML: the finished one, else the stand-in, else plain dark. It never fails.
export function picture(name, alt = '') {
  if (FILES[name]) return image(name, alt);
  return DRAWN[name]?.() ?? svg(1280, 760, '<rect width="1280" height="760" fill="#17302f"/>');
}
export function portrait(who) {
  if (FILES[`portrait-${who}`]) return image(`portrait-${who}`, '');
  return who === 'reaper' ? `<svg viewBox="-62 -66 124 118" aria-hidden="true">${skull(0, 0, 1)}</svg>` : `<img src="${faceUrl(PORTRAITS[who])}" alt="" draggable="false">`;
}
