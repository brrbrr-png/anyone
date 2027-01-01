// Dates and times in words.

// Joins short texts as sentences, and leaves out the empty ones: "Now. Type-C."
export const sentences = (...parts) =>
  parts
    .filter(Boolean)
    .map((part) => `${part}.`)
    .join(' ');

const clockOf = (date) => new Date(date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayStart = (date) => new Date(date).setHours(0, 0, 0, 0);
const daysAway = (date) => Math.round((dayStart(date) - dayStart(Date.now())) / 86_400_000);

export function day(date) {
  const away = daysAway(date),
    name = new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[away] ?? name;
}
// Says the day too, unless it is today.
export const time = (date) => (daysAway(date) === 0 ? clockOf(date) : `${day(date)}, ${clockOf(date)}`);
// The same in the middle of a sentence: "by tomorrow, 2:00 pm".
export const timeIn = (date) => time(date).replace(/^(Tomorrow|Yesterday)/, (word) => word.toLowerCase());
export const span = (from, to) => `${time(from)} to ${dayStart(from) === dayStart(to) ? clockOf(to) : time(to)}`;
export const lasts = (minutes) =>
  minutes < 60 ? `${minutes} minutes` : `${+(minutes / 60).toFixed(1)} hour${minutes === 60 ? '' : 's'}`;
// "Now, for 1 hour". An item that people keep has no time.
export const nowFor = (ask) => (ask.consumable ? 'Now' : `Now, for ${lasts(ask.minutes)}`);
export const people = (n) => (n === 1 ? '1 person' : `${n} people`);
// "Iron" becomes "iron", but "HDMI cable" stays.
export const lower = (item) => (/^[A-Z]{2}|^Type-C/.test(item) ? item : item[0].toLowerCase() + item.slice(1));
export const an = (item) =>
  /shoes|phones$/i.test(item) ? `a pair of ${lower(item)}` : `${/^[aeiou]/i.test(item) ? 'an' : 'a'} ${lower(item)}`;
// "Library, main door" becomes "the Library, main door", but "Food Court 1" stays.
export const thePlace = (place) =>
  (/^(library|student plaza)\b/i.test(place) ? `the ${place}` : place).replace(/ (?=\d)/g, '\u00a0');
export const placeName = (place) => place.split(',')[0].trim();
// My own request in one line, for the lists.
export const askWords = (ask) =>
  ask.offers.length
    ? `${ask.offers[0].person} can help. Please answer`
    : ask.stillAsked
      ? 'Do you still need it?'
      : ask.quiet
        ? 'Still open. Nobody said yes yet'
        : `We asked ${people(ask.asked)}`;
