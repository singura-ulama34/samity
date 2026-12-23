import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, updatePassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, deleteField } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { firebaseConfig, OWNER_UID } from "./config.js";

const $app = document.getElementById("app");
if (firebaseConfig.apiKey.startsWith("এখানে")) {
  $app.innerHTML = "<main><div class='card'>অ্যাপ এখনো Firebase-এর সাথে যুক্ত হয়নি। config.js ফাইলে তথ্য বসান।</div></main>";
  throw new Error("config missing");
}
const fb = initializeApp(firebaseConfig), auth = getAuth(fb), db = getFirestore(fb);

const DEFAULTS = { name: "সিঙ্গুরা উলামা সমিতি", address: "সিঙ্গুরা, ধোবাউড়া, ময়মনসিংহ",
  rates: [{ from: "2025-07", amount: 500 }, { from: "2026-07", amount: 1000 }],
  yearly: [{ id: "y2026", title: "রমজানের ঈদ ২০২৬", amount: 2000 }] };
let S = DEFAULTS, D = {}, me = null, owner = false, unsubs = [];

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const bn = n => Number(n || 0).toLocaleString("bn-BD");
const tk = n => "৳ " + bn(n);
const en = s => String(s).replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d)).trim();
const today = () => new Date().toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" });
const list = c => Object.entries(D[c] || {}).map(([id, v]) => ({ id, ...v }));
const newest = c => list(c).sort((a, b) => (b.at || 0) - (a.at || 0));
const members = () => list("members").filter(m => m.active).sort((a, b) => (a.at || 0) - (b.at || 0));

const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
// সাধারণ তালিকায় বর্তমান মাস থেকে পরের ৬ মাস দেখায়।
// যেকোনো দূর ভবিষ্যতের মাস আগাম জমা দিলে সেটিও তালিকায় যুক্ত হয়।
function months() {
  const out = [], n = new Date(), end = new Date(n.getFullYear(), n.getMonth() + 6, 1);
  let [y, m] = S.rates[0].from.split("-").map(Number);
  while (y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth() + 1)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`); if (++m > 12) { m = 1; y++; }
  }
  const savedMonths = list("payments").flatMap(p => Object.keys(p).filter(k => /^\d{4}-\d{2}$/.test(k)));
  return [...new Set([...out, ...savedMonths])].sort();
}
const rate = k => [...S.rates].reverse().find(r => k >= r.from)?.amount || 0;
const monthName = k => new Date(k + "-01T12:00").toLocaleDateString("bn-BD", { month: "short" });
const dues = () => [...months().map(k => ({ k, title: monthName(k), year: k.slice(0, 4), amount: rate(k), future: k > thisMonth() })),
  ...S.yearly.map(y => ({ k: y.id, title: y.title, year: "", amount: y.amount }))];
function account(id) {
  const p = D.payments?.[id] || {};
  const paid = Object.values(p).reduce((a, b) => a + b, 0);
  const due = dues().filter(d => !(d.k in p) && !d.future).reduce((a, d) => a + d.amount, 0);
  return { p, paid, due };
}
const bizCalc = b => { const total = Math.round(b.amount * (1 + b.profit / 100)), each = Math.round(total / b.count);
  const got = b.paid >= b.count ? total : each * b.paid; return { total, each, got, left: total - got }; };
function totals() {
  // নিষ্ক্রিয় সদস্যের পুরোনো পেমেন্ট সংরক্ষিত থাকবে, তবে মোট সঞ্চয়ে গণনা হবে না।
  const savings = list("payments").filter(p => D.members?.[p.id]?.active === true)
    .reduce((a, p) => a + Object.entries(p).filter(([k]) => k !== "id").reduce((x, [, v]) => x + Number(v || 0), 0), 0);
  const biz = list("business"), out = biz.reduce((a, b) => a + b.amount, 0), got = biz.reduce((a, b) => a + bizCalc(b).got, 0);
  const other = list("tx").reduce((a, t) => a + t.amount, 0);
  return { savings, invested: biz.filter(b => bizCalc(b).left > 0).reduce((a, b) => a + b.amount, 0), cash: savings - out + got + other };
}
const spent = () => list("tx").filter(t => t.amount < 0).reduce((a, t) => a - t.amount, 0);
const log = text => addDoc(collection(db, "logs"), { text, date: today(), at: Date.now() });
const share = text => `<a class="card g" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(S.name + "\n\n" + text)}">WhatsApp-এ জানান ›</a>`;

