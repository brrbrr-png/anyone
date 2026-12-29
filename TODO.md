# Anyone?: what we do next

Rules for this file:
- It has work that is not finished.
- **Part 2 has real bugs and problems.** They are not solved. We know what is wrong, and we can fix them without a discussion.
- **Part 3 has decisions to be taken.** Do not build these before the team decides.
- When a part is finished, move it to `WHAT-WE-BUILT.md`, with the reason for each decision.

## 1. Necessary before we submit

| # | Work | Who | Why |
|---|---|---|---|
| 1 | Merge PR 2 (race test) and PR 3 (website) into the main repository | Repository owner | The live link must run the main version. Both changed some of the same test files, so check for conflicts |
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

**These are actual problems in the app now.** Most of them come from an independent review of all rules on 29 December 2026. That review found 20 points. Only the six most important ones are fixed (see `WHAT-WE-BUILT.md`). All problems below are still open.

### Safety and privacy

| # | Problem now | Fix |
|---|---|---|
| 1 | Two people can be matched again after one reported the other, also after an admin closes the report | Never match these two people: not in a request, an offer, a booking for later, or a plan |
| 2 | Alerts **after** the yes show the name of a private item on a locked phone. The admin list shows it too | Write "your item" for private items |
| 3 | For later bookings, both people see the name before the yes. Sign-up promises "only after a yes" | Hide the names until the yes |
| 4 | The server gives the owner's name for each item that can be booked. The website does not show it, but a person can read it | Remove the name from that answer |
| 5 | An admin cannot make a new item private. For example, "Tampons" would be a normal item with its name in Open requests | A switch "Private" when the admin adds the item |

### Abuse

| # | Problem now | Fix |
|---|---|---|
| 6 | About 10 times "ask and cancel" can use all daily alerts of up to 20 people. Real requests then do not reach them | After some cancels in one hour, the person must wait |
| 7 | An admin can decide their own loan, and close a report about themselves | Refuse it when the admin is one of the two people |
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
| 20 | Demo only: a booking for later that starts in less than about 7 minutes ends before the owner can answer | Use the same speed for both times |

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
| 7 | Who are the admins? If one admin has a problem of their own, another admin must decide | Two admins minimum |
| 8 | The map places are in the code. Must an admin be able to change them? | Not for this contest |

### A small chat between the borrower and the owner
**Why we think about it:** ready messages cannot solve "I am at the other gate", or a disagreement about the place.

**The proposal:**
- Text only, 200 characters for each message, only for the two people of one loan.
- It opens after the yes, and closes after the return.
- "Meet at another place" stays a separate button. The chat never changes the official place.
- No phone numbers, because a person cannot take a number back.
- A Report button. The admin reads only the chats that people report, and the app tells people this.

**Questions for the team:**
- Does each member agree to have a chat? Our first plan said "no chat". The contest rules, as we noted them, do not forbid it.
- Who reads the reports?
- How long do we keep the messages?
- If the owner says yes with a different place, must the borrower accept that place before the match is final? This question is important with or without a chat.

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

### Items that depend on gender
**Why we think about it:** some items are for one gender, for example sanitary pads, or some clothes. A person can feel uncomfortable when they ask or get the request, and the wrong type of clothes helps nobody.
**Now:** the app does not ask for gender. Sanitary pads are a private item: only people who turned on "Private requests" get the question, and the first alert does not name the item (later alerts do, see part 2). For clothes, the borrower can write the size and type in the description.

**Questions for the team:**
- Is the private setting enough for sanitary pads, or do we need more?
- For clothes, is it enough to add a type to the item, for example "men's", "women's" or "any"? Then we do not need the gender of a person.
- If we ask for gender, it is private data. Who sees it, can a person refuse to answer, and what options are there?
- Can a person ask for another person, for example for a friend? If yes, we must not block a request because of gender.

If there is little time, do part 1 only. A finished submission is worth more than one more rule.
