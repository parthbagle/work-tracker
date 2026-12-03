/* Daily Work Tracker - front end. Talks to Supabase; all access rules live in the database (supabase.sql). */
(() => {
const C = window.TRACKER_CONFIG || {};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ymd = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const today = () => ymd(new Date());
const shift = (s, n) => { const d = parse(s); d.setDate(d.getDate()+n); return ymd(d); };
const nice = s => parse(s).toLocaleDateString(undefined, {weekday:'short', day:'numeric', month:'short', year:'numeric'});
const when = t => t ? new Date(t).toLocaleString(undefined, {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '';
const STATUS = {done:'Done', progress:'In progress', blocked:'Blocked'};
const ROLES = {pending:'Waiting for approval', employee:'Employee', manager:'Manager', admin:'Admin', disabled:'Disabled', deleted:'Deleted user'};
const show = (el, on) => { el.hidden = !on; };
const fail = (el, error, fallback) => { el.textContent = (error && error.message) ? error.message : fallback; el.classList.add('err'); };
const ok = (el, text) => { el.textContent = text; el.classList.remove('err'); };

if (C.COMPANY_NAME) $('lede').textContent = C.COMPANY_NAME + ': post what you did today. Managers and admins read every entry and can ask questions on it.';
const DEFAULT_LEDE = $('lede').textContent;

// accept a URL pasted with extra bits such as a trailing slash or /rest/v1
if (C.SUPABASE_URL) C.SUPABASE_URL = C.SUPABASE_URL.trim().replace(/\/(rest|auth)\/v1.*$/, '').replace(/\/+$/, '');
if (C.SUPABASE_ANON_KEY) C.SUPABASE_ANON_KEY = C.SUPABASE_ANON_KEY.trim();
if (!window.supabase || !C.SUPABASE_URL || C.SUPABASE_URL.includes('YOUR-PROJECT')) {
  show($('waitView'), true);
  $('waitMsg').textContent = !window.supabase
    ? 'Could not load the Supabase library. Check your internet connection and reload.'
    : 'Setup needed: put your Supabase project URL and anon key into config.js (see README.md).';
  return;
}
// read the address before Supabase tidies it: a password-reset link lands here with #...type=recovery
const linkInfo = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
let recovering = linkInfo.get('type') === 'recovery';
const linkError = linkInfo.get('error_code') || linkInfo.get('error');
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

let me = null, profiles = {}, people = [], channel = null, bootedFor = null, mode = 'signin', current = '', boardFor = '', personFor = '';
const N = id => esc((profiles[id]?.full_name || String(profiles[id]?.email || '').split('@')[0] || 'Teammate') + (profiles[id]?.role === 'deleted' ? ' (deleted user)' : ''));
const isMgr = () => me && (me.role === 'manager' || me.role === 'admin');   // admin = same powers as manager
const isRev = () => isMgr();

/* ================= sign in / sign up (email + password) =================
   New accounts use a real email, so "Forgot password?" can email a reset link.
   Older accounts were made with a name only: Supabase knows them by an internal
   login id such as "ravi.kumar@worklog.internal", so typing that name still works. */
const DOMAIN = (C.LOGIN_DOMAIN || 'worklog.internal').toLowerCase();
const loginId = name => {
  const slug = name.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s._-]/g, '').replace(/[\s_]+/g, '.').replace(/\.{2,}/g, '.').replace(/^[.-]+|[.-]+$/g, '');
  return slug ? slug + '@' + DOMAIN : '';
};
const isInternal = email => String(email || '').toLowerCase().endsWith('@' + DOMAIN);
const loginName = email => isInternal(email) ? String(email).split('@')[0] : String(email || '');   // what the person types to sign in
const looksLikeEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const SITE = location.origin + location.pathname;   // where email links bring people back to
const nicer = (err, fallback) => {
  const m = (err && err.message) || '';
  if (/failed to fetch|networkerror|load failed|fetch failed/i.test(m)) return 'Can’t reach the database. Check SUPABASE_URL in config.js, check the Supabase project is running (not paused), and check your internet connection.';
  if (/invalid api key|no api key/i.test(m)) return 'Setup issue: SUPABASE_ANON_KEY in config.js is wrong. Copy the anon public key again from Supabase.';
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/already registered|already exists/i.test(m)) return 'An account with that email already exists. Sign in, or use "Forgot password?".';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we emailed you when you signed up.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many emails were sent just now. Wait a few minutes and try again.';
  if (/error sending|smtp|sending.*email/i.test(m)) return 'The email could not be sent. The Supabase email settings (SMTP) need fixing: see README.';
  if (/invalid.*email|email.*invalid/i.test(m)) return 'That email address doesn’t look right.';
  return m || fallback;
};
function setMode(m) {
  mode = m;
  const t = {signin:['Sign in','Sign in'], signup:['Create an account','Create account'], forgot:['Reset your password','Email me a reset link'], newpass:[recovering ? 'Choose a new password' : 'Change your password','Save new password']}[m];
  $('aTitle').textContent = t[0]; $('aGo').textContent = t[1]; ok($('aMsg'), '');
  $('aPass').value = ''; $('aPass2').value = '';
  show($('aNameRow'), m === 'signup');
  show($('aEmailRow'), m !== 'newpass');
  show($('aPassRow'), m !== 'forgot');
  show($('aPass2Row'), m === 'signup' || m === 'newpass');
  $('aEmailLabel').textContent = m === 'signin' ? 'Email (or name, for older accounts)' : 'Email';
  $('aEmail').placeholder = m === 'signin' ? '' : 'you@company.com';
  $('aPass').autocomplete = m === 'signin' ? 'current-password' : 'new-password';
  show($('aHint'), m === 'signin');
  show($('aToSignup'), m === 'signin'); show($('aToForgot'), m === 'signin'); show($('aToSignin'), m !== 'signin');
  $('aToSignin').textContent = m === 'newpass' ? 'Cancel' : 'Back to sign in';
}
setMode('signin');
$('aToSignup').onclick = () => setMode('signup');
$('aToForgot').onclick = () => { const v = $('aEmail').value; setMode('forgot'); $('aEmail').value = looksLikeEmail(v.trim()) ? v.trim() : ''; $('aEmail').focus(); };
$('aToSignin').onclick = () => {
  if (mode === 'newpass' && recovering) { recovering = false; start(); return; }   // keep the old password, just go in
  if (mode === 'newpass' && me) backToApp(); else setMode('signin');
};
$('aForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('aName').value.trim().replace(/\s+/g, ' '), typed = $('aEmail').value.trim(), password = $('aPass').value;
  // signing in: an email, or the name of an older name-only account
  const email = mode === 'signin' && !typed.includes('@') ? loginId(typed) : typed.toLowerCase();
  if (mode === 'signup' && !name) { fail($('aMsg'), null, 'Enter your full name.'); return; }
  if (mode === 'signin' && !email) { fail($('aMsg'), null, 'Enter your email.'); return; }
  if ((mode === 'signup' || mode === 'forgot') && !looksLikeEmail(email)) { fail($('aMsg'), null, 'Enter a valid email address, e.g. ravi@company.com.'); return; }
  if (mode === 'signup' && isInternal(email)) { fail($('aMsg'), null, 'Use your own email address.'); return; }
  if (mode !== 'forgot' && password.length < 8) { fail($('aMsg'), null, 'Password must be at least 8 characters.'); return; }
  if ((mode === 'signup' || mode === 'newpass') && password !== $('aPass2').value) { fail($('aMsg'), null, 'The two passwords don’t match.'); return; }
  $('aGo').disabled = true; ok($('aMsg'), 'Please wait…');
  let r;
  if (mode === 'signin') r = await sb.auth.signInWithPassword({email, password});
  if (mode === 'signup') r = await sb.auth.signUp({email, password, options:{data:{full_name: name}, emailRedirectTo: SITE}});
  if (mode === 'forgot') r = await sb.auth.resetPasswordForEmail(email, {redirectTo: SITE});
  if (mode === 'newpass') r = await sb.auth.updateUser({password});
  $('aGo').disabled = false;
  if (r.error) { fail($('aMsg'), null, nicer(r.error, 'Something went wrong.')); return; }
  if (mode === 'signup' && !r.data.session) ok($('aMsg'), 'Almost done: we emailed a link to ' + email + '. Open it to confirm your email, then sign in here. (Check spam too.)');
  else if (mode === 'forgot') ok($('aMsg'), 'If an account uses ' + email + ', a reset link is on its way. Open it on this device to choose a new password. (Check spam too; the link works once.)');
  else if (mode === 'newpass' && recovering) { recovering = false; history.replaceState(null, '', SITE); await start(); alertMsg('New password saved. You’re signed in.'); }
  else if (mode === 'newpass') { backToApp(); alertMsg('Password changed.'); }
};
function backToApp() { show($('authView'), false); show($('appView'), true); show($('tabs'), true); }
function alertMsg(text) { $('lede').textContent = text; setTimeout(() => { $('lede').textContent = isRev() ? 'Review the team’s daily updates and follow up with questions.' : 'Post what you did today. Managers and admins read every entry and can ask questions on it.'; }, 4000); }
function showAuth() {
  me = null; bootedFor = null;
  [ 'appView', 'waitView', 'linkView' ].forEach(v => show($(v), false)); clearInterval(linkTimer); show($('tabs'), false); show($('authView'), true);
  $('who').innerHTML = '';
  if (channel) { sb.removeChannel(channel); channel = null; }
}
sb.auth.onAuthStateChange((event, session) => {
  // never await Supabase calls inside this callback; defer them
  setTimeout(() => {
    // opened a reset link from the email: ask for the new password before anything else
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    if (recovering && session) { if (mode !== 'newpass') { showAuth(); setMode('newpass'); } return; }
    // a sign-out wipes everything the previous person's screen had loaded
    if (event === 'SIGNED_OUT') { location.reload(); return; }
    if (session) start(); else { showAuth(); if (mode === 'newpass') setMode('signin'); }
  }, 0);
});
// a reset or confirmation link that has expired or was already used
if (linkError) setTimeout(() => {
  history.replaceState(null, '', SITE); recovering = false;
  showAuth(); setMode(/expired|invalid|denied/i.test(linkError) || linkInfo.get('type') === 'recovery' ? 'forgot' : 'signin');
  fail($('aMsg'), null, 'That email link has expired or was already used. ' + (mode === 'forgot' ? 'Enter your email to get a new one.' : 'Please sign in.'));
}, 50);

/* ================= link your email (older name-only accounts) =================
   Supabase emails a link to the new address; the change only happens once it is clicked.
   Needs, in Supabase: Confirm email ON, Secure email change OFF, and a custom SMTP sender (see README). */
let linkTimer = null;
function linkGate(user) {
  show($('linkView'), true); show($('chpw'), false);
  const sent = to => {
    show($('lForm'), !to); show($('lSent'), !!to); $('lTo').textContent = to || '';
    clearInterval(linkTimer);
    if (to) linkTimer = setInterval(() => checkLinked(false), 6000);   // continue by itself once verified
  };
  sent(user.new_email || '');
  $('lForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('lEmail').value.trim().toLowerCase();
    if (!looksLikeEmail(email) || isInternal(email)) { fail($('lMsg'), null, 'Enter your real email address, e.g. ravi@company.com.'); return; }
    $('lGo').disabled = true; ok($('lMsg'), 'Sending…');
    const r = await sb.auth.updateUser({email}, {emailRedirectTo: SITE});
    $('lGo').disabled = false;
    if (r.error) {
      const m = r.error.message || '';
      fail($('lMsg'), null, /already|registered|exists/i.test(m) ? 'That email is already used by another account.'
        // Supabase refuses to email the old internal login id: "Secure email change" is still on
        : /worklog\.internal|invalid/i.test(m) ? 'Supabase couldn’t send the link. In Supabase, open Authentication → Sign In / Providers → Email, turn “Secure email change” OFF, Save, then try again. (Supabase said: ' + m + ')'
        : nicer(r.error, 'Could not send the link.') + ' (Supabase said: ' + m + ')');
      return;
    }
    if (r.data.user && !isInternal(r.data.user.email)) { checkLinked(true); return; }   // Supabase applied it straight away
    ok($('lMsg'), ''); sent(email);
  };
  $('lCheck').onclick = () => checkLinked(true);
  $('lResend').onclick = async () => {
    ok($('lMsg'), 'Sending…');
    const r = await sb.auth.resend({type: 'email_change', email: $('lTo').textContent, options: {emailRedirectTo: SITE}});
    if (r.error) fail($('lMsg'), null, nicer(r.error, 'Could not send the link.')); else ok($('lMsg'), 'Sent again. Check your inbox and spam.');
  };
  $('lOther').onclick = () => { clearInterval(linkTimer); show($('lForm'), true); show($('lSent'), false); ok($('lMsg'), ''); $('lEmail').focus(); };
}
async function checkLinked(say) {
  const { data: { user } } = await sb.auth.getUser();
  if (user && !isInternal(user.email)) {
    clearInterval(linkTimer); show($('linkView'), false);
    await sb.auth.refreshSession();
    bootedFor = null; await start();
    alertMsg('Email linked: from now on, sign in with ' + user.email + '.');
  } else if (say) fail($('lMsg'), null, 'Not verified yet. Open the link in the email we sent (check spam), then try again.');
}

/* ================= start-up after sign in ================= */
async function start() {
  if (recovering) return;   // finish choosing a new password first
  const { data: { user } } = await sb.auth.getUser();
  if (!user) { showAuth(); return; }
  if (bootedFor === user.id) return;
  if (bootedFor) { location.reload(); return; }   // a different person signed in on this page
  bootedFor = user.id;
  // start from a clean screen
  show($('appView'), false); show($('tabs'), false); show($('waitView'), false);
  $('tabs').innerHTML = ''; $('lede').textContent = DEFAULT_LEDE;
  let r = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!r.data) { await new Promise(res => setTimeout(res, 1200)); r = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle(); }
  me = r.data;
  show($('authView'), false);
  $('who').innerHTML = `<span></span><span class="pill"></span><button class="linkbtn" id="chpw">Change password</button><button class="linkbtn" id="out">Sign out</button>`;
  $('who').children[0].textContent = me?.full_name || loginName(user.email);
  $('who').children[1].textContent = ROLES[me?.role] || 'Unknown';
  $('out').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $('chpw').onclick = () => { show($('appView'), false); show($('tabs'), false); show($('waitView'), false); show($('authView'), true); setMode('newpass'); };
  // older name-only accounts: link and verify a real email before anything else
  if (C.REQUIRE_EMAIL_LINK && isInternal(user.email)) { linkGate(user); return; }
  if (!me ||!['employee','manager','admin'].includes(me.role)) {
    show($('waitView'), true);
    $('waitMsg').textContent = !me ? 'Your profile could not be loaded' + (r.error ? ' (' + r.error.message + ')' : '') + '. Reload the page; if it keeps happening, ask your manager.'
      : me.role === 'pending' ? 'Your account is waiting for a manager to approve it. Reload this page once they have.'
      : 'Your access to the tracker has been removed. Your past logs are still kept.';
    return;
  }
  show($('waitView'), false); show($('appView'), true); show($('tabs'), true);
  await loadProfiles();
  const list = [];
  if (isRev()) list.push(['board','Team board'], ['person','By person'], ['open','Open questions']);
  if (isMgr()) list.push(['team','Team & access']);
  // managers and admins only oversee; they don't post updates of their own
  if (me.role === 'employee') list.push(['mine','My update'], ['myhist','My history'], ['myq','Questions for me']);
  if (isRev()) $('lede').textContent = 'Review the team’s daily updates and follow up with questions.';
  tabs(list);
  if (me.role === 'employee') setupMine();
  if (isRev()) setupReviewer();
  live();
  badge();
}

