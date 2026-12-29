// Bounded planning over a known enemy script. No tables of hard-coded answers.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./engine.js'));
  else root.BastionPlanner = factory(root.Bastion);
})(globalThis, function (engine) {
  'use strict';
  const { DEFENSE, CARDS, action, validate, simulate, cost } = engine;
  function compare(a, b) {
    return Number(b.cleared) - Number(a.cleared) || a.damage - b.damage ||
      b.trade - a.trade || a.duration - b.duration || a.plan.length - b.plan.length;
  }
  const compact = ({ damage, spent, trade, cleared, duration, played, enemySpent, towers }) =>
    ({ damage, spent, trade, cleared, duration, played, enemySpent, towers });

  function classify(attack) {
    const ids = attack.map(a => a.id);
    const split = attack.some(a => a.x < 8) && attack.some(a => a.x > 8);
    const air = ids.filter(id => CARDS[id].air).length;
    const siege = ids.some(id => CARDS[id].structures);
    const group = ids.some(id => CARDS[id].count > 1);
    const late = attack.at(-1).at - attack[0].at >= 2.5;
    const type = split ? (late ? '错峰分推' : '双路压制') : air ?
      (air === ids.length ? '空中进攻' : '地空协同') : siege ?
      (ids.includes('dart') ? '前排掩护' : '建筑突袭') : group ? '集群突进' : '远程消耗';
    const reasoning = [];
    if (split) reasoning.push(late ? '两路有时间差，可以复用中区火力。' : '两路同时受压，注意另一座塔的防线。');
    if (air) reasoning.push('飞行单位会越过地面近战，需要对空火力。');
    if (siege) reasoning.push('攻城单位只追建筑，中置建筑可以改变行进路线。');
    if (group && !air) reasoning.push('密集近战适合用溅射或范围法术处理。');
    if (ids.includes('dart')) reasoning.push(siege ? '后排射手会持续输出，留意其射程。' : '远程单位接近时，用前排吸收伤害。');
    return { type, reasoning: reasoning.join(''), split, siege, air };
  }

  // Build time/position anchors for each lane. Spells follow an undefended trajectory.
  function anchors(attack, deck, baseline) {
    const choices = new Map();
    function add(id, at, x, y) {
      if (at > 16 || at < 0) return;
      at = Math.round(at * 10) / 10;
      const a = action(id, at, Math.min(15, Math.max(1, x)), Math.min(13, Math.max(7, y)));
      choices.set([id, at, a.x, a.y].join(':'), a);
    }
    const fronts = new Map();
    for (const a of attack) {
      const lane = a.x <= 8 ? 4 : 12;
      if (!fronts.has(lane) || a.at - fronts.get(lane) >= 2.5) {
        fronts.set(lane, a.at);
        const sign = lane === 4 ? 1 : -1;
        const x = Math.round((lane + a.x) / 2);
        const reach = a.at + (7 - a.y) / CARDS[a.id].speed;
        for (const id of deck) {
          if (id === 'pulse') continue;
          const sites = CARDS[id].building ?
            [[8, 12], [lane + 2 * sign, 9], [8, 10], [x, 9]] :
            CARDS[id].range > 2 ?
            [[lane + 1 * sign, 12], [8, 12], [lane - sign, 10], [x, 8]] :
            [[x, 7], [lane, 10], [lane + 2 * sign, 9], [lane, 12]];
          for (const [cx, cy] of sites) {
            for (const t of [a.at, Math.max(0.5, Math.round(reach * 2) / 2), Math.round(reach) + 1.5]) add(id, t, cx, cy);
          }
        }
      }
    }
    if (deck.includes('pulse')) for (let i = 5; i < baseline.frames.length && i <= 160; i += 10) {
      const seen = new Set();
      for (const u of baseline.frames[i].units) {
        if (u.team !== 'red' || u.y < 4.8 || seen.has(u.id)) continue;
        seen.add(u.id);
        add('pulse', i / 10, Math.round(u.x), Math.round(u.y));
      }
    }
    return Array.from(choices.values());
  }

  function search({ attack, budget = 6, deck = DEFENSE, width = 9, depth = 3 }) {
    const base = simulate({ attack, budget, record: true });
    if (deck.some(id => !DEFENSE.includes(id))) throw new RangeError('存在未知防守牌');
    const options = anchors(attack, deck, base);
    const baseline = { plan: [], ...compact(base) };
    let beam = [baseline];
    const all = [baseline], visited = new Set();
    for (let d = 1; d <= depth; d++) {
      const next = [];
      for (const prefix of beam) {
        if (prefix.cleared && prefix.damage === 0) continue;
        for (const a of options) {
          if (prefix.plan.some(b => b.id === a.id || Math.abs(b.at - a.at) < 0.4999)) continue;
          // Insert, rather than only append, so a prefix can get earlier support.
          const plan = prefix.plan.concat(a).sort((a, b) => a.at - b.at);
          if (validate({ attack, plan, budget })) continue;
          const key = plan.map(p => [p.id, p.at, p.x, p.y].join('.')).join('/');
          if (visited.has(key)) continue;
          visited.add(key);
          const outcome = simulate({ attack, budget, plan });
          if (outcome.played !== plan.length) continue;
          const entry = { plan, ...compact(outcome) };
          all.push(entry);
          next.push(entry);
        }
      }
      // Preserve diversity of card sets before filling the remaining beam by score.
      next.sort(compare);
      const distinct = new Map();
      for (const item of next) {
        const key = composition(item.plan);
        if (!distinct.has(key)) distinct.set(key, item);
        if (distinct.size === width) break;
      }
      beam = Array.from(distinct.values());
      for (const item of next) {
        if (beam.length >= width) break;
        if (!beam.includes(item)) beam.push(item);
      }
      if (!beam.length || all.some(o => o.cleared && !o.damage && o.spent <= (d + 1) * 2)) break;
    }
    all.sort(compare);
    const distinct = new Set(), results = [];
    for (const entry of all) {
      const key = composition(entry.plan);
      if (entry.plan.length && !distinct.has(key)) {
        distinct.add(key);
        results.push(entry);
      }
      if (results.length >= 4) break;
    }
    results.push(baseline);
    results.sort(compare);
    return { results, baseline, tested: visited.size + 1, analysis: classify(attack), enemyCost: cost(attack) };
  }
  const composition = plan => plan.map(p => p.id).sort().join(',');
  return { search, compare, classify };
});
