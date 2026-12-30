// One picture per ability for the second hand of cards, in the same style as the signs: an abstract shape on a 24 x 24 grid,
// cut in half. Stand-ins until the real card art. `f` is filled, `s` is drawn as a line, `h` is a line in the card's colour.
const star = (x, y, r, k = 0.28) => `M${x} ${y - r}L${x + r * k} ${y - r * k}L${x + r} ${y}L${x + r * k} ${y + r * k}L${x} ${y + r}L${x - r * k} ${y + r * k}L${x - r} ${y}L${x - r * k} ${y - r * k}Z`;
const ring = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const rays = (n, r1, r2, w, off = 0) => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n + off, p = (r, d) => `${(12 + r * Math.sin(a + d)).toFixed(1)} ${(12 - r * Math.cos(a + d)).toFixed(1)}`; return `M${p(r1, -w)}L${p(r2, 0)}L${p(r1, w)}Z`; }).join('');
const ART = {
  melee_magic: { s: 'M3 19C6 8 18 8 21 19M5.5 11.5C9 4.5 15 4.5 18.5 11.5M8.5 5C10.5 2.4 13.5 2.4 15.5 5' },
  melee_skill: { f: 'M2 15C4 4 20 4 22 15C17 9.4 7 9.4 2 15Z', s: 'M5 20C9 15.4 15 15.4 19 20' },
  melee_ult: { s: 'M3 4.5H21M5.5 9.5H18.5M8 14.5H16M10.5 19.5H13.5' },
  tank_magic: { f: 'M12 1L16 9H13.4V14H10.6V9H8Z', s: 'M6 16C9 19 15 19 18 16M2.5 18.5C8 24 16 24 21.5 18.5' },
  tank_skill: { f: 'M12 1.5L20 4.5V12C20 17.5 16.5 20.8 12 22.8C7.5 20.8 4 17.5 4 12V4.5Z', h: 'M8 14.5L12 10.5L16 14.5M8 9.5L12 5.5L16 9.5' },
  tank_ult: { f: 'M1.5 9L8.5 6L11 12L8.5 16L10.5 23H1.5ZM22.5 9L15.5 6L13.5 12L16.5 16L13.5 23H22.5Z' },
  nana_magic: { f: `${star(12, 16, 7.5)}M11 1H13V7H11ZM4.5 3H6.3V11H4.5ZM17.7 3H19.5V11H17.7Z` },
  nana_skill: { s: 'M1.5 13H6.5L9.5 4.5L14 20L17 13H22.5' },
  nana_ult: { f: 'M12 1C20 3 22 11 17 15C18 9 14 7 12 7C10 7 6 9 7 15C2 11 4 3 12 1Z M12 23L8.5 14.5L12 10.5L15.5 14.5Z' },
  shouta_magic: { f: 'M9 2H15V9H22V15H15V22H9V15H2V9H9Z' },
  bolt: { f: 'M14.5 1L4 13.4H10.4L8.6 23L20 9.8H13.2Z' },
  shelter: { f: 'M12 2L22.5 11H1.5Z', s: 'M5 13V22M19 13V22M12 14V22' },
  quicken: { f: 'M2 4L11 12L2 20ZM12.5 4L22 12L12.5 20Z' },
  mend: { f: 'M9 2H15V9H22V15H15V22H9V15H2V9H9Z' },
  blast_wave: { f: ring(12, 12, 3.6), s: 'M5.6 5.6A9 9 0 0 0 5.6 18.4M18.4 5.6A9 9 0 0 1 18.4 18.4M8 2.6A10.2 10.2 0 0 1 16 2.6M8 21.4A10.2 10.2 0 0 0 16 21.4' },
  slow_field: { s: 'M12 12m-1.6 0a1.6 1.6 0 1 1 3.4 .8a4.4 4.4 0 1 1-6.4-4.6a7.2 7.2 0 1 1 1.6 12.4M2 21H22' },
  stagger: { f: `${rays(5, 5, 11.4, 0.42)}${ring(12, 12, 4.6)}` },
  thousand_cuts: { s: 'M3 3L21 21M21 3L3 21M12 1V23M1 12H23' },
  shouta_skill: { f: 'M12 .8L15 13H9Z', s: 'M12 13V23.2M7 17H17' },
  shouta_ult: { f: `${ring(12, 12, 4.4)}${rays(8, 6.2, 11.6, 0.3)}` },
  field_kit: { f: 'M2 8H22V21H2Z', h: 'M12 10.5V18.5M8 14.5H16', s: 'M8.5 7V3.5H15.5V7' },
  arc_bolt: { f: 'M22.5 20.5L14 19L20 12.5Z', s: 'M2 21C3 8 12 2 18.5 14' },
  drag_in: { f: ring(12, 12, 3.4), s: 'M2 2L7.5 7.5M7.5 3.5V7.5H3.5M22 2L16.5 7.5M16.5 3.5V7.5H20.5M2 22L7.5 16.5M3.5 16.5H7.5V20.5M22 22L16.5 16.5M20.5 16.5H16.5V20.5' },
  rewind: { f: 'M11.5 4V20L1.5 12ZM22 4V20L12 12Z' },
  falling_sky: { f: `${star(7, 15.5, 6.5)}${star(17, 17, 5.5)}`, s: 'M7 1.5V7M12 .8V9M17 2V10' },
  fortress: { f: 'M2 3H7V6.5H9.5V3H14.5V6.5H17V3H22V22H14.5V15.5H9.5V22H2Z' },
};
const half = (x, a, o) => `<svg x="${x}" width="11.5" height="24" viewBox="${x} 0 11.5 24" opacity="${o}">${a.f ? `<path class="f" d="${a.f}"/>` : ''}${a.h ? `<path class="h" d="${a.h}"/>` : ''}${a.s ? `<path class="s" d="${a.s}"/>` : ''}</svg>`;
export const artHtml = (id) => {
  const a = ART[id];
  return `<svg class="pic" viewBox="0 0 24 24" aria-hidden="true">${half(0, a, 1)}${half(12.5, a, 0.68)}</svg>`;
};
