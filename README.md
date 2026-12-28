# Anyone?

Borrow what you need from someone in your own hostel block, without messaging 200 people.

Tap what you need, such as an iron or a screwdriver. Anyone? asks a few people who have the item, and tries the next few if nobody answers. When one says yes, everyone else is told it's sorted. You can also ask for an item ahead, without double bookings, and an item that nobody collects is released.

Built for Dev Duel, Elan \& nVision 2027 (IIT Hyderabad).
Theme: Beyond the Group Chat. Focus area: Booking shared resources.

**Status:** the server is built and tested: asking, booking, pickup, returns, sign-in, alerts, reports and admin tools. Next: the website and the live link.

## Run it on your computer

You need Node.js 20.12 or newer. You don't need to install PostgreSQL, because the project starts its own copy.

```
cd server
npm install
npm run dev
```

Sign in with any `@college.edu` email. The code is printed in the terminal.

Run the tests with `npm test`.

## Run it on a server

1. Create a PostgreSQL database, copy `server/.env.example` to `server/.env`, and fill it in.
2. Prepare the database once, with the names of your blocks: `npm run setup -- "Block A" "Block B"`
3. Start it with `npm start`, behind something that adds HTTPS.

## How it works

A website talks to one Express server, which keeps everything in PostgreSQL. The server also runs two small jobs every second: a worker that acts when time runs out, and a sender for phone alerts. Every deadline and every unsent alert is stored in the database, so a restart loses neither.

You can run several servers on one database. They share the work by locking rows, so each job is done once. If one server is killed, another one takes over its timers at once and its unsent alerts after 30 seconds. An alert that fails is tried again after 5, 20 and 60 seconds. In rare cases an alert arrives twice, and then the second one replaces the first on the phone.

Open phones get live updates: PostgreSQL tells every server who should look again (`LISTEN/NOTIFY`), and the server passes that signal to the phone. `LISTEN` needs a direct database connection, not a pooler in transaction mode.

| File in `server/` | What it does |
|---|---|
| `db/schema.sql` | The main tables, and the rule that stops double bookings |
| `src/who-to-ask.js` | Picks which people to ask, and how many |
| `src/asks.js` | Asking, accepting, declining and trying the next group |
| `src/bookings.js` | Booking ahead, pickup codes, returns, late items and problems |
| `src/planner.js` | When an item is late, finds the best way to move the next bookings to other units |
| `src/plans.js` | Asks everyone in such a plan, and moves the bookings only if all say yes |
| `src/worker.js` | Acts when time runs out |
| `src/admin.js` | Reports, and what a block's admin can do |
| `src/auth.js` | Sign-in with a code sent to a college email |
| `src/alerts.js` | Turns events into phone alerts |
| `src/live.js` | Tells open phones that something changed |
| `src/api.js` | The web API |
| `src/demo.js` | A private practice block for every visitor |

### Nobody is booked or moved without a yes

- **The owner says yes to each booking.** Until then it is a request that keeps the time free. If the owner says no, or doesn't answer in time, the app looks for someone else and never asks that owner about the same booking again. Club items are the exception: when the person who looks after one switches on "bookable", that is the club's yes.
- **The borrower chooses the model.** Items have a model, such as "Casio fx-991EX". Someone books "any model" or "only this model", and in the second case another model is never offered.
- **An owner who goes home sets a return date.** Their items can't be booked or asked for until then. Bookings that they already agreed to are treated as "I can't".
- **An old yes is checked.** Two hours before the start, the app asks the owner "is this still OK?" if they said yes long before. If they don't answer, the booking stays, but the borrower is warned and the app looks for a backup.

### When an item is late

Someone who books a type ("any multimeter") gets one unit. If that unit is late, or its owner can't lend it, the planner looks for another one. If every unit is taken, it looks for a chain: Ravi moves from B to C, so that Asha can move from A to B.

The planner only makes a proposal. The app asks every student whose booking would move and every new owner, and keeps the units free while they think. They get 10 minutes, or more if the start is far away. If everyone says yes, all moves are saved in one transaction, and PostgreSQL checks for double bookings before it accepts them. If one person says no or doesn't answer, nothing changes, and the next plan leaves that person out.

A plan has at most three moves, and the planner picks the one that needs a yes from the fewest people. Nobody is asked to move for someone else twice, or within 30 minutes of their start. If there is no time or no plan, the app starts a new "need it now" search at the start time. That search always asks first too.

## Limits

- It needs enough people in one block to be useful.
- It can't force anyone to return an item.
- A late item can be replaced only if the block has another bookable one that fits, and if everyone agrees. A long chain needs up to six yeses, so it will often fail.
- While a plan waits for answers, its units can't be booked. An owner can still lend one to someone who needs it now, and then the plan ends.
- On an iPhone, alerts work only after the site is added to the home screen.

## Built with

Node.js and PostgreSQL, with [Express](https://expressjs.com) (web server), [node-postgres](https://node-postgres.com) (database), [Nodemailer](https://nodemailer.com) (email), [web-push](https://github.com/web-push-libs/web-push) (alerts) and [embedded-postgres](https://github.com/leinelissen/embedded-postgres) (development and tests).

## AI tools used

Claude Code, for planning, code and tests. ChatGPT, for comparing ideas. Codex, for criticising and ranking ideas.
