'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {mkdtempSync,rmSync,readFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {spawnSync}=require('node:child_process');
const {parse,records}=require('../scripts/reference-data.js');
const duel=require('../coach/duel.js');
const features=require('../coach/features.js');

test('sampler keeps features independent of labels, random hand unique, labels exact',()=>{
  const [header,...rows]=records({contexts:126,seed:2026});
  assert.deepEqual(header,{format:'defense-data-v1',seed:2026,contexts:126,
    version:features.version,names:features.names});
  assert.equal(rows.length,126);
  const seen=new Set(), attacks=new Set();
  for(const {a,attackCost,delay,towers,pull,actions} of rows){
    attacks.add(a);
    assert.equal(attackCost,duel.get(a).cost);
    assert.ok(delay>=0&&delay<=4&&Number.isInteger(delay*10));
    assert.ok([0,1,2].includes(towers));
    assert.equal(typeof pull,'boolean');
    assert.equal(actions.length,5);
    assert.equal(actions[0].id,null);
    const ids=actions.slice(1).map(v=>v.id).sort();
    assert.equal(new Set(ids).size,4);
    const key=JSON.stringify([a,delay,towers,pull,ids]);
    assert.ok(!seen.has(key));seen.add(key);
    const opts={delay,towers,pull};
    for(const {id,x,cost,damage} of actions){
      const r=duel.calculate(a,id,opts);
      assert.ok(r.time!=null&&['clear','leak'].includes(r.status));
      if(id!==null)assert.equal(r.effectiveDelay,delay);
      assert.equal(damage,r.damage);
      assert.equal(cost,id===null?0:duel.get(id).cost);
      assert.ok(Number.isInteger(cost));
      assert.deepEqual(x,features.encode(a,id,opts));
      assert.equal(x.length,header.names.length);
      assert.ok(x.every(Number.isFinite));
    }
  }
  assert.ok(attacks.size>=60);
  assert.ok(rows.some(r=>r.actions[0].damage===0));
  assert.ok(rows.some(r=>r.actions[0].damage>0));
  assert.deepEqual([...new Set(rows.map(r=>r.towers))].sort(),[0,1,2]);
  assert.ok(rows.filter(r=>r.towers===1).length>rows.length/2);
});

test('seeded order and cards are stable when requesting a longer stream',()=>{
  const rows=(n,seed)=>[...records({contexts:n,seed})].slice(1);
  const original=rows(8,0);
  assert.deepEqual(rows(12,0).slice(0,8),original);
  assert.notDeepEqual(rows(8,1),original);
});

test('CLI emits UTF-8 JSON lines by default and refuses to replace a dataset',t=>{
  const dir=mkdtempSync(join(tmpdir(),'defense-build-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'data','rows.jsonl');
  const run=(...args)=>spawnSync(process.execPath,[require.resolve('../scripts/reference-data.js'),
    '--contexts','2','--seed','0',...args],{encoding:'utf8'});
  const stdout=run();
  assert.equal(stdout.status,0,stdout.stderr);
  const lines=stdout.stdout.trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(lines.length,3);
  assert.equal(lines[0].seed,0);
  assert.equal(lines[1].actions.length,5);
  const saved=run('--out',path);
  assert.equal(saved.status,0,saved.stderr);
  assert.equal(saved.stdout,'');
  const refused=run('--out',path);
  assert.notEqual(refused.status,0);
  assert.match(refused.stderr,/已存在/);
  assert.equal(readFileSync(path,'utf8'),stdout.stdout);
});

test('invalid counts and seeds fail before opening output files',()=>{
  for(const argv of [['--seed','-1'],['--seed','4294967296'],['--seed','1.5'],
    ['--contexts','0'],['--contexts','1.3'],['--contexts',''],['--out','  '],['--unknown']]){
    assert.throws(()=>parse(argv));
  }
  assert.equal(parse([]).contexts,6000);
});
