// Theme switching lives in the kit scripts js/theme-init.js (head) and js/theme-switcher.js.

// === Sidebar toggle (state-driven via data-state) ===
// Only on pages whose sidebar sits inside a .shell-row wrapper (the push
// layout, see input.css); everywhere else the sidebar stays a fixed overlay
// drawer at every width. Two thresholds govern the wrapped pages:
//   < 80rem   → overlay: backdrop + body-scroll-lock, default collapsed,
//               closes on nav-click / Escape.
//   >= 80rem  → push:    in-flow sticky column, collapsible (no backdrop, no
//               scroll-lock), stays open on nav-click.
//   >= 100rem → additionally open by default; from 80–100rem the push aside
//               starts collapsed. Either way the operator's explicit toggle is
//               persisted and wins over the default afterwards.
const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("sidebar-backdrop");
const toggleBtn = document.getElementById("sidebar-toggle");
const NAV_ASIDE_KEY = "mip-nav-aside";
const pushMql = window.matchMedia("(min-width: 80rem)");
const autoOpenMql = window.matchMedia("(min-width: 100rem)");
// Push mode is opt-in per page via the .shell-row wrapper — this keeps every
// non-wrapped page on the exact legacy overlay behaviour.
const pushCapable = !!(sidebar && sidebar.closest(".shell-row"));
function isPush() {
  return pushCapable && pushMql.matches;
}

// Null-guarded the same way as the right-drawer code below — pages embedding
// axing.js without a sidebar shouldn't throw at init.
function setSidebarState(state, { persist = false } = {}) {
  if (!sidebar) return;
  const push = isPush();
  sidebar.dataset.state = state;
  // Backdrop belongs to the overlay only — force it collapsed under push so a
  // stale "open" backdrop can't linger after crossing the breakpoint.
  if (backdrop) backdrop.dataset.state = push ? "collapsed" : state;
  // The hamburger icon never changes and is never marked active; open state
  // is signalled only via aria-expanded for assistive tech.
  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", state === "open" ? "true" : "false");
  }
  // Sync the toggle's hidden checkbox to the actual sidebar state so the next
  // label click flips it correctly — backdrop-close, nav-link-close, Escape
  // and resize all reach this path (no double-flip because the
  // browser-toggled checkbox just gets re-set to the same value).
  const swapCb = document.querySelector("[data-sidebar-toggle-checkbox]");
  if (swapCb) swapCb.checked = state === "open";
  // Lock page scroll only for the overlay — it visually covers main. The push
  // column lives in the flow and must not freeze the page.
  document.body.style.overflow = !push && state === "open" ? "hidden" : "";
  // Persist only an explicit operator toggle (persist:true) — the auto-derived
  // init/resize states must not overwrite that choice.
  if (push && persist) {
    try { localStorage.setItem(NAV_ASIDE_KEY, state); } catch (_) {}
  }
}

// A persisted explicit choice wins; otherwise the default follows the
// thresholds (open >= 100rem, collapsed 80–100rem, overlay collapsed < 80rem).
// Re-derived whenever the viewport crosses either breakpoint (S26 — matchMedia
// listeners, else the state desyncs on resize).
function resolveInitialState() {
  if (isPush()) {
    let saved = null;
    try { saved = localStorage.getItem(NAV_ASIDE_KEY); } catch (_) {}
    if (saved === "open" || saved === "collapsed") return saved;
    return autoOpenMql.matches ? "open" : "collapsed";
  }
  return "collapsed";
}
setSidebarState(resolveInitialState());
pushMql.addEventListener("change", () => setSidebarState(resolveInitialState()));
autoOpenMql.addEventListener("change", () => setSidebarState(resolveInitialState()));

// The toggle is now a DaisyUI .swap label wrapping a hidden checkbox. The
// label-click auto-toggles the checkbox and ALSO bubbles its own click
// event AND a synthetic click from the checkbox → binding to "click" on
// the label fires the handler twice (net no-op). Use the checkbox' change
// event instead — fires once per state change.
const toggleCb = document.querySelector("[data-sidebar-toggle-checkbox]");
toggleCb?.addEventListener("change", () => {
  // Explicit operator toggle → persist so it survives reload + resize.
  setSidebarState(toggleCb.checked ? "open" : "collapsed", { persist: true });
});

// Tapping the backdrop closes the sidebar (overlay only — hidden under push).
backdrop?.addEventListener("click", () => {
  setSidebarState("collapsed");
});

// Clicking a same-page sidebar link closes the overlay after navigation; under
// push the column is persistent, so leave it open.
sidebar?.querySelectorAll('a[href^="#"]').forEach((link) => {
  link.addEventListener("click", () => {
    if (!isPush()) setSidebarState("collapsed");
  });
});

