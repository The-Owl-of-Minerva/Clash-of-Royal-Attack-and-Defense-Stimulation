'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MAX,normalize,pack,unpack,analyze}=require('../coach/calibration');
const {calculate}=require('../coach/duel');

function sample(id,match,delay,observed,attack='Hog Rider',defense='Cannon'){
  const options={delay,towers:1,pull:true,gap:3.5,approach:null,compact:true,charged:false};
  return {id,match,attack,defense,options,observed};
}

test('calibration files only round-trip the fields needed to recompute predictions',()=>{
  const r=sample('a.1','g-2_v1',0.3,0);
  const encoded=pack([r]);
  assert.deepEqual(encoded,{format:'defense-calibration-v1',records:[r]});
  const [copy]=unpack(JSON.parse(JSON.stringify(encoded)));
  assert.deepEqual(copy,r);
  r.options.delay=3;
  assert.equal(encoded.records[0].options.delay,0.3);
  copy.options.gap=0;
  assert.equal(encoded.records[0].options.gap,3.5);
  for(const invalid of [null,[],{...encoded,format:'v2'},{...encoded,filename:'private.mp4'},
    {...encoded,records:[{...r,notes:'private'}]}])assert.throws(()=>unpack(invalid));
});

test('reject missing observations, invalid cards and identifiers, and off-grid conditions',()=>{
  const r=sample('a','game',1,3052);
  assert.deepEqual(normalize(r),r);
  for(const change of [{observed:null},{observed:''},{observed:-1},{observed:3053},{observed:0.5},
    {attack:'Clone'},{defense:'Mirror'},{attack:'Hog'},{defense:null},{match:'A 2'},
    {match:'!abc'},{id:'a'.repeat(49)},{match:''},{options:undefined},{options:null}]){
    assert.throws(()=>normalize({...r,...change}));
  }
  const {observed,...incomplete}=r;
  assert.throws(()=>normalize(incomplete));
  for(const change of [{delay:NaN},{delay:0.15},{delay:4.1},{delay:-0.1},{delay:'0.1'},{gap:4},
    {towers:3},{towers:'1'},{pull:1},{compact:null},{charged:'on'},{approach:7},
    {defenseGround:true},{attackSource:'Cannon'}]){
    assert.throws(()=>normalize({...r,options:{...r.options,...change}}));
  }
});

test('validate the full list including duplicate IDs, sparse lists and upper bound',()=>{
  assert.equal(MAX,500);
  const many=Array.from({length:MAX},(_,i)=>sample('a'+i,'match',0,0));
  assert.equal(unpack(pack(many)).length,MAX);
  for(const records of [null,{},Array(1),[many[0],{...many[0],match:'other'}],
    [...many,sample('another','match',0,0)]]){
    assert.throws(()=>analyze(records));
    assert.throws(()=>pack(records));
    assert.throws(()=>unpack({format:'defense-calibration-v1',records}));
  }
});

test('MAE, signed bias, RMSE and false-safe rate use the correct denominators and tie-breaks',()=>{
  // At 1.0s the Cannon prevents the hit. At 1.1s the tower takes 317.
  const r=analyze([sample('a','A',1,317),sample('b','B',1.1,0)]);
  assert.equal(r.shift,-1);
  assert.deepEqual(r.baseline,{n:2,mae:317,rmse:317,bias:0,predictedZero:1,falseSafe:1,falseSafeRate:1});
  assert.deepEqual(r.fit,{n:2,mae:158.5,rmse:Math.sqrt(317**2/2),bias:-158.5,
    predictedZero:2,falseSafe:1,falseSafeRate:0.5});
  assert.deepEqual(r.cv,r.baseline);
  assert.deepEqual(r.curve,Array.from({length:11},(_,i)=>({shift:i-5,mae:i===5?317:158.5})));
  const one=analyze([sample('a','A',1,317)]);
  assert.equal(one.shift,1);
  assert.equal(one.fit.falseSafeRate,null);
  assert.equal(one.cv,null);
  assert.equal(one.rows[0].cvShift,null);
  assert.equal(one.rows[0].cv,null);
});