async function loadProfiles() {
  const { data } = await sb.from('profiles').select('*').order('full_name');
  profiles = {}; (data || []).forEach(p => profiles[p.id] = p);
  // people expected to post daily: employees only (managers and admins oversee, so they aren't listed as missing)
  people = (data || []).filter(p => p.role === 'employee').map(p => p.id);
  const cur = $('pSel').value;
  // managers, removed and deleted users stay selectable at the end, so their old updates can still be read
  const gone = (data || []).filter(p => ['manager','disabled','deleted'].includes(p.role)).map(p => p.id);
  $('pSel').innerHTML = [...people, ...gone].map(p => `<option value="${esc(p)}">${N(p)}${p === me.id ? ' (you)' : ''}${profiles[p].role === 'disabled' ? ' (no access)' : ''}</option>`).join('');
  if (cur && profiles[cur]) $('pSel').value = cur;
}

/* ================= tabs ================= */
function tabs(list) {
  $('tabs').innerHTML = list.map(([id, l]) => `<button role="tab" data-v="${id}" aria-selected="false">${l}${id === 'myq' ? '<span class="badge" id="qBadge" hidden></span>' : ''}</button>`).join('');
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); };
  const want = location.hash.slice(1);
  go(list.some(t => t[0] === want) ? want : list[0][0]);
}
function go(v) {
  current = v;
  for (const b of $('tabs').children) b.setAttribute('aria-selected', b.dataset.v === v);
  for (const s of document.querySelectorAll('.view')) s.classList.toggle('on', s.id === 'v-' + v);
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
  refresh();
}
const VIEWS = { board: boardLoad, person: personLoad, open: openLoad, team: teamLoad, myhist: myHistLoad, myq: myQLoad };
function refresh() { const f = VIEWS[current]; if (f) f(); badge(); }

