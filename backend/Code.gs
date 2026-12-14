/**
 * Quantum-Learn-A-Thon — OD (attendance) backend.
 *
 * Lives in its OWN Google Sheet (Extensions → Apps Script), separate from the
 * registration Sheet, so the OD Sheet can be shared with faculty without exposing
 * passwords/receipts. It reads team logins live from the registration Sheet's
 * "Registrations" tab (new teams / changed credentials work automatically) and
 * writes OD details to two tabs in THIS Sheet:
 *   "OD - by student" : one row per student, in the faculty's format
 *                       (Reg no, Course 1 name/code/slot/faculty..., Course 2 ...)
 *   "OD - by course"  : one row per course (filter by faculty / slot)
 *
 * Setup (once): paste the REGISTRATION Sheet's URL into REGISTRATION_SHEET_URL,
 * run setup(), then Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone).
 */

const REGISTRATION_SHEET_URL = 'PASTE_THE_REGISTRATION_SHEET_URL_HERE';

const OD_DATE = '14 Dec 2026 (Mon)';
const REG_SHEET = 'Registrations';
const WIDE_SHEET = 'OD - by student';
const LONG_SHEET = 'OD - by course';
const MAX_COURSES = 12;
const OD_OPEN = false; // false = participants can't submit or change their entry (dashboard still works)
const OD_VIEW = false;  // with OD_OPEN false: participants may still log in and VIEW their saved entry
const OD_CLOSED_MSG = 'OD submissions are closed. For any queries, please contact a coordinator.';
const NO_PHONE = 'Not available'; // stored when a student doesn't know the faculty's mobile

// Dashboard logins (coordinators / faculty). username → { role, salt, hash },
// hash = SHA-256 hex of (salt + password). Roles: 'coordinator' (everything) or
// 'faculty' (OD entries only). Filled in the private Code.ready.gs, never in git.
const DASH_USERS = {};
const DASH_SESSION_SECONDS = 21600; // 6 h

// Registrations layout (same as the registration backend)
const REG = { loginId: 3, password: 4, teamName: 5, college: 6, firstMember: 11, memberWidth: 5, maxMembers: 4 };

const LONG_HEADERS = [
  'Submitted at (IST)', 'OD date', 'Reg no', 'Student name', 'School', 'Team', 'Login ID', 'College',
  'Student email', 'Student phone', 'Course #', 'Course type', 'Course code', 'Course name',
  'Slot', 'Faculty name', 'Faculty ID', 'Faculty email', 'Faculty mobile', 'Block & room',
];
const L = Object.fromEntries(LONG_HEADERS.map((h, i) => [h, i]));
const WIDE_BASE = ['Reg no', 'Student name', 'School', 'Team', 'College', 'Student email', 'Student phone', 'Submitted at (IST)'];
const WIDE_COURSE = ['name', 'code', 'slot', 'type', 'Faculty name', 'Faculty ID', 'Faculty email', 'Faculty mobile'];

// VIT Chennai FFCS slots
const THEORY_SLOTS = ('A1 B1 C1 D1 E1 F1 G1 TA1 TB1 TC1 TD1 TE1 TF1 TG1 TAA1 TBB1 TCC1 TDD1 S11 S15 ' +
  'A2 B2 C2 D2 E2 F2 G2 TA2 TB2 TC2 TD2 TE2 TF2 TG2 TAA2 TBB2 TCC2 TDD2 S1 S2 S3 S4').split(' ');