/* ---------- পেজ ---------- */
const head = (t, back) => `<header>${back ? `<a href="#${back}" style="color:#fff">‹ ফিরে যান</a>` : ""}<h1>${esc(t)}</h1></header>`;
const link = (href, a, b, c = "›", cls = "") => `<a class="card row" href="#${href}"><span><b>${esc(a)}</b><br><span class="small">${esc(b)}</span></span><span class="${cls}">${c}</span></a>`;
const form = (act, fields, btn) => `<form class="card" data-act="${act}">${fields.map(([n, l, type, val]) =>
  `<label>${l}${type === "area" ? `<textarea name="${n}" rows="4" required>${esc(val)}</textarea>` : `<input name="${n}" type="${type || "text"}" value="${esc(val)}" required>`}</label>`).join("")}<button>${btn}</button></form>`;
const del = (c, id) => owner ? `<button class="del" data-del="${c}/${id}">মুছুন</button>` : "";

const pages = {
  home() {
    const t = totals(), n = newest("notices")[0];
    return head(S.name) + "<main>" + (n ? `<a class="card note" href="#notices"><b>নোটিশ · ${esc(n.date)}</b>\n${esc(n.title)}</a>` : `<a class="card" href="#notices">নোটিশ বোর্ড ›</a>`)
      + `<div class="card">ক্যাশে মোট আছে<div class="big">${tk(t.cash)}</div></div>
      <div class="card row"><span>মোট সঞ্চয়</span><b>${tk(t.savings)}</b></div>
      <div class="card row"><span>ব্যবসায় আছে</span><b>${tk(t.invested)}</b></div>
      <a class="card row" href="#expenses"><span>মোট খরচ ›</span><b class="r">${tk(spent())}</b></a>
      <div class="card row"><span>সদস্য</span><b>${bn(members().length)} জন</b></div>
      <div class="card row"><span>মোট বাকি</span><b class="r">${tk(members().reduce((a, m) => a + account(m.id).due, 0))}</b></div>
      <h2>সাম্প্রতিক পরিবর্তন</h2>` + newest("logs").slice(0, 15).map(l => `<div class="card">${esc(l.text)}<div class="small">${esc(l.date)}</div></div>`).join("")
      + `<button class="alt" data-do="password">পাসওয়ার্ড বদলান</button><button class="alt" data-do="logout">বের হয়ে যান</button></main>`;
  },
  savings() {
    return head("সঞ্চয়") + "<main>" + members().map(m => { const a = account(m.id);
      return link("member/" + m.id, m.name, "মোট জমা " + tk(a.paid), a.due ? "বাকি " + tk(a.due) : "জমা", a.due ? "r" : "g"); }).join("") + "</main>";
  },
  member(id) {
    const m = D.members?.[id]; if (!m) return pages.savings();
    const a = account(id);
    const cell = d => `<${owner ? "button" : "div"} class="cell ${d.k in a.p ? "ok" : ""}" style="${d.future && !(d.k in a.p) ? "background:#eceeed;color:#555" : ""}" ${owner ? `data-pay="${id}|${d.k}"` : ""}><b>${esc(d.title)}</b><br>${tk(a.p[d.k] ?? d.amount)}<br>${d.k in a.p ? "দিয়েছে" : d.future ? "আগাম" : "বাকি"}</${owner ? "button" : "div"}>`;
    const all = dues(), years = [...new Set(all.map(d => d.year).filter(Boolean))];
    return head(m.name, "savings") + `<main><div class="card row"><span>জমা <b class="g">${tk(a.paid)}</b></span><span>বাকি <b class="r">${tk(a.due)}</b></span></div>`
      + (owner ? "<div class='small'>কোনো ঘরে চাপ দিলে জমা/বাকি বদলাবে।</div>" : "")
      + years.map(y => `<h2>${bn(+y).replace(/,/g, "")} সাল</h2><div class="grid">${all.filter(d => d.year === y).map(cell).join("")}</div>`).join("")
      + (owner ? `<h2>যেকোনো ভবিষ্যৎ মাসের জমা</h2><form class="card" data-act="futurepay"><label>মাস নির্বাচন করুন<input name="month" type="month" required></label><button>এই মাসের টাকা জমা দেখান</button></form>` : "")
      + `<h2>বাৎসরিক এককালীন</h2><div class="grid">${all.filter(d => !d.year).map(d => `<div>${cell(d)}${owner ? `<button class="alt" data-year-edit="${esc(d.k)}">পরিবর্তন</button>` : ""}</div>`).join("")}</div></main>`;
  },
  business() {
    return head("ব্যবসা ও লেনদেন") + "<main>" + newest("business").map(b => { const c = bizCalc(b);
      return link("biz/" + b.id, b.name, "নিয়েছেন " + tk(b.amount), c.left ? "চলমান" : "পরিশোধিত", "g"); }).join("")
      + link("expenses", "খরচের হিসাব", "মোট খরচ " + tk(spent())) + "<h2>অন্যান্য আয়</h2>" + newest("tx").filter(t => t.amount > 0).map(t => `<div class="card row"><span>${esc(t.title)}<br><span class="small">${esc(t.date)}</span></span><b class="${t.amount < 0 ? "r" : "g"}">${tk(t.amount)}</b>${del("tx", t.id)}</div>`).join("")
      + (owner ? "<h2>নতুন ব্যবসায়িক বিনিয়োগ</h2>" + form("biz", [["name", "গ্রহীতা বা খাতের নাম"], ["amount", "কত টাকা", "number"], ["profit", "লাভ (%)", "number"], ["count", "কিস্তি কয়টি", "number"], ["start", "দেওয়ার তারিখ", "date"]], "যোগ করুন")
        + "<h2>নতুন আয়</h2>" + form("tx", [["title", "বিবরণ"], ["amount", "টাকা", "number"]], "যোগ করুন") : "") + "</main>";
  },
  expenses() {
    return head("খরচের হিসাব", "home") + `<main><div class="card row"><span>মোট খরচ</span><b class="r">${tk(spent())}</b></div>`
      + (owner ? form("expense", [["title", "কী বাবদ খরচ"], ["amount", "কত টাকা", "number"], ["day", "খরচের তারিখ", "date"]], "খরচ যোগ করুন") : "")
      + newest("tx").filter(t => t.amount < 0).map(t => `<div class="card row"><span>${esc(t.title)}<br><span class="small">${esc(t.date)}</span></span><b class="r">${tk(-t.amount)}</b>${del("tx", t.id)}</div>`).join("") + "</main>";
  },
  biz(id) {
    const b = D.business?.[id]; if (!b) return pages.business();
    const c = bizCalc(b);
    const rows = Array.from({ length: b.count }, (_, i) => `<div class="card row"><span>কিস্তি ${bn(i + 1)}</span><b class="${i < b.paid ? "g" : "r"}">${i < b.paid ? "জমা" : "বাকি"}</b></div>`).join("");
    return head(b.name, "business") + `<main><div class="card">টাকা নিয়েছেন: <b>${tk(b.amount)}</b>\nতারিখ: ${esc(b.start)}\nলাভ: <b>${bn(b.profit)}%</b>\nমোট ফেরত: <b>${tk(c.total)}</b>\nপ্রতি কিস্তি: প্রায় ${tk(c.each)}</div>
      <div class="card row"><span>দিয়েছেন ${bn(b.paid)}টি<br><b class="g">${tk(c.got)}</b></span><span>বাকি ${bn(b.count - b.paid)}টি<br><b class="r">${tk(c.left)}</b></span></div>`
      + (owner ? `<button data-inst="${id}|1">একটি কিস্তি জমা হলো</button><button class="alt" data-inst="${id}|-1">শেষ কিস্তি ফিরিয়ে নিন</button>` : "") + rows + del("business", id) + "</main>";
  },
  notices() {
    return head("নোটিশ বোর্ড", "home") + "<main>" + (owner ? form("notice", [["title", "শিরোনাম"], ["body", "বিস্তারিত", "area"]], "সবাইকে জানান") : "")
      + newest("notices").map(n => `<div class="card note"><b>${esc(n.title)}</b>\n<span class="small">${esc(n.date)}</span>\n${esc(n.body)}</div>` + (owner ? share(n.title + "\n" + n.body) + del("notices", n.id) : "")).join("") + "</main>";
  },
  rules() { return head("নিয়ম ও সিদ্ধান্ত") + "<main>" + link("rulelist", "সমিতির নিয়মাবলী", "সব নিয়ম পড়ুন") + link("decisions", "গৃহীত সিদ্ধান্ত", "কোন সিদ্ধান্ত কখন হয়েছে") + "</main>"; },
  rulelist() {
    return head("সমিতির নিয়মাবলী", "rules") + "<main>" + list("rules").sort((a, b) => a.at - b.at).map((r, i) => `<div class="card"><b>${bn(i + 1)}. ${esc(r.title)}</b>\n${esc(r.body)}</div>` + del("rules", r.id)).join("")
      + (owner ? form("rule", [["title", "নিয়মের শিরোনাম"], ["body", "বিস্তারিত", "area"]], "নিয়ম যোগ করুন") : "") + "</main>";
  },
  decisions() {
    return head("গৃহীত সিদ্ধান্ত", "rules") + "<main>" + list("decisions").sort((a, b) => b.meeting.localeCompare(a.meeting)).map(d => `<div class="card"><span class="small">মিটিং: ${esc(d.meeting)}</span>\n<b>${esc(d.title)}</b>\n${esc(d.body)}</div>` + del("decisions", d.id)).join("")
      + (owner ? form("decision", [["meeting", "মিটিংয়ের তারিখ", "date"], ["title", "সিদ্ধান্ত"], ["body", "বিস্তারিত", "area"]], "যোগ করুন") : "") + "</main>";
  },
  members() {
    return head("সদস্য") + "<main>" + members().map(m => `<div class="card"><b>${esc(m.name)}</b>\n<span class="small">${esc(m.phone)}</span>`
      + (owner ? `\n<button class="alt" data-code="${m.id}">নতুন কোড</button> <button class="del" data-remove="${m.id}">বের করুন</button>` : "") + "</div>").join("")
      + (owner ? "<h2>নতুন সদস্য</h2>" + form("member", [["name", "নাম"], ["phone", "মোবাইল নম্বর", "tel"]], "যোগ করে কোড নিন")
        + "<h2>সঞ্চয়ের পরিমাণ</h2>" + form("rate", [["from", "কোন মাস থেকে", "month"], ["amount", "মাসিক টাকা", "number"]], "সংরক্ষণ")
        + form("yearly", [["title", "এককালীন সঞ্চয়ের নাম (যেমন ঈদ ২০২৭)"], ["amount", "টাকা", "number"]], "যোগ করুন")
        + "<h2>সংগঠনের নাম</h2>" + form("org", [["name", "নাম", "text", S.name]], "বদলান") : "") + "</main>";
  }
};

