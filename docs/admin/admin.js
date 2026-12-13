/* Quantum-Learn-A-Thon — OD dashboard (coordinators & faculty). Read-only. */
(function () {
  "use strict";

  var ENDPOINT = "https://script.google.com/macros/s/AKfycbz5RbZ3xTUj64pTu2QYBWZNG0NoTpdia8TeczVZhEHybwxBnXWHgy87B0fYJGg8sYtKug/exec";
  var EVENT_LINE = "Quantum-Learn-A-Thon (Round 1), conducted by SCOPE in collaboration with the Tech Researchers Club (TRC), VIT Chennai, on Monday, 14 December 2026";
  var MONDAY_SLOTS = "A1 F1 D1 TB1 TG1 S11 A2 F2 D2 TB2 TG2 S3 L1 L2 L3 L4 L5 L6 L31 L32 L33 L34 L35 L36".split(" ");
  var REFRESH_MS = 120000;
  var DEMO = /[?&]demo\b/.test(location.search);

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var S = {
    token: null, role: null, user: null, rows: [], people: null, generatedAt: "",
    tab: "faculty", sort: { key: "regNo", dir: 1 }, onlyVit: true, showDone: false, timer: null
  };

  // ───────────── helpers ─────────────
  function store(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k === "class") n.className = v;
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uniq(a) { return a.filter(function (v, i) { return v && a.indexOf(v) === i; }); }
  function mostCommon(a) {
    var c = {}, best = "", n = 0;
    a.forEach(function (v) { if (!v) return; c[v] = (c[v] || 0) + 1; if (c[v] > n) { n = c[v]; best = v; } });
    return best;
  }
  function isVit(college) { return /vit|vellore/i.test(college || ""); }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  function slotParts(s) { return String(s || "").toUpperCase().split("+").filter(Boolean); }
  var MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function parseIst(s) { // "13 Dec 2026, 09:05 PM"
    var m = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{1,2}):(\d{2}) ([AP]M)$/.exec(s || "");
    if (!m) return 0;
    var h = (+m[4] % 12) + (m[6] === "PM" ? 12 : 0);
    return Date.UTC(+m[3], MONTHS[m[2]] || 0, +m[1], h, +m[5]);
  }
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function copy(text, html) {
    function fallback() {
      var box = el("div", { contenteditable: "true", style: "position:fixed;left:-9999px;top:0;white-space:pre-wrap" });
      if (html) box.innerHTML = html; else box.textContent = text;
      document.body.appendChild(box);
      var r = document.createRange(); r.selectNodeContents(box);
      var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      sel.removeAllRanges(); box.remove();
      return ok;
    }
    var done = function (ok) { toast(ok ? "Copied — paste it into your email" : "Couldn't copy. Select the text and copy it manually."); };
    try {
      if (html && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        return navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" })
        })]).then(function () { done(true); }, function () { done(fallback()); });
      }
      if (!html && navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallback()); });
      }
    } catch (e) {}
    done(fallback());
  }

  // ───────────── API ─────────────
  function api(body) {
    if (DEMO) return demoApi(body);
    return fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: "Couldn't reach the server. Check your internet and try again." }; });
  }

  function show(id) { $$(".view").forEach(function (v) { v.hidden = v.id !== id; }); }
  function setError(msg) { var e = $("#login-error"); e.textContent = msg || ""; e.hidden = !msg; }

  // ───────────── login / session ─────────────
  $("#login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var u = $("#d-user").value.trim().toLowerCase(), p = $("#d-pw").value.trim().toUpperCase().replace(/\s/g, "");
    if (!u || !p) return setError("Enter your username and password.");
    var btn = $("#login-btn"); btn.disabled = true; btn.textContent = "Checking…";
    api({ action: "dashLogin", username: u, password: p }).then(function (res) {
      btn.disabled = false; btn.textContent = "Log in";
      if (!res.ok) return setError(res.error);
      setError(""); $("#d-pw").value = "";
      S.token = res.token; S.role = res.role; S.user = res.user;
      store("od-dash", { token: res.token, role: res.role, user: res.user });
      fetchData(true);
    });
  });
  $("#d-pw-toggle").addEventListener("click", function () {
    var i = $("#d-pw"), shown = i.type === "text";
    i.type = shown ? "password" : "text"; this.textContent = shown ? "Show" : "Hide";
  });
  $("#logout-btn").addEventListener("click", function () {
    api({ action: "dashLogout", token: S.token });
    logout("");
  });
  function logout(msg) {
    clearInterval(S.timer);
    S.token = null; S.rows = []; S.people = null;
    store("od-dash", null);
    $("#panel").textContent = "";
    show("view-login"); setError(msg);
  }

  function fetchData(first) {
    var btn = $("#refresh-btn");
    btn.disabled = true; btn.textContent = "↻ Loading…";
    return api({ action: "dashData", token: S.token }).then(function (res) {
      btn.disabled = false; btn.textContent = "↻ Refresh";
      if (!res.ok) {
        if (res.expired || first) return logout(res.error);
        return toast(res.error);
      }
      S.role = res.role; S.user = res.user;
      S.rows = (res.rows || []).map(norm);
      S.people = res.people || null;
      S.generatedAt = res.generatedAt;
      if (first) {
        show("view-dash");
        $$("[data-coord]").forEach(function (b) { b.hidden = S.role !== "coordinator"; });
        if (S.tab === "pending" && S.role !== "coordinator") S.tab = "faculty";
        clearInterval(S.timer);
        S.timer = setInterval(function () { if (!document.hidden && S.token) fetchData(false); }, REFRESH_MS);
      }
      buildOptions();
      render();
    });
  }
  $("#refresh-btn").addEventListener("click", function () { fetchData(false); });

  function norm(r) {
    r.facultyId = String(r.facultyId || "").toUpperCase();
    r.facultyEmail = String(r.facultyEmail || "").toLowerCase();
    r.code = String(r.code || "").toUpperCase();
    if (r.facultyPhone === "Not available") r.facultyPhone = "";
    r.sts = r.facultyId.indexOf("STS-") === 0 ? r.facultyId.slice(4) : "";
    if (r.sts) { r.facultyEmail = ""; r.facultyPhone = ""; }
    r.school = String(r.school || "").trim();
    r.slot = String(r.slot || "").toUpperCase();
    r.facKey = r.facultyId || r.facultyEmail || ("?" + r.facultyName);
    r.hay = [r.regNo, r.name, r.school, r.team, r.college, r.email, r.phone, r.code, r.course, r.slot, r.type,
      r.facultyName, r.facultyId, r.facultyEmail, r.facultyPhone, r.classNo].join(" ").toLowerCase();
    return r;
  }

  // ───────────── filters ─────────────
  function facultyGroups(rows) {
    var g = {}, order = [];
    rows.forEach(function (r) {
      if (r.sts) return;
      if (!g[r.facKey]) { g[r.facKey] = { key: r.facKey, rows: [] }; order.push(r.facKey); }
      g[r.facKey].rows.push(r);
    });
    return order.map(function (k) {
      var x = g[k], rs = x.rows;
      x.names = uniq(rs.map(function (r) { return r.facultyName; }));
      x.emails = uniq(rs.map(function (r) { return r.facultyEmail; }));
      x.phones = uniq(rs.map(function (r) { return r.facultyPhone; }));
      x.name = mostCommon(rs.map(function (r) { return r.facultyName; }));
      x.email = mostCommon(rs.map(function (r) { return r.facultyEmail; }));
      x.phone = mostCommon(rs.map(function (r) { return r.facultyPhone; }));
      x.id = rs[0].facultyId;
      x.students = uniq(rs.map(function (r) { return r.email || r.regNo; })).length;
      return x;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function fillSelect(sel, items, allLabel) {
    var cur = sel.value;
    sel.textContent = "";
    sel.appendChild(el("option", { value: "", text: allLabel }));
    items.forEach(function (it) { sel.appendChild(el("option", { value: it[0], text: it[1] })); });
    sel.value = items.some(function (it) { return it[0] === cur; }) ? cur : "";
  }

  function buildOptions() {
    fillSelect($("#f-faculty"), facultyGroups(S.rows).map(function (g) {
      return [g.key, g.name + (g.id ? " · " + g.id : "") + " (" + g.rows.length + ")"];
    }), "All faculty");
    var codes = {};
    S.rows.forEach(function (r) { if (!codes[r.code]) codes[r.code] = r.course; });
    fillSelect($("#f-code"), Object.keys(codes).sort().map(function (c) { return [c, c + " · " + codes[c]]; }), "All courses");
    var slots = uniq([].concat.apply([], S.rows.map(function (r) { return slotParts(r.slot); }))).sort(function (a, b) {
      var la = a[0] === "L", lb = b[0] === "L";
      if (la !== lb) return la ? 1 : -1;
      return la ? +a.slice(1) - +b.slice(1) : a.localeCompare(b, "en", { numeric: true });
    });
    fillSelect($("#f-slot"), slots.map(function (s) { return [s, s]; }), "All");
    var schools = uniq(S.rows.map(function (r) { return r.school || "(not given)"; })).sort();
    fillSelect($("#f-school"), schools.map(function (s) { return [s, s]; }), "All");
  }

  function filters() {
    return { q: $("#f-q").value.trim().toLowerCase(), fac: $("#f-faculty").value, code: $("#f-code").value,
      slot: $("#f-slot").value, type: $("#f-type").value, school: $("#f-school").value };
  }
  function filtered() {
    var f = filters(), words = f.q.split(/\s+/).filter(Boolean);
    return S.rows.filter(function (r) {
      if (f.fac && r.facKey !== f.fac) return false;
      if (f.code && r.code !== f.code) return false;
      if (f.slot && slotParts(r.slot).indexOf(f.slot) === -1) return false;
      if (f.type && r.type !== f.type) return false;
      if (f.school && (r.school || "(not given)") !== f.school) return false;
      for (var i = 0; i < words.length; i++) if (r.hay.indexOf(words[i]) === -1) return false;
      return true;
    });
  }
  ["#f-q", "#f-faculty", "#f-code", "#f-slot", "#f-type", "#f-school"].forEach(function (s) {
    $(s).addEventListener(s === "#f-q" ? "input" : "change", render);
  });
  $("#f-clear").addEventListener("click", function () {
    ["#f-q", "#f-faculty", "#f-code", "#f-slot", "#f-type", "#f-school"].forEach(function (s) { $(s).value = ""; });
    render();
  });

  // ───────────── tabs ─────────────
  $$("[data-tab]").forEach(function (b) {
    b.addEventListener("click", function () { S.tab = b.dataset.tab; render(); });
  });

  // ───────────── render ─────────────
  function render() {
    $$("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === S.tab)); });
    $("#dash-meta").textContent = "Signed in as " + S.user + " (" + S.role + ") · updated " + S.generatedAt;
    renderStats();
    var issues = findIssues(S.rows);
    var badge = $("#checks-badge");
    badge.textContent = issues.count; badge.hidden = !issues.count;
    $("#filters").hidden = S.tab === "pending" || S.tab === "checks";
    var panel = $("#panel");
    panel.textContent = "";
    if (S.tab === "faculty") renderFaculty(panel);
    else if (S.tab === "all") renderAll(panel);
    else if (S.tab === "pending") renderPending(panel);
    else if (S.tab === "sts") renderSts(panel);
    else renderChecks(panel, issues);
  }

  function renderStats() {
    var students = uniq(S.rows.map(function (r) { return r.email || r.regNo; })).length;
    var latest = S.rows.reduce(function (m, r) { return parseIst(r.submittedAt) > parseIst(m) ? r.submittedAt : m; }, "");
    var items = [[students, "students submitted"], [S.rows.length, "class entries"],
      [facultyGroups(S.rows).length, "faculty"], [latest ? latest.replace(/^\d{1,2} \w{3} \d{4}, /, "") : "—", "last submission" + (latest ? " (" + latest.slice(0, 6) + ")" : "")]];
    if (S.people) {
      var vit = S.people.filter(function (p) { return isVit(p.college); });
      items.splice(1, 0, [vit.filter(function (p) { return !p.submitted; }).length, "VIT students not submitted"]);
    }
    var box = $("#stats"); box.textContent = "";
    items.forEach(function (it) { box.appendChild(el("div", { class: "stat" }, [el("b", { text: String(it[0]) }), el("span", { text: it[1] })])); });
  }

  function emptyState(panel, msg) { panel.appendChild(el("div", { class: "card empty", text: msg })); }

  function byStudent(a, b) { return a.regNo.localeCompare(b.regNo) || a.code.localeCompare(b.code); }

  // By faculty
  function renderFaculty(panel) {
    var all = filtered(), stsCount = all.filter(function (r) { return r.sts; }).length;
    var rows = all.filter(function (r) { return !r.sts; });
    if (!S.rows.length) return emptyState(panel, "No OD submissions yet. They appear here as students submit.");
    if (!rows.length) return emptyState(panel, stsCount ? "Only STS entries match these filters. See the STS tab." : "No entries match these filters.");
    var groups = facultyGroups(rows);
    var emails = uniq(groups.map(function (g) { return g.email; }));
    panel.appendChild(el("div", { class: "panel-head" }, [
      el("p", { text: groups.length + " faculty" + " · " + plural(rows.length, "class entry").replace("entrys", "entries") +
        (stsCount ? " · " + stsCount + " STS " + (stsCount === 1 ? "entry is" : "entries are") + " in the STS tab" : "") }),
      el("div", { class: "panel-actions" }, [
        el("button", { class: "btn ghost sm", type: "button", text: "Copy all faculty emails (" + emails.length + ")",
          onclick: function () { copy(emails.join(", ")); } })
      ])
    ]));
    groups.forEach(function (g) { panel.appendChild(facultyCard(g)); });
  }

  function facultyCard(g) {
    var rows = g.rows.slice().sort(byStudent);
    var meta = el("div", { class: "fac-meta" }, [
      el("span", null, [el("span", { class: "k", text: "ID " }), g.id || "—"]),
      el("span", null, [el("span", { class: "k", text: "Email " }), g.email ? el("a", { href: "mailto:" + g.email, text: g.email }) : "—"]),
      el("span", null, [el("span", { class: "k", text: "Mobile " }), g.phone ? el("a", { href: "tel:" + g.phone, text: g.phone }) : "Not available"]),
      el("span", null, [el("span", { class: "k", text: "Students " }), String(g.students)])
    ]);
    var warn = [];
    if (g.names.length > 1) warn.push("names: " + g.names.join(" / "));
    if (g.emails.length > 1) warn.push("emails: " + g.emails.join(" / "));
    if (g.phones.length > 1) warn.push("mobiles: " + g.phones.join(" / "));
    var head = el("div", { class: "fac-head" }, [
      el("div", { style: "min-width:0;flex:1 1 320px" }, [
        el("h2", { class: "fac-name", text: g.name || "(no name)" }), meta,
        warn.length ? el("p", { class: "warn", text: "Students typed different details for this faculty ID — " + warn.join("; ") + ". The most common value is shown." }) : null
      ]),
      el("div", { class: "panel-actions" }, [
        el("button", { class: "btn primary sm", type: "button", text: "Copy for email", onclick: function () { copyFacultyEmail(g, rows); } }),
        el("button", { class: "btn ghost sm", type: "button", text: "Copy faculty email", onclick: function () { copy(g.email); } })
      ])
    ]);
    var cols = [["#", null], ["Reg no", "regNo", "mono"], ["Student", "name"], ["School", "school"], ["Course", "code", "mono"], ["Course name", "course"],
      ["Slot", "slot", "mono"], ["Type", "type"], ["Team", "team"], ["Student email", "email"]];
    return el("div", { class: "card fac" }, [head, table(cols, rows, true)]);
  }

  function copyFacultyEmail(g, rows) {
    var greet = "Dear " + (g.name || "Sir/Madam") + ",";
    var intro = "The following students took part in " + EVENT_LINE + ". Kindly grant them On-Duty (OD) attendance for your class(es) during the event.";
    var text = greet + "\n\n" + intro + "\n\n" + rows.map(function (r, i) {
      return (i + 1) + ". " + r.regNo + " - " + r.name + (r.school ? " (" + r.school + ")" : "") + " - " + r.code + " " + r.course + " (" + r.type + ") - Slot " + r.slot;
    }).join("\n") + "\n\nThank you.\n";
    var td = 'style="border:1px solid #999;padding:4px 8px;text-align:left"';
    var html = "<p>" + esc(greet) + "</p><p>" + esc(intro) + "</p>" +
      '<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px"><thead><tr>' +
      ["S.No", "Reg. No.", "Student name", "School", "Course code", "Course name", "Type", "Slot"].map(function (h) { return "<th " + td + ">" + h + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r, i) {
        return "<tr>" + [i + 1, r.regNo, r.name, r.school, r.code, r.course, r.type, r.slot].map(function (v) { return "<td " + td + ">" + esc(v) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table><p>Thank you.</p>";
    copy(text, html);
  }

  // Generic table
  var LABEL = {};
  function table(cols, rows, numbered, sortable) {
    var thead = el("tr", null, cols.map(function (c) {
      var th = el("th", { text: c[0] });
      if (sortable && c[1]) {
        th.dataset.sort = c[1];
        if (S.sort.key === c[1]) th.appendChild(el("span", { class: "arrow", text: S.sort.dir > 0 ? "▲" : "▼" }));
        th.addEventListener("click", function () {
          S.sort = { key: c[1], dir: S.sort.key === c[1] ? -S.sort.dir : 1 }; render();
        });
      }
      return th;
    }));
    var tbody = el("tbody", null, rows.map(function (r, i) {
      return el("tr", null, cols.map(function (c) {
        if (!c[1]) return el("td", { class: "mono", text: numbered ? String(i + 1) : "" });
        var v = r[c[1]];
        if (c[1] === "facultyPhone" && !v) v = "Not available";
        if (c[1] === "type") return el("td", null, [el("span", { class: "tag" + (v === "Lab" ? " lab" : ""), text: v })]);
        if (c[1] === "submitted") return el("td", null, [el("span", { class: "tag " + (v ? "ok" : "no"), text: v ? "Submitted" : "Not yet" })]);
        return el("td", { class: c[2] || "", text: v == null ? "" : String(v) });
      }));
    }));
    return el("div", { class: "table-wrap" }, [el("table", null, [el("thead", null, [thead]), tbody])]);
  }

  // All entries
  var ALL_COLS = [["Reg no", "regNo", "mono"], ["Student", "name"], ["School", "school"], ["Team", "team"], ["College", "college"],
    ["Course", "code", "mono"], ["Course name", "course"], ["Type", "type"], ["Slot", "slot", "mono"],
    ["Faculty", "facultyName"], ["Faculty ID", "facultyId", "mono"], ["Faculty email", "facultyEmail"],
    ["Faculty mobile", "facultyPhone", "mono"], ["Block & room (STS)", "classNo", "mono"], ["Student email", "email"], ["Student phone", "phone", "mono"],
    ["Submitted at", "submittedAt", "nowrap"]];
  function sortRows(rows) {
    var k = S.sort.key, d = S.sort.dir;
    return rows.slice().sort(function (a, b) {
      var x = k === "submittedAt" ? parseIst(a[k]) - parseIst(b[k]) : String(a[k] || "").localeCompare(String(b[k] || ""), "en", { numeric: true });
      return (x || byStudent(a, b)) * d;
    });
  }
  function renderAll(panel) {
    var rows = sortRows(filtered());
    if (!S.rows.length) return emptyState(panel, "No OD submissions yet.");
    panel.appendChild(el("div", { class: "panel-head" }, [
      el("p", { text: plural(rows.length, "entry").replace("entrys", "entries") + " · click a column to sort" }),
      el("div", { class: "panel-actions" }, [
        el("button", { class: "btn ghost sm", type: "button", text: "Copy table", onclick: function () { copyTable(ALL_COLS, rows); } }),
        el("button", { class: "btn ghost sm", type: "button", text: "Download CSV (Excel)", onclick: function () { csv(ALL_COLS, rows, "od-entries"); } })
      ])
    ]));
    if (!rows.length) return emptyState(panel, "No entries match these filters.");
    panel.appendChild(el("div", { class: "card fac" }, [table(ALL_COLS, rows, false, true)]));
  }

  function copyTable(cols, rows) {
    var text = [cols.map(function (c) { return c[0]; }).join("\t")].concat(rows.map(function (r) {
      return cols.map(function (c) { return String(r[c[1]] == null ? "" : r[c[1]]).replace(/\s+/g, " "); }).join("\t");
    })).join("\n");
    var td = 'style="border:1px solid #999;padding:4px 8px;text-align:left"';
    var html = '<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px"><tr>' +
      cols.map(function (c) { return "<th " + td + ">" + esc(c[0]) + "</th>"; }).join("") + "</tr>" +
      rows.map(function (r) { return "<tr>" + cols.map(function (c) { return "<td " + td + ">" + esc(r[c[1]]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</table>";
    copy(text, html);
  }

  function csv(cols, rows, name) {
    var q = function (v) {
      var s = String(v == null ? "" : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s; // no formulas in Excel
      return '"' + s.replace(/"/g, '""') + '"';
    };
    var body = [cols.map(function (c) { return q(c[0]); }).join(",")].concat(rows.map(function (r) {
      return cols.map(function (c) {
        if (c[1] === "submitted") return q(r.submitted ? "Submitted" : "Not yet");
        if (c[1] === "facultyPhone" && !r[c[1]]) return q("Not available");
        return q(r[c[1]]);
      }).join(",");
    })).join("\r\n");
    var url = URL.createObjectURL(new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" }));
    var a = el("a", { href: url, download: name + "-" + new Date().toISOString().slice(0, 10) + ".csv" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast("Downloaded " + plural(rows.length, "row"));
  }

  // STS (external trainers: lists are sent manually)
  var STS_TRAINERS = ["ETHNUS", "FACE", "SIXPHRASE"];
  var STS_COLS = [["#", null], ["Block & room", "classNo", "mono"], ["Reg no", "regNo", "mono"], ["Student", "name"], ["School", "school"], ["Course", "code", "mono"],
    ["Course name", "course"], ["Slot", "slot", "mono"], ["Type", "type"], ["Team", "team"]];
  function renderSts(panel) {
    var rows = filtered().filter(function (r) { return r.sts; }).sort(function (a, b) {
      return String(a.classNo || "").localeCompare(String(b.classNo || "")) || byStudent(a, b); });
    var trainers = uniq(STS_TRAINERS.concat(rows.map(function (r) { return r.sts; })));
    var allCols = [["Trainer", "sts"]].concat(STS_COLS.slice(1));
    panel.appendChild(el("div", { class: "panel-head" }, [
      el("p", { text: plural(rows.length, "STS entry").replace("entrys", "entries") + " · ETHNUS, FACE and SIXPHRASE are external, so send these lists manually" }),
      el("div", { class: "panel-actions" }, [
        el("button", { class: "btn ghost sm", type: "button", text: "Download all STS (CSV)",
          onclick: function () { csv(allCols, rows.slice().sort(function (a, b) { return a.sts.localeCompare(b.sts); }), "od-sts-all"); } })
      ])
    ]));
    if (!S.rows.some(function (r) { return r.sts; })) return emptyState(panel, "No STS entries yet. They appear here when students pick an STS trainer.");
    trainers.forEach(function (t) {
      var rs = rows.filter(function (r) { return r.sts === t; });
      var students = uniq(rs.map(function (r) { return r.email || r.regNo; })).length;
      var classes = uniq(rs.map(function (r) { return r.classNo; })).length;
      var head = el("div", { class: "fac-head" }, [
        el("div", { style: "min-width:0;flex:1 1 320px" }, [
          el("h2", { class: "fac-name", text: t }),
          el("div", { class: "fac-meta" }, [
            el("span", null, [el("span", { class: "k", text: "STS trainer · " }), "external, no VIT faculty ID / email"]),
            el("span", null, [el("span", { class: "k", text: "Students " }), String(students)]),
            el("span", null, [el("span", { class: "k", text: "Rooms " }), String(classes)])
          ])
        ]),
        el("div", { class: "panel-actions" }, rs.length ? [
          el("button", { class: "btn primary sm", type: "button", text: "Copy table", onclick: function () { copyTable(STS_COLS.slice(1), rs); } }),
          el("button", { class: "btn ghost sm", type: "button", text: "Download CSV", onclick: function () { csv(STS_COLS.slice(1), rs, "od-sts-" + t.toLowerCase()); } })
        ] : [])
      ]);
      panel.appendChild(el("div", { class: "card fac" }, [head, rs.length ? table(STS_COLS, rs, true) : el("p", { class: "hint", text: "No students for " + t + (filtered().length !== S.rows.length ? " with these filters." : " yet.") })]));
    });
  }

  // Not submitted (coordinators)
  var PEOPLE_COLS = [["#", null], ["Student", "name"], ["Team", "team"], ["College", "college"], ["Email", "email"], ["Phone", "phone", "mono"], ["Status", "submitted"]];
  function renderPending(panel) {
    if (!S.people) return emptyState(panel, "Only coordinators can see this.");
    var all = S.people.filter(function (p) { return !S.onlyVit || isVit(p.college); });
    var pending = all.filter(function (p) { return !p.submitted; });
    var shown = (S.showDone ? all : pending).slice().sort(function (a, b) { return a.team.localeCompare(b.team) || a.name.localeCompare(b.name); });
    var emails = uniq(pending.map(function (p) { return p.email; }));
    panel.appendChild(el("div", { class: "panel-head" }, [
      el("p", { text: (all.length - pending.length) + " of " + all.length + (S.onlyVit ? " VIT" : "") + " participants have submitted · " + pending.length + " not yet" }),
      el("div", { class: "panel-actions" }, [
        el("label", { class: "check-row" }, [el("input", { type: "checkbox", checked: S.onlyVit, onchange: function () { S.onlyVit = this.checked; render(); } }), "Only VIT colleges"]),
        el("label", { class: "check-row" }, [el("input", { type: "checkbox", checked: S.showDone, onchange: function () { S.showDone = this.checked; render(); } }), "Show submitted too"]),
        el("button", { class: "btn ghost sm", type: "button", text: "Copy emails of not submitted (" + emails.length + ")", onclick: function () { copy(emails.join(", ")); } }),
        el("button", { class: "btn ghost sm", type: "button", text: "Download CSV", onclick: function () { csv(PEOPLE_COLS.slice(1), shown, "od-status"); } })
      ])
    ]));
    if (!shown.length) return emptyState(panel, "Everyone here has submitted.");
    panel.appendChild(el("div", { class: "card fac" }, [table(PEOPLE_COLS, shown, true)]));
  }

  // Data checks
  function findIssues(rows) {
    var list = [];
    facultyGroups(rows).forEach(function (g) {
      var d = [];
      if (g.names.length > 1) d.push("names " + g.names.join(" / "));
      if (g.emails.length > 1) d.push("emails " + g.emails.join(" / "));
      if (g.phones.length > 1) d.push("mobiles " + g.phones.join(" / "));
      if (d.length) list.push(["Faculty " + (g.id || g.key) + " has different details", d.join("; ")]);
    });
    var byEmail = {};
    rows.forEach(function (r) { if (r.facultyEmail) (byEmail[r.facultyEmail] = byEmail[r.facultyEmail] || []).push(r.facultyId); });
    Object.keys(byEmail).forEach(function (e) {
      var ids = uniq(byEmail[e]);
      if (ids.length > 1) list.push(["Faculty email " + e + " is used with different IDs", ids.join(" / ")]);
    });
    facultyGroups(rows).forEach(function (g) {
      if (!g.phones.length) list.push(["No mobile number for " + (g.name || g.key) + (g.id ? " (" + g.id + ")" : ""),
        "None of their " + plural(g.students, "student") + " knew it. Get it from the department if the faculty coordinator needs to call."]);
    });
    rows.forEach(function (r) {
      if (!r.sts && /STS/.test(r.code)) list.push([r.name + " (" + r.regNo + "): " + r.code + " looks like an STS course",
        "It was entered with faculty " + (r.facultyName || "?") + " (" + (r.facultyId || "?") + "). If it is taught by ETHNUS / FACE / SIXPHRASE, ask them to resubmit with \"STS trainer\"."]);
    });
    var noSchool = {};
    rows.forEach(function (r) { if (!r.school) noSchool[r.email || r.regNo] = r; });
    Object.keys(noSchool).forEach(function (k) {
      var r = noSchool[k];
      list.push([r.name + " (" + r.regNo + ") has no school", "Submitted before the School field was added. Ask them to log in and submit again, or add it in the OD Sheet."]);
    });
    var byStu = {};
    rows.forEach(function (r) { (byStu[r.email || r.regNo] = byStu[r.email || r.regNo] || []).push(r); });
    Object.keys(byStu).forEach(function (k) {
      var seen = {};
      byStu[k].forEach(function (r) {
        slotParts(r.slot).forEach(function (s) {
          if (seen[s] && seen[s] !== r.code) list.push([byStu[k][0].name + " (" + byStu[k][0].regNo + ") has two courses in slot " + s, seen[s] + " and " + r.code]);
          seen[s] = r.code;
        });
      });
    });
    rows.forEach(function (r) {
      var parts = slotParts(r.slot);
      if (parts.length && !parts.some(function (s) { return MONDAY_SLOTS.indexOf(s) !== -1; }))
        list.push([r.name + " (" + r.regNo + "): " + r.code + " slot " + r.slot + " has no class on Monday", "None of these slots meet on Monday, so there may be nothing to excuse. Check with the student."]);
      if (r.facultyEmail && !/@vit\.ac\.in$/.test(r.facultyEmail)) list.push([r.name + " (" + r.regNo + "): faculty email isn't @vit.ac.in", r.facultyName + " · " + r.facultyEmail]);
    });
    return { list: list, count: list.length };
  }
  function renderChecks(panel, issues) {
    panel.appendChild(el("div", { class: "panel-head" }, [el("p", { text: issues.count ? plural(issues.count, "thing") + " to double-check. These are warnings, not errors." : "" })]));
    if (!issues.count) return emptyState(panel, "No problems found in the submitted data.");
    panel.appendChild(el("div", { class: "card issue" }, [el("ul", null, issues.list.map(function (it) {
      return el("li", null, [el("b", { text: it[0] }), el("br"), el("span", { style: "color:var(--dim)", text: it[1] })]);
    }))]));
  }

  // ───────────── demo data (?demo, login demo / demo) ─────────────
  function demoApi(b) {
    return new Promise(function (resolve) {
      setTimeout(function () {
        if (b.action === "dashLogin") return resolve(b.username === "demo" && b.password === "DEMO"
          ? { ok: true, token: "x".repeat(64), role: "coordinator", user: "demo" } : { ok: false, error: "Wrong username or password. (Demo: demo / demo)" });
        if (b.action === "dashLogout") return resolve({ ok: true });
        var F = [["Dr. Ravi Kumar", "51234", "ravi.kumar@vit.ac.in", "9876543210"], ["Dr. Priya S", "52345", "priya.s@vit.ac.in", "9876500001"],
          ["Dr. Anand M", "53456", "anand.m@vit.ac.in", "Not available"]];
        var C = [["BCSE202L", "Data Structures and Algorithms", "Theory", "A1+TA1", 0], ["BCSE202P", "Data Structures and Algorithms Lab", "Lab", "L1+L2", 1],
          ["BMAT201L", "Complex Variables and Linear Algebra", "Theory", "F1+TF1", 2], ["BCSE306L", "Artificial Intelligence", "Theory", "D2", 0]];
        var studs = [["24BCE1080", "Asha Raman", "SnackOverflow"], ["24BCE1101", "Karthik S", "SnackOverflow"], ["24BAI1144", "Prabodh Chandra", "Fernandoisfasterthanyou"],
          ["24BPS1094", "Bhaskar Reddy", "Fernandoisfasterthanyou"], ["25BCE1022", "Meera Nair", "Qubits"]];
        var rows = [];
        studs.forEach(function (s, i) {
          C.slice(0, 2 + (i % 3)).forEach(function (c, j) {
            var f = F[c[4]].slice();
            if (i === 4 && c[4] === 0) f[0] = "Ravi Kumar R"; // spelling variant
            rows.push({ submittedAt: "13 Dec 2026, 0" + (i + 1) + ":1" + j + " PM", regNo: s[0], name: s[1], school: ["SCOPE", "SCOPE", "SENSE", "SCOPE", ""][i], team: s[2], college: "VIT Chennai",
              email: s[1].toLowerCase().replace(/\W+/g, ".") + "@vitstudent.ac.in", phone: "90000000" + i + j, courseNo: String(j + 1),
              type: c[2], code: c[0], course: c[1], slot: c[3], facultyName: f[0], facultyId: f[1], facultyEmail: f[2], facultyPhone: f[3] });
          });
        });
        rows.push({ submittedAt: "13 Dec 2026, 07:30 PM", regNo: "24BCE1080", name: "Asha Raman", school: "SCOPE", team: "SnackOverflow", college: "VIT Chennai",
          email: "asha.raman@vitstudent.ac.in", phone: "9000000099", courseNo: "9", type: "Theory", code: "BSTS302P", course: "Competitive Coding",
          slot: "TG1", classNo: "AB3-609", facultyName: "FACE", facultyId: "STS-FACE", facultyEmail: "Not applicable (STS)", facultyPhone: "Not available" });
        resolve({ ok: true, role: "coordinator", user: "demo", odDate: "14 Dec 2026 (Mon)", generatedAt: new Date().toLocaleString(), rows: rows,
          people: studs.map(function (s) { return { name: s[1], team: s[2], college: "VIT Chennai", email: s[1].toLowerCase().replace(/\W+/g, ".") + "@vitstudent.ac.in", phone: "9000000000", submitted: true }; })
            .concat([{ name: "Rahul V", team: "Qubits", college: "VIT Chennai", email: "rahul.v@vitstudent.ac.in", phone: "9000000009", submitted: false },
              { name: "Outside Student", team: "Other", college: "SRM", email: "x@srm.edu", phone: "9000000010", submitted: false }]) });
      }, 300);
    });
  }

  // ───────────── start ─────────────
  var saved = load("od-dash");
  if (saved && saved.token) { S.token = saved.token; S.role = saved.role; S.user = saved.user; fetchData(true); }
  else show("view-login");
})();
