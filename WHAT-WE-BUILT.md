# Anyone?: what the app does, and why

This file describes the app **as it is now**: each feature, each rule, each special case, and the reason for each decision.

- Last update: 1 January 2027. All 239 server tests pass. An independent review of all rules is done, and the most important problems are fixed. The other problems are **not solved yet**: see "Limits" in `README.md`.
- The short version, with the setup, is `README.md`. The document for the judges is `docs/project-document.pdf`, and its source is the HTML file next to it.

**Contents:** 1 The idea · 2 Words · 3 Sign-in · 4 My items · 5 Ask for an item now · 6 Nobody says yes · 7 Open requests · 8 Ask for later · 9 Meet each other · 10 Handover · 11 Return · 12 Late items and the planner · 13 Alerts · 14 Privacy · 15 Reports and admins · 16 Demo · 17 Screens and design · 18 How it is built · 19 All numbers · 20 Ideas that we rejected · 21 Known limits

---

## 1. The idea

A student needs an iron, a charger, or a calculator. Today the student writes in a WhatsApp group. The message disappears, or each person thinks that another person will reply.

**Anyone?** asks a small number of people who have the item. The first yes gets the request. The app then follows the item until it comes back.

- The app is for the **full campus**, not for one hostel.
- The focus area of the contest is "booking shared resources".

**Evidence:** we counted one hostel chat (July 2025 to December 2026). It had 117 requests from 81 people. 43 requests got no message in the group in 60 minutes.
**Always say the limit:** people can reply in private, so we do not know how many requests failed. Use only totals, never names or messages.

| Decision | Reason |
|---|---|
| A website, not a phone app | Judges and students open a link. They install nothing |
| Our own server and database | The contest wants this, and the difficult rules need it |
| No AI feature | It does not solve a real problem here, and AI does not count as the main work |

## 2. Words in this file

| Word | Meaning |
|---|---|
| Borrower | The person who needs the item |
| Owner | The person who has the item |
| Request | "I need this now" |
| Booking | An item that is promised to one person for a time |
| Offer | A yes that the borrower must accept first |
| Campus | A closed group of students. In the code it is a "block". People see only their own campus |

## 3. Sign-in

| When | What happens |
|---|---|
| **First time** | Email, a 6-digit code by email, then a password and the details below. Last, "What can you lend?" with eight common items |
| **The next 30 days** | The phone stays signed in |
| **After 30 days, or on another phone** | Email and password. No code |
| **Forgot password** | Email, a new code, and a new password |

A new student gives:
- a name
- a password of 8 characters or more
- **their gender**, female or male. Other students never see it. The app uses it only for clothes, private items (see part 4) and hostels
- **where they live** (a hostel, or "Not in a hostel"). Blocks 1, 2, 3, 4, 7, 8, 12, 13, 21 and 22 are for women, and the other 13 of the 23 blocks are for men. Each person sees only the blocks where they can live
- **where they spend most of their time**: 1 to 3 places from Library, Academic Blocks 2, 4 and 5, Food Courts 1 and 2, and Student Plaza

They can change both places later in Account, but not the gender. Accounts that are older than the gender question get it one time.

| Case | What the app does |
|---|---|
| Email that is not from the college | It is refused. This keeps strangers out |
| Many taps on "Send code" | One email in one minute |
| One person asks for codes for many emails | 30 codes in an hour and 100 in a day for one internet address. **Why:** our email service (Brevo, free plan) sends 300 emails a day. Before, the limit was 300 in an hour, so one person could stop sign-up for everyone. The limit is not lower, because all people on one Wi-Fi can share one address |
| Wrong codes | 5 tries, also if they arrive at the same moment. Then the correct code does not work either |
| Old code | It ends after 10 minutes, and it works one time |
| The email does not go out | The student can try again at once |
| Wrong password | The answer is the same as for an email without an account, so nobody can find out who uses the app |
| Many wrong passwords | 10 tries in 15 minutes for one email, also if they arrive at the same moment. A new code by email still works |
| New password after "Forgot password" | All other phones are signed out |
| An account from before we had passwords | "Forgot password" one time. The account and its items stay |
| "What can you lend?" | Only a new account gets it, one time, and can skip it. Clothes are not there, because they also need a colour |
| Someone chose the wrong gender | Only an admin can correct it, and never their own. Otherwise anyone could switch and see the private items and hostels of the others. The person leaves a hostel that is for the other gender |
| Stolen database | It has no readable passwords, codes or sign-in keys, only scrambled versions of them |
| Admins | Their emails are in the server settings (`ADMIN_EMAILS`) before they join, because the app looks at this list only when a new account is made. Nobody can make themselves an admin |