function render() {
  if (!me) return;
  const [p, id] = location.hash.slice(1).split("/");
  const page = Object.hasOwn(pages, p) ? p : "home";
  const nav = [["home", "হোম"], ["savings", "সঞ্চয়"], ["business", "ব্যবসা"], ["members", "সদস্য"], ["rules", "নিয়ম"]];
  // ওনার কিছু লিখতে থাকলে পেজ নতুন করে আঁকা হবে না
  if (document.activeElement?.matches("input,textarea")) return;
  $app.innerHTML = pages[page](id) + `<nav>${nav.map(([h, t]) => `<a href="#${h}" class="${h === page ? "on" : ""}">${t}</a>`).join("")}</nav>`;
}
window.addEventListener("hashchange", () => { document.activeElement?.blur(); render(); scrollTo(0, 0); });

/* ---------- লগইন ও কোড ---------- */
const phoneMail = (phone, v) => `${phone}.${v}@member.singura.app`;
function loginScreen(msg = "") {
  $app.innerHTML = `<header><h1>${esc(DEFAULTS.name)}</h1></header><main>${msg ? `<div class="card r">${esc(msg)}</div>` : ""}
    <form class="card" data-act="login"><label>মোবাইল নম্বর (ওনার হলে ইমেইল)<input name="user" required></label>
    <label>কোড বা পাসওয়ার্ড<input name="pass" type="password" required></label><button>প্রবেশ করুন</button></form>
    <button class="alt" data-do="reset">ওনার: পাসওয়ার্ড ভুলে গেছি</button></main>`;
}
// ওনার লগইন থাকা অবস্থায় আলাদা সংযোগ দিয়ে সদস্যের অ্যাকাউন্ট তৈরি
async function issueCode(memberId, phone, oldUid) {
  const snap = await getDoc(doc(db, "logins", phone)), v = (snap.data()?.v || 0) + 1;
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, "0");
  const temp = initializeApp(firebaseConfig, "temp" + Date.now());
  try {
    const { user } = await createUserWithEmailAndPassword(getAuth(temp), phoneMail(phone, v), code);
    if (oldUid) await deleteDoc(doc(db, "access", oldUid));
    await setDoc(doc(db, "access", user.uid), { memberId });
    await updateDoc(doc(db, "members", memberId), { uid: user.uid });
    await setDoc(doc(db, "logins", phone), { v });
    prompt(`${phone} নম্বরের কোড। সদস্যকে জানান (আর দেখানো হবে না):`, code);
  } finally { await deleteApp(temp); }
}

