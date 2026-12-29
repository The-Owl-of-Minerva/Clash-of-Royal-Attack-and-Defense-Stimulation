'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matrix, parse } = require('../scripts/matrix.js');

// Small synthetic fixture so CSV formatting tests don't depend on a particular balance patch.
const model = {
  cards: [
    { id:'Card A', name:'甲', cost:3 },
    { id:'Card B', name:'乙', cost:null }
  ],
  calculate(a,d,opts) {
    assert.deepEqual(Object.keys(opts).sort(),['delay','pull','towers']);
    if(a==='Card B'||d==='Card B') {
      return { status:'context', damage:null, delta:null, time:null, hits:null, other:null,
        effectiveDelay:null, notes:['a,b','"c"\nd'] };
    }
    return { status:'clear', damage:0, delta:0, time:opts.delay, hits:0, other:0,
      effectiveDelay:opts.delay, notes:[] };
  }
};
const records = args => Array.from(matrix(model,parse(args)));

test('matrix exports the ordered product including the diagonal, preserving zeroes, nulls and CSV quoting', () => {
  const [header,...rows] = records([]);
  assert.equal(header.trim().split(',').length,14);
  assert.equal(rows.length,4);
  assert.equal(rows[0],'Card A,甲,3,Card A,甲,3,1,0,true,clear,0,0,0,\r\n');
  assert.equal(rows[1],'Card A,甲,3,Card B,乙,,1,0,true,context,,,,"a,b | ""c""\nd"\r\n');
  assert.ok(rows[2].startsWith('Card B,乙,,Card A,甲,3,'));
  assert.ok(rows[3].startsWith('Card B,乙,,Card B,乙,,'));
});

test('matrix filters both axes with repeated full card names and forwards numeric and boolean settings', () => {
  const [, ...rows] = records(['--attack','甲','--attack','card a','--defense','乙',
    '--defense','Card A','--towers','0','--delay','0.25','--pull','false']);
  assert.equal(rows.length,2);
  assert.ok(rows[0].startsWith('Card A,甲,3,Card B,乙,,'));
  assert.equal(rows[1],'Card A,甲,3,Card A,甲,3,0,0.25,false,clear,0,0,0.25,\r\n');
  assert.equal(records(['--defense','Card A']).length,3);
  assert.equal(records(['--attack','Card A','--defense','甲']).length,2);
});

test('bad options or names fail before producing CSV', () => {
  for (const args of [['--attack','卡'],['--defense',''],['--towers','3'],['--delay','4.01'],
    ['--delay',''],['--delay','NaN'],['--pull','no'],['--out',''],['--unknown']]) {
    assert.throws(()=>matrix(model,parse(args)));
  }
});

test('sweep recomputes each selected pair at exactly 41 decisecond offsets, retaining filters', () => {
  const [header,...rows] = records(['--sweep','--attack','甲','--towers','2','--pull','false']);
  assert.equal(header.trim().split(',').length,17);
  assert.ok(header.endsWith(',time_s,main_hits,other_damage,effective_delay_s,notes\r\n'));
  assert.equal(rows.length,2*41);
  for (let tick=0;tick<=40;tick++) {
    const label = Math.floor(tick/10)+'.'+(tick%10);
    const delay = Number(label);
    assert.equal(rows[tick],'Card A,甲,3,Card A,甲,3,2,'+label+',false,clear,0,0,'+delay+',0,0,'+delay+',\r\n');
    assert.equal(rows[tick+41],'Card A,甲,3,Card B,乙,,2,'+label+',false,context,,,,,,,"a,b | ""c""\nd"\r\n');
  }
  assert.equal(records(['--sweep']).length,1+4*41);
});

test('sweep distinguishes requested delay from activation, including missed deployments', () => {
  const engine = { ...model, calculate(a,d,opts) {
    assert.equal(a,'Card B');
    assert.equal(d,'Card A');
    assert.equal(opts.towers,0);
    assert.equal(opts.pull,false);
    return { status:'leak', damage:450, delta:null, time:1.5, hits:2, other:50,
      effectiveDelay:opts.delay<1 ? opts.delay+0.5 : null, notes:[] };
  }};
  const [, ...rows] = matrix(engine,parse(['--sweep','--attack','乙','--defense','甲','--towers','0','--pull','false']));
  assert.equal(rows.length,41);
  assert.ok(rows[5].endsWith(',0.5,false,leak,450,,1.5,2,50,1,\r\n'));
  assert.ok(rows[10].endsWith(',1.0,false,leak,450,,1.5,2,50,,\r\n'));
});

test('sweep and explicit delay are mutually exclusive even for zero', () => {
  assert.throws(()=>parse(['--sweep','--delay','0']),/--sweep.*--delay/);
  assert.throws(()=>parse(['--delay=0.25','--sweep']),/--sweep.*--delay/);
});