**Why we ask where they spend their time:** it is a hint about where a person can be, so the app knows who to ask first. Before, we asked for the usual meeting place. That tells us where they meet, not where they are.
**Why 3 places maximum:** a person who chooses all of them tells us nothing.
**Who sees it:** nobody. The app uses it only to choose who to ask.

**Why a code and also a password:** the code proves one time that the student has a college email. After that, a password is quicker, and it works when our emails are slow.
**How we protect passwords:** we store only a slow, salted scramble (scrypt), in a table of its own. Nobody can read a password, not even us.
**Why we ask about items at the start:** without items in the list, there is nobody to ask.

## 4. My items

A student lists the items that they can lend. The list has 34 types in six groups: Study, Electronics, Clothing, Sports, Room, and Care. A campus can add more.

| Part | Rule | Reason |
|---|---|---|
| Model | Calculator: Casio fx-991ES Plus or fx-991EX. Laptop charger: Type-C or MacBook. "Another one" is possible too | Not each calculator is suitable |
| Colour | Blazer, kurta, saree, formal shirt and formal shoes have a colour from a list. The most usual colours are on top | A black blazer and a blue one are not the same |
| Description | Optional, 80 characters maximum | People must be able to say "round pin", but a long text does not fit in an alert |
| "People can ask for later" | The owner turns this on for each item | Some owners want to help only now |
| "They can keep it" | The owner gives the item away. Nothing comes back | The owner knows best if they want it back |
| Maximum | 30 items for each person | It stops fake lists |

| Case | What the app does |
|---|---|
| Saree, sanitary pad | Only women see them, lend them, or get a request for them |
| Blazer, kurta, formal shirt, formal shoes | Everyone sees them, but the app asks only people of the same gender, because the fit is different |
| Lab coat, tie, raincoat | No difference |
| Sanitary pads | The app always treats them as given away. There is no time and no return |
| "They can keep it" is on | Nobody can ask for that item for later, because it can be gone by then |
| The item was given away | It leaves the list of the owner automatically |
| The owner removes an item, or changes its model, while a person counts on it | Refused. The owner must first answer that booking |
| The owner turns off "for later" | New requests stop. Old bookings stay |
| Medicines, food, ID cards | Not in the list. They are not safe to share |

### An item that is not in the list

A student taps "My item is not in the list", writes a name, and chooses a group. An admin then adds it or refuses it.

| Case | What the app does | Reason |
|---|---|---|
| Almost the same name, for example "Calculater" | It first shows "Scientific calculator". The student can say that their item is different | Two names for one item split the helpers |
| Exactly the same name | Refused, also with other capital letters | |
| Another student already sent it | "This item already waits for an admin" | |
| Many suggestions | 3 waiting for each person | It stops spam |
| A bad name | The admin can correct the name and the group first | |
| The answer | The student sees it in My items. We send no alert | |
| Another campus | It does not see the new item | Each admin decides only for their own campus |

## 5. Ask for an item now

1. The borrower chooses the item, how long (30 minutes, 1, 3 or 6 hours), and the meeting place. A model and a description are optional.
2. The app picks a small group of people who have the item, and sends them an alert.
3. The first group has people who are probably near (see below). The group has 2 minutes. Then the app asks the next group. There are 4 groups maximum.
4. The first person who taps **Yes** gets the request. The others see "Sorted".

