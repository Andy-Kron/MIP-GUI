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
  const tunerTag = (id) => (MULTI ? window.headendTag(hidOf(id)) + " · " : "") + "T" + numOf(id);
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
  const svcChanged = (h) => Object.keys(SVC).some((id) =>
    hidOf(+id) === h && (SVC[id] || []).some((s) => rowFieldDirty(+id, s.id, false)));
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

  // Apply: the current headend, other headends with changes, site data.
  function saveConfig() {
    const others = HEADENDS.filter((h) => h !== HID && (remoteLcnChanges(h) > 0 || svcChanged(h)));
    return MipConfig.save(CFG) && others.every((h) => MipConfig.save(CFGS[h])) &&
      MipConfig.saveSite({ ...SITE, lcnRemoved: prunedRemoved(SITE.lcnRemoved), lcnKept: keptForSave() });
  }

  // CI hardware per headend, read once; the storage listener below drops it.
  let camSlots = {};
  function camSlotsOf(h) {
    if (!camSlots[h]) {
      try { camSlots[h] = JSON.parse(localStorage.getItem(MipConfig.camKey(h))).slots || {}; } catch (e) { camSlots[h] = {}; }
    }
    return camSlots[h];
  }

  // `slots` = CI hardware of the service's headend (default: the current one).
  function isDescrambling(svc, slots = camSlotsOf(HID)) {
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
  let currentFilter = 0;   // tuner number, 0 = all
  let tspBarOpen = false;  // toolbar filter controls shown (from lg; below, the Filter button opens the modal)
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
    return { cnt, br };
  }

  // Dirty state is derived from the change snapshot (see changeCountServices /
  // changeCountLcn). mark() just re-evaluates the two table-card feet —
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
    const slots = MipConfig.ciSlots(hidOf(tN));
    const hint = !slots ? ' title="' + t("No CI slots") + '"'
      : (TSTYPE === "mpts" && !assignable) ? ' title="' + t("Assign modulator first") + '"' : "";
    let opts = '<option value="0"' + (!svc.decrypt ? " selected" : "") + ">—</option>";
    for (let ci = 1; ci <= slots; ci++) {
      opts += '<option value="' + ci + '"' + (svc.decrypt === ci ? " selected" : "") + ">CI " + ci + "</option>";
    }
    return '<select class="select"' + (assignable && slots ? "" : " disabled") + hint +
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
  function mgridMptsCell(tN, svc) {
    if (isRoutedTuner(tN)) {
      return '<button type="button" class="btn w-full border-none tsp-mpts-swatch tsp-mpts-pressed" data-mpts="' + svc.mpts +
        '" disabled title="' + t("This tuner sends all its programs to its own modulator") + '">M' + svc.mpts + "</button>";
    }
    const label = svc.mpts ? "M" + svc.mpts : "—";
    const cls = svc.mpts ? "btn w-full border-none tsp-mpts-swatch tsp-mpts-pressed"
      : "btn btn-dash w-full";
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
    let grid = '<div class="grid grid-cols-4 gap-2 w-44">' +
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
    grid += "</div>";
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
  window.resetTsFilters = function () {
    nameSearch = ""; rowFilter = "all"; typeFilter = "all"; cryptFilter = "all"; camFilter = "all";
    outputFilter = "all"; currentFilter = 0; heFilter = 0;
    const box = document.getElementById("tsp-ab-search");
    if (box) { box.value = ""; box.closest(".input")?.classList.remove("tsp-search-warn"); }
    renderTable();
  };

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

  // Column visibility: below 40rem only checkbox, name and details; Tuner + MPTS
  // from 40rem; HE, CAM and Edit from 48rem, without the details column; Type
  // and Encrypt from xl (79.5rem, see the breakpoint override in input.css), below that as the second line under the name. What
  // is hidden shows in the detail row.
  const COL_SM = "hidden sm:table-cell";
  const COL_MD = "hidden md:table-cell";
  const COL_XL = "hidden xl:table-cell";
  // Columns of the detail row (only shown below 48rem).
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
      ${mpts ? "" : `<td><input type="checkbox" class="checkbox checkbox-primary"${checked ? " checked" : ""}
        aria-label="${escapeHtml(boxLabel)}" title="${escapeHtml(boxLabel)}"
        onclick="setState(${tN},${svc.id},this.checked)"></td>`}
      ${MULTI ? `<td class="${COL_MD}">${window.deviceChip(hidOf(tN))}</td>` : ""}
      <td class="${COL_SM}">${numOf(tN)}</td>
      ${mpts ? `<td class="${COL_SM}"><div class="w-12">${mgridMptsCell(tN, svc)}</div></td>` : ""}
      <td class="tsp-c-name text-base${mpts ? " cursor-pointer" : ""}"><span class="truncate min-w-0" title="${name}">${name}</span>
        <div class="xl:hidden text-xs text-base-content/60"><span class="${tm.cls}">${tm.label}</span> · ${crypt}</div></td>
      <td class="${COL_XL} ${tm.cls}">${tm.label}</td>
      <td class="${COL_XL}">${crypt}</td>
      <td class="${COL_MD}"><div class="tsp-c-decrypt">${renderCamSelect(tN, svc)}${renderLockIcon(svc, camSlotsOf(hidOf(tN)))}</div></td>
      <td class="${COL_MD}">${editControlHtml(tN, svc, "btn-sm")}</td>
      <td class="md:hidden"><button type="button" class="btn btn-ghost btn-sm btn-square" title="${t("Details")}" aria-label="${t("Details")}"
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
  function sortTh(col, cls, label) {
    if (TSTYPE === "mpts") return `<th class="${cls}">${label}</th>`;
    return `<th class="th-sort ${cls}" onclick="sortSvc('${col}')"><span class="inline-flex items-center gap-1">${label}${window.sortIndicator(svcSort, col)}</span></th>`;
  }

  function renderMgridHead() {
    return `<tr>
      ${TSTYPE === "mpts" ? "" : `<th><span class="sr-only">${t("Include in TS output")}</span></th>`}
      ${MULTI ? `<th class="${COL_MD}">${t("Device")}</th>` : ""}
      <th class="${COL_SM}">${t("Tuner")}</th>
      ${TSTYPE === "mpts" ? `<th class="${COL_SM}">${t("MPTS")}</th>` : ""}
      ${sortTh("name", "", t("Program name"))}
      <th class="${COL_XL}">${t("Type")}</th>
      <th class="${COL_XL}">${t("Encrypt")}</th>
      <th class="${COL_MD}" title="${escapeHtml(t("Descrambling via CI slot"))}">${t("CAM")}</th>
      <th class="${COL_MD}"><span class="sr-only">${t("Edit")}</span></th>
      <th class="md:hidden"><span class="sr-only">${t("Details")}</span></th>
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
    updateTspFilterCounts(rows.length, total);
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
    const count = document.getElementById("tsp-sel-count");
    count.textContent = picked ? picked + " " + t(mpts ? "selected" : "in output") : "";
    count.classList.toggle("hidden", !picked);
    document.getElementById("tsp-own-mux").disabled = !picked;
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

  // Filter bar — single Filter button (badge = active-filter count), same
  // pattern as the LCN tab (renderLcnFilterBar). data-qfilter marks it for
  // removal on the next render (no wrapper element — a display:contents
  // wrapper here hits the flex-wrap/Chromium bug, see the HTML comment).
  // Also keeps the filter modal's controls and the chip row in sync — all
  // three share one active-filter state, refreshed together on every render.
  function renderTspFilterBar() {
    paintModeBar();
    paintModalGrid("tsp-tunerbar", tspTunerChips());
    const search = document.getElementById("tsp-ab-search");
    if (!search) return;
    // From md the whole toolbar (search + controls) stays hidden until the Filter button (in the tuner row) opens it;
    // below md only the search shows and the button opens the modal.
    document.getElementById("tsp-toolbar").classList.toggle("md:hidden", !tspBarOpen);
    renderTspToolbarSelects(search.closest("label"), { hideBar: tspBarOpen ? "max-md:hidden" : "hidden" });
    syncTspFilterModal();
    renderTspChipRow();
  }
  window.tspFilterClick = function () {
    if (window.matchMedia("(min-width: 48rem)").matches) { tspBarOpen = !tspBarOpen; renderTspFilterBar(); }
    else { document.getElementById("tsp-filter-modal").showModal(); document.activeElement?.blur(); }
  };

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
      defs.push({ col: "out", name: t("MPTS"), cls: "w-32", active: outputFilter !== "all", label: out,
        grid: tspOutputGrid("grid-cols-4 w-44") });
    } else {
      defs.push({ col: "sel", name: t("Selection"), cls: "w-40", handler: "filterSelection", value: rowFilter, active: rowFilter !== "all",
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

  // Number of active Programs-tab filters (search counts too, matching the
  // LCN convention) — drives the Filter button's count badge.
  function tspActiveFilterCount() {
    let n = 0;
    if (nameSearch) n++;
    if (currentFilter !== 0) n++;
    if (heFilter !== 0) n++;
    if (typeFilter !== "all") n++;
    if (cryptFilter !== "all") n++;
    if (camFilter !== "all") n++;
    if (TSTYPE === "mpts" ? outputFilter !== "all" : rowFilter !== "all") n++;
    return n;
  }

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
      suffix: (h) => (tspMixed() ? " · " + CFGS[h].output.tstype.toUpperCase() : ""),
      // A second click on the pressed device shows all again.
      attrs: (h) => `onclick="filterHeadend(${h === shown ? 0 : h})"`,
    });
  }
  // CI slots to offer (largest headend); 0 = no CAM hardware, the CAM filter is hidden.
  const tspMaxCi = () => Math.max(...HEADENDS.map(MipConfig.ciSlots));
  // Number filters as button grids: in the toolbar's popover and in the filter modal.
  const gridBtn = (handler, value, label, on, span = "") =>
    `<button type="button" class="btn btn-sm px-0 ${on ? "btn-active border-warning" : ""} ${span}" data-v="${value}" aria-pressed="${on}" onclick="${handler}('${value}')">${label}</button>`;
  // Tuner filter as its own row above the toolbar: a select-look popover button below sm, from sm on chips — first line
  // "Tuner" + "All", below it groups of 8 (equal chip width in each, ~3rem min): side by side if both fit, else one group per row.
  function tspTunerChips() {
    const tuners = heFilter ? MipConfig.tunerCount(heFilter) : Math.max(...HEADENDS.map(MipConfig.tunerCount));
    const chip = (v, label) => gridBtn("filterTuner", v, label, currentFilter === v, "flex-1 min-w-0");
    // A tuner outside Default mode carries a small marker on its chip.
    const anyRouted = (i) => TSTYPE === "mpts" && (heFilter ? [heFilter] : LIST_HES).some((h) => tunerModeOf(h, i) !== "default");
    const tChip = (i) => chip(i, "T" + i + (anyRouted(i)
      ? ' <span class="pip pip-info ms-1" title="' + t("Tuner mode") + '"></span>' : ""));
    let groups = "";
    for (let from = 1; from <= tuners; from += 8) {
      let g = "";
      for (let i = from; i < from + 8 && i <= tuners; i++) g += tChip(i);
      groups += `<div class="flex gap-1 grow shrink basis-[26rem]">${g}</div>`;
    }
    let pop = gridBtn("filterTuner", 0, t("All tuners"), currentFilter === 0, "col-span-full");
    for (let i = 1; i <= tuners; i++) pop += gridBtn("filterTuner", i, i, currentFilter === i);
    const label = currentFilter ? t("Tuner") + " " + currentFilter : t("Tuner");
    const n = tspActiveFilterCount(), fl = window.escapeHtml(t("Filter"));
    const filterBtn = `<button type="button" data-v="filter" class="btn btn-sm btn-outline btn-primary shrink-0${n ? " btn-active" : ""}"` +
      ` title="${fl}" aria-label="${fl}" aria-expanded="${tspBarOpen}" onclick="tspFilterClick()">` +
      `<span class="ico ${n ? "ico-filter-solid" : "ico-filter"} ico-16"></span><span>${fl}</span></button>`;
    // Row 1: tuner label + "All" (from sm; below, the popover button) and the Filter button on the right; row 2: the chips.
    return `<div class="flex items-center gap-1">` +
      `<button type="button" class="select select-sm w-26 sm:hidden${currentFilter ? " select-warning" : ""}" popovertarget="tsp-pop-tunerbar"` +
      ` style="anchor-name:--tsp-pop-tunerbar" aria-haspopup="menu" title="${t("Tuner")}">${label}</button>` +
      `<div popover id="tsp-pop-tunerbar" class="dropdown menu shadow-xl bg-base-100 rounded-box p-4" style="position-anchor:--tsp-pop-tunerbar">` +
      `<div class="grid gap-2 grid-cols-4 w-44">${pop}</div></div>` +
      `<span class="hidden sm:inline pe-1 text-sm text-base-content/70">${t("Tuner")}</span>` +
      gridBtn("filterTuner", 0, t("All"), currentFilter === 0, "hidden sm:inline-flex").replace("px-0 ", "") +
      `<span class="ms-auto">${filterBtn}</span></div>` +
      `<div class="hidden sm:flex flex-wrap gap-1 mt-2" role="group" aria-label="${t("Tuner")}">${groups}</div>`;
  }
  // Processing mode per tuner, in the collapse above the tuner chips (MPTS only): "T1 | Default | Include all | Transmodulator".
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
      h += '<div class="grid grid-cols-1 @min-[30rem]:grid-cols-2 @min-[44rem]:grid-cols-3 @min-[58rem]:grid-cols-4 gap-2">';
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
    paintModalGrid("tsp-modebar-body", '<p class="text-sm text-base-content/70 mb-4">' +
      t("Default: programs are assigned one by one, the tables (SDT, EIT, PIDs) are rebuilt. Include all: all programs of the tuner go to its own modulator, the tables are rebuilt. Transmodulator: the whole tuner goes unchanged to its own modulator, including SDT, EIT, PIDs and software updates (SSU).") +
      "</p>" + h);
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
    if (heFilter !== 0) chips += chip(window.headendTag(heFilter), "he");
    if (currentFilter !== 0) chips += chip(t("Tuner") + " " + currentFilter, "tuner");
    if (typeFilter !== "all") chips += chip(t(typeFilter), "type");
    if (cryptFilter !== "all") chips += chip(t(cryptFilter), "crypt");
    if (camFilter !== "all") {
      chips += chip(camFilter === "any" ? t("With CI") : camFilter === "none" ? t("Without CI") : "CI " + camFilter, "cam");
    }
    if (TSTYPE === "mpts") {
      if (outputFilter === "unassigned") chips += chip(t("Unassigned"), "fourth");
      else if (outputFilter === "assigned") chips += chip(t("Assigned"), "fourth");
      else if (outputFilter !== "all") chips += chip("M" + outputFilter, "fourth");
    } else if (rowFilter !== "all") {
      chips += chip(rowFilter === "active" ? t("Selected") : t("Not selected"), "fourth");
    }

    if (!chips) { row.hidden = true; return; }
    row.hidden = false;
    list.innerHTML = chips;
  }

  // Refreshes the "{visible} of {total}" text in both the chip row and the
  // filter modal's footer. Called from renderMgrid() once the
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
    else if (kind === "he") heFilter = 0;
    else if (kind === "type") typeFilter = "all";
    else if (kind === "crypt") cryptFilter = "all";
    else if (kind === "cam") camFilter = "all";
    else if (kind === "fourth") { if (TSTYPE === "mpts") outputFilter = "all"; else rowFilter = "all"; }
    renderTable();
  };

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
    if (next !== currentFilter && !crossMultiplexFor(heFilter || HID)) { clearSelection(); lastPick = null; }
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
  function toggleSel(tN, sid) {
    const k = selKey(tN, sid);
    if (selection.has(k)) selection.delete(k); else selection.add(k);
  }
  function clearSelection() { selection.clear(); }
  // The whole selection as {tN, sid}, also rows a filter hides (e.g. picked on tuner 1, filter now on tuner 2).
  function selectedRows() {
    return [...selection].map((k) => { const i = k.indexOf("_"); return { tN: +k.slice(1, i), sid: +k.slice(i + 1) }; });
  }
  let lastPick = null;   // {tN, sid} anchor for shift-range

  // Tuner mode (MPTS): "default" = programs are assigned one by one; "all" (Include all) = every program goes to the
  // tuner's own modulator, tables are rebuilt; "transmod" (Transmodulator) = the whole stream goes there unchanged.
  const tunerModeOf = (he, n) => (TSTYPE === "mpts" && CFGS[he]?.tuners[String(n)]?.mode) || "default";
  const isRoutedTuner = (tN) => tunerModeOf(hidOf(tN), numOf(tN)) !== "default";
  const isRoutedMux = (he, m) => tunerModeOf(he, m) !== "default";
  const isFrozenTuner = (tN) => tunerModeOf(hidOf(tN), numOf(tN)) === "transmod";

  // Flat {tN,sid} list of the filtered rows in table order — shift-range,
  // select-all and selection actions.
  function filteredRowOrder() { return progRows().map((x) => ({ tN: x.t, sid: x.svc.id })); }

  function selectRange(tN, sid) {
    const order = filteredRowOrder();
    const a = order.findIndex((r) => lastPick && r.tN === lastPick.tN && r.sid === lastPick.sid);
    const b = order.findIndex((r) => r.tN === tN && r.sid === sid);
    if (a < 0 || b < 0) { toggleSel(tN, sid); return; }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) if (!isRoutedTuner(order[i].tN)) selection.add(selKey(order[i].tN, order[i].sid));
  }

  // Row pick. Shift-click extends a range over the visible order.
  window.pickRow = function (tN, sid, ev) {
    if (isRoutedTuner(tN)) return;
    if (ev && ev.shiftKey && lastPick) selectRange(tN, sid);
    else { toggleSel(tN, sid); lastPick = { tN, sid }; }
    renderTable();
    refreshActionBar();
  };

  // One-time delegated row-pick wiring for the MPTS program table: a click on the name cell
  // selects the row (Shift = range); controls inside the row keep their own clicks.
  function wireMgridRowPick() {
    document.addEventListener("click", (e) => {
      if (TSTYPE !== "mpts" || e.target.closest("input,select,button,a,label")) return;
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
  // Snapshot of the editable service fields taken at load and after each Apply.
  // A row is dirty when any editable field differs from the snapshot; changeCount
  // drives the action-bar dirty state + Apply/Discard gating. Transient selection
  // is NOT part of this.
  let _snap = null;         // { "T{n}_{sid}": svcSnap string }
  // Processing mode (tuner mode) is part of the services scope: baseline + live state as JSON { headend: { tuner: mode } }.
  let _snapModes = null;
  function modeSnapshot() {
    const o = {};
    HEADENDS.forEach((h) => {
      o[h] = {};
      for (const k in CFGS[h].tuners) if (CFGS[h].tuners[k].mode && CFGS[h].tuners[k].mode !== "default") o[h][k] = CFGS[h].tuners[k].mode;
    });
    return JSON.stringify(o);
  }
  function putModes(raw) {
    const o = JSON.parse(raw);
    HEADENDS.forEach((h) => { for (const k in CFGS[h].tuners) CFGS[h].tuners[k].mode = (o[h] && o[h][k]) || "default"; });
  }
  function modeChanges() {
    if (_snapModes === null) return 0;
    const a = JSON.parse(_snapModes), b = JSON.parse(modeSnapshot());
    let n = 0;
    HEADENDS.forEach((h) => { for (const k in CFGS[h].tuners) if (((a[h] && a[h][k]) || "default") !== ((b[h] && b[h][k]) || "default")) n++; });
    return n;
  }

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
    _snapModes = modeSnapshot();
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => { _snap[selKey(+tk, s.id)] = svcSnap(s); });
    _snapExt = JSON.stringify(SITE.externalServices || []);
    _snapLcnOrder = JSON.stringify(SITE.lcnOrder || []);
    _snapLcn = captureLcn();
  }
  function rowDirty(tN, sid) {
    if (!_snap) return false;
    const base = _snap[selKey(tN, sid)];
    if (base === undefined) return false;
    const s = getService(tN, sid);
    return !!s && base !== svcSnap(s);
  }
  // Live LCN-scope state: the LCN number of every service of every headend, the
  // external entries and the drag order. Everything else (Programs tab + SI/PSI)
  // is the services scope; Apply / Discard work on one scope at a time.
  let _snapLcn = null;
  function captureLcn() {
    const nums = {};
    HEADENDS.forEach((h) => {
      for (const tk in CFGS[h].services) {
        (CFGS[h].services[tk] || []).forEach((s) => { nums["H" + h + "_T" + tk + "_" + s.id] = s.lcn || 0; });
      }
    });
    return { nums, ext: JSON.stringify(SITE.externalServices || []), order: JSON.stringify(SITE.lcnOrder || []),
      removed: JSON.stringify(SITE.lcnRemoved), kept: JSON.stringify(SITE.lcnKept) };
  }
  function putLcn(st) {
    HEADENDS.forEach((h) => {
      for (const tk in CFGS[h].services) {
        (CFGS[h].services[tk] || []).forEach((s) => {
          const key = "H" + h + "_T" + tk + "_" + s.id;
          if (key in st.nums) s.lcn = st.nums[key];
        });
      }
    });
    SITE.externalServices = JSON.parse(st.ext);
    SITE.lcnOrder = JSON.parse(st.order);
    SITE.lcnRemoved = JSON.parse(st.removed);
    SITE.lcnKept = JSON.parse(st.kept);
  }
  // [live field, key in svcSnap()]
  const SVC_FIELDS = [["mpts", "m"], ["decrypt", "d"], ["select", "sel"], ["ip", "ip"], ["port", "po"], ["proto", "pr"], ["nameOv", "no"], ["sidOv", "so"], ["pids", "pids"]];
  // Live services-scope fields of every listed service, as JSON (undefined stays absent, as in svcSnap).
  function captureSvcFields() {
    const out = { __modes: modeSnapshot() };
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => {
      out[selKey(+tk, s.id)] = JSON.stringify(Object.fromEntries(SVC_FIELDS.map(([f]) => [f, s[f]])));
    });
    return out;
  }
  function putSvcFields(st) {
    if (st.__modes) putModes(st.__modes);
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => {
      const raw = st[selKey(+tk, s.id)]; if (!raw) return;
      const o = JSON.parse(raw);
      SVC_FIELDS.forEach(([f]) => { if (f in o) s[f] = o[f]; else delete s[f]; });
    });
  }
  // The services-scope baseline in the same shape as captureSvcFields().
  function baselineSvcFields() {
    const out = { __modes: _snapModes };
    for (const k in _snap) {
      const o = JSON.parse(_snap[k]);
      out[k] = JSON.stringify(Object.fromEntries(SVC_FIELDS.filter(([, key]) => o[key] !== undefined).map(([f, key]) => [f, o[key]])));
    }
    return out;
  }
  function restoreServices() {
    if (!_snap) return;
    putSvcFields(baselineSvcFields());
  }
  function restoreLcn() {
    if (_snapLcn) putLcn(_snapLcn);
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
    let n = modeChanges();
    for (const tk in SVC) (SVC[tk] || []).forEach((s) => { if (rowFieldDirty(+tk, s.id, false)) n++; });
    return n;
  }
  function changeCountLcn() {
    if (!_snap) return 0;
    let n = remoteLcnChanges();
    for (const tk in CFG.services) (CFG.services[tk] || []).forEach((s) => { if (rowFieldDirty(ownId(+tk), s.id, true)) n++; });
    if (_snapExt !== null && _snapExt !== JSON.stringify(SITE.externalServices || [])) n++;
    if (_snapLcnOrder !== null && _snapLcnOrder !== JSON.stringify(SITE.lcnOrder || [])) n++;
    if (_snapLcn && _snapLcn.removed !== JSON.stringify(SITE.lcnRemoved)) n++;
    if (_snapLcn && _snapLcn.kept !== JSON.stringify(SITE.lcnKept)) n++;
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
    // In SPTS, SI/PSI edits belong to the Programs tab's pip; in MPTS the network card has its own cue.
    const dirtyFor = { services: servicesDirty(), lcn: changeCountLcn() > 0 };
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
  const servicesDirty = () => changeCountServices() > 0 || (!ownSipsiApply() && sipsiDirty());

  function refreshActionBar() {
    const dirtyServices = servicesDirty();
    const dirtySipsi = sipsiDirty();
    document.getElementById("tsp-sipsi-dirty")?.toggleAttribute("hidden", !dirtySipsi);
    const dirtyLcn = changeCountLcn() > 0;
    document.getElementById("tsp-foot-services")?.classList.toggle("is-dirty", dirtyServices);
    document.getElementById("tsp-foot-lcn")?.classList.toggle("is-dirty", dirtyLcn);
    window.MIP_DIRTY = dirtyServices || dirtyLcn || dirtySipsi;
    syncSubtabDirtyPips();
  }

  window.clearSelectionUI = function () { clearSelection(); renderTable(); };
  window.unassignSelection = function () {   // MPTS only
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
    const base = JSON.parse(_snap?.[selKey(t, sid)] || "{}");
    return base.m ? 0 : base.sel || 0;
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
          <td><input class="input font-mono w-20" type="text" value="${p.pid}" readonly></td>
          <td><input class="input font-mono w-20" type="text" inputmode="numeric" data-pid-out
                     value="${p.out > 0 ? p.out : ""}" placeholder="${p.pid}"
                     onchange="svcDraftPid(${idx},'out',+this.value||0)"></td>
          <td class="text-center"><input type="checkbox" class="checkbox checkbox-primary"${p.fixed ? " checked" : ""} onchange="svcDraftPid(${idx},'fixed',this.checked)"></td>
          <td class="text-center"><input type="checkbox" class="checkbox checkbox-primary"${p.block ? " checked" : ""} onchange="svcDraftPid(${idx},'block',this.checked)"></td>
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
            <input type="text" class="input w-full" maxlength="30" placeholder="${escapeHtml(svc.name)}"
                   value="${escapeHtml(d.nameOv)}"
                   onchange="svcDraftSet('nameOv',this.value)">
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">${t("SID override")}</legend>
            <div class="join w-full">
              <input type="number" class="input join-item flex-1 min-w-0"
                     value="${svc.id}" readonly aria-label="${t("SID")}">
              <input type="number" class="input join-item flex-1 min-w-0" placeholder="${svc.id}"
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
        '<button type="button" class="btn btn-ghost" onclick="closeServiceDetail()">' + t("Cancel") + "</button>" +
        '<button type="button" class="btn btn-primary px-8" onclick="applyServiceDetail()">' +
          t("Apply") + "</button>" +
      "</div>";
    if (isFrozenTuner(tN)) {
      // Name, SID and PID mapping change SDT / PIDs, which a Transmodulator tuner passes unchanged: view only.
      box.querySelectorAll("input,select").forEach((el) => { el.disabled = true; });
      box.querySelector('[onclick="applyServiceDetail()"]')?.remove();
      box.querySelector("h3").insertAdjacentHTML("afterend", '<p class="text-sm text-base-content/70 mb-4">' +
        t("Transmodulator tuner: this program passes unchanged, nothing can be edited here.") + "</p>");
    } else if (isRoutedTuner(tN)) {
      // Include all: name and SID stay editable, the PID table (mapping, filtering) does not apply.
      box.querySelectorAll("tbody input").forEach((el) => { el.disabled = true; });
      box.querySelector("h3").insertAdjacentHTML("afterend", '<p class="text-sm text-base-content/70 mb-4">' +
        t("Include all tuner: PID mapping and filtering are not available for this program.") + "</p>");
    }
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
      ? t("Click a modulator to route the selection")
      : t("Click a modulator to filter the list or to assign selected programs.")) + "</p>";
    if (hasSel) {
      h += '<div class="flex flex-wrap items-center gap-2">' +
        '<span class="w-full"><span class="badge badge-soft badge-info">' + selection.size + " " + t("selected") + "</span></span>" +
        '<button type="button" class="btn btn-ghost w-full text-sm" onclick="clearSelectionUI()">' + t("Clear selection") + "</button>" +
        '<button type="button" class="btn btn-outline btn-error grow text-sm" onclick="unassignSelection()">' + t("Unassign") + "</button>" +
        "</div>";
    }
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
        h += '<button type="button" class="btn tsp-chip' + dim + '" aria-current="' + aria +
          '" data-mpts="' + m.id + '" title="' + clickTitle + '" onclick="onMuxClick(' + m.id + ", " + he + ')">' +
          '<span class="tsp-chip-id">M' + m.id + "</span>" +
          "<span>" + (cnt[m.id] || 0) + "</span>" +
          (transp ? '<span title="' + t("Tuner mode") + '"><span class="pip pip-info"></span></span>' : '<span class="opacity-55">·</span>') +
          '<span class="tsp-chip-br" title="' + brTitle + '">' + mbit.toFixed(1) + " " + t("Mbps") + "</span>" +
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
        '<input type="number" id="' + idPrefix + '-pid-' + tn.n + '" class="join-item input flex-1 min-w-16" value="' + val +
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
        '<div class="text-sm font-medium mb-2">' + t("Per-modulator TSID / ONID") + "</div>" +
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
        '<button type="button" id="netid-mode-auto" class="btn join-item flex-1" onclick="setNetIdMode(false)" data-i18n="Auto">' + t("Auto") + "</button>" +
        '<button type="button" id="netid-mode-manual" class="btn join-item flex-1" onclick="setNetIdMode(true)" data-i18n="Manual">' + t("Manual") + "</button>" +
        '<input type="text" inputmode="numeric" id="netid-val" class="join-item input flex-1 basis-0 min-w-18" value="Auto" min="1" max="65535" disabled oninput="validateNetId(this)" onchange="netIdChanged()">' +
        "</div></fieldset>" +
        '<fieldset class="fieldset min-[576px]:col-span-2">' +
        '<legend class="fieldset-legend">' + t("Network name") + "</legend>" +
        '<input type="text" id="net-name" class="input w-full" maxlength="30" placeholder="' + t("(from signal)") + '" oninput="sanitizeNetName(this)" onchange="mark()"></fieldset>' +
        "</div>" +
        // Mode badge sits where the Advanced settings trigger used to sit;
        // the trigger moves to its own row below, right-aligned. The static
        // below-table twin (#tsp-advanced-btn) is hidden in MPTS and only
        // serves SPTS, where this card doesn't render.
        '<span id="netid-mode-badge" class="badge badge-lg badge-soft badge-info mt-4">' + t("Remux mode") + "</span>" +
        // Foot of the card: Advanced settings left, the card's own Apply right (both MPTS only).
        '<div class="flex flex-wrap items-center justify-between gap-2 mt-4">' +
        '<button type="button" class="btn" onclick="openSipsiModal()">' +
        '<span class="ico ico-sliders ico-16"></span>' +
        '<span data-i18n="Advanced settings">' + t("Advanced settings") + "</span></button>" +
        '<div class="flex gap-2 ms-auto">' +
        '<button type="button" class="btn btn-ghost" data-i18n="Discard" onclick="discardSipsi()">' + t("Discard") + "</button>" +
        '<span class="indicator"><span id="tsp-sipsi-dirty" class="indicator-item pip pip-warning" hidden></span>' +
        '<button type="button" class="btn btn-primary" data-i18n="Apply" onclick="applySipsi()">' + t("Apply") + "</button></span>" +
        "</div>" +
        "</div>";
      nitHtml = collapseSection("<h3>" + t("Transport Streams and Network") + "</h3>",
        '<div data-nit-he class="lg:hidden mb-4 empty:hidden"></div>' + nitInner);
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
      '<select id="eit-source" class="select w-full" onchange="onEitSourceChange()">' +
      eitSourceOpts + "</select></fieldset>" +
      '<p class="text-sm text-base-content/70 -mt-2 mb-4">' +
      t("Pick a tuner here only if its transponder carries EIT for the entire program lineup, not just its own services. Default relays each tuner's own EIT.") +
      "</p>";
    eitContent +=
      '<div id="eit-default-wrap">' +
      '<div class="text-sm font-medium mb-2">' + t("Custom EIT") + "</div>" +
      '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 md:grid-cols-4 gap-4 md:gap-5 xl:gap-6" id="eit-pid-grid">' + tunerPidJoinsHtml("eit", eitPids, 18) + "</div>" +
      "</div>";
    if (TSTYPE === "mpts") {
      let eitModOpts = '<option value="default">' + t("Default") + "</option>";
      MPTS.forEach((m) => { eitModOpts += '<option value="m' + m.id + '">M' + m.id + "</option>"; });
      eitContent +=
        '<div id="eit-mod-wrap" class="hidden">' +
        '<fieldset class="fieldset max-w-64">' +
        '<legend class="fieldset-legend">' + t("Modulator") + "</legend>" +
        '<select id="eit-mod-override" class="select w-full" onchange="mark()">' +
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
        '<label class="label cursor-pointer justify-start gap-3 mb-2 whitespace-normal">' +
        '<input type="checkbox" id="eit-combined-enabled" class="checkbox checkbox-primary" onchange="onEitCombinedToggle()">' +
        '<span>' + t("Send combined EIT as separate multicast") + "</span></label>" +
        '<p class="text-sm text-base-content/70 mb-4">' +
        t("Merges the EIT of every program currently selected for output into one dedicated UDP stream.") +
        "</p>" +
        '<div id="eit-combined-wrap" class="hidden grid grid-cols-1 min-[576px]:grid-cols-2 gap-4 md:gap-5 max-w-md">' +
        '<fieldset class="fieldset">' +
        '<legend class="fieldset-legend">' + t("Destination IP") + "</legend>" +
        '<input type="text" id="eit-combined-ip" class="input w-full font-mono" maxlength="15" ' +
        'value="' + (cm.destIp || "") + '" placeholder="' + t("Destination IP") + '" data-i18n-placeholder="Destination IP" ' +
        'oninput="validateEitCombinedIp(this)" onchange="mark()"></fieldset>' +
        '<fieldset class="fieldset">' +
        '<legend class="fieldset-legend">' + t("Dest. Port") + "</legend>" +
        '<input type="text" id="eit-combined-port" class="input w-full font-mono" inputmode="numeric" ' +
        'maxlength="5" minlength="4" value="' + (cm.destPort || "") + '" placeholder="1234" ' +
        'oninput="validateEitCombinedPort(this)" onchange="mark()"></fieldset>' +
        "</div>";
    }

    const sdtContent =
      '<div class="text-sm font-medium mb-2">' + t("Custom SDT PID") + "</div>" +
      '<div class="grid grid-cols-1 min-[576px]:grid-cols-2 md:grid-cols-4 gap-4 md:gap-5 xl:gap-6" id="sdt-pid-grid">' + tunerPidJoinsHtml("sdt", sdtPids, 17) + "</div>";

    h += collapseSection(t("EIT (Event Information Table)"), eitContent, "eit") +
      collapseSection(t("SDT (Service Description Table)"), sdtContent);

    if (TSTYPE === "mpts") {
      const unrefContent =
        '<div class="flex items-center justify-end mb-2">' +
        '<button class="btn btn-outline btn-primary" onclick="addUnrefPid()">' + t("+ Add") + "</button>" +
        "</div>" +
        '<p class="text-sm text-base-content/70 mb-2">' +
        t("PIDs not referenced in any PMT — forwarded directly to the specified MPTS output.") +
        "</p>" +
        '<div class="max-h-72 overflow-auto"><table class="table table-tight" id="unref-tbl"><thead><tr>' +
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
    document.getElementById("tsp-advanced-btn")?.parentElement.classList.toggle("hidden", TSTYPE === "mpts");
    bodyEl.innerHTML = h;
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
        '<input type="number" id="nit-tsid-val-' + m.id + '" class="join-item input flex-1 min-w-16" value="' + tsidVal +
          '" min="0" max="65535"' + (mode === "auto" ? " disabled" : "") + ' onchange="mark()">' +
        '<input type="number" id="nit-onid-val-' + m.id + '" class="join-item input flex-1 min-w-16" value="' + onidVal +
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
  // snapshot (_snap) above so SI/PSI edits also drive changeCount() and thus
  // the action-bar Apply/Discard gating. null until the form exists in the DOM.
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
    if (!window.checkFields(document.querySelectorAll("[data-sipsi-body] input[type=number]"))) return;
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
    const pidInput = (v) => '<input class="input font-mono w-24" type="number" placeholder="0" min="0" max="8190" value="' +
      escapeHtml(v ?? "") + '" onchange="mark()">';
    const tr = document.createElement("tr");
    tr.dataset.unref = "";
    // All tuners, not just the enabled ones: a saved row keeps its tuner while that is off.
    tr.innerHTML =
      '<td><select class="select" onchange="mark();syncTransparentLocks()">' + options(ALL_TUNERS, "T", tuner) + "</select></td>" +
      "<td>" + pidInput(pid) + "</td>" +
      '<td><select class="select" onchange="mark()">' + options(MPTS, "M", mpts) + "</select></td>" +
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

  // Expose so showSec() can refresh on tab enter without a forward declaration.
  // (Module-scope function declarations hoist, but the showSec branch uses
  // typeof check; making it explicit avoids surprise if the function is later
  // moved into a closure.)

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
      _snapModes = modeSnapshot();
      // Services baseline = current fields; the LCN part of each snapshot stays untouched.
      for (const k in _snap) {
        const o = JSON.parse(_snap[k]);
        const [tk, sid] = k.split("_");
        const s = getService(+tk.slice(1), +sid);
        if (s) { const n = JSON.parse(svcSnap(s)); n.lcn = o.lcn; _snap[k] = JSON.stringify(n); }
      }
      SITE.lcnRemoved = prunedRemoved(SITE.lcnRemoved);
      _snapLcn.removed = JSON.stringify(prunedRemoved(JSON.parse(_snapLcn.removed)));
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
      for (const k in _snap) {
        const o = JSON.parse(_snap[k]);
        const [tk, sid] = k.split("_");
        const s = getService(+tk.slice(1), +sid);
        if (s) { o.lcn = s.lcn || 0; _snap[k] = JSON.stringify(o); }
      }
      _snapLcn = captureLcn();
      _snapLcnRemote = remoteLcns();
      _snapExt = JSON.stringify(SITE.externalServices || []);
      _snapLcnOrder = JSON.stringify(SITE.lcnOrder || []);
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

  // Discard / Apply sit in the foot of each table card (#tsp-foot-services / #tsp-foot-lcn).
  [["services", resetServices, applyServices], ["lcn", resetLcn, applyLcn]].forEach(([id, onDiscard, onApply]) => {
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

  // Shared configuration tab strip (renderConfigTabs — Input · TS Processing ·
  // Output). TS Processing is a single collapsed entry here (its secAliases
  // cover lcn so a direct ?sec=lcn link isn't rewritten); onChange
  // is effectively a no-op on this page since it's the strip's only tab here.
  const tabsHost = document.querySelector("[data-tabs-host]");
  if (tabsHost && window.renderConfigTabs) {
    window.renderConfigTabs({ container: tabsHost, onChange: showSec });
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
    // Programs and LCN are applied separately: leaving a tab with unapplied edits needs a decision.
    const confirmSwitchSec = async (newSec) => {
      if (newSec === currentSec) return true;
      const lcn = currentSec === "lcn";
      if (!(lcn ? changeCountLcn() > 0 : servicesDirty())) return true;
      if (!(await window.confirmDiscard(lcn ? "LCN has unsaved changes. Switching to Programs discards them."
                                            : "Programs have unsaved changes. Switching to LCN discards them.",
        "Discard and switch", "Stay"))) return false;
      if (lcn) resetLcn(); else resetServices();
      return true;
    };
    subtabsCtl = window.renderTabs({ tabs: subTabs, container: subtabsHost, variant: "tabs-lift", size: "tabs-lg", onChange: showSec, beforeChange: confirmSwitchSec });
  }
  if (subtabsCtl) currentSec = subtabsCtl.getActive();

  // Page-level device select. A device of the other output type switches the whole view
  // (MPTS ↔ SPTS), so the type is part of the label when the types are mixed.
  const heSelect = window.renderHeadendSelect({ container: document.getElementById("he-host") });
  if (heSelect && HEADENDS.some((h) => CFGS[h].output.tstype !== TSTYPE)) {
    [...heSelect.options].forEach((o) => { o.textContent += " · " + CFGS[+o.value].output.tstype.toUpperCase(); });
  }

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
