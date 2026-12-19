# Contributing to TripHunter

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug or asking for a feature

Open an [issue](https://github.com/Saurav7140/TripHunter/issues). For a bug, include:

- your TripHunter version (Settings › About) and Windows version,
- what you did, what you expected, and what happened instead,
- the relevant lines from the log (Settings › About › Open logs).

Never paste your SerpApi key, alert passwords or Persona details into an issue. The logs leave them out, but check before you paste.

## Setting up

You need Windows 10 or 11 and a current LTS release of [Node.js](https://nodejs.org).

```sh
git clone https://github.com/Saurav7140/TripHunter.git
cd TripHunter
npm install
npm start
```

`npm start` runs the app with DevTools open. Without a SerpApi key it uses the saved responses in `fixtures/serpapi/`, so you can work on search and results without spending searches: JFK to DEL and BOM, one way on 10 Mar 2027 or round trip 10–24 Mar 2027.

Building the installer (`npm run installer`) also needs [Inno Setup 6](https://jrsoftware.org/isinfo.php).

## Before you open a pull request

Run the checks, and make sure they all pass:

```sh
npm run typecheck
npm run lint      # npm run lint:fix formats and fixes what it can
npm test
```

Then:

- Keep each pull request to one change, and describe what it does and why.
- Add a small test in `src/*.test.ts` for new logic.
- For a UI change, add a before and after screenshot.
- Show missing flight data as unavailable. Never fill in a fare, baggage allowance or connection the provider didn't return.
- Keep Persona details, keys and alert text out of logs and anything sent over the network.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
