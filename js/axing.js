// Theme switching lives in the kit scripts js/theme-init.js (head) and js/theme-switcher.js.

// === Sidebar toggle (state-driven via data-state) ===
// Only on pages whose sidebar sits inside a .shell-row wrapper (the push
// layout, see input.css); everywhere else the sidebar stays a fixed overlay
// drawer at every width. Two thresholds govern the wrapped pages:
//   < 110rem   → overlay: backdrop + body-scroll-lock, default collapsed,
//               closes on nav-click / Escape.
//   >= 110rem  → push:    in-flow sticky column, collapsible (no backdrop, no
//               scroll-lock), stays open on nav-click.
//   It never opens by itself; the operator's explicit toggle is persisted.
const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("sidebar-backdrop");
const toggleBtn = document.getElementById("sidebar-toggle");
const NAV_ASIDE_KEY = "mip-nav-aside";
const pushMql = window.matchMedia("(min-width: 109.5rem)");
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
  // The hamburger icon never changes; the open state is marked with btn-active
  // and signalled via aria-expanded for assistive tech.
  if (toggleBtn) {
    toggleBtn.classList.toggle("btn-active", state === "open");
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
// thresholds (push >= 110rem, overlay below; both default collapsed).
// Re-derived whenever the viewport crosses either breakpoint (S26 — matchMedia
// listeners, else the state desyncs on resize).
function resolveInitialState() {
  if (isPush()) {
    let saved = null;
    try { saved = localStorage.getItem(NAV_ASIDE_KEY); } catch (_) {}
    if (saved === "open" || saved === "collapsed") return saved;
    return "collapsed";
  }
  return "collapsed";
}
setSidebarState(resolveInitialState());
pushMql.addEventListener("change", () => setSidebarState(resolveInitialState()));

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

// === Toast system ===
// JS-driven toast notifications. Markup is created on the fly into #toast-host,
// 4 variants (success/warning/error/info) get a colored left border via CSS.
// Returns the toast element so callers can dismiss explicitly.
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
  // Status toasts carry no icon — the variant colour is enough.
  toast.innerHTML = `<span data-toast-msg></span>`;
  // textContent on the message slot — avoid HTML injection from message string
  toast.querySelector("[data-toast-msg]").textContent = message;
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
  cancelText = window.t ? window.t("Cancel") : "Cancel",
  variant = "primary",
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
    okBtn.className = `btn btn-sm btn-${variant}`;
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
function showCountdown({ title = "", message = "", duration = 30, onComplete } = {}) {
  const overlay = document.getElementById("countdown-overlay");
  if (!overlay) return;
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
}

// Expose globally so demos / external scripts can use them
window.showToast = showToast;
window.confirmDialog = confirmDialog;
window.showCountdown = showCountdown;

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
