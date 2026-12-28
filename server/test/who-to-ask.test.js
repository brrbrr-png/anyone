import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockAverage, chanceOfYes, chooseHelpers, whyMe } from '../src/who-to-ask.js';

const people = (n, yes = 0, asked = 0) => Array.from({ length: n }, (_, id) => ({ id, yes, asked }));

test('five people who each say yes 40% of the time are enough', () => {
  const { chosen, chance } = chooseHelpers(people(50), 0.4);
  assert.equal(chosen.length, 5);
  assert.ok(Math.abs(chance - (1 - 0.6 ** 5)) < 1e-9);
});

test('reliable helpers come first, so fewer people are disturbed', () => {
  const { chosen } = chooseHelpers([...people(20), { id: 'star', yes: 19, asked: 20 }, { id: 'good', yes: 9, asked: 10 }], 0.4);
  assert.deepEqual(chosen.map((p) => p.id), ['star', 'good']);
});

test('never asks more than 8 at once, and stays honest about the lower chance', () => {
  const { chosen, chance } = chooseHelpers(people(50), 0.1);
  assert.equal(chosen.length, 8);
  assert.ok(chance < 0.6);
});

test('asks everyone when there are only a few, and nobody when there is nobody', () => {
  assert.equal(chooseHelpers(people(2), 0.4).chosen.length, 2);
  assert.deepEqual(chooseHelpers([], 0.4), { chosen: [], chance: 0 });
});

test('people with equal chances take turns', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) chooseHelpers(people(20), 0.4).chosen.forEach((p) => seen.add(p.id));
  assert.equal(seen.size, 20);
});

test('new people start at the block average, then their own answers take over', () => {
  assert.equal(blockAverage(0, 0), 0.4);
  assert.equal(chanceOfYes(0, 0, 0.3), 0.3);
  assert.ok(chanceOfYes(100, 100, 0.1) > 0.95);
  assert.ok(chanceOfYes(0, 100, 0.9) < 0.05);
});

test('"Why me?" never shows numbers about a person', () => {
  assert.match(whyMe({ type: 'Drafter', club: null, yes: 4, asked: 5 }), /usually help/);
  assert.match(whyMe({ type: 'Projector', club: 'Film Club', yes: 0, asked: 9 }), /look after the Film Club's projector/);
  assert.doesNotMatch(whyMe({ type: 'Drafter', club: null, yes: 0, asked: 9 }), /\d/);
});
