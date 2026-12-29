# Gym app

Gym management software sold to many gyms. Each gym has its own logo, rules, plans, prices and plan lengths, and sees only its own data.

| Part | Folder | Built with |
|---|---|---|
| Owner web panel (installable, works on a phone) | `server/public/` | Preact and plain CSS, no build step |
| Backend: API, daily reminder job, receipts | `server/src/` | One Cloudflare Worker, TypeScript, Hono |
| Database | `server/migrations/` | Cloudflare D1 (`gym-app`) |
| Logos and member photos | | Cloudflare R2 (`gym-app-files`) |
| Android member app | `member-app/` | Flutter 3.41 |
| 3D exercises | `workout-3d/` | three.js, built into the panel and the app |

Three kinds of sign-in: the **seller** (adds gyms, at `/#platform`), a gym **owner** (the panel), and a **member** (the app).

## Try it on this laptop

Needs Node 22 or newer. In PowerShell:

    cd server
    npm install
    copy .dev.vars.example .dev.vars   # then set your own password and secret
    npm run dev                        # panel at http://localhost:8787

`npm run seed`, in a second window, adds two made-up gyms to an empty server and writes their sign-ins to `server/demo-logins.txt`.
To start again from empty, stop the server and delete `server/.wrangler/state`.

To try it from phones on the same Wi-Fi, use `npm run dev:wifi` instead. Allow Node through the Windows firewall if it asks. Then:

- panel on a phone: open `http://LAPTOP-IP:8787` (Add to Home Screen as an app needs https, so it works once online)
- member app: on the sign-in screen, server address `LAPTOP-IP:8787`

`npm run preview` makes `server/preview/dist/index.html`: the panel in one page with made-up data and no server.

## Android app

    .\member-app\build-apk.ps1

The APKs go to `apk/`: `gym-member.apk` for almost every phone, `gym-member-older-phones.apk` for old 32-bit ones. **Try the demo** on the sign-in screen needs no server.
Once online, build with `-Server https://YOUR-WORKER.workers.dev`, which fixes the address and removes the demo.

## Put it online (not done yet)

    cd server
    npx wrangler login
    npx wrangler d1 create gym-app              # copy the id into wrangler.jsonc
    npx wrangler r2 bucket create gym-app-files
    npx wrangler deploy
    npx wrangler secret put PLATFORM_PASSWORD   # a long one: it can add and turn off gyms
    npx wrangler secret put AUTH_SECRET         # long random text; if it changes, every PIN and password must be reset
    npm run deploy                              # creates the tables, then deploys

These are new resources with their own names. Nothing here touches the other projects in the account. Never set `ALLOW_HTTP` online.

## How it works

- **Gyms are kept apart** by the sign-in. The server reads the gym and member from the session, never from the request, and every query filters by it. `server/test/gyms.test.mjs` acts as one gym's owner and tries to reach another gym's records.
- **Dues** are the price of all plans minus confirmed payments. Nothing is stored twice, so they cannot drift apart.
- **UPI** goes straight to the gym's UPI ID with no gateway. The member pays, then enters the UTR. The owner checks the bank and taps Confirm. That numbers the receipt, extends the plan if it was a renewal, and sends the receipt to the app.
- **Reminders** are made at 9 am India time: 7, 3, 1 and 0 days before a plan ends, then every 3 days while it is lapsed (for 30 days) or a fee is unpaid. The app checks for new ones about once an hour in the background.
- **WhatsApp** is suggested on the Today screen once app reminders have run for 3 days (each gym can change this) and the member still has not paid. The owner sends it with one tap, at most once a week per member.
- **Workouts** belong to a gym. The owner builds one from days, exercises, sets and reps, then gives it to members. A member ticks off sets on their own phone; nothing is sent back to the gym yet.
- **3D exercises** are drawn live, so they need no video files and work offline in the app. To add or change one, edit `workout-3d/src/exercises.js`, then run `npm install`, `npm test` and `npm run build -- pictures` in `workout-3d/` (pictures need Playwright). The app shows a still picture on phones that cannot run 3D.
- **Check-in** is a printed QR at the door, once a day per member. Each gym chooses whether a member with no running plan can still check in.

## Security

- Passwords and PINs are stored salted, hashed and mixed with `AUTH_SECRET`. Sign-in tokens are stored only as hashes.
- 8 wrong tries block a sign-in for 15 minutes.
- The panel uses an https-only cookie that scripts cannot read. The app keeps its token encrypted and refuses an unencrypted internet address.
- Uploads are checked by their contents, limited to 500 KB, and SVG is refused because it can carry scripts. Member photos need the owner's sign-in; logos are public.
- A receipt link works for anyone who has it, like a paper receipt. The link cannot be guessed.

## Before real members use it

- Make your own Android signing key. The APK is signed with this laptop's debug key, and an app signed with another key cannot update one already installed.
- Reminders rely on Android's background checks, which some phones delay to save battery. Firebase Cloud Messaging is also free and more reliable, but needs a Firebase project.
- Fully automatic UPI confirmation needs a payment gateway such as Cashfree or Razorpay.
- Members' names, numbers and photos are personal data: add a privacy policy, which the Play Store also asks for.

## Features

Done: 1 fees, expiry alerts and reminders, 2 UPI payment and receipts, 3 QR check-in, 4 enquiries, workout half of 5 (12 exercises).
Next: diet plans from 5, 6 progress tracking, 7 membership freeze, 8 referral reward, 9 staff.

## Tests

    cd server; npm run typecheck; npm test
    cd workout-3d; npm test
    cd member-app; flutter analyze; flutter test