/* ================= shared rendering ================= */
const taskList = tasks => `<ul>${tasks.map(t => `<li><span class="t">${esc(t.text)}</span><span class="st ${esc(t.status)}">${esc(STATUS[t.status] || t.status)}</span>${t.hours ? `<span class="h">${esc(t.hours)} h</span>` : ''}</li>`).join('') || '<li><span class="t" style="color:var(--mute)">No tasks listed</span></li>'}</ul>`;
function entryHTML(u, qs, revs, opts = {}) {
  const tasks = (u.tasks || []).filter(t => t.text);
  const hrs = tasks.reduce((a, t) => a + (+t.hours || 0), 0);
  const late = ymd(new Date(u.created_at)) > u.work_date;
  return `<h3>${opts.title || esc(nice(u.work_date))} <small>${hrs ? hrs + ' h' : ''}</small></h3>
  <div class="stamp">Posted ${esc(when(u.created_at))}${late ? ' <span class="late">late</span>' : ''}${revs.length ? ` · edited ${revs.length}× · last ${esc(when(u.updated_at))}` : ''}</div>
  ${taskList(tasks)}
  ${u.blockers ? `<p class="note"><b>Blockers:</b> ${esc(u.blockers)}</p>` : ''}
  ${u.plan ? `<p class="note"><b>Tomorrow:</b> ${esc(u.plan)}</p>` : ''}
  ${revs.length ? `<details class="revs"><summary>Earlier versions (${revs.length})</summary>${revs.map(r => `<div class="rev"><div class="stamp">Saved ${esc(when(r.saved_at))}, replaced ${esc(when(r.replaced_at))}</div>${taskList((r.tasks || []).filter(t => t.text))}${r.blockers ? `<p class="note"><b>Blockers:</b> ${esc(r.blockers)}</p>` : ''}${r.plan ? `<p class="note"><b>Tomorrow:</b> ${esc(r.plan)}</p>` : ''}</div>`).join('')}</details>` : ''}
  ${qs.map(q => qHTML(q, opts.reply)).join('')}  ${opts.ask ? `<div class="ask"><label for="ask-${u.id}" style="margin-top:12px">Ask a question</label><textarea id="ask-${u.id}" data-upd="${u.id}" data-emp="${esc(u.user_id)}" data-date="${esc(u.work_date)}"></textarea><button class="btn ghost" data-ask style="margin-top:8px">Send question</button></div>` : ''}`;
}
function qHTML(q, reply) {
  // the person the question is about can always answer it, whichever view they're in
  reply = reply || (me && q.employee_id === me.id);
  return `<div class="q ${q.answer ? '' : 'open'}"><div class="meta">${N(q.asked_by)} asked · ${esc(when(q.asked_at))}</div><div>${esc(q.question)}</div>
  ${q.answer ? `<div class="a"><b>Reply:</b> ${esc(q.answer)} <span class="meta">· ${esc(when(q.answered_at))}</span></div>`
   : reply ? `<textarea id="reply-${q.id}" placeholder="Your reply" style="margin-top:8px;min-height:60px"></textarea><button class="btn" data-reply="${q.id}" style="margin-top:8px">Send reply</button>`
   : '<div class="meta">Waiting for a reply</div>'}</div>`;
}
/* re-render without losing what someone is typing */
function paintKeep(el, html) {
  const kept = {}, focus = document.activeElement?.id;
  for (const t of el.querySelectorAll('textarea')) if (t.value) kept[t.id] = t.value;
  el.innerHTML = html;
  for (const t of el.querySelectorAll('textarea')) if (kept[t.id]) t.value = kept[t.id];
  if (focus && $(focus) && el.contains($(focus))) $(focus).focus();
}
async function revisionsFor(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from('update_revisions').select('*').in('update_id', ids).order('replaced_at', {ascending:false});
  const m = {}; (data || []).forEach(r => (m[r.update_id] = m[r.update_id] || []).push(r)); return m;
}

