# Anyone?

Borrow what you need from someone in your own hostel block, without messaging 200 people.

Tap what you need, such as an iron or a screwdriver. Anyone? asks a few people who have the item, and tries the next few if nobody answers. When one says yes, everyone else is told it's sorted. You can also book an item ahead, without double bookings, and an item that nobody collects is released.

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

A website talks to one Express server, which keeps everything in PostgreSQL. The server also runs two small jobs every second: a worker that acts when time runs out, and a sender for phone alerts. Every deadline is stored in the database, so a restart loses nothing.

| File in `server/` | What it does |
|---|---|
| `db/schema.sql` | The main tables, and the rule that stops double bookings |
| `src/who-to-ask.js` | Picks which people to ask, and how many |
| `src/asks.js` | Asking, accepting, declining and trying the next group |
| `src/bookings.js` | Booking ahead, pickup codes, returns, late items and problems |
| `src/worker.js` | Acts when time runs out |
| `src/admin.js` | Reports, and what a block's admin can do |
| `src/auth.js` | Sign-in with a code sent to a college email |
| `src/alerts.js` | Turns events into phone alerts |
| `src/api.js` | The web API |
| `src/demo.js` | A private practice block for every visitor |

## Limits

- It needs enough people in one block to be useful.
- It can't force anyone to return an item.
- On an iPhone, alerts work only after the site is added to the home screen.

## Built with

Node.js and PostgreSQL, with [Express](https://expressjs.com) (web server), [node-postgres](https://node-postgres.com) (database), [Nodemailer](https://nodemailer.com) (email), [web-push](https://github.com/web-push-libs/web-push) (alerts) and [embedded-postgres](https://github.com/leinelissen/embedded-postgres) (development and tests).

## AI tools used

Claude Code, for planning, code and tests. ChatGPT, for comparing ideas. Codex, for criticising and ranking ideas.
