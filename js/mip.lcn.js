/**
 * mip.lcn.js — LCN tab of the Processing page (?sec=lcn): channel-list-wide LCN
 * assignment (internal + external services), drag & drop reorder, the pool of
 * removed programs, numbering dialogs and the LCN filter bar.
 *
 * Loaded before mip.processing.js, which calls initLcnTab(ctx) once with its
 * shared state and helpers and gets back what Apply / Discard and the program
 * table need. Change tracking of the LCN scope stays in mip.processing.js.
 */
window.initLcnTab = function (ctx) {
  "use strict";

  const {
    BAR_BP, COL_MD, COL_XL, HEADENDS, LCN_TUNERS, MULTI, SITE, camSlotsOf, gridBtn, hidOf, lcnCfg, lcnService, lcnSvcs,
    mark, modeOf, numOf, refreshActionBar, renderBarFilters, renderLockIcon, tunerTag,
  } = ctx;

  // LCN program-search clear — mirrors ovClearNameSearch (refocus after clear).
  window.lcnClearSearch = function () {
    const el = document.getElementById("ov-lcn-search");
    if (el) { el.value = ""; el.focus(); }
    lcnSearch("");
  };

  // === LCN tab =====================================================
  // LCN lives on Processing (its own tab, ?sec=lcn) — LCN depends on
  // TS-Processing (which programs are selected / assigned to a modulator), not
  // on Output's destination config, so it moved off outputip.html to sit
  // next to Services/SI-PSI. Markup/selector classes were kept as
  // ov-lcn-*/ov-ext-* (unchanged from the Output-page era) to limit the
  // diff of the move — see CHANGELOG.md.

  // View-state (sort + filter + search) persists in localStorage so the LCN
  // tab picks up where the user left off across page reloads, tab switches
  // and Discard. Stored under a separate key from mip-config — view prefs
  // are UI state, not headend config.
  const LCN_VIEW_KEY = "mip-lcn-view";
  function loadLcnView() {
    try {
      const raw = localStorage.getItem(LCN_VIEW_KEY);
      if (!raw) return {};
      const v = JSON.parse(raw);
      return v && typeof v === "object" ? v : {};
    } catch (e) { return {}; }
  }
  function saveLcnView() {
    const payload = JSON.stringify({
      sort: lcnSort, search: lcnNameSearch, lcnFilter: lcnLcnFilter,
      type: lcnTypeFilter, crypt: lcnCryptFilter, he: lcnHeFilter,
      dragMode: lcnDragMode,
    });
    if (typeof window.safeLocalStorageSet === "function") {
      window.safeLocalStorageSet(LCN_VIEW_KEY, payload, "LCN view state");
    } else {
      try { localStorage.setItem(LCN_VIEW_KEY, payload); } catch (e) { /* quota */ }
    }
  }
  const _lcnView = loadLcnView();
  // Whitelist sort values so a stored {col:null, dir:null} (the off-state at
  // the end of cycleSort's tri-state cycle) round-trips correctly — naive
  // `|| "lcn"` / `|| "asc"` would coerce null back to the default and the
  // user's "no sort" choice would be lost on every reload.
  let lcnSort;
  if (_lcnView.sort && typeof _lcnView.sort === "object") {
    const VALID_COLS = ["lcn", "name", "type", "sid", "tsid", "onid", "source"];
    const c = VALID_COLS.indexOf(_lcnView.sort.col) !== -1 ? _lcnView.sort.col : null;
    const d = _lcnView.sort.dir === "asc" || _lcnView.sort.dir === "desc" ? _lcnView.sort.dir : null;
    // col+dir must agree (both set or both null) — cycleSort always produces
    // a coherent pair, so a half-set state is treated as no-sort.
    lcnSort = c && d ? { col: c, dir: d } : { col: null, dir: null };
  } else {
    lcnSort = { col: null, dir: null };
  }
  let lcnNameSearch = typeof _lcnView.search === "string" ? _lcnView.search : "";
  // LCN-status filter: 'all' (default) | 'without' (in the channel list but
  // no number yet) | 'duplicates' (LCN shared with another entry, computed
  // across the full unfiltered list so Tuner/Type/Crypt can't hide half of
  // a colliding pair) | 'external' (kind:"ext" entries) | 'unassigned'
  // (internal entry not actually leaving the headend right now — see
  // isEntryUnassigned()).
  const VALID_LCN_FILTERS = ["all", "with", "without", "duplicates", "external", "unassigned", "gone"];
  let lcnLcnFilter = VALID_LCN_FILTERS.indexOf(_lcnView.lcnFilter) !== -1 ? _lcnView.lcnFilter : "all";
  // Type/Crypt mirror the Programs-tab filter bar exactly (typeFilter/
  // cryptFilter), but as LCN-local state.
  let lcnTypeFilter = ["all", "TV", "Radio", "Data"].indexOf(_lcnView.type) !== -1 ? _lcnView.type : "all";
  let lcnCryptFilter = ["all", "FTA", "CA"].indexOf(_lcnView.crypt) !== -1 ? _lcnView.crypt : "all";
  // Device filter (several headends only): 0 = all devices; external entries belong to no device.
  let lcnHeFilter = MULTI && HEADENDS.indexOf(+_lcnView.he) !== -1 ? +_lcnView.he : 0;
  // Drag mode for the LCN tbody Sortable. 'sort' = default insert-and-shift,
  // 'swap' = exchange two rows in place (Sortable.Swap plugin). Both mutate
  // cfg.lcnOrder; LCN-value mutation differs per mode (insert-and-shift vs
  // pairwise exchange).
  const VALID_DRAG_MODES = ["sort", "swap"];
  let lcnDragMode = VALID_DRAG_MODES.indexOf(_lcnView.dragMode) !== -1 ? _lcnView.dragMode : "sort";
  let lcnPending = null;
  let lcnDlg = null;

  // === LCN transient selection ======================================
  // Pure UI multi-select over the unified entry list (internal + external),
  // mirrors the Programs-tab `selection` set (line ~1088) but keyed by
  // entry.key ("T{n}_{sid}" / "ext-{uid}") instead of {tN,sid}. Not
  // persisted, doesn't mark the config dirty. Drives the "Number selected…"
  // dialog (count + Clear + Clear LCNs) and its action-bar trigger button.
  const lcnSelection = new Set();
  const lcnSelectionCount = () => lcnSelection.size;
  function toggleLcnSel(key) {
    if (lcnSelection.has(key)) lcnSelection.delete(key); else lcnSelection.add(key);
  }
  function clearLcnSelection() { lcnSelection.clear(); }
  let lastLcnPick = null;   // key anchor for shift-range

  // Entries in the exact order the table currently renders them (post
  // filter/sort/drag) — read from the DOM the same way handleLcnDrop does,
  // since flat's construction logic lives inside renderLcn() and isn't
  // otherwise exposed.
  function lcnVisibleOrder() {
    const tbody = document.getElementById("ov-lcn-tbody");
    if (!tbody) return [];
    const keyToEntry = new Map(collectLcnEntries().map((e) => [e.key, e]));
    const keys = [];
    tbody.querySelectorAll("tr[data-lcn-key]").forEach((tr) => keys.push(tr.dataset.lcnKey));
    return keys.map((k) => keyToEntry.get(k)).filter(Boolean);
  }

  function lcnSelectRange(key) {
    const order = lcnVisibleOrder();
    const a = order.findIndex((e) => e.key === lastLcnPick);
    const b = order.findIndex((e) => e.key === key);
    if (a < 0 || b < 0) { toggleLcnSel(key); return; }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) lcnSelection.add(order[i].key);
  }

  // Row pick. Shift-click extends a range over the currently visible order.
  window.lcnPickRow = function (key, ev) {
    if (ev && ev.shiftKey && lastLcnPick) lcnSelectRange(key);
    else { toggleLcnSel(key); lastLcnPick = key; }
    renderLcn();
    refreshActionBar();
  };

  window.clearLcnSelectionUI = function () { clearLcnSelection(); renderLcn(); refreshActionBar(); };

  window.openLcnNumberSelectedDialog = function () {
    if (lcnSelectionCount() === 0) return;
    document.getElementById("ov-lcn-numsel-modal")?.showModal();
    window.updateLcnNumberSelectedPreview();
  };

  // LCNs already in use outside the current selection — the collision check
  // excludes the selected entries themselves since their existing numbers are
  // about to be overwritten.
  const lcnKey = (id, sid) => "H" + hidOf(id) + "_T" + numOf(id) + "_" + sid;
  function lcnUsedExcludingSelection() {
    const used = [];
    LCN_TUNERS.forEach((tn) => {
      lcnSvcs(tn.n).forEach((s) => {
        if (lcnSelection.has(lcnKey(tn.n, s.id))) return;
        const l = +s.lcn || 0;
        if (l) used.push(l);
      });
    });
    (SITE.externalServices || []).forEach((e) => {
      if (lcnSelection.has("ext-" + e.uid)) return;
      const l = +e.lcn || 0;
      if (l) used.push(l);
    });
    SITE.lcnKept.forEach((k) => { if (+k.lcn && !lcnSelection.has(k.key)) used.push(+k.lcn); });
    return used;
  }

  // Live preview: "first · second … last" (or just the single value for
  // n=1), plus a non-blocking collision count. Doesn't touch the model —
  // purely a readout of what applyLcnNumberSelected() would do.
  window.updateLcnNumberSelectedPreview = function () {
    const previewEl = document.getElementById("lcn-numsel-preview");
    const collideEl = document.getElementById("lcn-numsel-collide");
    if (!previewEl || !collideEl) return;
    const n = lcnSelectionCount();
    const countEl = document.getElementById("lcn-numsel-count");
    if (countEl) countEl.textContent = n + " " + t("selected");
    collideEl.classList.add("hidden");
    if (n === 0) { previewEl.textContent = t("Select services first"); return; }
    const start = parseInt(document.getElementById("lcn-numsel-start")?.value, 10);
    if (!start || start < 1) { previewEl.textContent = t("Enter a start value"); return; }
    if (start + n - 1 > LCN_MAX) { previewEl.textContent = t("LCNs end at") + " " + LCN_MAX; return; }
    const vals = [];
    for (let i = 0; i < n; i++) vals.push(start + i);
    previewEl.textContent = n === 1 ? String(vals[0]) : (vals[0] + " · " + vals[1] + " … " + vals[n - 1]);
    const used = new Set(lcnUsedExcludingSelection());
    const collisions = vals.filter((v) => used.has(v)).length;
    if (collisions > 0) {
      collideEl.textContent = collisions + " " + t("of") + " " + n + " " + t("collide with numbers already in use");
      collideEl.classList.remove("hidden");
    }
  };

  // Bulk-assigns sequential LCNs (Start + k, step fixed at 1) to the current
  // lcnSelection, walking the table's visible order (post filter/sort/drag)
  // so k follows what the operator sees, not click order. Doesn't block on
  // resulting duplicates (the preview already surfaced them) — markAllLcnDups()
  // (already run by renderLcn on every render) flags them afterward, same as
  // every other bulk action in this tab.
  window.applyLcnNumberSelected = function () {
    const start = parseInt(document.getElementById("lcn-numsel-start")?.value, 10);
    const order = lcnVisibleOrder().filter((e) => lcnSelection.has(e.key));
    if (!start || start < 1 || start + order.length - 1 > LCN_MAX) {
      if (window.showToast) window.showToast(t("Invalid LCN range"), { variant: "warning" });
      return;
    }
    document.getElementById("ov-lcn-numsel-modal")?.close();
    if (!order.length) return;
    order.forEach((entry, i) => { entry.svc.lcn = start + i; });
    clearLcnSelection();
    mark();
    renderLcn();
    if (window.showToast) window.showToast(t("Renumbered") + " (" + order.length + ")", { variant: "success" });
  };

  // Clears the LCN of every currently selected entry — no confirm (fully
  // reversible via Discard until Apply). Routing/output are untouched, only
  // the number itself is freed.
  window.clearSelectedLcns = function () {
    const order = lcnVisibleOrder().filter((e) => lcnSelection.has(e.key));
    if (!order.length) return;
    order.forEach((entry) => { entry.svc.lcn = 0; });
    clearLcnSelection();
    mark();
    renderLcn();
    if (window.showToast) window.showToast(t("LCNs removed") + " (" + order.length + ")", { variant: "success" });
  };

  // Helpers ----------------------------------------------------------
  // Service-type integer → display label. Mirrors MipConfig.serviceTypeLabel
  // but returns the broader "TV / Radio / Data" bucket used by svcTypeMeta for
  // the type sub-line (1/25/31 all map to TV; 2 → Radio; 12 → Data).
  function serviceTypeToLabel(st) {
    if (st === 2) return "Radio";
    if (st === 12) return "Data";
    return "TV";
  }

  // Stable monotonic id for external entries — used for row-level lookups
  // (swap, delete) and the data-lcn-key attribute. Max+1 is enough since
  // entries never get reused; localStorage is the single source of truth.
  function nextExternalUid() {
    const existing = (SITE.externalServices || []).map((s) => +s.uid || 0);
    return (existing.length ? Math.max.apply(null, existing) : 0) + 1;
  }

  // Unified entry list for the LCN tab. Each row in the table is one entry,
  // either kind:"int" (a service selected for output, owned by a tuner) or
  // kind:"ext" (a manually-added external service). Both kinds carry a .svc
  // object with .lcn, .name, .id (= SID), .type, .tsId, .onId fields so the
  // render/sort code can treat them uniformly. The .key field is the
  // data-lcn-key attribute the row carries — needed for lcnSwap to look up
  // by stable identity across re-renders.
  // LCN tab shows only services routed for output — it's the end-user channel
  // list, driven purely by TS-Processing selection, independent of the Output
  // tab's own on/off state. MPTS: active once assigned to a modulator
  // (s.mpts > 0), independent of that modulator's on/off. SPTS: active once
  // selected (s.select), independent of the Output tab's streamOn. A service
  // that previously was active and got an LCN assigned but isn't anymore
  // lingers in the table with a warning tint (inactive=true), so the operator
  // can notice an LCN slot that's no longer being delivered. Services with
  // select=0 never appear (they're not part of the output at all). Externals
  // always appear. Output programs the operator took off the list (SITE.lcnRemoved)
  // are skipped; they form the pool of the Add-program dialog. Numbered rows whose
  // program is gone (tuner off, rescan, device removed) stay as kind:"gone".
  function collectLcnEntries() {
    const out = [];
    const removed = new Set(SITE.lcnRemoved);
    LCN_TUNERS.forEach((tu) => {
      lcnSvcs(tu.n).forEach((s) => {
        if (removed.has(lcnKey(tu.n, s.id))) return;
        // Selected program → active, regardless of the Output tab's on/off
        // state. Deselected but still carrying an LCN → keep as warning so
        // the operator notices the LCN slot is still reserved.
        const hasLcn = (+s.lcn || 0) > 0;
        if (!s.select && !hasLcn) return;
        const active = inOutput(tu.n, s);
        if (!active && !hasLcn) return;
        out.push({
          kind: "int",
          tN: tu.n,
          svc: s,
          key: lcnKey(tu.n, s.id),
          inactive: !active,
        });
      });
    });
    (SITE.externalServices || []).forEach((e) => {
      out.push({ kind: "ext", svc: e, key: "ext-" + e.uid, inactive: false });
    });
    SITE.lcnKept.forEach((k) => {
      if (+k.lcn > 0) out.push({ kind: "gone", svc: k, key: k.key, inactive: true });
    });
    return out;
  }

  const inOutput = (id, s) => !!s.select && (modeOf(id) !== "mpts" || s.mpts > 0);
  const entryHe = (entry) => entry.kind === "int" ? hidOf(entry.tN) : entry.kind === "gone" ? +entry.svc.he : 0;

  // Output programs that were taken off the LCN list.
  function lcnPool() {
    const removed = new Set(SITE.lcnRemoved);
    return LCN_TUNERS.flatMap(({ n }) => lcnSvcs(n)
      .filter((s) => inOutput(n, s) && removed.has(lcnKey(n, s.id)))
      .map((s) => ({ key: lcnKey(n, s.id), tN: n, svc: s })));
  }
  // A program that left the output starts over: selected again, it is listed again.
  function prunedRemoved(keys) {
    const inOut = new Set(LCN_TUNERS.flatMap(({ n }) => lcnSvcs(n).filter((s) => inOutput(n, s)).map((s) => lcnKey(n, s.id))));
    return keys.filter((k) => inOut.has(k));
  }

  // In memory SITE.lcnKept only holds the rows whose program is gone; the copy of
  // the numbered live rows is taken on save.
  function keptForSave() {
    return collectLcnEntries().filter((e) => e.kind !== "ext" && +e.svc.lcn > 0).map((e) => {
      if (e.kind === "gone") return e.svc;
      const s = e.svc;
      return { key: e.key, he: hidOf(e.tN), tuner: numOf(e.tN), device: window.headendLabel(hidOf(e.tN)),
        id: window.svcSid(s), name: window.svcName(s), type: s.type, crypt: s.crypt,
        serviceType: s.serviceType, tsId: s.tsId, onId: s.onId, lcn: s.lcn };
    });
  }
  // On load: a program that is back gets its number back; what is still missing stays in lcnKept.
  function reconcileKept() {
    const live = new Map(LCN_TUNERS.flatMap(({ n }) => lcnSvcs(n).map((s) => [lcnKey(n, s.id), s])));
    SITE.lcnKept = SITE.lcnKept.filter((k) => {
      const s = live.get(k.key);
      if (!s) return true;
      if (s.lcn) return false;
      if ((+s.tsId || 0) === (+k.tsId || 0) && (+s.onId || 0) === (+k.onId || 0)) { s.lcn = +k.lcn || 0; return false; }
      MipConfig.detachKept(SITE, k);   // another program now has this tuner + SID
      return true;
    });
  }

  // "Not in output" filter predicate: an internal entry that isn't actually
  // leaving the headend right now — exactly the warning-tinted rows (entry.inactive:
  // deselected, or MPTS without a modulator), plus SPTS with its output switched off.
  // Pure filter over the already-visible entry set; does NOT change
  // collectLcnEntries()'s visibility rules or the entry.inactive tint.
  function isEntryUnassigned(entry) {
    if (entry.kind === "gone") return true;
    if (entry.kind !== "int") return false;
    return entry.inactive || (modeOf(entry.tN) === "spts" && entry.svc.streamOn === false);
  }

  // Collect every used LCN across both internal and external services.
  // excludeEntry skips a single entry (used by setLcnFromLcnTable so the
  // current row's value doesn't false-trigger a dup against itself).
  function getAllLcns(excludeEntry) {
    const used = [];
    LCN_TUNERS.forEach((tn) => {
      lcnSvcs(tn.n).forEach((s) => {
        const l = +s.lcn || 0;
        if (!l) return;
        if (excludeEntry && excludeEntry.kind === "int"
            && excludeEntry.tN === tn.n && excludeEntry.sid === s.id) return;
        used.push(l);
      });
    });
    (SITE.externalServices || []).forEach((e) => {
      const l = +e.lcn || 0;
      if (!l) return;
      if (excludeEntry && excludeEntry.kind === "ext" && excludeEntry.uid === e.uid) return;
      used.push(l);
    });
    SITE.lcnKept.forEach((k) => {
      if (+k.lcn && !(excludeEntry && excludeEntry.key === k.key)) used.push(+k.lcn);
    });
    return used;
  }

  const LCN_MAX = 999;
  // 0 = none left.
  function findFirstFreeLcn(used) {
    const set = new Set(used);
    for (let i = 1; i <= LCN_MAX; i++) { if (!set.has(i)) return i; }
    return 0;
  }

  // Look up the LCN-tab svc object for a pending edit. lcnPending carries
  // {kind: "int", tN, sid, ...} for an internal row or {kind: "ext", uid, ...}
  // for an external row.
  function getPendingSvc(p) {
    if (!p) return null;
    if (p.kind === "int") return lcnService(p.tN, p.sid);
    if (p.kind === "ext") return (SITE.externalServices || []).find((e) => e.uid === p.uid);
    if (p.kind === "gone") return SITE.lcnKept.find((k) => k.key === p.key);
    return null;
  }

  function getExternalByUid(uid) {
    return (SITE.externalServices || []).find((e) => e.uid === uid);
  }

  // A shared LCN is allowed — the field is only marked as a warning, not as an error.
  function markAllLcnDups() {
    const counts = {};
    document.querySelectorAll(".ov-lcn-in").forEach((inp) => {
      const v = parseInt(inp.value, 10);
      if (v) counts[v] = (counts[v] || 0) + 1;
    });
    document.querySelectorAll(".ov-lcn-in").forEach((inp) => {
      const v = parseInt(inp.value, 10);
      inp.classList.toggle("input-warning", !!v && counts[v] > 1);
    });
  }

  window.validateLcnInput = function (input) {
    input.value = input.value.replace(/\D/g, "");
    if (input.value.length > 3) input.value = input.value.slice(0, 3);
    const val = parseInt(input.value, 10);
    if (input.value && (val < 1 || val > LCN_MAX)) input.classList.add("input-error");
    else input.classList.remove("input-error");
  };

  // Duplicate / remove dialog ----------------------------------------
  function ensureLcnDialog() {
    if (lcnDlg) return lcnDlg;
    lcnDlg = document.createElement("dialog");
    lcnDlg.id = "lcn-modal";
    lcnDlg.className = "modal";
    lcnDlg.innerHTML =
      '<div class="modal-box">' +
      '<h3 class="text-lg font-semibold mb-2" id="lcn-title"></h3>' +
      '<p class="text-base-content/80 mb-4" id="lcn-msg"></p>' +
      '<div class="modal-action flex flex-col gap-4 items-stretch" id="lcn-actions"></div>' +
      "</div>" +
      '<form method="dialog" class="modal-backdrop"><button>close</button></form>';
    document.body.appendChild(lcnDlg);
    return lcnDlg;
  }

  function showLcnModal(val, free) {
    const dlg = ensureLcnDialog();
    document.getElementById("lcn-title").textContent = t("LCN");
    document.getElementById("lcn-msg").textContent = t("LCN") + " " + val + " " + t("is already in use.");
    const actions = document.getElementById("lcn-actions");
    actions.innerHTML =
      '<button class="btn btn-primary w-full" data-lcn-action="keep" data-default>' + t("Keep duplicate") + "</button>" +
      '<button class="btn btn-outline btn-primary w-full" data-lcn-action="free"' + (free ? "" : " disabled") + ">" + t("Use first free LCN") + ": " + (free || "—") + "</button>" +
      '<button class="btn btn-outline btn-primary w-full" data-lcn-action="shift">' + t("Insert & shift others") + "</button>" +
      '<button class="btn btn-ghost w-full" data-lcn-action="cancel">' + t("Cancel") + "</button>";
    actions.querySelectorAll("[data-lcn-action]").forEach((b) => {
      b.onclick = () => lcnAction(b.dataset.lcnAction);
    });
    dlg.addEventListener("close", lcnOnClose, { once: true });
    dlg.showModal();
    actions.querySelector("[data-default]")?.focus();
  }

  // Escape + backdrop click both revert the duplicate entry. The pending svc
  // could be either internal (looked up via tN+sid) or external (uid).
  function lcnOnClose() {
    if (lcnPending) {
      const svc = getPendingSvc(lcnPending);
      if (svc) svc.lcn = lcnPending.oldLcn || 0;
      lcnPending = null;
      renderLcn();
      mark();
    }
  }

  function lcnAction(action) {
    if (!lcnPending) { lcnDlg?.close(); return; }
    const ctx = lcnPending;
    if (action === "keep") {
      lcnPending = null;
      lcnDlg?.close();
      renderLcn();
      mark();
      return;
    }
    if (action === "shift") {
      // Push every other service with lcn >= val up by one until a free slot
      // opens. Non-trivial, preserve as-is. Includes external services so
      // cross-kind LCN conflicts shift cleanly.
      const val = ctx.val;
      const others = [];
      LCN_TUNERS.forEach((tn) => {
        lcnSvcs(tn.n).forEach((s) => {
          if (!s.lcn) return;
          if (ctx.kind === "int" && tn.n === ctx.tN && s.id === ctx.sid) return;
          others.push(s);
        });
      });
      (SITE.externalServices || []).forEach((e) => {
        if (!e.lcn) return;
        if (ctx.kind === "ext" && e.uid === ctx.uid) return;
        others.push(e);
      });
      SITE.lcnKept.forEach((k) => { if (k.lcn && k.key !== ctx.key) others.push(k); });
      others.sort((a, b) => a.lcn - b.lcn);
      const occupied = {};
      others.forEach((s) => { occupied[s.lcn] = true; });
      let gap = val;
      while (occupied[gap]) gap++;
      if (gap > LCN_MAX) {
        // Stay in the dialog: the other choices are still open.
        document.getElementById("lcn-msg").textContent = t("Not possible: no free LCN above") + " " + val + ".";
        return;
      }
      const toShift = others.filter((s) => s.lcn >= val);
      for (let i = 0; i < toShift.length; i++) {
        const cur = toShift[i].lcn;
        if (!occupied[cur + 1]) { toShift[i].lcn = cur + 1; break; }
        toShift[i].lcn = cur + 1;
      }
      const svc = getPendingSvc(ctx);
      if (svc) svc.lcn = val;
      lcnPending = null;
      lcnDlg?.close();
      renderLcn();
      mark();
      return;
    }
    if (action === "free") {
      const used = getAllLcns(ctx);
      const free = findFirstFreeLcn(used);
      const svc = getPendingSvc(ctx);
      if (svc) svc.lcn = free;
      lcnPending = null;
      lcnDlg?.close();
      renderLcn();
      mark();
      return;
    }
    if (action === "cancel") {
      lcnDlg?.close();   // lcnOnClose reverts
      return;
    }
  }

  // Shared edit-flow body. `entry` is the unified {kind, tN?, sid?, uid?}
  // shape; svc is the resolved object whose .lcn we mutate. Internal +
  // external rows route through here so the duplicate-detection / shift /
  // remove flow stays in one place.
  function applyLcnEdit(entry, svc, input, ev) {
    if (lcnPending || (lcnDlg && lcnDlg.open)) return;
    const clean = input.value.replace(/\D/g, "");
    if (clean !== input.value) input.value = clean;
    let val = parseInt(clean, 10) || 0;
    if (val > LCN_MAX) { val = LCN_MAX; input.value = String(LCN_MAX); }
    const current = +svc.lcn || 0;
    // Capture the LCN-input the user is clicking into so focus can be restored
    // after renderLcn() rebuilds <tbody> (the click's mouseup would otherwise
    // land on a detached element and the user has to click a second time).
    // Only on the happy path — modal flows take focus themselves.
    const relTarget = ev && ev.relatedTarget;
    const nextFocusKey = (relTarget && relTarget.classList && relTarget.classList.contains("ov-lcn-in"))
      ? (relTarget.closest("tr[data-lcn-key]")?.dataset.lcnKey || null)
      : null;
    if (val === current) {
      // Re-validate against current state — a still-conflicting LCN sitting on the row reopens the dialog.
      if (val) {
        const usedNow = getAllLcns(entry);
        if (usedNow.indexOf(val) !== -1) {
          const freeNow = findFirstFreeLcn(usedNow.concat([val]));
          lcnPending = Object.assign({}, entry, { val: val, oldLcn: current });
          showLcnModal(val, freeNow);
          return;
        }
      }
      return;
    }
    const oldLcn = current;
    svc.lcn = val;
    if (val) {
      const used = getAllLcns(entry);
      if (used.indexOf(val) !== -1) {
        const free = findFirstFreeLcn(used.concat([val]));
        lcnPending = Object.assign({}, entry, { val: val, oldLcn: oldLcn });
        showLcnModal(val, free);
        renderLcn();
        mark();
        return;
      }
    }
    renderLcn();
    mark();
    if (nextFocusKey) {
      const newInput = document.querySelector(
        `tr[data-lcn-key="${nextFocusKey}"] .ov-lcn-in`
      );
      if (newInput) {
        newInput.focus();
        const len = newInput.value.length;
        try { newInput.setSelectionRange(len, len); } catch (e) {}
      }
    }
  }

  // Edit entry point for INTERNAL rows (svc.select=1 owned by a tuner).
  // ev (passed from the inline onblur as `event`) lets applyLcnEdit see
  // event.relatedTarget — the LCN input the user is clicking into — so
  // focus can be restored after the table re-renders.
  window.setLcnFromLcnTable = function (tN, sid, input, ev) {
    const svc = lcnService(tN, sid);
    if (!svc) return;
    applyLcnEdit({ kind: "int", tN: tN, sid: sid }, svc, input, ev);
  };

  // Edit entry point for EXTERNAL rows (user-added from another headend).
  window.setLcnFromLcnTableExternal = function (uid, input, ev) {
    const svc = getExternalByUid(uid);
    if (!svc) return;
    applyLcnEdit({ kind: "ext", uid: uid }, svc, input, ev);
  };

  // Edit entry point for rows whose program is gone.
  window.setLcnFromLcnTableGone = function (input, ev) {
    const key = input.closest("tr[data-lcn-key]")?.dataset.lcnKey;
    const svc = SITE.lcnKept.find((k) => k.key === key);
    if (!svc) return;
    applyLcnEdit({ kind: "gone", key }, svc, input, ev);
  };

  // === LCN sort / filter / search ==================================
  window.lcnSortBy = function (col) {
    lcnSort = window.cycleSort(lcnSort, col);
    saveLcnView();
    renderLcn();
  };
  window.lcnSearch = function (v) {
    lcnNameSearch = String(v || "").toLowerCase().trim();
    saveLcnView();
    renderLcn();
  };
  window.lcnFilterType = function (v) {
    lcnTypeFilter = v || "all";
    saveLcnView();
    renderLcn();
  };
  // "All devices" or one of them (a second click on it shows all again).
  function lcnDeviceGrid() {
    return gridBtn("lcnFilterHeadend", 0, t("All devices"), lcnHeFilter === 0, "w-full") +
      window.deviceButtons(HEADENDS, {
        pressed: lcnHeFilter,
        attrs: (h) => `onclick="lcnFilterHeadend(${h === lcnHeFilter ? 0 : h})"`,
      });
  }
  window.lcnFilterHeadend = function (v) {
    lcnHeFilter = HEADENDS.indexOf(+v) !== -1 ? +v : 0;
    saveLcnView();
    renderLcn();
  };
  window.lcnFilterCrypt = function (v) {
    lcnCryptFilter = v || "all";
    saveLcnView();
    renderLcn();
  };
  // LCN-status checkboxes (filter modal): checking one sets its value,
  // unchecking falls back to 'all'. The three checkboxes are mutually
  // exclusive but stay checkboxes (not radios) so any one of them can be
  // individually cleared — lcnSyncFilterModal() re-applies the resulting
  // state to all of them on the next render.
  window.lcnToggleLcnStatus = function (v, checked) {
    lcnLcnFilter = checked && VALID_LCN_FILTERS.indexOf(v) !== -1 ? v : "all";
    saveLcnView();
    renderLcn();
  };
  // LCN join (All/With LCN/Without LCN): single-select like Type/Crypt,
  // shares lcnLcnFilter with the LCN-status checkboxes below it — "with"/
  // "without" are just two more mutually-exclusive values of that state.
  window.lcnFilterLcnStatus = function (v) {
    lcnLcnFilter = VALID_LCN_FILTERS.indexOf(v) !== -1 ? v : "all";
    saveLcnView();
    renderLcn();
  };

  // === External-service Add / Remove ===============================
  // Add an entry from outside the local headend (other headend, manual
  // channel list maintenance, …). LCN + name + SID are required; type
  // defaults to SDTV (DVB service_type=1), TSID / ONID / source IP are
  // optional. LCN dup check refuses commit with a warning toast and red
  // border on the LCN input — user fixes inline, no modal hop.
  window.lcnAddExternal = function () {
    const lcnInp = document.getElementById("ov-ext-lcn");
    const nameInp = document.getElementById("ov-ext-name");
    const typeSel = document.getElementById("ov-ext-type");
    const sidInp = document.getElementById("ov-ext-sid");
    const tsidInp = document.getElementById("ov-ext-tsid");
    const onidInp = document.getElementById("ov-ext-onid");
    const srcInp = document.getElementById("ov-ext-source");
    if (!lcnInp || !nameInp || !typeSel || !sidInp) return;

    const lcn = parseInt(lcnInp.value, 10) || 0;
    const name = (nameInp.value || "").trim();
    const serviceType = parseInt(typeSel.value, 10) || 1;
    const sid = parseInt(sidInp.value, 10) || 0;
    const tsId = +tsidInp.value;   // optional, empty = 0
    const onId = +onidInp.value;
    const source = ((srcInp ? srcInp.value : "") || "").trim();

    // Clear stale invalid-state markers before re-validating.
    [lcnInp, nameInp, sidInp, tsidInp, onidInp].forEach((el) => el.classList.remove("input-error"));

    const errors = [];
    if (lcn < 1 || lcn > LCN_MAX) { lcnInp.classList.add("input-error"); errors.push("LCN"); }
    if (!name)                { nameInp.classList.add("input-error"); errors.push(t("Program name")); }
    if (sid < 1 || sid > 65535) { sidInp.classList.add("input-error"); errors.push("SID"); }
    [[tsidInp, tsId, "TSID"], [onidInp, onId, "ONID"]].forEach(([el, v, name]) => {
      if (Number.isInteger(v) && v >= 0 && v <= 65535) return;
      el.classList.add("input-error");
      errors.push(name);
    });
    if (errors.length) {
      if (typeof window.showToast === "function") {
        window.showToast(t("Missing or invalid") + ": " + errors.join(", "),
          { variant: "warning", duration: 4000 });
      }
      return;
    }

    // A shared LCN is allowed: the entry is added, a warning toast says so, and the
    // LCN table marks the duplicate fields.
    if (getAllLcns(null).indexOf(lcn) !== -1 && typeof window.showToast === "function") {
      window.showToast(t("LCN") + " " + lcn + " " + t("is already in use."),
        { variant: "warning", duration: 4000 });
    }

    if (!SITE.externalServices) SITE.externalServices = [];
    SITE.externalServices.push({
      uid: nextExternalUid(),
      id: sid,                     // SID — kept as .id to mirror svcSid() helper
      lcn: lcn,
      name: name,
      type: serviceTypeToLabel(serviceType),
      serviceType: serviceType,
      tsId: tsId,
      onId: onId,
      source: source,
    });

    // Clear the form so the user can immediately add the next entry. Keep the
    // type select on its last choice (likely the same for a batch of entries).
    [lcnInp, nameInp, sidInp, tsidInp, onidInp, srcInp].forEach((el) => { if (el) el.value = ""; });
    mark();
    renderLcn();
    const dlg = document.getElementById("ov-ext-modal");
    if (dlg && typeof dlg.close === "function") dlg.close();
  };

  window.lcnRemoveExternal = async function (uid) {
    const ext = getExternalByUid(uid);
    if (!ext) return;
    const ok = await window.confirmDialog({
      title: t("Remove external entry"),
      message: t("Remove") + " " + window.svcName(ext) + " (" + t("LCN") + " " + (ext.lcn || "—") + ")?",
      confirmText: t("Remove"),
      variant: "error",
    });
    if (!ok) return;
    SITE.externalServices = (SITE.externalServices || []).filter((e) => e.uid !== uid);
    mark();
    renderLcn();
  };

  // Takes the selected visible rows off the LCN list. Output programs move to the
  // pool of the Add-program dialog; external and missing ones are gone for good.
  window.lcnRemoveSelected = async function () {
    const order = lcnVisibleOrder().filter((e) => lcnSelection.has(e.key));
    if (!order.length) return;
    const final = order.filter((e) => e.kind !== "int").length;
    const pooled = order.length - final;
    const msg = [];
    if (pooled) msg.push(t("Programs from the output:") + " " + pooled + ". " + t("They lose their LCN and can be added again with +. The output keeps running."));
    if (final) msg.push(t("External or unavailable programs:") + " " + final + ". " + t("They are deleted and cannot be added again from the list."));
    const ok = await window.confirmDialog({
      title: t("Remove programs from the LCN list?"),
      message: msg.join(" "),
      confirmText: t("Remove"),
      variant: "error",
    });
    if (!ok) return;
    const keys = new Set(order.map((e) => e.key));
    order.filter((e) => e.kind === "int").forEach((e) => { e.svc.lcn = 0; });
    SITE.lcnRemoved = SITE.lcnRemoved.concat(order.filter((e) => e.kind === "int" && !e.inactive).map((e) => e.key)).sort();
    SITE.externalServices = (SITE.externalServices || []).filter((e) => !keys.has("ext-" + e.uid));
    SITE.lcnKept = SITE.lcnKept.filter((k) => !keys.has(k.key));
    if (SITE.lcnOrder) SITE.lcnOrder = SITE.lcnOrder.filter((k) => !keys.has(k));
    keys.forEach((k) => lcnSelection.delete(k));
    mark();
    renderLcn();
    window.showToast(t("Removed from the LCN list") + " (" + order.length + ")", { variant: "success" });
  };

  // === Add-program dialog: pool of removed programs ================
  const lcnPoolSel = new Set();
  window.openLcnAddDialog = function () {
    lcnPoolSel.clear();
    document.getElementById("lcn-pool-search").value = "";
    renderLcnPool();
    document.getElementById("ov-ext-modal").showModal();
    document.activeElement.blur();
  };
  window.renderLcnPool = function () {
    const pool = lcnPool();
    const searchEl = document.getElementById("lcn-pool-search");
    const q = searchEl.value.trim().toLowerCase();
    searchEl.disabled = !pool.length;
    const rows = pool.filter((e) => window.svcName(e.svc).toLowerCase().includes(q))
      .sort(window.compareBy((e) => window.svcName(e.svc).toLowerCase(), "asc"));
    document.getElementById("lcn-pool-list").innerHTML = rows.map((e) =>
      `<li><label class="flex items-center gap-3 px-3 py-2 cursor-pointer">
         <input type="checkbox" class="checkbox checkbox-primary" data-pool-key="${e.key}" ${lcnPoolSel.has(e.key) ? "checked" : ""}
                onchange="lcnPoolToggle(this)">
         <span class="flex-1 min-w-0 truncate">${window.escapeHtml(window.svcName(e.svc))}</span>
         <span class="text-sm text-base-content/70 whitespace-nowrap">${tunerTag(e.tN)} · ${window.svcTypeMeta(e.svc).label}</span>
       </label></li>`).join("") ||
      `<li class="px-3 py-2 text-base-content/70">${t(pool.length ? "No programs match" : "No removed programs")}</li>`;
    syncLcnPoolBtn();
  };
  window.lcnPoolToggle = function (cb) {
    lcnPoolSel[cb.checked ? "add" : "delete"](cb.dataset.poolKey);
    syncLcnPoolBtn();
  };
  function syncLcnPoolBtn() {
    document.getElementById("lcn-pool-count").textContent = lcnPoolSel.size ? " (" + lcnPoolSel.size + ")" : "";
    document.getElementById("lcn-pool-add").disabled = !lcnPoolSel.size;
  }
  // Back on the list: without a number, at the end.
  window.lcnAddFromPool = function () {
    const n = lcnPoolSel.size;
    SITE.lcnOrder = lcnManualOrder(collectLcnEntries()).map((e) => e.key).concat([...lcnPoolSel]);
    SITE.lcnRemoved = SITE.lcnRemoved.filter((k) => !lcnPoolSel.has(k));
    document.getElementById("ov-ext-modal").close();
    mark();
    renderLcn();
    window.showToast(t("Added to the LCN list") + " (" + n + ")", { variant: "success" });
  };

  // === LCN render ==================================================
  // Source IP per entry: external entries carry the IP directly on .source
  // (came from the Add fieldset). Internal entries read from their SPTS row
  // or the modulator they're bound to. Feeds the Details-modal Output field.
  function lcnSourceIpForEntry(entry) {
    if (entry.kind === "ext") return entry.svc.source || "";
    if (entry.kind === "gone") return "";
    const svc = entry.svc;
    const mode = modeOf(entry.tN);
    if (mode === "mpts" && svc.mpts) {
      const m = lcnCfg(entry.tN).mpts.find((x) => x.id === svc.mpts);
      return (m && m.ip) || "";
    }
    if (mode === "spts") return svc.ip || "";
    return "";
  }
  // Output = destination IP:port for the Details modal. External entries
  // never carry a port (the Add-external fieldset has none), so they show
  // IP-only when a source is set. No IP at all → "External" for external
  // entries (they have no device output to begin with, unlike an internal
  // service that's simply unassigned), "Unassigned" for internal ones.
  function lcnOutputDisplay(entry) {
    if (entry.kind === "gone") return t("Not available");
    const ip = lcnSourceIpForEntry(entry);
    if (!ip) return entry.kind === "ext" ? t("External") : t("Unassigned");
    let port = "";
    if (entry.kind === "int") {
      const svc = entry.svc;
      const mode = modeOf(entry.tN);
      if (mode === "mpts" && svc.mpts) {
        const m = lcnCfg(entry.tN).mpts.find((x) => x.id === svc.mpts);
        if (m && m.port) port = ":" + m.port;
      } else if (mode === "spts" && svc.port) {
        port = ":" + svc.port;
      }
    }
    return ip + port;
  }

  // Details modal: read-only SID/TSID/ONID/Origin/Tuner/Output for one LCN
  // row. kind "int" takes (tN, sid); kind "ext" takes (uid). External
  // entries additionally get a Remove action in the modal footer — their
  // only deletion path now that the table itself doesn't carry one.
  window.lcnShowDetails = function (kind, a, b) {
    const entry = kind === "ext"
      ? { kind: "ext", svc: getExternalByUid(a) }
      : kind === "gone" ? { kind: "gone", svc: SITE.lcnKept.find((k) => k.key === a) }
      : { kind: "int", tN: a, svc: lcnService(a, b) };
    if (!entry.svc) return;
    const svc = entry.svc;
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const setHtml = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    // Same colour coding as the Type/Encrypt table columns (svcTypeMeta/svcCryptMeta).
    const tm = window.svcTypeMeta(svc);
    const cm = window.svcCryptMeta(svc);
    setHtml("ov-lcn-details-type", `<span class="${tm.cls}">${tm.label}</span>`);
    setHtml("ov-lcn-details-crypt", `<span class="${cm.cls}">${cm.label}</span>`);
    set("ov-lcn-details-sid", window.svcSid(svc) || "—");
    set("ov-lcn-details-tsid", svc.tsId || "—");
    set("ov-lcn-details-onid", svc.onId || "—");
    set("ov-lcn-details-origin", entry.kind === "ext" ? t("External") : t("Internal"));
    // Device row (mirrors the table column that is hidden below md); only with several headends or a missing program.
    ["ov-lcn-details-device-dt", "ov-lcn-details-device"].forEach((id) => { document.getElementById(id).hidden = !MULTI && entry.kind !== "gone"; });
    const gone = entry.kind === "gone";
    set("ov-lcn-details-device", gone ? svc.device || "—" : entry.kind === "int" ? window.headendLabel(hidOf(entry.tN)) : "—");
    set("ov-lcn-details-tuner", gone ? "T" + svc.tuner : entry.kind === "int" ? tunerTag(entry.tN) : "—");
    set("ov-lcn-details-output", lcnOutputDisplay(entry));
    // Mono only for an actual IP:port; "External" / "Unassigned" stay in Sans.
    document.getElementById("ov-lcn-details-output")?.classList.toggle("font-mono", !!lcnSourceIpForEntry(entry));
    const removeBtn = document.getElementById("ov-lcn-details-remove");
    if (removeBtn) {
      removeBtn.classList.toggle("hidden", entry.kind !== "ext");
      removeBtn.onclick = entry.kind === "ext"
        ? () => { document.getElementById("ov-lcn-details-modal")?.close(); lcnRemoveExternal(svc.uid); }
        : null;
    }
    document.getElementById("ov-lcn-details-modal")?.showModal();
  };

  // Filter bar above the LCN table: Search (static markup) · single Filter
  // button (badge = active-filter count, opens ov-lcn-filter-modal). Same
  // data-qfilter rebuild-on-render approach the old per-attribute selects
  // used. Also keeps the chip row and the filter modal's controls in sync —
  // all three share one active-filter state, so they're refreshed together
  // on every renderLcn().
  function renderLcnFilterBar() {
    if (!window.mountFilterButton({
      searchId: "ov-lcn-search", modalId: "ov-lcn-filter-modal", activeCount: lcnActiveFilterCount(), textFrom: "sm",
    })) return;
    const searchLabel = document.getElementById("ov-lcn-search").closest("label");
    // Same thresholds as Programs (LCN needs a little less, but the two bars switch together); see renderTspFilterBar.
    const bp = MULTI ? BAR_BP[66] : BAR_BP[58];
    searchLabel.nextElementSibling?.classList.add(bp.showButton, "btn-sm");
    renderLcnToolbarFilters(searchLabel, bp);
    lcnSyncFilterModal(lcnStatusCounts());
    renderLcnChipRow();
  }

  // LCN toolbar filters from 64rem (see renderBarFilters): Device (several devices), one LCN-status select
  // (with / without LCN, duplicates, external, unassigned — one shared state), Type and Encrypt.
  function renderLcnToolbarFilters(searchLabel, bp) {
    const defs = [];
    if (MULTI) {
      // Own column id: the Programs toolbar already owns the popover "tsp-pop-he".
      defs.push({ col: "lcnhe", name: t("Device"), cls: "w-26", active: lcnHeFilter !== 0,
        label: lcnHeFilter ? window.headendTag(lcnHeFilter) : t("Device"),
        grid: '<div class="flex flex-col gap-2 w-72">' + lcnDeviceGrid() + "</div>" });
    }
    const states = [["all", "All"], ["with", "With LCN"], ["without", "Without LCN"], ["duplicates", "Duplicates"],
      ["external", "External"], ["unassigned", "Not in output"], ["gone", "Not available"]];
    const items = states.map(([v, label]) => gridBtn("lcnFilterLcnStatus", v, t(label), lcnLcnFilter === v)).join("");
    defs.push({ col: "lf", name: t("LCN status"), cls: "w-40", active: lcnLcnFilter !== "all",
      label: lcnLcnFilter === "all" ? t("LCN") : t(states.find(([v]) => v === lcnLcnFilter)[1]),
      grid: `<div class="grid gap-2 w-44">${items}</div>` });
    defs.push({ col: "type", name: t("Type"), join: ["TV", "Radio", "Data"], handler: "lcnFilterType", value: lcnTypeFilter });
    defs.push({ col: "crypt", name: t("Encrypt"), join: ["FTA", "CA"], handler: "lcnFilterCrypt", value: lcnCryptFilter });
    renderBarFilters(searchLabel, defs, bp);
  }

  // Number of active LCN-tab filters (the search input counts as one too)
  // — drives the Filter button's count badge and the empty-state check.
  function lcnActiveFilterCount() {
    let n = 0;
    if (lcnNameSearch) n++;
    if (lcnHeFilter) n++;
    if (lcnTypeFilter !== "all") n++;
    if (lcnCryptFilter !== "all") n++;
    if (lcnLcnFilter !== "all") n++;
    return n;
  }

  // Whole-bestand counts for the LCN-status checkboxes and the toolbar hint
  // badges — always computed over the full unfiltered entry set, independent
  // of Type/Crypt/search, so a count never drops to 0 just because its
  // own filter got switched on.
  function lcnStatusCounts() {
    const all = collectLcnEntries();
    const dupLcns = lcnDuplicateSet();
    let dup = 0, missing = 0, external = 0, unassigned = 0, gone = 0;
    all.forEach((x) => {
      const hasLcn = (+x.svc.lcn || 0) > 0;
      if (hasLcn && dupLcns.has(+x.svc.lcn)) dup++;
      if (!hasLcn) missing++;
      if (x.kind === "ext") external++;
      if (isEntryUnassigned(x)) unassigned++;
      if (x.kind === "gone") gone++;
    });
    return { dup, missing, external, unassigned, gone };
  }

  // Refreshes the "{visible} of {total}" text in both the chip row and the
  // filter modal's footer. Called from renderLcn() once the row-filter chain
  // (incl. search) has produced the final `flat` set.
  function updateLcnFilterCounts(visible, total) {
    const txt = visible + " " + t("of") + " " + total;
    const chipCount = document.getElementById("ov-lcn-chip-count");
    if (chipCount) chipCount.textContent = txt;
    const fmTotal = document.getElementById("ov-lcn-fm-total");
    if (fmTotal) fmTotal.textContent = txt;
    // Toolbar's persistent total counter — always the plain total, not
    // filter-dependent (the chip row above already covers "{visible} of
    // {total}" once a filter is active).
    const totalEl = document.getElementById("ov-lcn-total");
    if (totalEl) totalEl.textContent = total + " " + t("Programs");
  }

  // Syncs the filter modal's controls (Type/Encryption join buttons,
  // LCN-status/Channel-list checkboxes, live counts) to the current
  // filter state. The modal has no Apply/Cancel — it's pure reflection of the
  // same state the filter bar/chip row read, refreshed on every render.
  function lcnSyncFilterModal(counts) {
    const heWrap = document.getElementById("ov-lcn-fm-he-wrap");
    if (heWrap) {
      heWrap.classList.toggle("hidden", !MULTI);
      document.getElementById("ov-lcn-fm-he").innerHTML = lcnDeviceGrid();
    }
    const syncJoin = window.syncFilterJoin;
    syncJoin("ov-lcn-fm-type", "data-lcn-type", lcnTypeFilter);
    syncJoin("ov-lcn-fm-crypt", "data-lcn-crypt", lcnCryptFilter);
    syncJoin("ov-lcn-fm-has", "data-lcn-has", lcnLcnFilter);

    const syncCheckbox = (id, value, current) => {
      const cb = document.getElementById(id);
      if (cb) cb.checked = current === value;
    };
    syncCheckbox("ov-lcn-fm-dup", "duplicates", lcnLcnFilter);
    syncCheckbox("ov-lcn-fm-external", "external", lcnLcnFilter);
    syncCheckbox("ov-lcn-fm-unassigned", "unassigned", lcnLcnFilter);
    syncCheckbox("ov-lcn-fm-gone", "gone", lcnLcnFilter);

    const setCount = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
    setCount("ov-lcn-fm-dup-count", counts.dup);
    setCount("ov-lcn-fm-external-count", counts.external);
    setCount("ov-lcn-fm-unassigned-count", counts.unassigned);
    setCount("ov-lcn-fm-gone-count", counts.gone);
  }

  // Chip row: one badge per active filter (click = clear just that filter),
  // "Reset all" + the "{visible} of {total}" counter. Hidden entirely while
  // no filter is active.
  function renderLcnChipRow() {
    const row = document.getElementById("ov-lcn-chiprow");
    const list = document.getElementById("ov-lcn-chiplist");
    if (!row || !list) return;

    const chip = (label, kind) => window.filterChip(label, kind, "lcnClearFilter");

    let chips = "";
    if (lcnNameSearch) chips += chip('"' + lcnNameSearch + '"', "search");
    if (lcnHeFilter) chips += chip(window.headendTag(lcnHeFilter), "he");
    if (lcnTypeFilter !== "all") chips += chip(t(lcnTypeFilter), "type");
    if (lcnCryptFilter !== "all") chips += chip(t(lcnCryptFilter), "crypt");
    if (lcnLcnFilter === "with") chips += chip(t("With LCN"), "lf");
    else if (lcnLcnFilter === "duplicates") chips += chip(t("Duplicates"), "lf");
    else if (lcnLcnFilter === "without") chips += chip(t("Without LCN"), "lf");
    else if (lcnLcnFilter === "external") chips += chip(t("External"), "lf");
    else if (lcnLcnFilter === "unassigned") chips += chip(t("Not in output"), "lf");
    else if (lcnLcnFilter === "gone") chips += chip(t("Not available"), "lf");

    if (!chips) { row.hidden = true; return; }
    row.hidden = false;
    list.innerHTML = chips;
  }

  // Clears a single filter (chip click) — kind matches the chip's data below.
  window.lcnClearFilter = function (kind) {
    if (kind === "search") {
      lcnNameSearch = "";
      const el = document.getElementById("ov-lcn-search");
      if (el) el.value = "";
    } else if (kind === "he") lcnHeFilter = 0;
    else if (kind === "type") lcnTypeFilter = "all";
    else if (kind === "crypt") lcnCryptFilter = "all";
    else if (kind === "lf") lcnLcnFilter = "all";
    saveLcnView();
    renderLcn();
  };

  // "Reset all" (chip row) — clears search + every LCN-tab filter.
  window.lcnResetFilters = function () {
    lcnNameSearch = ""; lcnTypeFilter = "all"; lcnCryptFilter = "all";
    lcnLcnFilter = "all"; lcnHeFilter = 0;
    const el = document.getElementById("ov-lcn-search");
    if (el) el.value = "";
    saveLcnView();
    renderLcn();
  };

  // LCNs used more than once across the full unfiltered entry list — computed
  // independently of Tuner/Type/Crypt/search so the Duplicates filter always
  // reflects real collisions, not an artifact of a narrower view.
  function lcnDuplicateSet() {
    const counts = {};
    collectLcnEntries().forEach((e) => {
      const l = +e.svc.lcn || 0;
      if (l) counts[l] = (counts[l] || 0) + 1;
    });
    const dups = new Set();
    for (const k in counts) if (counts[k] > 1) dups.add(+k);
    return dups;
  }

  function renderLcnHead() {
    const head = document.getElementById("ov-lcn-thead");
    if (!head) return;
    window.setInnerHTMLPreservingFocus(head, `
      <tr>
        ${MULTI ? `<th class="${COL_MD}">${t("Device")}</th>` : ""}
        <th class="w-24">
          <span class="th-sort inline-flex items-center gap-1"
                onclick="lcnSortBy('lcn')">
            ${t("LCN")}${window.sortIndicator(lcnSort, "lcn")}
          </span>
        </th>
        <th>
          <span class="th-sort inline-flex items-center gap-1"
                onclick="lcnSortBy('name')">
            ${t("Program name")}${window.sortIndicator(lcnSort, "name")}
          </span>
        </th>
        <th class="th-sort ${COL_XL}" onclick="lcnSortBy('type')">
          <span class="inline-flex items-center gap-1">${t("Type")}${window.sortIndicator(lcnSort, "type")}</span>
        </th>
        <th class="${COL_XL}">${t("Encrypt")}</th>
        <th></th>
      </tr>`);
  }

  // Dragging is single-row-only — with 2+ rows selected, "which row actually moves" is
  // ambiguous. With a filter or search, the shift and the saved order would skip the
  // hidden rows and create duplicate numbers.
  const lcnFilterActive = () => lcnHeFilter !== 0 || lcnTypeFilter !== "all" || lcnCryptFilter !== "all" ||
    lcnLcnFilter !== "all" || !!lcnNameSearch;
  const lcnDragBlocked = () => lcnSelection.size > 1 || lcnFilterActive();

  function renderLcnRow(entry) {
    const svc = entry.svc;
    const rowKey = entry.key;
    const isExt = entry.kind === "ext";
    const isGone = entry.kind === "gone";
    const he = entryHe(entry);
    const dragDisabled = lcnDragBlocked();
    const dragHandleLabel = lcnSelection.size > 1 ? t("Disabled during multi-selection")
      : dragDisabled ? t("Disabled while a filter or search is active") : t("Drag to reorder");
    // Same per-type colour coding as the Programs table (svcTypeMeta, shared
    // via renderSvcNameCell's sub-line). Encryption reuses the Programs
    // table's CAM-aware pip (renderLockIcon) instead of the raw crypt-flag
    // lock icon (svcCryptCell) — shows actual descrambling status, not just
    // the tuner-input scrambled attribute. Degrades to an empty cell for
    // external entries (no crypt/decrypt field on SITE.externalServices).
    const tm = window.svcTypeMeta(svc);
    const typeCell = `<span class="${tm.cls}">${tm.label}</span>`;
    const cryptCell = isGone ? "" : renderLockIcon(svc, isExt ? undefined : camSlotsOf(he));
    // Device column only with more than one headend; external entries have none.
    const deviceCell = MULTI ? `<td class="${COL_MD}">${HEADENDS.includes(he) ? window.deviceChip(he) : ""}</td>` : "";
    const onblurHandler = isExt
      ? `setLcnFromLcnTableExternal(${svc.uid},this,event)`
      : isGone ? "setLcnFromLcnTableGone(this,event)"
      : `setLcnFromLcnTable(${entry.tN},${svc.id},this,event)`;
    // Details opens the read-only info modal (SID/TSID/ONID/Tuner/Output);
    // external entries carry their Remove action inside that modal instead
    // of a dedicated table button (they have no other home in the app).
    const detailsHandler = isExt
      ? `lcnShowDetails('ext',${svc.uid})`
      : isGone ? `lcnShowDetails('gone','${rowKey}')`
      : `lcnShowDetails('int',${entry.tN},${svc.id})`;
    const detailsBtn = `<button type="button" class="btn btn-ghost btn-sm btn-square"
                 title="${t("Details")}"
                 aria-label="${t("Details")}"
                 onclick="${detailsHandler}">
           <span class="ico ico-dots ico-16"></span>
         </button>`;
    // Row tint communicates state at a glance:
    //   inactive (not selected in TS Processing, lingering only because of LCN) → text-warning
    //   active without LCN yet                                               → text-base-content/80 (subtle dim)
    //   active with LCN                                                      → default (no tint)
    // Mono cells (SID/TSID/ONID) keep their /70 secondary dim only in the
    // default state; in tinted states the override is dropped so the row's
    // color carries through cleanly.
    const hasLcn = (+svc.lcn || 0) > 0;
    let rowTint = "";
    if (entry.inactive) rowTint = "text-warning";
    else if (!hasLcn) rowTint = "text-base-content/80";
    // Selection background composes with the state tint (text color) — same
    // bg-primary/10 the Programs-tab grid rows use for isSelected().
    const rowClasses = [rowTint, lcnSelection.has(rowKey) ? "bg-primary/10" : ""].filter(Boolean).join(" ");
    const rowCls = rowClasses ? ` class="${rowClasses}"` : "";
    // Drag-handle (grip icon) is the SortableJS handle — explicit trigger so
    // tapping the program-name text next to it doesn't start a drag. Sits in
    // the Program-name cell so the visual association "this row I'm dragging"
    // is by the most identifying value (name, not the numeric LCN). Cursor
    // flips to grabbing on :active via CSS.
    return `
      <tr data-lcn-key="${rowKey}"${rowCls}>
        ${deviceCell}
        <td>
          <input class="input w-16 ov-lcn-in" type="text" inputmode="numeric"
                 value="${svc.lcn || ""}"
                 onblur="${onblurHandler}"
                 oninput="validateLcnInput(this)">
        </td>
        <td class="ov-lcn-c-name cursor-pointer" title="${window.escapeHtml(t("Click to select — Shift-click to select a range"))}">
          <div class="flex items-center gap-2">
            <span class="ico ico-grip-vertical ico-16 shrink-0 ov-lcn-handle${dragDisabled ? " text-base-content/20 cursor-not-allowed" : " text-base-content/70 cursor-grab"}"
                  aria-label="${dragHandleLabel}" title="${dragHandleLabel}"></span>
            <div class="flex flex-col min-w-0">
              <span class="text-base font-medium truncate max-w-80">${window.escapeHtml(window.svcName(svc))}</span>
              ${isGone ? `<span class="text-sm">${t("Not available")}</span>` : ""}
              <span class="xl:hidden text-xs text-base-content/60"><span class="${tm.cls}">${tm.label}</span>${isExt ? "" : " · " + window.svcCryptMeta(svc).label}</span>
            </div>
          </div>
        </td>
        <td class="${COL_XL}">${typeCell}</td>
        <td class="${COL_XL}">${cryptCell}</td>
        <td>${detailsBtn}</td>
      </tr>`;
  }

  function lcnManualOrder(flat) {
    if (!Array.isArray(SITE.lcnOrder) || !SITE.lcnOrder.length) return flat;
    const keyMap = new Map(flat.map((e) => [e.key, e]));
    const ordered = [];
    const seen = new Set();
    SITE.lcnOrder.forEach((k) => {
      const e = keyMap.get(k);
      if (e && !seen.has(k)) { ordered.push(e); seen.add(k); }
    });
    flat.forEach((e) => { if (!seen.has(e.key)) ordered.push(e); });
    return ordered;
  }

  function renderLcn() {
    const tbody = document.getElementById("ov-lcn-tbody");
    if (!tbody) return;
    renderLcnHead();
    renderLcnFilterBar();

    // The program-search input is static markup so it survives table
    // re-renders without losing focus. Sync its value from
    // the persisted state here, but only when it's not the active element —
    // never clobber an in-progress keystroke.
    const _lcnSearchEl = document.getElementById("ov-lcn-search");
    if (_lcnSearchEl && document.activeElement !== _lcnSearchEl && _lcnSearchEl.value !== lcnNameSearch) {
      _lcnSearchEl.value = lcnNameSearch;
    }

    // Unified entry set: every internal service with select=1 plus every
    // external entry. Adding/removing internal services happens in the
    // Services tab; externals come from the Add fieldset above the table.
    // Duplicate set is computed BEFORE any filter narrows the list — a
    // colliding pair must stay detectable even if Tuner/Type/Crypt would
    // otherwise hide one half of it.
    let flat = collectLcnEntries();
    const lcnTotalCount = flat.length;
    const dupLcns = lcnLcnFilter === "duplicates" ? lcnDuplicateSet() : null;
    if (lcnHeFilter) flat = flat.filter((x) => entryHe(x) === lcnHeFilter);
    if (lcnTypeFilter !== "all") flat = flat.filter((x) => (x.svc.type || "TV") === lcnTypeFilter);
    if (lcnCryptFilter === "CA") flat = flat.filter((x) => x.svc.crypt === "CA");
    else if (lcnCryptFilter === "FTA") flat = flat.filter((x) => x.svc.crypt !== "CA");
    if (lcnLcnFilter === "with") flat = flat.filter((x) => (+x.svc.lcn || 0) > 0);
    else if (lcnLcnFilter === "without") flat = flat.filter((x) => !((+x.svc.lcn || 0) > 0));
    else if (lcnLcnFilter === "duplicates") flat = flat.filter((x) => dupLcns.has(+x.svc.lcn || 0));
    else if (lcnLcnFilter === "external") flat = flat.filter((x) => x.kind === "ext");
    else if (lcnLcnFilter === "unassigned") flat = flat.filter((x) => isEntryUnassigned(x));
    else if (lcnLcnFilter === "gone") flat = flat.filter((x) => x.kind === "gone");
    if (lcnNameSearch) {
      flat = flat.filter((x) => window.svcName(x.svc).toLowerCase().indexOf(lcnNameSearch) !== -1);
    }
    updateLcnFilterCounts(flat.length, lcnTotalCount);

    // Manual order from drag-and-drop. Only kicks in when no column sort is
    // active — column sort takes precedence (user explicitly asked for an
    // alphabetical / numeric view in that case). Entries added since the last
    // save (not in cfg.lcnOrder) are appended at the end so they're never
    // hidden from the user. Entries in cfg.lcnOrder but no longer in `flat`
    // (removed via Programs tab or external delete) are silently skipped.
    if (!lcnSort.col) flat = lcnManualOrder(flat);

    // Sort. Empty values get sent to the bottom of asc-order (Infinity / 99999
    // sentinel) so rows without an LCN/ID/IP cluster below the populated set
    // instead of cluttering the top. Destination-IP sort uses ipToNum (treats
    // the dotted-quad as an unsigned 32-bit int) for proper numeric ordering
    // — string-compare would put 239.0.0.100 before 239.0.0.20.
    if (lcnSort.col === "lcn") {
      flat.sort(window.compareBy((x) => +x.svc.lcn || 99999, lcnSort.dir));
    } else if (lcnSort.col === "name") {
      flat.sort(window.compareBy((x) => window.svcName(x.svc).toLowerCase(), lcnSort.dir));
    } else if (lcnSort.col === "type") {
      flat.sort(window.compareBy((x) => String(x.svc.type || "").toLowerCase(), lcnSort.dir));
    } else if (lcnSort.col === "sid") {
      flat.sort(window.compareBy((x) => +window.svcSid(x.svc) || 99999, lcnSort.dir));
    } else if (lcnSort.col === "tsid") {
      flat.sort(window.compareBy((x) => +x.svc.tsId || 99999, lcnSort.dir));
    } else if (lcnSort.col === "onid") {
      flat.sort(window.compareBy((x) => +x.svc.onId || 99999, lcnSort.dir));
    }

    let html = "";
    if (flat.length === 0) {
      const msg = lcnFilterActive()
        ? t("No programs match")
        : lcnPool().length ? t("All programs were removed from the LCN list — add them again with +")
        : t("No programs selected for output — select programs in the Programs tab first");
      html = window.emptyRow(MULTI ? 6 : 5, msg);
    } else {
      flat.forEach((it) => { html += renderLcnRow(it); });
    }
    window.patchRows(tbody, html);
    markAllLcnDups();
    initLcnSortable();
    syncLcnHeadCheckbox(flat);
  }

  // Tri-state sync for the selbar select-all checkbox (+ count/hint and the Number selected… button) — same
  // pattern as the Programs-tab thead checkbox (indeterminate can't be set
  // via markup, only the DOM property). `flat` is the already filtered/
  // sorted visible list renderLcn() just rendered. The checkbox itself
  // lives outside the tbody (static popover markup, see tsprocessing.html),
  // so it survives renderLcn()'s innerHTML rebuild — same reasoning as
  // syncLcnGearMenu().
  function syncLcnHeadCheckbox(flat) {
    const headCb = document.getElementById("ov-lcn-head-sel");
    if (!headCb) return;
    const n = flat.filter((e) => lcnSelection.has(e.key)).length;
    headCb.checked = flat.length > 0 && n === flat.length;
    headCb.indeterminate = n > 0 && n < flat.length;
    headCb.disabled = !flat.length;
    const total = lcnSelectionCount();
    document.getElementById("ov-lcn-sel-count").textContent =
      total ? total + " " + t("selected") : "";
    document.getElementById("ov-lcn-numsel-btn").disabled = !total;
    document.getElementById("ov-lcn-remove-btn").disabled = !n;
  }

  // Options-popover checkbox onchange — selects or deselects every currently
  // visible (filtered/sorted) row. Unlike a plain "Select all" button this
  // also supports the reverse (uncheck clears the visible selection),
  // matching a normal select-all-checkbox convention.
  window.lcnHeadSelectToggle = function (checked) {
    const order = lcnVisibleOrder();
    if (checked) order.forEach((e) => lcnSelection.add(e.key));
    else order.forEach((e) => lcnSelection.delete(e.key));
    renderLcn();
    refreshActionBar();
  };

  // === LCN drag-and-drop reorder via SortableJS ===================
  // The LCN tab is the channel-list editor: row order = display order for
  // the end-user channel list. Drag-and-drop persists a manual sequence in
  // cfg.lcnOrder (array of row-keys). Column sort overrides the manual order
  // for the duration of the sort; dragging while sorted auto-clears the sort
  // so the visual order matches the intent. Touch is handled natively by
  // SortableJS (no polyfill needed). One-time init guarded by null-check —
  // renderLcn() rebuilds tbody.innerHTML on every update, so the Sortable
  // instance must be destroyed and re-created against the fresh DOM.
  let lcnSortable = null;
  function initLcnSortable() {
    const tbody = document.getElementById("ov-lcn-tbody");
    if (!tbody || typeof Sortable === "undefined") return;
    // SortableJS 1.15.6 UMD bundles Swap + MultiDrag and auto-mounts them
    // on script-load. The plugin constructors aren't exposed on the global
    // Sortable namespace in the UMD wrapper (only via ESM), so a manual
    // Sortable.mount(new Sortable.MultiDrag()) wouldn't work — but it's
    // also unnecessary because the bundle pre-mounts everything.
    if (lcnSortable) lcnSortable.destroy();
    const opts = {
      handle: ".ov-lcn-handle",
      disabled: lcnDragBlocked(),   // re-evaluated every render
      animation: 150,
      ghostClass: "ov-lcn-ghost",
      chosenClass: "ov-lcn-chosen",
      dragClass: "ov-lcn-drag",
      // fallbackOnBody puts the drag-clone on <body> so it floats freely over
      // the page without being clipped by the tbody's overflow context.
      fallbackOnBody: true,
      // swapThreshold below 1 makes the drop-into-target trigger as soon as
      // the cursor crosses ~65 % of the target row — feels more responsive
      // than the default 1.0 which requires fully overlapping the target.
      swapThreshold: 0.65,
      onStart: handleLcnDragStart,
      onEnd: handleLcnDrop,
    };
    if (lcnDragMode === "swap") {
      opts.swap = true;
      opts.swapClass = "ov-lcn-swap-highlight";
    }
    lcnSortable = Sortable.create(tbody, opts);
    syncLcnGearMenu();
  }

  // Reflects the persisted drag-mode preference on the gear modal's
  // Insert/Swap join buttons — active/ghost class, same pattern as the
  // Programs-tab filter modal's syncJoin(). Modal markup sits outside the
  // tbody, so it survives renderLcn()'s innerHTML rebuild; still called
  // after every (re-)render for the initial-load case.
  function syncLcnGearMenu() {
    const host = document.getElementById("ov-lcn-gear-dragmode");
    if (!host) return;
    host.querySelectorAll("[data-lcn-dragmode]").forEach((btn) => {
      const active = btn.getAttribute("data-lcn-dragmode") === lcnDragMode;
      btn.className = "btn btn-sm flex-1 join-item" + (active ? " btn-primary" : " btn-ghost");
    });
  }

  window.setLcnDragMode = function (mode) {
    if (VALID_DRAG_MODES.indexOf(mode) === -1) return;
    if (mode === lcnDragMode) return;
    lcnDragMode = mode;
    saveLcnView();
    initLcnSortable();   // re-create with new plugin options
  };

  function handleLcnDragStart() {
    // Auto-clear column sort: if the user starts dragging while a sort is
    // active, the manual position they're about to set would be overwritten
    // by the sort on next render. Clearing sort up front matches user
    // intent ("I want manual order now").
    if (lcnSort.col) {
      lcnSort = { col: null, dir: null };
      saveLcnView();
      renderLcnHead();
    }
  }

  function handleLcnDrop(ev) {
    if (ev.oldIndex === ev.newIndex) return;
    // Read the post-drop row order from the DOM (SortableJS has already
    // physically moved the <tr>). data-lcn-key is the canonical row identity
    // that survives renders. Skip rows without a key (defensive: empty-state
    // row carries colspan but no key).
    const tbody = document.getElementById("ov-lcn-tbody");
    if (!tbody) return;
    const keys = [];
    tbody.querySelectorAll("tr[data-lcn-key]").forEach((tr) => {
      keys.push(tr.dataset.lcnKey);
    });

    // Insert-and-shift LCN values: the moved entry takes the LCN of the row
    // it was dropped on, entries between source and target shift by ±1 to
    // fill the gap. Only applies when BOTH the moved entry and the drop
    // target had LCN > 0 — LCN=0 entries are "unsorted" placeholders that
    // don't participate in the shift (matches the "sort first, assign LCN
    // afterwards" workflow from the original spec).
    //
    // Pre-drop LCN values are still intact on the .svc objects (CFG hasn't
    // been mutated yet). We re-resolve entries by key against the current
    // collectLcnEntries() to get .svc references in the post-drop visual
    // order, then mutate .lcn directly. After mutation: persist cfg.lcnOrder,
    // mark dirty, re-render.
    const keyToEntry = new Map(collectLcnEntries().map((e) => [e.key, e]));
    const visible = keys.map((k) => keyToEntry.get(k)).filter(Boolean);
    const moved = visible[ev.newIndex];
    // Insert-and-shift LCN mutation is sort-mode only. Swap/MultiDrag just
    // track the new visual order via cfg.lcnOrder — user re-numbers via
    // "Select all" + "Number selected…" if they want LCN values to follow.
    if (lcnDragMode === "sort" && moved && (+moved.svc.lcn || 0) > 0) {
      // Post-drop: target sits at newIndex ± 1 (shifted aside to make room
      // for moved). Direction tells us which.
      const targetIdx = ev.newIndex > ev.oldIndex ? ev.newIndex - 1 : ev.newIndex + 1;
      const target = visible[targetIdx];
      const targetLcn = target ? (+target.svc.lcn || 0) : 0;
      if (targetLcn > 0) {
        if (ev.newIndex > ev.oldIndex) {
          // Moved down: entries at new positions [oldIndex .. newIndex-1]
          // shift -1 (they filled the gap left by moved as it passed them).
          for (let i = ev.oldIndex; i <= ev.newIndex - 1; i++) {
            const s = visible[i].svc;
            if (+s.lcn > 1) s.lcn = +s.lcn - 1;
          }
        } else {
          // Moved up: entries at new positions [newIndex+1 .. oldIndex]
          // shift +1.
          for (let i = ev.newIndex + 1; i <= ev.oldIndex; i++) {
            const s = visible[i].svc;
            if (+s.lcn > 0 && +s.lcn < LCN_MAX) s.lcn = +s.lcn + 1;
          }
        }
        moved.svc.lcn = targetLcn;
      }
    } else if (lcnDragMode === "swap" && moved) {
      // Swap-plugin: rows at oldIndex and newIndex have exchanged positions.
      // The "moved" row (now at newIndex) was previously at oldIndex; the
      // partner that was at newIndex is now at oldIndex. If both have an
      // LCN > 0, exchange the LCN values too — otherwise leave LCNs alone
      // (position-only swap, matches the "sort first, assign LCN afterwards"
      // workflow).
      const partner = visible[ev.oldIndex];
      const movedLcn = +moved.svc.lcn || 0;
      const partnerLcn = partner ? (+partner.svc.lcn || 0) : 0;
      if (movedLcn > 0 && partnerLcn > 0) {
        moved.svc.lcn = partnerLcn;
        partner.svc.lcn = movedLcn;
      }
    }

    SITE.lcnOrder = keys;
    mark();
    renderLcn();   // re-init Sortable against the rebuilt tbody
  }

  return { renderLcn, renderLcnFilterBar, clearLcnSelection, prunedRemoved, keptForSave, reconcileKept };
};