**Who gets the alert?** A person who listed this item (and the correct model), whose item is free for the full time, who is not the borrower, and who is not blocked, away, or on "Quiet".

**Who is asked first?** The app has two steps:

| Step | Who | How many |
|---|---|---|
| 1a | People who live at the meeting place, or who asked, lent or borrowed there in the last 2 hours | All at once, 20 maximum |
| 1b | People who said that they spend most of their time there | Only as many as we need for a 90% chance of a yes, 8 maximum |
| 2 | The rest of the campus | Small groups, as below |

If nobody is near, step 2 starts at once. A person at their daily limit is not asked, also if they are near.
**Why 1b is smaller:** "often there" is only a guess, and half of the campus can choose "Library".
**In the demo** all three helpers are asked at once, because each phone is on the screen.

**Who should we ask?** The borrower chooses: **the full campus**, or **only people who live in one hostel**.

| Case | What the app does |
|---|---|
| Only one hostel | Other people get no alert, do not see it in Open requests, and cannot offer |
| Nobody there has one, or nobody answers | The request stays open. The button "Ask the full campus" starts a new search |
| For later | The owner must live there. The planner also looks only there. If nobody there has one, the borrower hears it at once |
| The campus has no hostels in the app | The question does not appear |
| Hostels | An admin adds, renames and removes them. A hostel that people already use can only get a new name |

**Why the borrower decides, and not the clock:** we planned closing times for hostels. But a student can live outside the campus, and the app cannot know who can go out at night. The borrower knows.

**How many people?** The app looks at how often each person said yes before. It adds people until the chance of one yes is about 90%. The maximum is 8. Good helpers come first, and people with the same chance take turns.

| Decision | Reason |
|---|---|
| Ask a few people, not everyone | If each person gets each request, they turn alerts off. Then we have the WhatsApp group again |
| 10 alerts a day maximum for each person | Good helpers would get too many. "3" was too low, because one person can own many items |
| The app chooses no time and no model by itself | A wrong choice that nobody sees is worse than one more tap |
| The app always asks the owner | An item in the list does not mean that the owner can lend it today |
| The app asks for the place in each request | Students carry their items. The app suggests the first place where they spend their time. "Somewhere else" lets them write another place, for example a hostel |
| One request at a time | It stops spam, and people finish what they started |

| Case | What the app does |
|---|---|
| Two people tap **Yes** at the same moment | The database lets one go first. The other sees "Sorted". A test does this with 20 people |
| One item, two requests at the same moment | The item goes to one request only |
| All people say no | The app asks the next group at once. It does not wait for 2 minutes |
| The item is booked soon | The owner is not asked, because the two times overlap |
| An item has no model written | Its owner is asked too. They see the model that the borrower needs, and they decide |
| The borrower cancels | The alert changes to "Not needed any more". People who had no time to answer get no bad mark |
| Cancel and **Yes** at the same moment | One of them wins, never both |
| The borrower has a late or lost item | They cannot ask until this is solved |
| 10 quick taps on "Ask" | One request |

## 6. Nobody says yes

A request does **not** disappear. It stays open.

| Time | What occurs |
|---|---|
| After the last group | "Nobody said yes yet. Your request stays open" |
| Each 15 minutes | The app looks for people that it did not ask before, for example a person who came back or listed the item now |
| After 2 hours | The app asks the borrower: "Do you still need it?" |
| Yes | The request stays open for 2 more hours, again and again if necessary |
| No answer for 30 minutes | The request ends |

**A yes that comes later.** In the search, and for 10 minutes after it, a yes is a booking at once. After that, a yes is an **offer**: the borrower must accept it.

**Why:** after one hour the borrower can have another iron. The owner must not walk to the library for nothing. In the first minutes the borrower still waits, so one more question only costs time.

| Case | What the app does |
|---|---|
| The borrower does not answer an offer | It ends after 15 minutes, and the helper is told that they do not need to wait |
| Two offers | The borrower chooses. Two quick taps make only one booking |
| An offer does not reserve the item | The owner can still lend it to another person. If it is gone, the borrower sees that |
| The request ended, and then a person says yes | Possible for 12 hours, as an offer. Not possible if the borrower cancelled or asked for something else |
| "Sorted" | People see it only if the borrower really has an item. In other cases they see "Not needed any more" or "This request has ended" |