document.addEventListener("submit", async e => {
  e.preventDefault();
  const act = e.target.dataset.act, f = Object.fromEntries(new FormData(e.target)), at = Date.now();
  const btn = e.target.querySelector("button"); btn.disabled = true;
  try {
    if (act === "login") {
      let user = en(f.user);
      if (!user.includes("@")) { const s = await getDoc(doc(db, "logins", user)); user = phoneMail(user, s.data()?.v || 1); }
      await signInWithEmailAndPassword(auth, user, en(f.pass)); return;
    }
    if (act === "first") {
      await updatePassword(auth.currentUser, en(f.pass));
      await updateDoc(doc(db, "access", auth.currentUser.uid), { changed: true });
      document.activeElement?.blur(); start(); return;
    }
    if (act === "member") {
      const phone = en(f.phone);
      if (!/^01\d{9}$/.test(phone)) throw new Error("১১ সংখ্যার সঠিক মোবাইল নম্বর দিন");
      if (members().some(m => m.phone === phone)) throw new Error("এই নম্বর আগেই যোগ করা আছে");
      const r = await addDoc(collection(db, "members"), { name: f.name, phone, active: true, at });
      await issueCode(r.id, phone);
    }
    if (act === "notice") await addDoc(collection(db, "notices"), { ...f, date: today(), at });
    if (act === "rule") await addDoc(collection(db, "rules"), { ...f, at });
    if (act === "decision") await addDoc(collection(db, "decisions"), { ...f, at });
    if (act === "expense") {
      if (+f.amount <= 0) throw new Error("টাকার পরিমাণ ঠিক করে দিন");
      const date = new Date(f.day + "T12:00").toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" });
      await addDoc(collection(db, "tx"), { title: f.title, amount: -f.amount, date, at }); await log(`খরচ: ${f.title}, ${tk(+f.amount)}`);
    }
    if (act === "tx") { if (+f.amount <= 0) throw new Error("টাকার পরিমাণ ঠিক করে দিন"); await addDoc(collection(db, "tx"), { title: f.title, amount: +f.amount, date: today(), at }); await log(`লেনদেন: ${f.title}, ${tk(+f.amount)}`); }
    if (act === "biz") { if (+f.count < 1 || +f.amount <= 0) throw new Error("টাকা ও কিস্তির সংখ্যা ঠিক করে দিন");
      await addDoc(collection(db, "business"), { name: f.name, amount: +f.amount, profit: +f.profit, count: Math.floor(+f.count), start: f.start, paid: 0, at });
      await log(`নতুন বিনিয়োগ: ${f.name}, ${tk(+f.amount)}`); }
    if (act === "rate") { const rates = [...S.rates.filter(r => r.from !== f.from), { from: f.from, amount: +f.amount }].sort((a, b) => a.from.localeCompare(b.from));
      await setDoc(doc(db, "settings", "main"), { ...S, rates }); await log(`${f.from} থেকে মাসিক সঞ্চয় ${tk(+f.amount)}`); }
    if (act === "yearly") {
      if (+f.amount <= 0) throw new Error("টাকার পরিমাণ ঠিক করে দিন");
      await setDoc(doc(db, "settings", "main"), { ...S, yearly: [...S.yearly, { id: "y" + at, title: f.title, amount: +f.amount }] });
      await log(`এককালীন সঞ্চয়: ${f.title}, ${tk(+f.amount)}`);
    }
    if (act === "futurepay") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(f.month)) throw new Error("সঠিক মাস নির্বাচন করুন");
      const amount = rate(f.month);
      if (amount <= 0) throw new Error("এই মাসের জন্য মাসিক সঞ্চয়ের হার নির্ধারিত নেই। আগে সঞ্চয়ের পরিমাণ নির্ধারণ করুন।");
      const payment = D.payments?.[location.hash.slice(1).split("/")[1]] || {};
      if (f.month in payment) throw new Error("এই মাসের টাকা আগে থেকেই জমা দেখানো হয়েছে");
      const memberId = location.hash.slice(1).split("/")[1];
      await setDoc(doc(db, "payments", memberId), { [f.month]: amount }, { merge: true });
      await log(`${D.members[memberId].name}: ${f.month} মাসের আগাম জমা ${tk(amount)}`);
    }
    if (act === "org") await setDoc(doc(db, "settings", "main"), { ...S, name: f.name });
    document.activeElement?.blur(); render();
  } catch (err) {
    if (act === "login") loginScreen("নম্বর বা কোড মিলছে না, অথবা ইন্টারনেট নেই।");
    else alert("হয়নি: " + err.message);
  } finally { btn.disabled = false; }
});

