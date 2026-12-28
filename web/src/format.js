// Dates and times in words.
const clockOf = (date) => new Date(date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayStart = (date) => new Date(date).setHours(0, 0, 0, 0);
const daysAway = (date) => Math.round((dayStart(date) - dayStart(Date.now())) / 86_400_000);

export function day(date) {
  const away = daysAway(date), name = new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[away] ?? name;
}
// Says the day too, unless it is today.
export const time = (date) => (daysAway(date) === 0 ? clockOf(date) : `${day(date)}, ${clockOf(date)}`);
export const span = (from, to) => `${time(from)} to ${dayStart(from) === dayStart(to) ? clockOf(to) : time(to)}`;
export const lasts = (minutes) => (minutes < 60 ? `${minutes} minutes` : `${+(minutes / 60).toFixed(1)} hour${minutes === 60 ? '' : 's'}`);
export const people = (n) => (n === 1 ? '1 person' : `${n} people`);
export const lower = (item) => (/^[A-Z]{2}|^Type-C/.test(item) ? item : item[0].toLowerCase() + item.slice(1)); // "HDMI cable" stays
export const an = (item) => `${/^[aeiou]/i.test(item) ? 'an' : 'a'} ${lower(item)}`;
// "Library, main door" becomes "the Library, main door", but "Block 14" stays.
export const thePlace = (place) => (/^(the|block|hostel)\b/i.test(place) ? place : `the ${place}`).replace(/ (?=\d)/g, '\u00a0');
export const placeName = (place) => place.split(',')[0].trim();
