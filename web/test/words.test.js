// Dates, names and places in words.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { firstPlace, fullName, pictureOf, placeText, readPlace } from '../src/catalog.js';
import { an, lasts, lower, nowFor, people, sentences, span, thePlace, time, timeIn } from '../src/format.js';

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 29, 10, 0) }));
afterEach(() => vi.useRealTimers());
const at = (day, hour) => new Date(2026, 11, day, hour, 0);

test('a time says the day, unless it is today', () => {
  expect(time(at(29, 14))).toMatch(/^2:00\spm$/i);
  expect(time(at(30, 14))).toMatch(/^Tomorrow, 2:00\spm$/i);
  expect(timeIn(at(28, 14))).toMatch(/^yesterday, 2:00\spm$/i);
  expect(time(at(31, 14))).toMatch(/31/);
});

test('a span says the day of the end only when it is another day', () => {
  expect(span(at(30, 14), at(30, 16))).toMatch(/^Tomorrow, 2:00\spm to 4:00\spm$/i);
  expect(span(at(29, 23), at(30, 1))).toMatch(/^11:00\spm to Tomorrow, 1:00\sam$/i);
});

test('how long a loan lasts', () => {
  expect([30, 60, 90, 120].map(lasts)).toEqual(['30 minutes', '1 hour', '1.5 hours', '2 hours']);
  expect(nowFor({ minutes: 60 })).toBe('Now, for 1 hour');
  expect(nowFor({ minutes: 60, consumable: true })).toBe('Now');
});

test('items in the middle of a sentence', () => {
  expect(['Iron', 'HDMI cable', 'Type-C charger'].map(lower)).toEqual(['iron', 'HDMI cable', 'Type-C charger']);
  expect(['Iron', 'Bucket', 'Formal shoes', 'Headphones'].map(an)).toEqual([
    'an iron',
    'a bucket',
    'a pair of formal shoes',
    'a pair of headphones',
  ]);
  expect([people(1), people(3)]).toEqual(['1 person', '3 people']);
});

test('short texts become sentences, without the empty ones', () => {
  expect(sentences('Now', false, '', undefined, 'Type-C')).toBe('Now. Type-C.');
});

test('the full name has the colour or the model', () => {
  expect(fullName({ item: 'Iron' })).toBe('Iron');
  expect(fullName({ item: 'Blazer', model: 'Black' })).toBe('Black blazer');
  expect(fullName({ item: 'Laptop charger', model: 'Type-C' })).toBe('Laptop charger, Type-C');
  expect(fullName({ item: 'Scientific calculator', model: 'Casio fx-991EX' })).toBe('Casio fx-991EX');
  expect(pictureOf('Something new')).toBe('parcel');
});

test('a place is the same after we save it and read it again', () => {
  for (const place of [
    { id: 'library', spot: 'Main door' },
    { id: 'food1', spot: 'Near the counter, left' },
    { id: 'other', spot: 'Block 2, room 14' },
  ])
    expect(readPlace(placeText(place))).toEqual(place);
  expect(readPlace('')).toEqual(firstPlace());
  expect(placeText({ id: 'other', spot: 'x'.repeat(90) })).toHaveLength(60); // the limit of the server
  expect(thePlace('Library, main door')).toBe('the Library, main door');
});