document.addEventListener("click", async e => {
  const el = e.target.closest("button"); if (!el) return;
  const d = el.dataset;
  try {
    if (d.do === "logout") await signOut(auth);
    if (d.do === "password") { const p = prompt("নতুন পাসওয়ার্ড (অন্তত ৬ অক্ষর)"); if (p) { await updatePassword(auth.currentUser, en(p)); alert("বদলানো হয়েছে"); } }
    if (d.do === "reset") { const m = prompt("আপনার ওনার ইমেইল"); if (m) { await sendPasswordResetEmail(auth, m); alert("ইমেইল দেখুন"); } }
    if (d.pay) {
      const [id, k] = d.pay.split("|"), item = dues().find(x => x.k === k), has = k in account(id).p;
      const text = `${D.members[id].name}: ${item.title} ${item.year} ${has ? "জমা থেকে বাকি" : "বাকি থেকে জমা"} করা হলো`;
      if (!confirm(text + "?")) return;
      await setDoc(doc(db, "payments", id), { [k]: has ? deleteField() : item.amount }, { merge: true }); await log(text);
    }
    if (d.yearEdit) {
      const item = S.yearly.find(y => y.id === d.yearEdit);
      if (!item) throw new Error("এককালীন সঞ্চয়ের তথ্য পাওয়া যায়নি");
      const title = prompt("এককালীন সঞ্চয়ের নাম", item.title);
      if (title === null) return;
      const rawAmount = prompt("টাকার পরিমাণ", String(item.amount));
      if (rawAmount === null) return;
      const amount = Number(en(rawAmount));
      if (!title.trim() || !Number.isFinite(amount) || amount <= 0) throw new Error("নাম ও টাকার পরিমাণ সঠিকভাবে দিন");
      const yearly = S.yearly.map(y => y.id === item.id ? { ...y, title: title.trim(), amount } : y);
      await setDoc(doc(db, "settings", "main"), { ...S, yearly });
      // যেসব সদস্যের এই এককালীন টাকা জমা দেখানো আছে, তাদের জমার অঙ্কও সংশোধন করা হয়।
      for (const memberId of Object.keys(D.payments || {})) {
        if (item.id in D.payments[memberId]) {
          await setDoc(doc(db, "payments", memberId), { [item.id]: amount }, { merge: true });
        }
      }
      await log(`এককালীন সঞ্চয় সংশোধন: ${title.trim()}, ${tk(amount)}`);
    }
    if (d.inst) {
      const [id, step] = d.inst.split("|"), b = D.business[id], paid = b.paid + +step;
      if (paid < 0 || paid > b.count || !confirm("নিশ্চিত?")) return;
      await updateDoc(doc(db, "business", id), { paid }); await log(`${b.name}: ${bn(paid)}টি কিস্তি জমা দেখানো হলো`);
    }
    if (d.del && confirm("মুছে ফেলবেন?")) { const [c, id] = d.del.split("/"), x = D[c][id]; await deleteDoc(doc(db, c, id)); await log(`মুছে ফেলা হলো: ${x.title || x.name}`); }
    if (d.code) { const m = D.members[d.code]; if (confirm("আগের কোড/পাসওয়ার্ড বাতিল হবে। নতুন কোড দেবেন?")) await issueCode(d.code, m.phone, m.uid); }
    if (d.remove) { const m = D.members[d.remove]; if (confirm(m.name + " কে বের করবেন? তার জমার হিসাব থেকে যাবে।")) {
      if (m.uid) await deleteDoc(doc(db, "access", m.uid)); await updateDoc(doc(db, "members", d.remove), { active: false }); } }
  } catch (err) { alert("হয়নি: " + err.message); }
});

