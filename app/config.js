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
  APK_URL: "https://github.com/amahadyusuf-wq/msg-route-fleet/releases/latest/download/msg-driver.apk",                // how many days of visits the office dashboard loads
  // Traccar server for live tracking (Stage 3). Example: "https://track.msggroup.example"
  TRACCAR_URL: null,
  CITY_CENTER: [9.5600, 44.0650],   // Hargeisa
  VISIT_RADIUS_M: 100,              // a visit counts only within this distance of the shop pin
  CURRENCIES: ["USD", "SLSH"],
  ZONES: ["Zone A – Centre", "Zone B – East", "Zone C – West", "Zone D – North", "Zone E – South"]
};