**Why we ask the borrower before the end:** the app must not decide for a person. But without an end, the page fills with old requests.

## 7. Open requests

The page shows everything that people on the campus need now. It opens from the first screen and from the bell. Anyone can tap **I have this**.

**Why:** alerts go only to people who listed the item. A person who has an iron, but never listed it, did not know about the request. Now they can look when they want.
**Alerts and the page are different:** we alert a few people (this disturbs them), but everyone can look (this disturbs nobody).

| Rule or case | What the app does | Reason |
|---|---|---|
| "I have this" | It is always an **offer**. The borrower says yes or no | We did not choose this person, and the borrower may be talking to a person that we asked |
| The item is not in My items | The app adds it, and says so before the person confirms | A loan needs an item, and the next request can then find this person. They can remove it |
| Their item is out or promised | Refused with a clear message | They cannot lend it now |
| Names | The page shows no name | A stranger must not learn who is at which place |
| Private items | They are not on the page. Nobody can offer one unless the app asked them | Privacy is more important than one more helper |
| The borrower says "No, thanks" | That person cannot offer again for this request | It stops pressure on the borrower |
| Many offers | 3 open offers for one person at the same time | It stops people who offer everything |
| A person that we asked says yes in the first minutes | They get the request at once, also if offers wait | They were asked first |
| Another campus, or a blocked person | Refused | |
| Rude request, or fake offer | The reader can report the request. The borrower can report the person who made the offer | |
| The request ends | It leaves the page. Other people see only that it is closed | |

The page shows the newest 50 requests and looks for new ones every 10 seconds.

## 8. Ask for later

The borrower chooses a day and a time, up to 14 days ahead and 12 hours maximum. They ask for a **type** ("any multimeter") or for one model. The app finds a free item and asks its owner.

**The owner must say yes each time**, also for club items. Until then, the app keeps the time free, but nothing is promised.
**Why:** the app must not decide about the things of other people.

| Case | What the app does |
|---|---|
| Two people want the same time | The database refuses the second one. The app shows the next free time. A test does this with 20 people |
| The owner says no, or does not answer | The app looks for another owner. It never asks the first one again for this booking |
| Time to answer | From 10 minutes to 12 hours. Normally until 30 minutes before the start |
| "Only this model" | The app never offers a different model |
| The owner said yes long ago | 2 hours before the start, the app asks "Is this still OK?". Without an answer, the borrower gets a warning, and the app looks for a second option. It cancels nothing |
| The owner goes home | They set "I'm away" with a date. Bookings before that date need another owner |
| The owner cannot do it any more | "I can't lend it" works until the pickup. The borrower keeps the booking while the app looks for another item |
| The owner is silent at the start | The borrower taps "Not answering", and the app starts a new search |
| Reminder | One alert to both people, about 30 minutes before the start |
| Too many bookings | 3 waiting bookings for one person. It stops people who reserve everything |
| Private items and items to keep | They cannot be booked for later |

## 9. Meet each other

Before the yes, nobody sees a name: the borrower reads "We asked the owner", and the owner reads "Someone wants your iron". After the yes, both people see the name, the place, and the time limit.

- **A chat:** both people type what they want, from the yes until the item is back. There are quick messages too: "I am on my way", "I am here", "I am 10 minutes late", and "I am coming to return it". A line shows when the item was picked up.
- **The messages are deleted when the loan ends.** They stay only while a report or a problem is open, and an admin decides about it. The page tells people this.
- **"Meet at another place":** one person suggests a place. The old place stays until the other person agrees.

