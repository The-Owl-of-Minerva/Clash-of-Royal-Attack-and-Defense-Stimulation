'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {measureDelay} = require('../coach/replay.js');

test('video timing uses raw seconds for the valid range, including both endpoints', () => {
  assert.equal(measureDelay(0, 0).delay, 0);
  assert.equal(measureDelay(10.24, 14.24).delay, 4);
  assert.equal(measureDelay(0.69, 4.69).delay, 4);
  for (const pair of [[1, 0.999], [2.52, 6.521], [0, 4.000001], [null, 1], [1, null],
    [-1, 1], [NaN, 0], [Infinity, Infinity], ['1', 1]]) {
    assert.equal(measureDelay(...pair).delay, null);
  }
  assert.match(measureDelay(4, 3).label, /早于零点/);
  assert.match(measureDelay(0, 4.01).label, /超出/);
});

test('display precision does not cause double rounding at tenths', () => {
  const near = measureDelay(80, 81.249);
  assert.match(near.label, /1\.25 秒/);
  assert.equal(near.delay, 1.2);
  assert.equal(measureDelay(1000, 1000.05).delay, 0.1);
  assert.equal(measureDelay(122, 122.95).delay, 1);
  assert.equal(measureDelay(40, 43.999).delay, 4);
});

// Exercise the player event bindings without a media decoder or real video.
test('only loaded local files enable measurement and replacing a file clears the markers', () => {
  const applied = [], calibration = [], n = {}, fields = {};
  const element = () => ({value:'', validity:{valid:true}, classList:{toggle(){},add(){}},
    pause(){}, load(){}, removeAttribute(){}, replaceChildren(){}, append(){}, reset(){}});
  const root = {...element(),
    set innerHTML(html) {
      for (const [, key] of html.matchAll(/data-rp="(\w+)"/g)) n[key] = element();
      n.form.elements = Object.assign([], {namedItem:key=>fields[key]??=element()});
    },
    querySelector(query) { return n[query.split('"')[1]]; }
  };
  const g = {document:{createElement:element}, localStorage:{getItem:()=>null},
    URL:{createObjectURL:f=>'blob:'+f.name, revokeObjectURL(){}},
    DuelUI:{applyDelay:d=>applied.push(d),toCalibration:(d,hp)=>calibration.push([d,hp])}};
  g.window = g;
  vm.runInNewContext(fs.readFileSync(require.resolve('../coach/replay.js'), 'utf8'), g);
  g.ReplayNotes.mount(root);
  const open = name => {
    n.file.files = [{name,size:1,lastModified:1}];
    n.file.onchange();
    assert.ok(n.attackMark.disabled && n.applyDelay.disabled);
    Object.assign(n.video, {currentSrc:n.video.src, duration:20, currentTime:0});
    n.video.onloadedmetadata();
  };
  assert.ok(n.timing.hidden && n.attackMark.disabled && n.applyDelay.disabled);
  open('one.mp4');
  assert.equal(n.timing.hidden, false);
  n.stepBack.onclick();
  assert.equal(n.video.currentTime, 0);
  n.stepForward.onclick();
  assert.equal(n.video.currentTime, 0.1);
  n.attackMark.onclick();
  assert.ok(n.applyDelay.disabled);
  n.video.currentTime = 0.85;
  n.defenseMark.onclick();
  assert.equal(n.applyDelay.disabled, false);
  n.applyDelay.onclick();
  assert.deepEqual(applied, [0.8]);
  n.toCalibration.onclick();
  n.result.hidden=false;
  for(const k of ['main','spell','other']){
    const hp=k==='main'?317:0;
    Object.assign(fields[k],{value:String(hp),valueAsNumber:hp});
  }
  n.toCalibration.onclick();
  fields.other.value='';
  n.toCalibration.onclick();
  assert.deepEqual(calibration,[[0.8,null],[0.8,317],[0.8,null]]);
  open('two.mp4');
  assert.ok(n.toCalibration.disabled);
  assert.ok(n.applyDelay.disabled);
  assert.equal(n.attackTime.textContent, '未标记');
  assert.equal(n.defenseTime.textContent, '未标记');
  n.attackMark.onclick();
  n.video.currentTime = 19.99;
  n.stepForward.onclick();
  assert.equal(n.video.currentTime, 20);
  n.defenseMark.onclick();
  assert.ok(n.applyDelay.disabled);
  n.unload.onclick();
  assert.ok(n.timing.hidden && n.applyDelay.disabled);
});
