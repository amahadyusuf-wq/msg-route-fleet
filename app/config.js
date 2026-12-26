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
  ADMIN_NAMES: { "amahad.yusuf@gmail.com": "Abdirahman Mahad" },   // name shown for each built-in admin login
  // Drivers sign in with their phone number; it is turned into <digits>@this-domain behind the scenes
  DRIVER_LOGIN_DOMAIN: "drivers.msg-route.app",
  HISTORY_DAYS: 120,
  TRACK_POSITION_SECONDS: 60,       // live position update interval
  TRACK_HISTORY_SECONDS: 120,       // trail point interval (route line on the map and in the report)
  APK_URL: "https://msg-route-fleet.web.app/app",   // one Android app for drivers, office and management                // how many days of visits the office dashboard loads
  // Traccar server for live tracking (Stage 3). Example: "https://track.msggroup.example"
  TRACCAR_URL: null,
  CITY_CENTER: [9.5600, 44.0650],   // Hargeisa
  VISIT_RADIUS_M: 100,              // a visit counts only within this distance of the shop pin
  CURRENCIES: ["USD", "SLSH"],
  LOC_ACCURACY_M: 50,               // a driver can save a shop's location only when the phone's GPS is this accurate
  // Hargeisa route zones: two sides of the city, divided by Road No. 1 (Waddada 1aad)
  ZONES: ["Daanta Waqooyi (North of Road 1)", "Daanta Koonfureed (South of Road 1)"],
  ZONE_AREAS: {
    "Daanta Waqooyi (North of Road 1)": "Tukaamada ka xiga waqooyiga Waddada 1aad – shops north of Road No. 1",
    "Daanta Koonfureed (South of Road 1)": "Tukaamada ka xiga koonfurta Waddada 1aad – shops south of Road No. 1"
  },
  REPORT_EMAILS: ["mismail@msggroupofcompanies.com"],   // also receive the daily, weekly and monthly reports
  OFFICE_LABEL: "Management",      // who office tasks are shown as belonging to in the reports (change to "Office" once an office team is assigned)
  LATE_START: "08:15",
  MANUAL: "MSG_Route_Fleet_Management_Manual.pdf",                      // file name in app/docs of the management manual; empty = not shown yet
  CLOSE_DAY: false,                 // "Review and close the day" – switched off for now; set to true to bring it back              // a start after this time counts as late in the reports
  REPORTS_OWNER_ONLY: false,        // reports go to REPORT_EMAILS and every login with "Gets the reports" ticked; the owner is on BCC
  PHOTO_MAX_PX: 720,                // visit photos are shrunk to this size (about 50 KB each)
  TRACK_KEEP_DAYS: 120,             // saved route points older than this are removed (stays in the free tier)
  PHOTO_KEEP_DAYS: 120              // photos older than this are removed automatically to stay in the free tier
};