| Case | What the app does | Reason |
|---|---|---|
| The same quick message two times | Refused. Each one works once for each person | "10 minutes late" must not work again and again |
| Too many typed messages | 12 in one minute, 200 for one booking, 300 characters each | It stops spam |
| The loan moves to another owner | The new owner does not see the old messages | They were for another person |
| "I am 10 minutes late" | The pickup waits 10 more minutes | The borrower must not lose the item on the way |
| A new place is agreed | The pickup also waits 10 more minutes | The walk can be longer |
| Many suggestions | 3 for each person | It stops an endless discussion |
| Both suggest at the same time | The newer one replaces the older one. A yes counts only for the place that the person saw | Nobody agrees to a place by accident |
| Before the yes, or after the end | No messages | |
| The owner says yes, but writes a different place | The match uses the new place. The borrower can then suggest another one, or cancel | |

**No phone numbers.** A person cannot take a number back, and what occurs in another app cannot be reported here.

## 10. Handover

1. The two people meet. The borrower sees the item and shows a **4-digit code**.
2. The owner types the code while the item is still in their hand.
3. Now the loan starts, and the app knows who has the item. The owner gives it.

**Why the code comes first:** before, the owner gave the item first. A dishonest borrower could then cancel, and there was no record. Now a dishonest owner could type the code and keep the item, but then a record exists, and the borrower can report a problem.

**When does the time start?** For a request for now, at the **pickup**, not at the yes. A person who asks for 30 minutes gets 30 minutes, also if the walk was long. The loan stops earlier only if another person has the item booked next. A booking for later keeps its fixed times.

**Why a code:** it proves that the two people met. A simple button can be tapped by one person at home.

| Case | What the app does |
|---|---|
| The code | The database does not store it. The borrower sees it only at pickup time |
| Wrong codes | 5 tries, also if they arrive at the same moment. Then the booking is released |
| Nobody types the code in 10 minutes | The app asks both people: "Did you meet?" (see below) |
| The item is free again after that | The app blames nobody, because it cannot know who did not come. It asks other people, one time. After a second missed pickup, the borrower must ask again |
| The owner does not come | The borrower taps "Not answering". The app first goes back to people who were ready to help |
| The last borrower still has the item | The owner cannot hand it over a second time |
| An item to keep | After the code it is finished. There is no return time |
| Pickup and cancel at the same moment | One of them wins, never both |

### Nobody typed the code: "Did you meet?"

**Why:** people can forget the code. Then the item is out, but the app would think that it is free. Both people have 10 more minutes to answer. In that time the code, the messages, and "Meet at another place" still work.

**"Not yet, we still meet"** gives 10 new minutes for the pickup, and deletes the old answers. Each person can use it once, so an item cannot wait forever. Without this answer, an honest owner who still waits had to say "no", and that ended the pickup.

| Owner says | Borrower says | Result |
|---|---|---|
| Anything | "Yes, I have it" | The loan starts. Nobody says this by mistake, because it makes them responsible |
| "No, cancel the pickup" | Not "yes" | The item is free again |
| "Yes, I gave it" | "No, I don't have it" | An admin decides |
| "Yes, I gave it" | No answer | The loan starts. Silence must not be a way to keep an item |
| No answer | "No", or no answer | The item is free again |

After the owner says "Yes, I gave it", the borrower cannot cancel or ask for more time. They must answer first.

## 11. Return

15 minutes before the end, the borrower gets a reminder. The owner taps **Got it back**.

| Case | What the app does | Reason |
|---|---|---|
| The owner forgets to confirm | The borrower taps "I returned it". They can borrow again at once. After 24 hours without an objection, the loan closes | An honest borrower must not stay blocked |
| The owner does not agree | They report a problem, and an admin decides | Only the owner knows if the item is there |
| The item is late | Both people get an alert. The borrower cannot borrow more | |
| Broken or lost | The loan stops until an admin decides. The admins get an alert | The app cannot know who is right, and the borrower cannot borrow until this is decided |
| The admin says "lost" | The item leaves the list. The borrower stays blocked until an admin allows them | Before this rule, a person could lose an item and borrow again at once |

The app cannot force a person to return an item. We say this openly.

## 12. Late items and the planner

**The problem:** an item is late, and another person has it booked next.

**The solution:** the planner looks for another item. If all items are taken, it looks for a chain. Example: Ravi moves from cable B to cable C, so that Asha can have cable B.

