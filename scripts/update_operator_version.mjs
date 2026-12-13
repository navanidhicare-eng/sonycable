import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc } from 'firebase/firestore';
import readline from 'node:readline';

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

const firebaseConfig = {
  apiKey: "AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc",
  authDomain: "sony-cable-network.firebaseapp.com",
  projectId: "sony-cable-network",
  storageBucket: "sony-cable-network.firebasestorage.app",
  messagingSenderId: "519372037423",
  appId: "1:519372037423:web:aa5618a6f79350546ed5da"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

async function run() {
  const email = await ask('SuperAdmin Email: ');
  const password = await ask(`Password for ${email}: `);
  await signInWithEmailAndPassword(auth, email, password);

  const ref = doc(db, 'app_config', 'operator_app');
  const snap = await getDoc(ref);
  console.log('Current Firestore config:', snap.data());
  await setDoc(ref, {
    version: '1.0.37',
    latestVersion: '1.0.37',
    buildNumber: 2039,
    apkUrl: 'https://sony.navanidhi.org/downloads/SonyCable_Operator.apk',
    releaseNotes:
      '• Cleaner, consistent font and responsive layout across all phone sizes\n' +
      '• Simplified 4-tab bottom bar (Dashboard, Customers, Reminders, Collections)\n' +
      '• New top status alerts and modern confirmation dialogs\n' +
      '• Bigger, smoother Package, Line, and NXT Digital Pack picker\n' +
      '• Added 6-digit Email OTP signup verification & stricter account isolation\n' +
      '• Added live app version display in Menu and Profile',
    mandatory: false,
    updatedAt: new Date().toISOString()
  }, { merge: true });
  console.log('Updated app_config/operator_app to 1.0.37+2039 successfully!');
  process.exit(0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
