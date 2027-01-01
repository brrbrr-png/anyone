![Anyone? Three phones: the first page, an alert that someone at the Library needs an iron, and the pickup page with a code](docs/images/cover.png)

# Anyone?

Students borrow irons, calculators and chargers from each other every day, by writing in a WhatsApp group. **Anyone?** does that job properly. Tap what you need, and the app asks a few people who have it. The first yes gets the request, everyone else is told that it's sorted, and the app follows the item until it is back.

| | |
|---|---|
| **Live app** | https://anyone-wxh2.onrender.com |
| **Demo, no account needed** | https://anyone-wxh2.onrender.com/demo |
| **Demo video** | https://youtu.be/2Jg70pyGAMA |
| **Project document** | [docs/project-document.pdf](docs/project-document.pdf) |

Built for Dev Duel, Elan & nVision 2027 (IIT Hyderabad). Theme: Beyond the Group Chat. Focus area: booking shared resources.

**Contents:** [Try it](#try-it-in-two-minutes) · [One loan](#one-loan-from-start-to-end) · [Messy cases](#the-messy-parts) · [Architecture](#architecture) · [Setup](#setup) · [Tests](#tests) · [Limits](#limits) · [Credits](#built-with) · [AI tools](#ai-tools-used)

## Try it in two minutes

![The demo page: a gold card says what to do next, above the phones of the borrower and three helpers](docs/images/demo.png)

Open `/demo`. You get a private practice campus with made-up students, and you control five phones: the person who asks, three people who can help, and the admin. The gold card tells you each step. Three buttons show the hard cases:

- **All three say yes at once** sends three real requests at the same moment. Only one wins.
- **Nobody answers for 2 hours** shows that a request doesn't just disappear.
- **Make an item late** starts the rescue planner, which needs four people to agree.

## One loan, from start to end

![Five phone screens: Kabir asks, three people are asked, each sees the place first, Kabir shows a code, and Meera types it](docs/images/one-loan.png)

- **People who are probably near are asked first:** those who live at the meeting place, or used the app there in the last two hours. Then come people who often are there, and then the rest of the campus, group after group. We use no GPS.
- **If nobody says yes**, the request stays open. The app looks for new people every 15 minutes, and after 2 hours it asks "do you still need it?".
- **Everyone else can look, too.** The "Open requests" page lists what people need now, without names. Anyone can offer an item there, even one that they never listed.
- **You can also ask ahead**, for example a multimeter tomorrow from 2 to 4 pm. The owner says yes to each booking.
- **After the yes** there is a small chat. No phone numbers are shared, and the messages are deleted when the loan ends.
- **Clothes and private items need more care.** The app asks new accounts for their gender, never shows it, and uses it only for clothes, private items and hostels. An alert never names a private item.
- **At the end**, the owner taps "I got it back". Reminders go out before the return time and when the item is late.

## The messy parts

![Four phone screens: "Sorted, thanks", two questions about a late HDMI cable, and the admin page with the history of a loan](docs/images/messy-cases.png)

| What goes wrong | What the app does |
|---|---|
| Two people say yes at the same moment | The request is locked, so the second person waits and then sees "Sorted" |
| Two bookings overlap | PostgreSQL refuses the second one, even if our code has a mistake. The app offers the next free time |
| The helper doesn't come | The borrower taps "isn't there", and the app asks other people |
| Nobody types the pickup code | The app asks both people "did you meet?". Without an answer, the item is free again |
| The item is late | Reminders, and the borrower can't borrow anything else |
| Someone has that late item booked next | The rescue planner looks for another way (see below) |
| The owner never confirms the return | The borrower taps "I returned it". The loan closes after 24 hours if the owner doesn't object |
| An item is broken or lost | An admin sees the full history and decides. Someone who lost an item can't borrow until an admin allows it |
| Fake or rude requests | College email only, one open request for each person, reports, and blocks. After a report, the two people are never matched again |
| Someone lists fake items to learn who is where | No names appear before a yes |
| Too many alerts | At most 10 requests a day for each person, plus "Quiet" and "I'm away" |
| An admin has a problem of their own | Another admin must decide it |

### When an item is late

![Before: cable A is late and Asha has it booked next. After: Ravi moved from cable B to C, and Asha has cable B](docs/images/rescue-plan.png)

If someone else has an item with free time, the planner proposes it. If every item is taken, it looks for a chain, as in the picture. **Nothing moves until every borrower and every new owner says yes.** Then all moves are saved in one transaction. If one person says no or doesn't answer, nothing changes, and the next plan leaves that person out. A plan has at most three moves.

[`WHAT-WE-BUILT.md`](WHAT-WE-BUILT.md) has every rule and the reason for it.

## Architecture

![The website talks to a Node.js server with an API, a worker and an alert sender. Everything is kept in PostgreSQL](docs/images/architecture.png)

- **The database protects the important rule.** An exclusion constraint on `bookings` makes it impossible to save two active bookings of one item that overlap. Every change also locks its request or booking first.
- **A restart loses nothing.** Each deadline and each unsent alert is a row in PostgreSQL. The worker looks every second for what is due.
- **Several servers can share the work** by locking rows. If one is killed, another takes over its timers at once and its unsent alerts after 30 seconds. An alert can rarely arrive twice, and then the second one replaces the first on the phone.
- **Live updates** use PostgreSQL `LISTEN/NOTIFY` and one open connection to each phone. So we need no Redis and no message queue.

**Main tables**

| Table | What it keeps |
|---|---|
| `blocks`, `areas`, `users` | A campus, its hostels, and its students and admins |
| `item_types`, `items` | The list of things people can ask for, and who has one |
| `asks`, `pings` | A request for now, and what each person who was asked said |
| `bookings` | Every loan, now or later, with its time range and status |
| `plans`, `plan_moves` | A rescue plan, and the yes or no for each move |
| `events`, `deliveries` | Everything that happened, and one row for each alert to each phone |
| `reports`, `refusals` | Who reported whom, and which owners are out for a booking |

<details>
<summary><b>Where to find things in the code</b></summary>

| File in `server/` | What it does |
|---|---|
| `db/schema.sql` | The main tables, and the rule that stops double bookings |
| `db/details.sql` | What we added later: descriptions, places, models, hostels, passwords and suggested items |
| `src/api.js` | The web API |
| `src/who-to-ask.js`, `src/asks.js` | Picks whom to ask. Asking, accepting, and the next group |
| `src/bookings.js` | Booking ahead, pickup codes, returns, late items and problems |
| `src/planner.js`, `src/plans.js` | Finds the best rescue plan, then asks everyone and moves the bookings |
| `src/worker.js` | Acts when time runs out |
| `src/alerts.js`, `src/live.js` | Phone alerts, and live updates for open phones |
| `src/chat.js` | The messages of a loan, and when they are deleted |
| `src/auth.js`, `src/passwords.js` | Sign-in with a password, after a code by email |
| `src/admin.js` | Reports, and what an admin can do |
| `src/rules.js` | The numbers and checks that all parts share |
| `src/awake.js` | Keeps a free Render site awake |
| `src/demo.js` | A private practice campus for every visitor |

| File in `web/src/` | What it does |
|---|---|
| `App.jsx`, `router.js` | Choose the screen for the address |
| `data.jsx`, `api.js` | The data that all screens share, and every call to the server |
| `ui.jsx`, `style.css` | The parts that screens are made of, and how they look |
| `push.js`, `../public/sw.js` | Phone alerts, also when the site is closed |
| `screens/`, `art/` | The screens, and our own drawings |

</details>

## Setup

### On your computer

You need Node.js 20.19 or newer (or 22.12 or newer). You don't need to install PostgreSQL, because the project starts its own copy.

```
cd web
npm install
npm run build
cd ../server
npm install
npm run dev
```

Open http://localhost:3000. Create an account with any `@college.edu` email. The code is printed in the terminal.

To change the website, keep the server running, run `npm run dev` in `web/` in a second terminal, and open http://localhost:5173.

### On a server

1. Create a PostgreSQL database, copy `server/.env.example` to `server/.env`, and fill it in. Use a direct database connection, because `LISTEN` doesn't work through a pooler in transaction mode.
2. Prepare the database once, with the name of your campus: `npm run setup -- "Main campus"` in `server/`. After that, an admin adds the hostels in the app, under Account, Admin.
3. Build the website: `npm install` and `npm run build` in `web/`. The server shows it from `web/dist`.
4. Start the server with `npm start` in `server/`, behind something that adds HTTPS. The host must not sleep, because the timers run in the server. On Render, the server visits its own address every 10 minutes, so a free site stays awake.

For a newer version, build the website again and restart the server. It adds new columns and items to an older database by itself.

## Tests

Run `npm test` in `server/`. It starts its own PostgreSQL. For the website, run `npm test` in `web/`.

GitHub runs both after each push and for each pull request ([`tests.yml`](.github/workflows/tests.yml)). It also builds the website and checks the layout of its code. `npm run format` in `web/` corrects the layout.

| Check | Result on 29 December 2026 |
|---|---|
| Automatic server tests | 238 of 238 pass |
| Three people accept one request at the same moment, 20 times, with [`tools/race_check.py`](tools/race_check.py) on a local server and on the live site | Exactly one winner, 20 of 20 each time |

The tests also kill one of two servers in the middle of a request, and compare the planner with a program that tries every possible plan in 500 random cases.

## Limits

- It needs enough people on one campus. If nobody listed an item, nobody gets an alert, and the request only shows under "Open requests".
- It can't force anyone to return an item. It has the code, the history, and the admin.
- It only guesses who is near, and it doesn't check that a person really lives in the hostel that they choose.
- A rescue plan works only if the campus has another bookable item that fits, and everyone agrees. A long chain needs up to six yeses, so it will often fail.
- On an iPhone, alerts work only after the site is added to the home screen.
- The seven places on the map are examples, in `web/src/catalog.js`.

**Known problems that we have not fixed yet:**

- Someone who asks and cancels many times can use up the daily alerts of the helpers.
- Someone with a late item can still collect an item that they booked before.
- After 24 hours, an owner can't report a false "I returned it" any more.
- If an owner reports a problem and then finds the item, only an admin can close it.
- A late loan gives one alert when it becomes late, and no more reminders after that.

## Built with

**Website:** [React](https://react.dev), [Vite](https://vite.dev) and [GSAP](https://gsap.com) for animation. The typefaces are [Special Gothic Expanded One](https://fonts.google.com/specimen/Special+Gothic+Expanded+One) and [Special Gothic](https://github.com/alistairmccready/Special-Gothic) (SIL Open Font License). A few line icons come from [Lucide](https://lucide.dev). The style of the drawings is inspired by [react.gg](https://react.gg). We made all the pictures ourselves with code, and copied none.

**Server:** Node.js and PostgreSQL, with [Express](https://expressjs.com) (web server), [node-postgres](https://node-postgres.com) (database), [Nodemailer](https://nodemailer.com) (email), [web-push](https://github.com/web-push-libs/web-push) (alerts) and [embedded-postgres](https://github.com/leinelissen/embedded-postgres) (development and tests).

**Website tests:** [Vitest](https://vitest.dev), [Testing Library](https://testing-library.com) and [jsdom](https://github.com/jsdom/jsdom). [Prettier](https://prettier.io) keeps the code in one layout.

## AI tools used

- **Claude Code:** planning, code, tests, the design and drawings of the website, this README and the project document.
- **ChatGPT:** comparing ideas.
- **Codex:** criticising and ranking ideas.
