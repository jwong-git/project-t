// Game flow and input: start screen, three battles, victory or defeat.
import { data } from '../data/index.js';
import { planTurn } from '../engine/ai.js';
import { Battle, createParty, restParty } from '../engine/battle.js';
import { sightOutline } from '../engine/geometry.js';
import { CELL } from '../engine/pathing.js';
import { createRng } from '../engine/rng.js';
import { aimAt } from '../engine/shapes.js';
import { AIM_HINTS, Hud } from './hud.js';
import { View } from './view.js';

const $ = (id) => document.getElementById(id);
const view = new View($('field'));
let battle;
let partyAtStart; // the party as it entered this battle, for Retry
let mode = 'panel'; // panel | busy | move | aim
let reach = null;
let aiming = null; // { ability, lock, foes, index }
let pointer = null; // the spot pointed at, see pointAt
let mouse = null; // where the mouse rests on the screen, to look again when units have moved
let touchPoint = null; // on touch screens, the first tap previews and the second confirms

const hud = new Hud({ choose, wait: doWait, toggleLock, confirm: confirmAim, cancel, help: toggleHelp, previewDefault });

function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (error) {
      showError(error);
    }
  };
}

function showError(error) {
  mode = 'panel';
  hud.panel('error', `${__VERSION__}: ${error?.stack || error}`);
}
addEventListener('error', (e) => showError(e.error || e.message));
addEventListener('unhandledrejection', (e) => showError(e.reason));

// ---- Flow ----

function setUpBattle(index, party) {
  partyAtStart = party;
  const seed = Math.floor(Math.random() * 2 ** 32);
  battle = new Battle(data, index, structuredClone(party), createRng(seed));
  view.setBattle(battle);
  hud.setBattle(battle, data.battles.length);
}

const startBattle = guard(async (index, party) => {
  hud.panel(null);
  setUpBattle(index, party);
  mode = 'busy';
  await advance();
});

const play = (events) => view.play(events, (e) => hud.apply(e));

// Runs enemy turns until a hero can act or the battle is over.
async function advance() {
  mode = 'busy';
  showFoe();
  reach = aiming = touchPoint = null;
  view.setReach(null);
  view.aim = view.path = null;
  while (!battle.result) {
    await play(battle.nextTurn());
    hud.queue();
    if (battle.active.side === 'hero') return enterMove();
    hud.actions();
    hud.hint(`${battle.active.name}'s turn.`);
    await view.wait(0.35);
    await enemyTurn();
  }
  await view.wait(0.7);
  finish();
}

async function enemyTurn() {
  const plan = planTurn(battle);
  if (plan.path) await play(battle.move(plan.path));
  if (plan.abilityId) {
    const unit = battle.active;
    const ability = unit.abilities.find((a) => a.id === plan.abilityId);
    const aim = aimAt(ability, unit, plan.point);
    view.aim = aimPicture(unit, ability, aim);
    hud.queue(ability.delay);
    hud.hint(`${unit.name} uses ${ability.name}.`);
    await view.wait(0.55);
    view.aim = null;
    const events = battle.act(plan.abilityId, plan.point);
    if (events) return play(events);
  }
  return play(battle.wait());
}

function finish() {
  mode = 'panel';
  hud.actions();
  hud.hint('');
  if (battle.result === 'lose') hud.panel('defeat', `All heroes are down in battle ${battle.index + 1} of ${data.battles.length}.`);
  else if (battle.index + 1 === data.battles.length) hud.panel('victory', 'You cleared all three battles.');
  else {
    const boss = battle.index + 2 === data.battles.length;
    hud.panel('between', `Everyone heals ${data.rules.betweenBattles.healPercent}% HP, and fallen heroes return. ${data.rules.ult.carriesOver ? 'MP, CP and the Ultimate gauge' : 'MP and CP'} carry over. ${boss ? 'The boss is next.' : ''}`);
  }
}

// ---- A hero's turn ----

