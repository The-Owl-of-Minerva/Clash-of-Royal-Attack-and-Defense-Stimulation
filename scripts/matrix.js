// Batch the same estimates as the offline trainer. No network or third-party modules.
'use strict';
const { parseArgs } = require('node:util');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');

const help = `node scripts/matrix.js [选项]
  --attack 名称     攻方牌，可重复。省略时遍历所有牌
  --defense 名称    守方牌，可重复。省略时遍历所有牌
  --towers 0|1|2    参战公主塔数，默认 1
  --delay 秒数      防守延迟，0 到 4 之间，默认 0
  --sweep           每组从 0.0 到 4.0 秒每隔 0.1 秒计算一次，共 41 档。与 --delay 互斥
  --pull true|false 能否拉扯，默认 true
  --out 文件名      新建 UTF-8 CSV 文件。省略时输出到标准输出
  --help            显示用法

使用完整中文或英文卡名。例子
  node scripts/matrix.js --attack "Hog Rider" --defense 加农炮 --delay 0.5
  node scripts/matrix.js --attack 野猪骑士 --defense 加农炮 --sweep --out timing.csv
扫描时另列主攻击塔次数、其他塔伤和实际生效秒数，未生效的时间留空。
数值为空表示未知。每行都是给定条件下的估算，需结合 status 和 notes 阅读。
`;

function select(cards, names) {
  if (!names) return cards;
  const normalize = s => s.trim().toLowerCase();
  const selected = names.map(name => {
    const match = cards.find(c => [c.id,c.name].some(s => normalize(s) === normalize(name)));
    if (!match) throw Error('找不到卡牌，请使用完整卡名 ' + name);
    return match;
  });
  return [...new Set(selected)];
}

function parse(args) {
  const { values: v } = parseArgs({ args, options: {
    attack: { type:'string', multiple:true },
    defense: { type:'string', multiple:true },
    towers: { type:'string', default:'1' },
    delay: { type:'string' },
    sweep: { type:'boolean' },
    pull: { type:'string', default:'true' },
    out: { type:'string' },
    help: { type:'boolean', short:'h' }
  }});
  if (!['0','1','2'].includes(v.towers)) throw Error('--towers 只接受 0、1 或 2');
  if (v.sweep && v.delay !== undefined) throw Error('--sweep 与 --delay 不能同时使用');
  v.delay ??= '0';
  if (!v.delay.trim() || !(Number(v.delay)>=0 && Number(v.delay)<=4)) {
    throw Error('--delay 必须是 0 到 4 之间的秒数');
  }
  if (!['true','false'].includes(v.pull)) throw Error('--pull 只接受 true 或 false');
  if (v.out !== undefined && !v.out.trim()) throw Error('--out 需要文件名');
  return { ...v, conditions: { towers:Number(v.towers), delay:Number(v.delay), pull:v.pull==='true' } };
}

function cell(value) {
  if (value == null) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
}

function matrix({ cards, calculate }, { attack, defense, conditions, sweep }) {
  // Resolve both axes before opening the output file. Invalid names must not leave a file.
  const attackers = select(cards,attack), defenders = select(cards,defense);
  // Derive each delay from an integer tick, avoiding drift at event boundaries.
  const cases = sweep ? Array.from({length:41},(_,tick)=>({...conditions,delay:tick/10})) : [conditions];
  function* rows() {
    const extra = sweep ? 'main_hits,other_damage,effective_delay_s,' : '';
    yield 'attack_id,attack_name,attack_cost,defense_id,defense_name,defense_cost,towers,delay_s,pull,status,tower_damage,elixir_delta,time_s,' + extra + 'notes\r\n';
    for (const a of attackers) for (const d of defenders) for (const scenario of cases) {
      const { towers, delay, pull } = scenario;
      const r = calculate(a.id,d.id,scenario);
      const row = [a.id,a.name,a.cost,d.id,d.name,d.cost,towers,sweep ? delay.toFixed(1) : delay,pull,
        r.status,r.damage,r.delta,r.time];
      if (sweep) row.push(r.hits,r.other,r.effectiveDelay);
      row.push(r.notes.join(' | '));
      yield row.map(cell).join(',') + '\r\n';
    }
  }
  return rows();
}

async function main() {
  const opts = parse(process.argv.slice(2));
  if (opts.help) return process.stdout.write(help);
  const rows = matrix(require('../coach/duel.js'),opts);
  const target = opts.out ? createWriteStream(opts.out,{ flags:'wx' }) : process.stdout;
  await pipeline(rows,target);
}

if (require.main === module) main().catch(err => {
  if (err.code==='EPIPE') return;
  console.error(err.code==='EEXIST' ? '文件已存在，请更换 --out 文件名' : err.message);
  process.exitCode=1;
});
module.exports = { parse, matrix };
