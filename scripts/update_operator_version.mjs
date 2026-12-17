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
    version: '1.0.39',
    latestVersion: '1.0.39',
    buildNumber: 2041,
    apkUrl: 'https://cablekhata.navanidhi.org/downloads/SonyCable_Operator.apk',
    releaseNotes:
      '• Direct Bank Payouts (Easy Split): Self-onboard Bank & PAN in Profile without needing a website or PG account\n' +
      '• Online Bank Payouts Clarity: Track Settled to Bank vs Pending Settlement amounts, split fees & UTRs\n' +
      '• Customer Share Payment Link: Automatically unlocked under Customers once bank KYC is ACTIVE\n' +
      '• Locked 2-Step Bank Change Security: Protected by Email OTP + Super-Admin verification\n' +
      '• 1-Click Payment Reminder OSD on TV directly from Customer Profile & Passbook Ledger\n' +
      '• Sidebar health badge sync & layout refinements',
    mandatory: false,
    updatedAt: new Date().toISOString()
  }, { merge: true });
  console.log('Updated app_config/operator_app to 1.0.39+2041 successfully!');
  process.exit(0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