function enterMove() {
  mode = 'move';
  refreshPointer();
  aiming = touchPoint = null;
  view.aim = view.path = null;
  reach = battle.active.moveLeft > 0.05 ? battle.reach(battle.active.moveLeft, 2 * CELL) : null;
  view.setReach(reach);
  hud.actions(null);
  hud.queue();
  moveHint();
  updatePointer();
  showFoe();
}

function moveHint() {
  const left = battle.active.moveLeft;
  hud.hint(`${battle.active.name}'s turn. ${left > 0.05 ? `Click the ground to move (${left.toFixed(1)} m left), or pick` : 'Pick'} an action.`);
}

function previewDefault() {
  if (mode === 'move') hud.queue();
  if (mode === 'aim') hud.queue(aiming.ability.delay);
}

const doMove = guard(async (path) => {
  mode = 'busy';
  showFoe();
  view.path = null;
  view.setReach(null);
  await play(battle.move(path));
  enterMove();
});

const endTurnWith = guard(async (events) => {
  mode = 'busy';
  showFoe();
  view.aim = view.path = null;
  view.setReach(null);
  hud.actions();
  hud.hint('');
  await play(events);
  await advance();
});

function doWait() {
  if (mode !== 'move' && mode !== 'aim') return;
  hud.queue(); // the pointer may still show another action
  endTurnWith(battle.wait());
}

function choose(id) {
  if (mode !== 'move' && mode !== 'aim') return;
  if (mode === 'aim' && aiming.ability.id === id) return confirmAim();
  const ability = battle.active.abilities.find((a) => a.id === id);
  if (!ability || battle.blockedReason(battle.active, ability)) return;
  mode = 'aim';
  refreshPointer();
  view.path = touchPoint = null;
  const foes = battle.lockable(battle.active, ability);
  aiming = { ability, foes, lock: foes.length > 0, index: 0 };
  looking = false;
  hud.actions(id);
  hud.queue(ability.delay);
  updateAim();
}

// What the battlefield shows while someone aims: the shape, who it hits and what is behind cover.
function aimPicture(unit, ability, aim) {
  const shielded = battle.shielded(unit, ability, aim);
  return {
    ability, caster: unit, aim,
    targets: battle.targets(unit, ability, aim),
    shielded, // the aim reaches them, but an obstacle is in the way
    blocked: shielded, // who gets the grey marker
    sight: sightOutline(battle.world, unit),
  };
}

function updateAim() {
  const unit = battle.active;
  const { ability, foes, lock, index } = aiming;
  const point = lock ? battle.aimPoint(unit, ability, foes[index]) : pointer || { x: unit.x + 3, y: unit.y };
  aiming.point = { x: point.x, y: point.y };
  const aim = aimAt(ability, unit, point);
  const targets = battle.targets(unit, ability, aim);
  aiming.targets = targets;
  // A hero sees every enemy in range that an obstacle protects, not only the one under the pointer.
  aiming.blocked = battle.inCover(unit, ability);
  const picture = aimPicture(unit, ability, aim);
  view.aim = { ...picture, blocked: [...new Set([...aiming.blocked, ...picture.shielded])] };
  const how = !targets.length
    ? foes.length ? 'empty'
      : aiming.blocked.length ? 'cover' : 'range'
    : lock && foes.length > 1 ? 'cycle' : 'use';
  aiming.shownAs = { lock, canLock: foes.length > 0, canConfirm: targets.length > 0 };
  hud.hint(`${hud.describe(ability, unit)} ${AIM_HINTS[how].text}`, aiming.shownAs);
  showFoe();
}

function confirmAim() {
  if (mode !== 'aim' || !aiming.targets.length) return;
  const events = battle.act(aiming.ability.id, aiming.point);
  if (!events) return;
  hud.queue(aiming.ability.delay);
  endTurnWith(events);
}

function toggleLock() {
  if (mode !== 'aim' || !aiming.foes.length) return;
  aiming.lock = !aiming.lock;
  touchPoint = null;
  looking = false;
  updateAim();
}

