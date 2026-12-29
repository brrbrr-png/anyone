# Anyone?: what we do next

Rules for this file:
- It has work that is not finished.
- **Part 2 has real bugs and problems.** They are not solved. We know what is wrong, and we can fix them without a discussion.
- **Part 3 has decisions to be taken.** Do not build these before the team decides.
- When a part is finished, move it to `WHAT-WE-BUILT.md`, with the reason for each decision.

## 1. Necessary before we submit

| # | Work | Who | Why |
|---|---|---|---|
| 2 | Live link on a host that always runs, with a database | Live link | Without a live link we are disqualified. Vercel stops our timers |
| 3 | Sign-in email on the live link | Live link | Students cannot join without it. Judges can use the demo |
| 4 | Race check on the live link, 20 of 20 | Live link | It proves "no double booking" on the real server |
| 5 | Alert test on two real phones | Live link and website | We have never tested alerts on a real phone |
| 6 | An admin adds the hostels on the live link (Account, Admin) | Live link | Until then, "Only people who live in …" does not appear |
| 7 | 5 to 10 friends use the app without help | All | They find the unclear screens |
| 8 | README: live link, video link, measured results | Live link | Write only numbers that we measured |
| 9 | Project document, 2 pages | Live link | The contest asks for it |
| 10 | Video, 3 to 5 minutes | All | Without a video we are disqualified |
| 11 | Each member can explain the code. One person explains the planner in detail | All | A judge can ask any member |
| 12 | Final check and submit | Repository owner | |

## 2. Bugs and problems to fix (not solved yet)

**These are actual problems in the app now.** Most of them come from an independent review of all rules on 29 December 2026. The most important problems are fixed (see `WHAT-WE-BUILT.md`). Numbers 1, 2, 3, 4, 7 and 20 were in this list and are fixed too, so those numbers are missing. All problems below are still open.

### Safety and privacy

| # | Problem now | Fix |
|---|---|---|
| 5 | An admin cannot make a new item private. For example, "Tampons" would be a normal item with its name in Open requests | A switch "Private" when the admin adds the item |

### Abuse

| # | Problem now | Fix |
|---|---|---|
| 6 | About 10 times "ask and cancel" can use all daily alerts of up to 20 people. Real requests then do not reach them | After some cancels in one hour, the person must wait |
| 8 | A person with a late or lost item can still collect an item that they booked before | Check again at the pickup |
| 9 | Email addresses with "+" are accepted, so one person can perhaps make two accounts | Refuse "+" |
| 10 | A helper can offer, take the offer back, and offer again. Each time the borrower gets an alert | One offer for each request |
| 11 | The borrower can tap "isn't there" one second after the yes, and the helper gets a bad mark | Possible only after some minutes |

### People who are stuck, or who are not told

| # | Problem now | Fix |
|---|---|---|
| 12 | After 24 hours, a false "I returned it" is final. The owner cannot report it, and the admin cannot mark the item as lost | Allow a report for some days after that |
| 13 | The owner reports a problem and then finds the item. They cannot end the problem, and the borrower stays blocked | "I got it back" must also work in a problem |
| 14 | An owner who gave the item before the code cannot report it when the booking is closed | "They have my item" on a closed booking |
| 15 | Nobody recorded the pickup of a booking for later. No new search starts, and the alert does not say what to do | Search again one time, as for a request for now |
| 16 | A booking falls through while the borrower has another open request. No new search starts, and nobody tells them | Tell them to end the open request first |
| 17 | An owner sets "I'm away" while their item is out. The borrower cannot return it, and becomes late | Warn the owner, and let the borrower say "I could not return it" |
| 18 | A late loan gives one alert, and then nothing more | Remind them again |
| 19 | An admin frees an item before the booking starts. The borrower gets no help, but our text promises it | Search again, or correct the text |

## 3. Decisions to be taken (the team must decide)

### Short questions

| # | Question | Proposal |
|---|---|---|
| 1 | We agreed that two missed pickups in one week pause borrowing. How does the app know who did not come? "Did you meet?" does not tell us whose fault it was | Open |
| 2 | How many items can one person have at the same time? Now there is no limit, so a dishonest person can collect many | 3 |
| 3 | Can a borrower ask for more time? Now the loan becomes late, also if the owner agrees | Yes, "30 more minutes", and the owner must agree |
| 4 | A person can choose any hostel, and change it at any time. Must we check it? It can be a safety problem | Say "people who say that they live in …", and allow one change in 30 days |
| 5 | A request at 3:00 at night can wake people. Do we want a rule? | "Quiet until 08:00" as a choice |
| 6 | A textbook can be borrowed for 12 hours maximum, but a student often needs it for days | Longer loans for books, or no books in the list |
| 7 | Who are the admins? The app does not let an admin decide about themselves, so with only one admin nobody can settle that admin's own problem | Two admins minimum |
| 8 | The map places are in the code. Must an admin be able to change them? | Not for this contest |

### Chat and gender: decided and built (29 December)
- The chat is part of the app now: from the yes until the item is back, and then the messages are deleted.
- New accounts choose female or male. Part 4 of `WHAT-WE-BUILT.md` explains which items use it.
- **Still open:** a person cannot ask for a friend of the other gender. For now, that friend must ask.

### Where should the app look?
**Now:** the borrower chooses the full campus, or only the people who live in one hostel. For the full campus, the app asks near people first.
**Why we think about it:** a hostel is only one kind of place. A borrower can also want to look only at the Library and at Food Court 1.

**The proposal:** the borrower chooses one of these:
- The full campus, near people first (as now).
- Some places, for example 3 maximum. They can be hostels, or places such as the Library.

**Questions for the team:**
- Who is "at the Library"? The app knows only who said that they spend most of their time there, and who asked or met there in the last 2 hours.
- Are the chosen places the only places, or only the first ones? If nobody there says yes, does the app continue with the full campus, or does it ask the borrower?
- Is the meeting place enough? It already decides who is asked first, so a second list of places can confuse people.

If there is little time, do part 1 only. A finished submission is worth more than one more rule.
