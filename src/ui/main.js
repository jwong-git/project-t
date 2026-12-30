// A battle on the screen: turns, aiming, and input by mouse, touch and keyboard. What happens around battles is in flow.js.
import { data } from '../data/index.js';
import { planTurn } from '../engine/ai.js';
import { step } from '../engine/replay.js';
import { Battle, createParty, isHeal, isStrike } from '../engine/battle.js';
import { sightOutline } from '../engine/geometry.js';
import { CELL } from '../engine/pathing.js';
import { createRng } from '../engine/rng.js';
import { aimAt } from '../engine/shapes.js';
import { Flow } from './flow.js';
import { Hud, KIND } from './hud.js';
import { View } from './view.js';

const $ = (id) => document.getElementById(id);
const view = new View($('field'));
let battle;
let where; // what is said about this battle: { stage, kind }
let fighting = false; // false: the battle on the field is only a picture behind the menu, or was left
let mode = 'panel'; // panel | busy | move | aim
let reach = null;
let aiming = null; // { ability, lock, foes, index }
let pointer = null; // the spot pointed at, see pointAt
let mouse = null; // where the mouse rests on the screen, to look again when units have moved
let walking = false; // Move was chosen: only then a press on the ground walks there
let closeUp = true; // whether the character in turn is shown in close-up, with the cards, or the whole field
let touchPoint = null; // on touch screens, the first tap previews and the second confirms

const hud = new Hud({ choose, deck: openDeck, move: startMove, wait: doWait, field: wholeField, toggleLock, confirm: confirmAim, cancel, help: toggleHelp, turnHint });

// Fits everything to the window: first the panels, then the battlefield around them.
function layout() {
  if (!battle) return;
  view.layout(hud.layout());
  if (mode === 'move') showMenu();
  if (mode === 'move' || mode === 'aim') settle();
}
addEventListener('resize', () => {
  hud.closeStats();
  layout();
});
document.fonts?.addEventListener('loadingdone', layout);

// The camera has stopped: what lies under a resting mouse is new.
function settle() {
  if (mode !== 'move' && mode !== 'aim') return;
  refreshPointer();
  if (mode === 'move') updatePointer();
  showFoe();
}
view.onSettled = settle;

const zoomedIn = () => hud.zoom && closeUp;

function showMenu() {
  const near = hud.menu(!walking && (closeUp || !hud.zoom));
  view.dimGoal = near ? 0.24 : 0;
  view.covers = hud.covers();
}

function hideMenu() {
  hud.deck = null;
  hud.menu(false);
  view.dimGoal = 0;
  view.covers = [];
}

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

function setUpBattle(next, about) {
  battle = next;
  where = about;
  view.setBattle(battle);
  hud.setBattle(battle, about);
  hud.menu(false);
  layout();
}

const startBattle = guard(async (next, about) => {
  hud.panel(null);
  mode = 'busy';
  setUpBattle(next, about);
  fighting = true;
  // A battle that was opened again may stand in the middle of a hero's turn, after a walk.
  if (!battle.result && battle.log?.at(-1)[0] === 'move') enterMove();
  else await advance();
});

const spot = ({ x, y }) => ({ x, y });
const play = (events) => view.play(events, (e) => hud.apply(e));

// Runs enemy turns until a hero can act or the battle is over.
async function advance() {
  // A battle that the player has left ends here, whatever was still moving.
  const mine = battle;
  const left = () => !fighting || battle !== mine;
  if (left()) return;
  mode = 'busy';
  showFoe();
  reach = aiming = touchPoint = null;
  view.setReach(null);
  view.aim = view.path = null;
  hideMenu();
  while (!battle.result) {
    await play(step(battle, 'nextTurn'));
    if (left()) return;
    if (battle.result) break; // a time bomb can end the battle
    hud.queue();
    if (battle.active.side === 'hero') {
      return enterMove();
    }
    hud.hint(`${battle.active.name}'s turn.`);
    await view.look(null);
    await view.wait(0.35);
    if (left()) return;
    await enemyTurn(left);
    if (left()) return;
  }
  await view.wait(0.7);
  if (left()) return;
  await finish();
}