// VIT Chennai schools (the form also allows "Other" with a typed name)
const SCHOOLS = ['SCOPE', 'SENSE', 'SELECT', 'SMEC', 'SCE', 'SAS', 'SSL', 'VITBS', 'VITSOL', 'VFIT'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/;
const REGNO_RE = /^\d{2}[A-Z]{3}\d{4}$/;
const CODE_RE = /^[A-Z]{3,5}\d{3,4}[A-Z]?$/;
const FACID_RE = /^[A-Z0-9]{3,12}$/;
// STS (soft-skills) courses are taught by external trainers with no VIT faculty ID / email / mobile.
const STS_TRAINERS = ['ETHNUS', 'FACE', 'SIXPHRASE'];
const STS_ID_PREFIX = 'STS-';            // stored in "Faculty ID", e.g. STS-ETHNUS
const STS_EMAIL = 'Not applicable (STS)'; // stored in "Faculty email"
const CLASSNO_RE = /^[A-Z0-9]{1,6}-[A-Z0-9]{1,8}$/; // STS block & room shown on VTOP under the slot, e.g. AB3-609

// ─────────────────────────── Setup ───────────────────────────
function setup() {
  const m = REGISTRATION_SHEET_URL.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) throw new Error('Paste the registration Sheet URL into REGISTRATION_SHEET_URL first.');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('REG_ID', m[1]);
  props.setProperty('OD_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  const reg = SpreadsheetApp.openById(m[1]);
  if (!reg.getSheetByName(REG_SHEET)) throw new Error('No "' + REG_SHEET + '" tab in ' + reg.getName() + '.');
  ensureLong_();
  rebuildWide_();
  const blank = ss_().getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss_().getSheets().length > 1) ss_().deleteSheet(blank);
  Logger.log('Ready. Logins from "%s"; OD tabs in "%s".', reg.getName(), ss_().getName());
}

// ─────────────────────────── Web app ───────────────────────────
function doGet() {
  return json_({ ok: true, service: 'Quantum-Learn-A-Thon OD' });
}

function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.action === 'login') return json_(login_(d));
    if (d.action === 'member') return json_(member_(d));
    if (d.action === 'save') return json_(save_(d));
    if (d.action === 'ocSave') return json_(ocSave_(d));
    if (d.action === 'fixRows') return json_(fixRows_(d));
    if (d.action === 'cancelOd') return json_(cancelOd_(d));
    if (d.action === 'dashLogin') return json_(dashLogin_(d));
    if (d.action === 'dashData') return json_(dashData_(d));
    if (d.action === 'dashLogout') return json_(dashLogout_(d));
    return json_({ ok: false, error: 'Unknown request.' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Something went wrong on our side. Please try again, or contact a coordinator.' });
  }
}

// ─────────────────────────── Actions ───────────────────────────
function login_(d) {
  if (!OD_OPEN && !OD_VIEW && !coord_(d)) return { ok: false, error: OD_CLOSED_MSG };
  const auth = auth_(d);
  if (!auth.ok) return auth;
  const team = auth.team;
  const saved = savedFor_(team);
  return {
    ok: true,
    odDate: OD_DATE,
    readOnly: !OD_OPEN,
    team: {
      loginId: team.loginId, teamName: team.teamName, college: team.college,
      // Only status here; a member's details need their phone digits (member_)
      members: team.members.map((mb, i) => ({ name: mb.name, submitted: !!saved[i], courses: saved[i] ? saved[i].courses.length : 0 })),
    },
  };
}

function member_(d) {
  if (!OD_OPEN && !OD_VIEW && !coord_(d)) return { ok: false, error: OD_CLOSED_MSG };
  const auth = auth_(d);
  if (!auth.ok) return auth;
  const member = auth.team.members.find(mb => key_(mb.name) === key_(d.member));
  if (!member) return { ok: false, error: 'Pick your name from the team list.' };
  const pin = checkPin_(auth.team, member, d.pin, d);
  if (!pin.ok) return pin;
  const idx = auth.team.members.indexOf(member);
  return { ok: true, saved: savedFor_(auth.team)[idx] || null };
}

