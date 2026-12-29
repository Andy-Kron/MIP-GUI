/**
 * mip.shell.js — the visible frame of every page, built from Tabler components only:
 * navbar, page header, steps, device tabs, footer, toasts, dialogs, session timer.
 *
 * Load order: tabler.min.js, mip.version, mip.mock, mip.config, mip.core, mip.shell, page module (all defer).
 */
(function () {
  "use strict";

  const { MipConfig, t, $, escapeHtml: esc } = window;

  // Inline icon from the Tabler sprite (img/icons.svg).
  window.icon = (name, cls = "") => `<svg class="icon ${cls}" aria-hidden="true"><use href="./img/icons.svg#${name}"/></svg>`;
  const icon = window.icon;

  // === Navigation ================================================================
  // Pages that exist in v6 already. Links to all others are shown, but disabled.
  const READY = ["inputrf.html"];
  const isReady = (href) => READY.includes(href.split("?")[0]);
  const link = (href) => (isReady(href) ? `href="${href}"` : 'aria-disabled="true"');

  const NAV = [
    { label: "Overview", icon: "home", href: "index.html" },
    { label: "Configuration", icon: "adjustments", items: [
      { label: "Input", href: "inputrf.html" },
      { label: "Processing", href: "tsprocessing.html" },
      { label: "Output", href: "outputip.html" },
    ] },
    { label: "Maintenance", icon: "tool", items: [
      ["device", "Device"], ["network", "Network"], ["output", "Output signal"], ["data", "Data"],
      ["cam", "CAM"], ["cas", "CAS"], ["portal", "SMARTPortal"], ["config", "Configuration file"],
      ["licenses", "Licenses"], ["logs", "Logs"],
    ].filter(([id]) => id !== "cam" || MipConfig.ciSlots(MipConfig.current()) > 0)
      .map(([id, label]) => ({ label, href: "maintenance.html?area=" + id })) },
  ];
  const page = location.pathname.split("/").pop() || "index.html";
  const isHere = (it) => it.href?.split("?")[0] === page;

  function navItem(it) {
    const title = `<span class="nav-link-icon">${icon(it.icon)}</span><span class="nav-link-title" data-i18n="${it.label}">${it.label}</span>`;
    if (!it.items) {
      return `<li class="nav-item${isHere(it) ? " active" : ""}"><a class="nav-link${isReady(it.href) ? "" : " disabled"}" ${link(it.href)}>${title}</a></li>`;
    }
    return `<li class="nav-item dropdown${it.items.some(isHere) ? " active" : ""}">
      <a class="nav-link dropdown-toggle" href="#" role="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false">${title}</a>
      <div class="dropdown-menu">${it.items.map((s) =>
        `<a class="dropdown-item${isHere(s) ? " active" : ""}${isReady(s.href) ? "" : " disabled"}" ${link(s.href)}${isHere(s) ? ' aria-current="page"' : ""} data-i18n="${s.label}">${s.label}</a>`).join("")}</div>
    </li>`;
  }

  function injectHeader() {
    const lang = window.currentLang();
    const check = (attr, value, on, name, label) =>
      `<button type="button" class="dropdown-item${on ? " active" : ""}" ${attr}="${value}" aria-pressed="${on}">${name ? icon(name, "dropdown-item-icon") : ""}${label}</button>`;
    const theme = storedTheme();
    document.querySelector(".page > header").innerHTML = `
      <div class="container-xl">
        <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#navbar-menu"
                aria-controls="navbar-menu" aria-expanded="false" aria-label="Navigation" data-i18n-aria-label="Navigation">
          <span class="navbar-toggler-icon"></span>
        </button>
        <a class="navbar-brand me-0 me-sm-3" ${link("index.html")} aria-label="AXING">
          <img src="./logos/axing-logo-i-black.svg" alt="AXING" class="axing-logo axing-logo-on-light">
          <img src="./logos/axing-logo-i-white.svg" alt="AXING" class="axing-logo axing-logo-on-dark">
        </a>
        <div class="navbar-nav flex-row order-lg-last ms-auto">
          <div class="nav-item">
            <span class="nav-link px-2" role="img" title="Device status" data-i18n-title="Device status" aria-label="Device status" data-i18n-aria-label="Device status">
              <span class="status-dot status-dot-animated" data-sys-header-pip></span>
            </span>
          </div>
          <div class="nav-item dropdown">
            <a href="#" class="nav-link px-1 px-sm-2" role="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="User menu" data-i18n-aria-label="User menu">
              ${icon("user", "d-none d-sm-inline")}<span class="font-monospace ms-1" data-logout-timer></span>
            </a>
            <div class="dropdown-menu dropdown-menu-end">
              <span class="dropdown-item-text d-flex"><span data-i18n="Active users">Active users</span><span class="ms-auto ps-3">2</span></span>
              <div class="dropdown-divider"></div>
              <button type="button" class="dropdown-item" data-action-logout>${icon("logout", "dropdown-item-icon")}<span data-i18n="Logout">Logout</span></button>
            </div>
          </div>
          <div class="nav-item dropdown">
            <a href="#" class="nav-link px-2" role="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Settings" data-i18n-aria-label="Settings">${icon("settings")}</a>
            <div class="dropdown-menu dropdown-menu-end">
              <button type="button" class="dropdown-item" data-action-headends>${icon("server", "dropdown-item-icon")}<span data-i18n="Manage devices">Manage devices</span></button>
              <a class="dropdown-item disabled" aria-disabled="true">${icon("help-circle", "dropdown-item-icon")}<span data-i18n="Help">Help</span></a>
              <div class="dropdown-divider"></div>
              <h6 class="dropdown-header" data-i18n="Language">Language</h6>
              ${check("data-set-lang", "en", lang === "en", "", "English")}
              ${check("data-set-lang", "de", lang === "de", "", "Deutsch")}
              <div class="dropdown-divider"></div>
              <h6 class="dropdown-header" data-i18n="Theme">Theme</h6>
              ${[["light", "sun", "Light"], ["auto", "device-desktop", "System"], ["dark", "moon", "Dark"]].map(([v, name, label]) =>
                check("data-set-theme", v, theme === v, name, `<span data-i18n="${label}">${label}</span>`)).join("")}
            </div>
          </div>
        </div>
        <nav class="collapse navbar-collapse" id="navbar-menu" aria-label="Navigation" data-i18n-aria-label="Navigation">
          <ul class="navbar-nav">${NAV.map(navItem).join("")}</ul>
        </nav>
      </div>`;
  }

  // === Theme =====================================================================
  // tabler-theme.min.js applies the stored value on load and follows the system while it is "auto".
  function storedTheme() {
    let v = null;
    try { v = localStorage.getItem("tabler-theme"); } catch (e) { /* private mode */ }
    return v || "auto";
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-set-theme]");
    if (!btn) return;
    const v = btn.dataset.setTheme;
    try { localStorage.setItem("tabler-theme", v); } catch (err) { /* private mode */ }
    const dark = v === "dark" || (v === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-bs-theme", dark ? "dark" : "light");
    document.querySelectorAll("[data-set-theme]").forEach((b) => {
      b.classList.toggle("active", b === btn);
      b.setAttribute("aria-pressed", String(b === btn));
    });
  });
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-set-lang]");
    if (btn) window.setLang(btn.dataset.setLang);
  });

  // === Footer ====================================================================
  function injectFooter() {
    const name = MipConfig.load(MipConfig.HOST).device?.name || MipConfig.model(MipConfig.HOST);
    document.querySelector(".footer").innerHTML = `
      <div class="container-xl d-flex justify-content-between">
        <ul class="list-inline list-inline-dots mb-0">
          <li class="list-inline-item">${esc(name)}</li>
          <li class="list-inline-item">v${esc(window.MIP_MOCK.device.firmware)}</li>
        </ul>
        <a href="https://axing.com/" target="_blank" rel="noopener" class="link-secondary">© AXING AG</a>
      </div>`;
  }

  // === Configuration steps =======================================================
  const STEPS = [
    { label: "Input", href: "inputrf.html" },
    { label: "Processing", href: "tsprocessing.html" },
    { label: "Output", href: "outputip.html" },
  ];
  window.renderSteps = function (container) {
    container.innerHTML = `<ol class="steps steps-counter">${STEPS.map((s) => {
      const here = isHere(s);
      return `<li class="step-item${here ? " active" : ""}"${here ? ' aria-current="step"' : ""}>` +
        (here || !isReady(s.href) ? t(s.label) : `<a href="${s.href}" class="text-reset">${t(s.label)}</a>`) + "</li>";
    }).join("")}</ol>`;
  };

  // === Device tabs ===============================================================
  // One segment per device plus "All devices"; empty while there is only one.
  // onChange(value) gets a headend id or "all". Returns { paint(value) } or null.
  window.renderHeadendTabs = function ({ container, value, onChange }) {
    if (!window.hasMultipleHeadends()) return null;
    const option = (id, title, html) => `
      <input type="radio" class="nav-link-input" name="headend-tab" id="he-tab-${id}" value="${id}" autocomplete="off">
      <label class="nav-link" for="he-tab-${id}" title="${esc(title)}">${html}</label>`;
    container.innerHTML = `<div class="nav nav-segmented" role="radiogroup" aria-label="${t("Device")}">
      ${MipConfig.headends().map((h) => option(h, window.headendLabel(h),
        `<strong>${window.headendTag(h)}</strong><span class="d-none d-md-inline">${esc(MipConfig.info(h).name)}</span>`)).join("")}
      ${option("all", t("All devices"), t("All devices"))}</div>`;
    const paint = (v) => { container.querySelector(`[value="${v}"]`).checked = true; };
    paint(value);
    container.addEventListener("change", (e) => onChange(e.target.value === "all" ? "all" : +e.target.value));
    return { paint };
  };

  // === Tables and filters ========================================================
  // Direction of a sortable header (Tabler .table-sort) for the sort state of cycleSort.
  window.paintSort = function (table, state) {
    table.querySelectorAll("[data-sort]").forEach((btn) => {
      const dir = state.col === btn.dataset.sort ? state.dir : null;
      btn.classList.toggle("asc", dir === "asc");
      btn.classList.toggle("desc", dir === "desc");
      const th = btn.closest("th");
      if (dir) th.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
  };
  window.emptyRow = (colspan, msg) => `<tr><td colspan="${colspan}" class="text-center text-secondary py-4">${msg}</td></tr>`;

  // === Toasts ====================================================================
  // One container in every page. variant: success | warning | error | info.
  const TONE = { success: "success", warning: "warning", error: "danger", info: "info", primary: "primary" };
  const toasts = document.createElement("div");
  toasts.className = "toast-container position-fixed top-0 end-0 p-3";
  toasts.setAttribute("aria-live", "polite");
  document.body.appendChild(toasts);

  window.showToast = function (message, { variant = "info", duration = 4000 } = {}) {
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", variant === "error" ? "alert" : "status");
    el.innerHTML = `<div class="toast-body d-flex align-items-center gap-2">
      <span class="status-dot flex-shrink-0 bg-${TONE[variant]}"></span><span class="me-auto" data-msg></span>
      <button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="${t("Close")}"></button></div>`;
    el.querySelector("[data-msg]").textContent = message;
    toasts.appendChild(el);
    el.addEventListener("hidden.bs.toast", () => el.remove());
    window.tabler.Toast.getOrCreateInstance(el, { delay: duration, autohide: duration > 0 }).show();
  };

  // === Dialogs ===================================================================
  // A Tabler modal that is removed again after closing. options: Bootstrap modal options.
  function openModal(html, { size = "", ...options } = {}) {
    const el = document.createElement("div");
    el.className = "modal modal-blur fade";
    el.tabIndex = -1;
    el.setAttribute("aria-modal", "true");
    el.innerHTML = `<div class="modal-dialog modal-dialog-centered ${size}"><div class="modal-content">${html}</div></div>`;
    document.body.appendChild(el);
    window.translatePage(el);
    const modal = new window.tabler.Modal(el, options);
    el.addEventListener("hidden.bs.modal", () => { modal.dispose(); el.remove(); });
    modal.show();
    return { el, modal };
  }

  // Resolves true on OK, false on Cancel, Escape or a click outside (not for "error").
  window.confirmDialog = function ({ title = "", message = "", confirmText = "Confirm", cancelText = t("Cancel"), variant = "primary" } = {}) {
    return new Promise((resolve) => {
      const { el, modal } = openModal(`
        <div class="modal-status bg-${TONE[variant]}"></div>
        <div class="modal-body">
          <h3 class="modal-title mb-2">${esc(title)}</h3>
          <div class="text-secondary">${esc(message).replace(/\n/g, "<br>")}</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn" data-bs-dismiss="modal">${esc(cancelText)}</button>
          <button type="button" class="btn btn-${TONE[variant]}" data-ok>${esc(confirmText)}</button>
        </div>`, { size: "modal-sm", backdrop: variant === "error" ? "static" : true });
      let ok = false;
      el.querySelector("[data-ok]").addEventListener("click", () => { ok = true; modal.hide(); });
      el.addEventListener("hidden.bs.modal", () => resolve(ok));
    });
  };

  // === Manage devices ============================================================
  window.openHeadendDialog = function () {
    let changed = false;
    const { el } = openModal(`
      <div class="modal-header">
        <h3 class="modal-title" data-i18n="Manage devices">Manage devices</h3>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close" data-i18n-aria-label="Close"></button>
      </div>
      <div class="table-responsive"><table class="table table-vcenter card-table"><tbody data-list></tbody></table></div>
      <div class="modal-body">
        <div class="form-label" data-i18n="Found on the network">Found on the network</div>
        <div class="table-responsive"><table class="table table-vcenter"><tbody data-found></tbody></table></div>
        <label class="form-label" for="he-ip" data-i18n="Add by IP address">Add by IP address</label>
        <div class="input-group">
          <input id="he-ip" type="text" inputmode="decimal" class="form-control font-monospace" placeholder="192.168.0.41">
          <button type="button" class="btn btn-primary" data-ip-add data-i18n="Add">Add</button>
        </div>
        <div class="text-danger mt-2" role="alert" data-error></div>
        <div class="form-hint" data-full data-i18n="The list is full (4 devices).">The list is full (4 devices).</div>
      </div>`);
    const part = (name) => el.querySelector(`[data-${name}]`);
    const ip = part("ip-add").previousElementSibling;

    function render() {
      const ids = MipConfig.headends();
      const full = ids.length >= MipConfig.MAX_HEADENDS;
      const used = ids.map((h) => MipConfig.info(h).ip);
      const found = window.MIP_MOCK.neighbors.filter((n) => MipConfig.MODELS[n.device] && !used.includes(n.ip));
      part("list").innerHTML = ids.map((h) => {
        const i = MipConfig.info(h);
        const last = h === MipConfig.HOST ? `<span class="badge">${t("This device")}</span>`
          : `<button type="button" class="btn btn-sm btn-outline-danger" data-remove="${h}">${t("Remove")}</button>`;
        return `<tr><td class="fw-bold">${window.headendTag(h)}</td><td>${esc(i.name)}</td><td class="font-monospace">${esc(i.ip)}</td><td class="text-end">${last}</td></tr>`;
      }).join("");
      part("found").innerHTML = found.map((n) => `<tr><td>${esc(n.device)}</td><td class="font-monospace">${esc(n.ip)}</td>
        <td class="text-end"><button type="button" class="btn btn-sm" data-add="${esc(n.ip)}"${full ? " disabled" : ""}>${t("Add")}</button></td></tr>`).join("")
        || window.emptyRow(3, t("No further MIP found"));
      ip.disabled = part("ip-add").disabled = full;
      part("full").hidden = !full;
    }
    function add(address) {
      let error = "";
      if (!window.isHostIp(address)) error = t("Enter a valid IP address");
      else if (MipConfig.headends().some((h) => MipConfig.info(h).ip === address)) error = t("This IP address is already in the list");
      else if (MipConfig.addHeadend(address) === null) error = t("The device could not be added");
      part("error").textContent = error;
      if (error) return;
      changed = true;
      ip.value = "";
      window.addLog("info", "Device " + address + " added");
      render();
    }
    async function remove(h) {
      const ok = await window.confirmDialog({
        title: t("Remove device"),
        message: window.headendLabel(h) + "\n" + t("Its configuration and scan results are deleted in this interface."),
        confirmText: t("Remove"), variant: "error",
      });
      if (!ok) return;
      MipConfig.removeHeadend(h);
      changed = true;
      window.addLog("warn", "Device " + window.headendTag(h) + " removed");
      render();
    }
    el.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.add) add(btn.dataset.add);
      else if (btn.dataset.remove) remove(+btn.dataset.remove);
      else if ("ipAdd" in btn.dataset) add(ip.value.trim());
    });
    ip.addEventListener("keydown", (e) => { if (e.key === "Enter") add(ip.value.trim()); });
    // Pages read the device list at load, so a change needs a fresh load.
    el.addEventListener("hidden.bs.modal", () => { if (changed) location.reload(); });
    render();
  };
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-action-headends]")) window.openHeadendDialog();
  });

  // === Session timer =============================================================
  // Simulated session, same storage as v5: "mip-session" = { deadline, duration }, shared by all tabs.
  // Only "Stay logged in" and a successful save extend it. Test hook: ?logout=<seconds>.
  const SESSION_KEY = "mip-session", SESSION_MS = 600000, WARN_MS = 60000;
  function session() {
    const s = window.safeLoad(SESSION_KEY, null);
    return s && +s.deadline > 0 && +s.duration > 0 ? s : { deadline: Date.now() + SESSION_MS, duration: SESSION_MS };
  }
  function setSession(duration, deadline) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ deadline, duration })); } catch (e) { /* private mode */ }
  }
  let warning = null, expired = null;
  function showWarning() {
    warning = openModal(`
      <div class="modal-status bg-warning"></div>
      <div class="modal-body"><h3 class="modal-title mb-2" data-i18n="Session expires soon">Session expires soon</h3><div class="text-secondary" data-msg></div></div>
      <div class="modal-footer">
        <button type="button" class="btn" data-out data-i18n="Log out now">Log out now</button>
        <button type="button" class="btn btn-primary" data-stay data-i18n="Stay logged in">Stay logged in</button>
      </div>`, { backdrop: "static", keyboard: false });
    warning.el.querySelector("[data-stay]").addEventListener("click", () => { window.MipSession.touch(); tick(); });
    warning.el.querySelector("[data-out]").addEventListener("click", () => window.MipSession.expire());
  }
  function showExpired() {
    expired = openModal(`
      <div class="modal-status bg-danger"></div>
      <div class="modal-body"><h3 class="modal-title mb-2" data-i18n="You have been logged out">You have been logged out</h3>
        <div class="text-secondary" data-i18n="Your session expired. Changes you have not applied are lost. Sign in again to continue.">Your session expired. Changes you have not applied are lost. Sign in again to continue.</div></div>
      <div class="modal-footer"><button type="button" class="btn btn-primary" data-in data-i18n="Sign in">Sign in</button></div>`,
      { backdrop: "static", keyboard: false });
    expired.el.querySelector("[data-in]").addEventListener("click", () => {
      const { duration } = session();
      setSession(duration, Date.now() + duration);
      window.MIP_DIRTY = false;   // unapplied changes are gone anyway
      location.reload();
    });
  }
  // hide() is ignored while the opening transition runs, so the next tick tries again.
  function closeWarning() {
    if (!warning) return;
    if (warning.el.isConnected) warning.modal.hide();
    else warning = null;
  }
  function tick() {
    const left = Math.max(0, session().deadline - Date.now());
    const label = document.querySelector("[data-logout-timer]");
    const pad = (n) => String(n).padStart(2, "0");
    label.textContent = left ? pad(Math.floor(left / 60000)) + ":" + pad(Math.floor(left / 1000) % 60) : t("Logged out");
    label.classList.toggle("text-danger", left < WARN_MS);
    label.classList.toggle("text-warning", left >= WARN_MS && left < 2 * WARN_MS);
    if (!left) {
      closeWarning();
      if (!expired) showExpired();
    } else if (left < WARN_MS) {
      if (!warning) showWarning();
      warning.el.querySelector("[data-msg]").textContent =
        t("You will be logged out in {s} s due to inactivity. Changes you have not applied will be lost.").replace("{s}", Math.ceil(left / 1000));
    } else closeWarning();
  }
  window.MipSession = {
    touch() {
      const s = session();
      if (s.deadline > Date.now()) setSession(s.duration, Date.now() + s.duration);
    },
    expire() { setSession(session().duration, Date.now()); tick(); },
  };
  document.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-action-logout]")) return;
    const ok = await window.confirmDialog({
      title: t("Logout?"), message: t("Changes you have not applied will be lost."), confirmText: t("Logout"), variant: "warning",
    });
    if (!ok) return;
    window.addLog("info", "admin signed out");
    window.MipSession.expire();
  });

  // === Boot ======================================================================
  injectHeader();
  injectFooter();
  window.translatePage();
  window.updateSystemStatus();
  const seconds = +new URLSearchParams(location.search).get("logout");
  if (seconds >= 5) setSession(seconds * 1000, Date.now() + seconds * 1000);
  else if (!window.safeLoad(SESSION_KEY, null)) setSession(SESSION_MS, Date.now() + SESSION_MS);
  setInterval(tick, 1000);
  tick();
})();