function nextTarget(step) {
  if (!aiming.foes.length) return;
  aiming.index = aiming.lock ? (aiming.index + step + aiming.foes.length) % aiming.foes.length : 0;
  aiming.lock = true;
  touchPoint = null;
  looking = false;
  updateAim();
}

function cancel() {
  if (mode === 'aim') enterMove();
}

function toggleHelp() {
  // Only Controls opens and closes this way. Result screens stay until their button is used.
  if (hud.openPanel === 'help') hud.panel(null);
  else if (!hud.openPanel) hud.panel('help');
}

// ---- Mouse, touch, keyboard ----

const HOVER_SLACK = 0.25; // metres around a body that still count as pressing it

// What the pointer is on: a spot on the floor and the enemy there, if any. A figure hides the floor behind it, so pointing
// at one means that enemy's own spot. If figures overlap, the one drawn there counts, front first. A finger gets more room around a figure,
// as far as no hero can stand anyway.
function pointAt(e, slack = HOVER_SLACK) {
  const near = battle.alive('enemy')
    .map((foe) => ({ foe, gap: Math.max(0, view.distanceTo(foe, e.clientX, e.clientY)), drawn: view.isDrawnAt(foe, e.clientX, e.clientY) }))
    .filter(({ gap }) => gap <= slack)
    .sort((a, b) => a.gap - b.gap || b.drawn - a.drawn || b.foe.y - a.foe.y)[0];
  const spot = near?.gap === 0 ? { x: near.foe.x, y: near.foe.y } : view.toWorld(e.clientX, e.clientY);
  return { ...spot, foe: near?.foe };
}

function refreshPointer() {
  if (mouse) pointer = pointAt(mouse);
}

let touch = false; // whether the last press came from a finger
let touchFoe; // the enemy under the last tap, if any
let looking = true; // whether the panel follows the mouse; after Tab or a new action it shows the target instead

// Whether using the action now would go for this enemy. Pressing any other enemy must never attack.
const isTarget = (foe) => (aiming.lock ? aiming.foes[aiming.index] === foe : aiming.targets.includes(foe));
const whyNot = (foe) => (mode !== 'aim' || aiming.foes.includes(foe) ? '' : aiming.blocked.includes(foe) ? 'Blocked' : 'Out of range');

function refuse(foe) {
  hud.hint(`${whyNot(foe) || 'Not in this aim'}: ${foe.name}. Pick another target, or cancel to move.`, aiming.shownAs);
}

// The enemy under the pointer, or else the one the attack is locked on.
function showFoe() {
  const choosing = mode === 'move' || mode === 'aim';
  const under = choosing && (touch ? touchPoint && touchFoe : looking && pointer?.foe);
  const foe = under || (mode === 'aim' && aiming.lock && aiming.foes[aiming.index]);
  if (!foe) return hud.foe(null);
  // While aiming, only the name and HP show unless the mouse asks for more, so other targets stay visible.
  hud.foe(foe, view.figureBox(foe, HOVER_SLACK), { brief: mode === 'aim' && (touch || !under), note: whyNot(foe), avoid: view.figureBox(battle.active, HOVER_SLACK) });
}

function updatePointer() {
  if (!pointer) return;
  if (mode === 'move') {
    const path = reach?.pathTo(pointer);
    view.path = path && path.length > 0.05 ? { ...path, r: battle.active.r } : null;
  } else if (mode === 'aim') {
    if (aiming.lock) {
      const i = aiming.foes.indexOf(pointer.foe);
      if (i < 0 || i === aiming.index) return;
      aiming.index = i;
    }
    updateAim();
  }
}