async function enemyTurn(left) {
  const plan = planTurn(battle);
  if (plan.path) await play(step(battle, 'move', plan.path));
  if (left()) return;
  if (plan.abilityId) {
    const unit = battle.active;
    const ability = unit.abilities.find((a) => a.id === plan.abilityId);
    const aim = aimAt(ability, unit, plan.point);
    view.aim = aimPicture(unit, ability, aim);
    hud.queue(battle.delayOf(ability));
    hud.hint(`${unit.name} uses ${ability.name}.`);
    await view.wait(0.55);
    if (left()) return;
    view.aim = null;
    const events = step(battle, 'act', plan.abilityId, spot(plan.point));
    if (events) return play(events);
  }
  return play(step(battle, 'wait'));
}

async function finish() {
  mode = 'panel';
  fighting = false;
  hud.hint('');
  await flow.ended(battle);
}

// Back to the main menu in the middle of a battle. The saved run opens it again at the same turn.
function leaveBattle() {
  fighting = false;
  mode = 'panel';
  view.aim = view.path = null;
  view.setReach(null);
  hideMenu();
  hud.hint('');
  flow.menu();
}

// ---- A hero's turn ----

// The start of a turn, and back again after each step: the cards, the second hand of one kind, the whole field, or the ground in reach.
function enterMove({ walk = false, field = false, deck = null } = {}) {
  mode = 'move';
  hud.deck = deck;
  if (view.place.deck !== deck) view.layout(hud.layout(), false);
  walking = walk;
  closeUp = !walk && !field;
  aiming = touchPoint = null;
  view.aim = view.path = null;
  reach = battle.active.moveLeft > 0.05 ? battle.reach(battle.active.moveLeft, 2 * CELL) : null;
  view.setReach(walking ? reach : null);
  showMenu();
  hud.queue();
  turnHint();
  view.look(zoomedIn() ? battle.active.id : null);
  settle();
}

function turnHint() {
  if (mode !== 'move') return;
  const byTouch = touch || hud.phone;
  if (walking) hud.fieldBar(`${byTouch ? 'Tap' : 'Click'} the ground to walk, ${battle.active.moveLeft.toFixed(1)} m left.`, true);
  else if (!closeUp) hud.fieldBar(`${byTouch ? 'Tap' : 'Point at'} an enemy to see its stats.`, false);
  else hud.hint(hud.deck ? `Choose ${{ attack: 'an attack', magic: 'a Magic card', skill: 'a skill', ult: 'an Ultimate' }[hud.deck]}.` : 'Choose an action.');
}

// Opens the second hand, with all abilities of one kind.
function openDeck(kind) {
  if (mode === 'move' || mode === 'aim') enterMove({ deck: kind });
}

// Shows the ground in reach. A walk uses up metres and not the turn, so Move can be chosen again and an action can follow.
function startMove() {
  if (mode !== 'move' && mode !== 'aim') return;
  if (battle.active.moveLeft > 0.05) enterMove({ walk: true });
  else if (mode === 'move') hud.tell('move');
}

// Between the cards and the whole field, to look around.
function wholeField() {
  if (mode !== 'move' && mode !== 'aim') return;
  if (hud.zoom) enterMove({ field: mode === 'aim' || closeUp });
}

const doMove = guard(async (path) => {
  mode = 'busy';
  showFoe();
  view.path = null;
  view.setReach(null);
  hideMenu();
  hud.hint('');
  const mine = battle;
  const events = step(battle, 'move', path);
  flow.keep(battle);
  await play(events);
  if (!fighting || battle !== mine) return;
  // After a walk the cards come back.
  enterMove();
});

const endTurnWith = guard(async (events) => {
  mode = 'busy';
  showFoe();
  view.aim = view.path = null;
  view.setReach(null);
  hideMenu();
  hud.hint('');
  await play(events);
  await advance();
});

// A second press on Wait soon after the first belongs to the turn that just ended, not to the next character.
const WAIT_GAP = 1000; // milliseconds
let lastWait = -Infinity;
const waitedJustNow = () => (performance.now() - lastWait) * view.speed < WAIT_GAP;

function doWait() {
  const again = waitedJustNow();
  lastWait = performance.now();
  if ((mode !== 'move' && mode !== 'aim') || again) return;
  hud.queue(battle.waitPercent());
  const events = step(battle, 'wait');
  flow.keep(battle);
  endTurnWith(events);
}

