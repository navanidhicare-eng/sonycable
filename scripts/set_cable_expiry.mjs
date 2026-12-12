import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  query,
  where,
  updateDoc,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import readline from 'node:readline';

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

const isApply = process.argv.includes('--apply');

const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'sony-cable-network.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'sony-cable-network',
});
const auth = getAuth(app);
const db = getFirestore(app);

function isDthCustomer(data) {
  const type = (data.customerType || data.connectionType || '').toString().toUpperCase();
  const areaLower = (data.area || '').toString().toLowerCase();
  const idUpper = (data.customerId || '').toString().toUpperCase();
  return (
    type.includes('DTH') ||
    type.includes('DISH') ||
    areaLower.includes('dish') ||
    areaLower.includes('dth') ||
    /^D\d+/.test(idUpper) ||
    (data.district || '').toString().trim().length > 0 ||
    (data.mandal || '').toString().trim().length > 0 ||
    (data.village || '').toString().trim().length > 0
  );
}

function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  if (v.seconds) return new Date(v.seconds * 1000);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(d) {
  if (!d) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}

async function run() {
  console.log(`\n=== Set Cable TV Active Expiry -> 10-12-2026 (${isApply ? 'APPLY MODE' : 'DRY RUN - NO WRITES'}) ===\n`);
  const pass = await ask('Password for 9010@gmail.com: ');
  const cred = await signInWithEmailAndPassword(auth, '9010@gmail.com', pass);
  const uid = cred.user.uid;

  const custSnap = await getDocs(query(collection(db, 'customers'), where('adminId', '==', uid)));

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetExpiry = new Date(2026, 11, 10, 12, 0, 0); // 10-12-2026

  let dthSkipped = 0;
  let noExpirySkipped = 0;
  let alreadyExpiredSkipped = 0;
  const toUpdate = [];

  for (const d of custSnap.docs) {
    const data = d.data();
    if (isDthCustomer(data)) {
      dthSkipped++;
      continue;
    }
    const exp = toDate(data.expiryDate);
    if (!exp) {
      noExpirySkipped++;
      continue;
    }
    const expDay = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate());
    if (expDay < todayStart) {
      alreadyExpiredSkipped++;
      continue;
    }
    toUpdate.push({
      docId: d.id,
      id: data.customerId || d.id,
      name: data.name || 'Unnamed',
      area: data.area || '',
      currentExp: fmtDate(exp),
    });
  }

  toUpdate.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));

  console.log(`Total Customers: ${custSnap.size}`);
  console.log(`  - Skipped (DishTV/DTH): ${dthSkipped}`);
  console.log(`  - Skipped (Cable, No Expiry Date): ${noExpirySkipped}`);
  console.log(`  - Skipped (Cable, Already Expired < ${fmtDate(todayStart)}): ${alreadyExpiredSkipped}`);
  console.log(`  - TARGET (Cable, Active / Not Expired >= ${fmtDate(todayStart)}): ${toUpdate.length}\n`);

  toUpdate.forEach((c, i) => {
    console.log(`${i + 1}. ${c.name} (ID:${c.id}) | ${c.area} | Current Expiry: ${c.currentExp} -> 10-12-2026`);
  });

  if (isApply && toUpdate.length > 0) {
    console.log(`\nUpdating ${toUpdate.length} active Cable TV customers...`);
    let count = 0;
    for (const c of toUpdate) {
      await updateDoc(doc(db, 'customers', c.docId), {
        expiryDate: Timestamp.fromDate(targetExpiry),
        updatedAt: serverTimestamp(),
      });
      count++;
    }
    console.log(`Done! Updated ${count} customers to expiryDate = 10-12-2026.`);
  } else if (!isApply) {
    console.log(`\nDRY RUN ONLY - nothing was changed. Run with --apply to save.`);
  }

  process.exit(0);
}

run().catch((e) => { console.error(e); process.exit(1); });
