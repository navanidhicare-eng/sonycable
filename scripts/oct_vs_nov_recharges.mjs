import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs, query, where } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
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
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

async function run() {
  const pass = await ask('Password for 9010@gmail.com: ');
  const cred = await signInWithEmailAndPassword(auth, '9010@gmail.com', pass);
  const uid = cred.user.uid;

  const [custSnap, rechSnap] = await Promise.all([
    getDocs(query(collection(db, 'customers'), where('adminId', '==', uid))),
    getDocs(query(collection(db, 'recharges'), where('adminId', '==', uid))),
  ]);

  const octMap = new Map();
  const novMap = new Map();

  for (const d of rechSnap.docs) {
    const data = d.data();
    const cid = (data.customerId || '').toString().trim();
    const dt = toDate(data.rechargeDate || data.createdAt);
    if (!cid || !dt) continue;
    const y = dt.getFullYear();
    const m = dt.getMonth() + 1;
    const amt = Number(data.amount || 0);

    if (y === 2026 && m === 10) {
      const prev = octMap.get(cid);
      if (!prev) octMap.set(cid, { dates: [fmtDate(dt)], total: amt });
      else {
        prev.dates.push(fmtDate(dt));
        prev.total += amt;
      }
    } else if (y === 2026 && m === 11) {
      const prev = novMap.get(cid);
      if (!prev) novMap.set(cid, { dates: [fmtDate(dt)], total: amt });
      else {
        prev.dates.push(fmtDate(dt));
        prev.total += amt;
      }
    }
  }

  const rows = [];
  for (const d of custSnap.docs) {
    const c = d.data();
    const oct = octMap.get(d.id);
    const nov = novMap.get(d.id);
    if (!oct && !nov) continue;
    rows.push({
      id: (c.customerId || d.id).toString(),
      name: (c.name || 'Unnamed').toString(),
      area: (c.area || '').toString(),
      octStr: oct ? `${oct.dates.join(', ')} (Rs.${oct.total})` : '-',
      novStr: nov ? `${nov.dates.join(', ')} (Rs.${nov.total})` : '-',
      due: `Rs.${Number(c.balanceAmount || 0)}`,
    });
  }

  rows.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.setFontSize(15);
  pdf.text('Sony Cable Network - Oct & Nov 2026 Recharge Report', 14, 15);
  pdf.setFontSize(9.5);
  pdf.setTextColor(90);
  pdf.text(`Total Customers: ${rows.length} | Oct Recharged: ${octMap.size} | Nov Recharged: ${novMap.size}`, 14, 21);

  autoTable(pdf, {
    startY: 26,
    head: [['#', 'Name', 'ID', 'Line', 'Oct 2026', 'Nov 2026', 'Due']],
    body: rows.map((r, i) => [i + 1, r.name, r.id, r.area, r.octStr, r.novStr, r.due]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [15, 42, 68], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 8, halign: 'right' },
      2: { cellWidth: 14 },
      6: { cellWidth: 18, halign: 'right' },
    },
  });

  const outFile = 'oct_nov_recharges_report.pdf';
  pdf.save(outFile);
  console.log(`\nSaved complete ${rows.length}-customer PDF -> ${outFile}`);
  process.exit(0);
}

run().catch((e) => { console.error(e); process.exit(1); });
