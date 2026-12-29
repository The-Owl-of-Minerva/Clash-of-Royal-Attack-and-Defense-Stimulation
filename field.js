// Vector terrain is decorative. Only the unit coordinates affect movement.
(() => {
  'use strict';
  const { CARDS, TOWER_HP } = window.Bastion;
  const X = x => x * 40 + 20, Y = y => y * 40 + 60;
  const text = (x, y, value, size, color = '#fff', extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="middle" font-weight="600" ${extra}>${value}</text>`;
  const pos = (x, y, content) => `<g transform="translate(${x} ${y})">${content}</g>`;
  const column = x => String.fromCharCode(64 + x);
  function terrain(id) {
    let seed = 3188;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    let out = `<defs>
      <radialGradient id="${id}grass" r="73%"><stop stop-color="#83b47e"/><stop offset=".73" stop-color="#558e69"/><stop offset="1" stop-color="#315e4d"/></radialGradient>
      <linearGradient id="${id}red" x2="0" y2="1"><stop stop-color="#ff8e63"/><stop offset="1" stop-color="#d33d36"/></linearGradient>
      <linearGradient id="${id}blue" x2="0" y2="1"><stop stop-color="#64bdff"/><stop offset="1" stop-color="#2359c1"/></linearGradient>
      <pattern id="${id}grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M40 0H0V40" fill="none" stroke="#e7ffdc" opacity=".32" stroke-width="1.4"/>
        <path d="M3 0H0V3" fill="none" stroke="#f5ffdb" opacity=".56" stroke-width="2"/>
      </pattern>
      <g id="${id}fir">
        <ellipse cx="3" cy="8" rx="17" ry="10" fill="#163d34" opacity=".4"/>
        <path d="M0 -15L-17 7 -10 12 0 16 13 12 18 6Z" fill="#215443"/>
        <path d="M0 -20L-15 3 0 9 15 3Z" fill="#35775a"/>
        <path d="M0 -20L-15 3 0 9Z" fill="#469161"/>
        <path d="M0 -25L-11 -6 0 -2 11 -6Z" fill="#3e895c"/>
        <path d="M0 -25L-11 -6 0 -2Z" fill="#69aa6b"/>
        <path d="M0 -25L-6 -15 0 -13 5 -15Z" fill="#8aba72"/>
      </g>
      <g id="${id}stone"><path d="M-10 1 -5 -6 4 -7 10 -1 8 6 -4 7Z" fill="#476757"/>
        <path d="M-10 1 -5 -6 4 -7 10 -1 1 3Z" fill="#9eac8a"/><path d="M-10 1 1 3 -4 7Z" fill="#778b73"/></g>
    </defs>
    <rect width="680" height="680" fill="url(#${id}grass)"/>`;
    for (let i = 0; i < 250; i++) {
      const x = rand() * 680, y = rand() * 680;
      out += `<ellipse cx="${x|0}" cy="${y|0}" rx="${15+rand()*37|0}" ry="${9+rand()*20|0}" fill="${rand()>.5?'#dde790':'#275d40'}" opacity=".055"/>`;
    }
    // Broken stone tracks and a central inlaid compass.
    for (const x of [180, 500]) {
      out += `<rect x="${x-58}" width="116" height="680" fill="#c9cc8c" opacity=".19"/>`;
      for (let i = 0; i < 34; i++) {
        for (let j = 0; j < 4; j++) {
          const px = x - 49 + 27 * j + (i%2 ? 8 : 0);
          out += `<rect x="${px|0}" y="${i*20}" rx="4" width="25" height="18" opacity="${(.09+rand()*.25).toFixed(2)}" fill="#ecdca8"/>`;
        }
      }
      for (const y of [86, 123]) out += pos(x,y,'<path d="M-17 -8L0 1 17 -8V0L0 10 -17 0Z" fill="#fff2ca" opacity=".58"/>');
    }
    for (let i=0; i<285; i++) {
      const x = rand()*680|0, y = rand()*680|0;
      if (Math.abs(x-180)<53 || Math.abs(x-500)<53) continue;
      out += pos(x,y,rand()>.23?'<path d="M-4 -3L-1 1 0 -6 2 1 5 -3" fill="none" stroke="#264d32" opacity=".22" stroke-width="2"/>':'<circle r="2.2" fill="#ffe79b" opacity=".75"/><circle cx="4" cy="3" r="1.5" fill="#f7ca73"/>');
    }
    out += `<path d="M0 300H680" stroke="#305d45" stroke-width="23" opacity=".22"/><path d="M0 300H680" stroke="#f8ffe2" opacity=".8" stroke-dasharray="10 9" stroke-width="2"/>
      <g transform="translate(340 300)" fill="#427b5b" stroke="#ddedbb" opacity=".85">
        <circle r="37" stroke-width="2"/><circle r="31" fill="none"/><path d="M0 -26L6 -6 26 0 6 6 0 26 -6 6 -26 0 -6 -6Z" fill="#bed59d"/>
        <path d="M0 -17V17M-17 0H17" stroke="#508463" stroke-width="2"/>
      </g>`;
    for (const [cx,cy,n,r] of [[40,60,18,65],[631,67,18,59],[338,49,16,63],[35,197,10,45],[651,214,9,43],
      [20,429,15,53],[661,447,16,56],[68,610,14,53],[619,620,14,56],[333,661,13,52],[290,129,3,24],
      [386,116,3,27],[90,505,3,22],[583,513,3,20],[74,318,3,22],[602,285,3,22]]) {
      const cluster = [];
      for (let j = 0; j < n; j++) {
        const a = rand()*6.283, d = rand()*r, scale = .65+rand()*.77;
        const x = cx+d*Math.cos(a)|0, y = cy+d*Math.sin(a)|0;
        cluster.push({ x,y,scale,kind:rand()>.23?'fir':'stone' });
      }
      for (const p of cluster.sort((a,b)=>a.y-b.y)) out += `<use href="#${id}${p.kind}" transform="translate(${p.x} ${p.y}) scale(${p.scale.toFixed(2)})"/>`;
    }
    out += `<rect width="680" height="680" fill="url(#${id}grid)"/>
      <path d="M0 0H680V680H0ZM34 34V646H646V34Z" fill-rule="evenodd" fill="#183f37" opacity=".7"/>`;
    for (let i=0; i<15; i++) {
      out += text(X(i+1),23,column(i+1),15,'#e3eedf') + text(17,Y(i)+5,i,15,'#e3eedf');
    }
    return out;
  }
  const cache = {};
  function init(container, id) {
    cache[id] ||= terrain(id);
    container.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 680" font-family="Arial, Microsoft YaHei, Noto Sans CJK SC, sans-serif">${cache[id]}<g class="routes"></g><g class="actors"></g></svg>`;
  }

  function tower(x, hp) {
    if (!hp) return pos(X(x),Y(14),'<ellipse rx="39" ry="18" fill="#283929" opacity=".75"/><path d="M-16 -13L16 13M-16 13L16 -13" stroke="#e6e6c8" stroke-width="6"/>');
    return pos(X(x),Y(14), `
      <ellipse rx="54" ry="23" cy="7" fill="#142e26" opacity=".45"/>
      <path d="M-39 -10L0 -23 39 -10V10L0 23 -39 10Z" fill="#233d54" stroke="#c3dbdb" stroke-width="2"/>
      <path d="M-32 -41L0 -32V13L-32 3Z" fill="#e8f4f7"/><path d="M32 -41L0 -32V13L32 3Z" fill="#93b5cb"/>
      <path d="M-30 -10L0 -1 30 -10V-2L0 8 -30 -2Z" fill="#3477d2"/>
      <path d="M-9 12V-5Q0 -18 9 -5V12L0 16Z" fill="#203e54"/>
      <path d="M-36 -45L0 -58 36 -45 36 -29 0 -18 -36 -29Z" fill="#28589d" stroke="#183c5a" stroke-width="2"/>
      <path d="M-36 -45L0 -58 36 -45 0 -33Z" fill="#88cdff"/>
      <path d="M-36 -45L0 -33V-19L-36 -30Z" fill="#4289ea"/>
      <path d="M-34 -51V-39L-23 -35V-46M-7 -42V-30L6 -30V-42M23 -46V-35L34 -39V-51" fill="#ddeefb" stroke="#d7f0ff" stroke-width="2"/>
      <path d="M0 -45V-85" stroke="#243d4a" stroke-width="4"/><path d="M2 -84L29 -77 21 -72 29 -65 2 -68Z" stroke="#e1f3ff" stroke-width="1.5" fill="#3283e8"/>
      <rect x="-42" y="27" width="84" height="18" rx="7" fill="#193343"/>
      <rect x="-39" y="30" width="${78*hp/TOWER_HP}" height="12" rx="4" fill="#3273ce"/>
      ${text(0,41,hp,14)}`);
  }
  function marker(id, a, team, future = false, count = 1, label = '', selected = false, offset = 0) {
    const c = CARDS[a.id], r = 25, edge = team === 'red' ? '#87332a' : '#204c87';
    const lx = a.x > 10 ? -1 : 1;
    const w = [...label].reduce((w,c)=>w+(c.charCodeAt(0)>127?16:9),18);
    const name = label ? pos(0,offset,`<rect x="${lx>0?32:-32-w}" y="-14" width="${w}" height="28" rx="8" fill="#142e29" opacity=".84"/>${text(lx*(32+w/2),6,label,16)}`) : '';
    return pos(X(a.x), Y(a.y), `<title>${c.name} · ${a.hp === undefined ? a.at.toFixed(1)+' s' : a.hp+' HP'}</title>
      ${selected ? '<circle r="33" stroke="#fff8a0" stroke-width="5" fill="none"/>' : ''}
      <ellipse rx="27" ry="21" cy="10" fill="#163127" opacity=".34"/>
      <circle r="${r}" cy="4" fill="${edge}" stroke="${edge}" stroke-width="2.5"/>
      <circle r="${r}" fill="url(#${id}${team})" stroke="#fff" stroke-width="3.2" ${future?'stroke-dasharray="7 4"':''}/>
      <g transform="translate(-17 -17)" color="#fff">${window.glyph(a.id,34)}</g>
      ${a.hp !== undefined && !future ? `<rect x="-22" y="-37" width="44" height="7" rx="3" fill="#263c32"/><rect x="-20" y="-35.5" width="${40*a.hp/(c.hp*count)}" height="4" rx="2" fill="${team==='red'?'#ff9c78':'#84ceff'}"/>` : ''}
      ${count>1 ? '<circle cx="20" cy="18" r="11" fill="'+edge+'" stroke="#fff" stroke-width="1.5"/>'+text(20,23,count,15) : ''}
      ${a.stunned ? text(-20,-16,'✦',28,'#fff39b') : ''}${name}`);
  }

  function routes(container, replay, visible) {
    let out = '';
    if (visible) {
      const paths = new Map();
      for (const frame of replay.frames) {
        for (const {a:u} of groupUnits(frame)) {
          if (!paths.has(u.id)) paths.set(u.id, { team: u.team, points: [] });
          const list = paths.get(u.id).points;
          const prev = list.at(-1);
          if (!prev || Math.hypot(prev.x-u.x,prev.y-u.y)>.1) list.push(u);
        }
      }
      for (const { team, points } of paths.values()) {
        if (points.length < 4) continue;
        const d = points.map(u=>[X(u.x).toFixed(1),Y(u.y).toFixed(1)].join(',')).join(' ');
        const color = team === 'red' ? '#ffdd8f' : '#caedff';
        out += `<g fill="none" stroke-linejoin="round" stroke-linecap="round"><polyline points="${d}" stroke="#203e36" stroke-width="8" opacity=".42"/>
          <polyline points="${d}" stroke="${color}" stroke-width="4.5" stroke-dasharray="10 10"/></g>`;
        for (let i = 9; i < points.length; i += 15) {
          const u = points[i], v = points[i-1], angle = Math.atan2(u.y-v.y,u.x-v.x)*180/Math.PI;
          out += pos(X(u.x),Y(u.y),`<path transform="rotate(${angle})" d="M-8 -8L10 0 -8 8 -4 0Z" fill="${color}" stroke="#665843" stroke-width="1"/>`);
        }
      }
    }
    container.querySelector('.routes').innerHTML = out;
  }
  // Display the centroid and summed HP of surviving members, including on the path.
  function groupUnits(frame) {
    const groups = new Map();
    for (const u of frame.units) if (u.id!=='tower') {
      if (!groups.has(u.id)) groups.set(u.id, []);
      groups.get(u.id).push(u);
    }
    return Array.from(groups.values(),group=>{
      const a = { ...group[0], hp: 0, x: 0, y: 0 };
      for (const u of group) { a.x += u.x/group.length; a.y += u.y/group.length; a.hp += u.hp; }
      return {a,count:group.length};
    });
  }
  function render(container, replay, index, showPlan) {
    const frame = replay.frames[index];
    let out = tower(4,frame.towers[0]) + tower(12,frame.towers[1]);
    for (const f of replay.frames.slice(Math.max(0,index-2), index+1)) {
      for (const s of f.shots) {
        const color = s.team === 'red' ? '#ffc885' : '#d6f8ff';
        out += `<path d="M${X(s.x1)} ${Y(s.y1)}L${X(s.x2)} ${Y(s.y2)}" stroke="${color}" stroke-width="4" stroke-linecap="round"/><circle cx="${X(s.x2)}" cy="${Y(s.y2)}" r="12" stroke="${color}" stroke-width="3" fill="none"/>`;
      }
    }
    const occupied = new Map(frame.units.map(u=>[u.x+','+u.y,1]));
    for (const e of replay.events) {
      if (e.type !== 'deploy') continue;
      if (e.at>frame.time && showPlan) {
        const key=e.x+','+e.y, used=occupied.get(key)||0;
        occupied.set(key,used+1);
        out += marker('main',e,e.team,true,CARDS[e.id].count,CARDS[e.id].name+' '+e.at.toFixed(1)+'s',false,(e.y>10?-1:1)*31*used);
      }
      if (e.id==='pulse' && e.at<=frame.time && frame.time-e.at<.6) out += pos(X(e.x),Y(e.y),'<circle r="92" fill="#b4f5ff" fill-opacity=".3" stroke="#caffff" stroke-width="4"/>');
    }
    for (const {a,count} of groupUnits(frame)) {
      out += marker('main', a, a.team, !a.ready, count, showPlan ? CARDS[a.id].name : '');
    }
    container.querySelector('.actors').innerHTML = out;
  }
  function edit(container, list, active, team) {
    let out = tower(4,TOWER_HP)+tower(12,TOWER_HP);
    out += `<rect x="40" width="600" y="${team==='red'?40:320}" height="${team==='red'?240:320}" fill="#eeffee" fill-opacity=".13" stroke="#fafba2" stroke-width="3" stroke-dasharray="10 6"/>`;
    list.forEach((a,i) => { out += marker('edit',a,team,false,1,'',i===active); });
    container.querySelector('.actors').innerHTML = out;
  }
  function cell(container, event) {
    const box = container.getBoundingClientRect();
    return { x: Math.floor((event.clientX-box.left)/box.width*17), y: Math.floor((event.clientY-box.top)/box.height*17)-1 };
  }
  window.BastionField = { init, routes, render, edit, cell, column };
})();
