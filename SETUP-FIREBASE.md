# Setting up the MSG cloud database (Firebase) — about 10 minutes

Everything here is on Firebase's **free Spark plan**. No credit card is needed.

## 1. Create the project
1. Go to https://console.firebase.google.com and sign in with **amahad.yusuf@gmail.com**.
2. **Add project** → name it `msg-route-fleet` → turn **off** Google Analytics → **Create project**.

## 2. Turn on logins
1. Left menu **Build → Authentication → Get started**.
2. **Sign-in method → Email/Password → Enable → Save**.
3. **Users → Add user**: email `amahad.yusuf@gmail.com`, choose a password. This is the first office admin.
   (Driver logins are created later from inside the app: Drivers & vehicles → driver → App login.)

## 3. Create the database
1. **Build → Firestore Database → Create database**.
2. Choose a location close to Somaliland (e.g. `europe-west` or `me-central`) → **Start in production mode** → **Create**.
3. Open the **Rules** tab, delete what is there, paste the full contents of `firestore.rules`, and press **Publish**.

## 4. Connect the app
1. Click the gear icon → **Project settings** → **Your apps** → the web icon **</>**.
2. App nickname `MSG Route web` → **Register app**.
3. Copy the `firebaseConfig = { ... }` block and send it to Claude (it is not secret: it only identifies the project;
   security comes from the logins and the rules).

Claude then pastes it into `app/config.js` → the app switches from demo mode to the shared live database.

## Adding more office admins
Firestore → `users` collection → add a document whose ID is the person's user UID (from Authentication → Users)
with fields `role: "admin"` and `name: "<their name>"`.