function save_(d) {
  if (!OD_OPEN && !coord_(d)) return { ok: false, error: OD_CLOSED_MSG };
  const auth = auth_(d);
  if (!auth.ok) return auth;
  const team = auth.team;
  const member = team.members.find(mb => key_(mb.name) === key_(d.member));
  if (!member) return { ok: false, error: 'Pick your name from the team list.' };
  const pin = checkPin_(team, member, d.pin, d);
  if (!pin.ok) return pin;

  const regNo = up_(d.regNo).replace(/\s/g, '');
  const school = school_(d.school);
  if (!school) return { ok: false, error: 'Choose your school (e.g. SCOPE). If it is not listed, pick Other and type it.' };
  if (!REGNO_RE.test(regNo)) return { ok: false, error: 'Enter a valid VIT register number (e.g. 24BCE1234).' };
  if (!Array.isArray(d.courses) || d.courses.length < 1) return { ok: false, error: 'Add at least one course.' };
  if (d.courses.length > MAX_COURSES) return { ok: false, error: 'At most ' + MAX_COURSES + ' courses.' };

  const courses = [];
  const seen = {};
  for (let i = 0; i < d.courses.length; i++) {
    const c = clean_(d.courses[i]);
    const err = checkCourse_(c);
    if (err) return { ok: false, error: 'Course ' + (i + 1) + ': ' + err };
    const k = c.code + '|' + c.slot;
    if (seen[k]) return { ok: false, error: 'Course ' + (i + 1) + ' is a duplicate of course ' + seen[k] + '.' };
    seen[k] = i + 1;
    courses.push(c);
  }

  ensureLong_(); // runs any one-time sheet upgrade before we take the lock
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = ensureLong_();
    const data = sh.getDataRange().getValues();
    // Same register number already used by someone else?
    for (let r = 1; r < data.length; r++) {
      const row = data[r];
      if (String(row[L['Reg no']]) === regNo && !sameStudent_(row, team, member)) {
        return { ok: false, error: 'Register number ' + regNo + ' was already submitted for ' + row[L['Student name']] + '. Contact a coordinator if this is a mistake.' };
      }
    }
    // Replace this student's previous entry (also one made under old credentials / an old team)
    for (let r = data.length - 1; r >= 1; r--) {
      if (sameStudent_(data[r], team, member)) {
        sh.deleteRow(r + 1);
      }
    }
    const now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd MMM yyyy, hh:mm a');
    const rows = courses.map((c, i) => [
      now, OD_DATE, regNo, member.name, school, team.teamName, team.loginId, team.college,
      member.email, member.phone, i + 1, c.type, c.code, c.name, c.slot,
      c.facultyName, c.facultyId, c.facultyEmail, c.facultyPhone || NO_PHONE, c.sts ? c.classNo : '',
    ].map(cell_));
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, LONG_HEADERS.length).setNumberFormat('@').setValues(rows);
    rebuildWide_(sh);
    SpreadsheetApp.flush();
    return { ok: true, submittedAt: now, saved: { regNo: regNo, school: school, submittedAt: now, courses: courses.map(c => c.sts
      ? Object.assign({}, c, { facultyName: '', facultyId: '', facultyEmail: '', facultyPhone: '' }) : c) } };
  } finally {
    lock.releaseLock();
  }
}

// Organising-committee members have no team: a coordinator adds their OD directly.
// Stored like a student entry with Team "Organising Committee" and Login ID "OC";
// sending the same reg no again replaces that member's previous entry.
const OC_TEAM = 'Organising Committee';
const OC_LOGIN = 'OC';
function ocSave_(d) {
  if (!coord_(d)) return { ok: false, error: 'Coordinator login required.' };
  const name = String(d.name || '').trim().replace(/\s+/g, ' ');
  const regNo = up_(d.regNo).replace(/\s/g, '');
  const school = school_(d.school);
  const email = String(d.email || '').trim().toLowerCase();
  const phone = String(d.phone || '').replace(/\D/g, '');
  if (name.length < 2) return { ok: false, error: 'Enter the name.' };
  if (!REGNO_RE.test(regNo)) return { ok: false, error: 'Invalid register number.' };
  if (!school) return { ok: false, error: 'Invalid school.' };
  if (email && !EMAIL_RE.test(email)) return { ok: false, error: 'Invalid email.' };
  if (!Array.isArray(d.courses) || d.courses.length < 1 || d.courses.length > MAX_COURSES) return { ok: false, error: 'Give 1-' + MAX_COURSES + ' courses.' };
  const courses = [];
  const seen = {};
  for (let i = 0; i < d.courses.length; i++) {
    const c = clean_(d.courses[i]);
    const err = checkCourse_(c);
    if (err) return { ok: false, error: 'Course ' + (i + 1) + ': ' + err };
    const k = c.code + '|' + c.slot;
    if (seen[k]) return { ok: false, error: 'Course ' + (i + 1) + ' is a duplicate of course ' + seen[k] + '.' };
    seen[k] = i + 1;
    courses.push(c);
  }
  ensureLong_();
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = ensureLong_();
    const data = sh.getDataRange().getValues();
    for (let r = 1; r < data.length; r++) {
      if (String(data[r][L['Reg no']]) === regNo && String(data[r][L['Login ID']]) !== OC_LOGIN) {
        return { ok: false, error: 'Register number ' + regNo + ' was already submitted for ' + data[r][L['Student name']] + ' (team ' + data[r][L['Team']] + ').' };
      }
    }
    let replaced = 0;
    for (let r = data.length - 1; r >= 1; r--) {
      if (String(data[r][L['Login ID']]) === OC_LOGIN && String(data[r][L['Reg no']]) === regNo) { sh.deleteRow(r + 1); replaced++; }
    }
    const now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd MMM yyyy, hh:mm a');
    const rows = courses.map((c, i) => [
      now, OD_DATE, regNo, name, school, OC_TEAM, OC_LOGIN, 'VIT Chennai',
      email, phone, i + 1, c.type, c.code, c.name, c.slot,
      c.facultyName, c.facultyId, c.facultyEmail, c.facultyPhone || NO_PHONE, c.sts ? c.classNo : '',
    ].map(cell_));
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, LONG_HEADERS.length).setNumberFormat('@').setValues(rows);
    rebuildWide_(sh);
    SpreadsheetApp.flush();
    return { ok: true, submittedAt: now, courses: courses.length, replaced: replaced };
  } finally {
    lock.releaseLock();
  }
}

