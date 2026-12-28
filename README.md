# Anyone?

Borrow what you need from someone in your own hostel block, without messaging 200 people.

Tap what you need, such as a calculator or a lab coat. Anyone? asks only the few people most likely to help. When one says yes, everyone else is told it's sorted. You can also book an item ahead, without double bookings or no-shows.

Built for Dev Duel, Elan \& nVision 2027 (IIT Hyderabad).
Theme: Beyond the Group Chat. Focus area: Booking shared resources.

**Status:** the core works and is tested: asking, accepting, booking ahead, pickup codes, returns and no-shows. Next: login, web API, website and the live link.

## Run the tests

You need Node.js 20 or newer. You don't need to install PostgreSQL, because the tests start their own copy.

```
cd server
npm install
npm test
```

## How the code is organised

| File in `server/` | What it does |
|---|---|
| `db/schema.sql` | The tables, and the rule that stops double bookings |
| `db/sample-block.js` | A made-up hostel block for testing and demos |
| `src/who-to-ask.js` | Picks the fewest people likely to give a yes |
| `src/asks.js` | Asking, accepting, declining and trying the next group |
| `src/bookings.js` | Booking ahead, pickup codes, returns and disputes |
| `src/worker.js` | Acts when time runs out: next group, late items, no-shows |

## Tech stack

Node.js and PostgreSQL. Libraries: [`pg`](https://node-postgres.com) (database driver) and [`embedded-postgres`](https://github.com/leinelissen/embedded-postgres) (tests only).

## AI tools used

Claude Code, for planning and code. ChatGPT, for comparing ideas.

