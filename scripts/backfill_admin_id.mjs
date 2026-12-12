import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import readline from 'node:readline';

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

const args = process.argv.slice(2);
const isTestOne = args.includes('--test-one');
const isAll = args.includes('--all');
const isDryRun = !isTestOne && !isAll;

const targetEmailArgIdx = args.indexOf('--email');
const targetEmail = targetEmailArgIdx !== -1 ? args[targetEmailArgIdx + 1] : '9010@gmail.com';

const networkArgIdx = args.indexOf('--network');
const networkName = networkArgIdx !== -1 ? args[networkArgIdx + 1] : 'Sony Cable Networks';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'sony-cable-network.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'sony-cable-network',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'sony-cable-network.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '519372037423',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:519372037423:web:aa5618a6f79350546ed5da',
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const TENANT_COLLECTIONS = [
  'customers',
  'payments',
  'recharges',
  'complaints',
  'packages',
  'areas',
  'staff',
  'roles',
  'fiber_boxes',
  'wdm_ports',
];

async function run() {
  console.log(`\n=== CableKhata adminId Backfill (${firebaseConfig.projectId}) ===`);
  console.log(`Mode: ${isDryRun ? 'DRY RUN (no writes)' : isTestOne ? 'TEST ONE CUSTOMER' : 'FULL BACKFILL (--all)'}`);
  console.log(`Target Admin Email: ${targetEmail} | Network: ${networkName}\n`);

  const loginEmail = (await ask(`Sign-in Email [${targetEmail}]: `)) || targetEmail;
  const loginPassword = await ask(`Password for ${loginEmail}: `);

  const cred = await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
  console.log(`Signed in as ${cred.user.email} (uid=${cred.user.uid})`);

  // Resolve target admin UID
  let adminUid = cred.user.email?.toLowerCase() === targetEmail.toLowerCase() ? cred.user.uid : '';
  if (!adminUid) {
    const usersSnap = await getDocs(collection(db, 'users'));
    for (const d of usersSnap.docs) {
      if ((d.data().email || '').toLowerCase() === targetEmail.toLowerCase()) {
        adminUid = d.id;
        break;
      }
    }
  }
  if (!adminUid) {
    adminUid = await ask(`Could not auto-find UID for ${targetEmail}. Paste its Firebase Auth UID: `);
  }
  if (!adminUid) {
    throw new Error('Admin UID is required.');
  }
  console.log(`Resolved Target Admin UID: ${adminUid}\n`);

  // Ensure users/{adminUid} and tenants/{adminUid} exist
  const userRef = doc(db, 'users', adminUid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) {
    console.log(`[users/${adminUid}] missing -> ${isDryRun ? 'would create' : 'creating'} Admin profile`);
    if (!isDryRun) {
      await setDoc(userRef, {
        uid: adminUid,
        email: targetEmail,
        name: networkName,
        businessName: networkName,
        role: 'Admin',
        adminId: adminUid,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    console.log(`[users/${adminUid}] exists (role=${userSnap.data().role}, adminId=${userSnap.data().adminId})`);
  }

  const tenantRef = doc(db, 'tenants', adminUid);
  const tenantSnap = await getDoc(tenantRef);
  if (!tenantSnap.exists()) {
    console.log(`[tenants/${adminUid}] missing -> ${isDryRun ? 'would create' : 'creating'} active tenant`);
    if (!isDryRun) {
      const nextYear = new Date();
      nextYear.setFullYear(nextYear.getFullYear() + 1);
      await setDoc(tenantRef, {
        adminId: adminUid,
        ownerEmail: targetEmail,
        ownerName: networkName,
        businessName: networkName,
        plan: 'yearly',
        status: 'active',
        expiresAt: Timestamp.fromDate(nextYear),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    console.log(`[tenants/${adminUid}] exists (plan=${tenantSnap.data().plan}, status=${tenantSnap.data().status})`);
  }

  if (isTestOne) {
    const custSnap = await getDocs(collection(db, 'customers'));
    const candidate = custSnap.docs.find((d) => !(d.data().adminId || '').toString().trim());
    if (!candidate) {
      console.log('\nAll customers already have an adminId!');
      process.exit(0);
    }
    const cData = candidate.data();
    console.log(`\nUpdating 1 test customer: id=${candidate.id}, name="${cData.name || 'Unnamed'}"`);
    await updateDoc(doc(db, 'customers', candidate.id), {
      adminId: adminUid,
      updatedAt: serverTimestamp(),
    });
    console.log('Done! Open the app and verify this 1 customer appears on your dashboard/customers list.');
    process.exit(0);
  }

  for (const colName of TENANT_COLLECTIONS) {
    const seen = new Map();
    for (const field of ['adminId', 'operatorUid', 'userId', 'collectedBy', 'rechargedBy']) {
      try {
        const snap = await getDocs(query(collection(db, colName), where(field, '==', adminUid)));
        for (const d of snap.docs) seen.set(d.id, d);
      } catch (_) {}
    }
    if (colName === 'payments') {
      for (const onlineTag of ['online_cashfree', 'online_razorpay']) {
        try {
          const snap = await getDocs(query(collection(db, colName), where('collectedBy', '==', onlineTag)));
          for (const d of snap.docs) {
            const curA = (d.data().adminId || '').toString().trim();
            if (!curA) seen.set(d.id, d);
          }
        } catch (_) {}
      }
    }

    const docs = Array.from(seen.values());
    const missing = docs.filter((d) => {
      const data = d.data();
      const curAdmin = (data.adminId || '').toString().trim();
      const curUser = (data.userId || '').toString().trim();
      return curAdmin !== adminUid || curUser !== adminUid;
    });
    console.log(`[${colName}] accessible=${docs.length}, needs adminId/userId sync=${missing.length}`);

    if (!isDryRun && missing.length > 0) {
      let updated = 0;
      let failed = 0;
      for (const d of missing) {
        const data = d.data();
        const patch = { updatedAt: serverTimestamp() };
        if ((data.adminId || '').toString().trim() !== adminUid) patch.adminId = adminUid;
        if ((data.userId || '').toString().trim() !== adminUid) patch.userId = adminUid;
        try {
          await updateDoc(doc(db, colName, d.id), patch);
          updated++;
        } catch (err) {
          failed++;
          console.log(`  ! Skipped ${colName}/${d.id}: ${err.code || err.message}`);
        }
      }
      console.log(`  -> Updated ${updated} docs in ${colName}${failed ? ` (${failed} skipped)` : ''}`);
    }
  }

  console.log('\nFinished!');
  process.exit(0);
}

run().catch((err) => {
  console.error('\nError:', err.message || err);
  process.exit(1);
});
