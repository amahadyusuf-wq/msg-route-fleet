// MSG Route & Fleet — configuration
// Leave FIREBASE = null to run in demo mode (data saved in this browser only).
// After creating the Firebase project, paste its web config here to switch to the shared cloud database.
window.MSG_CONFIG = {
  FIREBASE: {
    apiKey: "AIzaSyBWwcLdVVrnDjqTKqyX0kwf8mBL1BMQU3c",
    authDomain: "msg-route-fleet.firebaseapp.com",
    projectId: "msg-route-fleet",
    storageBucket: "msg-route-fleet.firebasestorage.app",
    messagingSenderId: "975369526752",
    appId: "1:975369526752:web:5e00054f4c75306456df85"
  },
  // Email addresses that are always office admins (must match firestore.rules)
  ADMIN_EMAILS: ["amahad.yusuf@gmail.com"],
  // Drivers sign in with their phone number; it is turned into <digits>@this-domain behind the scenes
  DRIVER_LOGIN_DOMAIN: "drivers.msg-route.app",
  HISTORY_DAYS: 120,
  TRACK_POSITION_SECONDS: 60,       // live position update interval
  TRACK_HISTORY_SECONDS: 300,       // trail point interval (today's trail on the map)
  APK_URL: "https://msg-route-fleet.web.app/driver-app",                // how many days of visits the office dashboard loads
  // Traccar server for live tracking (Stage 3). Example: "https://track.msggroup.example"
  TRACCAR_URL: null,
  CITY_CENTER: [9.5600, 44.0650],   // Hargeisa
  VISIT_RADIUS_M: 100,              // a visit counts only within this distance of the shop pin
  CURRENCIES: ["USD", "SLSH"],
  LOC_ACCURACY_M: 50,               // a driver can save a shop's location only when the phone's GPS is this accurate
  // Hargeisa route zones, built from the city's official districts (degmooyin)
  ZONES: ["Zone 1 – Koodbuur", "Zone 2 – 26 June", "Zone 3 – Gacan Libaax", "Zone 4 – Axmed Dhagax & 31 May", "Zone 5 – East"],
  ZONE_AREAS: {
    "Zone 1 – Koodbuur": "Degmada Ibraahim Koodbuur – e.g. Koodbuur, Jigjiga Yar",
    "Zone 2 – 26 June": "Degmada 26 June",
    "Zone 3 – Gacan Libaax": "Degmada Gacan Libaax – e.g. New Hargeisa, Daami, Sheekh Madar",
    "Zone 4 – Axmed Dhagax & 31 May": "Degmooyinka Axmed Dhagax iyo 31 May (south-west) – e.g. Siinaay, Sheekh Cumar",
    "Zone 5 – East": "Degmooyinka Maxamed Mooge, Macalin Haaruun (Berbera road) iyo Maxamuud Haybe – e.g. Digaale, Boodhari"
  }
};