// Coordinator corrections to existing OD rows. d.fixes = [{ regNo, code, slot, set: { field: value } }]:
// the row is found by reg no + current course code + current slot, fields are changed, and the
// corrected course must still pass the normal checks. Submitted-at stays as it was.
const FIX_FIELDS = { type: 'Course type', code: 'Course code', name: 'Course name', slot: 'Slot', facultyName: 'Faculty name',
  facultyId: 'Faculty ID', facultyEmail: 'Faculty email', facultyPhone: 'Faculty mobile' };
function fixRows_(d) {
  if (!coord_(d)) return { ok: false, error: 'Coordinator login required.' };
  if (!Array.isArray(d.fixes) || !d.fixes.length || d.fixes.length > 100) return { ok: false, error: 'Give 1-100 fixes.' };
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = ensureLong_();
    const data = sh.getDataRange().getValues();
    const plan = [];
    for (let i = 0; i < d.fixes.length; i++) {
      const f = d.fixes[i] || {};
      const regNo = up_(f.regNo), code = up_(f.code), slot = up_(f.slot);
      const hits = [];
      for (let r = 1; r < data.length; r++) {
        if (up_(data[r][L['Reg no']]) === regNo && up_(data[r][L['Course code']]) === code && up_(data[r][L['Slot']]) === slot) hits.push(r);
      }
      if (hits.length !== 1) return { ok: false, error: 'Fix ' + (i + 1) + ': ' + hits.length + ' rows match ' + regNo + ' ' + code + ' ' + slot + '. Nothing was changed.' };
      const row = data[hits[0]];
      const keys = Object.keys(f.set || {});
      if (!keys.length || keys.some(k => !FIX_FIELDS[k])) return { ok: false, error: 'Fix ' + (i + 1) + ': unknown field. Nothing was changed.' };
      const cur = { type: row[L['Course type']], code: row[L['Course code']], name: row[L['Course name']], slot: row[L['Slot']],
        facultyName: row[L['Faculty name']], facultyId: row[L['Faculty ID']], facultyEmail: row[L['Faculty email']],
        facultyPhone: row[L['Faculty mobile']] === NO_PHONE ? '' : row[L['Faculty mobile']] };
      if (String(cur.facultyId).indexOf(STS_ID_PREFIX) === 0) return { ok: false, error: 'Fix ' + (i + 1) + ': STS rows are not supported here. Nothing was changed.' };
      keys.forEach(k => { cur[k] = f.set[k]; });
      const c = clean_(cur);
      const err = checkCourse_(c);
      if (err) return { ok: false, error: 'Fix ' + (i + 1) + ' (' + regNo + ' ' + code + '): ' + err + ' Nothing was changed.' };
      plan.push({ r: hits[0], c: c });
    }
    plan.forEach(p => {
      const vals = [p.c.type, p.c.code, p.c.name, p.c.slot, p.c.facultyName, p.c.facultyId, p.c.facultyEmail, p.c.facultyPhone || NO_PHONE].map(cell_);
      sh.getRange(p.r + 1, L['Course type'] + 1, 1, vals.length).setNumberFormat('@').setValues([vals]);
    });
    rebuildWide_(sh);
    SpreadsheetApp.flush();
    return { ok: true, fixed: plan.length };
  } finally {
    lock.releaseLock();
  }
}

