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
 *   - lcn       LCN tab, in js/mip.lcn.js (initLcnTab). Its Apply / Discard and
 *               change tracking stay here.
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
  const MPTS = CFG.mpts;

  // All tuner slots of the current headend, for the SI/PSI tuner grids.
  const ALL_TUNERS = [];
  for (let _n = 1; _n <= MipConfig.tunerCount(HID); _n++) {
    const _tc = CFG.tuners[String(_n)];
    ALL_TUNERS.push({ n: _n, enabled: !(!_tc || _tc.inputSignal === "off") });
  }

  // === All devices (LCN tab) ========================================================
  // LCN and the program table span several headends and address tuners by a running id.
  const { runId, hidOf, numOf } = MipConfig;
  const HEADENDS = MipConfig.headends();
  const MULTI = HEADENDS.length > 1;
  const CFGS = {};
  HEADENDS.forEach((h) => {
    CFGS[h] = h === HID ? CFG : MipConfig.buildServicesFromScan(MipConfig.load(h));
  });
  const LCN_TUNERS = HEADENDS.flatMap((h) =>
    (h === HID ? TUNERS : MipConfig.loadTuners(h)).map((tn) => ({ n: runId(h, tn.n) })));
  const lcnCfg = (id) => CFGS[hidOf(id)];
  const lcnSvcs = (id) => lcnCfg(id).services[numOf(id)] || [];
  const lcnService = (id, sid) => lcnSvcs(id).find((s) => s.id === +sid);
  const modeOf = (id) => lcnCfg(id).output.tstype;
  const tunerTag = window.tunerTag;
  // The program table lists every headend of the current output type.
  const LIST_HES = HEADENDS.filter((h) => CFGS[h].output.tstype === TSTYPE);
  // Program rows by tuner id; the arrays are the headends' own service lists.
  const SVC = {};
  LIST_HES.forEach((h) => {
    for (const tk in CFGS[h].services) SVC[runId(h, +tk)] = CFGS[h].services[tk];
  });
  const ownId = (n) => runId(HID, n);   // tuner n of HID
  const tunerOn = (id) => {
    const tc = CFGS[hidOf(id)].tuners[String(numOf(id))];
    return !!tc && tc.inputSignal !== "off";
  };

  // Apply: the current headend, other headends with changes, site data.
  function saveConfig() {
    const others = HEADENDS.filter((h) => h !== HID && headendChanged(h));
    return MipConfig.save(CFG) && others.every((h) => MipConfig.save(CFGS[h])) &&
      MipConfig.saveSite({ ...SITE, lcnRemoved: prunedRemoved(SITE.lcnRemoved), lcnKept: keptForSave() });
  }

  // CI hardware per headend, read once; the storage listener below drops it.
  let camSlots = {};
  function camSlotsOf(h) {
    if (!camSlots[h]) {
      camSlots[h] = MipConfig.loadCam(h).slots;
    }
    return camSlots[h];
  }

  // `slots` = CI hardware of the service's headend (default: the current one).
  function isDescrambling(svc, slots = camSlotsOf(HID)) {
    if (svc.crypt !== "CA" || !svc.decrypt) return false;
    const slot = slots[String(svc.decrypt)];
    return slot && slot.status === "active";
  }


  // === State =========================================================================
  let currentFilter = 0;   // tuner number, 0 = all
  let heFilter = 0;        // MPTS table: headend, 0 = all
  let svcSort = { col: null, dir: null };
  let nameSearch = "";
  let rowFilter = "all"; // SPTS selection filter: 'all' | 'active' (selected) | 'inactive' (not selected)
  let typeFilter = "all"; // 'all' | 'TV' | 'Radio' | 'Data'
  let cryptFilter = "all"; // 'all' | 'FTA' | 'CA'
  let camFilter = "all"; // 'all' | 'any' (assigned to some CI) | 'none' (assigned to no CI) | CI slot number
  let outputFilter = "all"; // 'all' | 'unassigned' | modulator id (MPTS mode only)

  // Active sub-section (mirrors ?sec=). Initialised from URL in init().
  let currentSec = "services";

  // Programs whose detail row is open (selKey).
  const openRows = new Set();

  // === Helpers (shared with shell) ===================================================
  function getService(t, sid) {
    return SVC[t] && SVC[t].find((s) => s.id === +sid);
  }

  // Program count and bitrate per modulator of one headend.
  function mptsLoad(h) {
    const cnt = {}, br = {};
    for (let n = 1; n <= MipConfig.tunerCount(h); n++) {
      (CFGS[h].services[n] || []).forEach((s) => {
        if (!s.mpts) return;
        cnt[s.mpts] = (cnt[s.mpts] || 0) + 1;
        if (s.select) br[s.mpts] = (br[s.mpts] || 0) + (s.br || 0);
      });
    }
    CFGS[h].mpts.forEach((m) => {
      const whole = window.transmodBitrate(CFGS[h], m.id);
      if (whole !== null) br[m.id] = whole;
    });
    return { cnt, br };
  }

  // Dirty state is derived from the baseline (see servicesChanged /
  // lcnChanged). mark() just re-evaluates the two table-card feet —
  // refreshActionBar() drives their dirty cue. Kept as mark() so the many
  // existing mutation call sites keep working.
  function mark() { refreshActionBar(); }

  // === Filter-bar handlers ===========================================================
  // Type / crypt / output selects route here; each sets its session state and
  // re-renders. The SPTS selection-state select maps onto rowFilter
  // ('all' | 'active' | 'inactive'): active = selected for TS output.
  window.filterType = function (v) { typeFilter = v || "all"; renderTable(); };
  window.filterCrypt = function (v) { cryptFilter = v || "all"; renderTable(); };
  window.filterCam = function (v) { camFilter = v || "all"; renderTable(); };
  window.filterOutput = function (v) { outputFilter = v || "all"; renderTable(); };
  window.filterSelection = function (v) {
    rowFilter = (v === "active" || v === "inactive") ? v : "all";
    renderTable();
  };

  window.sortSvc = function (col) {
    svcSort = window.cycleSort(svcSort, col);
    renderTable();
  };

  // Typing redraws once it pauses: a full redraw takes long with many programs.
  let searchTimer = null;
  let searchText = "";   // as typed, for the box in the table head
  window.setNameSearch = function (v) {
    searchText = v || "";
    nameSearch = searchText.toLowerCase();
    // Soft warning fill on the search box while it holds a query.
    const box = document.getElementById("tsp-ab-search");
    const label = box && box.closest(".input");
    if (label) label.classList.toggle("tsp-search-active", !!nameSearch);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderTable, 150);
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
    const slots = MipConfig.ciSlots(hidOf(tN));
    const frozen = isFrozenTuner(tN);   // Transmodulator passes the program unchanged
    const hint = frozen ? ' title="' + lockHint(tN) + '"'
      : !slots ? ' title="' + t("No CI slots") + '"'
      : (TSTYPE === "mpts" && !assignable) ? ' title="' + t("Assign modulator first") + '"' : "";
    let opts = '<option value="0"' + (!svc.decrypt ? " selected" : "") + ">—</option>";
    for (let ci = 1; ci <= slots; ci++) {
      opts += '<option value="' + ci + '"' + (svc.decrypt === ci ? " selected" : "") + ">CI " + ci + "</option>";
    }
    return '<select class="select select-sm"' + (assignable && slots && !frozen ? "" : " disabled") + hint +
      ' onchange="setCam(' + tN + "," + svc.id + ',this.value)">' + opts + "</select>";
  }

  // MPTS assignment: per row with the M button and its popover, in bulk from
  // the modulator panel (onMuxClick, selection-based).

  // Per-modulator color coding: color cycles lime/cyan/indigo/fuchsia within
  // each group of 4 (M1..M4, M5..M8, …), lightness step (200/400/600/800)
  // marks the group itself, so M1..M16 are visually distinguishable at a
  // glance across the M button, the popover, the panel tiles and the SI/PSI NIT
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
  // Why a row of a tuner in Include all / Transmodulator mode cannot be picked or
  // reassigned: tooltip on the locked cells, toast on click (touch has no hover).
  const lockHint = (tN) => t("Processing mode") + ": " +
    t(tunerModeOf(hidOf(tN), numOf(tN)) === "transmod" ? "Transmodulator" : "Include all");

  function mgridMptsCell(tN, svc) {
    if (isRoutedTuner(tN)) {
      // The wrapper takes hover and click: a disabled button gets neither.
      return '<span class="block cursor-not-allowed" data-locked="' + tN + '" title="' + lockHint(tN) + '">' +
        '<button type="button" class="btn btn-sm w-full border-none tsp-mpts-swatch opacity-50" data-mpts="' + svc.mpts +
        '" disabled>M' + svc.mpts + "</button></span>";
    }
    const label = svc.mpts ? "M" + svc.mpts : "—";
    const cls = svc.mpts ? "btn btn-sm w-full border-none tsp-mpts-swatch tsp-mpts-pressed"
      : "btn btn-sm btn-dash w-full";
    const sty = svc.mpts ? ' data-mpts="' + svc.mpts + '"' : "";
    return '<button type="button" class="' + cls + '"' + sty + ' data-mpts-trig data-tn="' + tN +
      '" data-sid="' + svc.id + '" popovertarget="tsp-mpts-assign-pop" title="' + t("Assign to modulator") + '" ' +
      'aria-haspopup="menu" aria-expanded="false">' + label + "</button>";
  }

  // === MPTS assign popover (per-row, opened from the M-cell button) ================
  // Singleton <div popover="auto">, created once and appended to <body> so it
  // survives every tbody re-render and renders in the top layer (escapes
  // the table wrapper's overflow-x clip). CSS anchor positioning (position-anchor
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
    // Remux mode: every M other than this row's own tuner is dimmed and flat —
    // still clickable so pickMptsAssign can explain via the Cross Multiplex
    // modal instead of a dead button.
    const locked = !crossMultiplexFor(hidOf(tN));
    let grid = '<div class="grid grid-cols-4 gap-2 w-46">' +
      '<button type="button" class="btn btn-sm btn-outline btn-dash btn-secondary col-span-4' +
      '" aria-pressed="' + !current + '" onclick="pickMptsAssign(0)">' + t("No assignment") + "</button>";
    for (let m = 1; m <= MipConfig.mptsCount(hidOf(tN)); m++) {
      const active = m === current;
      const dimmed = locked && !active && m !== numOf(tN);
      const cls = "btn btn-sm border-none transition-opacity tsp-mpts-swatch" +
        (active ? " tsp-mpts-pressed tsp-mpts-remove outline-2 outline-offset-2 outline-base-content"
          : dimmed ? " shadow-none opacity-30" : " tsp-mpts-raised");
      const title = active ? t("Click to remove from") + " M" + m : "M" + m;
      grid += '<button type="button" class="' + cls + '" data-mpts="' + m + '" aria-pressed="' + active +
        '" title="' + title + '" onclick="pickMptsAssign(' + m + ')">M' + m + "</button>";
    }
    grid += '<button type="button" class="btn btn-sm btn-ghost col-span-4" popovertarget="' + pop.id +
      '" popovertargetaction="hide">' + t("Cancel") + "</button></div>";
    pop.innerHTML = grid;
    return pop;
  }

  // One-time delegated wiring on document — survives tbody re-renders. Click
  // capture-phase so it runs before the popovertarget default action
  // (content/anchor must be set before the popover shows). Open/close/switch-row and outside-click/Escape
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
    if (next && next !== numOf(tN) && !crossMultiplexFor(hidOf(tN))) {
      document.getElementById("tsp-mpts-assign-pop")?.hidePopover();
      showCrossMultiplexModal(numOf(tN));
      return;
    }
    window.setMpts(tN, sid, next);
    // setMpts() re-renders the grid, which recreates every M-cell trigger
    // button — the old node (holding anchor-name, see setMptsAnchor/S33) is
    // now detached, so position-anchor can't resolve during the ~200ms
    // close-fade and the popover jumps to the viewport origin. Re-anchor to
    // this row's fresh node before closing.
    const fresh = [...document.querySelectorAll('[data-mpts-trig][data-tn="' + tN + '"][data-sid="' + sid + '"]')]
      .find((el) => el.offsetParent);
    if (fresh) { currentMptsTrig = fresh; setMptsAnchor(fresh); }
    document.getElementById("tsp-mpts-assign-pop")?.hidePopover();
  };

  // Edit button — opens the service-detail modal. Shared by table + grid.
  // Grid (SPTS) uses btn-sm, table (MPTS) stays btn-xs.
  function editControlHtml(tN, svc, size = "btn-xs") {
    return `<button type="button" class="btn btn-ghost ${size} btn-square"
        title="${t("Edit")}" aria-label="${t("Edit")}"
        onclick="openServiceDetail(${tN},${svc.id})">
        <span class="ico ico-muted ico-edit ico-16"></span></button>`;
  }

  // Row filters: selection (SPTS), service type, encryption, MPTS output (MPTS
  // mode only) and name search. getSvc maps a list item to its service object.
  function applyRowFilters(arr, getSvc) {
    // SPTS selection filter: routing-only now (destination validity/streaming
    // state lives on the Output tab), so "active" = selected for TS output.
    if (TSTYPE === "spts" && rowFilter !== "all") {
      arr = arr.filter((x) => rowFilter === "active" ? !!getSvc(x).select : !getSvc(x).select);
    }
    if (typeFilter !== "all") arr = arr.filter((x) => (getSvc(x).type || "TV") === typeFilter);
    if (cryptFilter === "CA") arr = arr.filter((x) => getSvc(x).crypt === "CA");
    else if (cryptFilter === "FTA") arr = arr.filter((x) => getSvc(x).crypt !== "CA");
    if (camFilter !== "all") {
      arr = arr.filter((x) => camFilter === "any" ? !!getSvc(x).decrypt
        : camFilter === "none" ? !getSvc(x).decrypt : +getSvc(x).decrypt === +camFilter);
    }
    if (TSTYPE === "mpts" && outputFilter !== "all") {
      if (outputFilter === "unassigned") arr = arr.filter((x) => !getSvc(x).mpts);
      else if (outputFilter === "assigned") arr = arr.filter((x) => !!getSvc(x).mpts);
      else arr = arr.filter((x) => +getSvc(x).mpts === +outputFilter);
    }
    if (nameSearch) arr = arr.filter((x) => svcName(getSvc(x)).toLowerCase().indexOf(nameSearch) !== -1);
    return arr;
  }

  // SPTS: the row checkbox is the real output flag (s.select). Destination and
  // on/off live on the Output tab.
  window.setState = function (tN, sid, on) {
    const s = getService(tN, +sid);
    if (!s) return;
    s.select = on ? 1 : 0;
    renderTable();
  };

  // Clear the program search + every filter (tuner, type, crypt, selection, MPTS
  // output/filter) and re-render.

  // Total program count across every enabled tuner, independent of any
  // Programs-tab filter (Tuner/Type/Crypt/Output/Selection/search) — the
  // "{total}" half of the Filter modal's/chip row's "{visible} of {total}".
  function tspTotalCount() {
    let n = 0;
    Object.keys(SVC).forEach((id) => { if (tunerOn(+id)) n += (SVC[id] || []).length; });
    return n;
  }

  // === Render table ==================================================================
  // === Program table =================================================================
  // One flat table over all headends of the current output type, ordered by
  // headend and tuner. MPTS: the checkbox is the transient selection and the
  // M cell assigns. SPTS: the checkbox is the output flag, name/CAM sort.

  // Filtered rows in table order.
  function progRows() {
    let flat = [];
    Object.keys(SVC).map(Number).sort((a, b) => a - b).forEach((id) => {
      if (heFilter && hidOf(id) !== heFilter) return;
      if (currentFilter && numOf(id) !== currentFilter) return;
      if (!tunerOn(id)) return;
      (SVC[id] || []).forEach((svc) => flat.push({ t: id, svc }));
    });
    flat = applyRowFilters(flat, (x) => x.svc);
    if (TSTYPE === "spts" && svcSort.col === "name") flat.sort(window.compareBy((x) => svcName(x.svc).toLowerCase(), svcSort.dir));
    return flat;
  }

  // Column visibility: below 40rem only checkbox, name and details; Tuner, MPTS,
  // HE, CAM and Edit from 40rem, without the details column; Type and Encrypt
  // from xl (79.5rem, see the breakpoint override in input.css), below that as
  // the second line under the name. What is hidden shows in the detail row.
  const COL_SM = "hidden sm:table-cell";
  const COL_MD = "hidden md:table-cell";
  const COL_XL = "hidden xl:table-cell";
  // Columns of the detail row (only shown below 40rem).
  // (MPTS has no checkbox column.)
  const colCount = () => !window.matchMedia("(min-width: 40rem)").matches ? (TSTYPE === "mpts" ? 2 : 3) : 4;

  // Detail row: one clone of #program-detail-template, placed under its program.
  // MPTS button and CAM select come from the same builders as the table cells.
  function buildDetailRow(tN, svc) {
    const row = document.getElementById("program-detail-template").content.firstElementChild.cloneNode(true);
    const f = (key) => row.querySelector('[data-f="' + key + '"]');
    row.cells[0].colSpan = colCount();
    row.dataset.detail = selKey(tN, svc.id);   // tells patchRows() apart rows that look alike
    if (TSTYPE === "mpts") f("mpts").innerHTML = mgridMptsCell(tN, svc);
    else f("mpts").parentElement.remove();
    f("cam").innerHTML = renderCamSelect(tN, svc);
    f("camstate").innerHTML = renderLockIcon(svc, camSlotsOf(hidOf(tN)));
    if (MULTI) f("he").innerHTML = window.deviceChip(hidOf(tN));
    else f("he").parentElement.remove();
    f("tuner").textContent = numOf(tN);
    f("edit").addEventListener("click", () => window.openServiceDetail(tN, svc.id));
    window.translatePage(row);
    return row;
  }

  function renderMgridRow(tN, svc) {
    const key = "T" + tN + "_" + svc.id;
    const mpts = TSTYPE === "mpts";
    const checked = mpts ? isSelected(tN, svc.id) : !!svc.select;
    const open = openRows.has(key);
    const cls = (mpts && checked ? "bg-primary/10" : "") + (rowDirty(tN, svc.id) ? " tsp-row-dirty" : "");
    // MPTS: no checkbox, a click on the name cell selects (Shift = range), the tint shows it (see
    // wireMgridRowPick). SPTS: the checkbox is the output flag (pending until Apply).
    const boxLabel = t("Include in TS output") + ": " + svcName(svc);
    const name = escapeHtml(svcName(svc));
    const tm = window.svcTypeMeta(svc);
    const crypt = window.svcCryptMeta(svc).label;
    return `<tr class="${cls}" data-key="${key}" data-tn="${tN}" data-sid="${svc.id}"${mpts ? ` aria-selected="${checked}"` : ""}>
      ${mpts ? "" : `<td><input type="checkbox" class="checkbox checkbox-sm checkbox-primary"${checked ? " checked" : ""}
        aria-label="${escapeHtml(boxLabel)}" title="${escapeHtml(boxLabel)}"
        onclick="setState(${tN},${svc.id},this.checked)"></td>`}
      ${MULTI ? `<td class="${COL_SM}">${window.deviceChip(hidOf(tN))}</td>` : ""}
      <td class="${COL_SM}">${numOf(tN)}</td>
      ${mpts ? `<td class="${COL_SM}"><div class="w-10">${mgridMptsCell(tN, svc)}</div></td>` : ""}
      <td class="tsp-c-name text-sm${mpts ? (isRoutedTuner(tN) ? " cursor-not-allowed" : " cursor-pointer") : ""}"${isRoutedTuner(tN) ? ` data-locked="${tN}" title="${lockHint(tN)}"` : ""}><span class="truncate min-w-0"${isRoutedTuner(tN) ? "" : ` title="${name}"`}>${name}</span>
        <div class="xl:hidden text-xs text-base-content/60"><span class="${tm.cls}">${tm.label}</span> · ${crypt}</div></td>
      <td class="${COL_XL} ${tm.cls}">${tm.label}</td>
      <td class="${COL_XL}">${crypt}</td>
      <td class="${COL_SM}"><div class="tsp-c-decrypt">${renderCamSelect(tN, svc)}${renderLockIcon(svc, camSlotsOf(hidOf(tN)))}</div></td>
      <td class="${COL_SM}">${editControlHtml(tN, svc, "btn-sm")}</td>
      <td class="sm:hidden"><button type="button" class="btn btn-ghost btn-sm btn-square" title="${t("Details")}" aria-label="${t("Details")}"
        aria-expanded="${open}" onclick="toggleProgDetails(${tN},${svc.id})">
        <span class="ico ico-chevron-right ico-16 expand-chevron${open ? " rotate-90" : ""}"></span></button></td>
    </tr>`;
  }

  window.toggleProgDetails = function (tN, sid) {
    const key = selKey(tN, sid);
    if (!openRows.delete(key)) openRows.add(key);
    renderTable();
  };

  // Name sorts in SPTS only.
  function sortTh(col, cls, label, extra = "") {
    const wrap = (title) => `<span class="flex items-center gap-2 md:gap-4">${title}${extra}</span>`;
    if (TSTYPE === "mpts") return `<th class="${cls}">${wrap(label)}</th>`;
    return `<th class="th-sort ${cls}" onclick="sortSvc('${col}')">${wrap(`<span class="inline-flex items-center gap-1">${label}${window.sortIndicator(svcSort, col)}</span>`)}</th>`;
  }

  // Program search, part of the name column's head. renderMgrid() patches the head in
  // place, so the input keeps focus and cursor while typing.
  function searchBoxHtml() {
    return `<label class="input input-sm flex-1 min-w-0 max-w-64 font-normal${searchText ? " tsp-search-active" : ""}" onclick="event.stopPropagation()">
        <span class="ico ico-search ico-16 text-base-content/60"></span>
        <input type="text" class="min-w-0" id="tsp-ab-search" placeholder="${t("Search…")}" aria-label="${t("Search program…")}" value="${escapeHtml(searchText)}" oninput="setNameSearch(this.value)">
        <button type="button" class="btn btn-ghost btn-xs btn-square -mr-2" onclick="clearNameSearch()" aria-label="${t("Clear")}" title="${t("Clear")}" tabindex="-1">
          <span class="ico ico-close ico-16 text-base-content/60"></span>
        </button>
      </label>`;
  }

  function renderMgridHead() {
    return `<tr>
      ${TSTYPE === "mpts" ? "" : `<th><span class="sr-only">${t("Include in TS output")}</span></th>`}
      ${MULTI ? `<th class="${COL_SM}">${t("Device")}</th>` : ""}
      <th class="${COL_SM}">${t("Tuner")}</th>
      ${TSTYPE === "mpts" ? `<th class="${COL_SM}">${t("MPTS")}</th>` : ""}
      ${sortTh("name", "", t("Program name"), searchBoxHtml())}
      <th class="${COL_XL}">${t("Type")}</th>
      <th class="${COL_XL}">${t("Encrypt")}</th>
      <th class="${COL_SM}" title="${escapeHtml(t("Descrambling via CI slot"))}">${t("CAM")}</th>
      <th class="${COL_SM}"><span class="sr-only">${t("Edit")}</span></th>
      <th class="sm:hidden"><span class="sr-only">${t("Details")}</span></th>
    </tr>`;
  }

  function renderMgrid() {
    const rows = progRows();
    const total = tspTotalCount();
    const wrap = document.getElementById("tsp-mgrid-wrap");
    if (!total) {
      wrap.innerHTML = '<div class="py-10 text-center text-base-content/70">' + t("No programs — scan tuners in Input first") + "</div>";
    } else {
      // With no match the head stays.
      const body = rows.length ? rows.map((x) => renderMgridRow(x.t, x.svc)).join("")
        : '<tr class="tsp-grid-empty"><td colspan="20" class="py-10 text-center text-base-content/70">' + t("No services match the current filters") + "</td></tr>";
      if (!wrap.querySelector("table")) wrap.innerHTML = '<table class="table table-flat"><thead></thead><tbody></tbody></table>';
      const tpl = document.createElement("template");
      tpl.innerHTML = body;
      const next = [...tpl.content.children].flatMap((row) => openRows.has(row.dataset.key)
        ? [row, buildDetailRow(+row.dataset.tn, getService(+row.dataset.tn, +row.dataset.sid))] : [row]);
      window.patchRows(wrap.querySelector("thead"), renderMgridHead());
      window.patchRows(wrap.querySelector("tbody"), next);
      if (!rows.length) {
        const cell = wrap.querySelector(".tsp-grid-empty td");
        cell.colSpan = [...wrap.querySelector("thead tr").cells].filter((c) => getComputedStyle(c).display !== "none").length;
      }
    }
    tspFilters.counts(rows.length, total);
  }

  // Row above the table: (de)select all visible rows; MPTS adds its two buttons.
  function syncSelBar() {
    const bar = document.getElementById("tsp-selbar");
    if (!bar) return;
    bar.classList.remove("hidden");
    bar.classList.add("flex");
    const mpts = TSTYPE === "mpts";
    document.getElementById("tsp-mpts-actions").classList.toggle("hidden", !mpts);
    // Rows of a tuner in Include all or Transmodulator mode cannot be selected, so they do not count for the checkbox state.
    const rows = progRows().filter((x) => !(mpts && isRoutedTuner(x.t)));
    const picked = rows.filter((x) => mpts ? isSelected(x.t, x.svc.id) : x.svc.select).length;
    const all = document.getElementById("tsp-sel-all");
    all.checked = rows.length > 0 && picked === rows.length;
    all.indeterminate = picked > 0 && picked < rows.length;
    all.disabled = !rows.length;
    // MPTS: transient selection for the assignment. SPTS: the checkbox is the output flag (pending until Apply).
    document.getElementById("tsp-sel-all-label").textContent = t(mpts ? "Select all visible" : "Include all visible in output");
    // MPTS: the badge counts the whole selection (hidden rows included) and clears it on click; SPTS: plain count of the output flags.
    const count = document.getElementById("tsp-sel-count");
    const shown = mpts ? selection.size : picked;
    if (mpts && shown) {
      const lbl = t("Clear selection");
      count.innerHTML = shown + " " + t("selected") + ' <span class="ico ico-close ico-16" aria-hidden="true"></span>';
      count.setAttribute("role", "button");
      count.tabIndex = 0;
      count.title = lbl;
      count.setAttribute("aria-label", shown + " " + t("selected") + " — " + lbl);
      count.onclick = window.clearSelectionUI;
      count.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.clearSelectionUI(); } };
      count.classList.add("cursor-pointer", "gap-1");
    } else {
      count.textContent = shown ? shown + " " + t(mpts ? "selected" : "in output") : "";
      ["role", "title", "aria-label", "tabindex"].forEach((a) => count.removeAttribute(a));
      count.onclick = count.onkeydown = null;
      count.classList.remove("cursor-pointer", "gap-1");
    }
    count.classList.toggle("hidden", !shown);
    document.getElementById("tsp-sel-hint").hidden = !mpts || !!shown;
    document.getElementById("tsp-own-mux").disabled = !picked;
    document.getElementById("tsp-unassign").disabled = !selection.size;
  }

  window.tspSelectAllVisible = function (on) {
    progRows().forEach((x) => {
      if (TSTYPE === "mpts") { if (!isRoutedTuner(x.t)) selection[on ? "add" : "delete"](selKey(x.t, x.svc.id)); }
      else x.svc.select = on ? 1 : 0;
    });
    renderTable();
  };

  // Every selected program onto the modulator with its tuner's number; if all of
  // them are there already, take them off again.
  window.assignOwnMux = function () {
    const picked = progRows().filter((x) => isSelected(x.t, x.svc.id));
    if (!picked.length) return;
    const off = picked.every((x) => +x.svc.mpts === numOf(x.t));
    picked.forEach((x) => {
      x.svc.mpts = off ? 0 : numOf(x.t);
      x.svc.select = off ? unassignedSelect(x.t, x.svc.id) : 1;
    });
    mark();
    renderTable();
  };

  // Network-ID-driven routing mode. Remux mode (Network ID: Auto) restricts
  // every tuner to its own M{n}; Cross Multiplex mode (Network ID: Manual,
  // 1–65535) allows free tuner→modulator routing. Only the saved setting counts
  // for assignments; netIdManualMode() mirrors the unsaved form toggle.
  function netIdManualMode() {
    const cb = document.getElementById("netid-manual");
    return !!(cb && cb.checked);
  }
  function crossMultiplexFor(h) {
    return nitCross(h === HID ? CFG : CFGS[h]);
  }
  function nitCross(cfg) {
    const nit = cfg.sipsi && cfg.sipsi.nit;
    return !!nit && nit.mode === "manual" && +nit.netid >= 1 && +nit.netid <= 65535;
  }

  function renderTable() {
    renderTspFilterBar();
    renderMgrid();
    syncSelBar();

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

  // Filter bar — same pattern as the LCN tab (renderLcnFilterBar): the toolbar is always shown; while the
  // table card is wide enough (container query, BAR_BP) it holds all filter controls, below that the Filter
  // button (badge = active-filter count) right after the search opens the modal. data-qfilter marks the button
  // for removal on the next render (no wrapper element — a display:contents wrapper here hits the
  // flex-wrap/Chromium bug, see the HTML comment). Also keeps the filter modal's controls and the chip row
  // in sync — all three share one active-filter state, refreshed together on every render.
  function renderTspFilterBar() {
    paintModeBar();
    paintModalGrid("tsp-tunerbar", tspTunerChips());
    if (!window.mountFilterButton({
      searchId: "tsp-bar-start", modalId: "tsp-filter-modal", activeCount: tspFilters.count(), textFrom: "sm",
    })) return;
    const searchLabel = document.getElementById("tsp-bar-start");
    // Same thresholds as LCN (the two bars switch together).
    const bp = MULTI ? BAR_BP[66] : BAR_BP[58];
    searchLabel.nextElementSibling?.classList.add(bp.showButton, "btn-sm");
    renderTspToolbarSelects(searchLabel, bp);
    syncTspFilterModal();
    tspFilters.renderChips();
  }

  // Toolbar filters of Programs and LCN (shared with Output, see mip.shell.js).
  const { BAR_BP, barOpt, barHead, renderBarFilters } = window.barFilters;

  function renderTspToolbarSelects(searchLabel, bp) {
    const mpts = TSTYPE === "mpts";
    const defs = [];
    if (MULTI) {
      const shown = tspShownDevice();
      defs.push({ col: "he", name: t("Device"), cls: "w-26", active: heFilter !== 0,
        label: shown ? window.headendTag(shown) : t("Device"),
        grid: '<div class="flex flex-col gap-2 w-72">' + tspDeviceGrid() + "</div>" });
    }
    if (mpts) {
      const out = outputFilter === "all" ? "M" : outputFilter === "unassigned" ? t("Unassigned")
        : outputFilter === "assigned" ? t("Assigned") : "M" + outputFilter;
      defs.push({ col: "out", name: t("MPTS"), cls: "w-40", hideBar: "max-sm:hidden", active: outputFilter !== "all", label: out,
        grid: tspOutputGrid("grid-cols-4 w-44") });
    } else {
      defs.push({ col: "sel", name: t("Selection"), cls: "w-40", hideBar: "max-sm:hidden", handler: "filterSelection", value: rowFilter, active: rowFilter !== "all",
        opts: barOpt("all", t("Selection")) + barOpt("active", t("Selected")) + barOpt("inactive", t("Not selected")) });
    }
    defs.push({ col: "type", name: t("Type"), join: ["TV", "Radio", "Data"], handler: "filterType", value: typeFilter });
    defs.push({ col: "crypt", name: t("Encrypt"), join: ["FTA", "CA"], handler: "filterCrypt", value: cryptFilter });
    if (tspMaxCi()) {
      const cam = camFilter === "all" ? t("CAM") : camFilter === "any" ? t("With CI")
        : camFilter === "none" ? t("Without CI") : "CI " + camFilter;
      defs.push({ col: "cam", name: t("CAM"), cls: "w-26", active: camFilter !== "all", label: cam,
        tip: t("Descrambling via CI slot"), grid: tspCamGrid("grid-cols-3 w-44") });
    }
    renderBarFilters(searchLabel, defs, bp);
  }

  // Programs-tab filters: count (Filter button badge), chip row, clear one, "Reset all".
  const tspFilters = window.filterSet({
    clearFn: "tspClearFilter",
    after: () => renderTable(),
    ids: { row: "tsp-chiprow", list: "tsp-chiplist", count: "tsp-chip-count", modalTotal: "tsp-fm-total" },
    filters: [
      { kind: "search", chip: () => nameSearch && '"' + nameSearch + '"', clear: () => {
        nameSearch = searchText = "";
        const el = document.getElementById("tsp-ab-search");
        if (el) { el.value = ""; el.closest(".input")?.classList.remove("tsp-search-active"); }
      } },
      { kind: "he", chip: () => heFilter && window.headendTag(heFilter), clear: () => { heFilter = 0; } },
      { kind: "tuner", chip: () => currentFilter && t("Tuner") + " " + currentFilter, clear: () => { currentFilter = 0; } },
      { kind: "type", chip: () => typeFilter !== "all" && t(typeFilter), clear: () => { typeFilter = "all"; } },
      { kind: "crypt", chip: () => cryptFilter !== "all" && t(cryptFilter), clear: () => { cryptFilter = "all"; } },
      { kind: "cam", clear: () => { camFilter = "all"; }, chip: () => camFilter !== "all" &&
        (camFilter === "any" ? t("With CI") : camFilter === "none" ? t("Without CI") : "CI " + camFilter) },
      // MPTS: modulator assignment, SPTS: output selection.
      { kind: "fourth", clear: () => { outputFilter = "all"; rowFilter = "all"; }, chip: () => TSTYPE === "mpts"
        ? outputFilter !== "all" && (outputFilter === "unassigned" ? t("Unassigned") : outputFilter === "assigned" ? t("Assigned") : "M" + outputFilter)
        : rowFilter !== "all" && (rowFilter === "active" ? t("Selected") : t("Not selected")) },
    ],
  });
  window.resetTsFilters = tspFilters.reset;

  // Syncs the filter modal's controls (Tuner select, Type/Encryption join
  // buttons, mode-dependent 4th block) to the current filter state. The
  // modal has no Apply/Cancel — it's pure reflection of the same state the
  // filter bar/chip row read, refreshed on every render.
  // Device filter, shared by the toolbar popover and the filter modal. With mixed
  // output types every headend is offered and the buttons name the type (another
  // type means another table, see filterHeadend).
  const tspMixed = () => LIST_HES.length < HEADENDS.length;
  // The device the table is narrowed to, 0 = all.
  const tspShownDevice = () => heFilter || (tspMixed() && LIST_HES.length === 1 ? LIST_HES[0] : 0);
  function tspDeviceGrid() {
    const shown = tspShownDevice();
    // With only one headend of this type, "all" would just be that one.
    const all = tspMixed() && LIST_HES.length === 1
      ? "" : gridBtn("filterHeadend", 0, t("All devices"), shown === 0, "w-full");
    return all + window.deviceButtons(HEADENDS, {
      pressed: shown,
      // A second click on the pressed device shows all again.
      attrs: (h) => `onclick="filterHeadend(${h === shown ? 0 : h})"`,
    });
  }
  // CI slots to offer (largest headend); 0 = no CAM hardware, the CAM filter is hidden.
  const tspMaxCi = () => Math.max(...HEADENDS.map(MipConfig.ciSlots));
  // Number filters as button grids: in the toolbar's popover and in the filter modal.
  const gridBtn = (handler, value, label, on, span = "") =>
    `<button type="button" class="btn btn-sm px-0 ${on ? "btn-info" : ""} ${span}" data-v="${value}" aria-pressed="${on}" onclick="${handler}('${value}')">${label}</button>`;
  // Tuner filter as its own row above the toolbar: a select-look popover button below sm, from sm on chips — first line
  // "Tuner" + "All", below it groups of 8 (equal chip width in each, ~3rem min): side by side if both fit, else one group per row.
  function tspTunerChips() {
    const tuners = heFilter ? MipConfig.tunerCount(heFilter) : Math.max(...HEADENDS.map(MipConfig.tunerCount));
    const chip = (v, label, extra = "") => gridBtn("filterTuner", v, label, currentFilter === v, "flex-1 min-w-0" + extra);
    // A tuner outside Default mode carries an info pip on the top-right corner of its
    // chip and of its modulator tile; the base-100 ring keeps it visible on btn-info.
    const modePip = '<span class="pip pip-info absolute -top-1 -end-1 ring-2 ring-base-100" title="' + t("Tuner mode") + '"></span>';
    const anyRouted = (i) => TSTYPE === "mpts" && (heFilter ? [heFilter] : LIST_HES).some((h) => tunerModeOf(h, i) !== "default");
    const tChip = (i) => anyRouted(i) ? chip(i, "T" + i + modePip, " relative") : chip(i, "T" + i);
    let groups = "";
    for (let from = 1; from <= tuners; from += 8) {
      let g = "";
      for (let i = from; i < from + 8 && i <= tuners; i++) g += tChip(i);
      groups += `<div class="flex gap-1 grow shrink basis-[26rem]">${g}</div>`;
    }
    let pop = gridBtn("filterTuner", 0, t("All tuners"), currentFilter === 0, "col-span-full");
    for (let i = 1; i <= tuners; i++) pop += gridBtn("filterTuner", i, i, currentFilter === i);
    const label = currentFilter ? t("Tuner") + " " + currentFilter : t("Tuner");
    // Row 1: tuner label + "All" (from sm; below, the popover button); row 2: the chips.
    return `<div class="flex items-center gap-1">` +
      `<button type="button" class="select select-sm w-26 sm:hidden${currentFilter ? " select-info" : ""}" popovertarget="tsp-pop-tunerbar"` +
      ` style="anchor-name:--tsp-pop-tunerbar" aria-haspopup="menu" title="${t("Tuner")}">${label}</button>` +
      `<div popover id="tsp-pop-tunerbar" class="dropdown menu shadow-xl bg-base-100 rounded-box p-4" style="position-anchor:--tsp-pop-tunerbar">` +
      `<div class="grid gap-2 grid-cols-4 w-44">${pop}</div></div>` +
      `<span class="hidden sm:inline pe-1 text-sm text-base-content/70">${t("Tuner")}</span>` +
      gridBtn("filterTuner", 0, t("All"), currentFilter === 0, "hidden sm:inline-flex").replace("px-0 ", "") +
      `</div>` +
      `<div class="hidden sm:flex flex-wrap gap-1 mt-2" role="group" aria-label="${t("Tuner")}">${groups}</div>`;
  }
  // Processing mode per tuner, in its own collapse card above the tabs (MPTS only): "T1 | Default | Include all | Transmodulator".
  // Include all = every program goes to the tuner's own modulator, tables are rebuilt.
  // Transmodulator = the whole transport stream (SDT, EIT, PIDs, SSU) goes unchanged to the tuner's own modulator.
  function paintModeBar() {
    const wrap = document.getElementById("tsp-modebar");
    if (!wrap) return;
    wrap.classList.toggle("hidden", TSTYPE !== "mpts");
    if (TSTYPE !== "mpts") return;
    let n = 0, h = "";
    LIST_HES.forEach((he) => {
      if (LIST_HES.length > 1) h += '<h4 class="mt-4 mb-2" title="' + escapeHtml(window.headendLabel(he)) + '">' +
        window.headendTag(he) + " · " + escapeHtml(MipConfig.model(he)) + "</h4>";
      h += '<div class="grid grid-cols-1 @min-[24rem]:grid-cols-2 @min-[48rem]:grid-cols-4 gap-4">';
      for (let k = 1; k <= MipConfig.tunerCount(he); k++) {
        const mode = tunerModeOf(he, k);
        if (mode !== "default") n++;
        h += '<div class="join w-full"><span class="btn btn-sm join-item pointer-events-none bg-transparent shadow-none w-10 shrink-0">T' + k + "</span>" +
          '<select class="select select-sm join-item flex-1 min-w-0" data-v="' + he + "_" + k + '" aria-label="T' + k + '" onchange="setTunerMode(' + he + "," + k + ',this.value)">' +
          '<option value="default"' + (mode === "default" ? " selected" : "") + ">" + t("Default") + "</option>" +
          '<option value="all"' + (mode === "all" ? " selected" : "") + ">" + t("Include all") + "</option>" +
          '<option value="transmod"' + (mode === "transmod" ? " selected" : "") + ">" + t("Transmodulator") + "</option></select></div>";
      }
      h += "</div>";
    });
    // One line per mode (three separate settings), each its own translation key.
    const modeNotes = [
      "Default: assign programs one by one. All settings are available.",
      "Include all: all programs go to the modulator with the tuner's number. Everything except the LCN can be edited.",
      "Transmodulator: the tuner goes 1:1 to that modulator. Programs cannot be edited.",
    ].map((k) => {
      const txt = t(k), c = txt.indexOf(":");   // the mode name before the colon is set in medium weight
      return "<li>" + (c < 0 ? txt : '<span class="font-medium">' + txt.slice(0, c + 1) + "</span>" + txt.slice(c + 1)) + "</li>";
    }).join("");
    paintModalGrid("tsp-modebar-body", '<ul class="text-sm text-base-content/70 mb-4 flex flex-col gap-1">' +
      modeNotes + "</ul>" + h);
    const badge = document.getElementById("tsp-modebar-badge");
    if (badge) { badge.hidden = !n; badge.textContent = n + " " + t("not default"); }
    syncTransparentLocks();
  }

  window.syncTransparentLocks = syncTransparentLocks;
  window.setTunerMode = function (he, n, mode) {
    const tu = CFGS[he]?.tuners[String(n)];
    if (!tu || (tu.mode || "default") === mode) return;
    tu.mode = mode;
    const on = mode !== "default";
    let dropped = 0;
    if (on) {
      for (const tk in CFGS[he].services) (CFGS[he].services[tk] || []).forEach((s) => {
        if (+tk === n) {
          if (+s.mpts !== n) { if (s.mpts) dropped++; s.mpts = n; s.select = 1; }
        } else if (+s.mpts === n) {
          s.mpts = 0; s.select = unassignedSelect(runId(he, +tk), s.id); dropped++;
        }
      });
      // The tuner's rows can no longer be selected.
      [...selection].forEach((k) => { if (isRoutedTuner(+k.slice(1, k.indexOf("_")))) selection.delete(k); });
    }
    if (typeof window.showToast === "function") {
      if (dropped) window.showToast(dropped + " " + t("assignments removed"), { variant: "info" });
      else if (!on) window.showToast(t("The tables of this tuner are rebuilt from now on"), { variant: "info" });
    }
    mark();
    renderTable();
  };

  // Greys out what a Transmodulator tuner passes through unchanged in the Advanced-settings modal (SDT / EIT PID per tuner,
  // unreferenced PIDs of its rows) and shows a note on top.
  function syncTransparentLocks() {
    const body = document.querySelector("[data-sipsi-body]");
    if (!body) return;
    const tr = (n) => CFG.tuners[String(n)]?.mode === "transmod" && TSTYPE === "mpts";
    const lock = (el, on) => {
      if (on) { if (!el.disabled) { el.disabled = true; el.dataset.transpLock = ""; } }
      else if ("transpLock" in el.dataset) { el.disabled = false; delete el.dataset.transpLock; }
    };
    ALL_TUNERS.forEach((x) => ["eit-pid-", "sdt-pid-"].forEach((p) => { const el = document.getElementById(p + x.n); if (el) lock(el, tr(x.n)); }));
    document.querySelectorAll("#unref-tbody tr[data-unref]").forEach((row) => {
      const on = tr(row.querySelector("select")?.value);
      row.classList.toggle("opacity-50", on);
      // The tuner select stays editable, so a row can be moved off a transparent tuner again.
      const tunerSel = row.querySelector("select");
      row.querySelectorAll("input,select").forEach((el) => { if (el !== tunerSel) lock(el, on); });
    });
    const names = ALL_TUNERS.filter((x) => tr(x.n)).map((x) => "T" + x.n);
    let note = document.getElementById("tsp-transp-note");
    if (names.length && !note) {
      note = document.createElement("p");
      note.id = "tsp-transp-note";
      note.className = "text-sm text-base-content/70 mb-4";
      body.prepend(note);
    }
    if (note) {
      note.hidden = !names.length;
      note.textContent = names.join(", ") + ": " + t("Tuners in Transmodulator mode pass SDT, EIT and PIDs through unchanged, these settings do not apply to them.");
    }
  }

  function tspCamGrid(cols) {
    const btn = (v, label, span) => gridBtn("filterCam", v, label, String(camFilter) === String(v), span);
    let h = btn("all", t("All"), "col-span-full") + btn("any", t("With CI"), "col-span-full") +
      btn("none", t("Without CI"), "col-span-full");
    for (let i = 1; i <= tspMaxCi(); i++) h += btn(i, "CI " + i);
    return `<div class="grid gap-2 ${cols}">${h}</div>`;
  }
  // Modulators keep their colour, as in the assign popover.
  function tspOutputGrid(cols) {
    const mc = heFilter ? MipConfig.mptsCount(heFilter) : Math.max(...HEADENDS.map(MipConfig.mptsCount));
    const is = (v) => String(outputFilter) === String(v);
    let h = gridBtn("filterOutput", "all", t("All outputs"), is("all"), "col-span-full") +
      gridBtn("filterOutput", "unassigned", t("Unassigned"), is("unassigned"), "col-span-full") +
      gridBtn("filterOutput", "assigned", t("Assigned"), is("assigned"), "col-span-full");
    for (let m = 1; m <= mc; m++) {
      h += `<button type="button" class="btn btn-sm px-0 border-none tsp-mpts-swatch ${is(m) ? "tsp-mpts-pressed outline-2 outline-offset-2 outline-warning" : "tsp-mpts-raised"}"` +
        ` data-mpts="${m}" data-v="${m}" aria-pressed="${is(m)}" onclick="filterOutput('${m}')">M${m}</button>`;
    }
    return `<div class="grid gap-2 ${cols}">${h}</div>`;
  }

  // Redraws a grid in the filter modal; a pick keeps the focus on its button.
  function paintModalGrid(id, html) {
    const host = document.getElementById(id);
    if (!host) return;
    const v = host.contains(document.activeElement) ? document.activeElement.dataset.v : null;
    host.innerHTML = html;
    if (v !== null) host.querySelector(`[data-v="${v}"]`)?.focus({ preventScroll: true });
  }

  function syncTspFilterModal() {
    const heWrap = document.getElementById("tsp-fm-he-wrap");
    if (heWrap) {
      heWrap.classList.toggle("hidden", !MULTI);
      document.getElementById("tsp-fm-he").innerHTML = tspDeviceGrid();
    }

    const camWrap = document.getElementById("tsp-fm-cam-wrap");
    if (camWrap) {
      camWrap.classList.toggle("hidden", tspMaxCi() === 0);
      paintModalGrid("tsp-fm-cam", tspCamGrid("grid-cols-3 w-full"));
    }

    const syncJoin = window.syncFilterJoin;
    syncJoin("tsp-fm-type", "data-tsp-type", typeFilter);
    syncJoin("tsp-fm-crypt", "data-tsp-crypt", cryptFilter);

    // Mode-dependent 4th block: MPTS gets an Output <select> (All/Unassigned/
    // M1…N), SPTS a 3-button Selection join (All/Selected/Not selected).
    const fourthHost = document.getElementById("tsp-fm-fourth");
    if (fourthHost) {
      if (TSTYPE === "mpts") {
        if (!document.getElementById("tsp-fm-output")) {
          fourthHost.innerHTML = `<div><div class="fieldset-legend mb-1">${t("MPTS")}</div><div id="tsp-fm-output"></div></div>`;
        }
        paintModalGrid("tsp-fm-output", tspOutputGrid("grid-cols-8 w-full"));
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


  // === Table interactions ============================================================
  // A headend of the other output type needs the other table: switch the page to
  // it and keep the filter on that headend.
  window.filterHeadend = async function (v) {
    const h = +v || 0;
    if (!h || LIST_HES.includes(h)) {
      heFilter = h;
      renderTable();
      return;
    }
    if (window.MIP_DIRTY && !(await window.confirmDiscard("Discard unsaved changes and switch the device?"))) { syncTspFilterModal(); return; }
    window.MIP_DIRTY = false;
    const url = new URL(window.location.href);
    url.searchParams.set("he", h);
    url.searchParams.set("hefilter", "1");
    ["tuner", "svc"].forEach((k) => url.searchParams.delete(k));
    window.location.href = url.href;
  };

  window.filterTuner = function (n) {
    const next = +n || 0;
    // Remux: a program only fits its own tuner's modulator, so a selection from another tuner is dropped.
    if (next !== currentFilter && !crossMultiplexFor(heFilter || HID)) { clearSelection(); picker.reset(); }
    currentFilter = next;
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
  function clearSelection() { selection.clear(); }
  // The whole selection as {tN, sid}, also rows a filter hides (e.g. picked on tuner 1, filter now on tuner 2).
  function selectedRows() {
    return [...selection].map((k) => { const i = k.indexOf("_"); return { tN: +k.slice(1, i), sid: +k.slice(i + 1) }; });
  }
  const picker = window.rowPicker(selection, () => progRows().filter((x) => !isRoutedTuner(x.t)).map((x) => selKey(x.t, x.svc.id)));

  // Tuner mode (MPTS): "default" = programs are assigned one by one; "all" (Include all) = every program goes to the
  // tuner's own modulator, tables are rebuilt; "transmod" (Transmodulator) = the whole stream goes there unchanged.
  const tunerModeOf = (he, n) => (TSTYPE === "mpts" && CFGS[he]?.tuners[String(n)]?.mode) || "default";
  const isRoutedTuner = (tN) => tunerModeOf(hidOf(tN), numOf(tN)) !== "default";
  const isRoutedMux = (he, m) => tunerModeOf(he, m) !== "default";
  const isFrozenTuner = (tN) => tunerModeOf(hidOf(tN), numOf(tN)) === "transmod";

  // Row pick. Shift-click extends a range over the visible order.
  window.pickRow = function (tN, sid, ev) {
    if (isRoutedTuner(tN)) return;
    picker.pick(selKey(tN, sid), ev);
    renderTable();
    refreshActionBar();
  };

  // One-time delegated row-pick wiring for the MPTS program table: a click on the name cell
  // selects the row (Shift = range); controls inside the row keep their own clicks.
  function wireMgridRowPick() {
    document.addEventListener("click", (e) => {
      if (TSTYPE !== "mpts" || e.target.closest("input,select,button,a,label")) return;
      const locked = e.target.closest("[data-locked]");
      if (locked) {
        window.showToast(lockHint(+locked.dataset.locked), { variant: "info" });
        return;
      }
      if (!e.target.closest("#tsp-mgrid-wrap td.tsp-c-name")) return;
      const row = e.target.closest("tr[data-tn]");
      if (row) window.pickRow(+row.dataset.tn, +row.dataset.sid, e);
    });
  }

  // One-time delegated row-pick wiring for the LCN tab. A click on the program-name cell
  // (.ov-lcn-c-name) selects the row (Shift = range); the LCN input, the SortableJS drag
  // handle and the Details button own their clicks.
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
  // Two scopes, applied and discarded apart: services (program fields + tuner modes)
  // and LCN (numbers of all headends + the site's LCN lists). BASE holds the saved
  // state of both, taken at load and updated per scope on Apply; dirty = live ≠ BASE.
  // Transient selection is not part of it.
  const SVC_FIELDS = ["mpts", "decrypt", "select", "ip", "port", "proto", "nameOv", "sidOv", "pids"];
  const lcnNumKey = (h, tk, sid) => "H" + h + "_T" + tk + "_" + sid;
  let BASE = null;   // { svc: captureSvcFields(), lcn: captureLcn() }

  function captureModes() {
    const o = {};
    HEADENDS.forEach((h) => { for (const k in CFGS[h].tuners) o[h + "_" + k] = CFGS[h].tuners[k].mode || "default"; });
    return o;
  }
  // Services scope of every listed service, raw (absent fields stay absent) so it can be put back.
  function captureSvcFields() {
    const rows = {};
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => {
      rows[selKey(+tk, s.id)] = Object.fromEntries(SVC_FIELDS.filter((f) => s[f] !== undefined).map((f) => [f, s[f]]));
    });
    return JSON.parse(JSON.stringify({ rows, modes: captureModes() }));
  }
  function putSvcFields(st) {
    HEADENDS.forEach((h) => { for (const k in CFGS[h].tuners) CFGS[h].tuners[k].mode = st.modes[h + "_" + k] || "default"; });
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => {
      const o = st.rows[selKey(+tk, s.id)]; if (!o) return;
      SVC_FIELDS.forEach((f) => { if (f in o) s[f] = JSON.parse(JSON.stringify(o[f])); else delete s[f]; });
    });
  }
  // A cleared override equals an absent one.
  const svcValue = (o) => JSON.stringify([o.mpts, o.decrypt, o.select, o.ip, o.port, o.proto,
    o.nameOv || "", o.sidOv || 0, o.pids || null]);
  function svcRowDirty(tN, sid) {
    const base = BASE && BASE.svc.rows[selKey(tN, sid)];
    const s = base && getService(tN, sid);
    return !!s && svcValue(base) !== svcValue(s);
  }

  // LCN scope: the number of every service of every headend, external entries, drag order, pool and kept rows.
  function captureLcn() {
    const nums = {};
    HEADENDS.forEach((h) => {
      for (const tk in CFGS[h].services) {
        (CFGS[h].services[tk] || []).forEach((s) => { nums[lcnNumKey(h, tk, s.id)] = s.lcn || 0; });
      }
    });
    return JSON.parse(JSON.stringify({ nums, ext: SITE.externalServices || [], order: SITE.lcnOrder || [],
      removed: SITE.lcnRemoved, kept: SITE.lcnKept }));
  }
  function putLcn(st) {
    HEADENDS.forEach((h) => {
      for (const tk in CFGS[h].services) {
        (CFGS[h].services[tk] || []).forEach((s) => {
          const key = lcnNumKey(h, tk, s.id);
          if (key in st.nums) s.lcn = st.nums[key];
        });
      }
    });
    const c = JSON.parse(JSON.stringify(st));
    SITE.externalServices = c.ext;
    SITE.lcnOrder = c.order;
    SITE.lcnRemoved = c.removed;
    SITE.lcnKept = c.kept;
  }
  function lcnRowDirty(tN, sid) {
    const key = lcnNumKey(hidOf(tN), numOf(tN), sid);
    const s = BASE && key in BASE.lcn.nums && getService(tN, sid);
    return !!s && BASE.lcn.nums[key] !== (s.lcn || 0);
  }

  function takeSnapshot() { BASE = { svc: captureSvcFields(), lcn: captureLcn() }; }
  const restoreServices = () => putSvcFields(BASE.svc);
  const restoreLcn = () => putLcn(BASE.lcn);
  const rowDirty = (tN, sid) => svcRowDirty(tN, sid) || lcnRowDirty(tN, sid);

  function servicesChanged() {
    if (!BASE) return false;
    const now = captureModes();
    return Object.keys(now).some((k) => now[k] !== (BASE.svc.modes[k] || "default")) ||
      Object.keys(SVC).some((tk) => (SVC[tk] || []).some((s) => svcRowDirty(+tk, s.id)));
  }
  function lcnChanged() {
    if (!BASE) return false;
    const now = captureLcn(), b = BASE.lcn;
    return Object.keys(now.nums).some((k) => k in b.nums && now.nums[k] !== b.nums[k]) ||
      ["ext", "order", "removed", "kept"].some((k) => JSON.stringify(now[k]) !== JSON.stringify(b[k]));
  }
  // A headend other than HID needs saving when one of its services or tuner modes left the baseline.
  function headendChanged(h) {
    const modes = captureModes(), nums = captureLcn().nums, pre = "H" + h + "_";
    return Object.keys(modes).some((k) => k.startsWith(h + "_") && modes[k] !== (BASE.svc.modes[k] || "default")) ||
      Object.keys(nums).some((k) => k.startsWith(pre) && k in BASE.lcn.nums && nums[k] !== BASE.lcn.nums[k]) ||
      Object.keys(SVC).some((tk) => hidOf(+tk) === h && (SVC[tk] || []).some((s) => svcRowDirty(+tk, s.id)));
  }

  // Dirty pip on each sub-tab label (Programs / LCN): the two tabs are applied
  // apart, so the pip shows which one holds the pending edit. renderTabs()
  // rebuilds the tab strip on every switch, so this re-applies the pips — call it
  // after any refreshActionBar() run (mutations + section switches already do).
  function syncSubtabDirtyPips() {
    const host = document.querySelector("[data-subtabs-host]");
    if (!host) return;
    // In SPTS, SI/PSI edits belong to the Programs tab's pip; in MPTS the network card has its own cue.
    const dirtyFor = { services: servicesDirty(), lcn: lcnChanged() };
    host.querySelectorAll("a[data-sec]").forEach((a) => {
      const want = !!dirtyFor[a.dataset.sec];
      let pip = a.querySelector(".tsp-subtab-dirty-pip");
      if (want && !pip) {
        pip = document.createElement("span");
        pip.className = "pip pip-warning tsp-subtab-dirty-pip absolute top-0 end-0 translate-x-1/2 -translate-y-1/2";
        pip.title = t("Unsaved changes in this section");
        a.appendChild(pip);
      } else if (!want && pip) {
        pip.remove();
      }
    });
  }

  // Dirty cue on the two table-card feet (Programs incl. SI/PSI · LCN), the sub-tab pips and the leave guard.
  // Discard/Apply stay clickable regardless — no disabled-gating, same as Input/Output.
  const servicesDirty = () => servicesChanged() || (!ownSipsiApply() && sipsiDirty());

  function refreshActionBar() {
    const dirtyServices = servicesDirty();
    const dirtySipsi = sipsiDirty();
    document.getElementById("tsp-foot-net")?.classList.toggle("is-dirty", dirtySipsi);
    const dirtyLcn = lcnChanged();
    document.getElementById("tsp-foot-services")?.classList.toggle("is-dirty", dirtyServices);
    document.getElementById("tsp-foot-mode")?.classList.toggle("is-dirty", dirtyServices);
    document.getElementById("tsp-foot-lcn")?.classList.toggle("is-dirty", dirtyLcn);
    window.MIP_DIRTY = dirtyServices || dirtyLcn || dirtySipsi;
    syncSubtabDirtyPips();
  }

  window.clearSelectionUI = function () { clearSelection(); renderTable(); };
  window.unassignSelection = async function () {   // MPTS only
    // More than one assigned program: ask first, the assignments are lost until set again.
    const assigned = selectedRows().filter((r) => getService(r.tN, r.sid)?.mpts).length;
    if (assigned > 1 && !(await window.confirmDialog({
      title: t("Remove assignments?"),
      message: t("{n} programs will be removed from their modulators.").replace("{n}", assigned),
      confirmText: t("Unassign"),
      variant: "error",
    }))) return;
    let touched = false;
    selectedRows().forEach((r) => {
      const s = getService(r.tN, r.sid);
      if (s && s.mpts) { s.mpts = 0; s.select = unassignedSelect(r.tN, r.sid); touched = true; }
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

  // `select` of an unassigned program: 0, but a program that was saved unassigned keeps its saved value
  // (left over from SPTS mode), so assign + undo is not a change.
  function unassignedSelect(t, sid) {
    const base = BASE?.svc.rows[selKey(t, sid)] || {};
    return base.mpts ? 0 : base.select || 0;
  }

  window.setMpts = function (t, sid, v) {
    const s = getService(t, +sid);
    if (!s) return;
    if (isRoutedTuner(t)) return;
    const next = +v || 0;
    // Nothing to change. Without this, "No assignment" on an unassigned program would clear a
    // `select` left over from SPTS mode and show as a pending change.
    if (next === (+s.mpts || 0)) return;
    s.mpts = next;
    // MPTS assignment drives selection: assign → select=1, unassign → select=0
    // (and stop the output stream too).
    if (next) s.select = 1;
    else s.select = unassignedSelect(t, +sid);
    renderTable();
    flashSvcRow(t, +sid);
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
    const lib = window.MIP_MOCK.pids;
    return (lib[svc.type] || lib.TV).map((p) => ({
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
      const peers = CFGS[hidOf(+tN)].services;
      for (const tk in peers) (peers[tk] || []).forEach((s) => {
        if (+tk === numOf(+tN) && s.id === +sid) return;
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

  // SID override out of range, or already the output SID of another program on the same modulator.
  function sidOvBad(d) {
    const sid = +d.sidOv;
    if (!sid) return false;
    if (sid < 1 || sid > 65535) return true;
    const mux = TSTYPE === "mpts" ? +getService(d.tN, d.sid)?.mpts || 0 : 0;
    if (!mux) return false;
    const services = CFGS[hidOf(+d.tN)].services;
    return Object.keys(services).some((tk) => (services[tk] || []).some((s) =>
      !(+tk === numOf(+d.tN) && s.id === +d.sid) && +s.mpts === mux && +window.svcSid(s) === sid));
  }

  // Automatic remapping of one program (MPTS): a PID already taken on its modulator gets a free one. Fixed and
  // manually entered PIDs keep their value; earlier programs (tuner, list order) keep theirs. Result: index → new PID.
  function pidRemaps(tN, sid, draft) {
    const out = new Map();
    const svc = getService(tN, +sid);
    const mux = svc && TSTYPE === "mpts" ? +svc.mpts : 0;
    if (!mux || isFrozenTuner(tN)) return out;
    const services = CFGS[hidOf(+tN)].services;
    const list = Object.keys(services).sort((a, b) => a - b).flatMap((tk) => (services[tk] || [])
      .filter((s) => +s.mpts === mux).map((s) => (s === svc ? { self: true, pids: draft }
        : { pids: s.pids && s.pids.length ? s.pids : seedPids(s) })));
    const used = new Set();
    list.forEach((e) => e.pids.forEach((p) => {
      if (!p.block && (+p.out > 0 || p.fixed)) used.add(+p.out > 0 ? +p.out : p.pid);
    }));
    let next = 4096;
    list.forEach((e) => e.pids.forEach((p, i) => {
      if (p.block || p.fixed || +p.out > 0) return;
      if (!used.has(p.pid)) { used.add(p.pid); return; }
      while (used.has(next)) next++;
      used.add(next);
      if (e.self) out.set(i, next);
    }));
    return out;
  }

  // Redraw the modal's PID rows from the draft: a blocked PID has no output and cannot be fixed, an automatically
  // remapped one shows its new value, red on out-of-range (32–8190) or a mux collision.
  window.refreshPidConflicts = function () {
    if (!_svcDraft) return;
    const bad = new Set(pidOutConflicts(_svcDraft.tN, _svcDraft.sid, _svcDraft.pids));
    const frozen = isFrozenTuner(_svcDraft.tN);
    const remaps = pidRemaps(_svcDraft.tN, _svcDraft.sid, _svcDraft.pids);
    document.querySelectorAll("#tsp-svc-modal-box [data-pid-out]").forEach((inp, i) => {
      const p = _svcDraft.pids[i];
      inp.disabled = frozen || p.block;
      inp.value = !p.block && p.out > 0 ? p.out : "";
      inp.placeholder = p.block ? "" : remaps.get(i) || p.pid;
      inp.classList.toggle("placeholder:text-info", remaps.has(i));
      inp.title = remaps.has(i) ? t("Remapped automatically") : "";
      inp.closest("tr").querySelector("[data-pid-fixed]").disabled = frozen || p.block;
      const v = +inp.value || 0;
      const rangeBad = v > 0 && (v < 32 || v > 8190);
      inp.classList.toggle("input-error", rangeBad || (v > 0 && bad.has(v)));
    });
    const sidInp = document.querySelector("#tsp-svc-modal-box [data-sid-ov]");
    const sidBad = sidOvBad(_svcDraft);
    sidInp.classList.toggle("input-error", sidBad);
    sidInp.title = sidBad ? t("SID out of range or already used on this modulator") : "";
    document.querySelector("#tsp-svc-modal-box [data-pid-remap-note]")?.classList.toggle("hidden", !remaps.size);
  };

  // Draft field writers — edit only the draft, never the model (Cancel discards).
  window.svcDraftSet = function (k, v) {
    if (_svcDraft) _svcDraft[k] = v;
    window.refreshPidConflicts();
  };
  window.svcDraftPid = function (idx, k, v) {
    if (_svcDraft && _svcDraft.pids[idx]) _svcDraft.pids[idx][k] = v;
    window.refreshPidConflicts();
  };

  function buildServiceDetailBody(svc) {
    // Editable fields come from the draft (built in openServiceDetail).
    const d = _svcDraft;
    let pidRows = "";
    const canFilter = window.MIP_FEATURES.some((f) => f.id === "pid-filter" && f.active);
    d.pids.forEach((p, idx) => {
      pidRows += `
        <tr>
          <td>${escapeHtml(p.type)}</td>
          <td><div class="join">
              <input class="input input-sm join-item font-mono w-24" type="text" value="${p.pid}" readonly aria-label="${t("PID in")}">
              <input class="input input-sm join-item font-mono w-24" type="text" inputmode="numeric" data-pid-out
                     value="${p.out > 0 ? p.out : ""}" placeholder="${p.pid}" aria-label="${t("PID out")} ${p.pid}"
                     onchange="svcDraftPid(${idx},'out',+this.value||0)">
            </div></td>
          <td class="text-center"><input type="checkbox" data-pid-fixed class="checkbox checkbox-sm checkbox-primary"${p.fixed ? " checked" : ""} onchange="svcDraftPid(${idx},'fixed',this.checked)"></td>
          <td class="text-center"><input type="checkbox" ${p.type === "PMT" ? "disabled " : canFilter ? "" : `disabled title="${t("PID filtering is not licensed")}" `}class="checkbox checkbox-sm checkbox-primary"${p.block ? " checked" : ""} onchange="svcDraftPid(${idx},'block',this.checked)"></td>
        </tr>`;
    });

    return `
      <div class="grid grid-cols-1 gap-6 max-w-[36rem] px-4">
        <!-- Average bitrate (read-only) -->
        <div class="text-sm text-base-content/70">${t("Average bitrate")}
          <span class="font-mono text-base-content">${(+svc.br || 0).toFixed(2)}</span> ${t("Mbps")}</div>
        <!-- Overrides: name | SID side by side from sm -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">${t("Name override")}</legend>
            <input type="text" class="input input-sm w-full" maxlength="30" placeholder="${escapeHtml(svc.name)}"
                   value="${escapeHtml(d.nameOv)}"
                   onchange="svcDraftSet('nameOv',this.value)">
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">${t("SID override")}</legend>
            <div class="join w-full">
              <input type="number" class="input input-sm join-item flex-1 min-w-0"
                     value="${svc.id}" readonly aria-label="${t("SID")}">
              <input type="number" class="input input-sm join-item flex-1 min-w-0" placeholder="${svc.id}" data-sid-ov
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
                  <th>${t("PID in/out")}</th>
                  <th class="text-center">${t("Fixed")}</th>
                  <th class="text-center">${t("Block")}</th>
                </tr>
              </thead>
              <tbody>${pidRows}</tbody>
            </table>
          </div>
          <p class="hidden text-sm text-base-content/70 mt-2" data-pid-remap-note>${t("Blue: remapped automatically, the PID is already used on this modulator.")}</p>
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
        '<button type="button" class="btn btn-sm btn-ghost" onclick="closeServiceDetail()">' + t("Cancel") + "</button>" +
        '<button type="button" class="btn btn-sm btn-primary px-8" onclick="applyServiceDetail()">' +
          t("Apply") + "</button>" +
      "</div>";
    if (isFrozenTuner(tN)) {
      // Name, SID and PID mapping change SDT / PIDs, which a Transmodulator tuner passes unchanged: view only.
      box.querySelectorAll("input,select").forEach((el) => { el.disabled = true; });
      box.querySelector('[onclick="applyServiceDetail()"]')?.remove();
      box.querySelector("h3").insertAdjacentHTML("afterend", '<p class="text-sm text-base-content/70 mb-4">' +
        t("Transmodulator tuner: this program passes unchanged, nothing can be edited here.") + "</p>");
    }
    if (typeof window.translatePage === "function") window.translatePage(box);
    window.refreshPidConflicts();
    dlg.showModal();
  };

  // Apply from inside the modal → validate, then commit the draft to the model as
  // a pending change (the sticky action bar persists). Invalid (SID out of range or taken,
  // PID-out out of range, or a mux PID-out collision) keeps the dialog open.
  window.applyServiceDetail = function () {
    if (!_svcDraft) { document.getElementById("tsp-svc-modal")?.close(); return; }
    const d = _svcDraft;
    const collide = pidOutConflicts(d.tN, d.sid, d.pids).length > 0;
    const rangeBad = d.pids.some((p) => !p.block && +p.out > 0 && (+p.out < 32 || +p.out > 8190));
    if (collide || rangeBad || sidOvBad(d)) {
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
  // Beside the table from 64rem (#mpts-inline-host, 15rem); below that the same
  // content opens in the right drawer from the MPTS button above the table. It
  // holds one block of modulators per headend of the table (no multiplexing
  // across devices): a click assigns the selection, without one it filters.
  function fillMptsPanel(el) {
    el.innerHTML = buildMptsBody(el.id === "mpts-inline-host");
  }
  const drawerPanel = () => document.querySelector("#drawer-right [data-mpts-drawer]");
  const closeModDrawer = () => { if (window.getDrawerContext() === "mpts") window.closeDrawer(); };

  window.openModDrawer = function () {
    window.openDrawer({ title: t("MPTS"), body: '<div class="-mx-4" data-mpts-drawer></div>', context: "mpts" });
    if (window.getDrawerContext() === "mpts") fillMptsPanel(drawerPanel());
  };

  function renderMpts() {
    const host = document.getElementById("mpts-inline-host");
    const show = TSTYPE === "mpts" && currentSec === "services";
    if (host) {
      // The wrapper carries the divider line, so it hides with the panel.
      host.parentElement.style.display = show ? "" : "none";
      if (show) fillMptsPanel(host); else host.innerHTML = "";
    }
    if (window.getDrawerContext() === "mpts") fillMptsPanel(drawerPanel());
  }

  // `titled`: the side panel carries its own title, the drawer has one already.
  function buildMptsBody(titled) {
    const hasSel = selection.size > 0;
    const cap = 100;   // Mbit/s fill reference (renderCapacityBar's max on Output/Overview)

    let h = '<div class="flex flex-col gap-2 px-4 py-3 border-b border-divider">';
    if (titled) h += '<h3 class="font-semibold">' + t("MPTS") + "</h3>";
    h += '<p class="text-sm text-base-content/80">' + (hasSel
      ? t("Click a modulator to assign the selection.")
      : t("Click a modulator to see its programs or to assign the selected ones.")) + "</p>";
    h += "</div>";
    LIST_HES.forEach((he) => {
      const { cnt, br } = mptsLoad(he);
      if (LIST_HES.length > 1) {
        h += '<h4 class="px-4 pt-3" title="' + escapeHtml(window.headendLabel(he)) + '">' +
          window.headendTag(he) + " · " + escapeHtml(MipConfig.model(he)) + "</h4>";
      }
      h += '<div class="tsp-chip-list">';
      CFGS[he].mpts.forEach((m) => {
        const mbit = br[m.id] || 0;
        // Fill vs the cap reference; percentage is NOT capped — an over-full mux
        // must report >100%.
        const pct = Math.round((mbit / cap) * 100);
        const brTitle = mbit.toFixed(1) + " " + t("of") + " " + cap + " Mbit/s — " + pct + "% " + t("full");
        // No selection → aria-current marks the mux the Output filter is on
        // (pressed). With a selection → muxes locked by Remux mode dim; no pressed state.
        const filtering = isMuxFilter(he, m.id);
        const aria = (!hasSel && filtering) ? "true" : "false";
        const transp = isRoutedMux(he, m.id);
        const dim = (hasSel && !muxAssignable(he, m.id)) ? " opacity-40" : "";
        const clickTitle = hasSel
          ? t("Assign selection to") + " M" + m.id
          : (filtering
              ? t("Filtering by") + " M" + m.id + " — " + t("click to clear")
              : t("Filter by") + " M" + m.id);
        const alias = (m.alias || "").trim();
        const count = cnt[m.id] || 0;
        // Mux driven by a tuner mode: named in the tooltip, marked by the corner pip
        const modeHint = transp ? " (" + t("Tuner mode") + ")" : "";
        // Inner span keeps number and unit in one inline box (shared baseline)
        const brHtml = '<span class="tsp-chip-br" title="' + brTitle + '"><span>' + mbit.toFixed(1) +
          ' <span class="text-xs">' + t("Mbps") + "</span></span></span>";
        // With an alias: two lines (alias on top, count and bitrate below)
        const cells = alias
          ? '<span class="tsp-chip-lines text-xs"><span class="truncate">' + escapeHtml(alias) + "</span>" +
            '<span class="tsp-chip-meta"><span>' + count + "</span>" + brHtml + "</span></span>"
          : "<span>" + count + '</span><span class="opacity-55">·</span>' + brHtml;
        h += '<button type="button" class="btn btn-sm tsp-chip' + (alias ? " tsp-chip-aliased" : "") + (transp ? " relative" : "") + dim +
          '" aria-current="' + aria + '" data-mpts="' + m.id + '" title="' + (alias ? escapeHtml(alias) + " — " : "") + clickTitle + modeHint +
          '" onclick="onMuxClick(' + m.id + ", " + he + ')">' +
          // First child: the last span keeps its right-hand padding rule
          (transp ? '<span class="pip pip-info absolute -top-1 -end-1 ring-2 ring-base-100"></span>' : "") +
          '<span class="tsp-chip-id">M' + m.id + "</span>" + cells +
          "</button>";
      });
      h += "</div>";
    });
    return h;
  }

  const isMuxFilter = (he, muxId) => +outputFilter === muxId && (!MULTI || heFilter === he);

  // Whether clicking mux M{id} of headend `he` would highlight it as the assignment
  // target: only devices with a selected program; in Cross Multiplex mode every mux,
  // under the 1:1 lock only the mux of the single selected tuner (the click still
  // assigns each service to its own tuner's mux — tolerant, not blocking).
  function muxAssignable(he, muxId) {
    if (isRoutedMux(he, muxId)) return false;
    const selTuners = new Set(selectedRows().filter((r) => hidOf(r.tN) === he).map((r) => numOf(r.tN)));
    if (!selTuners.size) return false;
    return crossMultiplexFor(he) || (selTuners.size === 1 && [...selTuners][0] === muxId);
  }

  // Panel mux click: no selection → toggle the Output filter to this mux (the
  // panel becomes a filter navigator; renderTable re-renders the filter select in
  // sync); with a selection → assign it to this mux and clear it. In Remux
  // mode a click that doesn't match every selected service's own tuner is
  // refused outright (no partial/silent reroute) — the Cross Multiplex modal
  // explains why instead.
  window.onMuxClick = function (muxId, he) {
    if (selection.size === 0) {
      const on = isMuxFilter(he, muxId);
      outputFilter = on ? "all" : String(muxId);
      if (MULTI) heFilter = on ? 0 : he;
      closeModDrawer();
      renderTable();
      return;
    }
    if (isRoutedMux(he, muxId)) {
      window.showToast(t("Modulator is taken by its tuner (Include all / Transmodulator)") + " (M" + muxId + ")", { variant: "warning" });
      return;
    }
    const picked = selectedRows();
    const selected = picked.filter((r) => hidOf(r.tN) === he);
    const skipped = picked.length - selected.length;
    if (!crossMultiplexFor(he) && selected.some((r) => numOf(r.tN) !== muxId)) {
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
    if (skipped) window.showToast(t("Modulators only take programs of their device") + " (" + window.headendTag(he) + ")", { variant: "warning" });
    if (!selected.length) return;   // wrong device: keep the selection
    clearSelection();
    closeModDrawer();
    renderTable();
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
      message: netIdManualMode()
        ? t("Cross Multiplex mode is not saved yet. Save the network settings first.")
        : detail + " " + t("Set a manual Network ID (1–65535) in the Transport Streams and Network card to enable Cross Multiplex mode."),
      confirmText: t("OK"),
      infoOnly: true,
    });
  }

  // === SI/PSI panel ==================================================================
  // Cloned from the sipsi-* templates into the [data-sipsi-body] container (Advanced
  // settings modal) and the NIT card. One-shot render at init — form state lives in the DOM until
  // Apply is pressed, at which point saveSipsiToConfig writes it back to
  // CFG.sipsi.

  // Clone one of the SI/PSI templates (tsprocessing.html): markup of the other
  // output type (data-only) is removed, the marker dropped on what stays.
  function sipsiClone(id) {
    const frag = document.getElementById(id).content.cloneNode(true);
    frag.querySelectorAll("[data-only]").forEach((el) => {
      if (el.dataset.only === TSTYPE) el.removeAttribute("data-only"); else el.remove();
    });
    return frag;
  }

  // A card wrapping a checkbox-driven DaisyUI collapse (not the focus variant: that
  // closes the section when focus moves into a field). `.card` and `.collapse` sit on
  // separate elements, collapse needs to own its element's display.
  function collapseSection(title, content, id) {
    const card = sipsiClone("sipsi-section-template").firstElementChild;
    if (id) card.id = "sipsi-collapse-" + id;
    [["title", title], ["content", content]].forEach(([slot, node]) => {
      const el = card.querySelector('[data-slot="' + slot + '"]');
      el.append(node);
      el.removeAttribute("data-slot");
    });
    return card;
  }

  // Valid: the table's own default or 32–8190; the PIDs below 32 belong to other DVB tables (0 = PAT).
  const sipsiFieldOk = (el) => window.numberInRange(el)
    && (!el.dataset.tablePid || +el.value === +el.dataset.tablePid || +el.value >= 32);

  // 16 Tuner+PID joins ("Tuner 1"…"Tuner 16") — shared by the EIT "Custom EIT" grid and the
  // SDT "Custom SDT PID" grid. Same join pattern as nit-mod-grid's M<n> badge
  // + input. Always all 16 physical tuner slots (ALL_TUNERS), independent of
  // enabled/scanned state — idPrefix distinguishes the resulting input ids
  // ("eit-pid-N" / "sdt-pid-N"); defaultPid seeds tuners missing from the map.
  function tunerPidJoinsHtml(idPrefix, pidsMap, defaultPid) {
    let html = "";
    ALL_TUNERS.forEach((tn) => {
      const val = pidsMap?.[String(tn.n)] || defaultPid;
      html +=
        '<div class="join" aria-label="' + t("Tuner") + ' ' + tn.n + '">' +
        '<span class="join-item w-20 flex-none px-1 flex items-center justify-center border border-base-300 bg-base-200 text-base-content text-sm font-semibold whitespace-nowrap">' + t("Tuner") + ' ' + tn.n + "</span>" +
        '<input type="number" id="' + idPrefix + '-pid-' + tn.n + '" class="join-item input input-sm flex-1 min-w-16" value="' + val +
        '" min="' + defaultPid + '" max="8190" data-table-pid="' + defaultPid + '" title="' + defaultPid + ' / 32–8190" onchange="mark()">' +
        "</div>";
    });
    return html;
  }

  // nitEl = the Programs-tab host (above the search bar), MPTS only; bodyEl = the
  // modal body (EIT / SDT, + Unreferenced PIDs in MPTS). Every field stays
  // getElementById-addressed, so collect/loadSipsiValues don't care about the host.
  function renderSipsiPanel(nitEl, bodyEl) {
    const sipsi = CFG.sipsi || {};
    if (nitEl) {
      nitEl.replaceChildren();
      if (TSTYPE === "mpts") {
        const title = document.createElement("h3");
        title.textContent = t("Transport Streams and Network");
        nitEl.append(collapseSection(title, sipsiClone("sipsi-nit-template")));
      }
    }

    // EIT: tuner source and per-tuner PIDs in both modes; MPTS routes the source to a
    // modulator, SPTS sends the combined EIT of all output programs as one multicast.
    const eit = sipsiClone("sipsi-eit-template");
    eit.querySelector("#eit-source").innerHTML = '<option value="default">' + t("Default") + "</option>" +
      ALL_TUNERS.map((tn) => '<option value="t' + tn.n + '">' + t("Tuner") + " " + tn.n + "</option>").join("");
    eit.querySelector("#eit-pid-grid").innerHTML = tunerPidJoinsHtml("eit", sipsi.eit && sipsi.eit.tunerPids, 18);
    if (TSTYPE === "mpts") {
      eit.querySelector("#eit-mod-override").innerHTML = '<option value="default">' + t("Default") + "</option>" +
        MPTS.map((m) => '<option value="m' + m.id + '">M' + m.id + "</option>").join("");
    } else {
      const cm = (sipsi.eit && sipsi.eit.combinedMulticast) || {};
      eit.querySelector("#eit-combined-ip").value = cm.destIp || "";
      eit.querySelector("#eit-combined-port").value = cm.destPort || "";
    }
    const sdt = sipsiClone("sipsi-sdt-template");
    sdt.querySelector("#sdt-pid-grid").innerHTML = tunerPidJoinsHtml("sdt", sipsi.sdt && sipsi.sdt.tunerPids, 17);
    bodyEl.replaceChildren(collapseSection(t("EIT (Event Information Table)"), eit, "eit"),
      collapseSection(t("SDT (Service Description Table)"), sdt));
    if (TSTYPE === "mpts") {
      const unref = sipsiClone("sipsi-unref-template");
      unref.querySelector("#unref-tbody").innerHTML =
        window.emptyRow(5, t("No unreferenced PIDs configured."), { compact: true, id: "unref-empty-row" });
      bodyEl.append(collapseSection(t("Unreferenced PIDs"), unref));
    }
    if (nitEl) window.translatePage(nitEl);
    window.translatePage(bodyEl);

    // In MPTS the trigger lives inside the NIT card; hide the static below-table twin.
    document.getElementById("tsp-advanced-btn")?.parentElement.classList.toggle("hidden", TSTYPE === "mpts");
    loadSipsiValues();
    renderNitModTable();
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
      // Remux mode ties M{n} to tuner n, so its ids are those of that tuner's scan (0/0 without one).
      const autoVals = MipConfig.getTunerScanIds(m.id, CFG);
      const tsidVal = mode === "auto" ? autoVals.tsId : (modCfg.tsidVal || 0);
      const onidVal = mode === "auto" ? autoVals.onId : (modCfg.onidVal || 0);
      html +=
        '<div class="join w-full" aria-label="' + t("TSID / ONID") + '">' +
        '<span class="join-item w-12 flex items-center justify-center border-none tsp-mpts-swatch text-sm font-semibold" data-mpts="' + m.id + '">M' + m.id + "</span>" +
        '<input type="number" id="nit-tsid-val-' + m.id + '" class="join-item input input-sm flex-1 min-w-16" value="' + tsidVal +
          '" min="0" max="65535"' + (mode === "auto" ? " disabled" : "") + ' onchange="mark()">' +
        '<input type="number" id="nit-onid-val-' + m.id + '" class="join-item input input-sm flex-1 min-w-16" value="' + onidVal +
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
      if (el) el.value = v?.tunerPids?.[String(tn.n)] || 18;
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
      if (el) el.value = v?.tunerPids?.[String(tn.n)] || 17;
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
  window.netIdChanged = function () { mark(); renderTable(); };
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
    renderTable();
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
    const unrefBody = document.getElementById("unref-tbody");
    if (unrefBody) {
      unrefBody.replaceChildren(...(sipsi.unrefPids || []).map(unrefRow));
      syncUnrefEmpty();
    }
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
      // SPTS has no NIT form: keep what is stored for a later switch back to MPTS.
      nit: !netidManual ? CFG.sipsi.nit : {
        mode: manual ? "manual" : "auto",
        netid: manual && netidVal ? (+netidVal.value || 0) : 0,
        netname: netName ? netName.value : "",
        modulators,
      },
      unrefPids: collectUnrefPids(),
    };
  }

  function saveSipsiToConfig() {
    CFG.sipsi = collectSipsiValues();
  }

  // Dirty-tracking baseline for the SI/PSI form — parallels the service-row
  // baseline (BASE) above so SI/PSI edits also drive the dirty cue of the
  // table-card feet. null until the form exists in the DOM.
  let _snapSipsi = null;
  function takeSipsiSnapshot() { _snapSipsi = collectSipsiValues(); }
  function sipsiDirty() {
    return _snapSipsi !== null && JSON.stringify(collectSipsiValues()) !== JSON.stringify(_snapSipsi);
  }
  function restoreSipsiSnapshot() {
    if (!_snapSipsi) return;
    CFG.sipsi = JSON.parse(JSON.stringify(_snapSipsi));
    loadSipsiValues();
    renderNitModTable();
  }

  // Advanced settings modal (EIT/SDT/Unref PIDs) — Cancel/Apply ---------------------
  // The modal body [data-sipsi-body] holds live DOM fields shared with the
  // page-wide sipsi form above — Apply just leaves them as-is (still only
  // persisted via the page-wide action bar). Cancel restores the field values
  // captured on open. Backdrop/ESC/the header close button all fire the
  // dialog's native "close" event (bound in the init sequence below) and are
  // treated the same as Cancel, mirroring the service-detail modal's
  // discard-on-close pattern (openServiceDetail above).
  let _sipsiModalSnapshot = null;
  let _sipsiModalApplied = false;

  window.openSipsiModal = function () {
    const body = document.querySelector("[data-sipsi-body]");
    // Live values, not innerHTML: that would lose everything set by script.
    _sipsiModalSnapshot = body && {
      fields: [...body.querySelectorAll("input,select")].map((el) => [el, el.value, el.checked]),
      unrefNodes: [...(document.getElementById("unref-tbody")?.children || [])],
    };
    _sipsiModalApplied = false;
    syncTransparentLocks();
    document.getElementById("tsp-advanced-modal")?.showModal();
  };

  window.applySipsiModal = function () {
    if (!window.checkFields(document.querySelectorAll("[data-sipsi-body] input[type=number]"), sipsiFieldOk)) return;
    _sipsiModalApplied = true;
    document.getElementById("tsp-advanced-modal")?.close();
  };

  window.cancelSipsiModal = function () {
    document.getElementById("tsp-advanced-modal")?.close();
  };

  // Unreferenced PIDs: the table rows are the form; one row = {tuner, pid, mpts, outPid},
  // an empty PID field is null.
  function unrefRow({ tuner, pid, mpts, outPid }) {
    const options = (list, prefix, sel) => list.map((x) => {
      const n = x.n || x.id;
      return '<option value="' + n + '"' + (n === sel ? " selected" : "") + ">" + prefix + n + "</option>";
    }).join("");
    const pidInput = (v) => '<input class="input input-sm font-mono w-24" type="number" placeholder="0" min="0" max="8190" value="' +
      escapeHtml(v ?? "") + '" onchange="mark()">';
    const tr = document.createElement("tr");
    tr.dataset.unref = "";
    // All tuners, not just the enabled ones: a saved row keeps its tuner while that is off.
    tr.innerHTML =
      '<td><select class="select select-sm" onchange="mark();syncTransparentLocks()">' + options(ALL_TUNERS, "T", tuner) + "</select></td>" +
      "<td>" + pidInput(pid) + "</td>" +
      '<td><select class="select select-sm" onchange="mark()">' + options(MPTS, "M", mpts) + "</select></td>" +
      "<td>" + pidInput(outPid) + "</td>" +
      '<td class="text-right"><button class="btn btn-ghost btn-xs btn-square text-error" aria-label="' + t("Remove") + '" title="' + t("Remove") +
      '" onclick="removeUnrefPid(this)"><span class="ico ico-trash ico-14"></span></button></td>';
    return tr;
  }
  function collectUnrefPids() {
    const body = document.getElementById("unref-tbody");
    if (!body) return CFG.sipsi.unrefPids;   // SPTS: no such table
    const num = (el) => el.value === "" ? null : +el.value;
    return [...body.querySelectorAll("tr[data-unref]")].map((tr) => {
      const [tuner, pid, mpts, outPid] = tr.querySelectorAll("select, input");
      return { tuner: +tuner.value, pid: num(pid), mpts: +mpts.value, outPid: num(outPid) };
    });
  }
  // The "none configured" row stands in while there is no other.
  function syncUnrefEmpty() {
    const body = document.getElementById("unref-tbody");
    document.getElementById("unref-empty-row")?.remove();
    if (!body.children.length) {
      body.innerHTML = window.emptyRow(5, t("No unreferenced PIDs configured."), { compact: true, id: "unref-empty-row" });
    }
  }
  window.addUnrefPid = function () {
    document.getElementById("unref-tbody").appendChild(
      unrefRow({ tuner: TUNERS[0]?.n || 1, pid: null, mpts: 1, outPid: null }));
    syncUnrefEmpty();
    syncTransparentLocks();
    mark();
  };
  window.removeUnrefPid = function (btn) {
    btn.closest("tr").remove();
    syncUnrefEmpty();
    mark();
  };

  // === LCN tab (js/mip.lcn.js) =====================================================
  const { renderLcn, renderLcnFilterBar, clearLcnSelection, prunedRemoved, keptForSave, reconcileKept } = window.initLcnTab({
    BAR_BP, COL_MD, COL_XL, HEADENDS, LCN_TUNERS, MULTI, SITE, camSlotsOf, gridBtn, hidOf, lcnCfg, lcnService, lcnSvcs,
    mark, modeOf, numOf, refreshActionBar, renderBarFilters, renderLockIcon, tunerTag,
  });

  // === Apply / Discard (per scope) ==================================================
  // Programs (incl. SI/PSI) and LCN are applied and discarded independently. Saving a
  // scope persists the whole config, so the other scope's pending edits are put back to
  // their baseline for the write and re-applied afterwards.
  // MPTS: SI/PSI has its own Apply in the network card, apart from the programs below. SPTS has no
  // card, there SI/PSI is applied and discarded together with the programs.
  const ownSipsiApply = () => TSTYPE === "mpts";

  function syncSipsiForSave() {
    // The SI/PSI form is always in the DOM — sync it into CFG before persisting.
    saveSipsiToConfig();
    // TS-Processing is selection/assignment-only: destinations are owned by the Output
    // tab — except the Combined-EIT-multicast destination, which lives here. An
    // invalid one silently disables it (CLAUDE.md §9.15).
    const cm = CFG.sipsi && CFG.sipsi.eit && CFG.sipsi.eit.combinedMulticast;
    if (cm && cm.enabled && (!window.isValidDestIp(cm.destIp) || !window.isValidPort(cm.destPort))) {
      cm.enabled = false;
      loadSipsiValues();
      if (typeof window.showToast === "function") {
        window.showToast(t("Combined EIT multicast needs a valid destination — disabled"), { variant: "warning" });
      }
    }
  }

  // Network ID and TSID/ONID (the fields of the modal are checked when it closes).
  const networkFieldsOk = () => window.checkFields(document.querySelectorAll("#netid-val, #nit-mod-grid input"));

  // Network card: saves SI/PSI only, program and LCN edits stay pending.
  window.applySipsi = function () {
    if (!networkFieldsOk()) return;
    const pendingSvc = captureSvcFields();
    restoreServices();
    const pendingLcn = captureLcn();
    restoreLcn();
    syncSipsiForSave();
    const ok = saveConfig();
    putLcn(pendingLcn);
    putSvcFields(pendingSvc);
    if (ok) takeSipsiSnapshot();
    afterScopeChange(ok, "Processing configuration applied", "Processing config saved by admin");
  };

  // Network card: back to the saved SI/PSI values, program and LCN edits stay.
  window.discardSipsi = function () {
    restoreSipsiSnapshot();
    renderTable();
    renderMpts();
    refreshActionBar();
  };

  function applyServices() {
    const withSipsi = !ownSipsiApply();
    if (withSipsi && !networkFieldsOk()) return;
    if (withSipsi) syncSipsiForSave();
    const pendingLcn = captureLcn();
    restoreLcn();
    const ok = saveConfig();
    putLcn(pendingLcn);
    if (ok) {
      BASE.svc = captureSvcFields();
      // A tuner switched to Include all / Transmodulator takes the LCNs of its signal.
      HEADENDS.forEach((h) => MipConfig.applySignalLcn(CFGS[h]));
      BASE.lcn.nums = captureLcn().nums;
      SITE.lcnRemoved = prunedRemoved(SITE.lcnRemoved);
      BASE.lcn.removed = prunedRemoved(BASE.lcn.removed);
      if (withSipsi) takeSipsiSnapshot();
      clearSelection();
    }
    afterScopeChange(ok, "Processing configuration applied", "Processing config saved by admin");
  }

  function applyLcn() {
    const pendingSvc = captureSvcFields();
    restoreServices();
    const ok = saveConfig();
    putSvcFields(pendingSvc);
    if (ok) {
      BASE.lcn = captureLcn();
      clearLcnSelection();
    }
    afterScopeChange(ok, "LCN configuration applied", "LCN config saved by admin");
  }

  function afterScopeChange(ok, toastKey, logKey) {
    // Re-render so nameOv / sidOv / LCN edits show up in the rows.
    renderTable();
    renderMpts();
    if (typeof renderLcn === "function") renderLcn();
    refreshActionBar();
    if (!ok) return;
    if (typeof window.showToast === "function") window.showToast(t(toastKey), { variant: "success" });
    if (typeof window.addLog === "function") window.addLog("info", t(logKey));
  }

  // Discard = restore that scope's baseline in place (no reload), keeping filter and tab.
  function resetServices() {
    restoreServices();
    if (!ownSipsiApply()) restoreSipsiSnapshot();
    clearSelection();
    document.getElementById("tsp-svc-modal")?.close();
    renderTable();
    renderMpts();
    if (typeof renderLcn === "function") renderLcn();
    refreshActionBar();
  }
  function resetLcn() {
    restoreLcn();
    clearLcnSelection();
    renderTable();
    renderMpts();
    if (typeof renderLcn === "function") renderLcn();
    refreshActionBar();
  }

  // === Init =========================================================================
  (function initFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("hefilter") && LIST_HES.length > 1) heFilter = HID;
    const tuner = parseInt(params.get("tuner"), 10);
    if (tuner >= 1 && tuner <= MipConfig.tunerCount(HID)) {
      currentFilter = tuner;
      if (MULTI) heFilter = HID;
    }
  })();

  // Discard / Apply sit in the foot of each table card (#tsp-foot-services / #tsp-foot-lcn) and of the
  // processing mode card (#tsp-foot-mode).
  [["services", resetServices, applyServices], ["mode", resetServices, applyServices], ["lcn", resetLcn, applyLcn]].forEach(([id, onDiscard, onApply]) => {
    const foot = document.getElementById("tsp-foot-" + id);
    foot.querySelector('[data-action="discard"]').addEventListener("click", onDiscard);
    foot.querySelector('[data-action="apply"]').addEventListener("click", onApply);
  });

  // Prev/next step tiles at the end of the page (renderStepNav, mip.shell.js) —
  // content depends on which sub-tab is active, so it's rebuilt on every
  // onEnter() below rather than rendered once here.
  const stepnavHost = document.createElement("div");
  document.getElementById("main-content").appendChild(stepnavHost);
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
  // in sync with the current sub-tab. The SI/PSI form (NIT card + Advanced-settings
  // modal) now lives on the services tab, so its M-grid refresh runs from
  // renderTable() in auto mode — no per-tab round-trip needed here.
  const { showSec } = window.mountSubSections({
    onEnter(id) {
      currentSec = id;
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

  window.renderConfigTabs(document.querySelector("[data-tabs-host]"));

  // TS Processing's own sub-nav — Programs / LCN — as a tabs-box bar below the
  // shared strip. SI/PSI is not a sub-tab: its NIT card + EIT/SDT(/Unref)
  // Advanced-settings modal live on the Programs tab. onChange re-uses the same
  // showSec as above. getActive()
  // is the source of truth for the initial currentSec — it resolves
  // ?sec=lcn/services.
  const subtabsHost = document.querySelector("[data-subtabs-host]");
  let subtabsCtl = null;
  if (subtabsHost && window.renderTabs) {
    const subTabs = [
      { id: "services", label: "Programs" },
      { id: "lcn",      label: "LCN" },
    ];
    // Programs and LCN are applied separately: leaving a tab with unapplied edits needs a decision.
    const confirmSwitchSec = async (newSec) => {
      if (newSec === currentSec) return true;
      const lcn = currentSec === "lcn";
      if (!(lcn ? lcnChanged() : servicesDirty())) return true;
      if (!(await window.confirmDiscard(lcn ? "LCN has unsaved changes. Switching to Programs discards them."
                                            : "Programs have unsaved changes. Switching to LCN discards them.",
        "Discard and switch", "Stay"))) return false;
      if (lcn) resetLcn(); else resetServices();
      return true;
    };
    subtabsCtl = window.renderTabs({ tabs: subTabs, container: subtabsHost, variant: "tabs-lift", size: "tabs-lg", onChange: showSec, beforeChange: confirmSwitchSec });
  }
  if (subtabsCtl) currentSec = subtabsCtl.getActive();

  // Page-level device tabs; a device of the other output type switches the whole view (MPTS ↔ SPTS).
  window.renderHeadendTabs({ container: document.getElementById("he-host") });

  // SPTS: Advanced settings belong to one headend, chosen with the tabs at the top of the modal.
  // The SI/PSI form works on the page's current device, so a tab switch reloads the page with
  // ?advanced=1, which opens the modal again.
  const advancedHeHost = document.getElementById("tsp-advanced-he");
  if (TSTYPE === "spts" && MULTI && advancedHeHost) {
    const active = "tab-active text-primary-content! [--tab-bg:var(--color-primary)] [--tab-border-color:var(--color-primary)]";
    advancedHeHost.innerHTML = '<div role="tablist" class="tabs tabs-lift w-full">' + HEADENDS.map((h) =>
      `<a role="tab" class="tab flex-1${h === HID ? " " + active : ""}" data-he="${h}" aria-selected="${h === HID}"` +
      ` title="${escapeHtml(window.headendLabel(h))}">${escapeHtml(window.headendLabel(h).split(" · ").slice(0, 2).join(" · "))}</a>`).join("") + "</div>";
    advancedHeHost.addEventListener("click", async (e) => {
      const tab = e.target.closest("[data-he]");
      if (!tab || +tab.dataset.he === HID) return;
      if (window.MIP_DIRTY && !(await window.confirmDiscard("Discard unsaved changes and switch the device?"))) return;
      window.MIP_DIRTY = false;
      const url = new URL(window.location.href);
      url.searchParams.set("he", tab.dataset.he);
      url.searchParams.set("advanced", "1");
      ["tuner", "svc", "slot"].forEach((k) => url.searchParams.delete(k));
      window.location.href = url.href;
    });
  }
  wireLcnRowPick();
  wireMgridRowPick();
  wireMptsAssignPopover();
  reconcileKept();
  takeSnapshot();
  renderTable();
  // CAM slot hardware state lives in localStorage('mip-cam') and is mutated on
  // the CAM page. Re-sync + re-render when another tab changes it so the crypt
  // column's Descrambling / Not-descrambling status doesn't show stale data —
  // now also on the LCN tab, which shares the same CAM-aware pip (renderLockIcon).
  window.addEventListener("storage", (e) => {
    if (HEADENDS.some((h) => e.key === MipConfig.camKey(h))) { camSlots = {}; renderTable(); renderLcn(); }
  });
  // Render SI/PSI once into the static section container. The form lives in
  // the DOM (hidden when sec !== sipsi) so values persist across tab switches
  // until Apply commits them.
  const sipsiBody = document.querySelector("[data-sipsi-body]");
  const nitHost = document.querySelector("[data-nit-host]");
  if (sipsiBody) renderSipsiPanel(nitHost, sipsiBody);
  window.renderHeadendSelect({ container: nitHost?.querySelector("[data-nit-he]") });
  // Discard-on-close for the Advanced-settings modal — see openSipsiModal/
  // applySipsiModal/cancelSipsiModal above.
  document.getElementById("tsp-advanced-modal")?.addEventListener("close", () => {
    if (!_sipsiModalApplied && _sipsiModalSnapshot !== null) {
      const snap = _sipsiModalSnapshot;
      snap.fields.forEach(([el, value, checked]) => {
        el.value = value;
        if (el.matches("input")) el.checked = checked;
      });
      document.getElementById("unref-tbody")?.replaceChildren(...snap.unrefNodes);
      syncEitVisibility();
      syncEitCombinedVisibility();
      document.querySelectorAll("#eit-combined-ip").forEach(validateEitCombinedIp);
      document.querySelectorAll("#eit-combined-port").forEach(validateEitCombinedPort);
      refreshActionBar();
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

  // From 64rem the panel is beside the table, so an open drawer is redundant.
  window.matchMedia("(min-width: 63.5rem)").addEventListener?.("change", (e) => { if (e.matches) closeModDrawer(); });
  // The column span of the detail rows changes at 40rem.
  window.matchMedia("(min-width: 40rem)").addEventListener?.("change", () => { if (openRows.size) renderTable(); });

  // Highlight + scroll to the row from ?svc= (e.g. arriving from the LCN
  // Source link, which passes ?tuner=&svc=). Generic [data-key] attribute
  // selector — matches both SPTS's real <tr data-key> and MPTS's
  // <tr>, no class dependency. flashRow gives the standard 3s
  // primary tint (auto-removed), consistent with the app's deep-link cue.
  const _params = new URLSearchParams(window.location.search);
  const _svcId = parseInt(_params.get("svc"), 10);
  if (_svcId && currentFilter >= 1 && currentFilter <= MipConfig.tunerCount(HID)) {
    const _key = "T" + ownId(currentFilter) + "_" + _svcId;
    const row = document.querySelector('#tsp-mgrid-wrap [data-key="' + _key + '"]');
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

  // ?advanced=1 — set by the device tabs inside the modal: open it again after the reload.
  if (_params.get("advanced") === "1") {
    setTimeout(() => {
      window.openSipsiModal?.();
      const url = new URL(window.location.href);
      url.searchParams.delete("advanced");
      window.history.replaceState(null, "", url);
    }, 100);
  }

  // Translate injected i18n.
  if (typeof window.translatePage === "function") window.translatePage();
})();