function choose(id) {
  if (mode !== 'move' && mode !== 'aim') return;
  if (mode === 'aim' && aiming.ability.id === id) return confirmAim();
  const ability = battle.active.abilities.find((a) => a.id === id);
  if (!ability) return;
  if (battle.blockedReason(battle.active, ability)) return mode === 'move' ? hud.tell(id) : undefined;
  if (mode === 'move') hud.cutIn(ability);
  const from = mode === 'aim' ? aiming.from : hud.deck;
  mode = 'aim';
  hideMenu();
  view.path = touchPoint = null;
  const foes = battle.lockable(battle.active, ability);
  // Some abilities need no aim: they always reach the same units.
  const fixed = ['party', 'self'].includes(ability.shape) || ability.range === 0;
  aiming = { ability, foes, fixed, from, lock: foes.length > 0 && !fixed, index: 0 };
  looking = false;
  updateAim();
  view.look(null);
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
    allowed: battle.canUse(unit, ability, aim),
    landing: ability.dash ? battle.landing(unit, ability, aim) : null,
  };
}

// While healing, the pointer looks for allies instead of enemies.
const healing = () => mode === 'aim' && aiming.ability.target === 'ally';

// What an ability does to its targets, and whom it looks for.
function wordsFor(ability) {
  if (isHeal(ability)) return { does: ability.shift ? 'Heals and speeds up' : 'Heals', one: 'hurt ally', many: 'hurt allies' };
  if (ability.revive) return { does: 'Brings back', one: 'fallen ally', many: 'fallen allies' };
  if (ability.swap) return { does: 'Trades places with', one: 'ally', many: 'allies' };
  if (ability.stance) return { does: 'Prepares', one: 'ally', many: 'allies' };
  if (ability.taunt) return { does: 'Taunts', one: 'enemy', many: 'enemies' };
  if (ability.target === 'ally') return { does: ability.shield ? 'Shields' : ability.guard ? 'Protects' : 'Speeds up', one: 'ally', many: 'allies' };
  return { does: isStrike(ability) ? 'Hits' : 'Slows', one: 'enemy', many: 'enemies' };
}

function aimText(targets) {
  const { ability, foes, blocked, lock } = aiming;
  const { does, one, many } = wordsFor(ability);
  const use = touch || hud.phone ? 'Tap again to use.' : 'Click to use.';
  if (ability.shape === 'spot' || (ability.fuse && !targets.length)) {
    const why = battle.groundProblem(battle.active, ability, aimAt(ability, battle.active, aiming.point));
    return why ? `${why}. Pick another spot.` : `${ability.blink ? 'Jump here.' : ability.fuse ? 'Nobody is inside yet.' : 'A wall here.'} ${use}`;
  }
  const no = ability.target === 'ally' ? `No ${one} there.` : `No ${one} inside.`;
  if (targets.length) {
    return `${does} ${targets.map((t) => t.name).join(', ')}. ${use}${lock && foes.length > 1 && !hud.phone ? ' Tab: next target.' : ''}`;
  }
  if (foes.length) return `${no} Aim at one.`;
  if (blocked.length) return `All ${many} in range are behind cover. Go back to move, or Wait.`;
  return `No ${one} in range. Go back and move closer, or Wait.`;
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
  const shifts = battle.shiftsOf(ability, targets);
  const moves = JSON.stringify([...shifts]);
  if (aiming.moves !== moves) hud.queue(battle.delayOf(ability), shifts);
  aiming.moves = moves;
  aiming.shownAs = { lock, canLock: foes.length > 0 && !aiming.fixed, canConfirm: battle.canUse(unit, ability, aim, targets) };
  hud.aim(ability, aimText(targets), aiming.shownAs);
  showFoe();
}

function confirmAim() {
  if (mode !== 'aim' || !aiming.shownAs.canConfirm) return;
  const shifts = battle.shiftsOf(aiming.ability, aiming.targets);
  hud.queue(battle.delayOf(aiming.ability), shifts);
  const events = step(battle, 'act', aiming.ability.id, spot(aiming.point));
  if (!events) return;
  flow.keep(battle);
  endTurnWith(events);
}

function toggleLock() {
  if (mode !== 'aim' || !aiming.foes.length || aiming.fixed) return;
  aiming.lock = !aiming.lock;
  touchPoint = null;
  looking = false;
  updateAim();
}

function nextTarget(step) {
  if (!aiming.foes.length || aiming.fixed) return;
  aiming.index = aiming.lock ? (aiming.index + step + aiming.foes.length) % aiming.foes.length : 0;
  aiming.lock = true;
  touchPoint = null;
  looking = false;
  updateAim();
}