onAuthStateChanged(auth, async user => {
  unsubs.forEach(u => u()); unsubs = []; D = {}; S = DEFAULTS; me = user; owner = user?.uid === OWNER_UID;
  if (!user) return loginScreen();
  if (!owner) {
    const a = await getDoc(doc(db, "access", user.uid)).catch(() => null);
    if (!a?.exists()) { await signOut(auth); return loginScreen("আপনার প্রবেশ বন্ধ আছে।"); }
    // প্রথমবার: নিজের পাসওয়ার্ড বানালে কোডটি বাতিল হয়ে যায়
    if (!a.data().changed) { me = null; $app.innerHTML = `<header><h1>নিজের পাসওয়ার্ড দিন</h1></header><main>
      <form class="card" data-act="first"><label>নতুন পাসওয়ার্ড (অন্তত ৬ অক্ষর)<input name="pass" type="password" minlength="6" required></label><button>সংরক্ষণ করুন</button></form></main>`; return; }
  }
  start();
});
function start() {
  me = auth.currentUser;
  const fail = () => { if (!owner) signOut(auth); };
  unsubs.push(onSnapshot(doc(db, "settings", "main"), s => { S = { ...DEFAULTS, ...s.data() }; render(); }, fail));
  for (const c of ["members", "payments", "business", "tx", "notices", "rules", "decisions", "logs"])
    unsubs.push(onSnapshot(collection(db, c), s => { D[c] = Object.fromEntries(s.docs.map(x => [x.id, x.data()])); render(); }, fail));
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
