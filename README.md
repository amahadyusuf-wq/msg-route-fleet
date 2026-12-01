# MSG Route & Fleet — version 0.2

Connects the main office, shops, drivers and vehicles: shop map, daily routes,
driver check-ins with a 100 m proximity check, sales / deliveries / cash collected,
shop balances, live driver positions, dashboard and reports.

## Try it now
1. Unzip the folder.
2. Open `app/index.html` in Chrome.
3. Sign in as **Office admin** (or as a driver) — sample data is pre-loaded.

Demo mode saves data in that browser only. Each computer or phone keeps its own copy.

## Cloud mode (shared live data + secure logins)
Follow `SETUP-FIREBASE.md`, then paste the Firebase config into `app/config.js`.
- Office admins sign in with email + password (`ADMIN_EMAILS` in config.js and firestore.rules).
- Drivers sign in with their **phone number** + password, created by the admin in Drivers & vehicles.
- Drivers only see their own route, visits and position (enforced by `firestore.rules`).
- Works through weak network: data is cached on the phone and synced when back online.
- Move demo data to the cloud: Settings → Download backup (demo) → Settings → Restore (cloud).

## What each screen does
| Office admin | Driver |
|---|---|
| Live map – shops coloured by status, driver positions, add shops by clicking the map | My route – today's shops in order, directions, check in, record sale/collection |
| Today – visits done vs planned, sales, cash, balances, missed shops, flagged entries | Map – own route and position |
| Shops · Routes · Drivers & vehicles · Visits (CSV export) · Reports · Settings (backup/restore) | |

## Next stages
- **Stage 1 (cloud):** create the Firebase project → paste its config into `app/config.js`
  → shared live database + secure logins; publish with Firebase Hosting or GitHub Pages.
- **Stage 3 (live tracking):** Traccar server + Traccar Client on drivers' phones → set `TRACCAR_URL`.
- **Stage 4 (vehicles):** Teltonika FMC920 trackers; enter each tracker's IMEI on the vehicle.

Settings to adjust in `app/config.js`: route zones, currencies, visit radius, city centre.
