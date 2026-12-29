# Anyone?

Borrow what you need from someone on your campus, without messaging 200 people.

Tap what you need, such as an iron or a screwdriver. Anyone? asks a few people who have the item, and tries the next few if nobody answers. When one says yes, everyone else is told it's sorted. You can also ask for an item ahead, without double bookings, and an item that nobody collects is released.

Built for Dev Duel, Elan \& nVision 2027 (IIT Hyderabad).
Theme: Beyond the Group Chat. Focus area: Booking shared resources.

**Try it without an account:** open `/demo` on the site. You get a private practice campus with made-up students, and you control the phones of the person who asks, three people who can help, and the admin. A yellow card tells you each step. There you can also let three people say yes at the same moment, skip two hours to see what happens when nobody answers, and make an item late.

## Run it on your computer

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

To change the website, keep the server running, start `npm run dev` in `web/` in a second terminal, and open http://localhost:5173. It shows each change at once.

Run the server tests with `npm test` in `server/`.

## Run it on a server

1. Create a PostgreSQL database, copy `server/.env.example` to `server/.env`, and fill it in.
2. Prepare the database once, with the name of your campus: `npm run setup -- "Main campus"`. With more than one name, each one is a separate group of students, and people choose theirs when they join. After that, an admin adds the hostels in the app, under Account, Admin.
3. Build the website: `npm install` and `npm run build` in `web/`. The server shows it from `web/dist`.
4. Start the server with `npm start`, behind something that adds HTTPS.

When you install a newer version, build the website again and restart the server. The server adds new columns and items to an older database by itself.

## How it works

A website talks to one Express server, which keeps everything in PostgreSQL. The server also runs two small jobs every second: a worker that acts when time runs out, and a sender for phone alerts. Every deadline and every unsent alert is stored in the database, so a restart loses neither.

You can run several servers on one database. They share the work by locking rows, so each job is done once. If one server is killed, another one takes over its timers at once and its unsent alerts after 30 seconds. An alert that fails is tried again after 5, 20 and 60 seconds. In rare cases an alert arrives twice, and then the second one replaces the first on the phone.

Open phones get live updates: PostgreSQL tells every server who should look again (`LISTEN/NOTIFY`), and the server passes that signal to the phone. `LISTEN` needs a direct database connection, not a pooler in transaction mode.

| File in `server/` | What it does |
|---|---|
| `db/schema.sql` | The main tables, and the rule that stops double bookings |
| `db/details.sql` | What we added later: descriptions, places, models, hostels and suggested items |
| `db/item-types.js` | The list of items, their groups and the usual models |
| `src/who-to-ask.js` | Picks which people to ask, and how many |
| `src/asks.js` | Asking, accepting, declining and trying the next group |
| `src/bookings.js` | Booking ahead, pickup codes, returns, late items and problems |
| `src/planner.js` | When an item is late, finds the best way to move the next bookings to other units |
| `src/plans.js` | Asks everyone in such a plan, and moves the bookings only if all say yes |
| `src/worker.js` | Acts when time runs out |
| `src/admin.js` | Reports, and what an admin can do |
| `src/auth.js`, `src/passwords.js` | Sign-in with a password. A code by email comes first, and after a forgotten password |
| `db/hostels.js` | The hostels of the campus, and who can live in each one |
| `src/alerts.js` | Turns events into phone alerts |
| `src/live.js` | Tells open phones that something changed |
| `src/api.js` | The web API |
| `src/demo.js` | A private practice campus for every visitor |

| File in `web/src/` | What it does |
|---|---|
| `App.jsx`, `router.js` | Choose the screen for the address, so Back, reload and links from alerts work |
| `data.jsx` | The data that all screens share. It asks again when the server says that something changed |
| `api.js` | Every call to the server, with errors in plain words |
| `ui.jsx`, `style.css` | The parts that screens are made of, and how they look |
| `catalog.js` | Groups, pictures and the places on the campus map |
| `push.js`, `../public/sw.js` | Phone alerts, also when the site is closed |
| `screens/` | The screens: `Borrow`, `Request` (waiting), `Booking`, `Lend`, `Activity`, `Items`, `Account`, `Admin`, `SignIn`, `Demo` |
| `art/` | Our own drawings and the scenes that the backpack plays in |

### What people see, and when

- **An alert starts with the place**, such as "At the Library? Someone needs your calculator". The app can't know where people are, so the person decides if they are near.
- **People who are probably near are asked first.** These are people who live at the meeting place, or who asked, lent or borrowed there in the last two hours. After them come the people who told us that they spend most of their time there. Then we ask the rest of the campus. We use no GPS, because a closed website can't read it.
- **The borrower chooses who sees the request:** the full campus, or only the people who live in one hostel. They can open it to the full campus later with one tap.
- **It shows no name.** Someone could add fake items to learn who is where. The names appear only after a yes.
- **A few words can go with each request and each item**, up to 80 characters, for example "round pin, for a Dell laptop". The app only shows them. A person decides if the item is suitable. A private item never shows its name or description on a locked phone.
- **One person gets at most 10 requests a day** for items that others need now.

### A request stays open until the borrower ends it

- **If nobody says yes, the request does not disappear.** It waits, and the app looks for new people every 15 minutes. After 2 hours it asks the borrower "do you still need it?". Only without an answer for 30 minutes does the request end.
- **Everyone can look, but we alert only a few.** The "Open requests" page shows what people need now, without names and without private items. Anyone can say "I have this", also for an item that they never listed. It is an offer, and the borrower decides. One person can have 3 open offers.
- **A late yes is an offer, not a booking.** The borrower may have left, so the app asks them first. This also works up to 12 hours after the request ended. The offer waits 15 minutes and does not reserve the item.
- **"Sorted" means that the borrower really has one.** If the request was cancelled or ended, the helper sees that instead.
- **The owner decides if an item comes back.** With "They can keep it", there is no return time, and the item leaves their list after the handover.

