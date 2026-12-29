// Offline review of a single enemy push. Video bytes never enter the saved data.
(() => {
  'use strict';

  const KEY = 'defense-coach.replays.v1';
  const isCount = x => x === null || (Number.isSafeInteger(x) && x >= 0 && x <= 9999999);
  const isTime = t => t === null || (Number.isFinite(t) && t >= 0);
  const sameFile = (a, b) => a && b && a.name === b.name &&
    a.size === b.size && a.lastModified === b.lastModified;
  const valid = r => r && typeof r.id === 'string' && Number.isFinite(Date.parse(r.savedAt)) &&
    [r.seen, r.plan, r.notes].every(t => typeof t === 'string') &&
    [r.enemyCost, r.ownCost, r.damage?.main, r.damage?.spell, r.damage?.other].every(isCount) &&
    [true, false, null].includes(r.defended) && isTime(r.atSeconds) &&
    (r.video === null || (typeof r.video?.name === 'string' &&
      Number.isFinite(r.video.size) && Number.isFinite(r.video.lastModified)));

  function metrics(r) {
    const delta = r.enemyCost === null || r.ownCost === null ? null : r.enemyCost - r.ownCost;
    const hits = [r.damage.main, r.damage.spell, r.damage.other];
    const known = hits.reduce((v, n) => n === null ? v : v + n, 0);
    const damage = hits.includes(null) ? null : known;
    // A known violation rules out success even if other observations are missing.
    let success = null;
    if (r.defended === false || known > 0 || (delta !== null && delta <= 0)) success = false;
    else if (r.defended === true && damage === 0 && delta > 0) success = true;
    return {
      delta, damage, success,
      feeLabel: delta === null ? '未知' : (delta > 0 ? '+' : '') + delta,
      damageLabel: damage === null ? (known > 0 ? '≥' + known : '未知') : String(damage),
      verdict: success === null ? '待核实' : success ? '无伤赚费' : '未达标'
    };
  }

  function clock(seconds, digits = 1) {
    const scale = 10 ** digits;
    const ticks = Math.round(seconds * scale);
    const mm = Math.floor(ticks / (60 * scale));
    const ss = (ticks % (60 * scale) / scale).toFixed(digits);
    return String(mm).padStart(2, '0') + ':' + ss.padStart(3 + digits, '0');
  }

  function measureDelay(start, end) {
    if (![start, end].every(t => Number.isFinite(t) && t >= 0)) {
      return {delay:null, label:'请标记两个时刻'};
    }
    // Round each value independently. Subtracting long timestamps can turn a
    // half-tenth into e.g. 0.2499999999999, so allow for floating-point error.
    const gap = end - start;
    const precision = Math.min(1e-9, Number.EPSILON * Math.max(1, start, end));
    const round = scale => Math.sign(gap) * Math.round((Math.abs(gap) + precision) * scale) / scale;
    const hundredths = round(100);
    const tooLate = gap > 4 + precision;
    const prefix = gap < 0 && hundredths === 0 ? '< ' : tooLate && hundredths === 4 ? '> ' : '';
    const label = '相差 ' + prefix + hundredths.toFixed(2) + ' 秒';
    if (end < start) return {delay:null, label:label + ' · 守牌早于零点'};
    if (tooLate) return {delay:null, label:label + ' · 超出 4 秒'};
    const delay = round(10);
    return {delay, label:label + ' → ' + delay.toFixed(1) + ' 秒'};
  }

  function node(tag, cls, content) {
    const element = document.createElement(tag);
    element.className = cls;
    element.textContent = content;
    return element;
  }

  const inputs = (items) => items.map(([name, label]) =>
    `<label>${label}<input name="${name}" type="number" inputmode="numeric" min="0" step="1" max="9999999" placeholder="未知"></label>`
  ).join('');

  const markup = `
    <div class="rp-grid">
      <section class="rp-card rp-view">
        <div class="rp-row">
          <h2>本地录像</h2>
          <input type="file" accept="video/*" hidden data-rp="file">
          <button type="button" class="rp-quiet" data-rp="choose">选择录像</button>
        </div>
        <div class="rp-stage">
          <div class="rp-empty" data-rp="empty">
            <svg viewBox="0 0 48 48" width="46" height="46" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
              <rect x="5" y="9" width="38" height="30" rx="5"/><path d="M20 17v14l11-7Z" fill="currentColor"/>
            </svg>
            <strong>用自己的对局做练习</strong>
            <p>在对手出牌时暂停，先写下你的判断。<br>没有录像也可以直接记录。</p>
          </div>
          <video data-rp="video" controls playsinline preload="metadata" hidden aria-label="已选择的本地录像"></video>
        </div>
        <div class="rp-row rp-source" data-rp="source" hidden>
          <strong data-rp="filename"></strong><button type="button" class="rp-text" data-rp="unload">关闭录像</button>
        </div>
        <div class="rp-playback">
          <button type="button" data-rp="back">−5 秒</button>
          <button type="button" data-rp="mark" class="rp-primary">定格此刻</button>
          <button type="button" data-rp="forward">+5 秒</button>
          <select data-rp="rate" aria-label="播放速度">
            <option value="0.25">0.25×</option><option value="0.5">0.5×</option>
            <option value="0.75">0.75×</option><option value="1" selected>1×</option>
            <option value="1.5">1.5×</option><option value="2">2×</option>
          </select>
        </div>
        <div class="rp-row rp-point">
          <span data-rp="anchor">未设置决策点</span>
          <button type="button" class="rp-text" data-rp="jump" hidden>回到决策点</button>
        </div>
        <section class="rp-timing" data-rp="timing" hidden>
          <div class="rp-row">
            <h3>单防测时</h3>
            <button type="button" class="rp-text" data-rp="resetTiming">清除打点</button>
          </div>
          <p>用原速录制的视频，可慢放。攻方进入公主塔射程或直接落塔时记为零点，守牌部署完成或法术命中时记为生效。</p>
          <div class="rp-steps">
            <button type="button" data-rp="stepBack">−0.1 秒</button>
            <strong data-rp="position" aria-label="当前播放时间"></strong>
            <button type="button" data-rp="stepForward">+0.1 秒</button>
          </div>
          <div class="rp-marks">
            <button type="button" data-rp="attackMark">记攻方零点<span data-rp="attackTime"></span></button>
            <button type="button" data-rp="defenseMark">记守牌生效<span data-rp="defenseTime"></span></button>
          </div>
          <div class="rp-row">
            <strong data-rp="interval" role="status"></strong>
            <button type="button" class="rp-primary" data-rp="applyDelay">应用到单防</button>
            <button type="button" class="rp-quiet" data-rp="toCalibration">去校准</button>
          </div>
          <p>打点不写入笔记。「去校准」带入 0～4 秒的间隔，三项塔伤都填好后还会预填合计值。请手动选择攻守牌，核对后再保存。</p>
        </section>
        <p class="rp-help">视频只在本机播放。记录和导出的 JSON 含文件名、大小、修改时间及决策点，不含视频内容。</p>
        <p class="rp-warning" data-rp="warning" role="status"></p>
      </section>
      <form class="rp-card rp-form" data-rp="form">
        <div class="rp-row">
          <h2 data-rp="title">先做判断</h2>
          <button type="button" class="rp-text" data-rp="clear">清空本次</button>
        </div>
        <div class="rp-notes">
          <label>看到了什么<textarea name="seen" required maxlength="1200" rows="3" placeholder="对手出了哪些牌？在哪一路？"></textarea></label>
          <label>你准备怎么出牌<textarea name="plan" required maxlength="1200" rows="3" placeholder="写下你的落点、时机和预留费用"></textarea></label>
        </div>
        <div data-rp="first">
          <p class="rp-help">只记这一波。先写方案，再看实际防守用了多少费、掉了多少塔血。</p>
          <button type="submit" formnovalidate class="rp-primary rp-full" data-rp="next">记录结果</button>
        </div>
        <div data-rp="result" hidden>
          <div class="rp-line"></div>
          <h3>核对实际结果</h3>
          <div class="rp-numbers">
            ${inputs([['enemyCost', '对方总出费'], ['ownCost', '我方总出费']])}
            <label>成功化解<select name="defended"><option value="">未知</option><option value="yes">是</option><option value="no">否</option></select></label>
          </div>
          <div class="rp-row rp-damage">
            <strong>我方塔伤分项</strong>
            <button type="button" class="rp-text" data-rp="zero">确认三项均为 0</button>
          </div>
          <div class="rp-numbers">
            ${inputs([['main', '主攻'], ['spell', '法术'], ['other', '亡语等其他']])}
          </div>
          <p class="rp-help">各项只算一次，未知留空。成功化解、总塔伤为 0 且对方比我方多花费，才算无伤赚费。</p>
          <label>实际出牌与调整（选填）<textarea name="notes" maxlength="1600" rows="2" placeholder="哪一步不同？下一局想试什么？"></textarea></label>
          <div class="rp-score" role="status">
            <span>费差 <b data-rp="fee"></b></span><span>塔伤 <b data-rp="hp"></b></span><strong data-rp="verdict"></strong>
          </div>
          <div class="rp-actions">
            <button type="button" data-rp="previous">上一步</button>
            <button type="submit" class="rp-primary">保存复盘</button>
          </div>
        </div>
      </form>
    </div>
    <section class="rp-card rp-history">
      <div class="rp-row">
        <h2>我的复盘</h2>
        <button type="button" class="rp-quiet" data-rp="download">导出 JSON</button>
      </div>
      <p class="rp-help" data-rp="storage" role="status"></p>
      <div data-rp="list"></div>
    </section>`;

  let current = null;
  function mount(root) {
    if (current?.root === root && root.contains(current.player)) return;
    current?.release();
    root.classList.add('rp-review');
    root.innerHTML = markup;
    const get = k => root.querySelector(`[data-rp="${k}"]`);
    const player = get('video');
    const form = get('form');
    const field = k => form.elements.namedItem(k);
    const click = (k, fn) => { get(k).onclick = fn; };
    let url = null, source = null, ready = false, at = null, editing = null;
    let attackTime = null, defenseTime = null;
    let records = [], temporary = false, manualRetry = false;
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      if (!Array.isArray(stored) || !stored.every(valid)) throw Error('Invalid entries');
      records = stored;
    } catch {
      // Never overwrite a store that we could not read.
      temporary = true;
    }

    const count = name => {
      const input = field(name);
      return input.value !== '' && input.validity.valid ? input.valueAsNumber : null;
    };
    const snapshot = () => ({
      seen: field('seen').value.trim(), plan: field('plan').value.trim(), notes: field('notes').value.trim(),
      video: editing ? editing.video : manualRetry || at === null ? null : source, atSeconds: at,
      enemyCost: count('enemyCost'), ownCost: count('ownCost'),
      defended: field('defended').value === '' ? null : field('defended').value === 'yes',
      damage: {main: count('main'), spell: count('spell'), other: count('other')}
    });

    function recalc() {
      const r = snapshot(), m = metrics(r);
      get('fee').textContent = m.feeLabel;
      get('hp').textContent = m.damageLabel;
      get('verdict').textContent = m.verdict;
      get('verdict').className = m.success === true ? 'rp-good' : m.success === false ? 'rp-bad' : '';
      get('zero').disabled = ['main','spell','other'].some(k =>
        !field(k).validity.valid || r.damage[k] > 0);
    }

    function timingControls() {
      const active = ready && url && player.currentSrc === url;
      const result = measureDelay(attackTime, defenseTime);
      get('timing').hidden = !active;
      for (const key of ['stepBack','stepForward','attackMark','defenseMark']) get(key).disabled = !active;
      get('resetTiming').disabled = !active || (attackTime === null && defenseTime === null);
      get('attackTime').textContent = attackTime === null ? '未标记' : clock(attackTime, 2);
      get('defenseTime').textContent = defenseTime === null ? '未标记' : clock(defenseTime, 2);
      get('position').textContent = active ? clock(player.currentTime, 2) : '';
      get('interval').textContent = result.label;
      get('interval').className = attackTime !== null && defenseTime !== null && result.delay === null ? 'rp-bad' : '';
      get('applyDelay').disabled = !active || result.delay === null || typeof window.DuelUI?.applyDelay !== 'function';
      get('toCalibration').disabled = !active || result.delay === null ||
        !!(editing && !sameFile(editing.video,source)) || typeof window.DuelUI?.toCalibration !== 'function';
    }

    function controls() {
      timingControls();
      const linked = ready && (!editing || sameFile(editing.video, source));
      for (const k of ['back','forward','rate']) get(k).disabled = !ready;
      get('mark').disabled = !linked;
      get('jump').hidden = !linked || at === null;
      get('anchor').textContent = at === null ? '未设置决策点' : '决策点  ' + clock(at);
      if (editing && !linked) get('anchor').textContent += ' · ' + (editing.video?.name || '手动记录');
      get('next').textContent = linked && !manualRetry ? '继续播放并记录结果' : '记录结果';
    }

    function stage(second) {
      get('first').hidden = second;
      get('result').hidden = !second;
      get('title').textContent = editing ? '编辑复盘' : second ? '判断与结果' : '先做判断';
      get('clear').textContent = editing ? '取消编辑' : '清空本次';
      controls();
      recalc();
    }

    function clear() {
      form.reset();
      editing = null;
      manualRetry = false;
      at = null;
      stage(false);
    }
    function discardOK() {
      return !(at !== null || editing || Array.from(form.elements).some(e => e.value)) ||
        window.confirm('本次未保存的内容将被清空，继续吗？');
    }
    click('clear', () => { if (discardOK()) clear(); });
    click('zero', () => {
      for (const key of ['main','spell','other']) field(key).value = 0;
      recalc();
    });
    click('previous', () => {
      player.pause();
      if (!get('jump').hidden) seek(at);
      stage(false);
    });
    form.oninput = recalc;
    form.onsubmit = e => {
      e.preventDefault();
      const r = snapshot();
      for (const key of ['seen','plan']) {
        if (!r[key]) {
          field(key).value = '';
          field(key).reportValidity();
          return;
        }
      }
      if (get('result').hidden) {
        if (ready && !manualRetry && (!editing || sameFile(editing.video, source))) {
          if (at === null) at = player.currentTime;
          player.play().catch(() => { get('warning').textContent = '请使用播放器的播放键查看后续。'; });
        }
        stage(true);
        return;
      }
      player.pause();
      if (!form.reportValidity()) return;
      const entry = {...r, savedAt: new Date().toISOString(), id: editing?.id ??
        Date.now().toString(36) + Math.random().toString(36).slice(2)};
      records = [entry, ...records.filter(item => item.id !== entry.id)];
      clear();
      persist();
      get('list').firstElementChild.scrollIntoView({block:'nearest'});
    };

    function seek(t) {
      if (!ready) return;
      player.pause();
      player.currentTime = Math.max(0, Math.min(player.duration, t));
    }
    function release() {
      ready = false;
      attackTime = defenseTime = null;
      source = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
      player.hidden = get('source').hidden = true;
      get('empty').hidden = false;
      if (url) URL.revokeObjectURL(url);
      url = null;
      controls();
    }
    current = {root, player, release};
    click('choose', () => get('file').click());
    click('unload', () => {
      if (discardOK()) { clear(); release(); render(); }
    });
    get('file').onchange = () => {
      const file = get('file').files[0];
      get('file').value = '';
      if (!file || !discardOK()) return;
      clear();
      release();
      get('warning').textContent = '';
      const {name, size, lastModified} = file;
      source = {name, size, lastModified};
      url = URL.createObjectURL(file);
      get('filename').textContent = name;
      get('source').hidden = player.hidden = false;
      get('empty').hidden = true;
      player.src = url;
      render();
    };
    player.onloadedmetadata = () => {
      if (!url || player.currentSrc !== url) return;
      ready = true;
      player.playbackRate = Number(get('rate').value);
      controls();
      render();
    };
    player.onerror = () => {
      if (!url || player.currentSrc !== url) return;
      release();
      if (!editing) at = null;
      get('warning').textContent = '无法播放这份录像。请换用浏览器支持的视频，或直接手动填写。';
      controls();
      render();
    };
    get('rate').onchange = () => { player.playbackRate = Number(get('rate').value); };
    player.onratechange = () => {
      const rate = String(player.playbackRate);
      if (Array.from(get('rate').options).some(o => o.value === rate)) get('rate').value = rate;
    };
    click('back', () => seek(player.currentTime - 5));
    click('forward', () => seek(player.currentTime + 5));
    player.ontimeupdate = player.onseeked = () => {
      if (ready) get('position').textContent = clock(player.currentTime, 2);
    };
    const step = seconds => seek(Math.round((player.currentTime + seconds) * 1e6) / 1e6);
    click('stepBack', () => step(-0.1));
    click('stepForward', () => step(0.1));
    for (const key of ['attackMark','defenseMark']) {
      click(key, () => {
        if (!ready || player.currentSrc !== url) return;
        player.pause();
        if (key === 'attackMark') attackTime = player.currentTime;
        else defenseTime = player.currentTime;
        timingControls();
      });
    }
    click('resetTiming', () => {
      attackTime = defenseTime = null;
      timingControls();
    });
    click('applyDelay', () => {
      const {delay} = measureDelay(attackTime, defenseTime);
      if (!ready || player.currentSrc !== url || delay === null) return;
      player.pause();
      window.DuelUI.applyDelay(delay);
    });
    click('toCalibration', () => {
      const {delay} = measureDelay(attackTime, defenseTime);
      if (get('toCalibration').disabled || !ready || player.currentSrc !== url || delay === null) return;
      player.pause();
      const damage = get('result').hidden ? null : metrics(snapshot()).damage;
      window.DuelUI.toCalibration(delay,damage);
    });
    click('mark', () => {
      player.pause();
      manualRetry = false;
      at = player.currentTime;
      controls();
    });
    click('jump', () => seek(at));

    function persist() {
      if (!temporary) {
        try { localStorage.setItem(KEY, JSON.stringify(records)); }
        catch { temporary = true; }
      }
      render();
    }

    function openEntry(entry, edit) {
      if (!discardOK()) return;
      player.pause();
      clear();
      manualRetry = !edit && !entry.video;
      at = entry.atSeconds;
      if (at !== null && sameFile(entry.video, source)) seek(at);
      field('seen').value = entry.seen;
      if (edit) {
        editing = entry;
        for (const k of ['plan','notes','enemyCost','ownCost']) field(k).value = entry[k] ?? '';
        for (const k of ['main','spell','other']) field(k).value = entry.damage[k] ?? '';
        field('defended').value = entry.defended === null ? '' : entry.defended ? 'yes' : 'no';
      }
      stage(edit);
      root.querySelectorAll('details').forEach(d => { d.open = false; });
      root.scrollIntoView({block:'start'});
    }

    function render() {
      const list = get('list');
      list.replaceChildren();
      get('download').disabled = !records.length;
      get('storage').textContent = temporary
        ? '本地存储不可用。新改动仅在本页有效，离开前请导出 JSON。'
        : '仅保存在当前浏览器。换设备或清理浏览器数据前，请先导出 JSON。';
      get('storage').classList.toggle('rp-bad', temporary);
      if (!records.length) {
        list.append(node('p', 'rp-none', '保存后可在这里回看每一波的判断和结果。'));
        return;
      }
      const show = value => value ?? '未知';
      for (const r of records) {
        const m = metrics(r);
        const row = node('details','rp-item','');
        const summary = node('summary','rp-summary','');
        summary.append(node('strong','rp-subject',r.seen),
          node('span','rp-stats',`费差 ${m.feeLabel}　塔伤 ${m.damageLabel}`),
          node('strong',m.success === true ? 'rp-good' : m.success === false ? 'rp-bad' : '',m.verdict));
        const notes = node('div','rp-record','');
        const origin = r.video ? r.video.name + (r.atSeconds === null ? '' : ' · ' + clock(r.atSeconds)) : '手动记录';
        const defended = r.defended === null ? '未知' : r.defended ? '是' : '否';
        notes.append(node('p','rp-help',new Date(r.savedAt).toLocaleString('zh-CN') + ' · ' + origin),
          node('p','','进攻　' + r.seen), node('p','','计划　' + r.plan),
          node('p','',`出费　对方 ${show(r.enemyCost)}，我方 ${show(r.ownCost)}　　化解　${defended}`),
          node('p','',`塔伤　主攻 ${show(r.damage.main)}，法术 ${show(r.damage.spell)}，其他 ${show(r.damage.other)}`));
        if (r.notes) notes.append(node('p','','复盘　' + r.notes));
        const actions = node('div','rp-actions','');
        const replay = node('button','rp-quiet',r.video ? '跳回重练' : '按原题重练');
        const modify = node('button','','编辑');
        const remove = node('button','rp-text rp-bad','删除');
        for (const button of [replay,modify,remove]) button.type = 'button';
        if (r.video && (!ready || !sameFile(r.video, source))) {
          replay.disabled = true;
          notes.append(node('p','rp-help','请在上方选择原录像。文件名、大小和修改时间一致时可跳回重练。'));
        }
        replay.onclick = () => openEntry(r, false);
        modify.onclick = () => openEntry(r, true);
        remove.onclick = () => {
          if (!window.confirm('删除这条复盘记录吗？')) return;
          if (editing?.id === r.id) clear();
          records = records.filter(item => item.id !== r.id);
          persist();
        };
        actions.append(replay,modify,remove);
        notes.append(actions);
        row.append(summary,notes);
        list.append(row);
      }
    }

    click('download', () => {
      const data = records.map(r => {
        const {delta, damage, success} = metrics(r);
        return {...r, feeDelta: delta, totalDamage: damage, perfectTrade: success};
      });
      const blob = new Blob([JSON.stringify({version:1, records:data}, null, 2)], {type:'application/json'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'replay-notes-' + new Date().toISOString().slice(0,10) + '.json';
      root.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });

    stage(false);
    render();
  }
  const api = {mount, metrics, measureDelay, pause() { current?.player.pause(); }};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.ReplayNotes = api;
})();
