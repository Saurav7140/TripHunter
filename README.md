<img src="assets/logo.svg" width="96" alt="TripHunter logo">

# TripHunter

Compare flights from many airports in one search.

[![Latest release](https://img.shields.io/github/v/release/Saurav7140/TripHunter?include_prereleases&label=release&color=0f766e)](https://github.com/Saurav7140/TripHunter/releases)
[![License: MIT](https://img.shields.io/github/license/Saurav7140/TripHunter?color=0f766e)](LICENSE)
[![Platform: Windows 10 and 11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0f766e)](#installation)

![Results for New York to Delhi or Mumbai, cheapest first, with the stopover and airline for each flight](docs/screenshots/results.png)

<p>
  <img src="docs/screenshots/search.png" width="49%" alt="The search screen with New York in From and Delhi and Mumbai in To">
  <img src="docs/screenshots/persona.png" width="49%" alt="Persona with sample passport and contact details, sensitive fields masked">
</p>

TripHunter came from a simple annoyance: flying to India means checking Delhi, Mumbai and a few other airports in separate tabs. TripHunter puts every combination in one list.

> **Beta.** This is an early release. Expect rough edges, and please [report anything that breaks](https://github.com/Saurav7140/TripHunter/issues).

## Installation

You need Windows 10 or 11. For live fares you also need a [SerpApi](https://serpapi.com) account and API key: TripHunter gets its fares from Google Flights through SerpApi, and searches count against your SerpApi plan.

1. Download `TripHunter-Setup-<version>.exe` from the [latest release](https://github.com/Saurav7140/TripHunter/releases).
2. Run it. The installer isn't code-signed yet, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. Follow the setup wizard. It installs for your Windows account without admin rights unless you choose all users.

To update, use **Settings › About › Check for updates** and run the new installer over the old one. Uninstall from Windows Settings › Apps. Uninstalling keeps your saved flights, settings and Persona vault in `%APPDATA%\TripHunter`, so a reinstall picks them up; delete that folder too to remove everything.

## Quick start

1. Open **Settings › Flight data** and paste your SerpApi key. Without a key TripHunter runs on sample data, so you can try it first: search JFK to DEL and BOM, one way on 10 Mar 2027.
2. On **Search**, add every airport you could leave from in **From** and every airport you could land at in **To**, then pick a date.
3. Press **Search**. You get one list covering every route, cheapest first, and it counts as a single SerpApi search however many airports you add.
4. Press the bell on a flight and enter a budget. The flight appears under **Alerts**.
5. Turn on background checks in **Settings › Monitoring** and choose where alerts go in **Settings › Notifications**. TripHunter tells you when the fare reaches your budget, and again only if it drops further.

## Features

- **One search instead of ten tabs.** Several "from" and "to" airports, one-way or round trip, compared in a single list for the cost of one search.
- **Know what you're booking.** Airline, flight numbers, times, duration, stops and layovers, plus baggage when the airline publishes it. Anything the data source doesn't provide is labelled as unavailable, never guessed.
- **Stop checking prices by hand.** Save a flight, set a budget, and TripHunter checks it in the background while your PC is on.
- **Hear about drops where you'll see them.** Desktop notifications, email through your own SMTP login, ntfy, or your own Telegram bot.
- **Fill booking forms faster.** Persona keeps your passports, visas, IDs, contact details and seat and meal preferences in an encrypted vault, ready to copy. It opens with a 6-digit PIN and has a recovery passphrase. No payment cards.
- **You stay in control of the booking.** TripHunter opens the airline or booking site for the flight you picked. It never books anything itself.

Fares come from Google Flights, so coverage and freshness depend on Google, and prices can change before checkout.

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

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up, which checks to run and what to include in a pull request.

## License

[MIT](LICENSE)
