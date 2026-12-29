# Anyone?: what we do next

Rules for this file:
- It has work that is not finished. Part 4 has ideas that the team must discuss first. Do not build them before that.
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

## 2. A rule that we agreed, but did not build

| Rule | Why |
|---|---|
| Two missed pickups in one week pause borrowing | Now there is no result for a person who never comes. **Open question:** how does the app know who did not come? The app now asks both people if they met. That does not tell us whose fault it was |

## 3. Known gaps

| Gap | Why it is important |
|---|---|
| Alerts after the yes show the name of a private item, and the admin list too | Other people can see a locked phone |
| A reported person can be matched again with the person who reported them | The person who reported does not feel safe |
| Ask and cancel, again and again, uses the daily alerts of the helpers | One person can annoy many people |
| A textbook can be borrowed for 12 hours maximum | A student often needs it for some days |
| The map places are in the code | Another campus must change the code |

## 4. Discuss with the team first (not decided, do not build)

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
**Now:** the app does not ask for gender. Sanitary pads are a private item: only people who turned on "Private requests" get the question, and the first alert does not name the item (later alerts do, see part 3). For clothes, the borrower can write the size and type in the description.

**Questions for the team:**
- Is the private setting enough for sanitary pads, or do we need more?
- For clothes, is it enough to add a type to the item, for example "men's", "women's" or "any"? Then we do not need the gender of a person.
- If we ask for gender, it is private data. Who sees it, can a person refuse to answer, and what options are there?
- Can a person ask for another person, for example for a friend? If yes, we must not block a request because of gender.

If there is little time, do part 1 only. A finished submission is worth more than one more rule.