// === Range track fill sync ===
// Daisyui paints the range fill via a giant box-shadow on the thumb. The CSS
// override disables that (--range-fill: 0) and uses a linear-gradient on the
// track keyed off --range-pct so fill and empty bars stay 1rem each. Mirror
// the input's current value (0..1) onto --range-pct so the gradient stop
// follows the thumb. Delegated input listener covers dynamically added ranges.
function syncRange(r) {
  const min = parseFloat(r.min) || 0;
  const max = parseFloat(r.max);
  const span = (isFinite(max) ? max : 100) - min;
  const pct = span > 0 ? (parseFloat(r.value) - min) / span : 0;
  r.style.setProperty("--range-pct", pct);
}
document.querySelectorAll('input[type="range"].range').forEach((r) => {
  syncRange(r);
  r.addEventListener("input", () => syncRange(r));
});

// === Toast system ===
// JS-driven toast notifications. Markup is created on the fly into #toast-host,
// 4 variants (success/warning/error/info) get a colored left border via CSS.
// Returns the toast element so callers can dismiss explicitly.
const TOAST_ICON = { success: "check", warning: "triangle-warn", error: "circle-x", info: "circle-i" };

function showToast(message, { variant = "info", duration = 4000 } = {}) {
  const host = document.getElementById("toast-host");
  if (!host) return null;
  const toast = document.createElement("div");
  // Piggyback on daisyui .alert (soft variant): variant-tinted bg, variant
  // text color, variant border. Stronger than our earlier custom soft-fill
  // because daisyui's soft uses higher mix percentages. Toast-specific
  // styling (shadow, animations, weight) is scoped via #toast-host > .alert.
  toast.className = `alert alert-soft alert-${variant}`;
  // role="alert" is implicitly assertive+atomic; role="status" is implicitly
  // polite+atomic. Don't add an explicit aria-live — it conflicts with the role.
  toast.setAttribute("role", variant === "error" ? "alert" : "status");
  toast.innerHTML = `
    <span class="ico ico-${TOAST_ICON[variant]} ico-20"></span>
    <span></span>
  `;
  // textContent on the message slot — avoid HTML injection from message string
  toast.children[1].textContent = message;
  // Only a toast that stays (duration 0) needs a close button.
  if (duration <= 0) {
    toast.insertAdjacentHTML("beforeend", `
      <button class="btn btn-ghost btn-sm btn-square" data-i18n-aria-label="Close" aria-label="Close">
        <span class="ico ico-close ico-16"></span>
      </button>`);
    toast.querySelector("button").addEventListener("click", () => dismissToast(toast));
  }
  host.appendChild(toast);
  // Toast markup is created dynamically — translatePage() only ran once on
  // page load and won't see this subtree, so resolve [data-i18n-*] now.
  if (window.translatePage) window.translatePage(toast);
  if (duration > 0) setTimeout(() => dismissToast(toast), duration);
  return toast;
}

function dismissToast(toast) {
  if (!toast || !toast.isConnected) return;
  toast.classList.add("toast-out");
  toast.addEventListener("animationend", () => toast.remove(), { once: true });
}

// === Confirm dialog (Promise API) ===
// Reuses a single <dialog id="confirm-dialog"> markup. Title/message/buttons
// are populated per call; returns a Promise<boolean> that resolves true on OK,
// false on Cancel / Escape / backdrop. Variant controls the OK button color
// ("primary" | "error" for destructive intent | any daisyui variant).
// Backdrop click closes for all variants EXCEPT "error" — destructive actions
// require an explicit Cancel/OK so an accidental click can't dismiss them.
function confirmDialog({
  title = "",
  message = "",
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "primary",
  confirmClass = "",
  infoOnly = false,
} = {}) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("confirm-dialog");
    if (!dlg) { resolve(false); return; }
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-message").textContent = message;
    const okBtn = document.getElementById("confirm-ok");
    const cancelBtn = document.getElementById("confirm-cancel");
    okBtn.textContent = confirmText;
    // confirmClass wins over variant — gives callers escape hatch for compound
    // styles like "btn btn-outline btn-primary" that don't fit the single-token
    // variant pattern.
    okBtn.className = confirmClass || `btn btn-${variant}`;
    cancelBtn.textContent = cancelText;
    // infoOnly: purely informational dialogs (nothing to confirm/decline) hide
    // Cancel — only OK dismisses. Reset on every call so the shared dialog
    // never leaks hidden state into the next, unrelated confirmDialog() call.
    cancelBtn.classList.toggle("hidden", infoOnly);

    let resolved = false;
    const finish = (value) => {
      if (resolved) return;
      resolved = true;
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      dlg.removeEventListener("close", onClose);
      dlg.removeEventListener("click", onBackdrop);
      // Close last — the resulting close event would re-enter via onClose,
      // but the listener is already gone so it's a no-op.
      if (dlg.open) dlg.close();
      resolve(value);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onClose = () => finish(false);
    // Clicks outside .modal-box bubble to the <dialog> itself (daisyui fills
    // the viewport with the dialog and centers .modal-box inside). e.target ===
    // dlg means the user clicked the backdrop area, not the dialog content.
    const onBackdrop = (e) => { if (e.target === dlg) finish(false); };

    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    dlg.addEventListener("close", onClose);
    if (variant !== "error") dlg.addEventListener("click", onBackdrop);
    dlg.showModal();
  });
}

