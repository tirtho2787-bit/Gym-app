# Gym app

- `server/`: Cloudflare Worker (API, daily reminder job) and the owner panel in `server/public/`. Data is in D1.
- `member-app/`: Android app for members, in Flutter.

## Run on a laptop

Needs Node 22 or newer.

    cd server
    npm install
    cp .dev.vars.example .dev.vars     # then set your own password and secret
    npm run dev                        # owner panel at http://localhost:8787

To fill it with made-up members: `ADMIN_PASSWORD=your-password npm run seed`. This works only on an empty gym.

Member app (needs Flutter and the Android SDK):

    cd member-app
    flutter build apk --release --target-platform android-arm64 --dart-define=API_URL=https://YOUR-WORKER.workers.dev

Leave out `API_URL` and the app asks for the server address at sign-in and offers **Try the demo**, which uses made-up data on the phone and needs no server.

`cd server && npm run preview` makes `server/preview/dist/index.html`: the owner panel in one page, running the real server code in the browser with made-up members.

## Put it online

    cd server
    npx wrangler login
    npx wrangler d1 create gym         # copy the id into wrangler.jsonc
    npx wrangler deploy
    npx wrangler secret put ADMIN_PASSWORD
    npx wrangler secret put AUTH_SECRET # long random text; if it changes, every member needs a new PIN
    npm run deploy                     # creates the tables, then deploys

Then sign in and set the gym name, UPI ID and prices under Settings, and print the door QR poster.

## How it works

- **Dues** are the price of all plans minus confirmed payments. Nothing is stored twice, so they cannot drift apart.
- **UPI** goes straight to the gym's UPI ID with no gateway. The member pays, then enters the UTR. The owner checks the bank and taps Confirm. That numbers the receipt, extends the plan if it was a renewal, and sends the receipt to the app.
- **Reminders** are made at 9 am India time: 7, 3, 1 and 0 days before a plan ends, then every 3 days while it is lapsed (for 30 days) or a fee is unpaid. The app checks for new ones about once an hour in the background.
- **WhatsApp** is suggested on the Today screen once app reminders have run for 3 days (can be changed) and the member still has not paid. The owner sends it with one tap, at most once a week per member.
- **Check-in** is a printed QR at the door, once a day per member. A lapsed member can still check in and is shown in red to the owner.

## Before real members use it

- The APK is signed with a debug key made on the machine that built it. Make your own signing key first: an app signed with a different key cannot update one already installed.
- Reminders rely on Android's background checks, which some phones delay or stop to save battery. Firebase Cloud Messaging is also free and more reliable, but needs a Firebase project.
- Fully automatic UPI confirmation needs a payment gateway such as Cashfree or Razorpay.

## Tests

    cd server && npm run typecheck && npm test
    cd member-app && flutter analyze && flutter test