**Nothing moves until each person says yes:** each borrower who would move, and each new owner.

| Case | What the app does |
|---|---|
| Everyone says yes | All moves are saved together. The database checks for double bookings first |
| One person says no, or does not answer | Nothing changes. The next plan leaves that person out |
| While people think | The items stay free for this plan |
| The late item comes back | The plan ends. Nobody moves for nothing |
| No plan is possible | The borrower hears it one time. The app tries again each minute. At the start time it begins a normal search |
| The item became late only now, and the next booking starts | The next borrower keeps the booking for the normal 10 minutes. The item is probably on its way back, or its owner forgot to confirm. When it is back, the code appears. If it is not back, a normal search begins |
| The item is late for more than 10 minutes at the start, or there is a problem with it | The search begins at once. There is no reason to wait |
| Too near to the start | The app makes no plan, because people have no time to answer |
| Too many moves | 3 maximum. The plan with the fewest necessary yeses wins |
| The same person is asked again and again | No. We ask for this favour one time for each booking, and never in the last 30 minutes |
| Two servers plan at the same moment | Only one plan is made |
| An error in the middle | Nothing is saved |

**Why the app asks and does not decide:** to move the booking of a person without a question is rude, and the new owner did not agree to lend.
**How we know that it is correct:** a test compares 500 random cases with a program that tries every possible plan.

## 13. Alerts

There are two ways to learn about something: an alert on the phone (also when the site is closed), and a live update when the site is open.

| Case | What the app does |
|---|---|
| An alert fails | Again after 5, 20 and 60 seconds |
| A phone is slow | The other phones do not wait for it |
| The server stops while it sends | Another server continues after 30 seconds. One alert can then arrive two times, but the second replaces the first |
| The request is already solved | The old question is not sent |
| "Quiet" is on | No alerts for items that people need now |
| Another person signs in on the same phone | They do not get the alerts of the first person |
| iPhone | Alerts work only after the site is on the home screen. The app shows how |
| No internet for a time | The site connects again and loads the true state |

**Each request alert starts with the place:** "At the Library? Someone needs your iron". A person who is not near can ignore it in one second. A private item is different: its alert shows no place.

**Admins** get an alert for a loan problem and for a report. It shows no names. Their bell also counts problems, reports, and suggested items. Without this, a borrower could wait for days, because no admin knew.

## 14. Privacy

| Rule | Reason |
|---|---|
| No names before a yes: not in a request, a booking for later, a plan, or the list of items | Without this rule, a person with fake items can learn who is where |
| Private items: only women who turned on "Private requests" are asked | Not each person wants this question |
| An alert never names or describes a private item. Before the yes it says "a private item" and shows no place. After the yes it says "your item" or "the item", with the meeting place | Other people can see the phone |
| The admin also sees only "Private item" | They can settle a problem without knowing what it is |
| Other students never see the gender of a person | It is private, and we need it only to choose whom to ask |
| Messages are deleted when the loan ends. An admin reads them only after a report or a problem | We keep only what we need |
| The app has no GPS and says that it does not know where people are | A closed website cannot read the position, and people do not want this |
| Descriptions are only shown, never followed or searched | A person decides if the item is suitable |
| Demo data is made up | We do not use data of real students |

## 15. Reports and admins

- A person can report a request that they saw, or a person that the app connected them with. One open report for each person.
- The reporter does not learn who wrote a request.
- After a report, the app never matches these two people again: not in a request, an offer, a booking for later, or a plan. This stays when an admin closes the report. A loan that they already have goes on.
- An admin cannot decide their own loan, a report that they wrote or that is about them, or their own block. Another admin must do it, so a campus needs two admins.
- An admin who is reported sees only "Someone reported you", without the name and the words. The other admins see everything.
- An admin sees only their own campus: the reports, the active loans with their full history, the people who cannot borrow, the suggested items, and the hostels.