// Coordinator-only: remove a student's whole OD entry (all their course rows), e.g. when they cancel.
// d.regNo plus d.expect (how many rows the caller saw) so nothing unexpected is deleted.
function cancelOd_(d) {
  if (!coord_(d)) return { ok: false, error: 'Coordinator login required.' };
  const regNo = up_(d.regNo).replace(/\s/g, '');
  if (!REGNO_RE.test(regNo)) return { ok: false, error: 'Invalid register number.' };
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = ensureLong_();
    const data = sh.getDataRange().getValues();
    const hits = [];
    for (let r = 1; r < data.length; r++) if (up_(data[r][L['Reg no']]) === regNo) hits.push(r);
    if (!hits.length) return { ok: false, error: 'No OD rows for ' + regNo + '.' };
    if (Number(d.expect) !== hits.length) return { ok: false, error: regNo + ' has ' + hits.length + ' rows, expected ' + d.expect + '. Nothing was deleted.' };
    for (let i = hits.length - 1; i >= 0; i--) sh.deleteRow(hits[i] + 1);
    rebuildWide_(sh);
    SpreadsheetApp.flush();
    return { ok: true, deleted: hits.length };
  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────── Auth ───────────────────────────
function auth_(d) {
  const loginId = up_(d.loginId).replace(/\s/g, '');
  const password = up_(d.password).replace(/\s/g, '');
  const coord = coord_(d);
  if (!loginId || (!password && !coord)) return { ok: false, error: 'Enter your team Login ID and password.' };

  const cache = CacheService.getScriptCache();
  const failKey = 'fail:' + loginId;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 8) return { ok: false, error: 'Too many wrong attempts. Wait 15 minutes, or contact a coordinator.' };

  const reg = SpreadsheetApp.openById(prop_('REG_ID')).getSheetByName(REG_SHEET);
  const values = reg.getDataRange().getDisplayValues();
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (up_(row[REG.loginId - 1]) !== loginId) continue;
    if (!coord && up_(row[REG.password - 1]).replace(/\s/g, '') !== password) break;
    cache.remove(failKey);
    const members = [];
    for (let m = 0; m < REG.maxMembers; m++) {
      const c = REG.firstMember - 1 + m * REG.memberWidth;
      const name = String(row[c] || '').trim();
      if (name && name.toUpperCase() !== 'NA') {
        members.push({ name: name, phone: String(row[c + 1] || '').trim(), email: String(row[c + 2] || '').trim() });
      }
    }
    return { ok: true, team: { loginId: loginId, teamName: String(row[REG.teamName - 1]).trim(), college: String(row[REG.college - 1]).trim(), members: members } };
  }
  cache.put(failKey, String(fails + 1), 900);
  return { ok: false, error: 'Login ID or password is wrong. Use the credentials from your registration email.' };
}

// Last 4 digits of the member's registered phone, so teammates can't open each other's form.
function checkPin_(team, member, pin, d) {
  if (coord_(d)) return { ok: true };
  const want = String(member.phone || '').replace(/\D/g, '').slice(-4);
  if (want.length !== 4) return { ok: false, error: 'No phone number on record for you. Contact a coordinator.' };
  const cache = CacheService.getScriptCache();
  const failKey = 'pin:' + team.loginId + ':' + key_(member.name);
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 6) return { ok: false, error: 'Too many wrong attempts. Wait 15 minutes, or contact a coordinator.' };
  if (String(pin || '').replace(/\D/g, '') !== want) {
    cache.put(failKey, String(fails + 1), 900);
    return { ok: false, error: "That doesn't match the phone number you registered with." };
  }
  cache.remove(failKey);
  return { ok: true };
}

