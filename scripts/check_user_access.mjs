import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import readline from 'node:readline';

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'sony-cable-network.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'sony-cable-network',
});
const auth = getAuth(app);
const db = getFirestore(app);

async function run() {
  const email = '9010@gmail.com';
  const pass = await ask(`Password for ${email}: `);
  const cred = await signInWithEmailAndPassword(auth, email, pass);
  const uid = cred.user.uid;
  console.log(`\nSigned in: uid=${uid}, project=${app.options.projectId}`);

  try {
    const u = await getDoc(doc(db, 'users', uid));
    console.log('users/{uid}:', u.exists() ? u.data() : 'MISSING');
  } catch (e) {
    console.log('users/{uid} ERROR:', e.code, e.message);
  }

  try {
    const t = await getDoc(doc(db, 'tenants', uid));
    console.log('tenants/{uid}:', t.exists() ? t.data() : 'MISSING');
  } catch (e) {
    console.log('tenants/{uid} ERROR:', e.code, e.message);
  }

  for (const [name, q] of [
    ['customers (adminId)', query(collection(db, 'customers'), where('adminId', '==', uid))],
    ['customers (userId)', query(collection(db, 'customers'), where('userId', '==', uid))],
    ['packages (operatorUid)', query(collection(db, 'packages'), where('operatorUid', '==', uid))],
    ['packages (userId)', query(collection(db, 'packages'), where('userId', '==', uid))],
    ['staff (adminId)', query(collection(db, 'staff'), where('adminId', '==', uid))],
    ['staff (uid)', query(collection(db, 'staff'), where('uid', '==', uid))],
    ['payments (adminId)', query(collection(db, 'payments'), where('adminId', '==', uid))],
    ['payments (userId)', query(collection(db, 'payments'), where('userId', '==', uid))],
    ['payments (collectedBy)', query(collection(db, 'payments'), where('collectedBy', '==', uid))],
    ['payments (online_cashfree)', query(collection(db, 'payments'), where('collectedBy', '==', 'online_cashfree'))],
    ['payments (online_razorpay)', query(collection(db, 'payments'), where('collectedBy', '==', 'online_razorpay'))],
    ['complaints (adminId)', query(collection(db, 'complaints'), where('adminId', '==', uid))],
    ['recharges (adminId)', query(collection(db, 'recharges'), where('adminId', '==', uid))],
    ['settlements (adminId)', query(collection(db, 'settlements'), where('adminId', '==', uid))],
    ['dishtv_customers (all)', query(collection(db, 'dishtv_customers'))],
  ]) {
    try {
      const snap = await getDocs(q);
      console.log(`${name}: OK (${snap.size} docs)`);
      if (name === 'recharges (adminId)') {
        const sample = snap.docs.slice(0, 5).map((d) => ({
          id: d.id,
          customerId: d.data().customerId,
          customerName: d.data().customerName,
          amount: d.data().amount,
          packageName: d.data().packageName,
        }));
        console.log('  sample recharges (first 5):', sample);
      }
      if (name === 'payments (online_cashfree)' || name === 'payments (online_razorpay)') {
        for (const d of snap.docs) {
          const pd = d.data();
          console.log(`  -> ${d.id}: customer="${pd.customerName}" amount=${pd.amount} adminId="${pd.adminId || ''}" userId="${pd.userId || ''}"`);
        }
      }
      if (name === 'customers (adminId)') {
        const areaCounts = {};
        const typeCounts = {};
        for (const d of snap.docs) {
          const data = d.data();
          const t = (data.customerType || data.connectionType || '<empty>').toString();
          const a = (data.area || '<empty>').toString();
          typeCounts[t] = (typeCounts[t] || 0) + 1;
          areaCounts[a] = (areaCounts[a] || 0) + 1;
        }
        console.log('  customerTypes:', typeCounts);
        console.log('  areas:', areaCounts);
      }
    } catch (e) {
      console.log(`${name}: ERROR -> ${e.code} | ${e.message}`);
    }
  }
  process.exit(0);
}

run().catch((e) => { console.error(e); process.exit(1); });
