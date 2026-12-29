// Text-only practice. Four cards in hand, four in a FIFO draw pile.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CyclePractice = api;
})(globalThis, function () {
  'use strict';

  const decks = {
    hog: ['复仇滚木', '野猪骑士', '火枪手', '加农炮', '火球', '戈仑冰人', '冰雪精灵', '骷髅兵'],
    bait: ['哥布林飞桶', '地狱之塔', '公主', '哥布林团伙', '骑士', '火箭', '复仇滚木', '冰雪精灵']
  };
  const costs = {
    复仇滚木: 2, 野猪骑士: 4, 火枪手: 4, 加农炮: 3, 火球: 4, 戈仑冰人: 2,
    冰雪精灵: 1, 骷髅兵: 1, 哥布林飞桶: 3, 地狱之塔: 5, 公主: 3, 哥布林团伙: 3, 骑士: 3, 火箭: 6
  };
  const hints = {
    复仇滚木: ['用人海进攻前，先防对手用滚木清场。', '这时用人海施压更安全，但仍要留意其他法术。'],
    野猪骑士: ['留好拉扯建筑，别把防守费用花光。', '若打算主动施压，算一下建筑能否赶在下一只猪前回手。'],
    火枪手: ['空中推进要考虑对手的远程对空火力。', '若场上也没有火枪手，可以考虑用空军施压。'],
    加农炮: ['野猪过桥前，先考虑对手中置加农炮的拉扯。', '如果场上没有旧炮，可以考虑趁空档用野猪进攻。'],
    哥布林飞桶: ['留好小法术和对应费用，别被单张公主骗走滚木。', '处理桥头公主前，先算自己的滚木能不能赶回下一桶。'],
    地狱之塔: ['下高血量前排时，先备好打断或分散火力的牌。', '若场上也没有地狱塔，可以考虑让前排过桥。'],
    公主: ['空场时留意对手在桥头放公主抢血。', '桥头公主暂时不用预判，继续记飞桶的位置。'],
    火箭: ['避免在残血塔旁堆放高费后排。', '对手刚交过重法术，可以考虑铺开自己的后排。'],
    火球: ['后排错开站位，避免被同一发火球打中。', '对方暂时缺少火球，后排有短暂的输出机会。']
  };

  function distance(plays, target) {
    const last = plays.lastIndexOf(target);
    if (last < 0) throw new RangeError('还没见过目标牌，无法确定它是否在手');
    return Math.max(0, 4 - (plays.length - last - 1));
  }

  function minimumCycle(deck, target) {
    const cards = deck.filter(c => c !== target).sort((a, b) => costs[a] - costs[b]).slice(0, 4);
    return { cards, cost: cards.reduce((sum, c) => sum + costs[c], 0) };
  }

  // Sample the desired answer first so easy "in hand" questions cannot dominate.
  // The target must be drawable by its last play, and a previous play must leave
  // enough turns to cycle back. Random choices always come from the actual hand.
  function generate(deck, target, random = Math.random) {
    if (!Array.isArray(deck) || deck.length !== 8 || new Set(deck).size !== 8 || !deck.includes(target)) {
      throw new RangeError('需从八张不同的牌中选择目标');
    }
    const pick = n => Math.floor(random() * n);
    const n = 8 + pick(6);
    const remaining = pick(5);
    const last = remaining ? n - 1 - (4 - remaining) : pick(n - 4);
    const start = deck.filter(c => c !== target);
    for (let i = start.length - 1; i > 0; --i) {
      const j = pick(i + 1);
      [start[i], start[j]] = [start[j], start[i]];
    }
    start.splice(pick(Math.min(8, last + 4)), 0, target);
    const hand = start.slice(0, 4), pile = start.slice(4), plays = [];
    for (let i = 0; i < n; ++i) {
      const legal = hand.filter(c => c !== target || i + 5 <= last);
      const card = i === last ? target : legal[pick(legal.length)];
      const slot = hand.indexOf(card);
      if (slot < 0) throw new Error('非法手牌');
      hand[slot] = pile.shift();
      pile.push(card);
      plays.push(card);
    }
    return { start, plays, remaining: distance(plays, target) };
  }

  function explain(plays, target) {
    const last = plays.lastIndexOf(target);
    const after = plays.length - 1 - last;
    const left = distance(plays, target);
    const conclusion = left
      ? '4 − ' + after + ' = ' + left + '，还差 ' + left + ' 张。'
      : '第 ' + (last + 5) + ' 张打出后，' + target + '就已回手。';
    const hint = hints[target]?.[left ? 1 : 0] ||
      (left ? '算上对方的低费过牌，再决定是否进攻。' : '下一波交锋时，记得把这张牌算进去。');
    return '对手最后一次打出' + target + '是在第 ' + (last + 1) + ' 张，之后又出了 ' + after + ' 张。' +
      conclusion + ' ' + hint + ' 回手只说明有这张牌，能否立即打出还要看圣水。';
  }

  let active = null;
  function pause() { active?.pause(); }
  function mount(el) {
    if (active?.el === el) return;
    active?.destroy();
    let key = 'hog', target = decks.hog[0], pace = 0, round, index, selected;
    let state = 'ready', timer, right = 0, total = 0;
    const names = { hog: '经典 2.6 速猪', bait: '经典飞桶' };
    const buttons = (attr, pairs, selectedValue) => pairs.map(([value, label]) =>
      '<button type="button" data-' + attr + '="' + value + '" aria-pressed="' +
      (selectedValue === value) + '">' + label + '</button>').join('');
    const playButton = (action, label) =>
      '<button type="button" class="cy-action" data-do="' + action + '">' + label + '</button>';

    el.innerHTML = `
      <div class="cy-header">
        <div><h2>记牌盲练</h2><p>只数对手出的牌。目标牌每次打出，计数都从零重新开始。</p></div>
        <div class="cy-stat">本轮答对 <strong data-cy-stat>0 / 0</strong></div>
      </div>
      <div class="cy-grid">
        <div class="cy-setup">
          <h3>对手卡组</h3>
          <div class="cy-picks" data-cy-decks></div>
          <h3>你要记哪张牌？</h3>
          <div class="cy-picks cy-cards" data-cy-cards></div>
          <h3>出牌节奏</h3>
          <div class="cy-picks cy-tempo" data-cy-tempo></div>
          <p>练习普通八卡循环，不含镜像、技能或特殊规则。自动播放的间隔只用于记忆训练，不模拟回费。</p>
          <a href="https://royaleapi.com/blog/four-card-cycle" target="_blank" rel="noopener noreferrer">四卡循环原理 · RoyaleAPI ↗</a>
        </div>
        <div class="cy-main">
          <div class="cy-label"><span data-cy-title></span><span data-cy-counter></span></div>
          <div class="cy-body" data-cy-body aria-live="polite"></div>
        </div>
      </div>`;
    const find = name => el.querySelector('[data-cy-' + name + ']');
    const body = find('body');

    function setup() {
      clearTimeout(timer);
      state = 'ready';
      find('decks').innerHTML = buttons('deck', Object.entries(names), key);
      find('cards').innerHTML = buttons('target', decks[key].map(c => [c, c + '<small>' + costs[c] + ' 费</small>']), target);
      find('tempo').innerHTML = buttons('pace', [[0, '逐张点击'], [1600, '1.6 秒'], [900, '0.9 秒']], pace);
      render();
    }
    function reveal() {
      clearTimeout(timer);
      index++;
      state = index < round.plays.length ? 'show' : 'ask';
      render();
      if (pace && state === 'show') timer = setTimeout(reveal, pace);
    }
    function stop() {
      if (state !== 'show') return;
      clearTimeout(timer);
      state = 'paused';
      render();
    }
    function render() {
      const keepFocus = body.contains(document.activeElement);
      const locked = ['show', 'paused', 'ask'].includes(state);
      el.querySelectorAll('.cy-setup button').forEach(b => { b.disabled = locked; });
      find('stat').textContent = right + ' / ' + total;
      find('title').textContent = '追踪目标 · ' + target;
      find('counter').textContent = ['show', 'paused'].includes(state) ?
        (index + 1) + ' / ' + round.plays.length : names[key];
      if (state === 'ready') {
        body.innerHTML = `
          <div class="cy-stage"><span>请记住这张牌</span><strong>${target}</strong>
          <p>对手将依次打出 8 至 13 张牌。<br>看完后，判断这张牌还差几张回手。</p></div>
          <div class="cy-controls">${playButton('start', '开始盲练')}</div>`;
      } else if (state === 'show' || state === 'paused') {
        const card = round.plays[index];
        const paused = state === 'paused';
        const action = paused ? 'resume' : pace ? 'pause' : 'next';
        const label = paused ? '继续练习' : pace ? '暂停' : index + 1 === round.plays.length ? '开始作答' : '下一张';
        body.innerHTML = `
          <div class="cy-stage"><span>${paused ? '已暂停' : '对手打出'}</span>
          <strong>${paused ? '暂停中' : card}</strong><p>${paused ? '继续后将从当前这张牌恢复。' : costs[card] + ' 费'}</p></div>
          <div class="cy-controls">${playButton(action, label)}<button type="button" data-do="reset">放弃本题</button></div>`;
      } else if (state === 'ask') {
        body.innerHTML = `
          <div class="cy-stage"><h3>${target}还差几张回手？</h3>
          <div class="cy-answers">${[0, 1, 2, 3, 4].map(n =>
            '<button type="button" data-answer="' + n + '">' + (n ? n + ' 张' : '已在手') + '</button>').join('')}</div>
          <p>按最后一次出牌计算。</p></div>
          <div class="cy-controls"><button type="button" data-do="reset">放弃本题</button></div>`;
      } else {
        const { plays, remaining } = round;
        const last = plays.lastIndexOf(target);
        const cheapest = minimumCycle(decks[key], target);
        const observed = plays.slice(last + 1, last + 5);
        const sum = observed.reduce((s, c) => s + costs[c], 0);
        const actual = remaining
          ? '本题中，目标牌之后的 ' + observed.length + ' 张花了 ' + sum + ' 费，过牌尚未完成。'
          : '本题打出目标牌后的前四张实际花了 ' + sum + ' 费。';
        const label = n => n ? '还差 ' + n + ' 张' : '已在手';
        body.innerHTML = `
          <div class="cy-review">
            <h3 class="${selected === remaining ? '' : 'cy-miss'}">${selected === remaining ? '答对了' : '你选了“' + label(selected) + '”'} · ${target}${label(remaining)}</h3>
            <p>${explain(plays, target)}</p>
            <h4>出牌顺序 · 深色标出最后一次目标牌</h4>
            <ol>${plays.map((c, i) => '<li class="' + (i === last ? 'cy-last' : c === target ? 'cy-earlier' : '') +
              '"><small>' + (i + 1) + '</small>' + c + '</li>').join('')}</ol>
            <details><summary>过回${target}，理论上最少花几费？</summary>
            <p>${cheapest.cards.map(c => c + ' ' + costs[c]).join(' + ')} = <b>${cheapest.cost} 费</b>。这是从刚打出目标牌算起的理论下限，再次打出还需 ${costs[target]} 费。</p>
            <p>${actual}</p></details>
          </div>
          <div class="cy-controls">${playButton('start', '下一题')}<button type="button" data-do="reset">重新选牌</button></div>`;
      }
      if (keepFocus) body.querySelector('button')?.focus({ preventScroll: true });
    }

    function handle(e) {
      const button = e.target.closest('button');
      if (!button || button.disabled) return;
      const { deck, target: card, pace: speed, do: command, answer } = button.dataset;
      if (deck || card || speed !== undefined) {
        if (deck) { key = deck; target = decks[key][0]; }
        if (card) target = card;
        if (speed !== undefined) pace = Number(speed);
        setup();
      } else if (command === 'reset') setup();
      else if (command === 'start') {
        round = generate(decks[key], target);
        index = -1;
        reveal();
        body.scrollIntoView({ block: 'nearest' });
      } else if (command === 'pause') stop();
      else if (command === 'resume') { index--; reveal(); }
      else if (command === 'next') reveal();
      else if (answer !== undefined && state === 'ask') {
        selected = Number(answer);
        total++;
        if (selected === round.remaining) right++;
        state = 'review';
        render();
      }
    }
    function visibility() { if (document.hidden) stop(); }
    el.addEventListener('click', handle);
    document.addEventListener('visibilitychange', visibility);
    active = { el, pause: stop, destroy() {
      clearTimeout(timer);
      el.removeEventListener('click', handle);
      document.removeEventListener('visibilitychange', visibility);
    }};
    setup();
  }
  return { mount, pause, decks, costs, distance, generate, minimumCycle };
});
