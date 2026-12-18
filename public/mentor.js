// MentorLine mentor queue. No inline scripts (strict CSP); all text goes through textContent.
(function () {
  "use strict";
  const CSRF = { "x-mentorline-csrf": "1", "content-type": "application/json" };

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const err = document.getElementById("login-error");
      err.textContent = "";
      const passcode = document.getElementById("passcode").value;
      const res = await fetch("/mentor/login", { method: "POST", headers: CSRF, body: JSON.stringify({ passcode }) });
      if (res.ok) location.reload();
      else err.textContent = res.status === 429 ? "Too many tries. Wait a minute." : "Wrong passcode.";
    });
    return;
  }

  const tbody = document.getElementById("tickets");
  const emptyEl = document.getElementById("empty");
  const statusEl = document.getElementById("status");
  const nameInput = document.getElementById("mentor-name");
  const simNote = document.getElementById("sim-note");
  const tickets = new Map();
  const fresh = new Map(); // code -> time it arrived live, for a brief highlight
  const baseTitle = document.title;
  const URG = { high: 0, medium: 1, low: 2 };
  const ST = { open: 0, claimed: 1, resolved: 2, cancelled: 3 };

  nameInput.value = localStorage.getItem("mentorName") || "";
  nameInput.addEventListener("change", () => localStorage.setItem("mentorName", nameInput.value.trim()));
  document.getElementById("logout").addEventListener("click", async () => {
    await fetch("/mentor/logout", { method: "POST", headers: CSRF, body: "{}" });
    location.reload();
  });

  function age(iso) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return min < 1 ? "just now" : min + " min ago";
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  async function act(code, action) {
    const mentor = nameInput.value.trim();
    if (!mentor) {
      alert("Type your name first, so the team knows who is coming.");
      nameInput.focus();
      return;
    }
    const res = await fetch("/mentor/api/tickets/" + encodeURIComponent(code) + "/" + action, {
      method: "POST", headers: CSRF, body: JSON.stringify({ mentor }),
    });
    if (res.status === 401) return location.reload();
    const body = await res.json().catch(() => ({}));
    if (body.ticket) tickets.set(body.ticket.code, body.ticket);
    if (!res.ok) alert(body.error || "That didn't work.");
    render();
  }

  function render() {
    const rows = [...tickets.values()]
      .filter((t) => t.status === "open" || t.status === "claimed")
      .sort((a, b) => ST[a.status] - ST[b.status] || URG[a.urgency] - URG[b.urgency] || a.createdAt.localeCompare(b.createdAt));
    simNote.hidden = ![...tickets.values()].some((t) => t.source === "simulated");
    const waiting = rows.filter((t) => t.status === "open");
    document.getElementById("n-waiting").textContent = String(waiting.length);
    document.getElementById("n-high").textContent = String(waiting.filter((t) => t.urgency === "high").length);
    document.getElementById("n-claimed").textContent = String(rows.length - waiting.length);
    const oldest = waiting.reduce((m, t) => (!m || t.createdAt < m ? t.createdAt : m), "");
    document.getElementById("oldest").textContent = oldest ? age(oldest).replace(" ago", "") : "–";
    // The waiting count in the tab title, so a mentor sees new requests from another tab.
    document.title = waiting.length ? "(" + waiting.length + ") " + baseTitle : baseTitle;
    tbody.replaceChildren();
    emptyEl.hidden = rows.length > 0;
    for (const t of rows) {
      const tr = el("tr", (t.urgency === "high" && t.status === "open" ? "row-high " : "") + (Date.now() - (fresh.get(t.code) || 0) < 6000 ? "fresh" : ""));
      tr.appendChild(el("td", "code", t.code));
      tr.appendChild(el("td", "", String(t.tableNo)));
      tr.appendChild(el("td", "", t.issue));
      const u = el("td"); u.appendChild(el("span", "badge u-" + t.urgency, t.urgency)); tr.appendChild(u);
      const s = el("td");
      s.appendChild(el("span", "badge src-" + t.source, t.source === "phone" ? "REAL CALL" : "SIMULATED"));
      tr.appendChild(s);
      tr.appendChild(el("td", "st", age(t.createdAt)));
      tr.appendChild(el("td", "st", t.status === "claimed" ? "claimed by " + (t.mentor || "?") : "waiting"));
      const a = el("td");
      if (t.status === "open") {
        const b = el("button", "primary", "Claim");
        b.addEventListener("click", () => act(t.code, "claim"));
        a.appendChild(b);
      }
      const r = el("button", "", "Resolve");
      r.addEventListener("click", () => act(t.code, "resolve"));
      a.appendChild(r);
      tr.appendChild(a);
      tbody.appendChild(tr);
    }
  }

  async function load() {
    const res = await fetch("/mentor/api/tickets");
    if (res.status === 401) return location.reload();
    const body = await res.json();
    tickets.clear();
    for (const t of body.tickets) tickets.set(t.code, t);
    render();
  }

  function stream() {
    const es = new EventSource("/mentor/api/stream");
    es.addEventListener("open", () => { statusEl.textContent = "live"; statusEl.className = "status live"; });
    es.addEventListener("ticket", (ev) => {
      const t = JSON.parse(ev.data);
      if (!tickets.has(t.code)) fresh.set(t.code, Date.now());
      tickets.set(t.code, t);
      render();
    });
    es.addEventListener("error", () => { statusEl.textContent = "reconnecting…"; statusEl.className = "status"; });
  }

  load().then(stream);
  // The live stream covers calls handled by this server. A periodic reload also picks up
  // tickets written by another process (e.g. the simulator CLI with --db) and refreshes ages.
  setInterval(() => load().catch(() => {}), 30000);
})();
