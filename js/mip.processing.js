/**
 * mip.processing.js — TS Processing page.
 *
 * Two sub-sections via tabs (Network-style, ?sec=services|lcn):
 *   - services  Service table (+ tuner filter, service detail modal opened via
 *               the per-row Edit icon, MPTS modulator drawer from the action bar).
 *               Also hosts the SI/PSI config: the NIT card (MPTS, above the
 *               search bar) plus an "Advanced settings" modal with EIT / SDT
 *               (both modes) and Unreferenced PIDs (MPTS only). Apply persists it
 *               via the same page-wide action bar.
 *   - lcn       Channel-list-wide LCN assignment (internal + external services),
 *               drag & drop reorder, renumber/shift/clear actions. Depends on
 *               TS-Processing (selection + modulator assignment), not on Output's
 *               destination config, hence it lives here rather than on
 *               outputip.html.
 */
(function () {
  "use strict";

  if (document.querySelector("[data-page='processing']") == null) return;

  // === Data model ====================================================================
  const HID = MipConfig.current();
  const SITE = MipConfig.loadSite();   // LCN order + external services, all headends
  let CFG = MipConfig.load(HID);
  CFG = MipConfig.buildServicesFromScan(CFG);

  let TSTYPE = CFG.output.tstype;
  const TUNERS = MipConfig.loadTuners(HID);
  const SVC = CFG.services;
  const MPTS = CFG.mpts;

  // All 16 tuner slots for the grouped TS-routing view. loadTuners() only yields
  // enabled+scanned tuners; here we pad the list to every slot so disabled tuners
  // stay visible as an empty group (no service rows). enabled comes straight from
  // the config (a disabled tuner is enabled === false). Freq/pol/std meta comes
  // from loadTuners for enabled tuners, else from the raw mip-tuner-N scan cache
  // so a disabled tuner still shows its last transponder position.
  function readScanMeta(n) {
    try {
      const raw = localStorage.getItem(MipConfig.scanKey(HID, n));
      if (!raw) return null;
      const scan = JSON.parse(raw);
      if (scan && scan.freq != null && scan.freq !== "") {
        return { freq: String(scan.freq), pol: scan.pol, std: scan.std || "DVB-S2" };
      }
    } catch (e) {}
    return null;
  }
  const TUNER_META = {};
  TUNERS.forEach((tn) => { TUNER_META[tn.n] = tn; });
  const ALL_TUNERS = [];
  for (let _n = 1; _n <= MipConfig.TUNER_COUNT; _n++) {
    const _tc = CFG.tuners[String(_n)];
    const _enabled = !(!_tc || _tc.inputSignal === "off");
    const _m = TUNER_META[_n] || readScanMeta(_n);
    ALL_TUNERS.push(_m
      ? { n: _n, enabled: _enabled, freq: _m.freq, pol: _m.pol, std: _m.std }
      : { n: _n, enabled: _enabled, freq: "", pol: "", std: "" });
  }

  // === All headends (LCN tab) ========================================================
  // Programs works on one headend (HID); the LCN list spans all of them. LCN
  // code addresses tuners by a running id: (headend - 1) * 16 + tuner number.
  const TC = MipConfig.TUNER_COUNT;
  const HEADENDS = MipConfig.headends();
  const MULTI = HEADENDS.length > 1;
  const CFGS = {};
  HEADENDS.forEach((h) => {
    CFGS[h] = h === HID ? CFG : MipConfig.buildServicesFromScan(MipConfig.load(h));
  });
  const hidOf = (id) => Math.floor((id - 1) / TC) + 1;
  const numOf = (id) => ((id - 1) % TC) + 1;
  const LCN_TUNERS = HEADENDS.flatMap((h) =>
    (h === HID ? TUNERS : MipConfig.loadTuners(h)).map((tn) => ({ n: (h - 1) * TC + tn.n })));
  const lcnCfg = (id) => CFGS[hidOf(id)];
  const lcnSvcs = (id) => lcnCfg(id).services[numOf(id)] || [];
  const lcnService = (id, sid) => lcnSvcs(id).find((s) => s.id === +sid);
  const modeOf = (id) => lcnCfg(id).output.tstype;
  const tunerTag = (id) => (MULTI ? "HE-" + hidOf(id) + " · " : "") + "T" + numOf(id);
  // "H<h>_T<n>_<sid>" → lcn, for every headend but the current one.
  function remoteLcns() {
    const out = {};
    HEADENDS.filter((h) => h !== HID).forEach((h) => {
      for (const tk in CFGS[h].services) {
        (CFGS[h].services[tk] || []).forEach((s) => { out["H" + h + "_T" + tk + "_" + s.id] = s.lcn || 0; });
      }
    });
    return out;
  }
  function remoteLcnChanges(h) {
    if (!_snapLcnRemote) return 0;
    const now = remoteLcns();
    return Object.keys(now).filter((k) => (!h || k.indexOf("H" + h + "_") === 0) && now[k] !== _snapLcnRemote[k]).length;
  }

  // Apply: the current headend, other headends whose LCNs changed, site data.
  function saveConfig() {
    const others = HEADENDS.filter((h) => h !== HID && remoteLcnChanges(h) > 0);
    return MipConfig.save(CFG) && others.every((h) => MipConfig.save(CFGS[h])) && MipConfig.saveSite(SITE);
  }

  let CAM_SLOTS = {};
  function loadCamSlots() {
    try {
      const d = JSON.parse(localStorage.getItem(MipConfig.camKey(HID)));
      CAM_SLOTS = (d && d.slots) ? d.slots : {};
    } catch (e) { CAM_SLOTS = {}; }
  }
  loadCamSlots();
  function camSlotsOf(h) {
    if (h === HID) return CAM_SLOTS;
    try { return JSON.parse(localStorage.getItem(MipConfig.camKey(h))).slots || {}; } catch (e) { return {}; }
  }

  // `slots` = CI hardware of the service's headend (default: the current one).
  function isDescrambling(svc, slots = CAM_SLOTS) {
    if (svc.crypt !== "CA" || !svc.decrypt) return false;
    const slot = slots[String(svc.decrypt)];
    return slot && slot.status === "active";
  }

  // Demo PID samples per service type.
  const SAMPLE_PIDS = {
    "TV": [
      { pid: 0, type: "PMT", out: 0, mode: "Pass" },
      { pid: 256, type: "H.264 Video", out: 256, mode: "Pass" },
      { pid: 257, type: "MPEG1 Audio", out: 257, mode: "Pass" },
      { pid: 258, type: "MPEG1 Audio", out: 258, mode: "Block" },
      { pid: 259, type: "Teletext", out: 259, mode: "Pass" },
      { pid: 260, type: "Private data", out: 260, mode: "Pass" },
    ],
    "Radio": [
      { pid: 0, type: "PMT", out: 0, mode: "Pass" },
      { pid: 300, type: "MPEG1 Audio", out: 300, mode: "Pass" },
      { pid: 301, type: "Private data", out: 301, mode: "Pass" },
    ],
    "Data": [
      { pid: 0, type: "PMT", out: 0, mode: "Pass" },
      { pid: 400, type: "Private data", out: 400, mode: "Pass" },
    ],
  };

  // === State =========================================================================
  let currentFilter = 0;
  let svcSort = { col: null, dir: null };
  let nameSearch = "";
  let rowFilter = "all"; // SPTS selection filter: 'all' | 'active' (selected) | 'inactive' (not selected)
  let typeFilter = "all"; // 'all' | 'TV' | 'Radio' | 'Data'
  let cryptFilter = "all"; // 'all' | 'FTA' | 'CA'
  let outputFilter = "all"; // 'all' | 'unassigned' | modulator id (MPTS mode only)
  // Per-tuner collapse state for the grouped grid view, persisted in
  // localStorage per mode so it survives the reload when switching between
  // TS-Processing and the Output page (they live on different HTML pages).
  // First visit (no stored state) uses the mode default: SPTS all expanded —
  // the per-program output fields are the primary editing surface; MPTS
  // collapsed (overview-first). Both stay collapsible via the chevron. An
  // active search/filter or specific tuner scope force-expands transiently
  // (autoExpandActive), independent of this set.
  const EXPANDED_KEY = "mip-tsp-expanded";
  function loadExpandedTuners() {
    try {
      const obj = JSON.parse(localStorage.getItem(EXPANDED_KEY) || "null");
      if (obj && Array.isArray(obj[TSTYPE])) {
        return new Set(obj[TSTYPE].filter((n) => Number.isInteger(n)));
      }
    } catch (e) { /* corrupt/missing — fall through to the mode default */ }
    const s = new Set();
    if (TSTYPE === "spts") TUNERS.forEach((tn) => s.add(tn.n));
    return s;
  }
  function saveExpandedTuners() {
    try {
      let obj = JSON.parse(localStorage.getItem(EXPANDED_KEY) || "null");
      if (!obj || typeof obj !== "object") obj = {};
      obj[TSTYPE] = Array.from(expandedTuners);
      localStorage.setItem(EXPANDED_KEY, JSON.stringify(obj));
    } catch (e) { /* quota/serialization — collapse state is non-critical */ }
  }
  const expandedTuners = loadExpandedTuners();
  let dirty = false;

  // Active sub-section (mirrors ?sec=). Initialised from URL in init().
  let currentSec = "services";

  // User-toggle for the inline aside at lg+ (default open). Independent from
  // the breakpoint gate: at lg+ this controls visibility of the inline panel;
  // at <lg the overlay-drawer is the surface and this flag is unused.
  let mptsInlineOpen = true;

  // === Helpers (shared with shell) ===================================================
  function getService(t, sid) {
    return SVC[t] && SVC[t].find((s) => s.id === +sid);
  }

  function mptsBitrates() {
    const br = {};
    MPTS.forEach((m) => { br[m.id] = 0; });
    TUNERS.forEach((t) => {
      (SVC[t.n] || []).forEach((s) => {
        if (s.select && s.mpts) br[s.mpts] = (br[s.mpts] || 0) + (s.br || 0);
      });
    });
    return br;
  }

  // Action-bar dirty marker — shared by every mutation entry point.
  let actionBar = null;
  // Dirty state is derived from the change snapshot (see changeCount). mark()
  // just re-evaluates the action bar — refreshActionBar() computes changeCount
  // and drives markDirty/clearDirty + Apply/Discard gating. Kept as mark() so the
  // many existing mutation call sites keep working.
  function mark() { refreshActionBar(); }

  // === Filter-bar handlers ===========================================================
  // Type / crypt / output selects route here; each sets its session state and
  // re-renders. The SPTS selection-state select maps onto rowFilter
  // ('all' | 'active' | 'inactive'): active = selected for TS output.
  window.filterType = function (v) { typeFilter = v || "all"; renderTable(); };
  window.filterCrypt = function (v) { cryptFilter = v || "all"; renderTable(); };
  window.filterOutput = function (v) { outputFilter = v || "all"; renderTable(); };
  window.filterSelection = function (v) {
    rowFilter = (v === "active" || v === "inactive") ? v : "all";
    renderTable();
  };

  window.sortSvc = function (col) {
    svcSort = window.cycleSort(svcSort, col);
    renderTable();
  };

  window.setNameSearch = function (v) {
    nameSearch = (v || "").toLowerCase();
    // Soft warning fill on the search box while it holds a query.
    const box = document.getElementById("tsp-ab-search");
    const label = box && box.closest(".input");
    if (label) label.classList.toggle("tsp-search-warn", !!nameSearch);
    renderTable();
  };

  window.clearNameSearch = function () {
    const el = document.getElementById("tsp-ab-search");
    if (el) { el.value = ""; el.focus(); }
    window.setNameSearch("");
  };

  // === Service-row helpers ===========================================================
  function renderLockIcon(svc, slots) {
    if (svc.crypt !== "CA") {
      if (svc.decrypt) {
        return '<span class="pip pip-lg" title="' +
          t("Open — routed through CAM, decryption not required") + " (CI " + svc.decrypt + ')"></span>';
      }
      return "";
    }
    if (svc.decrypt && isDescrambling(svc, slots)) {
      return '<span class="pip pip-lg pip-success" title="' +
        t("Descrambling") + " (CI " + svc.decrypt + ')"></span>';
    }
    if (svc.decrypt) {
      return '<span class="pip pip-lg pip-error" title="' +
        t("Descrambling error") + " (CI " + svc.decrypt + ')"></span>';
    }
    return '<span class="pip pip-lg pip-warning" title="' +
      t("Encrypted — no CAM assigned") + '"></span>';
  }

  function renderCamSelect(tN, svc) {
    // CAM assignment only makes sense once the service reaches the output:
    // in SPTS mode that means it's selected, in MPTS mode that a modulator is
    // assigned. Otherwise the select is disabled — any existing decrypt value
    // is preserved (the CAM page flags such a stale assignment as "Not active").
    const assignable = TSTYPE === "mpts" ? !!svc.mpts : !!svc.select;
    // MPTS: explain the disabled state (no modulator assigned yet) — SPTS's
    // "not selected" case is self-evident from the row's own Selected checkbox
    // right next to it, so no hint needed there.
    const hint = (TSTYPE === "mpts" && !assignable) ? ' title="' + t("Assign modulator first") + '"' : "";
    let opts = '<option value="0"' + (!svc.decrypt ? " selected" : "") + ">—</option>";
    for (let ci = 1; ci <= 6; ci++) {
      opts += '<option value="' + ci + '"' + (svc.decrypt === ci ? " selected" : "") + ">CI " + ci + "</option>";
    }
    return '<select class="select el-compact"' + (assignable ? "" : " disabled") + hint +
      ' onchange="setCam(' + tN + "," + svc.id + ',this.value)">' + opts + "</select>";
  }

  // MPTS assignment can be done in bulk from the panel on the right
  // (onMuxClick, selection-based) or per row from the M-cell button below,
  // which opens a 4x4 assign popover (wireMptsAssignPopover) — the group
  // header additionally shows a routing badge + a "Select tuner" bulk-select
  // button.

  // Per-modulator color coding: color cycles lime/cyan/indigo/fuchsia within
  // each group of 4 (M1..M4, M5..M8, …), lightness step (200/400/600/800)
  // marks the group itself, so M1..M16 are visually distinguishable at a
  // glance across the grid cell, the assign popover, and the SI/PSI NIT
  // table. Classes are fully spelled out (never string-interpolated at the
  // call site) — Tailwind's static scanner only picks up literal tokens, see
  // @source inline in input.css (S15).
  // MPTS colour coding M1–M16 is data-driven: every coloured element carries
  // data-mpts="<id>" and input.css maps that to the fill (--mpts-c) and on-colour
  // text (--mpts-fg). Hue = block of four (M1–M4 lime, M5–M8 cyan, M9–M12 fuchsia,
  // M13–M16 indigo), step = position within the block (200/300/400/500) — the
  // inverse of the DS cycle order (colour = block, lightness = position). No JS
  // colour table and no bg-/text- safelist; the active chip's border colour-mixes
  // against var(--mpts-c) in CSS.

  // MPTS grid cell: assigned modulator as a solid color-coded button (data-mpts
  // drives the colour, see input.css); "—" (ghost/dashed) when unassigned.
  // data-mpts-trig marks it for wireMptsAssignPopover's content/anchor wiring;
  // popovertarget does the actual open/close (see that function for why this is
  // safe with N triggers sharing one popover).
  function mgridMptsCell(tN, svc) {
    const label = svc.mpts ? "M" + svc.mpts : "—";
    const cls = svc.mpts ? "btn el-compact w-full border-none tsp-mpts-swatch tsp-mpts-pressed"
      : "btn btn-dash el-compact w-full";
    const sty = svc.mpts ? ' data-mpts="' + svc.mpts + '"' : "";
    return '<button type="button" class="' + cls + '"' + sty + ' data-mpts-trig data-tn="' + tN +
      '" data-sid="' + svc.id + '" popovertarget="tsp-mpts-assign-pop" title="' + t("Assign to modulator") + '" ' +
      'aria-haspopup="menu" aria-expanded="false">' + label + "</button>";
  }

  // === MPTS assign popover (per-row, opened from the M-cell button) ================
  // Singleton <div popover="auto">, created once and appended to <body> so it
  // survives every tbody re-render and renders in the top layer (escapes
  // .tsp-mg-svcwrap's overflow-x clip). CSS anchor positioning (position-anchor
  // here, DaisyUI's own .dropdown position-area rule does the rest — see
  // node_modules/daisyui/components/dropdown.css) replaces the old JS-computed
  // position: fixed coordinates, so the popover now tracks the trigger on
  // scroll natively, no reposition-on-scroll listener needed. Every
  // [data-mpts-trig] button carries the same popovertarget id: per the
  // Popover invoker spec, clicking a different trigger while the popover is
  // already open atomically closes and reopens it for the new trigger in one
  // operation, so there's no pointerdown/light-dismiss race between two
  // different triggers. We only need to (a) fill the popover with the right
  // row's content and (b) move the CSS anchor to the newly clicked trigger —
  // both done in a capture-phase click listener, which runs before the
  // popovertarget default action.
  // currentMptsTrig: the trigger the popover is open/opening for (a11y +
  // pickMptsAssign). mptsAnchorTrig: whichever trigger currently carries
  // anchor-name:--mpts-trig — tracked separately and NEVER cleared on close.
  // DaisyUI's popover close is an animated ~200ms fade (transition-property:
  // opacity,scale,display,overlay), so the element is still on-screen well
  // after the "closed" toggle fires; stripping anchor-name at close time
  // left position-anchor pointing at nothing mid-fade, and a position:fixed
  // element with no resolvable anchor and no inset falls back to its static
  // position — top-left of the viewport (a visible flash).
  // Leaving the stale anchor-name in place is harmless: only one trigger is
  // ever the *current* anchor source, and setMptsAnchor() clears the
  // previous owner before handing it to the next one.
  let currentMptsTrig = null;
  let mptsAnchorTrig = null;

  function setMptsAnchor(trig) {
    if (mptsAnchorTrig && mptsAnchorTrig !== trig) mptsAnchorTrig.style.removeProperty("anchor-name");
    mptsAnchorTrig = trig;
    trig.style.setProperty("anchor-name", "--mpts-trig");
  }

  function ensureMptsAssignPopover() {
    let pop = document.getElementById("tsp-mpts-assign-pop");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "tsp-mpts-assign-pop";
      pop.className = "dropdown menu shadow-xl bg-base-100 rounded-box p-4";
      pop.setAttribute("popover", "auto");
      pop.style.setProperty("position-anchor", "--mpts-trig");
      // "closed" can mean a genuine dismiss (Escape/outside click/pick) or
      // just the closing half of an atomic switch-to-a-different-trigger
      // (browser fires close+open back to back for that case). Defer the
      // aria-expanded/currentMptsTrig cleanup one microtask so a same-tick
      // reopen isn't wrongly undone — if it's still open by then, a new
      // trigger took over.
      pop.addEventListener("toggle", (e) => {
        if (e.newState === "open") { currentMptsTrig?.setAttribute("aria-expanded", "true"); return; }
        const trig = currentMptsTrig;
        queueMicrotask(() => {
          if (pop.matches(":popover-open")) return;
          trig?.setAttribute("aria-expanded", "false");
          if (currentMptsTrig === trig) currentMptsTrig = null;
        });
      });
      document.body.appendChild(pop);
    }
    return pop;
  }

  function populateMptsAssignPopover(trig) {
    const pop = ensureMptsAssignPopover();
    const tN = +trig.dataset.tn;
    const sid = +trig.dataset.sid;
    const svc = getService(tN, sid);
    if (!svc) return null;
    const current = +svc.mpts || 0;
    // Remux mode: every M other than this row's own tuner is dimmed (opacity-40,
    // same tone as the panel's muxAssignable dimming) — still clickable so
    // pickMptsAssign can explain via the Cross Multiplex modal instead of a
    // dead button.
    const locked = !crossMultiplexActive();
    let grid = '<div class="grid grid-cols-4 gap-2 w-44">';
    for (let m = 1; m <= MipConfig.MPTS_COUNT; m++) {
      const active = m === current;
      const dimmed = locked && !active && m !== tN;
      const cls = "btn btn-sm border-none transition-opacity tsp-mpts-swatch" +
        (active ? " tsp-mpts-pressed tsp-mpts-remove"
          : " tsp-mpts-raised" + (dimmed ? " opacity-40" : " opacity-60 hover:opacity-100"));
      const title = active ? t("Click to remove from") + " M" + m : "M" + m;
      grid += '<button type="button" class="' + cls + '" data-mpts="' + m +
        '" title="' + title + '" onclick="pickMptsAssign(' + m + ')">M' + m + "</button>";
    }
    grid += "</div>";
    pop.innerHTML = grid;
    return pop;
  }

  // One-time delegated wiring on document — survives tbody re-renders. Click
  // capture-phase so (a) it runs before the popovertarget default action
  // (content/anchor must be set before the popover shows) and (b) the row's
  // own [data-pick] selection handler (bubble phase) doesn't also fire when
  // a trigger is clicked. Open/close/switch-row and outside-click/Escape
  // dismissal are all native (popover="auto" + popovertarget) — nothing to
  // wire up for those here.
  function wireMptsAssignPopover() {
    ensureMptsAssignPopover();
    document.addEventListener("click", (e) => {
      const trig = e.target.closest("[data-mpts-trig]");
      if (!trig) return;
      e.stopPropagation();
      if (currentMptsTrig && currentMptsTrig !== trig) currentMptsTrig.setAttribute("aria-expanded", "false");
      currentMptsTrig = trig;
      populateMptsAssignPopover(trig);
      setMptsAnchor(trig);
    }, true);
  }

  window.pickMptsAssign = function (m) {
    if (!currentMptsTrig) return;
    const tN = +currentMptsTrig.dataset.tn;
    const sid = +currentMptsTrig.dataset.sid;
    const svc = getService(tN, sid);
    const current = svc ? +svc.mpts || 0 : 0;
    const next = m === current ? 0 : m;
    // Remux mode: only the row's own tuner (or clearing the assignment) is
    // allowed — a mismatched pick is refused and explained, not silently
    // rerouted.
    if (next && next !== tN && !crossMultiplexActive()) {
      document.getElementById("tsp-mpts-assign-pop")?.hidePopover();
      showCrossMultiplexModal(tN);
      return;
    }
    window.setMpts(tN, sid, next);
    // setMpts() re-renders the grid, which recreates every M-cell trigger
    // button — the old node (holding anchor-name, see setMptsAnchor/S33) is
    // now detached, so position-anchor can't resolve during the ~200ms
    // close-fade and the popover jumps to the viewport origin. Re-anchor to
    // this row's fresh node before closing.
    const fresh = document.querySelector('[data-mpts-trig][data-tn="' + tN + '"][data-sid="' + sid + '"]');
    if (fresh) { currentMptsTrig = fresh; setMptsAnchor(fresh); }
    document.getElementById("tsp-mpts-assign-pop")?.hidePopover();
  };

  // Aggregate MPTS routing for a tuner's services → the group-header routing badge.
  function routeState(tN) {
    const all = SVC[tN] || [];
    const assigned = all.filter((s) => +s.mpts > 0);
    if (!assigned.length) return { kind: "none", total: all.length };
    const muxes = new Set(assigned.map((s) => +s.mpts));
    if (muxes.size === 1) {
      const mux = [...muxes][0];
      return { kind: assigned.length === all.length ? "all" : "partial", mux, k: assigned.length, total: all.length };
    }
    return { kind: "mixed", k: assigned.length, total: all.length };
  }

  // Routing badge for the MPTS group header: Unassigned / M{n} / M{n} · k/total /
  // Mixed · k/total (dashed outline).
  function renderRouteBadge(tN) {
    const rs = routeState(tN);
    if (rs.kind === "none")
      return '<span class="badge badge-ghost opacity-60" title="' + t("No service assigned") + '">' + t("Unassigned") + "</span>";
    if (rs.kind === "all")
      return '<span class="badge badge-sm badge-info badge-soft" title="M' + rs.mux + '">M' + rs.mux + "</span>";
    if (rs.kind === "partial")
      return '<span class="badge badge-sm badge-info badge-soft" title="M' + rs.mux + " · " + rs.k + "/" + rs.total + '">M' + rs.mux + " · " + rs.k + "/" + rs.total + "</span>";
    return '<span class="badge badge-sm badge-info badge-soft tsp-badge-dashed" title="' + t("Mixed routing") + '">' + t("Mixed") + " · " + rs.k + "/" + rs.total + "</span>";
  }

  // Inner content of the program-name cell — name truncate + type/crypt sub-line.
  // Shared by the MPTS table (<td>) and the SPTS grid (<div>). Thin wrapper over
  // the shell's renderSvcNameCell; the tuner link is emitted only in MPTS mode.
  // The caller owns the dim state (opacity-80 when deselected) on its wrapper.
  function nameCellInner(svc, withBitrate, tN) {
    return window.renderSvcNameCell(svc, {
      withBitrate: !!withBitrate,
      tuner: (TSTYPE === "mpts" && tN) ? tN : null,
      // Both SPTS and MPTS grids have dedicated Type/Encryption columns now —
      // the sub-line would just repeat them.
      showTypeCrypt: false,
    });
  }

  // Edit button — opens the service-detail modal. Shared by table + grid.
  // Grid (SPTS) uses btn-sm, table (MPTS) stays btn-xs.
  function editControlHtml(tN, svc, size = "btn-xs") {
    return `<button type="button" class="btn btn-ghost ${size} btn-square"
        title="${t("Edit")}" aria-label="${t("Edit")}"
        onclick="openServiceDetail(${tN},${svc.id})">
        <span class="ico ico-muted ico-edit ico-16"></span></button>`;
  }

  // Whether the grouped view should auto-expand its (shown) tuners: any active
  // service filter/search, OR a specific tuner selected in the filter bar. Only
  // the unfiltered all-tuners overview stays collapsed by default.
  function autoExpandActive() {
    return currentFilter !== 0 || !!nameSearch || rowFilter !== "all" ||
      typeFilter !== "all" || cryptFilter !== "all" ||
      (TSTYPE === "mpts" && outputFilter !== "all");
  }

  // Toggle one tuner group open/closed and re-render the active grid.
  window.toggleTunerGroup = function (n) {
    if (!expandedTuners.delete(n)) expandedTuners.add(n);
    saveExpandedTuners();
    if (TSTYPE === "spts") renderGrid(); else renderMgrid();
  };

  // Chevron toggle + transponder frequency label for a tuner group header.
  // Shared by the SPTS and MPTS grid group rows. SAT (DVB-S*) shows "freq pol"
  // (e.g. "12188 H"), cable/terrestrial "freq MHz" (e.g. "306 MHz") — mirrors
  // the Input page (mip.input.js). freq/pol come from TUNERS (loadTuners).
  function groupHeadMeta(tuner, expanded) {
    const isSat = /^(DVB-)?S/.test(tuner.std || "");
    const freqLabel = tuner.freq
      ? (isSat ? (tuner.freq + (tuner.pol ? " " + tuner.pol : "")) : (tuner.freq + " MHz"))
      : "";
    const chevron = `<button type="button" class="btn btn-ghost btn-sm btn-square shrink-0"
        aria-label="${t("Toggle programs")}" aria-expanded="${expanded ? "true" : "false"}"
        onclick="event.stopPropagation();toggleTunerGroup(${tuner.n})">
        <span class="ico ico-chevron-right ico-16 expand-chevron${expanded ? " rotate-90" : ""}"></span>
      </button>`;
    const info = freqLabel
      ? `<span class="text-base-content/70 font-normal text-sm font-mono w-20 shrink-0">· ${escapeHtml(freqLabel)}</span>`
      : "";
    return { chevron, info };
  }

  // Disabled tuner: same tinted group header (and, in MPTS, the bulk-assign
  // select) as an active group, but no service rows and no frequency info
  // (mirrors the blank signal panel on the Input page for a disabled tuner).
  // Not clickable (no chevron/toggle — nothing to expand). Keeps every tuner
  // slot visible (both SPTS and MPTS).
  function renderDisabledGroup(tuner) {
    const tunerLabel =
      '<span class="font-semibold w-17 shrink-0">' + t("Tuner") + " " + tuner.n + "</span>";
    const ctrl = TSTYPE === "mpts" ? renderRouteBadge(tuner.n) : "";
    return '<div class="tsp-grid-group flex items-center gap-2">' +
      '<div class="flex-1 min-w-0 flex items-center gap-2 flex-wrap">' +
        tunerLabel + ctrl +
      "</div>" +
      "</div>";
  }

  // Row-level filters shared by the MPTS table and the SPTS grid: selection,
  // service type, encryption, MPTS output (MPTS mode only), and name search.
  // getSvc maps a list item to its service object (identity for a bare svc,
  // x => x.svc for the sorted {t, svc} shape).
  function applyRowFilters(arr, getSvc) {
    // SPTS selection filter: routing-only now (destination validity/streaming
    // state lives on the Output tab), so "active" = selected for TS output.
    if (TSTYPE === "spts" && rowFilter !== "all") {
      arr = arr.filter((x) => rowFilter === "active" ? !!getSvc(x).select : !getSvc(x).select);
    }
    if (typeFilter !== "all") arr = arr.filter((x) => (getSvc(x).type || "TV") === typeFilter);
    if (cryptFilter === "CA") arr = arr.filter((x) => getSvc(x).crypt === "CA");
    else if (cryptFilter === "FTA") arr = arr.filter((x) => getSvc(x).crypt !== "CA");
    if (TSTYPE === "mpts" && outputFilter !== "all") {
      if (outputFilter === "unassigned") arr = arr.filter((x) => !getSvc(x).mpts);
      else arr = arr.filter((x) => +getSvc(x).mpts === +outputFilter);
    }
    if (nameSearch) arr = arr.filter((x) => svcName(getSvc(x)).toLowerCase().indexOf(nameSearch) !== -1);
    return arr;
  }

  // === SPTS grid (card list) =========================================================
  // Routing-only now — destination IP/Port/Protocol + the streaming state
  // (Idle/Invalid/Conflict/Active/Off) live on the Output tab. Programs just
  // toggles whether a service is part of the TS output at all (s.select).

  // Checkbox for the SPTS "Selected" column — pure routing inclusion, no
  // destination-validity concept here anymore (that's the Output tab's job).
  function renderSelectCell(tN, svc) {
    return '<label class="flex items-center gap-2 cursor-pointer" title="' + escapeHtml(t("Include in TS output")) + '">' +
      '<input type="checkbox" class="checkbox checkbox-sm checkbox-primary"' + (svc.select ? " checked" : "") +
      ' onclick="event.stopPropagation();setState(' + tN + ',' + svc.id + ',this.checked)"></label>';
  }

  window.setState = function (tN, sid, on) {
    const s = getService(tN, +sid);
    if (!s) return;
    s.select = on ? 1 : 0;
    renderTable();
  };

  // Group-header "Select all programs" (SPTS only) — toggles s.select for
  // every program on this tuner. Standard toggle-all: any not-yet-selected
  // program means the next click selects all; already-all-selected means it
  // clears all.
  window.selectGroupOutput = function (tN) {
    const all = SVC[tN] || [];
    if (!all.length) return;
    const allSel = all.every((s) => s.select);
    all.forEach((s) => { s.select = allSel ? 0 : 1; });
    renderTable();
  };

  function renderGridHead() {
    // Column order: selected · name · type · encryption · cam(+lock) · edit.
    // No global select-all — Processing has no bulk action left on the
    // transient row pick (Quick Settings moved to Output). The edit head is
    // blank (icon-only column).
    return `<tr>
      <th class="w-20">${t("Select")}</th>
      <th class="th-sort" onclick="sortSvc('name')"
        ><span class="inline-flex items-center gap-1">${t("Program name")}${window.sortIndicator(svcSort, "name")}</span></th>
      <th>${t("Type")}</th>
      <th><span class="ico ico-lock-filled" title="${t("Encryption")}" aria-label="${t("Encryption")}"></span></th>
      <th>${t("CAM")}</th>
      <th></th>
    </tr>`;
  }

  // Full-width group-header row (colspan across every column). Disabled
  // tuners get the same tinted band with no chevron/toggle (nothing to
  // expand) and no select-all — mirrors the old renderDisabledGroup, but
  // that helper stays div-based for the MPTS grid, so this is its own
  // table-row variant.
  function renderGridGroupRow(tuner, expanded) {
    if (tuner.enabled === false) {
      return `<tr class="tsp-grid-group-row"><td colspan="6">
        <span class="font-semibold w-17 shrink-0">${t("Tuner")} ${tuner.n}</span>
      </td></tr>`;
    }
    const all = SVC[tuner.n] || [];
    const allSel = all.length > 0 && all.every((s) => s.select);
    const { chevron } = groupHeadMeta(tuner, expanded);
    // Bulk select for the whole tuner group — wired directly to the real
    // output-selection flag (s.select), not the transient row pick (that
    // pick is MPTS-only now, see renderMgridGroup's selectGroup). Stays
    // visible in the collapsed state — only the service rows toggle.
    const selectAll = `
      <button type="button" class="badge badge-primary ${allSel ? "" : "badge-dash"}"
              onclick="event.stopPropagation(); selectGroupOutput(${tuner.n})">${t("Select all programs")}</button>`;
    // Only the chevron button toggles the group — the row itself is inert
    // (no onclick/cursor), so clicking anywhere else (label, select-all) does
    // nothing. Tuner is plain text (no link).
    return `<tr class="tsp-grid-group-row">
      <td colspan="6">
        <div class="flex items-center gap-2">
          ${chevron}
          <div class="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
            <span class="font-semibold w-17 shrink-0">${t("Tuner")} ${tuner.n}</span>
            ${selectAll}
          </div>
        </div>
      </td>
    </tr>`;
  }

  function renderGridRow(tN, svc) {
    const key = "T" + tN + "_" + svc.id;
    const dc = rowDirty(tN, svc.id) ? " tsp-row-dirty" : "";
    const tm = window.svcTypeMeta(svc);
    // No data-pick on the row itself — only the Selected checkbox AND the
    // name cell toggle s.select (bigger click target); the rest of the row
    // (type/crypt/CAM/edit) stays inert (that's still how the MPTS grid's
    // transient assign-picker works, kept there).
    const nextSelect = svc.select ? "false" : "true";
    return `<tr class="${dc.trim()}" data-key="${key}">
      <td>${renderSelectCell(tN, svc)}</td>
      <td class="tsp-c-name">
        <div class="flex items-center gap-1 min-w-0 cursor-pointer"
             title="${escapeHtml(t("Include in TS output"))}"
             onclick="event.stopPropagation();setState(${tN},${svc.id},${nextSelect})">${nameCellInner(svc, false)}</div>
      </td>
      <td class="${tm.cls}">${tm.label}</td>
      <td>${window.svcCryptCell(svc)}</td>
      <td><div class="tsp-c-decrypt flex items-center gap-2">${renderCamSelect(tN, svc)}${renderLockIcon(svc)}</div></td>
      <td class="text-center">${editControlHtml(tN, svc, "btn-sm")}</td>
    </tr>`;
  }

  // Empty-state block shown when an active filter/search matches no
  // services — MPTS grid only (div-based; SPTS's <table> uses emptyRow()
  // instead). No reset button — the chip row above already has "Reset all"
  // whenever a filter is active, a button here would be redundant.
  function emptyStateHtml() {
    return '<div class="tsp-grid-empty flex flex-col items-center gap-3 py-10 text-center">' +
      '<span class="text-base-content/70">' + t("No services match the current filters") + "</span>" +
      "</div>";
  }

  // Clear the program search + every filter (tuner, type, crypt, selection, MPTS
  // output/filter) and re-render.
  window.resetTsFilters = function () {
    nameSearch = ""; rowFilter = "all"; typeFilter = "all"; cryptFilter = "all";
    outputFilter = "all"; currentFilter = 0;
    const box = document.getElementById("tsp-ab-search");
    if (box) { box.value = ""; box.closest(".input")?.classList.remove("tsp-search-warn"); }
    renderTable();
  };

  // Total program count across every enabled tuner, independent of any
  // Programs-tab filter (Tuner/Type/Crypt/Output/Selection/search) — the
  // "{total}" half of the Filter modal's/chip row's "{visible} of {total}".
  function tspTotalCount() {
    let n = 0;
    ALL_TUNERS.forEach((tuner) => { if (tuner.enabled) n += (SVC[tuner.n] || []).length; });
    return n;
  }

  function renderGrid() {
    const show = currentFilter === 0 ? ALL_TUNERS : ALL_TUNERS.filter((tn) => tn.n === currentFilter);
    let rows = 0;
    let body = "";
    if (svcSort.col) {
      // Flat sorted list — no group headers, so disabled (service-less) tuners
      // simply contribute nothing.
      let flat = [];
      show.forEach((tuner) => (SVC[tuner.n] || []).forEach((svc) => flat.push({ t: tuner.n, svc })));
      flat = applyRowFilters(flat, (x) => x.svc);
      if (svcSort.col === "name") flat.sort(window.compareBy((x) => svcName(x.svc).toLowerCase(), svcSort.dir));
      else if (svcSort.col === "cam") flat.sort(window.compareBy((x) => +x.svc.decrypt || 0, svcSort.dir));
      flat.forEach((item) => { body += renderGridRow(item.t, item.svc); });
      rows = flat.length;
    } else {
      const filterActive = autoExpandActive();
      show.forEach((tuner) => {
        const svcs = tuner.enabled ? applyRowFilters(SVC[tuner.n] || [], (s) => s) : [];
        // Under an active row filter/search, hide groups with no matching services
        // (disabled tuners and enabled tuners filtered to zero). The unfiltered
        // overview keeps every tuner slot visible.
        if (svcs.length === 0 && filterActive) return;
        if (!tuner.enabled) { body += renderGridGroupRow(tuner, false); return; }
        const expanded = filterActive || expandedTuners.has(tuner.n);
        body += renderGridGroupRow(tuner, expanded);
        // rows counts every filter-matching service regardless of collapse
        // state — the "{visible} of {total}" readout must reflect the filter,
        // not which groups happen to be expanded in the DOM right now.
        if (expanded) { svcs.forEach((svc) => { body += renderGridRow(tuner.n, svc); }); }
        rows += svcs.length;
      });
    }
    // An active filter/search with no matches → empty-row (no head, matches
    // the LCN/Output convention); otherwise the column head + body. Filter
    // controls (search, chips, "Reset all") live in the filter bar above the
    // table, not in here.
    const tbody = (autoExpandActive() && rows === 0)
      ? window.emptyRow(6, t("No services match the current filters"))
      : body;
    const thead = (autoExpandActive() && rows === 0) ? "" : renderGridHead();
    document.getElementById("tsp-grid-wrap").innerHTML =
      `<table class="table el-compact table-hover"><thead>${thead}</thead><tbody>${tbody}</tbody></table>`;
    updateTspFilterCounts(rows, tspTotalCount());
  }

  // Quick Settings (batch IP/Port/Custom/On-off editor) now lives entirely on
  // the Output tab (mip.output.js) — Processing only owns program selection.

  // === Render table ==================================================================
  // === MPTS grid (card list) =========================================================
  // Replaces the <table> in MPTS mode. One fixed 6-column row per program:
  // chips(2×8) · name(tuner link, flexible) · type · crypt · decryption (CI
  // select + lock icon) · edit. Column widths live in CSS (.tsp-mgrid-row).
  // Sorting is not offered — always the grouped-by-tuner view. There is no sel
  // checkbox (MPTS assignment IS the selection). No destination fields, so no
  // duplicate check.

  function renderMgridRow(tN, svc) {
    const key = "T" + tN + "_" + svc.id;
    const sel = isSelected(tN, svc.id);
    const dc = rowDirty(tN, svc.id) ? " tsp-row-dirty" : "";
    const tm = window.svcTypeMeta(svc);
    // Column order: MPTS · name · Type · Encryption · CAM+lock · edit — Type/
    // Encryption stand as their own columns now (nameCellInner's sub-line is
    // suppressed via showTypeCrypt:false, same as the SPTS table).
    return `<div class="tsp-mgrid-row${sel ? " bg-primary/10" : ""}${dc}" data-key="${key}" data-pick data-tn="${tN}" data-sid="${svc.id}">
      <div class="tsp-mg-mpts">${mgridMptsCell(tN, svc)}</div>
      <div class="tsp-mg-name flex flex-col justify-center self-stretch min-w-0">${nameCellInner(svc, false)}</div>
      <div class="tsp-mg-type ${tm.cls}">${tm.label}</div>
      <div class="tsp-mg-scrambled">${window.svcCryptCell(svc)}</div>
      <div class="tsp-mg-decrypt flex items-center gap-2">${renderCamSelect(tN, svc)}${renderLockIcon(svc)}</div>
      <div class="tsp-mg-edit">${editControlHtml(tN, svc, "btn-sm")}</div>
    </div>`;
  }

  function renderMgridGroup(tuner, expanded) {
    if (tuner.enabled === false) return renderDisabledGroup(tuner);
    // Minimal header: tuner label + select-all checkbox, then the chevron on the
    // right — no freq/pol or routing info (redundant/noisy here, kept out per
    // the same minimalism as the Input tuner-detail header).
    const tunerLabel =
      '<span class="font-semibold w-17 shrink-0">' + t("Tuner") + " " + tuner.n + "</span>";
    const { chevron } = groupHeadMeta(tuner, expanded);
    // Remux mode: the badge reflects the real M{n} assignment (the button
    // performs it directly); Cross Multiplex mode: it reflects the transient
    // selection (the button only stages a pick for the panel).
    let allSel;
    if (!crossMultiplexActive()) {
      const svcs = SVC[tuner.n] || [];
      allSel = svcs.length > 0 && svcs.every((s) => +s.mpts === tuner.n);
    } else {
      const keys = tunerRowKeys(tuner.n);
      allSel = keys.length > 0 && keys.every((k) => selection.has(k));
    }
    const selectAll = `
      <button type="button" class="badge badge-primary ${allSel ? "" : "badge-dash"}"
              onclick="event.stopPropagation(); selectGroup(${tuner.n})">${t("Select all programs")}</button>`;
    // Chevron sits as a full-height column on the LEFT (group is flex
    // items-center) → vertically centered against the single head line.
    // The select stays visible when collapsed; only the service rows toggle.
    // Only the chevron button toggles the group — the header itself is inert
    // (no onclick/cursor). Tuner is plain text (no link).
    return '<div class="tsp-grid-group flex items-center gap-2">' +
      chevron +
      '<div class="flex-1 min-w-0 flex items-center gap-2 flex-wrap">' +
        tunerLabel + selectAll +
      "</div>" +
      "</div>";
  }

  // MPTS grid column head: MPTS · Program name · Type · Encryption · CAM ·
  // Edit. Same track template as .tsp-mgrid-row so labels line up.
  function renderMgridHead() {
    return `<div class="tsp-mgrid-head">
      <span>${t("MPTS")}</span>
      <span>${t("Program name")}</span>
      <span class="tsp-mg-type">${t("Type")}</span>
      <span class="tsp-mg-scrambled"><span class="ico ico-lock-filled" title="${t("Encryption")}" aria-label="${t("Encryption")}"></span></span>
      <span>${t("CAM")}</span>
      <span></span>
    </div>`;
  }

  function renderMgrid() {
    const show = currentFilter === 0 ? ALL_TUNERS : ALL_TUNERS.filter((tn) => tn.n === currentFilter);
    const filterActive = autoExpandActive();
    let rows = 0;
    let body = "";
    show.forEach((tuner) => {
      const svcs = tuner.enabled ? applyRowFilters(SVC[tuner.n] || [], (s) => s) : [];
      // Under an active row filter/search, hide groups with no matching services
      // (disabled tuners and enabled tuners filtered to zero). The unfiltered
      // overview keeps every tuner slot visible.
      if (svcs.length === 0 && filterActive) return;
      if (!tuner.enabled) { body += renderMgridGroup(tuner, false); return; }
      const expanded = filterActive || expandedTuners.has(tuner.n);
      body += renderMgridGroup(tuner, expanded);
      // Service rows go in their own per-tuner wrap so they scroll horizontally
      // under the full-width group header (rather than the whole grid scrolling
      // and leaving the header behind) once the fixed row is wider than the card.
      // rows counts every filter-matching service regardless of collapse
      // state — the "{visible} of {total}" readout must reflect the filter,
      // not which groups happen to be expanded in the DOM right now.
      if (expanded && svcs.length) {
        body += '<div class="tsp-mg-svcwrap">';
        svcs.forEach((svc) => { body += renderMgridRow(tuner.n, svc); });
        body += "</div>";
      }
      rows += svcs.length;
    });
    // An active filter/search with no matches → empty-state (no column head).
    const wrap = document.getElementById("tsp-mgrid-wrap");
    wrap.innerHTML = (filterActive && rows === 0) ? emptyStateHtml() : (renderMgridHead() + body);
    updateTspFilterCounts(rows, tspTotalCount());
  }

  // Network-ID-driven routing mode. Remux mode (Network ID: Auto) restricts
  // every tuner to its own M{n}; Cross Multiplex mode (Network ID: Manual,
  // 1–65535) allows free tuner→modulator routing. netIdManualMode() mirrors
  // the raw Manual/Auto toggle (also used to gate the per-modulator TSID/ONID
  // grid, unrelated to numeric validity); crossMultiplexActive() additionally
  // requires a valid (non-zero) manual value — the actual assignment gate.
  function netIdManualMode() {
    const cb = document.getElementById("netid-manual");
    return !!(cb && cb.checked);
  }
  function crossMultiplexActive() {
    if (!netIdManualMode()) return false;
    const val = document.getElementById("netid-val");
    const n = val ? +val.value : 0;
    return Number.isInteger(n) && n >= 1 && n <= 65535;
  }

  function renderTable() {
    // Both modes render a CSS-grid card list into their own wrapper. Toggle
    // which grid is visible.
    const gridWrap = document.getElementById("tsp-grid-wrap");
    const mgridWrap = document.getElementById("tsp-mgrid-wrap");
    if (gridWrap) gridWrap.classList.toggle("hidden", TSTYPE !== "spts");
    if (mgridWrap) mgridWrap.classList.toggle("hidden", TSTYPE !== "mpts");

    renderTspFilterBar();
    if (TSTYPE === "spts") renderGrid();
    else renderMgrid();

    // Refresh the MPTS panel (inline at lg+, drawer if open). Self-guards
    // visibility so this is cheap to call on every render.
    renderMpts();
    // Keep the action-bar selection segment in sync with every render.
    refreshActionBar();
    // The NIT card now lives on this (Programs) tab; its per-modulator auto
    // TSID/ONID derives from the service→modulator assignments edited here.
    // Refresh the grid live in auto mode; skip in manual mode so unsaved
    // manual entries aren't clobbered by a rebuild.
    if (!netIdManualMode() && document.getElementById("nit-mod-grid")) {
      renderNitModTable();
    }
  }

  // Filter bar — single Filter button (badge = active-filter count), same
  // pattern as the LCN tab (renderLcnFilterBar). data-qfilter marks it for
  // removal on the next render (no wrapper element — a display:contents
  // wrapper here hits the flex-wrap/Chromium bug, see the HTML comment).
  // Also keeps the filter modal's controls and the chip row in sync — all
  // three share one active-filter state, refreshed together on every render.
  function renderTspFilterBar() {
    if (!window.mountFilterButton({
      searchId: "tsp-ab-search", modalId: "tsp-filter-modal", activeCount: tspActiveFilterCount(),
    })) return;
    syncTspFilterModal();
    renderTspChipRow();
  }

  // Number of active Programs-tab filters (search counts too, matching the
  // LCN convention) — drives the Filter button's count badge.
  function tspActiveFilterCount() {
    let n = 0;
    if (nameSearch) n++;
    if (currentFilter !== 0) n++;
    if (typeFilter !== "all") n++;
    if (cryptFilter !== "all") n++;
    if (TSTYPE === "mpts" ? outputFilter !== "all" : rowFilter !== "all") n++;
    return n;
  }

  // Syncs the filter modal's controls (Tuner select, Type/Encryption join
  // buttons, mode-dependent 4th block) to the current filter state. The
  // modal has no Apply/Cancel — it's pure reflection of the same state the
  // filter bar/chip row read, refreshed on every render.
  function syncTspFilterModal() {
    const tunerSel = document.getElementById("tsp-fm-tuner");
    if (tunerSel) {
      const tunerCfg = MipConfig.load(HID).tuners;
      const isEnabled = (i) => {
        const tc = tunerCfg[String(i)];
        return tc ? tc.inputSignal !== "off" : false;
      };
      const TC = MipConfig.TUNER_COUNT;
      let opts = `<option value="0">${t("All tuners")}</option>`;
      for (let i = 1; i <= TC; i++) {
        opts += `<option value="${i}"${!isEnabled(i) ? " disabled" : ""}>${t("Tuner")} ${i}</option>`;
      }
      tunerSel.innerHTML = opts;
      tunerSel.value = String(currentFilter);
    }

    const syncJoin = window.syncFilterJoin;
    syncJoin("tsp-fm-type", "data-tsp-type", typeFilter);
    syncJoin("tsp-fm-crypt", "data-tsp-crypt", cryptFilter);

    // Mode-dependent 4th block: MPTS gets an Output <select> (All/Unassigned/
    // M1…N), SPTS a 3-button Selection join (All/Selected/Not selected).
    const fourthHost = document.getElementById("tsp-fm-fourth");
    if (fourthHost) {
      if (TSTYPE === "mpts") {
        let outOpts = `<option value="all">${t("All outputs")}</option>` +
          `<option value="unassigned">${t("Unassigned")}</option>`;
        for (let m = 1; m <= MipConfig.MPTS_COUNT; m++) outOpts += `<option value="${m}">M${m}</option>`;
        fourthHost.innerHTML = `<label class="select el-compact w-full">
            <span class="label">${t("Output")}</span>
            <select id="tsp-fm-output" onchange="filterOutput(this.value)">${outOpts}</select>
          </label>`;
        document.getElementById("tsp-fm-output").value = String(outputFilter);
      } else {
        fourthHost.innerHTML = `<div>
            <div class="fieldset-legend mb-1">${t("Selection")}</div>
            <div id="tsp-fm-selection" class="join w-full">
              <button type="button" class="btn btn-sm flex-1 join-item" data-tsp-sel="all"
                      onclick="filterSelection('all')">${t("All")}</button>
              <button type="button" class="btn btn-sm flex-1 join-item" data-tsp-sel="active"
                      onclick="filterSelection('active')">${t("Selected")}</button>
              <button type="button" class="btn btn-sm flex-1 join-item" data-tsp-sel="inactive"
                      onclick="filterSelection('inactive')">${t("Not selected")}</button>
            </div>
          </div>`;
        syncJoin("tsp-fm-selection", "data-tsp-sel", rowFilter);
      }
    }
  }

  // Chip row: one badge per active filter (click = clear just that filter),
  // "Reset all" + the "{visible} of {total}" counter. Hidden entirely while
  // no filter is active.
  function renderTspChipRow() {
    const row = document.getElementById("tsp-chiprow");
    const list = document.getElementById("tsp-chiplist");
    if (!row || !list) return;

    const chip = (label, kind) => window.filterChip(label, kind, "tspClearFilter");

    let chips = "";
    if (nameSearch) chips += chip('"' + nameSearch + '"', "search");
    if (currentFilter !== 0) chips += chip(t("Tuner") + " " + currentFilter, "tuner");
    if (typeFilter !== "all") chips += chip(t(typeFilter), "type");
    if (cryptFilter !== "all") chips += chip(t(cryptFilter), "crypt");
    if (TSTYPE === "mpts") {
      if (outputFilter === "unassigned") chips += chip(t("Unassigned"), "fourth");
      else if (outputFilter !== "all") chips += chip("M" + outputFilter, "fourth");
    } else if (rowFilter !== "all") {
      chips += chip(rowFilter === "active" ? t("Selected") : t("Not selected"), "fourth");
    }

    if (!chips) { row.hidden = true; return; }
    row.hidden = false;
    list.innerHTML = chips;
  }

  // Refreshes the "{visible} of {total}" text in both the chip row and the
  // filter modal's footer. Called from renderGrid()/renderMgrid() once the
  // row-filter chain (incl. search) has produced the final visible count.
  function updateTspFilterCounts(visible, total) {
    const txt = visible + " " + t("of") + " " + total;
    const chipCount = document.getElementById("tsp-chip-count");
    if (chipCount) chipCount.textContent = txt;
    const fmTotal = document.getElementById("tsp-fm-total");
    if (fmTotal) fmTotal.textContent = txt;
  }

  // Clears a single filter (chip click) — kind matches the chip's data above.
  window.tspClearFilter = function (kind) {
    if (kind === "search") {
      nameSearch = "";
      const el = document.getElementById("tsp-ab-search");
      if (el) { el.value = ""; el.closest(".input")?.classList.remove("tsp-search-warn"); }
    } else if (kind === "tuner") currentFilter = 0;
    else if (kind === "type") typeFilter = "all";
    else if (kind === "crypt") cryptFilter = "all";
    else if (kind === "fourth") { if (TSTYPE === "mpts") outputFilter = "all"; else rowFilter = "all"; }
    renderTable();
  };

  // === Table interactions ============================================================
  window.filterTuner = function (n) {
    currentFilter = +n || 0;
    renderTable();
  };

  // === Transient selection (working set) ===========================================
  // Pure UI multi-select — NOT persisted, untouched by Apply/Discard. Keys
  // "T{n}_{sid}". Drives bulk actions (quick settings, group/panel assign).
  // Distinct from svc.select, which stays the output flag (set by the SPTS state
  // column / MPTS assignment). Selection changes never mark the config dirty.
  const selection = new Set();
  const selKey = (tN, sid) => "T" + tN + "_" + sid;
  const isSelected = (tN, sid) => selection.has(selKey(tN, sid));
  const selectionCount = () => selection.size;
  function toggleSel(tN, sid) {
    const k = selKey(tN, sid);
    if (selection.has(k)) selection.delete(k); else selection.add(k);
  }
  function clearSelection() { selection.clear(); }
  let lastPick = null;   // {tN, sid} anchor for shift-range

  // Flat {tN,sid} list in the exact visible, filtered order the grid renders —
  // mirrors renderGrid/renderMgrid so shift-range follows the DOM order.
  // Flat {tN,sid} list of filtered rows. includeCollapsed=false → only rows that
  // are actually rendered (expanded groups) in exact DOM order — used by
  // shift-range. includeCollapsed=true → every filtered row regardless of its
  // group's collapse state — used by select-all, the head tri-state, and
  // selection-wide actions (which must reach selected rows in collapsed groups).
  function collectRows(includeCollapsed) {
    const show = currentFilter === 0 ? ALL_TUNERS : ALL_TUNERS.filter((tn) => tn.n === currentFilter);
    const out = [];
    if (TSTYPE === "spts" && svcSort.col) {
      // Sorted view is a flat list with no group headers → collapse doesn't apply.
      let flat = [];
      show.forEach((tuner) => (SVC[tuner.n] || []).forEach((svc) => flat.push({ t: tuner.n, svc })));
      flat = applyRowFilters(flat, (x) => x.svc);
      if (svcSort.col === "name") flat.sort(window.compareBy((x) => svcName(x.svc).toLowerCase(), svcSort.dir));
      else if (svcSort.col === "cam") flat.sort(window.compareBy((x) => +x.svc.decrypt || 0, svcSort.dir));
      else if (svcSort.col === "ip") flat.sort(window.compareBy((x) => window.ipToNum(x.svc.ip || "0.0.0.0"), svcSort.dir));
      else if (svcSort.col === "port") flat.sort(window.compareBy((x) => +x.svc.port || 0, svcSort.dir));
      flat.forEach((item) => out.push({ tN: item.t, sid: item.svc.id }));
      return out;
    }
    const filterActive = autoExpandActive();
    show.forEach((tuner) => {
      if (!tuner.enabled) return;
      const svcs = applyRowFilters(SVC[tuner.n] || [], (s) => s);
      if (svcs.length === 0 && filterActive) return;
      if (!includeCollapsed) {
        const expanded = filterActive || expandedTuners.has(tuner.n);
        if (!expanded) return;
      }
      svcs.forEach((svc) => out.push({ tN: tuner.n, sid: svc.id }));
    });
    return out;
  }
  // DOM-order visible rows (expanded groups only) — for shift-range.
  function visibleRowOrder() { return collectRows(false); }
  // All filtered rows, collapse-agnostic — for select-all + selection actions.
  function filteredRowOrder() { return collectRows(true); }

  function selectRange(tN, sid) {
    const order = visibleRowOrder();
    const a = order.findIndex((r) => lastPick && r.tN === lastPick.tN && r.sid === lastPick.sid);
    const b = order.findIndex((r) => r.tN === tN && r.sid === sid);
    if (a < 0 || b < 0) { toggleSel(tN, sid); return; }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) selection.add(selKey(order[i].tN, order[i].sid));
  }

  // Row / checkbox pick. Shift-click extends a range over the visible order.
  window.pickRow = function (tN, sid, ev) {
    if (ev && ev.shiftKey && lastPick) selectRange(tN, sid);
    else { toggleSel(tN, sid); lastPick = { tN, sid }; }
    renderTable();
    refreshActionBar();
  };

  function tunerRowKeys(tN) { return (SVC[tN] || []).map((s) => selKey(tN, s.id)); }

  // Toggle the transient selection of a whole tuner group (SPTS group checkbox;
  // the MPTS "Select tuner" button in Task 6 calls the same).
  window.selectGroup = function (tN) {
    // Remux mode: this button performs the actual assignment directly (every
    // tuner may only route to its own M{n}, so there's no ambiguity to defer
    // to the panel) — toggle all of the tuner's programs onto/off M{n}.
    if (!crossMultiplexActive()) {
      const svcs = SVC[tN] || [];
      if (!svcs.length) return;
      const allAssigned = svcs.every((s) => +s.mpts === tN);
      svcs.forEach((s) => {
        s.mpts = allAssigned ? 0 : tN;
        s.select = allAssigned ? 0 : 1;
      });
      mark();
      renderTable();
      return;
    }
    const keys = tunerRowKeys(tN);
    const allOn = keys.length > 0 && keys.every((k) => selection.has(k));
    keys.forEach((k) => allOn ? selection.delete(k) : selection.add(k));
    renderTable();
    refreshActionBar();
  };

  // One-time delegated row-pick wiring on document (survives tbody re-renders).
  // A click anywhere on a [data-pick] grid row toggles its selection, except on
  // interactive controls (they carry their own handlers / stopPropagation). MPTS
  // grid rows (tsp-mgrid-row) restrict this further: MPTS/CAM/edit column are
  // dedicated action cells, so only the sel and name columns pick.
  function wireRowPick() {
    document.addEventListener("click", (e) => {
      if (e.target.closest("input,select,button,a,label")) return;
      const row = e.target.closest("[data-pick]");
      if (!row) return;
      if (row.classList.contains("tsp-mgrid-row") && !e.target.closest(".tsp-mg-name,.tsp-mg-sel")) return;
      window.pickRow(+row.dataset.tn, +row.dataset.sid, e);
    });
  }

  // One-time delegated row-pick wiring for the LCN tab, mirrors wireRowPick()
  // above. Restricted to the program-name cell (.ov-lcn-c-name) — same
  // "dedicated action cells elsewhere in the row" reasoning the MPTS grid
  // uses to restrict itself to .tsp-mg-name/.tsp-mg-sel. Excludes the LCN
  // input, the SortableJS drag handle, and the Details button — each owns
  // its own click behaviour.
  // The drag handle itself never starts a click-through drag here since
  // Sortable is scoped to it via `handle: ".ov-lcn-handle"` (initLcnSortable).
  function wireLcnRowPick() {
    document.addEventListener("click", (e) => {
      if (e.target.closest("input,select,button,a,label,.ov-lcn-handle")) return;
      if (!e.target.closest("td.ov-lcn-c-name")) return;
      const row = e.target.closest("tr[data-lcn-key]");
      if (!row) return;
      window.lcnPickRow(row.dataset.lcnKey, e);
    });
  }

  // === Change tracking ==============================================================
  // Snapshot of the editable service fields taken at load and after each Apply.
  // A row is dirty when any editable field differs from the snapshot; changeCount
  // drives the action-bar dirty state + Apply/Discard gating. Transient selection
  // is NOT part of this.
  let _snap = null;         // { "T{n}_{sid}": svcSnap string }

  function svcSnap(s) {
    return JSON.stringify({
      m: s.mpts, d: s.decrypt, sel: s.select, ip: s.ip, po: s.port, pr: s.proto,
      no: s.nameOv || "", so: s.sidOv || 0, pids: s.pids || null,
      lcn: s.lcn || 0,
    });
  }
  // External services + drag-and-drop order live outside CFG.services, so the
  // LCN tab needs its own pair of baselines alongside _snap.
  let _snapExt = null;
  let _snapLcnOrder = null;
  let _snapLcnRemote = null;
  function takeSnapshot() {
    _snapLcnRemote = remoteLcns();
    _snap = {};
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => { _snap[selKey(+tk, s.id)] = svcSnap(s); });
    _snapExt = JSON.stringify(SITE.externalServices || []);
    _snapLcnOrder = JSON.stringify(SITE.lcnOrder || []);
  }
  function rowDirty(tN, sid) {
    if (!_snap) return false;
    const base = _snap[selKey(tN, sid)];
    if (base === undefined) return false;
    const s = getService(tN, sid);
    return !!s && base !== svcSnap(s);
  }
  function changeCount() {
    if (!_snap) return 0;
    let n = 0;
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => { if (rowDirty(+tk, s.id)) n++; });
    if (sipsiDirty()) n++;
    n += remoteLcnChanges();
    if (_snapExt !== null && _snapExt !== JSON.stringify(SITE.externalServices || [])) n++;
    if (_snapLcnOrder !== null && _snapLcnOrder !== JSON.stringify(SITE.lcnOrder || [])) n++;
    return n;
  }
  function restoreSnapshot() {
    if (!_snap) return;
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => {
      const raw = _snap[selKey(+tk, s.id)]; if (!raw) return;
      const o = JSON.parse(raw);
      s.mpts = o.m; s.decrypt = o.d; s.select = o.sel;
      s.ip = o.ip; s.port = o.po; s.proto = o.pr;
      s.nameOv = o.no; s.sidOv = o.so; s.pids = o.pids;
      s.lcn = o.lcn;
    });
    if (_snapExt !== null) SITE.externalServices = JSON.parse(_snapExt);
    if (_snapLcnOrder !== null) SITE.lcnOrder = JSON.parse(_snapLcnOrder);
    if (_snapLcnRemote) {
      HEADENDS.filter((h) => h !== HID).forEach((h) => {
        for (const tk in CFGS[h].services) {
          (CFGS[h].services[tk] || []).forEach((s) => {
            const key = "H" + h + "_T" + tk + "_" + s.id;
            if (key in _snapLcnRemote) s.lcn = _snapLcnRemote[key];
          });
        }
      });
    }
    if (typeof renderLcn === "function") renderLcn();
  }

  // Section-scoped dirty check for a single service row — splits svcSnap's
  // combined field set so a LCN-tab edit (the `lcn` field) doesn't read as a
  // Programs-tab change and vice versa. Apply/Discard themselves stay shared
  // across the whole page (applyF/resetF, changeCount above) — this only
  // feeds the per-tab dirty pips below.
  function rowFieldDirty(tN, sid, onlyLcn) {
    if (!_snap) return false;
    const raw = _snap[selKey(tN, sid)];
    if (raw === undefined) return false;
    const s = getService(tN, sid);
    if (!s) return false;
    const base = JSON.parse(raw);
    if (onlyLcn) return (base.lcn || 0) !== (s.lcn || 0);
    return base.m !== s.mpts || base.d !== s.decrypt || base.sel !== s.select ||
      base.ip !== s.ip || base.po !== s.port || base.pr !== s.proto ||
      base.no !== (s.nameOv || "") || base.so !== (s.sidOv || 0) ||
      JSON.stringify(base.pids) !== JSON.stringify(s.pids || null);
  }
  function changeCountServices() {
    if (!_snap) return 0;
    let n = 0;
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => { if (rowFieldDirty(+tk, s.id, false)) n++; });
    return n;
  }
  function changeCountLcn() {
    if (!_snap) return 0;
    let n = remoteLcnChanges();
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => { if (rowFieldDirty(+tk, s.id, true)) n++; });
    if (_snapExt !== null && _snapExt !== JSON.stringify(SITE.externalServices || [])) n++;
    if (_snapLcnOrder !== null && _snapLcnOrder !== JSON.stringify(SITE.lcnOrder || [])) n++;
    return n;
  }

  // Small dirty pip on each sub-tab label (Programs/SI-PSI/LCN). The shared
  // action bar's own dirty tint stays global — Apply/Discard commit all three
  // sections together (§8) — so without this, editing e.g. LCN and switching
  // to Programs shows the bar dirty with nothing to explain why. renderTabs()
  // fully replaces the tab strip's innerHTML on every click/popstate, so this
  // re-applies the pips rather than assuming they survive — call it after any
  // refreshActionBar() run (mutations + section switches already do).
  function syncSubtabDirtyPips() {
    const host = document.querySelector("[data-subtabs-host]");
    if (!host) return;
    // SI/PSI edits (NIT card + Advanced-settings modal) now happen on the
    // Programs tab, so sipsiDirty folds into the services pip.
    const dirtyFor = { services: changeCountServices() > 0 || sipsiDirty(), lcn: changeCountLcn() > 0 };
    host.querySelectorAll("a[data-sec]").forEach((a) => {
      const want = !!dirtyFor[a.dataset.sec];
      let pip = a.querySelector(".tsp-subtab-dirty-pip");
      if (want && !pip) {
        pip = document.createElement("span");
        pip.className = "pip pip-warning tsp-subtab-dirty-pip ms-2";
        pip.title = t("Unsaved changes in this section");
        a.appendChild(pip);
      } else if (!want && pip) {
        pip.remove();
      }
    });
  }

  // Rebuild the action-bar selection segment (pill · unassign · hint — MPTS
  // only; SPTS has no bulk action left in Processing, destination edits live
  // on the Output tab). Called at the end of every renderTable(); uses t()
  // inline so it re-resolves per call.
  function refreshActionBar() {
    // Dirty tint from the change snapshot (a change reverted to its original
    // value clears cleanly). markDirty's own guard keeps the pulse one-shot.
    // Discard/Apply stay clickable regardless — same as Input/Output, no
    // disabled-gating on either button.
    if (actionBar) {
      const dirtyNow = changeCount() > 0;
      dirtyNow ? actionBar.markDirty() : actionBar.clearDirty();
    }
    syncSubtabDirtyPips();
    const seg = document.getElementById("tsp-ab-selseg");
    const btnSegEl = document.getElementById("tsp-ab-mptsbtn");
    if (!seg) return;
    // The "MPTS output" drawer button and the LCN hint are all TS-Processing
    // concepts (program selection). SI/PSI has its own fields and no selection
    // — clear the segment there instead of leaking e.g. the "MPTS output"
    // button onto an unrelated tab. LCN has its own transient selection
    // (lcnSelection) and gets its own segment below. Selection count + Clear /
    // Clear LCNs live inside the "Number selected…" dialog now (mirrors the
    // MPTS panel-head move in ee458ea) — the bar itself only ever shows the
    // empty-selection hint or nothing.
    if (currentSec === "lcn") {
      const ln = lcnSelectionCount();
      let lcnHtml = "";
      // Hint fills the empty-selection state, shown from 64rem (1024px) up.
      // Rebuilt on crossing via the shared onXlChange(64rem) listener below
      // (already calls refreshActionBar() on that same breakpoint).
      if (ln === 0 && window.matchMedia("(min-width: 64rem)").matches) {
        lcnHtml += '<span class="text-sm text-base-content/70">' + t("Select services, then number them") + "</span>";
      }
      seg.innerHTML = lcnHtml;
      // "Number selected…" lives in the second segment (btnSegEl), same spot
      // the MPTS-output button uses on the Routing tab — it
      // sits between seg and Discard/Apply, so once the bar wraps it flows
      // onto the SAME row as Discard/Apply, not onto the selection row above.
      // Icon→text swap at 40rem (640px) — narrower than the hint breakpoint,
      // since the button alone has less width competition than hint+button.
      if (btnSegEl) {
        btnSegEl.innerHTML =
          '<button type="button" class="btn btn-sm btn-outline btn-primary"' + (ln === 0 ? " disabled" : "") +
          ' title="' + t("Number selected…") + '" aria-label="' + t("Number selected…") + '"' +
          ' onclick="openLcnNumberSelectedDialog()">' +
          '<span class="ico ico-list-ordered ico-16 min-[40rem]:hidden"></span>' +
          '<span class="hidden min-[40rem]:inline">' + t("Number selected…") + '</span></button>';
      }
      // The bar is a single row — clear any stale wrap state.
      if (actionBar) { actionBar.el.classList.remove("flex-wrap"); seg.classList.remove("basis-full"); }
      return;
    }
    if (currentSec !== "services") {
      seg.innerHTML = "";
      if (btnSegEl) btnSegEl.innerHTML = "";
      if (actionBar) { actionBar.el.classList.remove("flex-wrap"); seg.classList.remove("basis-full"); }
      return;
    }
    // Selection is an MPTS-only concept, and its controls (the "N selected"
    // count + Unassign/Clear) now live in the MPTS panel head (buildMptsBody).
    // The bar keeps only the "MPTS output" drawer button below the inline
    // breakpoint plus Discard/Apply; the amber action-bar-dirty outline and the
    // per-sub-tab pips are unaffected. SPTS has no bulk action here either — so
    // the selection segment stays empty in both modes.
    const mptsBtn = TSTYPE === "mpts" && !isInlineMode();
    // Hint fills the empty-selection state in MPTS mode — pure-CSS breakpoint
    // (no matchMedia gating needed, unlike the LCN hint below, since the bar
    // already re-renders on every selection change and this text has no other
    // dependency on viewport width).
    seg.innerHTML = (TSTYPE === "mpts" && !selection.size)
      ? '<span class="hidden lg:inline text-sm text-base-content/70" data-i18n="Select programs and assign to modulators">' +
        t("Select programs and assign to modulators") + "</span>"
      : "";

    // --- Second-row button segment: shares the second row with Discard/Apply
    // (MPTS output below the inline breakpoint). SPTS has no button here. ---
    const btnSeg = document.getElementById("tsp-ab-mptsbtn");
    if (btnSeg) {
      let btnHtml = "";
      if (mptsBtn) {
        // Icon-only below 640px (routing arrow); the label shows from 640px up
        // (the button itself only exists below 64rem — the inline aside takes
        // over above that). The icon's display utility rides a wrapper span, not
        // the .ico element itself: .ico sets an unlayered display:inline-block
        // that would out-rank `sm:hidden` from @layer utilities (S21).
        btnHtml = '<button type="button" class="btn btn-primary"' +
          ' title="' + t("MPTS Assignment") + '" aria-label="' + t("MPTS Assignment") + '"' +
          ' onclick="toggleMptsDrawer()">' +
          '<span class="sm:hidden inline-flex"><span class="ico ico-arrow-bar-to-right ico-20"></span></span>' +
          '<span class="hidden sm:inline">' + t("MPTS Assignment") + '</span></button>';
      }
      btnSeg.innerHTML = btnHtml;
    }

    // The MPTS bar is a single row — clear any stale wrap state left by the
    // LCN branch.
    if (actionBar) { actionBar.el.classList.remove("flex-wrap"); seg.classList.remove("basis-full"); }
  }

  window.clearSelectionUI = function () { clearSelection(); renderTable(); };
  window.unassignSelection = function () {   // MPTS only
    let touched = false;
    filteredRowOrder().forEach((r) => {
      if (!isSelected(r.tN, r.sid)) return;
      const s = getService(r.tN, r.sid);
      if (s && s.mpts) { s.mpts = 0; s.select = 0; touched = true; }
    });
    if (touched) mark();
    clearSelection(); renderTable();
  };
  window.setCam = function (t, sid, v) {
    const s = getService(t, +sid);
    if (s) s.decrypt = +v;
    renderTable();
    mark();
  };

  // renderTable() rebuilds the whole tbody, so after a select change the
  // native picker has already closed on another row and focus is gone with
  // nothing marking which program moved. Flash the freshly rendered row(s) in
  // subtle AXING-teal — same cue as the back-link deep-link flash.
  function flashSvcRow(tN, sid) {
    // MPTS renders into #tsp-mgrid-wrap (div rows).
    const key = "T" + tN + "_" + sid;
    const row = document.querySelector('#tsp-mgrid-wrap [data-key="' + key + '"]');
    if (row) window.flashRow?.(row);
  }

  window.setMpts = function (t, sid, v) {
    const s = getService(t, +sid);
    if (!s) return;
    const next = +v || 0;
    s.mpts = next;
    // MPTS assignment drives selection: assign → select=1, unassign → select=0
    // (and stop the output stream too).
    if (next) s.select = 1;
    else s.select = 0;
    renderTable();
    flashSvcRow(t, +sid);
    mark();
  };

  window.setGroupMpts = function (t, v) {
    if (v === "" || v == null) return;
    const next = +v || 0;
    (SVC[t] || []).forEach((s) => {
      s.mpts = next;
      if (next) s.select = 1;
      else s.select = 0;
    });
    renderTable();
    (SVC[t] || []).forEach((s) => flashSvcRow(t, s.id));
    mark();
  };

  window.mark = mark;

  // === Service-detail = modal ========================================================
  // The Edit icon in each service row opens a single reusable <dialog> holding
  // the name/SID overrides + PID mapping table. The dialog edits a LOCAL DRAFT
  // (deep copy of nameOv/sidOv/pids): Cancel discards, Apply commits the draft to
  // the model as a pending change (the sticky action bar persists). Drawer-right
  // stays reserved for the MPTS modulator panel only.
  let _svcDraft = null;   // { tN, sid, nameOv, sidOv, pids:[{pid,type,out,fixed,block}] }

  // Seed a PID table for a service that has none yet (svc.pids == null). Uses the
  // sample PID list; out starts at 0 (unchanged), fixed/block from the sample mode.
  function seedPids(svc) {
    return (SAMPLE_PIDS[svc.type] || SAMPLE_PIDS["TV"]).map((p) => ({
      pid: p.pid, type: p.type, out: 0,
      fixed: p.mode === "Fixed", block: p.mode === "Block",
    }));
  }

  // Duplicate PID-out within a mux. Only explicit remaps (out > 0, non-blocked)
  // count — out 0 = unchanged, handled by the mux's own remapping, ignored here.
  // A value collides if it repeats within this service OR is already used by
  // another non-blocked service on the same modulator. `pidsOverride` = the live
  // draft; without it the service's persisted pids are used. Returns the list of
  // colliding out values.
  function pidOutConflicts(tN, sid, pidsOverride) {
    const svc = getService(tN, +sid);
    const self = pidsOverride || (svc && svc.pids) || [];
    const mux = svc ? +svc.mpts || 0 : 0;
    const peerOuts = new Set();
    if (mux > 0) {
      for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => {
        if (+tk === +tN && s.id === +sid) return;
        if (+s.mpts !== mux) return;
        (s.pids || []).forEach((p) => { if (!p.block && +p.out > 0) peerOuts.add(+p.out); });
      });
    }
    const seen = new Map();
    self.forEach((p) => { if (!p.block && +p.out > 0) seen.set(+p.out, (seen.get(+p.out) || 0) + 1); });
    const bad = new Set();
    self.forEach((p) => {
      if (p.block || !(+p.out > 0)) return;
      if (seen.get(+p.out) > 1 || peerOuts.has(+p.out)) bad.add(+p.out);
    });
    return [...bad];
  }

  // Re-mark the modal's PID-out inputs: red on out-of-range (32–8190) or a mux
  // collision (from the draft). Called after each PID-out edit.
  window.refreshPidConflicts = function () {
    if (!_svcDraft) return;
    const bad = new Set(pidOutConflicts(_svcDraft.tN, _svcDraft.sid, _svcDraft.pids));
    document.querySelectorAll("#tsp-svc-modal-box [data-pid-out]").forEach((inp) => {
      const v = +inp.value || 0;
      const rangeBad = v > 0 && (v < 32 || v > 8190);
      inp.classList.toggle("input-error", rangeBad || (v > 0 && bad.has(v)));
    });
  };

  // Draft field writers — edit only the draft, never the model (Cancel discards).
  window.svcDraftSet = function (k, v) { if (_svcDraft) _svcDraft[k] = v; };
  window.svcDraftPid = function (idx, k, v) {
    if (_svcDraft && _svcDraft.pids[idx]) _svcDraft.pids[idx][k] = v;
    window.refreshPidConflicts();
  };

  function buildServiceDetailBody(svc) {
    // Editable fields come from the draft (built in openServiceDetail).
    const d = _svcDraft;
    let pidRows = "";
    d.pids.forEach((p, idx) => {
      pidRows += `
        <tr>
          <td>${escapeHtml(p.type)}</td>
          <td><input class="input el-compact font-mono w-20" type="text" value="${p.pid}" readonly></td>
          <td><input class="input el-compact font-mono w-20" type="text" inputmode="numeric" data-pid-out
                     value="${p.out > 0 ? p.out : ""}" placeholder="${p.pid}"
                     onchange="svcDraftPid(${idx},'out',+this.value||0)"></td>
          <td class="text-center"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary"${p.fixed ? " checked" : ""} onchange="svcDraftPid(${idx},'fixed',this.checked)"></td>
          <td class="text-center"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary"${p.block ? " checked" : ""} onchange="svcDraftPid(${idx},'block',this.checked)"></td>
        </tr>`;
    });

    return `
      <div class="grid grid-cols-1 gap-6 max-w-[36rem] px-4">
        <!-- Average bitrate (read-only) -->
        <div class="text-sm text-base-content/70">${t("Average bitrate")}
          <span class="font-mono text-base-content">${(+svc.br || 0).toFixed(2)}</span> ${t("Mbps")}</div>
        <!-- Overrides column -->
        <div class="flex flex-col gap-3">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">${t("Name override")}</legend>
            <input type="text" class="input el-compact w-full" maxlength="30" placeholder="${escapeHtml(svc.name)}"
                   value="${escapeHtml(d.nameOv)}"
                   onchange="svcDraftSet('nameOv',this.value)">
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">${t("SID override")}</legend>
            <div class="join w-full">
              <input type="number" class="input el-compact join-item flex-1 min-w-0"
                     value="${svc.id}" readonly aria-label="${t("SID")}">
              <input type="number" class="input el-compact join-item flex-1 min-w-0" placeholder="${svc.id}"
                     value="${d.sidOv || ""}" min="1" max="65535" aria-label="${t("SID override")}"
                     onchange="svcDraftSet('sidOv',+this.value||0)">
            </div>
          </fieldset>
        </div>
        <!-- PID table column -->
        <div>
          <div class="overflow-x-auto">
            <table class="table table-flat">
              <thead>
                <tr>
                  <th>${t("Stream type")}</th>
                  <th>${t("PID in")}</th>
                  <th>${t("PID out")}</th>
                  <th class="text-center">${t("Fixed")}</th>
                  <th class="text-center">${t("Block")}</th>
                </tr>
              </thead>
              <tbody>${pidRows}</tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  // Lazily create the single reusable service-detail <dialog>. The body is
  // rebuilt per open (openServiceDetail) so one modal serves every service.
  function ensureServiceModal() {
    let dlg = document.getElementById("tsp-svc-modal");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "tsp-svc-modal";
    dlg.className = "modal";
    dlg.innerHTML =
      '<div class="modal-box max-w-2xl max-h-[96vh]" id="tsp-svc-modal-box"></div>' +
      '<form method="dialog" class="modal-backdrop"><button>close</button></form>';
    // Any close (backdrop, ESC, Cancel, Apply) drops the draft — Apply nulls it
    // itself after committing, Cancel/backdrop discard it here.
    dlg.addEventListener("close", () => { _svcDraft = null; });
    document.body.appendChild(dlg);
    return dlg;
  }

  // Open the service-detail modal. Builds a local draft (deep copy) that the
  // inputs edit; seeds the PID table on first open (svc.pids == null). Fills the
  // box with a title, the average-bitrate + overrides + PID body, and Close/Apply.
  window.openServiceDetail = function (tN, sid) {
    const svc = getService(tN, +sid);
    if (!svc) return;
    _svcDraft = {
      tN, sid: +sid,
      nameOv: svc.nameOv || "",
      sidOv: svc.sidOv || 0,
      pids: (svc.pids && svc.pids.length ? svc.pids : seedPids(svc)).map((p) => ({
        pid: p.pid, type: p.type, out: +p.out || 0, fixed: !!p.fixed, block: !!p.block,
      })),
    };
    const dlg = ensureServiceModal();
    const box = document.getElementById("tsp-svc-modal-box");
    box.innerHTML =
      '<h3 class="font-semibold text-lg mb-4 truncate" title="' + escapeHtml(svcName(svc)) + '">' +
        escapeHtml(svcName(svc)) + "</h3>" +
      buildServiceDetailBody(svc) +
      '<div class="modal-action">' +
        '<button type="button" class="btn btn-ghost btn-sm" onclick="closeServiceDetail()">' +
          '<span class="ico ico-muted ico-close ico-16"></span><span>' + t("Close") + "</span></button>" +
        '<button type="button" class="btn btn-primary btn-sm px-8" onclick="applyServiceDetail()">' +
          t("Apply") + "</button>" +
      "</div>";
    if (typeof window.translatePage === "function") window.translatePage(box);
    window.refreshPidConflicts();
    dlg.showModal();
  };

  // Apply from inside the modal → validate, then commit the draft to the model as
  // a pending change (the sticky action bar persists). Invalid (SID out of range,
  // PID-out out of range, or a mux PID-out collision) keeps the dialog open.
  window.applyServiceDetail = function () {
    if (!_svcDraft) { document.getElementById("tsp-svc-modal")?.close(); return; }
    const d = _svcDraft;
    const collide = pidOutConflicts(d.tN, d.sid, d.pids).length > 0;
    const rangeBad = d.pids.some((p) => !p.block && +p.out > 0 && (+p.out < 32 || +p.out > 8190));
    const sidBad = d.sidOv && (+d.sidOv < 1 || +d.sidOv > 65535);
    if (collide || rangeBad || sidBad) {
      window.refreshPidConflicts();
      window.showToast(t("Fix invalid values before applying"), { variant: "warning" });
      return;
    }
    const s = getService(d.tN, d.sid);
    if (s) {
      s.nameOv = d.nameOv;
      s.sidOv = d.sidOv;
      // Only write pids if the table actually changed vs. what the service had
      // (a null table compares against its fresh seed) — otherwise opening +
      // Apply without edits would materialize the seed and flag a false dirty.
      const pidSig = (arr) => JSON.stringify((arr || []).map((p) => [p.pid, +p.out || 0, !!p.fixed, !!p.block]));
      const orig = s.pids && s.pids.length ? s.pids : seedPids(s);
      if (pidSig(d.pids) !== pidSig(orig)) {
        s.pids = d.pids.map((p) => ({ pid: p.pid, type: p.type, out: +p.out || 0, fixed: !!p.fixed, block: !!p.block }));
      }
    }
    _svcDraft = null;
    document.getElementById("tsp-svc-modal")?.close();
    mark();            // pending — the sticky action bar persists it
    renderTable();     // reflect nameOv / sidOv in the service rows
  };

  window.closeServiceDetail = function () {
    _svcDraft = null;
    document.getElementById("tsp-svc-modal")?.close();
  };

  // === MPTS modulator panel =========================================================
  // Two render targets share the same body content (buildMptsBody):
  //   (a) Inline panel inside the services tab — auto-visible at lg+ in MPTS
  //       mode, integrated into the page layout (no drawer chrome, no close
  //       button, sticky-positioned next to the services card).
  // The panel is inline and permanently visible from 64rem (1024px; no toggle
  // button); below that it isn't shown. (The overlay-drawer path is dormant —
  // nothing opens it anymore.)
  function isInlineMode() {
    return TSTYPE === "mpts" && currentSec === "services" &&
      window.matchMedia("(min-width: 64rem)").matches;
  }

  // Mode-dependent panel head. No selection → the panel is a filter navigator;
  // with a selection → it becomes the assign target for that selection. The
  // count moves here (it used to live in the action bar as a "N selected" pill).
  function panelHead() {
    return selection.size
      ? { title: selection.size + " " + t("selected"),
          hint: t("Click a modulator to route the selection") }
      : { title: t("Modulators"),
          hint: t("Click a modulator to filter by output") };
  }

  // Selection actions sit in the panel head (not a separate bar): route,
  // un-route and cancel live in one place and only one surface flips between
  // browse and assign mode. Shown only with a selection. `-mx-3 px-3` breaks the
  // top divider out of the head's px-3 so it spans the full panel width, while
  // the buttons stay aligned with the title/hint above.
  function panelActions() {
    if (!selection.size) return "";
    return '<div class="flex flex-wrap gap-2 mt-2 pt-2 border-t border-divider -mx-3 px-3">' +
      '<button type="button" class="btn el-compact btn-ghost text-sm" ' +
        'onclick="clearSelectionUI()">' + t("Clear") + "</button>" +
      '<button type="button" class="btn el-compact btn-outline btn-error grow text-sm" ' +
        'onclick="unassignSelection()">' + t("Unassign") + "</button>" +
      "</div>";
  }

  window.toggleMptsDrawer = function () {
    // At lg+ the toggle flips the inline panel's visibility — no overlay.
    if (isInlineMode()) {
      mptsInlineOpen = !mptsInlineOpen;
      renderMpts();
      return;
    }
    // window.getDrawerContext() returns null when collapsed; external close
    // paths are already reflected, no shadow-state needed. Title/actions stay
    // empty — the panel body (buildMptsBody) supplies its own head, the drawer
    // chrome keeps only the close button.
    if (window.getDrawerContext() === "mpts") {
      window.closeDrawer();
      return;
    }
    window.openDrawer({
      title: "",
      body: '<div class="-mx-4 h-full">' + buildMptsBody() + "</div>",
      context: "mpts",
    });
  };

  // Renders both potential targets; each guards its own visibility. Inline
  // panel always reflects current state at lg+ MPTS mode; drawer only updates
  // when actually open.
  function renderMpts() {
    // (a) Inline panel — data-state drives the max-width/opacity transition at
    // lg+ (see #mpts-inline-host CSS). display:none short-circuits it out of
    // mode (non-MPTS / not Services tab). buildMptsBody carries its own head
    // (shrink-0) + scrolling chip list (flex-1); the host is a pad-less flex
    // column so the two run edge-to-edge.
    const host = document.getElementById("mpts-inline-host");
    if (host) {
      if (isInlineMode()) {
        host.style.display = "";
        host.dataset.state = mptsInlineOpen ? "open" : "closed";
        host.innerHTML = buildMptsBody();
      } else {
        host.style.display = "none";
        host.removeAttribute("data-state");
      }
    }
    // (b) Overlay drawer (only when open). The drawer body has p-4 pt-0 (no
    // top padding); -mx-4 cancels the sides so the panel runs edge-to-edge like
    // the aside, its head sitting flush under the chrome close bar.
    if (window.getDrawerContext() === "mpts") {
      const drawer = document.getElementById("drawer-right");
      const bodyEl = drawer.querySelector("[data-drawer-body]");
      if (bodyEl) bodyEl.innerHTML = '<div class="-mx-4 h-full">' + buildMptsBody() + "</div>";
    }
  }

  function buildMptsBody() {
    const br = mptsBitrates();
    const head = panelHead();
    const hasSel = selection.size > 0;
    const cap = 100;   // Mbit/s fill reference (renderCapacityBar's max on Output/Overview)
    // Assigned-program count per modulator.
    const cnt = {};
    MPTS.forEach((m) => { cnt[m.id] = 0; });
    TUNERS.forEach((tu) => (SVC[tu.n] || []).forEach((s) => { if (s.mpts) cnt[s.mpts] = (cnt[s.mpts] || 0) + 1; }));

    // Head (title + hint + selection actions), then the scrolling chip grid.
    let h = '<div class="flex flex-col h-full min-h-0">';
    h += '<div class="px-3 py-3 border-b border-divider shrink-0 flex flex-col gap-1">' +
      '<span class="font-medium">' + escapeHtml(head.title) + "</span>" +
      '<span class="text-sm text-base-content/80">' + escapeHtml(head.hint) + "</span>" +
      panelActions() +
      "</div>";
    h += '<div class="tsp-chip-list flex-1 overflow-y-auto min-h-0">';
    MPTS.forEach((m) => {
      const mbit = br[m.id] || 0;
      const n = cnt[m.id] || 0;
      // Fill vs the cap reference; percentage is NOT capped — an over-full mux
      // must report >100%.
      const pct = Math.round((mbit / cap) * 100);
      const brTitle = mbit.toFixed(1) + " " + t("of") + " " + cap + " Mbit/s — " + pct + "% " + t("full");
      // No selection → aria-current marks the mux the Output filter is on
      // (pressed). With a selection → muxes locked by Remux mode dim; no pressed state.
      const aria = (!hasSel && +outputFilter === m.id) ? "true" : "false";
      const dim = (hasSel && !muxAssignable(m.id)) ? " opacity-40" : "";
      const clickTitle = hasSel
        ? t("Assign selection to") + " M" + m.id
        : (+outputFilter === m.id
            ? t("Filtering by") + " M" + m.id + " — " + t("click to clear")
            : t("Filter by") + " M" + m.id);
      h += '<button type="button" class="btn el-compact tsp-chip' + dim + '" aria-current="' + aria +
        '" data-mpts="' + m.id + '" title="' + clickTitle + '" onclick="onMuxClick(' + m.id + ')">' +
        '<span class="tsp-chip-id">M' + m.id + "</span>" +
        "<span>" + n + "</span>" +
        '<span class="opacity-55">·</span>' +
        '<span class="tsp-chip-br" title="' + brTitle + '">' + mbit.toFixed(1) + " " + t("Mbps") + "</span>" +
        "</button>";
    });
    h += "</div></div>";
    return h;
  }

  // Whether clicking mux M{id} would highlight it as the assignment target for the
  // current selection. In Cross Multiplex mode everything is assignable;
  // under the 1:1 lock only the mux of the single selected tuner highlights (the
  // click still assigns each service to its own tuner's mux — tolerant, not blocking).
  function muxAssignable(muxId) {
    if (crossMultiplexActive()) return true;
    const selTuners = new Set(filteredRowOrder().filter((r) => isSelected(r.tN, r.sid)).map((r) => r.tN));
    return selTuners.size === 1 && [...selTuners][0] === muxId;
  }

  // Panel mux click: no selection → toggle the Output filter to this mux (the
  // panel becomes a filter navigator; renderTable re-renders the filter select in
  // sync); with a selection → assign it to this mux and clear it. In Remux
  // mode a click that doesn't match every selected service's own tuner is
  // refused outright (no partial/silent reroute) — the Cross Multiplex modal
  // explains why instead.
  window.onMuxClick = function (muxId) {
    if (selection.size === 0) {
      outputFilter = (+outputFilter === muxId) ? "all" : String(muxId);
      renderTable();
      return;
    }
    const selected = filteredRowOrder().filter((r) => isSelected(r.tN, r.sid));
    if (!crossMultiplexActive() && selected.some((r) => r.tN !== muxId)) {
      showCrossMultiplexModal();
      return;
    }
    let touched = false;
    selected.forEach((r) => {
      const s = getService(r.tN, r.sid);
      if (!s) return;
      s.mpts = muxId;
      s.select = 1;
      touched = true;
    });
    if (touched) mark();
    clearSelection();
    renderTable();
    if (!isInlineMode()) window.closeDrawer();
  };

  // Info-only modal explaining the Remux-mode 1:1 restriction. tN (optional):
  // the specific tuner the attempted assignment belongs to (row popover) —
  // omitted for a panel bulk-assign that spans multiple tuners at once.
  function showCrossMultiplexModal(tN) {
    const detail = tN
      ? t("This program's tuner is in Remux mode (Network ID: Auto), so it can only be assigned to its own modulator") + " M" + tN + "."
      : t("These programs' tuners are in Remux mode (Network ID: Auto), so each can only be assigned to its own modulator.");
    window.confirmDialog({
      title: t("Cross Multiplex required"),
      message: detail + " " + t("Set a manual Network ID (1–65535) in the Transport Streams and Network card to enable Cross Multiplex mode."),
      confirmText: t("OK"),
      infoOnly: true,
    });
  }

  // === SI/PSI panel ==================================================================
  // Rendered into the [data-sipsi-body] container (Advanced settings modal) and
  // the NIT card. One-shot render at init — form state lives in the DOM until
  // Apply is pressed, at which point saveSipsiToConfig writes it back to
  // CFG.sipsi.

  // Small helper: a card wrapping a DaisyUI collapse-arrow section,
  // checkbox-driven (not the tabindex/focus variant — that would collapse the
  // section the moment focus moves from the header into a nested input).
  // `.card` and `.collapse` must NOT sit on the same element — collapse needs
  // to own that element's display (grid, for the checkbox/title/content
  // layout + open/close animation); `.card`'s flex display broke it (oversized
  // checkbox, misplaced title, header only togglable by hitting the invisible
  // checkbox, stray border on open). Nesting collapse inside a plain card div
  // keeps the card's themed border (input.css) without touching collapse's
  // own layout. `.collapse-content`'s left/right padding matches the NIT
  // card's `.card-body` --card-p breakpoint (input.css) unconditionally —
  // same as DaisyUI's own default (always 1rem sides). Bottom padding only
  // adds while open (peer-checked), same idiom DaisyUI itself uses for
  // padding-bottom: unconditional top/bottom padding fights the
  // grid-template-rows collapse animation (padding still occupies box height
  // at 0fr), leaving a visible sliver when collapsed. No top padding ever —
  // the title's own padding already separates it from the content below.
  function collapseSection(title, contentHtml, id) {
    const idAttr = id ? ' id="sipsi-collapse-' + id + '"' : "";
    return '<div class="card bg-base-100"' + idAttr + '>' +
      '<div class="collapse collapse-arrow">' +
      '<input type="checkbox" class="peer">' +
      '<div class="collapse-title font-semibold pl-4 lg:pl-6">' + title + "</div>" +
      '<div class="collapse-content px-4 lg:px-6 peer-checked:pb-4 peer-checked:lg:pb-6">' + contentHtml + "</div>" +
      "</div>" +
      "</div>";
  }

  // 16 Tuner+PID joins ("Tuner 1"…"Tuner 16") — shared by the EIT "Custom EIT" grid and the
  // SDT "Custom SDT PID" grid. Same join pattern as nit-mod-grid's M<n> badge
  // + input. Always all 16 physical tuner slots (ALL_TUNERS), independent of
  // enabled/scanned state — idPrefix distinguishes the resulting input ids
  // ("eit-pid-N" / "sdt-pid-N"); defaultPid seeds tuners missing from the map.
  function tunerPidJoinsHtml(idPrefix, pidsMap, defaultPid) {
    let html = "";
    ALL_TUNERS.forEach((tn) => {
      const val = (pidsMap && pidsMap[String(tn.n)]) || defaultPid;
      html +=
        '<div class="join" aria-label="' + t("Tuner") + ' ' + tn.n + '">' +
        '<span class="join-item w-20 flex-none px-1 flex items-center justify-center border border-base-300 bg-base-200 text-base-content text-sm font-semibold whitespace-nowrap">' + t("Tuner") + ' ' + tn.n + "</span>" +
        '<input type="number" id="' + idPrefix + '-pid-' + tn.n + '" class="join-item input el-compact flex-1 min-w-16" value="' + val +
        '" min="0" max="8190" onchange="mark()">' +
        "</div>";
    });
    return html;
  }

  // nitEl = the Programs-tab host (above the search bar); bodyEl = the SI/PSI
  // tab body (EIT/SDT/Unref). The NIT card renders into the Programs tab so
  // per-modulator TSID/ONID sits next to the service→modulator assignments it
  // derives from; every field stays getElementById-addressed, so dirty-tracking
  // (collect/loadSipsiValues) is host-agnostic. Collapsible like the EIT card.
  function renderSipsiPanel(nitEl, bodyEl) {
    let nitHtml = "";
    let h = "";

    if (TSTYPE === "mpts") {
      const nitInner =
        '<p class="text-sm text-base-content/70 mb-4">' +
        t("Set a manual Network ID to enable Cross Multiplex mode — routing programs from the same tuner to different modulators. Leave Auto for Remux mode, where each tuner maps 1:1 to its own modulator.") +
        "</p>" +
        '<div class="text-sm font-semibold mb-2">' + t("Per-modulator TSID / ONID") + "</div>" +
        '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5 lg:gap-6 w-full" id="nit-mod-grid"></div>' +
        // Network ID + Network name — each takes 2 of the 4 columns (fills the
        // row). Network ID uses the Auto/Fixed segmented-join idiom (hidden
        // checkbox as state store, two buttons drive it) — see setNetIdMode().
        // col-span gated to min-[576px] (where the grid actually has ≥2
        // columns) so it doesn't force a phantom column at the 1-col mobile
        // stage.
        '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5 lg:gap-6 mt-4 w-full">' +
        '<fieldset class="fieldset min-[576px]:col-span-2">' +
        '<legend class="fieldset-legend">' + t("Network ID") + "</legend>" +
        '<input type="checkbox" id="netid-manual" class="hidden">' +
        '<div class="join w-full">' +
        '<button type="button" id="netid-mode-auto" class="btn el-compact join-item flex-1" onclick="setNetIdMode(false)" data-i18n="Auto">' + t("Auto") + "</button>" +
        '<button type="button" id="netid-mode-manual" class="btn el-compact join-item flex-1" onclick="setNetIdMode(true)" data-i18n="Manual">' + t("Manual") + "</button>" +
        '<input type="text" inputmode="numeric" id="netid-val" class="join-item input el-compact flex-1 basis-0 min-w-18" value="Auto" disabled oninput="validateNetId(this)" onchange="mark()">' +
        "</div></fieldset>" +
        '<fieldset class="fieldset min-[576px]:col-span-2">' +
        '<legend class="fieldset-legend">' + t("Network name") + "</legend>" +
        '<input type="text" id="net-name" class="input el-compact w-full" maxlength="30" placeholder="' + t("(from signal)") + '" oninput="sanitizeNetName(this)" onchange="mark()"></fieldset>' +
        "</div>" +
        // Mode badge sits where the Advanced settings trigger used to sit;
        // the trigger moves to its own row below, right-aligned. The static
        // below-table twin (#tsp-advanced-btn) is hidden in MPTS and only
        // serves SPTS, where this card doesn't render.
        '<span id="netid-mode-badge" class="badge badge-lg badge-soft badge-info mt-4">' + t("Remux mode") + "</span>" +
        '<div class="flex justify-end mt-4">' +
        '<button type="button" class="btn w-full sm:w-auto" onclick="openSipsiModal()">' +
        '<span class="ico ico-sliders ico-16"></span>' +
        '<span data-i18n="Advanced settings">' + t("Advanced settings") + "</span></button>" +
        "</div>";
      nitHtml = collapseSection(t("Transport Streams and Network"), nitInner);
    }

    // EIT / SDT (+ Unreferenced PIDs in MPTS) — collapsible cards inside the
    // "Advanced settings" modal on the Programs tab. EIT and SDT apply in both
    // modes; the EIT source→modulator routing and the Unreferenced-PIDs table
    // are MPTS-only concepts (no modulators in SPTS). Edits live in the DOM and
    // persist via the page-wide Apply/Discard action bar.
    const eitPids = (CFG.sipsi && CFG.sipsi.eit && CFG.sipsi.eit.tunerPids) || {};
    const sdtPids = (CFG.sipsi && CFG.sipsi.sdt && CFG.sipsi.sdt.tunerPids) || {};

    // EIT: the per-tuner "Custom EIT PID" grid and the "Tuner" source select
    // both apply in either mode. In MPTS, the source select additionally routes
    // one tuner's EIT schedule to a chosen modulator ("Default" = every
    // modulator carrying that tuner's services). SPTS has no modulators, so the
    // override target is implicit — every program currently selected for
    // output — and there is no modulator select; instead SPTS gets its own
    // "Combined EIT stream" block below.
    let eitSourceOpts = '<option value="default">' + t("Default") + "</option>";
    ALL_TUNERS.forEach((tn) => { eitSourceOpts += '<option value="t' + tn.n + '">' + t("Tuner") + ' ' + tn.n + "</option>"; });
    let eitContent =
      '<fieldset class="fieldset mb-4 max-w-64">' +
      '<legend class="fieldset-legend">' + t("Tuner") + "</legend>" +
      '<select id="eit-source" class="select el-compact w-full" onchange="onEitSourceChange()">' +
      eitSourceOpts + "</select></fieldset>" +
      '<p class="text-sm text-base-content/70 -mt-2 mb-4">' +
      t("Pick a tuner here only if its transponder carries EIT for the entire program lineup, not just its own services. Default relays each tuner's own EIT.") +
      "</p>";
    eitContent +=
      '<div id="eit-default-wrap">' +
      '<div class="text-sm font-semibold mb-2">' + t("Custom EIT") + "</div>" +
      '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 md:grid-cols-4 gap-4 md:gap-5 xl:gap-6" id="eit-pid-grid">' + tunerPidJoinsHtml("eit", eitPids, 18) + "</div>" +
      "</div>";
    if (TSTYPE === "mpts") {
      let eitModOpts = '<option value="default">' + t("Default") + "</option>";
      MPTS.forEach((m) => { eitModOpts += '<option value="m' + m.id + '">M' + m.id + "</option>"; });
      eitContent +=
        '<div id="eit-mod-wrap" class="hidden">' +
        '<fieldset class="fieldset max-w-64">' +
        '<legend class="fieldset-legend">' + t("Modulator") + "</legend>" +
        '<select id="eit-mod-override" class="select el-compact w-full" onchange="mark()">' +
        eitModOpts + "</select></fieldset>" +
        "</div>";
    } else {
      // Combined EIT stream (SPTS-only): merges the EIT of every program
      // currently selected for output into one dedicated UDP stream, for STBs
      // that expect a single combined EPG source instead of per-program tables.
      // Deferred-apply setting (page-wide action bar) → checkbox, not a switch.
      const cm = (CFG.sipsi && CFG.sipsi.eit && CFG.sipsi.eit.combinedMulticast) || {};
      eitContent +=
        '<div class="divider my-4"></div>' +
        '<label class="label cursor-pointer justify-start gap-3 mb-2">' +
        '<input type="checkbox" id="eit-combined-enabled" class="checkbox checkbox-sm checkbox-primary" onchange="onEitCombinedToggle()">' +
        '<span class="text-sm font-semibold">' + t("Send combined EIT as separate multicast") + "</span></label>" +
        '<p class="text-sm text-base-content/70 mb-4">' +
        t("Merges the EIT of every program currently selected for output into one dedicated UDP stream.") +
        "</p>" +
        '<div id="eit-combined-wrap" class="hidden grid grid-cols-1 min-[576px]:grid-cols-2 gap-4 md:gap-5 max-w-md">' +
        '<fieldset class="fieldset">' +
        '<legend class="fieldset-legend">' + t("Destination IP") + "</legend>" +
        '<input type="text" id="eit-combined-ip" class="input el-compact w-full font-mono" maxlength="15" ' +
        'value="' + (cm.destIp || "") + '" placeholder="' + t("Destination IP") + '" data-i18n-placeholder="Destination IP" ' +
        'oninput="validateEitCombinedIp(this)" onchange="mark()"></fieldset>' +
        '<fieldset class="fieldset">' +
        '<legend class="fieldset-legend">' + t("Dest. Port") + "</legend>" +
        '<input type="text" id="eit-combined-port" class="input el-compact w-full font-mono" inputmode="numeric" ' +
        'maxlength="5" minlength="4" value="' + (cm.destPort || "") + '" placeholder="1234" ' +
        'oninput="validateEitCombinedPort(this)" onchange="mark()"></fieldset>' +
        "</div>";
    }

    const sdtContent =
      '<div class="text-sm font-semibold mb-2">' + t("Custom SDT PID") + "</div>" +
      '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 md:grid-cols-4 gap-4 md:gap-5 xl:gap-6" id="sdt-pid-grid">' + tunerPidJoinsHtml("sdt", sdtPids, 17) + "</div>";

    h += collapseSection(t("EIT (Event Information Table)"), eitContent, "eit") +
      collapseSection(t("SDT (Service Description Table)"), sdtContent);

    if (TSTYPE === "mpts") {
      const unrefContent =
        '<div class="flex items-center justify-end mb-2">' +
        '<button class="btn btn-outline btn-primary el-compact" onclick="addUnrefPid()">' + t("+ Add") + "</button>" +
        "</div>" +
        '<p class="text-sm text-base-content/70 mb-2">' +
        t("PIDs not referenced in any PMT — forwarded directly to the specified MPTS output.") +
        "</p>" +
        '<div class="max-h-72 overflow-auto"><table class="table el-compact" id="unref-tbl"><thead><tr>' +
        "<th>" + t("Tuner") + "</th><th>" + t("Input PID") + "</th><th>" + t("Modulator") +
        "</th><th>" + t("Output PID") + "</th><th></th>" +
        '</tr></thead><tbody id="unref-tbody">' +
        window.emptyRow(5, t("No unreferenced PIDs configured."), { compact: true, id: "unref-empty-row" }) +
        "</tbody></table></div>";
      h += collapseSection(t("Unreferenced PIDs"), unrefContent);
    }

    if (nitEl) nitEl.innerHTML = nitHtml;
    // In MPTS the trigger lives inside the NIT card (above); hide the static
    // below-table twin so it doesn't appear twice. SPTS keeps the static one.
    document.getElementById("tsp-advanced-btn")?.classList.toggle("hidden", TSTYPE === "mpts");
    bodyEl.innerHTML = h;
    loadSipsiValues();
    renderNitModTable();
  }

  function getScanTsParams(tunerNum) {
    try {
      const raw = localStorage.getItem(MipConfig.scanKey(HID, tunerNum));
      if (!raw) return null;
      const scan = JSON.parse(raw);
      return { tsId: scan.tsId || 0, onId: scan.onId || 0 };
    } catch (e) { return null; }
  }

  // Remux mode (Auto Network ID) ties M{n} to tuner n 1:1, so the auto TSID/
  // ONID source is unambiguous: tuner n's own scanned transponder. No scanned
  // transponder (tuner never locked, or no scan cache) → 0/0, not a
  // synthesized placeholder id.
  function getAutoNitValues(mptsId) {
    return getScanTsParams(mptsId) || { tsId: 0, onId: 0 };
  }

  function renderNitModTable() {
    const grid = document.getElementById("nit-mod-grid");
    if (!grid) return;
    const mode = netIdManualMode() ? "manual" : "auto";
    const mods = (CFG.sipsi && CFG.sipsi.nit && CFG.sipsi.nit.modulators) || {};
    let html = "";
    MPTS.forEach((m) => {
      // TSID/ONID follow the single global Auto/Manual select (next to Network ID).
      const modCfg = mods[String(m.id)] || {};
      const autoVals = getAutoNitValues(m.id);
      const tsidVal = mode === "auto" ? autoVals.tsId : (modCfg.tsidVal || 0);
      const onidVal = mode === "auto" ? autoVals.onId : (modCfg.onidVal || 0);
      html +=
        '<div class="join w-full" aria-label="' + t("TSID / ONID") + '">' +
        '<span class="join-item w-12 flex items-center justify-center border-none tsp-mpts-swatch text-sm font-semibold" data-mpts="' + m.id + '">M' + m.id + "</span>" +
        '<input type="number" id="nit-tsid-val-' + m.id + '" class="join-item input el-compact flex-1 min-w-16" value="' + tsidVal +
          '" min="0" max="65535"' + (mode === "auto" ? " disabled" : "") + ' onchange="mark()">' +
        '<input type="number" id="nit-onid-val-' + m.id + '" class="join-item input el-compact flex-1 min-w-16" value="' + onidVal +
          '" min="0" max="65535"' + (mode === "auto" ? " disabled" : "") + ' onchange="mark()">' +
        "</div>";
    });
    grid.innerHTML = html;
  }

  // EIT/SDT/NIT-fixed: DOM ⇄ plain-object read/write pairs, shared by
  // loadSipsiValues() (CFG → DOM), collectSipsiValues() (DOM → CFG / dirty
  // snapshot) and the modal-local Cancel snapshot (takeModalSnapshot below).
  function collectEitValues() {
    const src = document.getElementById("eit-source");
    const modOv = document.getElementById("eit-mod-override");
    const tunerPids = {};
    ALL_TUNERS.forEach((tn) => {
      const el = document.getElementById("eit-pid-" + tn.n);
      tunerPids[String(tn.n)] = el ? +el.value : 18;
    });
    const combinedEnabled = document.getElementById("eit-combined-enabled");
    const combinedIp = document.getElementById("eit-combined-ip");
    const combinedPort = document.getElementById("eit-combined-port");
    return {
      source: src ? src.value : "default",
      tunerPids,
      modOverride: modOv ? modOv.value : "default",
      combinedMulticast: {
        enabled: !!(combinedEnabled && combinedEnabled.checked),
        destIp: combinedIp ? combinedIp.value.trim() : "",
        destPort: combinedPort ? +combinedPort.value || 0 : 0,
      },
    };
  }
  function applyEitValues(v) {
    const src = document.getElementById("eit-source");
    if (src) src.value = (v && v.source) || "default";
    ALL_TUNERS.forEach((tn) => {
      const el = document.getElementById("eit-pid-" + tn.n);
      if (el) el.value = (v && v.tunerPids && v.tunerPids[String(tn.n)]) || 18;
    });
    const modOv = document.getElementById("eit-mod-override");
    if (modOv) modOv.value = (v && v.modOverride) || "default";
    const cm = (v && v.combinedMulticast) || {};
    const combinedEnabled = document.getElementById("eit-combined-enabled");
    if (combinedEnabled) combinedEnabled.checked = !!cm.enabled;
    const combinedIp = document.getElementById("eit-combined-ip");
    if (combinedIp) { combinedIp.value = cm.destIp || ""; validateEitCombinedIp(combinedIp); }
    const combinedPort = document.getElementById("eit-combined-port");
    if (combinedPort) { combinedPort.value = cm.destPort || ""; validateEitCombinedPort(combinedPort); }
  }
  function syncEitVisibility() {
    const sel = document.getElementById("eit-source");
    const isDefault = !sel || sel.value === "default";
    document.getElementById("eit-default-wrap")?.classList.toggle("hidden", !isDefault);
    document.getElementById("eit-mod-wrap")?.classList.toggle("hidden", isDefault);
  }
  window.onEitSourceChange = function () { syncEitVisibility(); mark(); };

  // Combined EIT stream (SPTS-only) — visibility toggle + live IP/Port
  // validation, same shape as ovValidateIp/ovValidatePort on the Output tab
  // (mip.output.js), duplicated here because that module isn't loaded on
  // tsprocessing.html.
  function syncEitCombinedVisibility() {
    const cb = document.getElementById("eit-combined-enabled");
    document.getElementById("eit-combined-wrap")?.classList.toggle("hidden", !(cb && cb.checked));
  }
  window.onEitCombinedToggle = function () { syncEitCombinedVisibility(); mark(); };
  function validateEitCombinedIp(el) {
    const v = el.value.trim();
    el.classList.toggle("input-error", v !== "" && !window.isValidDestIp(v));
  }
  window.validateEitCombinedIp = validateEitCombinedIp;
  function validateEitCombinedPort(el) {
    const v = el.value.trim();
    el.classList.toggle("input-error", v !== "" && !window.isValidPort(v));
  }
  window.validateEitCombinedPort = validateEitCombinedPort;

  function collectSdtValues() {
    const tunerPids = {};
    ALL_TUNERS.forEach((tn) => {
      const el = document.getElementById("sdt-pid-" + tn.n);
      tunerPids[String(tn.n)] = el ? +el.value : 17;
    });
    return { tunerPids };
  }
  function applySdtValues(v) {
    ALL_TUNERS.forEach((tn) => {
      const el = document.getElementById("sdt-pid-" + tn.n);
      if (el) el.value = (v && v.tunerPids && v.tunerPids[String(tn.n)]) || 17;
    });
  }

  // Network ID Auto/Manual join — segmented idiom (hidden checkbox as state
  // store), except the field itself doubles
  // as its own state display: Auto shows the literal word "Auto" (disabled,
  // device-managed), Manual shows an editable number. syncNetIdModeState()
  // never overwrites a manual value (only setNetIdMode()/loadSipsiValues() do
  // that deliberately) so re-syncing after unrelated renders is always safe.
  function validateNetId(el) {
    const v = el.value.trim();
    const n = +v;
    el.classList.toggle("input-error", !/^\d+$/.test(v) || n < 1 || n > 65535);
  }
  window.validateNetId = validateNetId;
  function syncNetIdModeState() {
    const manual = netIdManualMode();
    const val = document.getElementById("netid-val");
    const badge = document.getElementById("netid-mode-badge");
    document.getElementById("netid-mode-auto")?.classList.toggle("btn-secondary", !manual);
    document.getElementById("netid-mode-manual")?.classList.toggle("btn-secondary", manual);
    if (val) {
      val.disabled = !manual;
      if (!manual) { val.value = "Auto"; val.classList.remove("input-error"); }
    }
    if (badge) badge.textContent = manual ? t("Cross Multiplex mode") : t("Remux mode");
  }
  window.setNetIdMode = function (manual) {
    const cb = document.getElementById("netid-manual");
    if (cb) cb.checked = !!manual;
    const val = document.getElementById("netid-val");
    // Fresh switch to Manual always starts at 1 (editable from there) — no
    // previous manual value is remembered across an Auto round-trip.
    if (manual && val) val.value = "1";
    syncNetIdModeState();
    if (manual && val) validateNetId(val);
    renderNitModTable();
    mark();
  };

  // Network name: strip anything outside 0-9/a-z/A-Z/_/-/space as the user
  // types (maxlength="30" handles the length cap natively). Cursor position
  // shifts back by however many characters this pass just removed.
  window.sanitizeNetName = function (el) {
    const pos = el.selectionStart;
    const before = el.value;
    const after = before.replace(/[^0-9a-zA-Z_\- ]/g, "");
    if (after === before) return;
    el.value = after;
    const newPos = Math.max(0, pos - (before.length - after.length));
    el.setSelectionRange(newPos, newPos);
  };

  function loadSipsiValues() {
    const sipsi = CFG.sipsi || {};
    applyEitValues(sipsi.eit);
    syncEitVisibility();
    syncEitCombinedVisibility();
    applySdtValues(sipsi.sdt);
    // NIT.
    const nit = sipsi.nit || {};
    const manual = nit.mode === "manual";
    const netidManual = document.getElementById("netid-manual");
    if (netidManual) netidManual.checked = manual;
    const netidVal = document.getElementById("netid-val");
    if (netidVal) {
      netidVal.value = manual
        ? String(typeof nit.netid === "number" && nit.netid >= 1 ? nit.netid : 1)
        : "Auto";
    }
    syncNetIdModeState();
    if (netidVal && manual) validateNetId(netidVal);
    const netName = document.getElementById("net-name");
    if (netName) netName.value = nit.netname || "";
  }

  // Read the SI/PSI form straight from the DOM into a plain object — shared by
  // saveSipsiToConfig() (writes CFG) and the dirty-tracking snapshot below
  // (compares DOM state without touching CFG).
  function collectSipsiValues() {
    const netidManual = document.getElementById("netid-manual");
    const manual = !!(netidManual && netidManual.checked);
    const netidVal = document.getElementById("netid-val");
    const netName = document.getElementById("net-name");
    const modulators = {};
    MPTS.forEach((m) => {
      const tsidVal = document.getElementById("nit-tsid-val-" + m.id);
      const onidVal = document.getElementById("nit-onid-val-" + m.id);
      modulators[String(m.id)] = {
        tsidVal: tsidVal ? +tsidVal.value : 0,
        onidVal: onidVal ? +onidVal.value : 0,
      };
    });
    return {
      eit: collectEitValues(),
      sdt: collectSdtValues(),
      nit: {
        mode: manual ? "manual" : "auto",
        netid: manual && netidVal ? (+netidVal.value || 0) : 0,
        netname: netName ? netName.value : "",
        modulators,
      },
    };
  }

  function saveSipsiToConfig() {
    if (!CFG.sipsi) CFG.sipsi = {};
    const v = collectSipsiValues();
    CFG.sipsi.eit = v.eit;
    CFG.sipsi.sdt = v.sdt;
    if (!CFG.sipsi.nit) CFG.sipsi.nit = {};
    CFG.sipsi.nit.mode = v.nit.mode;
    CFG.sipsi.nit.netid = v.nit.netid;
    CFG.sipsi.nit.netname = v.nit.netname;
    CFG.sipsi.nit.modulators = v.nit.modulators;
  }

  // Dirty-tracking baseline for the SI/PSI form — parallels the service-row
  // snapshot (_snap) above so SI/PSI edits also drive changeCount() and thus
  // the action-bar Apply/Discard gating. null until the form exists in the DOM.
  let _snapSipsi = null;
  function takeSipsiSnapshot() { _snapSipsi = collectSipsiValues(); }
  function sipsiDirty() {
    return _snapSipsi !== null && JSON.stringify(collectSipsiValues()) !== JSON.stringify(_snapSipsi);
  }
  function restoreSipsiSnapshot() {
    if (!_snapSipsi) return;
    if (!CFG.sipsi) CFG.sipsi = {};
    CFG.sipsi.eit = _snapSipsi.eit;
    CFG.sipsi.sdt = _snapSipsi.sdt;
    if (!CFG.sipsi.nit) CFG.sipsi.nit = {};
    CFG.sipsi.nit.mode = _snapSipsi.nit.mode;
    CFG.sipsi.nit.netid = _snapSipsi.nit.netid;
    CFG.sipsi.nit.netname = _snapSipsi.nit.netname;
    CFG.sipsi.nit.modulators = _snapSipsi.nit.modulators;
    loadSipsiValues();
    renderNitModTable();
  }

  // Advanced settings modal (EIT/SDT/Unref PIDs) — Cancel/Apply ---------------------
  // The modal body [data-sipsi-body] holds live DOM fields shared with the
  // page-wide sipsi form above — Apply just leaves them as-is (still only
  // persisted via the page-wide action bar). Cancel restores the innerHTML
  // captured on open. Backdrop/ESC/the header close button all fire the
  // dialog's native "close" event (bound in the init sequence below) and are
  // treated the same as Cancel, mirroring the service-detail modal's
  // discard-on-close pattern (openServiceDetail above).
  let _sipsiModalSnapshot = null;
  let _sipsiModalApplied = false;

  window.openSipsiModal = function () {
    const body = document.querySelector("[data-sipsi-body]");
    _sipsiModalSnapshot = body ? body.innerHTML : null;
    _sipsiModalApplied = false;
    document.getElementById("tsp-advanced-modal")?.showModal();
  };

  window.applySipsiModal = function () {
    _sipsiModalApplied = true;
    document.getElementById("tsp-advanced-modal")?.close();
  };

  window.cancelSipsiModal = function () {
    document.getElementById("tsp-advanced-modal")?.close();
  };

  let unrefRows = [], unrefId = 0;
  window.addUnrefPid = function () {
    const id = ++unrefId;
    unrefRows.push(id);
    const e = document.getElementById("unref-empty-row");
    if (e) e.remove();
    const tr = document.createElement("tr");
    tr.id = "unref-row-" + id;
    const tunerOpts = TUNERS.map((tn) => '<option value="' + tn.n + '">T' + tn.n + "</option>").join("");
    const mptsOpts = MPTS.map((m) => '<option value="' + m.id + '">M' + m.id + "</option>").join("");
    tr.innerHTML =
      '<td><select class="select el-compact" onchange="mark()">' + tunerOpts + "</select></td>" +
      '<td><input class="input el-compact font-mono w-24" type="number" placeholder="0" min="0" max="8190" onchange="mark()"></td>' +
      '<td><select class="select el-compact" onchange="mark()">' + mptsOpts + "</select></td>" +
      '<td><input class="input el-compact font-mono w-24" type="number" placeholder="0" min="0" max="8190" onchange="mark()"></td>' +
      '<td class="text-right"><button class="btn btn-ghost btn-xs btn-square text-error" aria-label="' + t("Remove") + '" title="' + t("Remove") +
      '" onclick="removeUnrefPid(' + id + ')"><span class="ico ico-trash ico-14"></span></button></td>';
    document.getElementById("unref-tbody").appendChild(tr);
    mark();
  };

  window.removeUnrefPid = function (id) {
    const tr = document.getElementById("unref-row-" + id);
    if (tr) tr.remove();
    unrefRows = unrefRows.filter((r) => r !== id);
    if (!unrefRows.length) {
      document.getElementById("unref-tbody").insertAdjacentHTML("beforeend",
        window.emptyRow(5, t("No unreferenced PIDs configured."), { compact: true, id: "unref-empty-row" }));
    }
    mark();
  };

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
      type: lcnTypeFilter, crypt: lcnCryptFilter,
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
  const VALID_LCN_FILTERS = ["all", "with", "without", "duplicates", "external", "unassigned"];
  let lcnLcnFilter = VALID_LCN_FILTERS.indexOf(_lcnView.lcnFilter) !== -1 ? _lcnView.lcnFilter : "all";
  // Type/Crypt mirror the Programs-tab filter bar exactly (typeFilter/
  // cryptFilter), but as LCN-local state.
  let lcnTypeFilter = ["all", "TV", "Radio", "Data"].indexOf(_lcnView.type) !== -1 ? _lcnView.type : "all";
  let lcnCryptFilter = ["all", "FTA", "CA"].indexOf(_lcnView.crypt) !== -1 ? _lcnView.crypt : "all";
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
    const vals = [];
    for (let i = 0; i < n; i++) vals.push(Math.min(999, start + i));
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
    if (!start || start < 1) {
      if (window.showToast) window.showToast(t("Invalid LCN range"), { variant: "warning" });
      return;
    }
    const order = lcnVisibleOrder().filter((e) => lcnSelection.has(e.key));
    document.getElementById("ov-lcn-numsel-modal")?.close();
    if (!order.length) return;
    order.forEach((entry, i) => { entry.svc.lcn = Math.min(999, start + i); });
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
  // always appear.
  function collectLcnEntries() {
    const out = [];
    LCN_TUNERS.forEach((tu) => {
      lcnSvcs(tu.n).forEach((s) => {
        // Selected program → active, regardless of the Output tab's on/off
        // state. Deselected but still carrying an LCN → keep as warning so
        // the operator notices the LCN slot is still reserved.
        const hasLcn = (+s.lcn || 0) > 0;
        if (!s.select && !hasLcn) return;
        const active = !!s.select && (modeOf(tu.n) === "mpts" ? s.mpts > 0 : true);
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
    return out;
  }

  // "Unassigned" filter predicate: an internal entry that isn't actually
  // leaving the headend right now — MPTS without a modulator, SPTS with its
  // output switched off. Pure filter over the already-visible entry set;
  // does NOT change collectLcnEntries()'s visibility rules or the
  // entry.inactive tint (a service with neither an LCN nor an assignment
  // still never appears here at all — unchanged).
  function isEntryUnassigned(entry) {
    if (entry.kind !== "int") return false;
    return modeOf(entry.tN) === "mpts" ? !(entry.svc.mpts > 0) : entry.svc.streamOn === false;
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
    return used;
  }

  function findFirstFreeLcn(used, near) {
    const set = {};
    used.forEach((v) => { set[v] = true; });
    for (let i = 1; i < 10000; i++) { if (!set[i]) return i; }
    return (near || 0) + 1;
  }

  // Look up the LCN-tab svc object for a pending edit. lcnPending carries
  // {kind: "int", tN, sid, ...} for an internal row or {kind: "ext", uid, ...}
  // for an external row.
  function getPendingSvc(p) {
    if (!p) return null;
    if (p.kind === "int") return lcnService(p.tN, p.sid);
    if (p.kind === "ext") return (SITE.externalServices || []).find((e) => e.uid === p.uid);
    return null;
  }

  function getExternalByUid(uid) {
    return (SITE.externalServices || []).find((e) => e.uid === uid);
  }

  function markAllLcnDups() {
    const counts = {};
    document.querySelectorAll(".ov-lcn-in").forEach((inp) => {
      const v = parseInt(inp.value, 10);
      if (v) counts[v] = (counts[v] || 0) + 1;
      inp.classList.remove("input-error");
    });
    document.querySelectorAll(".ov-lcn-in").forEach((inp) => {
      const v = parseInt(inp.value, 10);
      if (v && counts[v] > 1) inp.classList.add("input-error");
    });
  }

  window.validateLcnInput = function (input) {
    input.value = input.value.replace(/\D/g, "");
    if (input.value.length > 3) input.value = input.value.slice(0, 3);
    const val = parseInt(input.value, 10);
    if (input.value && (val < 1 || val > 999)) input.classList.add("input-error");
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
      '<button class="btn btn-outline btn-primary w-full" data-lcn-action="free">' + t("Use first free LCN") + ": " + free + "</button>" +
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
      others.sort((a, b) => a.lcn - b.lcn);
      const occupied = {};
      others.forEach((s) => { occupied[s.lcn] = true; });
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
      const free = findFirstFreeLcn(used, ctx.val);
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
    if (val > 999) { val = 999; input.value = "999"; }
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
          const freeNow = findFirstFreeLcn(usedNow.concat([val]), val);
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
        const free = findFirstFreeLcn(used.concat([val]), val);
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
    const tsId = parseInt(tsidInp ? tsidInp.value : "", 10) || 0;
    const onId = parseInt(onidInp ? onidInp.value : "", 10) || 0;
    const source = ((srcInp ? srcInp.value : "") || "").trim();

    // Clear stale invalid-state markers before re-validating.
    [lcnInp, nameInp, sidInp].forEach((el) => el && el.classList.remove("input-error"));

    const errors = [];
    if (lcn < 1 || lcn > 999) { lcnInp.classList.add("input-error"); errors.push("LCN"); }
    if (!name)                { nameInp.classList.add("input-error"); errors.push(t("Program name")); }
    if (sid < 1 || sid > 65535) { sidInp.classList.add("input-error"); errors.push("SID"); }
    if (errors.length) {
      if (typeof window.showToast === "function") {
        window.showToast(t("Missing or invalid") + ": " + errors.join(", "),
          { variant: "warning", duration: 4000 });
      }
      return;
    }

    // LCN must be unique across the whole channel list (internal + external).
    const usedLcns = getAllLcns(null);
    if (usedLcns.indexOf(lcn) !== -1) {
      lcnInp.classList.add("input-error");
      if (typeof window.showToast === "function") {
        window.showToast(t("LCN") + " " + lcn + " " + t("is already in use."),
          { variant: "warning", duration: 4000 });
      }
      return;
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

  // === LCN render ==================================================
  // Source IP per entry: external entries carry the IP directly on .source
  // (came from the Add fieldset). Internal entries read from their SPTS row
  // or the modulator they're bound to. Feeds the Details-modal Output field.
  function lcnSourceIpForEntry(entry) {
    if (entry.kind === "ext") return entry.svc.source || "";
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
    set("ov-lcn-details-tuner", entry.kind === "int" ? tunerTag(entry.tN) : "—");
    set("ov-lcn-details-output", lcnOutputDisplay(entry));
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
      searchId: "ov-lcn-search", modalId: "ov-lcn-filter-modal", activeCount: lcnActiveFilterCount(),
    })) return;
    lcnSyncFilterModal(lcnStatusCounts());
    renderLcnChipRow();
  }

  // Number of active LCN-tab filters (the search input counts as one too)
  // — drives the Filter button's count badge and the empty-state check.
  function lcnActiveFilterCount() {
    let n = 0;
    if (lcnNameSearch) n++;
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
    let dup = 0, missing = 0, external = 0, unassigned = 0;
    all.forEach((x) => {
      const hasLcn = (+x.svc.lcn || 0) > 0;
      if (hasLcn && dupLcns.has(+x.svc.lcn)) dup++;
      if (!hasLcn) missing++;
      if (x.kind === "ext") external++;
      if (isEntryUnassigned(x)) unassigned++;
    });
    return { dup, missing, external, unassigned };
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

    const setCount = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
    setCount("ov-lcn-fm-dup-count", counts.dup);
    setCount("ov-lcn-fm-external-count", counts.external);
    setCount("ov-lcn-fm-unassigned-count", counts.unassigned);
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
    if (lcnTypeFilter !== "all") chips += chip(t(lcnTypeFilter), "type");
    if (lcnCryptFilter !== "all") chips += chip(t(lcnCryptFilter), "crypt");
    if (lcnLcnFilter === "with") chips += chip(t("With LCN"), "lf");
    else if (lcnLcnFilter === "duplicates") chips += chip(t("Duplicates"), "lf");
    else if (lcnLcnFilter === "without") chips += chip(t("Without LCN"), "lf");
    else if (lcnLcnFilter === "external") chips += chip(t("External"), "lf");
    else if (lcnLcnFilter === "unassigned") chips += chip(t("Unassigned"), "lf");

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
    } else if (kind === "type") lcnTypeFilter = "all";
    else if (kind === "crypt") lcnCryptFilter = "all";
    else if (kind === "lf") lcnLcnFilter = "all";
    saveLcnView();
    renderLcn();
  };

  // "Reset all" (chip row) — clears search + every LCN-tab filter.
  window.lcnResetFilters = function () {
    lcnNameSearch = ""; lcnTypeFilter = "all"; lcnCryptFilter = "all";
    lcnLcnFilter = "all";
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
        <th class="th-sort hidden min-[48rem]:table-cell" onclick="lcnSortBy('type')">
          <span class="inline-flex items-center gap-1">${t("Type")}${window.sortIndicator(lcnSort, "type")}</span>
        </th>
        <th class="hidden min-[48rem]:table-cell"><span class="ico ico-lock-filled" title="${t("Encryption")}" aria-label="${t("Encryption")}"></span></th>
        <th></th>
      </tr>`);
  }

  function renderLcnRow(entry) {
    const svc = entry.svc;
    const rowKey = entry.key;
    const isExt = entry.kind === "ext";
    // Mirrors the `disabled` condition in initLcnSortable() — same rule,
    // just applied per-row for the handle's visual state.
    const dragDisabled = lcnSelection.size > 1;
    const dragHandleLabel = dragDisabled ? t("Disabled during multi-selection") : t("Drag to reorder");
    // Same per-type colour coding as the Programs table (svcTypeMeta, shared
    // via renderSvcNameCell's sub-line). Encryption reuses the Programs
    // table's CAM-aware pip (renderLockIcon) instead of the raw crypt-flag
    // lock icon (svcCryptCell) — shows actual descrambling status, not just
    // the tuner-input scrambled attribute. Degrades to an empty cell for
    // external entries (no crypt/decrypt field on SITE.externalServices).
    const tm = window.svcTypeMeta(svc);
    const typeCell = `<span class="${tm.cls}">${tm.label}</span>`;
    const cryptCell = renderLockIcon(svc, isExt ? undefined : camSlotsOf(hidOf(entry.tN)));
    const headendBadge = MULTI && !isExt
      ? `<span class="badge badge-ghost badge-sm font-mono">HE-${hidOf(entry.tN)}</span>` : "";
    const onblurHandler = isExt
      ? `setLcnFromLcnTableExternal(${svc.uid},this,event)`
      : `setLcnFromLcnTable(${entry.tN},${svc.id},this,event)`;
    // Details opens the read-only info modal (SID/TSID/ONID/Tuner/Output);
    // external entries carry their Remove action inside that modal instead
    // of a dedicated table button (they have no other home in the app).
    const detailsHandler = isExt
      ? `lcnShowDetails('ext',${svc.uid})`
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
    const inactiveAttr = entry.inactive ? ' data-lcn-inactive="1"' : "";
    let rowTint = "";
    if (entry.inactive) rowTint = "text-warning";
    else if (!hasLcn) rowTint = "text-base-content/80";
    // Selection background composes with the state tint (text color) — same
    // bg-primary/10 the Programs-tab grid rows use for isSelected().
    const rowClasses = [rowTint, lcnSelection.has(rowKey) ? "bg-primary/10" : ""].filter(Boolean).join(" ");
    const rowCls = rowClasses ? ` class="${rowClasses}"` : "";
    const monoDim = rowTint ? "font-mono" : "font-mono text-base-content/70";
    // Drag-handle (grip icon) is the SortableJS handle — explicit trigger so
    // tapping the program-name text next to it doesn't start a drag. Sits in
    // the Program-name cell so the visual association "this row I'm dragging"
    // is by the most identifying value (name, not the numeric LCN). Cursor
    // flips to grabbing on :active via CSS.
    return `
      <tr data-lcn-key="${rowKey}"${isExt ? ' data-lcn-ext="1"' : ""}${inactiveAttr}${rowCls}>
        <td>
          <input class="input el-compact w-16 ov-lcn-in" type="text" inputmode="numeric"
                 value="${svc.lcn || ""}"
                 onblur="${onblurHandler}"
                 oninput="validateLcnInput(this)">
        </td>
        <td class="ov-lcn-c-name">
          <div class="flex items-center gap-2">
            <span class="ico ico-grip-vertical ico-16 ov-lcn-handle${dragDisabled ? " text-base-content/20 cursor-not-allowed" : " text-base-content/70 cursor-grab"}"
                  aria-label="${dragHandleLabel}" title="${dragHandleLabel}"></span>
            ${headendBadge}
            <span class="font-medium whitespace-nowrap">${window.escapeHtml(window.svcName(svc))}</span>
          </div>
        </td>
        <td class="hidden min-[48rem]:table-cell">${typeCell}</td>
        <td class="hidden min-[48rem]:table-cell">${cryptCell}</td>
        <td>${detailsBtn}</td>
      </tr>`;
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
    if (lcnTypeFilter !== "all") flat = flat.filter((x) => (x.svc.type || "TV") === lcnTypeFilter);
    if (lcnCryptFilter === "CA") flat = flat.filter((x) => x.svc.crypt === "CA");
    else if (lcnCryptFilter === "FTA") flat = flat.filter((x) => x.svc.crypt !== "CA");
    if (lcnLcnFilter === "with") flat = flat.filter((x) => (+x.svc.lcn || 0) > 0);
    else if (lcnLcnFilter === "without") flat = flat.filter((x) => !((+x.svc.lcn || 0) > 0));
    else if (lcnLcnFilter === "duplicates") flat = flat.filter((x) => dupLcns.has(+x.svc.lcn || 0));
    else if (lcnLcnFilter === "external") flat = flat.filter((x) => x.kind === "ext");
    else if (lcnLcnFilter === "unassigned") flat = flat.filter((x) => isEntryUnassigned(x));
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
    if (!lcnSort.col && Array.isArray(SITE.lcnOrder) && SITE.lcnOrder.length) {
      const keyMap = new Map(flat.map((e) => [e.key, e]));
      const ordered = [];
      const seen = new Set();
      SITE.lcnOrder.forEach((k) => {
        const e = keyMap.get(k);
        if (e && !seen.has(k)) { ordered.push(e); seen.add(k); }
      });
      flat.forEach((e) => { if (!seen.has(e.key)) ordered.push(e); });
      flat = ordered;
    }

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
      const filtersActive = lcnTypeFilter !== "all" || lcnCryptFilter !== "all" ||
        lcnLcnFilter !== "all" || !!lcnNameSearch;
      const msg = filtersActive
        ? t("No programs match")
        : t("No programs selected for output — select programs in the Programs tab first");
      html = window.emptyRow(5, msg);
    } else {
      flat.forEach((it) => { html += renderLcnRow(it); });
    }
    tbody.innerHTML = html;
    markAllLcnDups();
    initLcnSortable();
    syncLcnHeadCheckbox(flat);
  }

  // Tri-state sync for the Options-popover select-all checkbox — same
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
      // Dragging is single-row-only — with 2+ rows selected, "which row
      // actually moves" is ambiguous (drag mutates just the dragged row's
      // LCN, not the whole selection), so turn it off rather than leave that
      // undefined. Re-evaluated every render, i.e. every selection change.
      disabled: lcnSelection.size > 1,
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
            if (+s.lcn > 0) s.lcn = +s.lcn - 1;
          }
        } else {
          // Moved up: entries at new positions [newIndex+1 .. oldIndex]
          // shift +1.
          for (let i = ev.newIndex + 1; i <= ev.oldIndex; i++) {
            const s = visible[i].svc;
            if (+s.lcn > 0) s.lcn = +s.lcn + 1;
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

  // Expose so showSec() can refresh on tab enter without a forward declaration.
  // (Module-scope function declarations hoist, but the showSec branch uses
  // typeof check; making it explicit avoids surprise if the function is later
  // moved into a closure.)

  // === Apply / Discard ==============================================================
  function applyF() {
    // SI/PSI is now an inline tab — the form is always in the DOM, so sync
    // it into CFG before persisting. Safe to call even if the user never
    // visited the sipsi tab (loadSipsiValues populated the form at init from
    // the same CFG values, so the round-trip is a no-op).
    saveSipsiToConfig();
    // No output-field hygiene here in either mode anymore: TS-Processing is
    // selection/assignment-only, so destination IP/Port/Protocol/on-off
    // (SPTS) and modulator destinations (MPTS) are owned and validated
    // exclusively on the Output tab — except the Combined-EIT-multicast
    // destination, which lives here (it isn't a program). Same "empty/invalid
    // destination silently disables" convention as SPTS output (CLAUDE.md §9.15).
    const cm = CFG.sipsi && CFG.sipsi.eit && CFG.sipsi.eit.combinedMulticast;
    if (cm && cm.enabled && (!window.isValidDestIp(cm.destIp) || !window.isValidPort(cm.destPort))) {
      cm.enabled = false;
      loadSipsiValues();
      if (typeof window.showToast === "function") {
        window.showToast(t("Combined EIT multicast needs a valid destination — disabled"), { variant: "warning" });
      }
    }
    const ok = saveConfig();
    // On success reset the change baseline + clear the working selection, so the
    // row-dirty accents clear and Apply/Discard disable on the next render.
    if (ok) { takeSnapshot(); takeSipsiSnapshot(); clearSelection(); clearLcnSelection(); }
    // Re-render so nameOv / sidOv edits made in the detail modal become
    // visible in the service rows (the program name may have changed).
    renderTable();
    renderMpts();
    if (typeof renderLcn === "function") renderLcn();
    if (!ok) return;
    if (typeof window.showToast === "function") {
      window.showToast(t("Processing configuration applied"), { variant: "success" });
    }
    if (typeof window.addLog === "function") window.addLog("info", t("Processing config saved by admin"));
    dirty = false;
    if (actionBar) actionBar.clearDirty();
  }
  // Expose so the Apply button inside the service-detail modal can call the
  // same code path as the sticky action-bar button.
  window.applyF = applyF;

  function resetF() {
    // Discard = restore the load/apply snapshot in place (no reload). Preserves
    // the current filter/tab; clears the working selection and closes the detail
    // dialog. changeCount → 0 afterwards, so the next render's refreshActionBar
    // clears the dirty state (and MIP_DIRTY via clearDirty).
    restoreSnapshot();
    restoreSipsiSnapshot();
    clearSelection();
    clearLcnSelection();
    document.getElementById("tsp-svc-modal")?.close();
    renderTable();
    renderMpts();
    if (typeof renderLcn === "function") renderLcn();
  }

  // === Init =========================================================================
  (function initFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const tuner = parseInt(params.get("tuner"), 10);
    if (tuner >= 1 && tuner <= MipConfig.TUNER_COUNT) currentFilter = tuner;
  })();

  // Append directly to <main> (default container) — a wrapper div would size
  // to the bar's height and break position: sticky on the bar.
  actionBar = window.mountActionBar({
    onDiscard: resetF,
    onApply: applyF,
  });
  actionBar?.el.classList.add("max-w-screen-xl", "mx-auto!");
  if (actionBar) {
    // The MPTS modulator panel is permanently visible from 64rem (no toggle),
    // scroll-top was dropped, and Streams-as-CSV / LCN-as-CSV live in Config › Documentation.
    // Only the dynamic selection segment (LCN selection pill · hint on the LCN
    // tab; empty for MPTS/SPTS) sits before the right-aligned Discard/Apply
    // group; refreshActionBar() fills it.
    const selSeg = document.createElement("div");
    selSeg.id = "tsp-ab-selseg";
    // gap-4 (1rem) between whatever controls the active tab puts here.
    selSeg.className = "flex items-center gap-4 flex-wrap";
    actionBar.el.querySelector(".ms-auto")?.before(selSeg);
    // Second segment for the "MPTS output" button. Sits between selSeg and the
    // Discard/Apply group so, once the bar wraps, it flows onto the same (second)
    // row as Discard/Apply while the selection controls occupy the row above.
    const mptsBtnSeg = document.createElement("div");
    mptsBtnSeg.id = "tsp-ab-mptsbtn";
    mptsBtnSeg.className = "flex items-center gap-2";
    actionBar.el.querySelector(".ms-auto")?.before(mptsBtnSeg);
  }

  // Prev/next step tiles below the action bar (renderStepNav, mip.shell.js) —
  // content depends on which sub-tab is active, so it's rebuilt on every
  // onEnter() below rather than rendered once here.
  const stepnavHost = document.createElement("div");
  actionBar?.el.insertAdjacentElement("afterend", stepnavHost);
  function updateStepNav() {
    stepnavHost.innerHTML = "";
    if (!window.renderStepNav) return;
    if (currentSec === "lcn") {
      window.renderStepNav({
        container: stepnavHost,
        back: { label: "Configure programs", href: "tsprocessing.html?sec=services" },
        forward: [{ label: "Configure Outputs", href: "outputip.html" }],
      });
    } else {
      window.renderStepNav({
        container: stepnavHost,
        back: { label: "Configure tuners", href: "inputrf.html" },
        forward: [
          { label: "Configure LCN", href: "tsprocessing.html?sec=lcn" },
          { label: "Configure Outputs", href: "outputip.html" },
        ],
      });
    }
  }

  // === Sub-section switching ========================================================
  // MPTS toggle and any open MPTS drawer follow currentSec — they're
  // meaningful only on the services tab. The inline MPTS panel lives inside
  // `section[data-sec="services"]` which gets [hidden] on tab switch, so the
  // host disappears with the section; renderMpts() keeps its visibility flag
  // in sync with isInlineMode. The SI/PSI form (NIT card + Advanced-settings
  // modal) now lives on the services tab, so its M-grid refresh runs from
  // renderTable() in auto mode — no per-tab round-trip needed here.
  const { showSec } = window.mountSubSections({
    onEnter(id) {
      currentSec = id;
      // Programs works on one headend; the LCN list spans all of them.
      document.getElementById("he-host").hidden = id === "lcn";
      renderMpts();
      // LCN view derives from cfg.services — refresh on enter to pick up
      // dirty edits made on the services tab during this session.
      if (id === "lcn" && typeof renderLcn === "function") renderLcn();
      // lcnSelection is local to the LCN tab (no cross-tab persistence like
      // TS-Processing's `selection`) — drop it when navigating away.
      else clearLcnSelection();
      // refreshActionBar() gates its TS-Processing segment (pill/unassign/hint/MPTS
      // output/conflicts) on currentSec — re-run it on every section switch so
      // the segment repopulates coming back from sipsi, and clears going in.
      refreshActionBar();
      updateStepNav();
    },
  });

  // Shared configuration tab strip (renderConfigTabs — Input · TS Processing ·
  // Output). TS Processing is a single collapsed entry here (its secAliases
  // cover lcn so a direct ?sec=lcn link isn't rewritten); onChange
  // is effectively a no-op on this page since it's the strip's only tab here.
  const tabsHost = document.querySelector("[data-tabs-host]");
  if (tabsHost && window.renderConfigTabs) {
    window.renderConfigTabs({ container: tabsHost, onChange: showSec, variant: "box" });
  }

  // TS Processing's own sub-nav — Programs / LCN — as a tabs-box bar below the
  // shared strip. SI/PSI is not a sub-tab: its NIT card + EIT/SDT(/Unref)
  // Advanced-settings modal live on the Programs tab. onChange re-uses the same
  // showSec as above, so both bars drive the same data-sec sections. getActive()
  // is the source of truth for the initial currentSec — it resolves
  // ?sec=lcn/services.
  const subtabsHost = document.querySelector("[data-subtabs-host]");
  let subtabsCtl = null;
  if (subtabsHost && window.renderTabs) {
    const subTabs = [
      { id: "services", label: "Programs" },
      { id: "lcn",      label: "LCN" },
    ];
    subtabsCtl = window.renderTabs({ tabs: subTabs, container: subtabsHost, variant: "tabs-box", size: "tabs-lg", onChange: showSec });
  }
  if (subtabsCtl) currentSec = subtabsCtl.getActive();

  window.renderHeadendSelect({ container: document.getElementById("he-host") });
  wireRowPick();
  wireLcnRowPick();
  wireMptsAssignPopover();
  takeSnapshot();
  renderTable();
  // CAM slot hardware state lives in localStorage('mip-cam') and is mutated on
  // the CAM page. Re-sync + re-render when another tab changes it so the crypt
  // column's Descrambling / Not-descrambling status doesn't show stale data —
  // now also on the LCN tab, which shares the same CAM-aware pip (renderLockIcon).
  window.addEventListener("storage", (e) => {
    if (e.key === MipConfig.camKey(HID)) { loadCamSlots(); renderTable(); renderLcn(); }
  });
  // Render SI/PSI once into the static section container. The form lives in
  // the DOM (hidden when sec !== sipsi) so values persist across tab switches
  // until Apply commits them.
  const sipsiBody = document.querySelector("[data-sipsi-body]");
  const nitHost = document.querySelector("[data-nit-host]");
  if (sipsiBody) renderSipsiPanel(nitHost, sipsiBody);
  // Discard-on-close for the Advanced-settings modal — see openSipsiModal/
  // applySipsiModal/cancelSipsiModal above.
  document.getElementById("tsp-advanced-modal")?.addEventListener("close", () => {
    if (!_sipsiModalApplied && _sipsiModalSnapshot !== null) {
      const body = document.querySelector("[data-sipsi-body]");
      if (body) body.innerHTML = _sipsiModalSnapshot;
    }
    _sipsiModalSnapshot = null;
    _sipsiModalApplied = false;
  });
  // Align section visibility with the initial sec (the tabs-lift sub-nav
  // already picked one from ?sec= or its own default above).
  showSec(currentSec);
  // Baseline for SI/PSI dirty-tracking, taken after the form exists and is
  // populated (renderSipsiPanel → loadSipsiValues) and after showSec's onEnter
  // round-trip (saveSipsiToConfig + renderNitModTable) has settled.
  takeSipsiSnapshot();

  // The inline MPTS panel is CSS-shown from 64rem (1024px), but renderMpts() also
  // sets its inline display:none based on isInlineMode() — which isn't re-evaluated
  // on resize. Re-render on crossing 64rem so the panel appears / disappears
  // cleanly. This crossing also flips the "MPTS output" button ↔ hint and the
  // icon→text swap, so refreshActionBar() covers the action bar here too.
  const xlQuery = window.matchMedia("(min-width: 64rem)");
  const onXlChange = () => {
    // Crossing up into inline mode: an open overlay drawer is now redundant.
    if (isInlineMode() && window.getDrawerContext() === "mpts") window.closeDrawer();
    renderMpts();
    refreshActionBar();
  };
  if (typeof xlQuery.addEventListener === "function") xlQuery.addEventListener("change", onXlChange);
  else if (typeof xlQuery.addListener === "function") xlQuery.addListener(onXlChange);

  // Rebuild the action bar on crossing 40rem (two-row ↔ single-row) without a
  // selection change. The 64rem crossing is already handled by onXlChange above.
  const attachBar = (query) => {
    const mq = window.matchMedia(query);
    const cb = () => refreshActionBar();
    if (typeof mq.addEventListener === "function") mq.addEventListener("change", cb);
    else if (typeof mq.addListener === "function") mq.addListener(cb);
  };
  attachBar("(min-width: 36rem)");
  attachBar("(min-width: 40rem)");

  // Highlight + scroll to the row from ?svc= (e.g. arriving from the LCN
  // Source link, which passes ?tuner=&svc=). Generic [data-key] attribute
  // selector — matches both SPTS's real <tr data-key> and MPTS's
  // .tsp-mgrid-row div, no class dependency. flashRow gives the standard 3s
  // primary tint (auto-removed), consistent with the app's deep-link cue.
  const _params = new URLSearchParams(window.location.search);
  const _svcId = parseInt(_params.get("svc"), 10);
  if (_svcId && currentFilter >= 1 && currentFilter <= MipConfig.TUNER_COUNT) {
    const _key = "T" + currentFilter + "_" + _svcId;
    const row = document.querySelector('#tsp-grid-wrap [data-key="' + _key + '"]')
      || document.querySelector('#tsp-mgrid-wrap [data-key="' + _key + '"]');
    if (row) {
      window.flashRow?.(row);
      row.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // ?advanced=eit — deep link from Output's Combined-EIT-multicast monitoring
  // row: open the Advanced settings modal, expand the EIT card and scroll it
  // into view. setTimeout mirrors the Output-tab ?highlight= deep link
  // (mip.output.js) — gives the freshly opened <dialog> a paint tick first.
  if (_params.get("advanced") === "eit") {
    setTimeout(() => {
      window.openSipsiModal?.();
      const card = document.getElementById("sipsi-collapse-eit");
      const cb = card?.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = true;
      card?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  }

  // Translate injected i18n.
  if (typeof window.translatePage === "function") window.translatePage();
})();
