# TripHunter Project Brief

## Overview

TripHunter is a local-first desktop app for finding and monitoring flights across multiple possible departure and arrival airports. It starts on Windows, with macOS as a future platform.

The idea came from comparing flights to India across several arrival airports. Today that means repeating the same search in separate tabs. TripHunter should make that comparison in one place and help travelers notice when a suitable fare becomes available.

## Intended users and problem

A traveler may be flexible about which nearby airport they use or arrive at, but comparing every combination manually takes time. They want to compare viable itineraries, set a budget, and get notified when a fare meets their needs.

## Product goals

1. Search flights across multiple departure airports and multiple arrival airports for specified dates and times.
2. Compare available itineraries in one results view.
3. Let users set a maximum or target fare and monitor matching searches.
4. Notify users by email or text when a qualifying fare is found.
5. Support manual booking with a direct provider or airline link for the selected itinerary.
6. Keep the desktop app and personal traveler information on the user's computer.
7. Explore fare trend predictions and automatic booking only after provider capabilities and product risks are understood.

## Flight result details

Show data when the source provides it:

- Airline, flight name where available, and flight number
- Departure and arrival airports, local times, and dates
- Total fare and currency
- Total duration
- Nonstop or number of stops
- Connection airport and layover duration for each stop
- Cabin and checked baggage allowance
- Source and direct booking link

Never infer missing itinerary or baggage details. Label unavailable information clearly. Prices and seats can change between search and checkout.

## Fare tracking and prediction

Users should be able to save a search and budget, then receive an alert when a matching fare appears. Explain how often fares are checked and when the last check occurred.

Predictions based on historical prices or global events are a later, exploratory feature. Treat outputs as uncertain estimates with an explanation and time horizon; never promise a future price or imply that global events can be modeled reliably without supporting data.

## Persona: local traveler vault

Persona is an optional local vault for details that travelers repeatedly enter during booking:

- Full legal name
- Passport number and expiry
- Visa number and expiry
- Mobile number and email address
- Home address

Keep this data on the user's device and encrypted at rest. Require an explicit unlock method, minimize clipboard exposure, and exclude Persona data from logs, telemetry, crash reports, and unencrypted backups. Define how users can securely back up, restore, export, and delete the vault. Do not include payment-card storage in the initial scope.

## Local app and online dependencies

“Local” means the application runs on the user's PC and Persona data is stored there. Live flight availability, fare monitoring, and remote email/SMS delivery require an internet connection and suitable external providers. The app should disclose provider coverage, data freshness, and any service limitations. Do not claim to search the entire internet or work offline for live prices.

## Architecture

Decided 2026-12-06: an Electron + TypeScript desktop app with a React interface, at no running cost. There is no backend. Each user supplies their own SerpApi key for Google Flights data, and no keys ship with the app. Keys and the Persona key are protected with Electron `safeStorage` (Windows DPAPI). Fare monitoring runs in the app while the PC is on. Alerts go out as desktop notifications, as email through the user's own SMTP login, and as phone push through ntfy or the user's own Telegram bot.

Rejected providers: Amadeus Self-Service (shut down July 2026), Duffel (live mode needs business activation), and the Travelpayouts Data API (prices cached for 2–7 days, too stale for alerts). SMS was dropped because there is no free option.

## Scope and sequencing

Recommended investigation and delivery order:

1. Validate flight data providers, access terms, coverage, fare freshness, itinerary and baggage fields, booking links, and pricing.
2. Build the smallest useful Windows desktop MVP: provider-backed search, multi-airport comparison, clear itinerary results, and manual booking links.
3. Add saved searches, budget thresholds, fare monitoring, and opt-in email/SMS alerts.
4. Evaluate secure Persona storage and autofill assistance.
5. Consider fare predictions and automatic booking only after reliable data and supported provider flows are demonstrated.
6. Plan macOS support once the Windows architecture and user needs are validated.

Automatic booking is not an MVP assumption. Before implementing it, establish explicit user controls, supported booking APIs, price limits, payment security, confirmation and cancellation behavior, and recovery from partial failures.

## Open decisions

- Which flight data providers can serve the intended routes and permit this use?
- Which initial country/market and currencies should be supported?
- Should searches accept airport codes, cities, or a radius around a location?
- What fare-check frequency is practical and allowed by providers?
- Which email/SMS delivery method and operating costs are acceptable?
- What local unlock and backup model should Persona use?
- What exact user approval should be required for any future automatic purchase?