| Action of the admin | Result |
|---|---|
| Block a person | Their request ends, their reservations are free, and their borrowers get another owner |
| Allow a person | They can borrow again |
| Dismiss a report | The report is closed. The two people are still never matched |
| Free an item | For a pickup that hangs. The borrower gets help to find another item |
| Add or refuse a suggested item | The full campus can use it, or the student sees that it was refused |
| Add, rename or remove a hostel | People can choose it at sign-in and for a request. A new one is for women, for men, or for everyone |
| Correct a gender | For a student who chose the wrong one. The admin types their college email |
| Decide "returned" or "lost" | It closes a problem, also if nobody reported it |

**Why there are no star ratings:** friends give each other good stars, and one bad star hurts a student who did nothing wrong.

## 16. Demo

`/demo` needs no account. Each visitor gets a private campus with made-up students, and sees **five phones**: the borrower, three helpers, and the admin.

- A gold card tells each step, and has a button "Do it for me".
- Special buttons: "All three say yes at once", "Nobody answers for 2 hours", and "Make an item late".
- After "All three say yes at once", the winner's phone opens the page with the box for the code.
- The timers run 4 times faster, also the time to answer a booking for later. 12 times was too fast to read.
- The daily limit is off in the demo, so a judge can try it many times.
- Each visitor has their own campus, so two judges do not disturb each other.

## 17. Screens and design

- **Tabs:** Borrow, Activity, My items, Account. The bell shows what waits for an answer.
- **After a yes:** a backpack hands over the item. Then a bus route shows the stops: yes, pickup, and return.
- **Look:** white pages with dark ink lines, calm colours only in the pictures, and gold for the most important thing on a page. The drawings look like stickers, and the style of react.gg inspired them. All drawings are our own.
- **Phone first**, with one main button on each screen. There is also a computer layout.
- **Accessible:** made for keyboard and screen reader use, and it respects "less motion". We did not test it with a real screen reader yet.
- **Each button must work.** If a page opens from an old alert, it explains what occurred, and never shows an empty page.

| Decision | Reason |
|---|---|
| No hostel look | The app is for the campus |
| Few words on each screen | Repeated text is annoying, and people do not read it |
| Three other designs are saved | They are not in this repository. We can still go back to one of them |

## 18. How it is built

| Part | Choice | Reason |
|---|---|---|
| Server | Node.js and Express | Recommended by the contest, and one language for the full project |
| Database | PostgreSQL with plain SQL | It can refuse double bookings by itself, and each member can read the rules |
| Website | React and Vite, own CSS | Recommended, and small |
| Live updates | PostgreSQL `LISTEN/NOTIFY` and a stream to the phone | No second system |
| No Kafka and no Redis | | PostgreSQL saves the change and its job together. One more system is one more thing that can fail |

**Two people at the same moment.** Each change locks the row of the request or booking first. The second person waits, and then sees the true state. For bookings, the database has a rule: one item cannot have two active bookings that overlap. So a mistake in our code cannot make a double booking. If two changes block each other, PostgreSQL stops one or both, and each one tries again after a short random time, so they rarely block each other again.

**Timers.** Each time limit is in the database. A worker looks each second for things that are due. A restart loses nothing.
**Always awake.** On Render, the server visits its own address every 10 minutes. **Why:** Render stops a free site after 15 minutes without a visit. Then our timers and alerts would stop too.

**A check from outside.** UptimeRobot (free plan) visits `/api/health` every 5 minutes. This address also asks the database, so it fails if the server or the database stops. Then UptimeRobot sends an email to the owner of the monitor. **Why:** a stopped server cannot visit itself or tell us. A visit from outside can also start a sleeping site again. **Limit:** a problem can last about 5 minutes before the next check finds it.

**More servers.** They can share one database. If one stops, another continues. We tested this with two servers on one computer.

**An old database** gets the new columns when the server starts. If another server works at that moment, the two can wait for each other, and PostgreSQL stops one of them. The new server then tries again. **Why:** before, it sometimes did not start. The first test run on GitHub found this.

