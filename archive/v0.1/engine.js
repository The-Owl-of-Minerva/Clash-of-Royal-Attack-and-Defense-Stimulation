// Bastion Lab · deterministic single-wave simulator. All balance values are experimental.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Bastion = api;
})(globalThis, function () {
  'use strict';
  const TOWER_HP = 1800, HZ = 10, LIMIT = 32, REGEN = 2.5;
  // Movement is in cells / second. Hit intervals and delays are in seconds.
  function unit(name, cost, hp, hit, interval, range, speed, tags, note, extra = {}) {
    return { name, cost, hp, hit, interval, range, speed, tags, note, count: 1, sight: 4.5, ...extra };
  }
  const CARDS = {
    ram: unit('攻城冲车', 4, 1010, 235, 1.3, 0.8, 1.95, '突进 · 锁建筑', '只攻击建筑，可用中置建筑改变路径。', { structures: true }),
    brute: unit('重甲前锋', 5, 1870, 214, 1.4, 0.9, 0.99, '重甲 · 锁建筑', '高耐久、低移速，适合用高单伤单位拦截。', { structures: true }),
    dart: unit('飞矢手', 3, 335, 90, 0.9, 4.2, 1.32, '远程 · 对空', '隔着前排输出，会优先攻击近处目标。', { antiAir: true, sight: 5.4 }),
    flock: unit('飞行群', 3, 174, 55, 0.8, 0.9, 1.7, '空中 · 三体', '三只飞翼，只能被对空攻击或震荡波命中。', { air: true, count: 3 }),
    pack: unit('突击群', 3, 177, 76, 0.8, 0.8, 1.82, '近战 · 四体', '四名近战单位，密集时容易被范围伤害清除。', { count: 4 }),
    airship: unit('浮空艇', 5, 1280, 381, 1.8, 1.0, 1.23, '空中 · 锁建筑', '只攻击建筑。对空输出或中置牵引能拖延它。', { air: true, structures: true }),
    lure: unit('引力桩', 2, 655, 0, 0, 0, 0, '建筑 · 牵引', '八格内吸引锁定建筑的单位，自身不攻击。', { building: true }),
    guard: unit('盾卫', 3, 1180, 116, 1.0, 0.9, 1.36, '地面 · 承伤', '吸收近战和远程伤害，无法拦住只攻击建筑的单位。'),
    bow: unit('长弓手', 3, 340, 110, 0.8, 5.1, 1.26, '远程 · 对空', '在安全位置持续攻击地面或空中目标。', { antiAir: true, sight: 6 }),
    coil: unit('电磁塔', 4, 830, 126, 0.8, 5.0, 0, '建筑 · 对空', '固定火力点，可吸引攻城单位并对空射击。', { building: true, antiAir: true, sight: 5 }),
    bomb: unit('爆弹手', 2, 300, 154, 1.3, 3.9, 1.35, '远程 · 溅射', '对目标周围 1.7 格内的地面单位造成等额伤害。', { splash: 1.7, sight: 5 }),
    blade: unit('破甲手', 4, 745, 322, 1.2, 0.94, 1.68, '近战 · 单体', '近身单次伤害高，优先处理地面重甲。'),
    pulse: { name: '震荡波', cost: 2, hit: 205, range: 2.3, spell: true, antiAir: true, tags: '法术 · 对空', note: '立即命中半径 2.3 格内的敌人，眩晕 1 秒。' },
    tower: unit('守卫塔', 0, TOWER_HP, 82, 0.9, 5.6, 0, '建筑 · 对空', '射程 5.6 格，自动攻击最近的敌人。', { antiAir: true, building: true, sight: 5.6 })
  };
  const DEFENSE = ['lure', 'guard', 'bow', 'coil', 'bomb', 'blade', 'pulse'];
  const OFFENSE = ['ram', 'brute', 'dart', 'flock', 'pack', 'airship'];
  const action = (id, at, x, y) => ({ id, at, x, y });
  const SCENARIOS = [
    { id: 'rush', name: '冲车掩护', type: '单路突进', attack: [action('ram', 0, 4, 4), action('dart', 0.5, 4, 2)] },
    { id: 'tank', name: '重甲推进', type: '前排掩护', attack: [action('brute', 0, 4, 4), action('dart', 1, 4, 2)] },
    { id: 'air', name: '空中突袭', type: '空中集群', attack: [action('airship', 0, 4, 4), action('flock', 1.5, 4, 2)] },
    { id: 'swarm', name: '人海快攻', type: '密集近战', attack: [action('pack', 0, 4, 4), action('dart', 1, 4, 2)] },
    { id: 'pincer', name: '双路夹击', type: '两路分推', attack: [action('ram', 0, 4, 4), action('pack', 0.5, 12, 4)] },
    { id: 'mixed', name: '地空协同', type: '混合推进', attack: [action('brute', 0, 4, 4), action('flock', 1, 4, 3)] },
    { id: 'relay', name: '错峰强攻', type: '连续施压', attack: [action('ram', 0, 4, 4), action('airship', 3, 12, 3)] },
    { id: 'solo', name: '单车试探', type: '单体突进', attack: [action('ram', 0, 4, 4)] }
  ];
  const cost = list => list.reduce((n, a) => n + CARDS[a.id].cost, 0);
  const tick = seconds => Math.round(seconds * HZ);
  const sq = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const onTower = (x, y) => (x === 4 || x === 12) && y === 14;
  function validate({ attack, plan = [], budget = 6 }) {
    if (!Number.isInteger(budget) || budget < 1 || budget > 10) return '初始费用应为 1 到 10 的整数';
    for (const [list, defending] of [[attack, false], [plan, true]]) {
      if (!Array.isArray(list) || (!defending && !list.length)) return '至少需要一张进攻牌';
      const used = new Set(), buildings = new Set();
      let balance = defending ? budget : 10, prev = 0;
      for (const a of list) {
        if (!a || !(defending ? DEFENSE : OFFENSE).includes(a.id)) return '卡牌类型不合法';
        if (used.has(a.id)) return '同一张牌每波只能使用一次';
        if (!Number.isFinite(a.at) || a.at < 0 || a.at > 16 || Math.abs(a.at * HZ - tick(a.at)) > 1e-7) return '时间范围 0 到 16 秒，精度 0.1 秒';
        if (used.size && tick(a.at) - prev < 5) return '请按时间排列，同方下牌间隔至少 0.5 秒';
        if (!Number.isInteger(a.x) || !Number.isInteger(a.y) || a.x < 1 || a.x > 15 ||
          (defending ? a.y < 7 || a.y > 14 || onTower(a.x, a.y) : a.y < 0 || a.y > 5)) return '落点超出可部署区域或与守卫塔重叠';
        if (CARDS[a.id].building) {
          const cell = a.y * 16 + a.x;
          if (buildings.has(cell)) return '两座建筑不能叠放';
          buildings.add(cell);
        }
        balance = Math.min(10, balance + (tick(a.at) - prev) / (REGEN * HZ)) - CARDS[a.id].cost;
        if (balance < -1e-8) return a.at.toFixed(1) + ' 秒时' + (defending ? '我方' : '对手') + '费用不足';
        used.add(a.id);
        prev = tick(a.at);
      }
    }
    return null;
  }

  function simulate({ attack, plan = [], budget = 6, record = false }) {
    const error = validate({ attack, plan, budget });
    if (error) throw new RangeError(error);
    let now = 0, uid = 0, ai = 0, di = 0, spent = 0;
    let units = [];
    const events = [], frames = [], moves = [], hits = [];
    function spawn(id, team, x, y) {
      const c = CARDS[id];
      // Four-point diamond for groups. Spawn position denotes the formation centre.
      const offsets = c.count === 4 ? [[-.6, 0], [.6, 0], [0, .55], [0, -.55]] :
        c.count === 3 ? [[-.6, 0], [.6, 0], [0, .65]] : [[0, 0]];
      for (const [dx, dy] of offsets) units.push({
        uid: ++uid, id, team, c, x: x + dx, y: Math.max(0, y + dy), hp: c.hp,
        ready: now + (team === 'blue' && id !== 'tower' ? 5 : 0), stun: 0,
        next: now, target: 0
      });
    }
    spawn('tower', 'blue', 4, 14);
    spawn('tower', 'blue', 12, 14);
    const towers = units.slice();
    function deploy(a, team) {
      if (record) events.push({ ...a, type: 'deploy', team });
      const c = CARDS[a.id];
      if (!c.spell) return spawn(a.id, team, a.x, a.y);
      for (const u of units) if (u.team !== team && sq(u, a) <= c.range ** 2) {
        u.hp = Math.max(0, u.hp - c.hit);
        u.stun = now + HZ;
      }
    }
    function targetFor(u) {
      let best, score = Infinity;
      for (const v of units) {
        if (v.team === u.team || v.hp <= 0 || now < v.ready) continue;
        if (v.c.air && !u.c.antiAir || u.c.structures && !v.c.building) continue;
        let d = sq(u, v);
        if (u.c.structures) {
          if (v.id === 'lure' && d <= 64) d *= 0.25;
          else if (v.id !== 'tower' && d > 36) continue;
        } else if (v.id !== 'tower' && d > u.c.sight ** 2) continue;
        if (d < score) { score = d; best = v; }
      }
      return best;
    }
    function logDeaths() {
      if (record) for (const u of units) if (u.hp <= 0) {
        events.push({ at: now / HZ, type: 'down', id: u.id, team: u.team, x: u.x, y: u.y });
      }
      units = units.filter(u => u.hp > 0);
    }
    let cleared = false;
    for (now = 0; now <= LIMIT * HZ; now++) {
      while (ai < attack.length && tick(attack[ai].at) === now) deploy(attack[ai++], 'red');
      while (di < plan.length && tick(plan[di].at) === now) {
        spent += CARDS[plan[di].id].cost;
        deploy(plan[di++], 'blue');
      }
      if (units.some(u => u.hp <= 0)) logDeaths();
      moves.length = hits.length = 0;
      // Select targets from one common snapshot, then resolve hits simultaneously.
      for (const u of units) {
        u.target = 0;
        if (u.ready > now || u.stun > now || !u.c.hit) continue;
        const v = targetFor(u);
        if (!v) continue;
        u.target = v.uid;
        const d = Math.sqrt(sq(u, v));
        if (d <= u.c.range + 1e-7) {
          if (u.next <= now) {
            hits.push({ u, v });
            u.next = now + tick(u.c.interval);
          }
        } else if (u.c.speed) {
          const ratio = Math.min(u.c.speed / HZ, d - u.c.range) / d;
          moves.push({ u, dx: (v.x - u.x) * ratio, dy: (v.y - u.y) * ratio });
        }
      }
      const shots = record ? [] : null;
      for (const { u, v } of hits) {
        if (record) shots.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, team: u.team, id: u.id });
        if (record && v.id === 'tower' && v.hp > 0) events.push({
          type: 'damage', at: now / HZ, id: u.id, x: v.x, amount: Math.min(v.hp, u.c.hit)
        });
        v.hp = Math.max(0, v.hp - u.c.hit);
        if (u.c.splash) for (const w of units) {
          if (w !== v && w.team !== u.team && !w.c.air && sq(v, w) <= u.c.splash ** 2) w.hp = Math.max(0, w.hp - u.c.hit);
        }
      }
      if (units.some(u => u.hp <= 0)) logDeaths();
      if (record) frames.push({
        time: now / HZ, shots, spent, towers: towers.map(t => t.hp),
        units: units.map(u => ({
          uid: u.uid, id: u.id, team: u.team, x: u.x, y: u.y, hp: u.hp,
          ready: now >= u.ready, stunned: now < u.stun, target: u.target
        }))
      });
      cleared = ai === attack.length && !units.some(u => u.team === 'red');
      if (cleared || !towers.some(t => t.hp > 0) || now === LIMIT * HZ) break;
      for (const { u, dx, dy } of moves) { u.x += dx; u.y += dy; }
    }
    const damage = 2 * TOWER_HP - towers[0].hp - towers[1].hp;
    const enemySpent = cost(attack.slice(0, ai));
    return { damage, spent, enemySpent, trade: enemySpent - spent, duration: now / HZ, cleared,
      played: di, towers: towers.map(t => t.hp), frames, events };
  }
  return { TOWER_HP, HZ, LIMIT, REGEN, SCENARIOS, CARDS, OFFENSE, DEFENSE, action, cost, validate, simulate };
});
