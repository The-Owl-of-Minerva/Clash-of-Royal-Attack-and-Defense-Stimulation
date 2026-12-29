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
      return { status:'context', damage:null, delta:null, time:null, notes:['a,b','"c"\nd'] };
    }
    return { status:'clear', damage:0, delta:0, time:opts.delay, notes:[] };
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
