'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SCENARIOS, CARDS, TOWER_HP } = require('../engine.js');
const { makeTask, reward, train, evaluate, run } = require('./benchmark.js');

test('clearing dominates damage, and one HP dominates ten elixir', () => {
  const score = (cleared, damage, spent) => reward({ cleared, damage, spent });
  assert.ok(score(true, 2 * TOWER_HP, 10) > score(false, 0, 0));
  assert.ok(score(true, 0, 10) > score(true, 1, 0));
  assert.ok(score(true, 0, 5) > score(true, 0, 6));
});

test('all sampled plans are legal and distinct, with a pass at either slot', () => {
  const task = makeTask(SCENARIOS[0], 8);
  const seen = new Set();
  task.second.forEach((row, i) => row.forEach((_, j) => {
    const { plan, spent, damage } = task.rollout(i, j);
    const cost = plan.reduce((sum, a) => sum + CARDS[a.id].cost, 0);
    assert.ok(cost <= 8 && spent <= cost);
    assert.ok(Number.isInteger(damage) && damage >= 0 && damage <= 2 * TOWER_HP);
    assert.equal(plan.length, new Set(plan.map(a => a.id)).size);
    assert.deepEqual(plan.map(a => a.at), [i && 0.5, j && 2].filter(Boolean));
    assert.ok(plan.every(a => a.x >= 1 && a.x <= 15 && a.y >= 7 && a.y < 14));
    seen.add(JSON.stringify(plan));
  }));
  const before = task.calls();
  assert.equal(before, seen.size);
  assert.deepEqual(task.rollout(0, 0).plan, []);
  assert.equal(task.calls(), before);
});

test('training is reproducible and cannot read more than one outcome per episode', () => {
  const fresh = () => makeTask(SCENARIOS[0], 8);
  const policy = train(fresh(), 16, 314);
  assert.deepEqual(policy, train(fresh(), 16, 314));
  assert.ok(policy.trainCalls > 0 && policy.trainCalls <= 16);
  const { policies, scores } = evaluate(fresh(), 128, 314);
  for (const outcome of Object.values(policies)) {
    assert.ok(outcome.reward <= policies.oracle.reward);
  }
  assert.equal(scores.oracle.optimal, 1);
  assert.ok(scores.uniform.cleanProfit <= scores.uniform.clean);
});

test('rejects invalid benchmark settings', () => {
  assert.throws(() => run({ episodes: -1 }), /episodes/);
  assert.throws(() => run({ seed: 1.5 }), /seed/);
});

test('Q backs up a two-card combination even when its first card alone scores poorly', () => {
  const returns = [[0, 4], [2, 10], [6, 3]];
  const task = {
    second: returns,
    rollout: (i, j) => ({ reward: returns[i][j] }),
    calls: () => 0,
  };
  const { i, j } = train(task, 512, 42);
  assert.deepEqual([i, j], [1, 1]);
});