/* ================= employee: my update ================= */
function taskRow(t = {}) {
  t = {text:'', status:'done', hours:'', ...t};
  const r = document.createElement('div'); r.className = 'task';
  r.innerHTML = `<input class="tt" placeholder="What did you work on?" aria-label="Task" value="${esc(t.text)}">
  <select class="ts" aria-label="Status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === t.status ? ' selected' : ''}>${v}</option>`).join('')}</select>
  <input class="th hrs" type="number" min="0" max="24" step="0.5" placeholder="Hours" aria-label="Hours" value="${esc(t.hours)}">
  <button type="button" class="x" aria-label="Remove task">×</button>`;
  r.querySelector('.x').onclick = () => { r.remove(); if (!$('fTasks').children.length) taskRow(); draft(); };
  $('fTasks').append(r);
}
const formData = () => ({
  work_date: $('fDate').value,
  tasks: [...$('fTasks').children].map(r => ({text: r.querySelector('.tt').value.trim(), status: r.querySelector('.ts').value, hours: r.querySelector('.th').value ? +r.querySelector('.th').value : ''})).filter(t => t.text),
  blockers: $('fBlock').value.trim(), plan: $('fPlan').value.trim()});
function fill(d) {
  $('fTasks').innerHTML = ''; (d?.tasks?.length ? d.tasks : [{}]).forEach(t => taskRow(t));
  $('fBlock').value = d?.blockers || ''; $('fPlan').value = d?.plan || '';
}
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const draftKey = () => 'dwt-draft-' + me.id + '-' + $('fDate').value;
function draft() { store.set(draftKey(), formData()); }
let savedDay = null;
async function loadDay() {
  ok($('fMsg'), 'Loading…');
  const { data, error } = await sb.from('updates').select('*').eq('user_id', me.id).eq('work_date', $('fDate').value).maybeSingle();
  if (error) { fail($('fMsg'), error, 'Could not load this day.'); return; }
  savedDay = data; const dr = store.get(draftKey());
  fill(dr || data);
  ok($('fMsg'), dr ? 'Unsaved draft restored.' : data ? 'Saved ' + when(data.updated_at) + '. Edit and save again to change it.' : '');
}
async function save(e) {
  e.preventDefault(); const d = formData();
  if (!d.tasks.length) { fail($('fMsg'), null, 'Add at least one task.'); return; }
  if (d.work_date > today()) { fail($('fMsg'), null, "You can't post for a future date."); return; }
  if (savedDay && JSON.stringify([savedDay.tasks, savedDay.blockers, savedDay.plan]) === JSON.stringify([d.tasks, d.blockers, d.plan])) { ok($('fMsg'), 'No changes to save.'); store.del(draftKey()); return; }
  $('fSave').disabled = true; ok($('fMsg'), 'Saving…');
  const { data, error } = await sb.from('updates').upsert({user_id: me.id, ...d}, {onConflict: 'user_id,work_date'}).select().single();
  $('fSave').disabled = false;
  if (error) { fail($('fMsg'), error, 'Could not save. Check your connection and try again.'); return; }
  savedDay = data; store.del(draftKey());
  ok($('fMsg'), 'Saved at ' + when(data.updated_at) + '.');
}
function setupMine() {
  $('fDate').value = today(); $('fDate').max = today();
  $('fDate').onchange = loadDay; $('fAdd').onclick = () => taskRow();
  $('f').oninput = draft; $('f').onsubmit = save;
  $('mFrom').value = shift(today(), -29); $('mTo').value = today();
  $('mGo').onclick = () => exportCSV(true, $('mFrom').value, $('mTo').value, $('mMsg'));
  loadDay();
}
async function myHistLoad() {
  const [u, q] = await Promise.all([
    sb.from('updates').select('*').eq('user_id', me.id).order('work_date', {ascending:false}).limit(60),
    sb.from('questions').select('*').eq('employee_id', me.id)]);
  const days = u.data || [], qs = q.data || [], revs = await revisionsFor(days.map(d => d.id));
  paintKeep($('mList'), days.length ? days.map(d => `<div class="card">${entryHTML(d, qs.filter(x => x.update_id === d.id), revs[d.id] || [], {reply:true})}</div>`).join('') : '<div class="empty">No updates yet. Your saved updates appear here.</div>');
}
async function myQLoad() {
  const { data } = await sb.from('questions').select('*').eq('employee_id', me.id).is('answer', null).order('asked_at');
  const open = data || [];
  paintKeep($('qList'), open.length ? open.map(q => `<div class="card" style="margin-bottom:12px"><h3>${esc(nice(q.work_date))}</h3>${qHTML(q, true)}</div>`).join('') : '<div class="empty">No open questions.</div>');
}
async function badge() {
  if (!me) return;
  const { count } = await sb.from('questions').select('id', {count:'exact', head:true}).eq('employee_id', me.id).is('answer', null);
  const b = $('qBadge'); if (b) { b.hidden = !count; b.textContent = count || ''; }
}

/* ================= reviewer ================= */
async function boardLoad() {
  const date = $('bDate').value;
  if (boardFor !== date) { $('bCards').innerHTML = '<div class="empty">Loading…</div>'; boardFor = date; }
  const [u, q] = await Promise.all([sb.from('updates').select('*').eq('work_date', date), sb.from('questions').select('*').eq('work_date', date)]);
  if ($('bDate').value !== date) return;
  if (u.error) { $('bCards').innerHTML = `<div class="empty">${esc(u.error.message)}</div>`; return; }
  const ups = u.data || [], qs = q.data || [], revs = await revisionsFor(ups.map(x => x.id));
  const byUser = {}; ups.forEach(x => byUser[x.user_id] = x);
  const ids = [...new Set([...people, ...ups.map(x => x.user_id)])];
  const rows = ids.map(p => ({p, d: byUser[p]})).sort((a, b) => (!!b.d - !!a.d) || (profiles[a.p]?.full_name || '').localeCompare(profiles[b.p]?.full_name || ''));
  const hrs = ups.reduce((a, r) => a + (r.tasks || []).reduce((x, t) => x + (+t.hours || 0), 0), 0);
  const blk = ups.filter(r => r.blockers || (r.tasks || []).some(t => t.status === 'blocked')).length;
  $('bStats').innerHTML = `<div><b>${ups.length}/${ids.length}</b><span>updates posted</span></div><div><b>${hrs}</b><span>hours logged</span></div><div><b>${blk}</b><span>people blocked</span></div><div><b>${qs.filter(x => !x.answer).length}</b><span>open questions</span></div>`;
  paintKeep($('bCards'), !ids.length ? '<div class="empty">No approved team members yet. Approve sign-ups under Team &amp; access.</div>'
    : rows.map(r => r.d ? `<div class="card">${entryHTML(r.d, qs.filter(x => x.update_id === r.d.id), revs[r.d.id] || [], {title: N(r.p), ask: true})}</div>`
      : `<div class="card miss"><h3>${N(r.p)} <small>no update for ${esc(nice(date))}</small></h3></div>`).join(''));
}
async function personLoad() {
  const p = $('pSel').value;
  if (!p) { $('pList').innerHTML = '<div class="empty">No team members yet.</div>'; return; }
  if (personFor !== p) { $('pList').innerHTML = '<div class="empty">Loading…</div>'; personFor = p; }
  const [u, q] = await Promise.all([sb.from('updates').select('*').eq('user_id', p).order('work_date', {ascending:false}).limit(60), sb.from('questions').select('*').eq('employee_id', p)]);
  const days = u.data || [], qs = q.data || [], revs = await revisionsFor(days.map(d => d.id));
  if ($('pSel').value !== p) return;
  paintKeep($('pList'), days.map(d => `<div class="card">${entryHTML(d, qs.filter(x => x.update_id === d.id), revs[d.id] || [], {ask: true})}</div>`).join('') || '<div class="empty">No updates.</div>');
}
async function openLoad() {
  const { data } = await sb.from('questions').select('*').is('answer', null).order('asked_at');
  const all = data || [];
  $('oList').innerHTML = all.length ? all.map(q => `<div class="card" style="margin-bottom:12px"><h3>${N(q.employee_id)} <small>${esc(nice(q.work_date))}</small></h3>${qHTML(q, false)}</div>`).join('') : '<div class="empty">Every question has been answered.</div>';
}
async function teamLoad() {
  await loadProfiles();
  const list = Object.values(profiles).filter(p => p.role !== 'deleted').sort((a, b) => (a.role === 'pending' ? -1 : 0) - (b.role === 'pending' ? -1 : 0) || (a.full_name || '').localeCompare(b.full_name || ''));
  const action = p => {
    const id = esc(p.id);
    if (p.id === me.id) return '';
    const del = `<button class="btn ghost danger" data-deluser="${id}" data-confirm="Click again to delete user">Delete user</button>`;
    if (p.role === 'pending') return `<div class="row"><button class="btn" data-setrole="employee" data-id="${id}">Approve</button><button class="btn ghost danger" data-setrole="disabled" data-id="${id}" data-confirm="Click again to reject">Reject</button>${del}</div>`;
    if (p.role === 'employee') return `<div class="row"><button class="btn ghost danger" data-setrole="disabled" data-id="${id}" data-confirm="Click again to remove access">Remove access</button>${del}</div>`;
    if (p.role === 'disabled') return `<div class="row"><button class="btn ghost" data-setrole="employee" data-id="${id}">Restore access</button>${del}</div>`;
    return '';
  };
  const status = p => p.role === 'disabled' ? 'Access removed' : ROLES[p.role] || p.role;
  $('tBody').innerHTML = list.map(p => `<tr><td>${esc(p.full_name || '(no name)')}${p.id === me.id ? ' (you)' : ''}<div class="stamp">Signs in as: ${esc(loginName(p.email))}${isInternal(p.email) ? ' · email not linked yet' : ''}</div></td><td>${esc(when(p.created_at))}</td>
    <td>${p.role === 'pending' ? '<b class="late">Waiting for approval</b>' : esc(status(p))}</td><td>${action(p)}</td></tr>`).join('');
}
// Approve / Reject / Remove access / Restore access / Delete user. Risky ones need a second click.
function armed(b) {
  if (!b.dataset.confirm || b.dataset.armed === '1') return true;
  b.dataset.armed = '1'; b.dataset.label = b.textContent; b.textContent = b.dataset.confirm; b.classList.add('armed');
  setTimeout(() => { if (b.isConnected && b.dataset.armed === '1') { b.dataset.armed = ''; b.textContent = b.dataset.label; b.classList.remove('armed'); } }, 5000);
  return false;
}
$('tBody').addEventListener('click', async e => {
  const d = e.target.closest('[data-deluser]');
  if (d) {
    if (!armed(d)) return;
    const who = profiles[d.dataset.deluser]?.full_name || 'This person';
    d.disabled = true; ok($('tMsg'), 'Deleting…');
    const { error } = await sb.rpc('delete_user', {target: d.dataset.deluser});
    if (error) { d.disabled = false; fail($('tMsg'), error, 'Could not delete the user.'); if (error.code === 'PGRST202') $('tMsg').textContent = 'Could not delete: run delete-user.sql in Supabase first.'; return; }
    ok($('tMsg'), `${who}'s account is deleted. Their past updates are kept and marked "deleted user".`);
    teamLoad(); return;
  }
  const b = e.target.closest('[data-setrole]'); if (!b) return;
  if (!armed(b)) return;
  const who = profiles[b.dataset.id]?.full_name || 'This person', role = b.dataset.setrole;
  b.disabled = true; ok($('tMsg'), 'Saving…');
  const { data, error } = await sb.from('profiles').update({role}).eq('id', b.dataset.id).select('id');
  if (error || !data?.length) { b.disabled = false; fail($('tMsg'), error, 'Could not save. Only managers and admins can approve people.'); return; }
  ok($('tMsg'), role === 'employee' ? `${who} is approved and can now post updates.` : `${who} no longer has access. Their past updates are kept.`);
  teamLoad();
});
function setupReviewer() {
  $('bDate').value = today(); $('bDate').max = today();
  $('bDate').onchange = boardLoad;
  $('bPrev').onclick = () => { $('bDate').value = shift($('bDate').value, -1); boardLoad(); };
  $('bNext').onclick = () => { if ($('bDate').value < today()) { $('bDate').value = shift($('bDate').value, 1); boardLoad(); } };
  $('bToday').onclick = () => { $('bDate').value = today(); boardLoad(); };
  $('pSel').onchange = personLoad;
  $('xFrom').value = shift(today(), -29); $('xTo').value = today();
  $('xGo').onclick = () => exportCSV(false, $('xFrom').value, $('xTo').value, $('xMsg'));
}

