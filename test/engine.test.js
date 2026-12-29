'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SCENARIOS, CARDS, HZ, TOWER_HP, REGEN, action, cost, validate, simulate
} = require('../engine.js');

const ram = action('ram', 0, 4, 4);
const flock = action('flock', 0, 4, 4);
const pulse = action('pulse', 1, 4, 7);
const replay = (attack, plan) => simulate({ attack, plan, record: true });

test('reject illegal cards, cells, duplicate buildings, times, and budgets before simulation', () => {
  const lure = action('lure', 0, 1, 7);
  assert.equal(validate({ attack: [ram], plan: [lure, action('guard', 0.5, 15, 14)] }), null);
  for (const input of [
    { attack: [] }, { attack: [lure] }, { attack: [action('ram', 0, 4, 6)] },
    { plan: [ram] }, { plan: [lure, action('lure', 1, 5, 8)] },
    { plan: [lure, action('coil', 1, 1, 7)] }, { plan: [lure, action('guard', 0.4, 1, 8)] },
    { plan: [action('bow', 0.01, 1, 8)] }, { plan: [action('bow', 0, 4, 14)] },
    { plan: [action('bow', 0, 8, 6)] }, { plan: [action('bow', 0, 16, 8)] },
    { budget: 0 }, { budget: 11 }, { budget: NaN }
  ]) {
    const config = { attack: [ram], ...input };
    assert.ok(validate(config), JSON.stringify(input));
    assert.throws(() => simulate(config), RangeError);
  }
});

test('one tick of regeneration can matter, and waiting at the cap cannot bank more than 10', () => {
  const early = at => validate({ attack: [ram], budget: 1, plan: [action('lure', at, 5, 8)] });
  assert.ok(early(REGEN - 1 / HZ));
  assert.equal(early(REGEN), null);
  // 4 + 4 + 3 requires a full extra point after the first placement.
  const late = at => validate({ attack: [ram], budget: 10, plan: [
    action('coil', 8, 5, 10), action('blade', 8.5, 4, 8), action('guard', at, 4, 7)
  ] });
  assert.ok(late(9));
  assert.equal(late(8 + REGEN), null);
});

test('all preset outcomes agree with recorded shots, HP, deployments and final state', () => {
  for (const { id, attack } of SCENARIOS) {
    const plan = [action('coil', 0, 8, 12)];
    const { frames, events, ...result } = replay(attack, plan);
    const quick = simulate({ attack, plan });
    assert.deepEqual(quick, { ...result, frames: [], events: [] }, id);
    assert.equal(frames.length, Math.round(result.duration * HZ) + 1, id);
    const last = frames.at(-1);
    assert.deepEqual(last.towers, result.towers);
    assert.equal(last.spent, result.spent);
    assert.equal(result.damage, 2 * TOWER_HP - last.towers[0] - last.towers[1]);
    assert.equal(result.damage, events.filter(e => e.type === 'damage').reduce((n, e) => n + e.amount, 0));
    const deployed = events.filter(e => e.type === 'deploy');
    assert.equal(result.enemySpent, cost(deployed.filter(e => e.team === 'red')));
    assert.equal(result.spent, cost(deployed.filter(e => e.team === 'blue')));
    assert.equal(result.trade, result.enemySpent - result.spent);
    assert.ok(frames.some(f => f.shots.length > 0));
    if (result.cleared) assert.ok(last.units.every(u => u.team === 'blue'));
  }
});

test('tower damage counts actual HP lost, including a lethal hit with overkill', () => {
  const result = replay([action('brute', 0, 4, 4)], []);
  assert.equal(result.towers[0], 0);
  const hits = result.events.filter(e => e.type === 'damage' && e.x === 4);
  assert.equal(hits.reduce((sum, e) => sum + e.amount, 0), TOWER_HP);
  assert.equal(result.events.filter(e => e.type === 'down' && e.id === 'tower' && e.x === 4).length, 1);
});

test('a clean spell clear ends the wave and charges only the cards already played', () => {
  const result = replay([flock], [pulse, action('guard', 15, 4, 10)]);
  assert.ok(result.cleared);
  assert.equal(result.duration, pulse.at);
  assert.equal(result.damage, 0);
  assert.equal(result.played, 1);
  assert.equal(result.spent, CARDS.pulse.cost);
  assert.equal(result.trade, CARDS.flock.cost - CARDS.pulse.cost);
  const down = result.events.filter(e => e.type === 'down' && e.id === 'flock');
  assert.equal(down.length, CARDS.flock.count);
  assert.ok(down.every(e => e.at === pulse.at));
});

test('an empty field between enemy deployments does not terminate the wave', () => {
  const later = action('ram', 8, 12, 3);
  const result = replay([flock, later], [pulse]);
  assert.ok(result.frames[2 * HZ].units.every(u => u.team === 'blue'));
  assert.ok(result.frames[later.at * HZ].units.some(u => u.id === later.id));
  assert.equal(result.enemySpent, cost([flock, later]));
  assert.ok(result.duration > later.at);
});

test('ground splash cannot fire on flying units, while the bow can', () => {
  const result = replay([flock], [action('bomb', 0, 4, 7), action('bow', 0.5, 4, 9)]);
  const shots = result.frames.flatMap(f => f.shots);
  assert.ok(shots.some(s => s.id === 'bow'));
  assert.ok(!shots.some(s => s.id === 'bomb'));
});

test('the ram ignores infantry but turns toward a nearby active lure', () => {
  const lure = replay([ram], [action('lure', 0, 7, 9)]);
  const guard = replay([ram], [action('guard', 0, 7, 9)]);
  const target = frame => {
    const attacker = frame.units.find(u => u.id === 'ram');
    return frame.units.find(u => u.uid === attacker.target)?.id;
  };
  assert.equal(target(lure.frames[0]), 'tower');
  assert.equal(target(lure.frames[HZ]), 'lure');
  assert.equal(target(guard.frames[HZ]), 'tower');
  assert.ok(lure.frames[HZ].units.find(u => u.id === 'ram').x > ram.x);
});

test('a stunned unit takes spell damage but cannot move for one second', () => {
  const { frames } = replay([ram], [pulse]);
  const attacker = tick => frames[tick].units.find(u => u.id === ram.id);
  const start = pulse.at * HZ;
  assert.equal(attacker(start).hp, CARDS.ram.hp - CARDS.pulse.hit);
  for (let i = start; i < start + HZ; ++i) {
    assert.ok(attacker(i).stunned);
    assert.equal(attacker(i).y, attacker(start).y);
  }
  assert.equal(attacker(start + HZ).stunned, false);
  assert.ok(attacker(start + HZ + 1).y > attacker(start).y);
});