**The address of a visitor.** On Render, three proxies stand between a visitor and the server. The server skips exactly three, so it counts the visitor and not a proxy. **Why:** with a smaller number, all visitors share one limit. With a bigger number, a visitor can invent an address.

**Other protection:** limits for each internet address, short inputs, alerts only to real alert services, and clear error texts.

**Host:** the server must always run, because of the timers and live connections. So Vercel is not suitable. Railway or a paid Render plan is.

**Tests.** The server tests use a real PostgreSQL. The website has 33 tests: words and dates, calls to the server, sign-in, and the main screens, with a pretend server. GitHub runs all tests after each push. **Why:** a mistake shows before it is on the live site. **Limit:** the website tests run without a real browser, so they do not check the look or the animations.

**What breaks first with 10 times more users?** We did not measure this yet. The likely first problem is that the app plans each group for a campus one after the other, and sends each open phone a signal to load its data again.

## 19. All numbers

These numbers are our choice. They are not measured. They are in `server/src/rules.js`.

| Number | Value |
|---|---|
| Time for one group | 2 minutes |
| Groups | 4 maximum, 8 people maximum in each |
| People who are near, asked at once | 20 maximum, from the last 2 hours |
| Places where a person spends time | 1 to 3 |
| Suggested items that wait | 3 for each person |
| Alerts for one person | 10 a day |
| Look for new people | each 15 minutes |
| "Do you still need it?" | after 2 hours, 30 minutes to answer |
| A yes is a booking at once | until 10 minutes after the search |
| An offer waits | 15 minutes |
| Offer after the end | 12 hours |
| Open offers without an alert | 3 for each person |
| Pickup time | 10 minutes, and 10 more after "late" or a new place |
| "Did you meet?" | 10 minutes to answer. "Not yet" gives 10 minutes, once for each person |
| The next borrower waits for an item that just became late | 10 minutes |
| Wrong codes | 5 |
| Sign-in codes for one internet address | 30 an hour, 100 a day |
| Place suggestions | 3 for each person |
| Loan time | 5 minutes to 12 hours |
| Bookings ahead | 14 days, 3 waiting |
| Owner answer | 10 minutes to 12 hours |
| "Is this still OK?" | 2 hours before the start |
| Return reminder | 15 minutes before the end |
| "I returned it" closes the loan | after 24 hours |
| Planner | 3 moves, looks 6 hours ahead |

## 20. Ideas that we rejected

| Idea | Why not |
|---|---|
| GPS | A closed website cannot read it, and it is private |
| QR posters, "I am here" buttons, class timetables | People do not do extra work |
| Calendar connection | Much work for a small gain |
| Telegram or Discord bot | It moves people into another group chat, and we lose the screens and the rules |
| Phone numbers | Nobody can take a number back |
| Star ratings, payments | See section 15. Payments add risk, and students lend for free |
| Alert everyone | Too many alerts |
| Book without the owner | It is risky, and it is not our item |
| "You may have it" alerts to people who did not list the item | Open requests solves this, and it disturbs nobody |
| Closing times for hostels | The borrower chooses where to look. The app cannot know who can go out |
| Real names of messes in the place list | We use only general names |
| Medicines | Not safe |

## 21. Known limits

- The app needs enough people on one campus.
- It only guesses who is near. The guess is from the hostel, the last 2 hours, and the places that people chose.
- The person at the other end can always lie. The app has only the code, the history, and the admin.
- The seven map places are examples, and are fixed in the code.
- The app does not know hostel closing times. At night, the borrower must choose "Only people who live in …".
- A long chain needs up to 6 yeses, so it will often fail.
- If the owner gives the item before they type the code, a borrower can still cancel, and there is no record.
- The app does not check that a person really lives in the hostel that they choose.
- With only one admin, nobody can settle a problem with that admin's own loan.
- A person who asks and cancels again and again uses the daily alerts of the helpers.
- If nobody listed an item, nobody gets an alert. The request only shows in Open requests.
- The limit for sign-in codes is for one internet address. A person with several addresses can still use many of the 300 emails of a day. A restart of the server starts the count again.
- **Not tested yet:** many users at the same time.
