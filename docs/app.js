/* Quantum-Learn-A-Thon — OD attendance form (static, talks to Apps Script). */
(function () {
  "use strict";

  // Apps Script web app URL (Deploy → Manage deployments → Web app URL, ends in /exec)
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbz5RbZ3xTUj64pTu2QYBWZNG0NoTpdia8TeczVZhEHybwxBnXWHgy87B0fYJGg8sYtKug/exec";

  var MAX_COURSES = 12;
  // VIT Chennai FFCS — every slot on a MONDAY (14 Dec), full day
  var MONDAY = {
    Theory: [["A1", "8:00"], ["F1", "8:55"], ["D1", "9:50"], ["TB1", "10:45"], ["TG1", "11:40"], ["S11", "12:35"],
             ["A2", "2:00"], ["F2", "2:55"], ["D2", "3:50"], ["TB2", "4:45"], ["TG2", "5:40"], ["S3", "6:35"]],
    Lab: [["L1", "8:00"], ["L2", "8:50"], ["L3", "9:50"], ["L4", "10:40"], ["L5", "11:40"], ["L6", "12:30"],
          ["L31", "2:00"], ["L32", "2:50"], ["L33", "3:50"], ["L34", "4:40"], ["L35", "5:40"], ["L36", "6:30"]]
  };
  var THEORY_SLOTS = ("A1 B1 C1 D1 E1 F1 G1 TA1 TB1 TC1 TD1 TE1 TF1 TG1 TAA1 TBB1 TCC1 TDD1 S11 S15 " +
    "A2 B2 C2 D2 E2 F2 G2 TA2 TB2 TC2 TD2 TE2 TF2 TG2 TAA2 TBB2 TCC2 TDD2 S1 S2 S3 S4").split(" ");
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/;
  var REGNO_RE = /^\d{2}[A-Z]{3}\d{4}$/;
  var CODE_RE = /^[A-Z]{3,5}\d{3,4}[A-Z]?$/;
  var FACID_RE = /^[A-Z0-9]{3,12}$/;
  var SCHOOLS = ["SCOPE", "SENSE", "SELECT", "SMEC", "SCE", "SAS", "SSL", "VITBS", "VITSOL", "VFIT"];
  var SCHOOL_OTHER_RE = /^[A-Za-z][A-Za-z0-9 &().,'\/-]{1,59}$/;

  var DEMO = /[?&]demo\b/.test(location.search);
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var state = { creds: null, team: null, member: null, odDate: "14 Dec 2026 (Mon)" };
  var uid = 0;

  // ───────────── storage (best effort) ─────────────
  function store(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }

  // ───────────── API ─────────────
  function api(body) {
    if (DEMO) return demoApi(body);
    if (!ENDPOINT) return Promise.resolve({ ok: false, error: "The form is not connected yet. Please try again later." });
    return fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: "Couldn't reach the server. Check your internet and try again." }; });
  }

  // ───────────── views ─────────────
  function show(id) {
    $$(".view").forEach(function (v) { v.hidden = v.id !== id; });
    window.scrollTo(0, 0);
  }
  function setError(el, msg) { el.textContent = msg || ""; el.hidden = !msg; }
  function busy(btn, on, label) {
    btn.disabled = on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; }
    else if (btn.dataset.label) btn.textContent = btn.dataset.label;
  }
  function initials(name) {
    return name.replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 2)
      .map(function (w) { return w[0].toUpperCase(); }).join("") || "?";
  }

  // ───────────── login ─────────────
  function doLogin(creds, silent) {
    var btn = $("#login-btn");
    if (!silent) busy(btn, true, "Checking…");
    return api({ action: "login", loginId: creds.loginId, password: creds.password }).then(function (res) {
      if (!silent) busy(btn, false);
      if (!res.ok) {
        store("od-creds", null);
        show("view-login");
        setError($("#login-error"), silent ? "" : res.error);
        return;
      }
      state.creds = creds;
      state.team = res.team;
      state.odDate = res.odDate || state.odDate;
      state.readOnly = !!res.readOnly || VIEW_ONLY;
      store("od-creds", creds);
      renderTeam();
      show("view-team");
    });
  }

  $("#login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var loginId = $("#login-id").value.trim().toUpperCase().replace(/\s/g, "");
    var password = $("#login-pw").value.trim().toUpperCase().replace(/\s/g, "");
    if (!loginId || !password) return setError($("#login-error"), "Enter your team Login ID and password.");
    setError($("#login-error"), "");
    doLogin({ loginId: loginId, password: password });
  });

  $("[data-toggle-pw]").addEventListener("click", function () {
    var i = $("#login-pw"), shown = i.type === "text";
    i.type = shown ? "password" : "text";
    this.textContent = shown ? "Show" : "Hide";
    this.setAttribute("aria-label", shown ? "Show password" : "Hide password");
  });

  $$("[data-logout]").forEach(function (b) {
    b.addEventListener("click", function () {
      state = { creds: null, team: null, member: null, odDate: state.odDate };
      store("od-creds", null);
      $("#login-pw").value = "";
      show("view-login");
    });
  });
  $$("[data-back]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (state.member) { state.member.pin = null; state.member.saved = null; }
      renderTeam(); show("view-team");
    });
  });

  // ───────────── team ─────────────
  function renderTeam() {
    var t = state.team;
    $("#team-name").textContent = t.teamName;
    $("#team-meta").textContent = t.loginId + " · " + t.college;
    var list = $("#member-list");
    list.textContent = "";
    t.members.forEach(function (m) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "member";
      var n = m.courses || 0;
      b.innerHTML = '<span class="avatar"></span><span class="member-info"><span class="member-name"></span>' +
        '<span class="status"></span></span><span class="go" aria-hidden="true">→</span>';
      $(".avatar", b).textContent = initials(m.name);
      $(".member-name", b).textContent = m.name;
      var st = $(".status", b);
      if (m.submitted) { st.textContent = "✓ Submitted · " + n + " course" + (n === 1 ? "" : "s") + (state.readOnly ? " · tap to view" : " · tap to edit"); st.classList.add("ok"); }
      else st.textContent = state.readOnly ? "No OD entry on record" : "Not filled yet";
      b.addEventListener("click", function () { openVerify(m); });
      list.appendChild(b);
    });
  }

  // ───────────── verify (last 4 digits of registered phone) ─────────────
  function openVerify(m) {
    state.member = m;
    $("#verify-name").textContent = m.name;
    $("#verify-meta").textContent = state.team.teamName;
    $("#verify-pin").value = "";
    setError($("#verify-error"), "");
    show("view-verify");
    $("#verify-pin").focus();
  }

  $("#verify-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var pin = $("#verify-pin").value.replace(/\D/g, "");
    if (pin.length !== 4) return setError($("#verify-error"), "Enter exactly 4 digits.");
    var btn = $("#verify-btn");
    busy(btn, true, "Checking…");
    api({ action: "member", loginId: state.creds.loginId, password: state.creds.password,
          member: state.member.name, pin: pin }).then(function (res) {
      busy(btn, false);
      if (!res.ok) return setError($("#verify-error"), res.error);
      state.member.pin = pin;
      state.member.saved = res.saved;
      if (state.readOnly) openReview(state.member); else openForm(state.member);
    });
  });

  // ───────────── review (view-only) ─────────────
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function facts(pairs, cls) {
    var dl = el("dl", cls);
    pairs.forEach(function (p) {
      if (!p[1]) return;
      var d = el("div");
      d.appendChild(el("dt", null, p[0]));
      d.appendChild(el("dd", null, p[1]));
      dl.appendChild(d);
    });
    return dl;
  }
  function openReview(m) {
    $("#review-name").textContent = m.name;
    $("#review-meta").textContent = state.team.teamName + " · OD for " + state.odDate;
    var body = $("#review-body");
    body.textContent = "";
    var sv = m.saved;
    if (!sv || !sv.courses || !sv.courses.length) {
      body.appendChild(el("p", "lead rv-empty", "We have no OD entry on record for you. If you need OD for " + state.odDate + ", contact a coordinator."));
      show("view-review");
      return;
    }
    body.appendChild(facts([["Register number", sv.regNo], ["School", sv.school], ["Submitted at", sv.submittedAt],
      ["Courses", String(sv.courses.length)]], "review-facts"));
    var list = el("div", "rv-list");
    sv.courses.forEach(function (c, i) {
      var card = el("div", "card rv-course");
      var h = el("h3", null, "Course " + (i + 1) + " · " + (c.code || "") + " " + (c.name || ""));
      h.appendChild(el("small", null, (c.type || "") + " · " + (c.slot || "")));
      card.appendChild(h);
      card.appendChild(c.sts
        ? facts([["Course type", "STS"], ["STS trainer", c.sts], ["Block & room", c.classNo]], "rv-row")
        : facts([["Faculty name", c.facultyName], ["Faculty ID", c.facultyId], ["Faculty email", c.facultyEmail],
                 ["Faculty mobile", c.facultyPhone || "Not given"]], "rv-row"));
      list.appendChild(card);
    });
    body.appendChild(list);
    show("view-review");
  }

  // ───────────── form ─────────────
  function openForm(m) {
    state.member = m;
    $("#form-name").textContent = m.name;
    $("#form-meta").textContent = state.team.teamName + " · " + (m.saved ? "Editing your submission" : "New submission");
    $("#od-date").textContent = state.odDate;
    $("#reg-no").value = m.saved ? m.saved.regNo : "";
    $("#reg-no").classList.remove("bad");
    setSchool(m.saved ? m.saved.school : "");
    $("#course-list").textContent = "";
    var courses = m.saved && m.saved.courses.length ? m.saved.courses : [null];
    courses.forEach(function (c) { addCourse(c); });
    setError($("#form-error"), "");
    $("#submit-btn").textContent = m.saved ? "Update OD details" : "Submit OD details";
    show("view-form");
  }

  function addCourse(data) {
    var list = $("#course-list");
    if (list.children.length >= MAX_COURSES) return;
    var node = $("#course-tpl").content.firstElementChild.cloneNode(true);
    var id = "c" + (++uid);
    $$("[data-typeseg] input", node).forEach(function (r) { r.name = id + "-type"; });
    $$("[data-byseg] input", node).forEach(function (r) { r.name = id + "-by"; });
    $$("[data-stsseg] input", node).forEach(function (r) { r.name = id + "-sts"; });
    $$("label.field", node).forEach(function (l, i) {
      var input = $("input", l);
      if (input) input.id = id + "-" + i;
    });
    if (data) {
      $$("input[data-f]", node).forEach(function (i) { i.value = data[i.dataset.f] || ""; });
      if (data.type === "Lab") $('[data-typeseg] input[value="Lab"]', node).checked = true;
      if (data.classNo) {
        var br = String(data.classNo).split("-");
        $('input[data-f="block"]', node).value = br[0] || "";
        $('input[data-f="room"]', node).value = br.slice(1).join("-");
      }
      if (data.sts) {
        $('[data-byseg] input[value="sts"]', node).checked = true;
        var t = $('[data-stsseg] input[value="' + data.sts + '"]', node);
        if (t) t.checked = true;
      }
    }
    var slotInput = $('input[data-f="slot"]', node);
    $$("[data-typeseg] input", node).forEach(function (r) {
      r.addEventListener("change", function () { slotInput.value = ""; renderChips(node); });
    });
    $$("[data-byseg] input", node).forEach(function (r) {
      r.addEventListener("change", function () { node.dataset.byManual = "1"; syncBy(node); });
    });
    $$("[data-stsseg] input", node).forEach(function (r) {
      r.addEventListener("change", function () { $("[data-stsseg]", node).classList.toggle("bad", false); });
    });
    // STS course codes (BASTS102, BSTS302P, ...) switch to "STS trainer" automatically
    $('input[data-f="code"]', node).addEventListener("input", function (e) {
      if (node.dataset.byManual) return;
      var sts = /STS/i.test(e.target.value);
      $('[data-byseg] input[value="' + (sts ? "sts" : "faculty") + '"]', node).checked = true;
      syncBy(node);
    });
    syncBy(node);
    slotInput.addEventListener("input", function () { syncChips(node); });
    $("[data-remove]", node).addEventListener("click", function () {
      node.remove();
      renumber();
    });
    list.appendChild(node);
    renderChips(node);
    renumber();
    return node;
  }

  function typeOf(node) { return $("[data-typeseg] input:checked", node).value; }
  function isSts(node) { return $("[data-byseg] input:checked", node).value === "sts"; }
  function part(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function syncBy(node) {
    var sts = isSts(node);
    $("[data-sts-box]", node).hidden = !sts;
    $("[data-fac-box]", node).hidden = sts;
  }

  function renderChips(node) {
    var box = $("[data-chips]", node);
    box.textContent = "";
    MONDAY[typeOf(node)].forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.dataset.slot = s[0];
      b.innerHTML = "<b></b><small></small>";
      $("b", b).textContent = s[0];
      $("small", b).textContent = s[1];
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () { toggleSlot(node, s[0]); });
      box.appendChild(b);
    });
    $('input[data-f="slot"]', node).placeholder = typeOf(node) === "Lab" ? "e.g. L1+L2" : "e.g. A1  or  A1+TA1";
    syncChips(node);
  }

  function slotParts(v) { return v.toUpperCase().replace(/\s/g, "").split("+").filter(Boolean); }

  function toggleSlot(node, slot) {
    var input = $('input[data-f="slot"]', node);
    var parts = slotParts(input.value);
    var i = parts.indexOf(slot);
    if (i === -1) parts.push(slot); else parts.splice(i, 1);
    if (typeOf(node) === "Lab") parts.sort(function (a, b) { return +a.slice(1) - +b.slice(1); });
    input.value = parts.join("+");
    input.classList.remove("bad");
    syncChips(node);
  }

  function syncChips(node) {
    var parts = slotParts($('input[data-f="slot"]', node).value);
    $$(".chip", node).forEach(function (c) { c.setAttribute("aria-pressed", String(parts.indexOf(c.dataset.slot) !== -1)); });
  }

  function renumber() {
    var cards = $$("#course-list .course");
    cards.forEach(function (c, i) {
      $(".course-no", c).textContent = "Course " + (i + 1);
      $("[data-remove]", c).hidden = cards.length === 1;
    });
    $("#add-course").hidden = cards.length >= MAX_COURSES;
  }

  $("#add-course").addEventListener("click", function () {
    var node = addCourse(null);
    if (node) { node.scrollIntoView({ behavior: "smooth", block: "start" }); $('input[data-f="code"]', node).focus({ preventScroll: true }); }
  });

  // ───────────── school ─────────────
  function setSchool(v) {
    v = String(v || "").trim();
    var known = SCHOOLS.indexOf(v.toUpperCase()) !== -1;
    $("#school").value = !v ? "" : known ? v.toUpperCase() : "__other";
    $("#school-other").value = v && !known ? v : "";
    $("#school").classList.remove("bad"); $("#school-other").classList.remove("bad");
    $("#school-other-wrap").hidden = $("#school").value !== "__other";
  }
  $("#school").addEventListener("change", function () {
    var other = this.value === "__other";
    $("#school-other-wrap").hidden = !other;
    if (other) $("#school-other").focus();
  });
  function readSchool() {
    var v = $("#school").value;
    if (v !== "__other") return v;
    return $("#school-other").value.trim().replace(/\s+/g, " ");
  }

  // ───────────── validation ─────────────
  function readCourse(node) {
    var g = function (f) { return $('input[data-f="' + f + '"]', node).value; };
    if (isSts(node)) {
      var t = $("[data-stsseg] input:checked", node);
      return { type: typeOf(node), code: g("code").trim().toUpperCase().replace(/\s/g, ""),
        name: g("name").trim().replace(/\s+/g, " "), slot: g("slot").trim().toUpperCase().replace(/\s/g, ""),
        sts: t ? t.value : "", block: part(g("block")), room: part(g("room")), isSts: true };
    }
    return {
      type: typeOf(node),
      code: g("code").trim().toUpperCase().replace(/\s/g, ""),
      name: g("name").trim().replace(/\s+/g, " "),
      slot: g("slot").trim().toUpperCase().replace(/\s/g, ""),
      facultyName: g("facultyName").trim().replace(/\s+/g, " "),
      facultyId: g("facultyId").trim().toUpperCase().replace(/\s/g, ""),
      facultyEmail: g("facultyEmail").trim().toLowerCase().replace(/(@vit\.ac\.in)\d+$/, "$1"), // directory shows "...@vit.ac.in1423" (email + extension)
      facultyPhone: g("facultyPhone").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "")
    };
  }

  function courseError(c) {
    if (!CODE_RE.test(c.code)) return ["code", "enter a valid course code (e.g. BCSE202L)."];
    if (c.name.length < 2) return ["name", "enter the course name."];
    var parts = c.slot.split("+").filter(Boolean);
    if (!parts.length) return ["slot", "pick or type the slot."];
    for (var i = 0; i < parts.length; i++) {
      var ok = c.type === "Lab" ? /^L([1-9]|[1-5]\d|60)$/.test(parts[i]) : THEORY_SLOTS.indexOf(parts[i]) !== -1;
      if (!ok) return ["slot", '"' + parts[i] + '" is not a valid ' + c.type.toLowerCase() + " slot."];
    }
    if (c.isSts) {
      if (!/^[A-Z0-9]{1,6}$/.test(c.block)) return ["block", "enter the block from VTOP (e.g. AB3)."];
      if (!/^[A-Z0-9]{1,8}$/.test(c.room)) return ["room", "enter the room number from VTOP (e.g. 609)."];
      return c.sts ? null : ["sts", "choose the STS trainer (ETHNUS, FACE or SIXPHRASE)."];
    }
    if (c.facultyName.length < 2) return ["facultyName", "enter the faculty's name."];
    if (!FACID_RE.test(c.facultyId)) return ["facultyId", "enter the faculty's employee ID."];
    if (!EMAIL_RE.test(c.facultyEmail)) return ["facultyEmail", "enter the faculty's email."];
    if (c.facultyPhone && !/^\d{10}$/.test(c.facultyPhone)) return ["facultyPhone", "the faculty's mobile must be 10 digits (or leave it blank if you don't have it)."];
    return null;
  }

  document.addEventListener("input", function (e) { if (e.target.classList) e.target.classList.remove("bad"); });

  $("#od-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var errEl = $("#form-error");
    $$("#od-form input.bad").forEach(function (i) { i.classList.remove("bad"); });
    var regInput = $("#reg-no");
    var regNo = regInput.value.trim().toUpperCase().replace(/\s/g, "");
    if (!REGNO_RE.test(regNo)) {
      regInput.classList.add("bad"); regInput.focus();
      return setError(errEl, "Enter a valid VIT register number (e.g. 24BCE1234).");
    }
    var school = readSchool();
    if (!school) {
      var sEl = $("#school").value === "__other" ? $("#school-other") : $("#school");
      sEl.classList.add("bad"); sEl.focus();
      return setError(errEl, "Choose your school (e.g. SCOPE).");
    }
    if ($("#school").value === "__other") {
      if (SCHOOLS.indexOf(school.toUpperCase()) !== -1) school = school.toUpperCase();
      else if (!SCHOOL_OTHER_RE.test(school)) {
        $("#school-other").classList.add("bad"); $("#school-other").focus();
        return setError(errEl, "Type your school's name (letters only, up to 60 characters).");
      }
    }
    var nodes = $$("#course-list .course"), courses = [], seen = {};
    for (var i = 0; i < nodes.length; i++) {
      var c = readCourse(nodes[i]);
      var err = courseError(c);
      if (!err && seen[c.code + "|" + c.slot]) err = ["code", "this is the same as course " + seen[c.code + "|" + c.slot] + "."];
      if (err) {
        var input = err[0] === "sts" ? $("[data-stsseg]", nodes[i]) : $('input[data-f="' + err[0] + '"]', nodes[i]);
        input.classList.add("bad");
        if (err[0] === "sts") input.scrollIntoView({ behavior: "smooth", block: "center" }); else input.focus();
        return setError(errEl, "Course " + (i + 1) + ": " + err[1]);
      }
      seen[c.code + "|" + c.slot] = i + 1;
      if (c.isSts) { c.classNo = c.block + "-" + c.room; c.block = c.room = undefined; }
      c.isSts = undefined;
      courses.push(c);
    }
    setError(errEl, "");
    var btn = $("#submit-btn");
    busy(btn, true, "Submitting…");
    api({ action: "save", loginId: state.creds.loginId, password: state.creds.password,
          member: state.member.name, pin: state.member.pin, regNo: regNo, school: school, courses: courses }).then(function (res) {
      busy(btn, false);
      if (!res.ok) return setError(errEl, res.error);
      state.member.saved = res.saved;
      state.member.submitted = true;
      state.member.courses = res.saved.courses.length;
      $("#done-text").textContent = state.member.name + " (" + regNo + ", " + school + "): " + courses.length + " course" +
        (courses.length === 1 ? "" : "s") + " saved for " + state.odDate + ". You can log in again any time to update it.";
      show("view-done");
    });
  });

  // ───────────── demo backend (?demo) for testing without the server ─────────────
  function demoApi(b) {
    return new Promise(function (resolve) {
      setTimeout(function () {
        var db = load("od-demo") || {};
        if (b.loginId !== "QLT-DEMO01" || b.password !== "ABCD-EFGH-JKLM") return resolve({ ok: false, error: "Login ID or password is wrong. (Demo: QLT-DEMO01 / ABCD-EFGH-JKLM)" });
        var names = ["Asha Raman", "Karthik S", "Meera Nair"];
        if (b.action === "login") return resolve({ ok: true, odDate: "14 Dec 2026 (Mon)", team: { loginId: b.loginId, teamName: "Demo Team", college: "VIT Chennai", members: names.map(function (n) { return { name: n, submitted: !!db[n], courses: db[n] ? db[n].courses.length : 0 }; }) } });
        if (b.pin !== "1234") return resolve({ ok: false, error: "That doesn't match the phone number you registered with. (Demo: 1234)" });
        if (b.action === "member") return resolve({ ok: true, saved: db[b.member] || null });
        var saved = { regNo: b.regNo, school: b.school, submittedAt: new Date().toLocaleString(), courses: b.courses };
        db[b.member] = saved; store("od-demo", db);
        resolve({ ok: true, saved: saved });
      }, 400);
    });
  }

  // ───────────── start ─────────────
  document.documentElement.classList.remove("no-js");
  // CLOSED: participants only see the "closed" page. VIEW_ONLY: they can log in and check their entry, not edit it.
  var CLOSED = false;
  var VIEW_ONLY = true;
  if (CLOSED) { store("od-creds", null); show("view-closed"); return; }
  if (VIEW_ONLY) {
    $("#view-only-note").hidden = false;
    var intro = $("#view-login .intro");
    $(".eyebrow", intro).textContent = "On-Duty (OD) details";
    $("h1", intro).innerHTML = 'Check your OD for<br><span class="grad">Monday, 14 Dec 2026</span>';
    $(".lead", intro).innerHTML = "OD submissions are closed. Log in to <strong>check</strong> the OD details we have on record for you.";
    $(".steps", intro).innerHTML =
      '<li><span>1</span><div><b>Log in</b> with the team Login ID and password from your registration email.</div></li>' +
      '<li><span>2</span><div><b>Pick your name</b> from your team.</div></li>' +
      '<li><span>3</span><div><b>Confirm it\'s you</b> with the last 4 digits of the phone number you registered with.</div></li>' +
      '<li><span>4</span><div><b>Check every course</b> and its faculty details. If anything is wrong or missing, contact a coordinator.</div></li>';
    $(".hint", intro).textContent = "You can't edit your entry here. Send corrections to a coordinator.";
  }
  var saved = load("od-creds");
  if (saved && saved.loginId) { show("view-login"); doLogin(saved, true); }
  else show("view-login");
})();
