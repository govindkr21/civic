// Shared header, footer and bottom tabs, settings placeholders, and the two forms.
(() => {
  const cfg = window.CV_CONFIG || {};
  const page = location.pathname.split("/").pop().replace(".html", "") || "index";
  const cur = (p) => (p === page ? ' aria-current="page"' : "");
  const links = [["index", "Home", "🏠"], ["help", "Help", "❓"], ["grievance", "Grievance", "📣"], ["delete-account", "Account", "👤"]];

  document.querySelector(".skip").insertAdjacentHTML("afterend",
    `<header class="top"><div class="wrap"><a href="index.html"><img src="assets/wordmark.png" alt="Civic Vigilance home"></a>
     <nav aria-label="Main">${links.map(([p, t]) => `<a href="${p}.html"${cur(p)}>${t}</a>`).join("")}</nav></div></header>`);
  document.body.insertAdjacentHTML("beforeend",
    `<footer><div class="wrap">
     <p><a href="privacy.html">Privacy Policy</a><a href="terms.html">Terms of Use</a><a href="community-guidelines.html">Community Guidelines</a>
     <a href="child-safety.html">Child Safety</a><a href="grievance.html">Grievance Redressal</a><a href="delete-account.html">Delete Account</a><a href="help.html">Help</a></p>
     <p>Civic Vigilance is an independent service. It is not affiliated with, endorsed by or run by any government body, and it is not an emergency service.
     In an emergency call <b>112</b>.</p>
     <p>© 2026 <span data-cfg="publisherName">Civic Vigilance</span></p></div></footer>
     <nav class="tabs" aria-label="Main">${links.map(([p, t, i]) => `<a href="${p}.html"${cur(p)}><span aria-hidden="true">${i}</span>${t}</a>`).join("")}</nav>`);

  document.querySelectorAll("[data-cfg]").forEach((el) => {
    const v = cfg[el.dataset.cfg];
    if (!v) { el.textContent = "[not configured]"; el.className = "unset"; return; }
    el.textContent = v;
    if (el.tagName === "A") el.href = "mailto:" + v;
  });
  document.querySelectorAll("[data-store]").forEach((el) => {
    if (cfg.playStoreUrl) el.href = cfg.playStoreUrl;
    else { el.textContent = "Coming soon on Google Play"; el.removeAttribute("href"); }
  });

  // Grievance: opens the visitor's email app with the details filled in. Nothing is stored on this site.
  const complaint = document.getElementById("grievance-form");
  complaint?.addEventListener("submit", (e) => {
    e.preventDefault();
    const out = document.getElementById("grievance-msg");
    if (!cfg.grievanceOfficerEmail) { out.textContent = "The grievance email is not configured yet."; return; }
    const f = new FormData(complaint);
    const body = [`Name: ${f.get("name")}`, `Type: ${f.get("type")}`, `Report number or link: ${f.get("ref") || "-"}`, "",
      f.get("details"), "", "I confirm the above is true to the best of my knowledge."].join("\n");
    location.href = `mailto:${cfg.grievanceOfficerEmail}?subject=${encodeURIComponent("Grievance: " + f.get("type"))}&body=${encodeURIComponent(body)}`;
    out.textContent = "Your email app should open. Press Send there to file the complaint.";
  });

  // Account deletion
  const form = document.getElementById("delete-form");
  if (!form) return;
  const api = (cfg.apiBase || "") + "/api/v1";
  const msg = document.getElementById("delete-msg");
  const say = (t) => { msg.textContent = t; };
  const done = () => { document.getElementById("delete-area").innerHTML = '<p class="note" role="status"><b>Your account has been deleted.</b></p>'; };
  const failure = async (r) => {
    const d = await r.json().catch(() => ({}));
    return typeof d.detail === "string" ? d.detail : "Could not delete the account. Please try again later.";
  };
  async function send(button, url, options) {
    button.disabled = true; say("Deleting…");
    try { const r = await fetch(url, options); if (r.ok) return done(); say(await failure(r)); }
    catch { say("Cannot reach the server. Please check your connection and try again."); }
    button.disabled = false;
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(form);
    send(form.querySelector("button"), api + "/public/delete-account", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: f.get("identifier"), password: f.get("password") })
    });
  });

  // Google accounts have no password: sign in with Google, then confirm.
  if (cfg.supabaseUrl) {
    document.getElementById("google-box").hidden = false;
    document.getElementById("google-btn").addEventListener("click", () => {
      const back = location.origin + location.pathname;
      location.href = `${cfg.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}`;
    });
  }
  const token = new URLSearchParams(location.hash.slice(1)).get("access_token");
  if (!token) return;
  history.replaceState(null, "", location.pathname); // keep the token out of the address bar and history
  let email = "";
  try { email = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email; } catch { /* shown without it */ }
  const confirmBox = document.getElementById("google-confirm");
  confirmBox.hidden = false; form.hidden = true; document.getElementById("google-box").hidden = true;
  document.getElementById("google-email").textContent = email || "your Google account";
  confirmBox.querySelector("button").addEventListener("click", (e) =>
    send(e.currentTarget, api + "/users/me", { method: "DELETE", headers: { Authorization: "Bearer " + token } }));
})();