// One step back: from aiming to the hand the card came from, and from there, from Move or from the whole field, to the cards.
function cancel() {
  if (mode === 'aim') enterMove({ deck: aiming.from });
  else if (mode === 'move' && (!closeUp || hud.deck)) enterMove();
}

function toggleHelp() {
  // Only Controls opens and closes this way. Result screens stay until their button is used.
  if (hud.openPanel === 'help') fighting ? hud.panel(null) : flow.closeSettings();
  else if (!hud.openPanel) hud.panel('help');
  $('leave').hidden = !fighting;
  $('closehelp').textContent = fighting ? 'Back to battle' : 'Back';
  sure = false;
  $('reset').textContent = 'Reset';
}

// ---- Mouse, touch, keyboard ----

const HOVER_SLACK = 0.25; // metres around a body that still count as pressing it

// What the pointer is on: a spot on the floor and the enemy there, if any (while healing: the ally). A figure hides the floor behind it, so pointing
// at one means that enemy's own spot. If figures overlap, the one drawn there counts, front first. A finger gets more room around a figure,
// as far as no hero can stand anyway.
// While someone walks, the ground right beside a figure is ground.
function pointAt(e, slack = HOVER_SLACK) {
  if (walking && mode === 'move') slack = 0;
  // A spot on the ground, whoever's figure is drawn over it.
  if (mode === 'aim' && aiming.ability.shape === 'spot') return view.toWorld(e.clientX, e.clientY);
  const side = healing() ? 'hero' : 'enemy';
  const hidden = battle.units[view.peekAt(e.clientX, e.clientY, side)];
  if (hidden) return { x: hidden.x, y: hidden.y, foe: hidden };
  const near = (mode === 'aim' && aiming.ability.revive ? aiming.foes : battle.alive(side))
    .map((foe) => {
      const drawn = view.isDrawnAt(foe, e.clientX, e.clientY);
      return { foe, drawn, gap: drawn ? 0 : Math.max(0, view.distanceTo(foe, e.clientX, e.clientY)) };
    })
    .filter(({ gap }) => gap <= slack)
    .sort((a, b) => a.gap - b.gap || b.drawn - a.drawn || view.camera.depth(b.foe.x, b.foe.y) - view.camera.depth(a.foe.x, a.foe.y))[0];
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
const whyNot = (foe) => (mode !== 'aim' || aiming.foes.includes(foe) ? '' : isHeal(aiming.ability) && foe.hp >= foe.stats.HP ? 'Full HP' : aiming.ability.shift && !isStrike(aiming.ability) && !battle.canShift(foe) ? (foe === battle.active ? 'Acting now' : 'Turn already moved') : aiming.ability.shield && foe.shield ? 'Has a shield' : aiming.blocked.includes(foe) ? 'Blocked' : 'Out of range');

function refuse(foe) {
  hud.aim(aiming.ability, `${whyNot(foe) || 'Not in this aim'}: ${foe.name}. Pick another target, or go back.`, aiming.shownAs);
  if (hud.phone) showFoe();
}

// The enemy under the pointer, or else the one the attack is locked on.
function showFoe() {
  const choosing = mode === 'move' || mode === 'aim';
  const under = choosing && (touch ? touchPoint && touchFoe : looking && pointer?.foe);
  const foe = under || (mode === 'aim' && aiming.lock && aiming.foes[aiming.index]);
  if (!foe || view.gliding) return hud.foe(null, null, { aiming: mode === 'aim' });
  // While aiming, only the name and HP show unless the mouse asks for more, so other targets stay visible.
  const box = (u) => view.figureBox(u, HOVER_SLACK);
  hud.foe(foe, box(foe), {
    brief: mode === 'aim' && (touch || !under),
    note: whyNot(foe),
    aiming: mode === 'aim',
    next: mode !== 'aim' ? '' : isTarget(foe) ? 'Tap again to use.' : 'Not in this aim',
    avoid: battle.alive().filter((u) => u !== foe).map((u) => ({ ...box(u), weight: u === battle.active ? 3 : 1 })),
  });
}

function updatePointer() {
  if (!pointer) return;
  if (mode === 'move') {
    const path = walking && reach?.pathTo(pointer);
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

// The second press of a double-click on a card lands on the field behind it. It must not walk or attack.
let pressed = null; // the last press on a card: { x, y, time }
$('actions').addEventListener('pointerdown', (e) => (pressed = { x: e.clientX, y: e.clientY, time: e.timeStamp }), true);
const isDoubleClick = (e) => pressed && e.timeStamp - pressed.time < 700 && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 12;

const field = $('field');
field.addEventListener('pointerdown', (e) => {
  touch = e.pointerType === 'touch';
  if (touch) mouse = null;
});
field.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  touch = false;
  // The browser also reports a mouse that rests while the screen changes under it.
  if (mouse?.clientX === e.clientX && mouse.clientY === e.clientY) return;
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
  if ((mode !== 'move' && mode !== 'aim') || isDoubleClick(e)) return;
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
      turnHint();
    } else {
      updatePointer();
      if (view.path) {
        turnHint();
        $('hint').textContent = `Tap the spot again to walk ${view.path.length.toFixed(1)} m.`;
      }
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

// The keys 1 to 4: the only ability of that kind, or the second hand.
function pickKind(kind) {
  const list = battle.active.abilities.filter((a) => a.kind === kind);
  if (list.length === 1) choose(list[0].id);
  else if (list.includes(aiming?.ability)) confirmAim();
  else openDeck(kind);
}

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
  if (mode === 'move' && hud.deck) {
    const card = /^[1-9]$/.test(key) && hud.deckPage().list[Number(key) - 1];
    if (card) choose(card.id);
    else if (key === 'arrowright' || key === 'pagedown') hud.turnPage(1);
    else if (key === 'arrowleft' || key === 'pageup') hud.turnPage(-1);
    else if (key === 'escape') cancel();
    else if (key === 'm') startMove();
    else return;
  } else if (key >= '1' && key <= '4') pickKind(Object.keys(KIND)[Number(key) - 1]);
  else if (key === '5') doWait();
  else if (key === '6') wholeField();
  else if (key === 'm') walking ? cancel() : startMove();
  else if (key === 'escape') cancel();
  else if (mode !== 'aim') return;
  else if (key === 'tab') nextTarget(e.shiftKey ? -1 : 1);
  else if (key === 'q') toggleLock();
  else if (key === 'enter' && !onButton) confirmAim();
  else return;
  e.preventDefault();
});

// ---- Panels ----

const flow = new Flow(data, {
  battle: startBattle,
  guard,
  panel: (name) => {
    if (name === 'help') return hud.panel(null), toggleHelp();
    if (name) mode = 'panel';
    hud.panel(name);
  },
});
$('leave').addEventListener('click', leaveBattle);
// Asks twice, because nothing brings the progress back.
let sure = false;
$('reset').addEventListener('click', () => {
  if (sure) return flow.reset();
  sure = true;
  $('reset').textContent = 'Really delete all?';
});
$('closehelp').addEventListener('click', toggleHelp);
$('zoom').addEventListener('click', () => {
  hud.setZoom(!hud.zoom);
  layout();
  if (mode === 'move') enterMove();
});
$('recover').addEventListener('click', () => leaveBattle());

// Behind the menu lies a battlefield.
setUpBattle(new Battle(data, 0, createParty(data), createRng(1)), { stage: 1, kind: 'Battle' });
flow.menu();

// Handles for the automatic browser tests; not included in a Release build.
if (__CHANNEL__ !== 'release') {
  window.projectT = {
    view,
    data,
    hud,
    flow,
    // Straight into a battle: the number of an older battle or an encounter, without a run around it.
    startBattle: (at, party = createParty(data), seed = 1) => startBattle(new Battle(data, at, party, createRng(seed)), { stage: 1, kind: 'Battle' }),
    // Replaces the bag of the run: [element, level] for each gem, all with ATK +5.
    setBag(list) {
      const { party } = flow.run.state;
      party.bag = list.map(([el, level], i) => ({ id: 1000 + i, el, level, greater: false, stats: [{ stat: 'ATK', v: 5, percent: false }] }));
      party.nextGem = 2000;
      if (hud.openPanel === 'gems') flow.openGems();
    },
    // A new run without the story, on the gem screen.
    openGems() {
      flow.begin(1);
      flow.openGems();
    },
    get party() { return flow.run?.state.party; },
    createParty: () => createParty(data),
    planTurn: () => planTurn(battle),
    get battle() { return battle; },
    get mode() { return mode; },
    get walking() { return walking; },
    get waitedJustNow() { return waitedJustNow(); },
  };
}