/* ================= ask and reply ================= */
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-ask]');
  if (a) {
    const ta = a.previousElementSibling, text = ta.value.trim(); if (!text) return;
    a.disabled = true;
    const { error } = await sb.from('questions').insert({update_id: +ta.dataset.upd, employee_id: ta.dataset.emp, work_date: ta.dataset.date, asked_by: me.id, question: text});
    a.disabled = false;
    if (error) { a.textContent = 'Failed, try again'; return; }
    ta.value = ''; refresh(); return;
  }
  const r = e.target.closest('[data-reply]');
  if (r) {
    const ta = r.previousElementSibling, text = ta.value.trim(); if (!text) return;
    r.disabled = true;
    const { error } = await sb.from('questions').update({answer: text}).eq('id', +r.dataset.reply);
    r.disabled = false;
    if (error) { r.textContent = 'Failed, try again'; return; }
    ta.value = ''; refresh();
  }
});

/* ================= live updates ================= */
let pending = null;
function live() {
  if (channel) sb.removeChannel(channel);
  const later = () => { clearTimeout(pending); pending = setTimeout(async () => { if (current === 'team' || current === 'person') await loadProfiles(); refresh(); }, 500); };
  channel = sb.channel('tracker-live')
    .on('postgres_changes', {event:'*', schema:'public', table:'updates'}, later)
    .on('postgres_changes', {event:'*', schema:'public', table:'questions'}, later)
    .on('postgres_changes', {event:'*', schema:'public', table:'profiles'}, async () => { await loadProfiles(); later(); })
    .subscribe(status => {
      const l = $('liveDot'), on = status === 'SUBSCRIBED';
      l.className = 'live' + (on ? '' : ' off'); l.lastChild.textContent = on ? 'Live' : 'Reconnecting…';
    });
}
/* roll over to the new day if the page stays open past midnight */
let day = today();
setInterval(() => {
  const t = today(); if (t === day || !me) return;
  $('bDate').max = t; $('fDate').max = t;
  if ($('bDate').value === day) { $('bDate').value = t; if (current === 'board') boardLoad(); }
  if ($('fDate').value === day) { $('fDate').value = t; loadDay(); }
  day = t;
}, 60000);

