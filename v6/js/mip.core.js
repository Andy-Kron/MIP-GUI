/**
 * mip.core.js — helpers without markup: language, checks, sorting, streams, storage, log, status.
 * Taken over from v5 (mip.shell.js). Everything visible lives in mip.shell.js and the page modules.
 */
(function () {
  "use strict";
  const MipConfig = window.MipConfig;

  // === Language + i18n ============================================================
  // Translation map for the active language. Loaded synchronously below so
  // inject*() can emit English literal text and let translatePage() swap it.
  // Sync XHR is deprecated but still works on the main thread, and avoids a
  // post-render translation flash; the alternative (async fetch + translate on
  // resolution) means users in non-EN locales see English for ~1 frame on
  // every page load.
  const LANG_KEY = "mip-lang";
  let _LANG = {};
  window.currentLang = currentLang;
  function currentLang() {
    const v = localStorage.getItem(LANG_KEY);
    return v === "de" || v === "en" ? v : "en";
  }
  // The language file takes over this script's ?v=, so a release that bumps it also fetches fresh texts.
  const assetVersion = document.currentScript ? new URL(document.currentScript.src).search : "";
  (function loadLang() {
    const lang = currentLang();
    if (lang === "en") return;
    try {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "lang/" + lang + ".json" + assetVersion, false);
      xhr.send();
      if (xhr.status === 200) _LANG = JSON.parse(xhr.responseText);
    } catch (e) { /* missing file or file:// — render English as fallback */ }
  })();

  window.t = function (key) { return _LANG[key] || key; };

  // Walks the supported i18n attributes and substitutes. [data-i18n] uses
  // textContent (XSS-safe default) — the vast majority of keys are plain text.
  // [data-i18n-html] is the explicit opt-in for the handful of keys whose
  // translation carries inline markup (<a>/<strong>/<br>). Inputs/options/
  // aria-label/title/placeholder get the appropriate property.
  window.translatePage = function (root) {
    const scope = root || document;
    scope.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const translated = window.t(key);
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        if (el.placeholder) el.placeholder = translated;
      } else {
        el.textContent = translated;
      }
    });
    scope.querySelectorAll("[data-i18n-html]").forEach((el) => {
      el.innerHTML = window.t(el.getAttribute("data-i18n-html"));
    });
    scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.title = window.t(el.getAttribute("data-i18n-title"));
    });
    scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.placeholder = window.t(el.getAttribute("data-i18n-placeholder"));
    });
    scope.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
      el.setAttribute("aria-label", window.t(el.getAttribute("data-i18n-aria-label")));
    });
  };

  window.setLang = function (lang) {
    if (lang !== "en" && lang !== "de") return;
    if (currentLang() === lang) return;
    localStorage.setItem(LANG_KEY, lang);
    window.location.reload();
  };

  // === Misc helpers ================================================================
  // Exposed on window — per-page modules use these by name.

  // Service name/SID accessors that honour user overrides set in the
  // Processing-page detail drawer.
  window.svcName = function (s) { return (s && s.nameOv) || (s && s.name) || ""; };
  window.svcSid  = function (s) { return (s && s.sidOv)  || (s && s.id)   || ""; };

  // getElementById shortcut used by the page modules.
  window.$ = function (id) { return document.getElementById(id); };

  // Convert dotted-quad IP to uint32 for stable sort comparisons.
  window.ipToNum = function (ip) {
    const p = (ip || "").split(".");
    if (p.length !== 4) return 0;
    return ((+p[0]) << 24 | (+p[1]) << 16 | (+p[2]) << 8 | (+p[3])) >>> 0;
  };

  // Destination-IP / port validation + duplicate detection. Shared by the Output
  // page (MPTS streams) and the Processing page (SPTS output fields) so both
  // agree on what counts as a valid stream destination. The headend streams to
  // either unicast or multicast targets, so any routable IPv4 destination is
  // accepted — not just the 224–239 multicast range.
  window.isValidDestIp = function (v) {
    if (typeof v !== "string") return false;
    const s = v.trim();
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(s)) return false;
    const o = s.split(".").map((x) => parseInt(x, 10));
    if (o.some((x) => x < 0 || x > 255)) return false;
    // First octet 0 ("this network"), 127 (loopback) and 240+ (reserved/experimental,
    // incl. 255.255.255.255 limited broadcast) are never valid stream destinations.
    if (o[0] === 0 || o[0] === 127 || o[0] >= 240) return false;
    // 224.0.0.0/24 is reserved for link-local multicast control protocols.
    if (o[0] === 224 && o[1] === 0 && o[2] === 0) return false;
    return true;
  };
  window.isValidPort = function (v) {
    const n = +v;
    return isFinite(n) && Math.floor(n) === n && n >= 1234 && n <= 65535;
  };
  // The combined EIT multicast of one headend (SPTS only, set up on Processing's EIT card), or
  // null if it is off. Shown as a read-only row that links there; not part of outputStreams().
  window.combinedEit = function (cfg) {
    const cm = cfg.output.tstype === "spts" && cfg.sipsi?.eit?.combinedMulticast;
    if (!cm || !cm.enabled) return null;
    return {
      hid: cfg.hid, ip: cm.destIp || "—", port: cm.destPort || "—",
      href: `tsprocessing.html?he=${cfg.hid}&sec=services&advanced=eit`,
    };
  };

  // Row selection by click, Shift = range from the last picked row (Programs, LCN, SPTS output).
  // `selection` = Set of row keys, `order()` = selectable keys as the table shows them.
  window.rowPicker = function (selection, order) {
    let last = null;
    return {
      pick(key, ev) {
        if (ev?.shiftKey && last) {
          const keys = order(), a = keys.indexOf(last), b = keys.indexOf(key);
          if (a >= 0 && b >= 0) {
            keys.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((k) => selection.add(k));
            return;
          }
        } else last = key;
        if (!selection.delete(key)) selection.add(key);
      },
      reset() { last = null; },
    };
  };

  // Address of a device (not multicast).
  window.isHostIp = function (v) {
    const p = String(v).split(".");
    return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255) && +p[0] > 0 && +p[0] < 224;
  };
  // A whole number within the field's min/max. Not el.validity: that calls every disabled field valid.
  window.numberInRange = function (el) {
    const v = el.value.trim(), n = +v;
    return v !== "" && Number.isInteger(n) && (el.min === "" || n >= +el.min) && (el.max === "" || n <= +el.max);
  };
  // Gate for an Apply: marks invalid fields, says so and focuses the first one. Locked and hidden
  // fields don't count.
  window.checkFields = function (fields, isValid = window.numberInRange) {
    const bad = [...fields].filter((el) => {
      const wrong = !el.matches(":disabled, [readonly]") && !el.closest("[hidden], .d-none") && !isValid(el);
      el.classList.toggle("is-invalid", wrong);
      if (wrong) el.addEventListener("input", () => el.classList.remove("is-invalid"), { once: true });
      return wrong;
    });
    if (!bad.length) return true;
    bad[0].focus();
    window.showToast(window.t("Fix invalid values before applying"), { variant: "warning" });
    return false;
  };
  // "Unsaved changes" question; resolves true to go on and drop them. Takes i18n keys.
  window.confirmDiscard = function (message, confirmText = "Discard", cancelText = "Cancel") {
    return window.confirmDialog({
      title: window.t("Unsaved changes"),
      message: window.t(message),
      confirmText: window.t(confirmText),
      cancelText: window.t(cancelText),
      variant: "warning",
    });
  };
  window.findDuplicates = function (arr) {
    const count = {}, dups = {};
    arr.forEach((v) => { count[v] = (count[v] || 0) + 1; });
    for (const k in count) if (count[k] > 1) dups[k] = true;
    return dups;
  };

  // Signal level color by DVB standard — returns 'ok' | 'warn' | 'err'.
  // Thresholds reflect AXING-validated targets
  // for the MIP 16-06 input stage, not a generic DVB-spec read.
  window.levelColor = function (level, inputType) {
    if (inputType === "DVB-C") {
      if (level < 50 || level > 85) return "err";
      if (level < 55 || level > 80) return "warn";
      return "ok";
    }
    if (inputType === "DVB-T/T2") {
      if (level < 35 || level > 80) return "err";
      if (level < 45 || level > 70) return "warn";
      return "ok";
    }
    if (level < 40 || level > 90) return "err";
    if (level <= 50 || level >= 85) return "warn";
    return "ok";
  };

  // MER color (dB) by DVB standard. Satellite: <9 err, 9–12 warn. Cable and terrestrial
  // use denser modulation and need more; their limits are assumed for 256-QAM.
  window.merColor = function (mer, inputType) {
    const [err, warn] = inputType === "DVB-C" ? [28, 32] : inputType === "DVB-T/T2" ? [20, 24] : [9, 12];
    if (mer < err) return "err";
    if (mer <= warn) return "warn";
    return "ok";
  };

  // === Sort + badge helpers ========================================================
  // Three-state column sort: {col, dir} where dir is 'asc'|'desc'|null.
  // cycleSort: other col → asc; same+asc → desc; same+desc → original.
  window.cycleSort = function (state, col) {
    if (!state || state.col !== col) return { col: col, dir: "asc" };
    if (state.dir === "asc") return { col: col, dir: "desc" };
    return { col: null, dir: null };
  };
  // sortIndicator: HTML for the header arrow — ↕ inactive, ↑ asc, ↓ desc.
  // compareBy: comparator factory. getValue(item)→string|number; strings via localeCompare.
  window.compareBy = function (getValue, dir) {
    const mul = dir === "desc" ? -1 : 1;
    return function (a, b) {
      const va = getValue(a), vb = getValue(b);
      if (typeof va === "string" || typeof vb === "string") {
        return mul * String(va == null ? "" : va).localeCompare(String(vb == null ? "" : vb));
      }
      return mul * (((+va) || 0) - ((+vb) || 0));
    };
  };


  // Coarse service-type label + color for the program-name sub-line, shared by
  // the TS-Processing grid (mip.processing.js) and the Input services list
  // (mip.input.js). TV = normal text colour, Radio = svc-radio (steelblue),
  // Data = svc-data (purple), anything else = dimmed grey ("Unknown").
  window.svcTypeMeta = function (svc) {
    const type = (svc && svc.type) || "TV";
    if (type === "TV") return { label: window.t("TV"), cls: "" };
    if (type === "Radio") return { label: window.t("Radio"), cls: "text-azure" };
    if (type === "Data") return { label: window.t("Data"), cls: "text-purple" };
    return { label: window.t("Unknown"), cls: "text-secondary" };
  };
  // Encryption sub-label: FTA = success (green), CA = error (red).
  window.svcCryptMeta = function (svc) {
    return svc && svc.crypt === "CA"
      ? { label: window.t("CA"), cls: "text-danger" }
      : { label: window.t("FTA"), cls: "text-success" };
  };

  // Encryption table-column cell: plain "CA" / "FTA", as in the Programs table.
  window.svcCryptCell = function (svc) {
    return window.svcCryptMeta(svc).label;
  };

  // Output rate of a modulator in Mbps, as text with one decimal. VBR: sum of
  // the services (no padding); CBR auto: services + SI/PSI overhead + ~5% null
  // padding + PCR; CBR: user-defined fixed rate. `payload` = sum of services.
  window.mptsOutputBitrate = function (m, payload) {
    if (m.rate === "CBR") return (+m.cbr || 0).toFixed(1);
    if (m.rate === "VBR") return (+payload || 0).toFixed(1);
    if (!payload) return "0.0";
    const sipsiOverhead = 0.8;
    const nullPadding = payload * 0.05;
    const pcrOverhead = 0.1;
    return (payload + sipsiOverhead + nullPadding + pcrOverhead).toFixed(1);
  };

  // Transmodulator mode sends the tuner's whole TS unchanged, so modulator n
  // carries the transponder's rate (tables and null packets included). Returns
  // Mbps, or null if the mode is off or the rate is unknown.
  window.transmodBitrate = function (cfg, n) {
    const tc = cfg.tuners[String(n)];
    if (cfg.output.tstype !== "mpts" || tc?.mode !== "transmod" || tc.inputSignal === "off") return null;
    return +MipConfig.loadScan(cfg.hid, n)?.br || null;
  };

  // Every output of one headend, the one rule for "on", rate and destination:
  // the selected programs (SPTS) or the modulators (MPTS). `src` = the service or
  // modulator itself; `on` = switched on with a complete destination; `br` = Mbps
  // on the wire, 0 while off; `tuner` (SPTS) / `programs` (MPTS, count).
  window.outputStreams = function (cfg) {
    const on = (o, sw) => sw !== false && window.isValidDestIp(o.ip) && window.isValidPort(o.port);
    const svcs = [];
    for (let ti = 1; ti <= MipConfig.tunerCount(cfg.hid); ti++) {
      (cfg.services[ti] || []).forEach((src) => { if (src.select) svcs.push({ src, tuner: ti }); });
    }
    if (cfg.output.tstype === "spts") {
      return svcs.map(({ src, tuner }) => {
        const sends = on(src, src.streamOn);
        return { src, tuner, on: sends, br: sends ? src.br || 0 : 0 };
      });
    }
    return (cfg.mpts || []).map((src) => {
      const own = svcs.filter((x) => x.src.mpts === src.id);
      const sends = on(src, src.active);
      const payload = own.reduce((sum, x) => sum + (x.src.br || 0), 0);
      const whole = window.transmodBitrate(cfg, src.id);
      return { src, programs: own.length, on: sends, br: sends ? whole ?? +window.mptsOutputBitrate(src, payload) : 0 };
    });
  };
  // Duplicate destinations: how many outputs that are on send to each destKey, over
  // all given headends (one network). An output without IP or port never counts.
  // `skip` = Set of services / modulators to leave out.
  window.destKey = (o) => o.ip + ":" + o.port;
  window.destCounts = function (cfgs, skip) {
    const counts = {};
    cfgs.flatMap(window.outputStreams).forEach(({ src, on }) => {
      if (!on || (skip && skip.has(src))) return;
      const key = window.destKey(src);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  };

  // Fill-rate / capacity bar. `used` = current Mbps. With a configured `cap`
  // (CBR) the bar fills against it and overflow is red; otherwise it fills
  // against 60 Mbps and the tone follows the ~50 Mbps a DVB-C 256QAM channel
  // Minimal HTML-escape for string-concat into innerHTML.
  const _HTML_ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  window.escapeHtml = function (s) {
    if (s == null) return "";
    return String(s).replace(/[&<>"']/g, (ch) => _HTML_ESC[ch]);
  };

  // localStorage with quota handling. Returns true on success, false on
  // quota exceeded — caller decides whether to retry, drop data, or toast.
  // The label is surfaced in the user-facing toast on failure.
  window.safeLocalStorageSet = function (key, value, label) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      const msg = "localStorage quota exceeded for " + (label || key);
      if (typeof window.showToast === "function") {
        window.showToast(msg, { variant: "error" });
      }
      if (typeof window.addLog === "function") {
        window.addLog("err", msg);
      }
      return false;
    }
  };

  // Safe localStorage JSON read — counterpart to safeLocalStorageSet. Returns
  // the parsed value, or `fallback` when the key is missing/empty or holds
  // corrupt JSON (partial write from another tab, hostile extension, etc.).
  window.safeLoad = function (key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  };

  // Live log ring buffer in localStorage('mip-log'), max 200 entries.
  // Lines are pre-formatted text: 'YYYY-MM-DD HH:MM:SS  [LEVEL]  message'.
  const LOG_KEY = "mip-log";
  const LOG_MAX = 200;
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function logTimestamp() {
    const d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }
  function logLevelTag(level) {
    if (level === "warn") return "[WARN ]";
    if (level === "err")  return "[ERR  ]";
    return "[INFO ]";
  }
  window.addLog = function (level, msg) {
    let entries = window.safeLoad(LOG_KEY, []);
    if (!Array.isArray(entries)) entries = [];
    entries.push(logTimestamp() + "  " + logLevelTag(level) + "  " + msg);
    if (entries.length > LOG_MAX) entries = entries.slice(-LOG_MAX);
    // Use direct setItem here (not safeLocalStorageSet) — log writes are
    // best-effort. If quota is exceeded the log line is dropped silently to
    // avoid an addLog/showToast/addLog feedback loop.
    try { localStorage.setItem(LOG_KEY, JSON.stringify(entries)); } catch (e) {}
  };
  window.getLiveLogs = function () {
    const entries = window.safeLoad(LOG_KEY, []);
    return Array.isArray(entries) ? entries : [];
  };
  // === Headends ===================================================================
  window.hasMultipleHeadends = () => window.MipConfig.headends().length > 1;

  // "D-2 · MIP 16-06 · 192.168.0.41" for selects and titles.
  // The one short form for a device, in tables, selects and titles.
  window.headendTag = (h) => "D-" + h;   // same in every language (also stored in log texts)
  // Short form of a tuner by running id: "T3", with several devices "D-2 · T3".
  window.tunerTag = (id) => (window.hasMultipleHeadends() ? window.headendTag(window.MipConfig.hidOf(id)) + " · " : "") +
    "T" + window.MipConfig.numOf(id);

  window.headendLabel = function (h) {
    const i = window.MipConfig.info(h);
    return window.headendTag(h) + " · " + i.name + " · " + i.ip;
  };

  // The tag for the Device column of program and rail tables;
  // name and IP in the tooltip.
  window.deviceChip = function (h) {
    return `<span class="text-nowrap" title="${window.escapeHtml(window.headendLabel(h))}">${window.headendTag(h)}</span>`;
  };

  // Trigger a browser download of arbitrary content as a file. Wraps the
  // Blob → createObjectURL → click → revokeObjectURL pattern; the revoke is
  // mandatory (without it every download leaks an ObjectURL until page reload).
  // Revoke is deferred to the next tick: Firefox has historically aborted the
  // download when the ObjectURL is revoked synchronously before its network
  // layer reads the blob. setTimeout(0) lets the click dispatch settle first.
  window.downloadBlob = function (content, filename, mime) {
    const blob = new Blob([content], { type: mime || "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };

  // === Leave-page guard ============================================================
  // When the user has unsaved changes on a Configuration page (Input /
  // Processing / Output), warn before navigating away. Two paths:
  //
  //   1) In-app navigation via <a href> click → intercept on capture phase
  //      and show a confirmDialog. On "Leave": clear the flag and follow the
  //      link. On "Stay": preventDefault, user stays.
  //
  //   2) Hard navigation (browser reload, tab close, address bar) →
  //      beforeunload returns a non-empty value, browser shows its native
  //      "Leave site?" dialog (custom text isn't supported in modern
  //      browsers, but the prompt fires).
  //
  // Same-pathname links (sub-section tab switches via ?sec=…) are skipped
  // because they don't actually leave the page — the action-bar stays
  // mounted and the dirty state persists across the in-page sub-nav.
  window.MIP_DIRTY = window.MIP_DIRTY || false;

  document.addEventListener("click", async (ev) => {
    if (!window.MIP_DIRTY) return;
    const a = ev.target.closest("a[href]");
    if (!a) return;
    if (a.target === "_blank") return;                     // new tab — current page stays
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") ||
        href.startsWith("javascript:") || href.startsWith("mailto:")) return;
    let url;
    try { url = new URL(a.href, window.location.href); }
    catch (e) { return; }
    if (url.origin !== window.location.origin) return;     // external — let browser handle
    if (url.pathname === window.location.pathname) return; // same page, sub-section switch
    ev.preventDefault();
    if (await window.confirmDiscard("Discard unsaved changes and leave this page?", "Leave")) {
      window.MIP_DIRTY = false;
      window.location.href = a.href;
    }
  }, true);   // capture phase so we beat renderTabs' own click handlers if needed

  window.addEventListener("beforeunload", (ev) => {
    if (!window.MIP_DIRTY) return;
    ev.preventDefault();
    ev.returnValue = "";   // legacy spec, still needed for Chromium
  });
  // A scan result counts as received unless it says otherwise: Locked / Not locked are the only two.
  window.isLocked = (status) => !!status && status !== "Not locked";

  // === Health checks ==============================================================
  // Transponder identity of a tuner ("" = none): two tuners with the same key
  // receive the same multiplex. Satellite position counts only behind a switch.
  window.transponderKey = function (tc) {
    if (!tc || tc.inputSignal === "off" || !tc.freq) return "";
    const sat = tc.inputSignal === "DVB-S/S2/S2X";
    return [tc.inputSignal, tc.freq, sat ? tc.pol : "",
      sat && tc.lnbMode !== "legacy" ? tc.diseqcSat : "", tc.isi || 0, tc.plp || 0].join("|");
  };

  // Every finding over all headends, the one rule for the Overview and the header
  // pip. `cfgs` = configs with services built, all headends (checks are network-wide).
  // One entry per kind of finding, whatever the number of places:
  // [{ level: "err"|"warn", hids, text, href (first place) }], errors first.
  window.siteIssues = function (cfgs) {
    const M = window.MipConfig, t = window.t;
    const found = {};
    const add = (level, kind, hids, href) => {
      const i = found[kind] || (found[kind] = { level, hids: [], text: t(kind), href });
      if (level === "err") i.level = level;
      hids.forEach((h) => { if (!i.hids.includes(h)) i.hids.push(h); });
    };
    const dests = {}, xps = {}, nits = [];

    cfgs.forEach((cfg) => {
      const h = cfg.hid;
      let enabled = 0, unlocked = [];
      for (let n = 1; n <= M.tunerCount(h); n++) {
        const tc = cfg.tuners[String(n)];
        if (!tc || tc.inputSignal === "off") continue;
        enabled++;
        if (!window.isLocked(M.loadScan(h, n)?.signal?.status)) unlocked.push(n);
        const key = window.transponderKey(tc);
        if (key) (xps[key] = xps[key] || []).push({ h, n });
      }
      if (unlocked.length) {
        add(unlocked.length === enabled ? "err" : "warn", "Inputs without signal", [h], "inputrf.html?he=" + h + "&tuner=" + unlocked[0]);
      }
      if (Object.values(M.loadCam(h).slots).some((s) => s && s.status === "error")) {
        add("err", "CAM module error", [h], "maintenance.html?he=" + h + "&area=cam&sec=services");
      }
      if (Object.keys(M.orphanDecrypts(cfg)).length) {
        add("warn", "Decrypted program is not in the output", [h], "maintenance.html?he=" + h + "&area=cam&sec=services");
      }

      const spts = cfg.output.tstype === "spts";
      let total = 0;
      window.outputStreams(cfg).forEach(({ src, tuner, on, br }) => {
        if (!on) return;
        total += br;
        const href = "outputip.html?sec=streams&highlight=" + (spts ? "spts_" + M.runId(h, tuner) + "_" + src.id : "mpts_" + M.runId(h, src.id));
        const key = window.destKey(src);
        (dests[key] = dests[key] || []).push({ h, href });
        if (spts || src.rate !== "CBR") return;
        let payload = 0;
        for (let n = 1; n <= M.tunerCount(h); n++) {
          (cfg.services[n] || []).forEach((s) => { if (s.select && s.mpts === src.id) payload += s.br || 0; });
        }
        if ((window.transmodBitrate(cfg, src.id) ?? payload) > (+src.cbr || 0)) {
          add("err", "Programs exceed the CBR rate", [h], href);
        }
      });
      const max = M.MODELS[M.model(h)].maxMbps;
      if (total > max) {
        add("err", "IP output overloaded", [h], "outputip.html?sec=streams");
      }
      // Only headends that send a NIT take part in the comparison (SPTS has none).
      if (!spts) {
        const nit = (cfg.sipsi && cfg.sipsi.nit) || {};
        const manual = nit.mode === "manual";
        nits.push({ h, name: nit.netname || "", nid: manual ? String(nit.netid) : "Auto" });
      }
    });

    Object.keys(dests).forEach((key) => {
      const list = dests[key];
      if (list.length < 2) return;
      add("err", "Duplicate destinations on output", list.map((x) => x.h), list[0].href);
    });
    Object.values(xps).forEach((list) => {
      if (list.length < 2) return;
      add("warn", "Same transponder on several tuners", list.map((x) => x.h), "inputrf.html?he=" + list[1].h + "&tuner=" + list[1].n);
    });
    if (new Set(nits.map((n) => n.name + "\n" + n.nid)).size > 1) {
      add("err", "NIT differs between devices", nits.map((n) => n.h), "tsprocessing.html?he=" + nits[1].h + "&sec=services");
    }
    return Object.values(found).sort((a, b) => (a.level === "err" ? 0 : 1) - (b.level === "err" ? 0 : 1));
  };

  // === System status indicator ====================================================
  // Worst finding of siteIssues(), shown as the pip in the header.
  window.updateSystemStatus = function () {
    const M = window.MipConfig;
    if (!M) return;
    const issues = window.siteIssues(M.headends().map((h) => M.buildServicesFromScan(M.load(h))));
    const status = issues.length ? issues[0].level : "ok";
    document.querySelectorAll("[data-sys-header-pip]").forEach((pip) => {
      pip.classList.remove("bg-success", "bg-warning", "bg-danger");
      pip.classList.add(status === "err" ? "bg-danger" : status === "warn" ? "bg-warning" : "bg-success");
    });
  };

  // Cross-tab sync: any localStorage write that affects status (mip-tuner-N,
  // mip-cam, mip-config) re-evaluates.
  window.addEventListener("storage", (e) => {
    if (!e.key) return;
    if (/^mip-(tuner|cam|config|site)/.test(e.key)) {
      window.updateSystemStatus();
    }
  });
})();