// ─────────────────────────── Validation ───────────────────────────
function clean_(c) {
  c = c || {};
  return {
    type: c.type === 'Lab' ? 'Lab' : (c.type === 'Theory' ? 'Theory' : ''),
    code: up_(c.code).replace(/\s/g, ''),
    name: String(c.name || '').trim().replace(/\s+/g, ' '),
    slot: up_(c.slot).replace(/\s/g, ''),
    facultyName: String(c.facultyName || '').trim().replace(/\s+/g, ' '),
    facultyId: up_(c.facultyId).replace(/\s/g, ''),
    facultyEmail: String(c.facultyEmail || '').trim().toLowerCase().replace(/(@vit\.ac\.in)\d+$/, '$1'), // strip directory extension
    facultyPhone: String(c.facultyPhone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''),
    sts: up_(c.sts).replace(/\s/g, ''),
    classNo: up_(c.classNo).trim().replace(/\s*[-\u2013\s]\s*/g, '-'),
  };
}

function checkCourse_(c) {
  if (!c.type) return 'choose Theory or Lab.';
  if (!CODE_RE.test(c.code)) return 'enter a valid course code (e.g. BCSE202L).';
  if (c.name.length < 2 || c.name.length > 120) return 'enter the course name.';
  const parts = c.slot.split('+').filter(String);
  if (!parts.length) return 'pick or type the slot.';
  for (const p of parts) {
    const ok = c.type === 'Lab'
      ? /^L([1-9]|[1-5]\d|60)$/.test(p)
      : THEORY_SLOTS.indexOf(p) !== -1;
    if (!ok) return '"' + p + '" is not a valid ' + c.type.toLowerCase() + ' slot.';
  }
  if (c.sts) {
    if (!CLASSNO_RE.test(c.classNo)) return 'enter the block and room number from VTOP (e.g. block AB3, room 609).';
    if (STS_TRAINERS.indexOf(c.sts) === -1) return 'choose the STS trainer (ETHNUS, FACE or SIXPHRASE).';
    c.facultyName = c.sts; c.facultyId = STS_ID_PREFIX + c.sts; c.facultyEmail = STS_EMAIL; c.facultyPhone = '';
    return '';
  }
  if (c.facultyName.length < 2 || c.facultyName.length > 80) return "enter the faculty's name.";
  if (!FACID_RE.test(c.facultyId)) return "enter the faculty's employee ID.";
  if (!EMAIL_RE.test(c.facultyEmail)) return "enter the faculty's email.";
  if (c.facultyPhone && !/^\d{10}$/.test(c.facultyPhone)) return "the faculty's mobile must be 10 digits (or leave it blank if you don't have it).";
  return '';
}

// ─────────────────────────── Dashboard ───────────────────────────
function dashLogin_(d) {
  const user = String(d.username || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const failKey = 'dfail:' + user.slice(0, 40);
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 8) return { ok: false, error: 'Too many wrong attempts. Wait 15 minutes.' };
  const acc = Object.prototype.hasOwnProperty.call(DASH_USERS, user) ? DASH_USERS[user] : null;
  if (!acc || sha_(acc.salt + String(d.password || '').trim()) !== acc.hash) {
    cache.put(failKey, String(fails + 1), 900);
    return { ok: false, error: 'Wrong username or password.' };
  }
  cache.remove(failKey);
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('dtok:' + token, JSON.stringify({ user: user, role: acc.role }), DASH_SESSION_SECONDS);
  return { ok: true, token: token, user: user, role: acc.role };
}

function dashSession_(d) {
  const token = String(d.token || '');
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const s = CacheService.getScriptCache().get('dtok:' + token);
  return s ? JSON.parse(s) : null;
}

// A logged-in coordinator (dashboard token in d.token) may log in / submit for any team while OD is closed,
// without the team password or the member's phone digits.
function coord_(d) {
  const s = d && d.token ? dashSession_(d) : null;
  return !!(s && s.role === 'coordinator');
}

function dashLogout_(d) {
  if (dashSession_(d)) CacheService.getScriptCache().remove('dtok:' + d.token);
  return { ok: true };
}