### Finding each other without phone numbers

- **A small chat** opens after the yes and stays until the item is back. People type their own words, or tap a quick message: "I am on my way", "I am here", "I am 10 minutes late" (this also gives 10 more minutes). A limit for each minute and each booking stops spam.
- **The messages are deleted when the loan ends.** They stay only while a report or a problem is open. Then an admin can read them, and they are deleted after the decision.
- **"Meet at another place"** asks the other person. The old place stays until they agree.
- We chose this instead of phone numbers, because a person cannot take a number back.

### Clothes and private items

- **New accounts choose female or male.** Other students never see it. We use it only for clothes, private items and hostels.
- **Only women see sarees and sanitary pads.** For a blazer, a kurta, a formal shirt or formal shoes, we ask only people of the same gender, because the fit is different.
- Clothes have a colour, and calculators and laptop chargers have a model, so nobody brings the wrong one.

### Nobody is booked or moved without a yes

- **The owner says yes to each booking.** Until then it is a request that keeps the time free. If the owner says no, or doesn't answer in time, the app looks for someone else and never asks that owner about the same booking again. This is also true for club items: the person who looks after one is asked each time.
- **The borrower chooses the model.** Items have a model, such as "Casio fx-991EX". Someone books "any model" or "only this model", and in the second case another model is never offered.
- **An owner who goes home sets a return date.** Their items can't be booked or asked for until then. Bookings that they already agreed to are treated as "I can't".
- **An old yes is checked.** Two hours before the start, the app asks the owner "is this still OK?" if they said yes long before. If they don't answer, the booking stays, but the borrower is warned and the app looks for a backup.

### When people don't do their part

- **The owner types the pickup code first, and then gives the item.** So there is always a record before the item is gone. The time of a request for now also starts at that moment, not at the yes.
- **Nobody typed the pickup code:** after 10 minutes the app asks both people if they met. If the borrower says yes, the loan starts. If only the owner says yes and the borrower stays silent, it starts too, so silence is not a way to keep an item. If they don't agree, an admin decides. If they are still on the way, each of them can ask for 10 more minutes once. Without any answer in 10 more minutes, the item is free again, and the app asks other people once more for the borrower.
- **The owner doesn't confirm a return:** the borrower taps "I returned it". They can borrow again at once, and the loan closes after 24 hours if the owner doesn't object.
- **Something is broken or lost:** the admins get an alert, see the full history of the loan, and decide. Someone who lost an item can't borrow until an admin allows it.
- **An item is missing from the list:** a student can suggest it. The app first shows items with almost the same name, and then an admin adds it or not. It is added for that campus only.
- **Rude or fake requests:** anyone can report a request or a person. The app never matches these two people again. An admin can block and unblock people, but cannot decide about themselves.

### When an item is late

Someone who books a type ("any multimeter") gets one unit. If that unit is late, or its owner can't lend it, the planner looks for another one. If every unit is taken, it looks for a chain: Ravi moves from B to C, so that Asha can move from A to B.

The planner only makes a proposal. The app asks every student whose booking would move and every new owner, and keeps the units free while they think. They get 10 minutes, or more if the start is far away. If everyone says yes, all moves are saved in one transaction, and PostgreSQL checks for double bookings before it accepts them. If one person says no or doesn't answer, nothing changes, and the next plan leaves that person out.

A plan has at most three moves, and the planner picks the one that needs a yes from the fewest people. Nobody is asked to move for someone else twice, or within 30 minutes of their start. If there is no time or no plan, the app starts a new "need it now" search at the start time. If the item became late only a moment ago, the next person keeps the booking for 10 more minutes first, because it is probably on its way back. That search always asks first too.

More detail: [`WHAT-WE-BUILT.md`](WHAT-WE-BUILT.md) has each rule, each special case, and the reason. [`TODO.md`](TODO.md) has what is not finished, and what the team still discusses.

## Limits

- It needs enough people on one campus to be useful.
- It only guesses who is near.
- It does not know when hostels close. At night, a borrower can choose to ask only in one hostel.
- The seven places on the map are examples. Another campus changes them in `web/src/catalog.js`.
- It can't force anyone to return an item.
- A late item can be replaced only if the campus has another bookable one that fits, and if everyone agrees. A long chain needs up to six yeses, so it will often fail.
- While a plan waits for answers, its units can't be booked. An owner can still lend one to someone who needs it now, and then the plan ends.
- On an iPhone, alerts work only after the site is added to the home screen.

## Built with

The website uses [React](https://react.dev), [Vite](https://vite.dev) and [GSAP](https://gsap.com) (animation), and the typefaces [Special Gothic Expanded One](https://fonts.google.com/specimen/Special+Gothic+Expanded+One) and [Special Gothic](https://github.com/alistairmccready/Special-Gothic) (SIL Open Font License). A few line icons come from [Lucide](https://lucide.dev). The style of the drawings is inspired by [react.gg](https://react.gg). We made all the pictures ourselves with code, and copied none.

The server uses Node.js and PostgreSQL, with [Express](https://expressjs.com) (web server), [node-postgres](https://node-postgres.com) (database), [Nodemailer](https://nodemailer.com) (email), [web-push](https://github.com/web-push-libs/web-push) (alerts) and [embedded-postgres](https://github.com/leinelissen/embedded-postgres) (development and tests).

## AI tools used

Claude Code, for planning, code, tests, and the design and drawings of the website. ChatGPT, for comparing ideas. Codex, for criticising and ranking ideas.
