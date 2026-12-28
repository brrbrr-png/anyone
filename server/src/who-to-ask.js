// Decides who to ask: the smallest group that will probably give us a yes.
const TARGET = 0.9;        // stop adding people once the chance of at least one yes is this high
const MAX_GROUP = 8;
const HISTORY_WEIGHT = 5;  // a new person is treated as if they had answered 5 times like the average person

// How often people in this block say yes. An empty block starts at 2 out of 5.
export const blockAverage = (yes, asked) => (yes + 2) / (asked + 5);

// One person's chance of saying yes. It starts at the block's average, and their own answers slowly take over.
export const chanceOfYes = (yes, asked, average) => (yes + HISTORY_WEIGHT * average) / (asked + HISTORY_WEIGHT);

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// people: [{ id, yes, asked }]. askAll skips the target, for the demo, where every phone is on screen. Returns the chosen people and the chance that at least one says yes.
export function chooseHelpers(people, average, askAll = false) {
  // Shuffling first means people with equal chances take turns.
  const ranked = shuffle(people)
    .map((p) => ({ ...p, chance: chanceOfYes(p.yes, p.asked, average) }))
    .sort((a, b) => b.chance - a.chance);

  const chosen = [];
  let everyoneSaysNo = 1;
  for (const person of ranked) {
    if (chosen.length === MAX_GROUP || (!askAll && 1 - everyoneSaysNo >= TARGET)) break;
    chosen.push(person);
    everyoneSaysNo *= 1 - person.chance;
  }
  return { chosen, chance: 1 - everyoneSaysNo };
}

// The "Why me?" line. It never shows anyone's numbers.
export function whyMe({ type, club, yes, asked }) {
  const has = club ? `You look after the ${club}'s ${type.toLowerCase()}` : `You listed "${type}" as something you can lend`;
  return asked >= 3 && yes / asked >= 0.5 ? `${has}, and you usually help.` : `${has}, and you live in this block.`;
}
