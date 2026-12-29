'use strict';

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../engine.js'));
  else root.BastionResearch = factory(root.Bastion);
})(globalThis, function (engine) {
  const { SCENARIOS, CARDS, TOWER_HP, simulate, DEFENSE } = engine;

  const BUDGETS = [3, 5, 8];
  const SLOTS = [0.5, 2.0];
  const EPSILON = 0.30;

  // One position per card on each lane. Index 0 always means "pass this slot".
  const positions = {
    lure: [6, 9], guard: [4, 9], bow: [5, 12], coil: [6, 11],
    bomb: [3, 11], blade: [4, 10], pulse: [4, 8],
  };
  const actions = [null, ...Object.entries(positions).flatMap(([id, [x, y]]) =>
    [x, 16 - x].map(col => ({ id, x: col, y }))
  )];

  // Integer HP loss in [0, 2*TOWER_HP], total spend in [0,10].
  // Within one fixed attack, minimizing spend maximizes the elixir trade.
  function reward({ cleared, damage, spent }) {
    const remaining = 2 * TOWER_HP - damage;
    const clearBonus = cleared ? 2 * TOWER_HP + 1 : 0;
    return 11 * (remaining + clearBonus) + (10 - spent);
  }

  function makeTask({ id, attack }, budget, deck = DEFENSE) {
    const cost = a => a ? CARDS[a.id].cost : 0;
    const first = actions.filter(a => !a || (deck.includes(a.id) && cost(a) <= budget));
    const second = first.map(a => first.filter(b =>
      !b || (a?.id !== b.id && cost(a) + cost(b) <= budget)
    ));
    const cache = new Map();

    function rollout(i, j) {
      const key = i + '/' + j;
      if (!cache.has(key)) {
        const plan = [first[i], second[i][j]]
          .flatMap((a, slot) => a ? [{ ...a, at: SLOTS[slot] }] : []);
        const { damage, spent, trade, cleared } = simulate({ attack, plan, budget, record: false });
        const outcome = { plan, damage, spent, trade, cleared };
        cache.set(key, { ...outcome, reward: reward(outcome) });
      }
      return cache.get(key);
    }
    return { id, budget, second, rollout, calls: () => cache.size };
  }

  function randomStream(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function best(q) {
    return q.indexOf(Math.max(...q));
  }

  // Each task is a separate block of the table. Transitions are deterministic.
  // Q starts at 0 (lower bound). Forward TD updates use alpha=gamma=1.
  function train(task, episodes, seed) {
    const rng = randomStream(seed);
    const q0 = task.second.map(() => 0);
    const q1 = task.second.map(row => row.map(() => 0));
    function choose(q) {
      if (rng() < EPSILON) return Math.floor(rng() * q.length);
      const max = Math.max(...q);
      const ties = q.flatMap((v, i) => v === max ? [i] : []);
      return ties[Math.floor(rng() * ties.length)];
    }
    for (let k = 0; k < episodes; k++) {
      const i = choose(q0);
      q0[i] = Math.max(...q1[i]); // first transition has zero immediate reward
      const j = choose(q1[i]);
      q1[i][j] = task.rollout(i, j).reward;
    }
    const i = best(q0);
    return { i, j: best(q1[i]), trainCalls: task.calls() };
  }

  function metrics(r, optimum) {
    const clean = r.cleared && r.damage === 0;
    return {
      clean: Number(clean), cleanProfit: Number(clean && r.trade > 0),
      damage: r.damage, trade: r.trade, optimal: Number(r.reward === optimum),
    };
  }

  function mean(rows) {
    return Object.fromEntries(Object.keys(rows[0]).map(key =>
      [key, rows.reduce((s, row) => s + row[key], 0) / rows.length]
    ));
  }

  function evaluate(task, episodes, seed) {
    // No enumeration or baseline calls before training.
    const { i, j, trainCalls } = train(task, episodes, seed);
    const learned = task.rollout(i, j);
    const rows = task.second.map((row, a) => row.map((_, b) => task.rollout(a, b)));
    const greedyFirst = best(rows.map(row => row[0].reward));
    const pick = arr => arr[best(arr.map(r => r.reward))];
    const oracle = pick(rows.flat());
    const score = r => metrics(r, oracle.reward);
    const policies = {
      pass: rows[0][0], greedy: pick(rows[greedyFirst]), q: learned, oracle,
    };
    // Exact expectation for uniform sampling among legal actions at each slot.
    const uniform = mean(rows.map(row => mean(row.map(score))));
    return {
      scenario: task.id, budget: task.budget, seed, trainCalls,
      greedyCalls: rows.length + rows[greedyFirst].length - 1, candidates: task.calls(),
      policies, scores: {
        pass: score(policies.pass), uniform, greedy: score(policies.greedy),
        q: score(learned), oracle: score(oracle),
      },
    };
  }

  function run({ episodes = 128, seed = 42 } = {}) {
    if (!Number.isSafeInteger(episodes) || episodes < 1)
      throw new Error('--episodes must be a positive integer');
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
      throw new Error('--seed must be an unsigned 32-bit integer');
    const tasks = SCENARIOS.flatMap((s, k) => BUDGETS.map((budget, b) =>
      evaluate(makeTask(s, budget), episodes, (seed + k * BUDGETS.length + b) >>> 0)
    ));
    const scores = Object.fromEntries(Object.keys(tasks[0].scores).map(name =>
      [name, mean(tasks.map(t => t.scores[name]))]
    ));
    return { episodes, seed, epsilon: EPSILON, slots: SLOTS, scores, tasks };
  }

  return { makeTask, reward, train, evaluate, run };
});

if (typeof module !== 'undefined' && require.main === module) {
  const { parseArgs } = require('node:util');
  const { run } = module.exports;
  const { values } = parseArgs({ options: {
    episodes: { type: 'string', default: '128' },
    seed: { type: 'string', default: '42' },
    json: { type: 'boolean' },
  } });
  const result = run({ episodes: Number(values.episodes), seed: Number(values.seed) });
  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const { tasks, scores, episodes, seed } = result;
    const total = k => tasks.reduce((sum, t) => sum + t[k], 0);
    console.log(`${tasks.length} tasks · ${episodes} episodes/task · seed ${seed}`);
    console.log(`Distinct plans · Q training ${total('trainCalls')} · greedy ${total('greedyCalls')} · exhaustive ${total('candidates')}`);
    const pct = v => (100 * v).toFixed(1) + '%';
    console.table(Object.fromEntries(Object.entries(scores).map(([name, s]) =>
      [name, { clean: pct(s.clean), 'clean+profit': pct(s.cleanProfit),
        damage: s.damage.toFixed(2), trade: s.trade.toFixed(2), optimal: pct(s.optimal) }]
    )));
  }
}