const field = $('field');
field.addEventListener('pointerdown', (e) => {
  touch = e.pointerType === 'touch';
  if (touch) mouse = null;
});
field.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  touch = false;
  looking = true;
  mouse = { clientX: e.clientX, clientY: e.clientY };
  if (mode !== 'move' && mode !== 'aim') return;
  refreshPointer();
  updatePointer();
  showFoe();
});
field.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'touch') return;
  pointer = mouse = null;
  if (mode === 'move') view.path = null;
  showFoe();
});
field.addEventListener('click', (e) => {
  if (mode !== 'move' && mode !== 'aim') return;
  const point = pointAt(e, touch ? battle.active.r : HOVER_SLACK);
  pointer = point;
  looking = true;
  if (touch) return tap(point);
  if (mode === 'move') {
    updatePointer();
    if (view.path) doMove(view.path);
    return;
  }
  const { foe } = point;
  const ready = !foe || !aiming.lock || isTarget(foe); // locked on to another enemy: this press only switches
  updatePointer();
  showFoe();
  if (foe && !isTarget(foe)) refuse(foe);
  else if (ready) confirmAim();
});

// Fingers cannot hover: the first tap shows what would happen, a second tap on the same thing does it.
function tap(point) {
  const near = touchPoint && Math.hypot(point.x - touchPoint.x, point.y - touchPoint.y) < 1.2;
  let { foe } = point;
  if (mode === 'move') {
    const again = near && !foe && view.path;
    if (again) return doMove(view.path);
    touchPoint = point;
    touchFoe = foe;
    if (foe) {
      // Only a look at the enemy: no walking path, however often it is tapped.
      view.path = null;
      moveHint();
    } else {
      updatePointer();
      if (view.path) hud.hint(`Tap the spot again to move ${view.path.length.toFixed(1)} m.`);
    }
    return showFoe();
  }
  // A second tap that just misses the enemy still means that enemy.
  if (near) foe ??= touchFoe;
  const again = near && foe === touchFoe;
  if (!again) {
    touchPoint = point;
    touchFoe = foe;
    if (aiming.foes.includes(foe)) {
      if (aiming.lock) aiming.index = aiming.foes.indexOf(foe);
      else pointer = { x: foe.x, y: foe.y, foe }; // a finger is not precise: aim at the enemy itself
    }
    updateAim();
  }
  if (foe && !isTarget(foe)) refuse(foe);
  else if (again) confirmAim();
}

field.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  cancel();
});

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (hud.openPanel === 'help') {
    if (key === 'escape' || key === 'h') toggleHelp();
    return;
  }
  if (key === 'escape' && hud.closeStats()) return;
  if (key === 'h') return toggleHelp();
  if (mode !== 'move' && mode !== 'aim') return;
  const onButton = e.target instanceof HTMLButtonElement;
  if (key >= '1' && key <= '4') choose(battle.active.abilities[Number(key) - 1].id);
  else if (key === '5') doWait();
  else if (mode !== 'aim') return;
  else if (key === 'tab') nextTarget(e.shiftKey ? -1 : 1);
  else if (key === 'q') toggleLock();
  else if (key === 'escape') cancel();
  else if (key === 'enter' && !onButton) confirmAim();
  else return;
  e.preventDefault();
});

// ---- Panels ----

$('start').addEventListener('click', () => startBattle(0, createParty(data)));
$('next').addEventListener('click', () => startBattle(battle.index + 1, restParty(battle.exportParty(), data)));
$('retry').addEventListener('click', () => startBattle(battle.index, partyAtStart));
$('again').addEventListener('click', () => startBattle(0, createParty(data)));
$('closehelp').addEventListener('click', toggleHelp);
$('recover').addEventListener('click', () => startBattle(battle.index, partyAtStart));
$('version').textContent = __VERSION__;

setUpBattle(0, createParty(data));
hud.actions();
hud.panel('start');

// Handles for the automatic browser tests; not included in a Release build.
if (__CHANNEL__ !== 'release') {
  window.projectT = {
    view,
    data,
    startBattle,
    createParty: () => createParty(data),
    planTurn: () => planTurn(battle),
    get battle() { return battle; },
    get mode() { return mode; },
  };
}