/* ================= CSV export ================= */
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
async function fetchAll(build) {
  const out = []; for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error; out.push(...data); if (data.length < 1000) return out;
  }
}
async function exportCSV(mineOnly, from, to, msg) {
  if (!from || !to || from > to) { fail(msg, null, 'Pick a valid date range.'); return; }
  ok(msg, 'Collecting logs…');
  try {
    const ups = await fetchAll(() => { let q = sb.from('updates').select('*').gte('work_date', from).lte('work_date', to).order('work_date').order('id'); return mineOnly ? q.eq('user_id', me.id) : q; });
    const qs = await fetchAll(() => { let q = sb.from('questions').select('*').gte('work_date', from).lte('work_date', to).order('id'); return mineOnly ? q.eq('employee_id', me.id) : q; });
    if (!ups.length) { ok(msg, 'No logs in that range.'); return; }
    const revCount = {};
    for (let i = 0; i < ups.length; i += 200) {
      const { data } = await sb.from('update_revisions').select('update_id').in('update_id', ups.slice(i, i + 200).map(u => u.id));
      (data || []).forEach(r => revCount[r.update_id] = (revCount[r.update_id] || 0) + 1);
    }
    const name = id => (profiles[id]?.full_name || loginName(profiles[id]?.email) || 'Teammate') + (profiles[id]?.role === 'deleted' ? ' (deleted user)' : '');
    const rows = [['Date','Employee','Signs in with','Task','Status','Hours','Blockers','Plan for tomorrow','Questions and replies','Posted at','Last edited','Times edited','Posted late']];
    ups.sort((a, b) => a.work_date.localeCompare(b.work_date) || name(a.user_id).localeCompare(name(b.user_id)));
    for (const u of ups) {
      const tasks = (u.tasks || []).filter(t => t.text);
      const qa = qs.filter(q => q.update_id === u.id).map(q => `${name(q.asked_by)}: ${q.question} | Reply: ${q.answer || '(none yet)'}`).join(' || ');
      const late = ymd(new Date(u.created_at)) > u.work_date ? 'Yes' : 'No';
      (tasks.length ? tasks : [{}]).forEach((t, i) => rows.push([u.work_date, name(u.user_id), loginName(profiles[u.user_id]?.email), t.text || '', STATUS[t.status] || '', t.hours ?? '',
        i ? '' : u.blockers, i ? '' : u.plan, i ? '' : qa, i ? '' : when(u.created_at), i ? '' : when(u.updated_at), i ? '' : (revCount[u.id] || 0), i ? '' : late]));
    }
    const csv = '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    a.download = `work-log_${from}_to_${to}.csv`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    ok(msg, `Exported ${rows.length - 1} rows.`);
  } catch (err) { fail(msg, err, 'Export failed.'); }
}
})();
