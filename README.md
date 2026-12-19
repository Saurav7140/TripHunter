<img src="assets/logo.svg" width="96" alt="TripHunter logo">

# TripHunter

A Windows desktop app for comparing flights across several departure and arrival airports in one search, watching the fares you care about, and getting told when they drop.

TripHunter came from a simple annoyance: flying to India means checking Delhi, Mumbai and a few other airports in separate tabs. TripHunter puts every combination in one list.

> **Beta.** This is an early release. Expect rough edges, and please report anything that breaks.

## What it does

- **Multi-airport search.** Enter several "from" and "to" airports and compare every route in one results list, one-way or round trip.
- **Clear results.** Airline, flight numbers, times, duration, stops and layovers, and baggage when the airline publishes it. Anything the data source doesn't provide is labelled as unavailable rather than guessed.
- **Saved flights and price alerts.** Bookmark a flight, set a budget, and TripHunter checks it in the background while your PC is on. Alerts can go to a desktop notification, email (your own SMTP login), ntfy or your own Telegram bot.
- **Persona.** An optional encrypted vault for the details you keep typing into booking forms: passports, visas and IDs, contact details, seat and meal preferences. It opens with a 6-digit PIN, has a recovery passphrase, and never leaves your PC. No payment cards.
- **Booking stays with you.** TripHunter links you to the airline or booking site for the flight you picked. It doesn't book anything itself.

## What you need

- Windows 10 or 11.
- A [SerpApi](https://serpapi.com) account and API key. TripHunter gets its fares from Google Flights through SerpApi. You bring your own key, it stays on your PC, and searches count against your SerpApi plan.

Fares come from Google Flights, so coverage and freshness depend on Google, and prices can change before checkout.

## Install

1. Download `TripHunter-Setup-<version>.exe` from the [latest release](../../releases).
2. Run it. The installer isn't code-signed yet, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. Follow the setup wizard. It installs for your Windows account without admin rights unless you choose all users.
4. Open TripHunter, go to **Settings › Flight data** and paste your SerpApi key.

To update, use **Settings › About › Check for updates** and run the new installer over the old one. Uninstall from Windows Settings › Apps. Uninstalling keeps your saved flights, settings and Persona vault in `%APPDATA%\TripHunter`, so a reinstall picks them up; delete that folder too to remove everything.

## Privacy

There's no TripHunter server and no account. Everything runs on your PC:

- Your SerpApi key, alert passwords and Persona are encrypted with Windows' own data protection.
- Persona is encrypted again with your PIN and recovery passphrase. If you forget both, nobody can open it, including you, so export a backup from Persona.
- Logs (Settings › About › Open logs) never contain Persona details, keys or alert text.
- TripHunter only goes online to search fares (SerpApi), send the alerts you set up, and check GitHub for updates when you click the button. Booking and baggage links open in your own browser.

## Build from source

You need a current LTS release of [Node.js](https://nodejs.org).

```sh
npm install
npm start          # run in development
npm test           # unit tests
npm run installer  # build the setup wizard into out/installer (needs Inno Setup 6)
```

## License

[MIT](LICENSE)
