'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decks, costs, generate, distance, minimumCycle } = require('../coach/cycle.js');

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test('cycle state follows the last sighting and remains in hand past four other plays', () => {
  const [card, ...rest] = decks.hog;
  for (let n = 0; n <= rest.length; ++n) {
    assert.equal(distance([card, ...rest.slice(0, n)], card), Math.max(4 - n, 0));
  }
  assert.equal(distance([card, ...rest, card], card), 4);
  assert.throws(() => distance(rest, card), RangeError);
});

test('every generated play is in hand, with a FIFO draw and correct final answer', () => {
  const rand = random(801);
  for (const deck of Object.values(decks)) {
    for (const target of deck) {
      const seen = new Set();
      let repeated = false;
      for (let trial = 0; trial < 150; trial++) {
        const { start, plays, remaining } = generate(deck, target, rand);
        assert.deepEqual(start.slice().sort(), deck.slice().sort());
        assert.ok(plays.includes(target));
        assert.ok(plays.length >= 8 && plays.length <= 13);
        const hand = new Set(start.slice(0, 4)), queue = start.slice(4);
        for (const c of plays) {
          assert.ok(hand.delete(c), 'not in hand: ' + c);
          hand.add(queue.shift());
          queue.push(c);
          assert.equal(hand.size, 4);
        }
        assert.equal(remaining, hand.has(target) ? 0 : queue.indexOf(target) + 1);
        seen.add(remaining);
        if (plays.indexOf(target) !== plays.lastIndexOf(target)) repeated = true;
      }
      assert.equal(seen.size, 5);
      assert.ok(repeated);
    }
  }
});

test('seeded rounds reproduce without modifying the deck, malformed decks are rejected', () => {
  const deck = Object.freeze(decks.bait.slice());
  assert.deepEqual(generate(deck, deck[2], random(8)), generate(deck, deck[2], random(8)));
  assert.throws(() => generate([...deck.slice(1), deck[1]], deck[1]), RangeError);
  assert.throws(() => generate(deck, '火球'), RangeError);
});

test('shortest possible cycle excludes the just-played card and the cost of playing it again', () => {
  assert.equal(minimumCycle(decks.hog, '复仇滚木').cost, 7);
  assert.equal(minimumCycle(decks.hog, '火枪手').cost, 6);
  assert.equal(minimumCycle(decks.bait, '哥布林飞桶').cost, 9);
  for (const deck of Object.values(decks)) for (const target of deck) {
    const { cards, cost } = minimumCycle(deck, target);
    assert.equal(new Set(cards).size, 4);
    assert.ok(!cards.includes(target));
    assert.equal(cost, cards.reduce((sum, c) => sum + costs[c], 0));
  }
});