test('leave-one-match-out never trains on a second push from the same game',()=>{
  const rows=[sample('a1','A',1,317),sample('b','B',1.1,0),sample('a2','A',1,317),
    sample('a3','A',1,317),sample('c','C',0,0,'Fireball')];
  const r=analyze(rows);
  assert.deepEqual([r.count,r.matches,r.usable,r.excluded,r.shift],[5,2,4,1,1]);
  assert.deepEqual(r.rows.map(x=>x.cvShift),[-1,1,-1,-1,null]);
  assert.deepEqual(r.rows.map(x=>x.cv),[0,317,0,0,null]);
  assert.equal(r.cv.mae,317);
  for(const match of ['A','B']){
    assert.equal(r.rows.find(x=>x.id[0]===match.toLowerCase()).cvShift,
      analyze(rows.filter(row=>row.match!==match)).shift);
  }
  const reversed=analyze([...rows].reverse());
  reversed.rows.reverse();
  assert.deepEqual(reversed,r);
  rows[0].observed=rows[2].observed=rows[3].observed=0;
  const edited=analyze(rows);
  assert.equal(edited.shift,-1);
  assert.equal(edited.rows[0].cvShift,r.rows[0].cvShift);
  assert.equal(edited.rows[1].cvShift,0);
});

test('every candidate shares the same support and an excluded match creates no validation fold',()=>{
  assert.deepEqual(analyze([]),{count:0,usable:0,matches:0,excluded:0,shift:null,baseline:null,
    fit:null,cv:null,rows:[],curve:[]});
  // Balloon is complete at 0.4s but partial at 0.3s. Exclude it for every offset.
  assert.notEqual(calculate('Balloon','Musketeer',{delay:0.4}).status,'partial');
  assert.equal(calculate('Balloon','Musketeer',{delay:0.3}).status,'partial');
  const blocked=[sample('1','X',0.4,240,'Balloon','Musketeer'),sample('2','Y',1,0,'Fireball'),
    sample('3','Z',1,0,'Cannon'),sample('4','Z',0,0,'Hog Rider','Tornado')];
  const none=analyze(blocked);
  assert.equal(none.excluded,4);
  assert.equal(none.matches,0);
  assert.equal(none.baseline,null);
  assert.equal(none.shift,null);
  for(const row of none.rows){
    assert.ok(row.reason);
    assert.deepEqual([row.baseline,row.fit,row.cv,row.cvShift],[null,null,null,null]);
  }
  const mixed=analyze([...blocked,sample('5','W',4,0,'Skeletons')]);
  assert.equal(mixed.matches,1);
  assert.equal(mixed.cv,null);
  assert.equal(mixed.shift,0);
  assert.equal(mixed.fit.falseSafeRate,0);
  assert.equal(mixed.rows[4].baseline,0);
  assert.equal(calculate('Skeletons','Cannon',{delay:4}).effectiveDelay,null);
});

test('time is clipped to the 0..4 s grid without dropping boundary rows or altering records',()=>{
  const rows=[sample('1','A',0,0),sample('2','B',4,875,'Goblin Barrel','The Log')];
  const before=JSON.stringify(rows);
  const r=analyze(rows);
  assert.equal(r.shift,0);
  assert.equal(r.usable,2);
  assert.deepEqual(r.curve.map(x=>x.mae),[62.5,62.5,62.5,62.5,62.5,0,0,0,0,0,0]);
  assert.equal(JSON.stringify(rows),before);
});

test('the CLI shares the isolated four-match example with the offline page',()=>{
  const sample=JSON.parse(require('../scripts/calibrate')(['--demo']));
  assert.equal(sample.synthetic,true);
  assert.equal(sample.matches,4);
  assert.equal(sample.usable,8);
  assert.equal(sample.shift,1);
  assert.equal(sample.baseline.mae,158.5);
  assert.equal(sample.fit.mae,39.625);
  assert.equal(sample.cv.mae,79.25);
  assert.equal(sample.cv.falseSafeRate,0.5);
});