// === Countdown overlay (full-screen blocking) ===
// For long blocking operations (reboot, factory-reset). Shows spinner +
// title + message + progress + remaining seconds. duration in seconds.
// Returns a controller with cancel() so the caller can abort early.
function showCountdown({ title = "", message = "", duration = 30, onComplete } = {}) {
  const overlay = document.getElementById("countdown-overlay");
  if (!overlay) return { cancel: () => {} };
  document.getElementById("countdown-title").textContent = title;
  document.getElementById("countdown-message").textContent = message;
  const fill = document.getElementById("countdown-progress-fill");
  const timer = document.getElementById("countdown-timer");

  overlay.hidden = false;
  fill.style.transition = "none";
  fill.style.width = "0%";
  timer.textContent = duration;

  // Two rAFs: the first lets the browser commit the width=0 + transition=none,
  // the second re-enables the transition and starts the fill animation.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fill.style.transition = `width ${duration}s linear`;
    fill.style.width = "100%";
  }));

  let remaining = duration;
  const interval = setInterval(() => {
    remaining -= 1;
    timer.textContent = Math.max(0, remaining);
    if (remaining <= 0) {
      clearInterval(interval);
      overlay.hidden = true;
      if (onComplete) onComplete();
    }
  }, 1000);

  return {
    cancel: () => {
      clearInterval(interval);
      overlay.hidden = true;
    },
  };
}

// Expose globally so demos / external scripts can use them
window.showToast = showToast;
window.confirmDialog = confirmDialog;
window.showCountdown = showCountdown;

// === Right drawer (overlay) ===
// Mirror of the left sidebar's state-driven pattern (data-state="open|collapsed"),
// but always overlays (no responsive push behavior). Toggle button in the header,
// backdrop click + Escape close it.
const drawerRight = document.getElementById("drawer-right");
const drawerRightBackdrop = document.getElementById("drawer-right-backdrop");
const drawerRightToggle = document.getElementById("drawer-right-toggle");
const drawerRightClose = document.getElementById("drawer-right-close");

const drawerRightIcon = drawerRightToggle?.querySelector("[data-drawer-right-icon]");
function setDrawerRightState(state) {
  if (!drawerRight) return;
  drawerRight.dataset.state = state;
  if (drawerRightBackdrop) drawerRightBackdrop.dataset.state = state;
  if (drawerRightIcon) {
    drawerRightIcon.classList.toggle("ico-layout-sidebar-right-collapse", state === "open");
    drawerRightIcon.classList.toggle("ico-layout-sidebar-right-expand", state !== "open");
  }
}

drawerRightToggle?.addEventListener("click", () => {
  setDrawerRightState(drawerRight.dataset.state === "open" ? "collapsed" : "open");
});

drawerRightClose?.addEventListener("click", () => setDrawerRightState("collapsed"));
drawerRightBackdrop?.addEventListener("click", () => setDrawerRightState("collapsed"));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drawerRight?.dataset.state === "open") {
    setDrawerRightState("collapsed");
  }
});

// === Expandable table rows ===
// Click a row with [data-expand-target=ID] to toggle .is-open on the row with
// that id (the detail <tr>). Delegated on document so dynamic rows work. Skips
// clicks that originate inside an input/button/select/anchor so inline form
// controls still function normally.
document.addEventListener("click", (e) => {
  const row = e.target.closest("[data-expand-target]");
  if (!row) return;
  if (e.target.closest("input, button, a, select")) return;
  const target = document.getElementById(row.dataset.expandTarget);
  if (!target) return;
  const isOpen = target.classList.toggle("is-open");
  row.setAttribute("aria-expanded", isOpen ? "true" : "false");
});

// === Wheel stepping for focused number inputs ===
// Browser-native wheel stepping is unreliable: it stops at min/max and lets
// the wheel event bubble up to scroll the page. Intercept on focused inputs,
// step manually, and preventDefault to keep the page still. Delegated on
// document so dynamically added inputs are covered too.
document.addEventListener(
  "wheel",
  (e) => {
    const el = e.target;
    if (
      el.tagName !== "INPUT" ||
      el.type !== "number" ||
      document.activeElement !== el
    ) return;
    e.preventDefault();
    const step = parseFloat(el.step) || 1;
    const direction = e.deltaY < 0 ? 1 : -1;
    const current = parseFloat(el.value) || 0;
    const min = el.min !== "" ? parseFloat(el.min) : -Infinity;
    const max = el.max !== "" ? parseFloat(el.max) : Infinity;
    el.value = Math.max(min, Math.min(max, current + direction * step));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  },
  { passive: false }
);
