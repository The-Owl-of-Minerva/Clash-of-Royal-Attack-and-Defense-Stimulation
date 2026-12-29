'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SCENARIOS, CARDS, simulate, validate, action } = require('../engine.js');
const { search, compare, classify } = require('../planner.js');
const { makeTask, evaluate } = require('../research/benchmark.js');

test('the planner orders clean defenses by trade, with clearing and damage taking precedence', () => {
  const base = { damage: 0, trade: 1, duration: 10, cleared: true, plan: [] };
  assert.ok(compare(base, { ...base, trade: 3, damage: 1 }) < 0);
  assert.ok(compare(base, { ...base, trade: 3, cleared: false }) < 0);
  assert.ok(compare(base, { ...base, trade: -1 }) < 0);
  assert.ok(compare(base, { ...base, duration: 11 }) < 0);
});

test('every preset has reproducible, legal alternatives and a no-play comparison', () => {
  for (const scene of SCENARIOS) {
    const { results, baseline } = search(scene);
    assert.ok(results.includes(baseline));
    assert.equal(baseline.plan.length, 0);
    assert.ok(results.length >= 2 && results.length <= 5);
    for (const [i, result] of results.entries()) {
      if (i) assert.ok(compare(results[i-1], result) <= 0);
      const config = { attack: scene.attack, plan: result.plan };
      assert.equal(validate(config), null);
      const replay = simulate({ ...config, record: true });
      for (const key of ['damage', 'trade', 'spent', 'duration', 'cleared', 'played']) {
        assert.equal(result[key], replay[key], scene.id+' '+key);
      }
      assert.equal(result.played, result.plan.length);
    }
  }
});

test('both algorithms respect the selected deck and limited budget', () => {
  const config = { ...SCENARIOS[2], budget: 1, deck: ['guard','bomb'] };
  const study = evaluate(makeTask(config, config.budget, config.deck), 16, 42);
  const all = [...search(config).results, ...Object.values(study.policies)];
  for (const { plan } of all) {
    assert.equal(validate({ ...config, plan }), null);
    assert.ok(plan.every(a => config.deck.includes(a.id)));
  }
  assert.equal(study.candidates, 1);
});

test('a custom wave is classified and simulated from its cards without needing a scenario ID', () => {
  const attack = [action('airship', 0, 13, 2), action('pack', 3.5, 3, 4)];
  const info = classify(attack);
  assert.ok(info.split && info.air && info.siege);
  const {results, enemyCost} = search({attack, budget: 4, deck: ['coil','lure','pulse']});
  assert.equal(enemyCost, CARDS.airship.cost+CARDS.pack.cost);
  assert.ok(results[0].plan.length);
});

test('the opening example in the README is an actual rollout, including the removal study', () => {
  const {attack} = SCENARIOS.find(s => s.id === 'pincer');
  const plan = [action('bomb',0,8,12),action('lure',2,8,10)];
  const run = plan => simulate({attack,plan,budget:6});
  const r = run(plan);
  assert.ok(r.cleared);
  assert.deepEqual([r.damage,r.trade,r.duration],[0,3,6.9]);
  assert.deepEqual([run([]),run([plan[0]]),run([plan[1]])].map(r=>r.damage),[3013,1306,1935]);
});