function dashData_(d) {
  const sess = dashSession_(d);
  if (!sess) return { ok: false, expired: true, error: 'Session expired. Please log in again.' };
  const F = {
    submittedAt: 'Submitted at (IST)', regNo: 'Reg no', name: 'Student name', school: 'School', team: 'Team', college: 'College',
    email: 'Student email', phone: 'Student phone', courseNo: 'Course #', type: 'Course type', code: 'Course code',
    course: 'Course name', slot: 'Slot', facultyName: 'Faculty name', facultyId: 'Faculty ID',
    facultyEmail: 'Faculty email', facultyPhone: 'Faculty mobile', classNo: 'Block & room',
  };
  const data = ensureLong_().getDataRange().getDisplayValues().slice(1).filter(r => r.join('').trim());
  const rows = data.map(r => {
    const o = {};
    Object.keys(F).forEach(k => { o[k] = String(r[L[F[k]]] || '').trim(); });
    return o;
  });
  const out = { ok: true, role: sess.role, user: sess.user, odDate: OD_DATE,
    generatedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd MMM yyyy, hh:mm:ss a'), rows: rows };

  if (sess.role === 'coordinator') {
    // Everyone registered, with whether they've submitted OD (matched by email, else Login ID + name)
    const done = {};
    data.forEach(r => {
      const e = String(r[L['Student email']] || '').trim().toLowerCase();
      if (e) done[e] = true;
      done[r[L['Login ID']] + '|' + key_(r[L['Student name']])] = true;
    });
    const reg = SpreadsheetApp.openById(prop_('REG_ID')).getSheetByName(REG_SHEET).getDataRange().getDisplayValues();
    const people = [];
    for (let i = 1; i < reg.length; i++) {
      const row = reg[i];
      const loginId = up_(row[REG.loginId - 1]);
      if (!loginId) continue;
      for (let m = 0; m < REG.maxMembers; m++) {
        const c = REG.firstMember - 1 + m * REG.memberWidth;
        const name = String(row[c] || '').trim();
        if (!name || name.toUpperCase() === 'NA') continue;
        const email = String(row[c + 2] || '').trim();
        people.push({
          name: name, team: String(row[REG.teamName - 1]).trim(), college: String(row[REG.college - 1]).trim(),
          phone: String(row[c + 1] || '').trim(), email: email,
          submitted: !!(done[email.toLowerCase()] || done[loginId + '|' + key_(name)]),
        });
      }
    }
    out.people = people;
  }
  return out;
}

function sha_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

// ─────────────────────────── Sheets ───────────────────────────
// A row belongs to a student if it has their registered email (unique per person),
// or — for rows without an email — the same Login ID and name.
function sameStudent_(row, team, member) {
  const email = String(member.email || '').trim().toLowerCase();
  const rowEmail = String(row[L['Student email']] || '').trim().toLowerCase();
  if (email && rowEmail) return email === rowEmail;
  return String(row[L['Login ID']]) === team.loginId && key_(row[L['Student name']]) === key_(member.name);
}

function savedFor_(team) {
  const sh = ensureLong_();
  const data = sh.getDataRange().getDisplayValues();
  const out = {};
  for (let r = 1; r < data.length; r++) {
    const row = data[r];
    const k = team.members.findIndex(mb => sameStudent_(row, team, mb));
    if (k === -1) continue;
    out[k] = out[k] || { regNo: row[L['Reg no']], school: row[L['School']], submittedAt: row[L['Submitted at (IST)']], courses: [] };
    out[k].courses.push({
      type: row[L['Course type']], code: row[L['Course code']], name: row[L['Course name']], slot: row[L['Slot']],
      facultyName: row[L['Faculty name']], facultyId: row[L['Faculty ID']],
      facultyEmail: row[L['Faculty email']], facultyPhone: row[L['Faculty mobile']] === NO_PHONE ? '' : row[L['Faculty mobile']],
    });
    const last = out[k].courses[out[k].courses.length - 1];
    if (String(last.facultyId).indexOf(STS_ID_PREFIX) === 0) {
      last.sts = last.facultyId.slice(STS_ID_PREFIX.length);
      last.classNo = row[L['Block & room']] || '';
      last.facultyName = last.facultyId = last.facultyEmail = last.facultyPhone = '';
    }
  }
  return out;
}

function ensureLong_() {
  const ss = ss_();
  let sh = ss.getSheetByName(LONG_SHEET);
  if (!sh) sh = ss.insertSheet(LONG_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, LONG_HEADERS.length).setValues([LONG_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  // Upgrade an older sheet: add the School column right after Student name (existing rows stay blank)
  const readHead = () => sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  if (readHead().indexOf('School') === -1) {
    const lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      const head = readHead(); // re-check: another request may have just done it
      if (head.indexOf('School') === -1) {
        const nameCol = head.indexOf('Student name') + 1;
        if (nameCol < 1) throw new Error('"' + LONG_SHEET + '" header row is not as expected.');
        sh.insertColumnAfter(nameCol);
        sh.getRange(1, nameCol + 1).setValue('School').setFontWeight('bold');
        SpreadsheetApp.flush();
        rebuildWide_(sh);
      }
    } finally {
      lock.releaseLock();
    }
  }
  if (readHead().indexOf('Block & room') === -1) {
    const lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      if (readHead().indexOf('Block & room') === -1) {
        sh.getRange(1, L['Block & room'] + 1).setValue('Block & room').setFontWeight('bold');
        SpreadsheetApp.flush();
      }
    } finally {
      lock.releaseLock();
    }
  }
  return sh;
}

function school_(v) {
  const s = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  if (SCHOOLS.indexOf(s.toUpperCase()) !== -1) return s.toUpperCase();
  return /^[A-Za-z][A-Za-z0-9 &().,'\/-]{1,59}$/.test(s) ? s : '';
}

// Run from the editor after editing "OD - by course" by hand, to refresh "OD - by student".
function rebuildStudentTab() { rebuildWide_(); }

// Rebuilds the faculty-format tab (one row per student) from the per-course tab.
function rebuildWide_(longSheet) {
  const ss = ss_();
  const long = longSheet || ensureLong_();
  const data = long.getDataRange().getDisplayValues().slice(1);
  const students = {};
  const order = [];
  data.forEach(row => {
    const k = String(row[L['Student email']] || '').trim().toLowerCase() || (row[L['Login ID']] + '|' + key_(row[L['Student name']]));
    if (!students[k]) {
      students[k] = { base: [row[L['Reg no']], row[L['Student name']], row[L['School']], row[L['Team']], row[L['College']],
        row[L['Student email']], row[L['Student phone']], row[L['Submitted at (IST)']]], courses: [] };
      order.push(k);
    }
    students[k].courses.push([row[L['Course name']], row[L['Course code']], row[L['Slot']], row[L['Course type']],
      row[L['Faculty name']], row[L['Faculty ID']], row[L['Faculty email']], row[L['Faculty mobile']]]);
  });
  const maxC = Math.max(1, ...order.map(k => students[k].courses.length));
  const headers = WIDE_BASE.slice();
  for (let i = 1; i <= maxC; i++) {
    WIDE_COURSE.forEach(f => headers.push(/^[a-z]/.test(f) ? 'Course ' + i + ' ' + f : f + ' ' + i));
  }
  const rows = order.map(k => {
    const s = students[k];
    const row = s.base.slice();
    for (let i = 0; i < maxC; i++) row.push(...(s.courses[i] || WIDE_COURSE.map(() => '')));
    return row.map(cell_);
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));

  let sh = ss.getSheetByName(WIDE_SHEET);
  if (!sh) sh = ss.insertSheet(WIDE_SHEET, 0);
  sh.clear();
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.setFrozenColumns(2);
  if (rows.length) sh.getRange(2, 1, rows.length, headers.length).setNumberFormat('@').setValues(rows);
}

// ─────────────────────────── Helpers ───────────────────────────
function ss_() { return SpreadsheetApp.openById(prop_('OD_ID')); }
function prop_(k) {
  const v = PropertiesService.getScriptProperties().getProperty(k);
  if (!v) throw new Error('Run setup() first.');
  return v;
}
function up_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
function key_(v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase(); }
// Stop user text being read as a formula
function cell_(v) { const s = String(v == null ? '' : v); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
