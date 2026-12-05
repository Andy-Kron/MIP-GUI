// Shared configuration module — central config object in localStorage('mip-config')
// Contains ALL device configuration: tuners, services, output, network, cam, sipsi.
// Scan data (mip-tuner-N) remains separate (runtime data, not configuration).
//
// services[tuner][] = all received services (input side)
// spts[]            = SPTS output stream assignments (references services by tuner+sid)
// mpts[]            = MPTS modulator definitions

var MipConfig = (function() {
  var STORAGE_KEY = 'mip-config';

  /* Device dimensions — MIP 16-06 (16 tuner inputs, 16 MPTS modulators,
     6 CI/CAM slots). Every tuner/modulator loop references these instead of
     a bare literal, so a future variant is a one-line change here. */
  var TUNER_COUNT = 16;
  var MPTS_COUNT = 16;

  /* Two-tab race detection: track the mtime this tab last loaded/saved.
     If another tab writes in between, save() warns but proceeds — user's
     current edit is preserved, they can reload to reconcile. */
  var _seenMtime = null;

  /* Default tuner config (all 16 identical) */
  var TUNER_EMPTY = {
    inputSignal: 'off',
    // Remembers the last concrete signal type while inputSignal is 'off' —
    // Input's Tuner-settings fieldsets stay visible (disabled, not hidden)
    // for an off tuner and need to know which field set to show.
    lastSignalType: 'DVB-S/S2/S2X',
    lofLow: 9750, lofHigh: 10600,
    lnbMode: 'legacy', diseqcSat: '1',
    jessUb: 1, jessFreq: 975, lnbVoltage: 'On',
    freq: 0, pol: 'H', plsMode: 'None', plsCode: 0, isi: 0, plp: 0
  };

  /* Convert resolution string + type to DVB service type decimal */
  function toServiceType(type, resolution) {
    if (type === 'Radio') return 2;
    if (type === 'Data') return 12;
    var res = (resolution || '').toUpperCase();
    if (res === 'UHD' || res === '4K' || res === '2160P') return 31;
    if (res === 'HD' || res === '1080I' || res === '1080P' || res === '720P') return 25;
    return 1; // SD default
  }

  /* Convert DVB service type decimal to display label */
  function serviceTypeLabel(st) {
    if (st === 2) return 'Radio';
    if (st === 12) return 'Data';
    if (st === 25) return 'HD';
    if (st === 31) return 'UHD';
    return 'SD';
  }

  /* Map an lnbMode key to its English display label (also the i18n key —
     callers wrap the result in t()). 'legacy' and any unknown mode fall
     back to 'Legacy (LNB)'. */
  function lnbModeLabel(mode) {
    switch (mode) {
      case 'diseqc':          return 'DiSEqC';
      case 'en50494-axing':   return 'Unicable 1 (AXING)';
      case 'en50607-axing':   return 'Unicable 2 (AXING)';
      case 'en50607-sky':     return 'Unicable 2 (Sky Italia)';
      case 'unicable-custom': return 'Unicable (custom)';
      default:                return 'Legacy (LNB)';
    }
  }

  /* Build a fresh { "1": {…}, …, "N": {…} } tuner map from TUNER_EMPTY. */
  function buildDefaultTuners() {
    var o = {};
    for (var i = 1; i <= TUNER_COUNT; i++) o[String(i)] = JSON.parse(JSON.stringify(TUNER_EMPTY));
    return o;
  }

  /* Build a fresh { "1": pid, …, "N": pid } per-tuner PID remap table, used by
     sipsi.eit.tunerPids (default 18) and sipsi.sdt.tunerPids (default 17). */
  function buildDefaultTunerPids(defaultPid) {
    var o = {};
    for (var i = 1; i <= TUNER_COUNT; i++) o[String(i)] = defaultPid;
    return o;
  }

  var DEFAULTS = {
    device: {
      name: 'MIP 16-06',
      cooling: 'standard'
    },
    tuners: buildDefaultTuners(),
    output: {
      tstype: 'spts',
      tsip: 7,
      sap: { enabled: false, interval: 300 }
    },
    services: {},
    // externalServices: user-curated entries from other headends that should
    // appear in the LCN channel list alongside the scanned services. Each
    // entry: { id, lcn, name, type, serviceType, sid, tsId, onId, source }.
    // No tuner ownership — these are pure LCN-list additions.
    externalServices: [],
    // lcnOrder: manual row sequence for the LCN tab — array of row-keys
    // (T<n>_<sid> for internal services, ext-<uid> for external entries).
    // null means natural order (collectLcnEntries default: tuner-then-external).
    // Drag-and-drop on the LCN tab populates this; entries added after a save
    // are appended at the end of the next render. Cleared together with the
    // rest of the config on Discard via load() → save() flow.
    lcnOrder: null,
    spts: [],
    mpts: [],
    cam: {
      pidSettings: {}
    },
    sipsi: {
      // source: 'default' (relay each tuner's own EIT, PID 18, remappable per
      // tuner via tunerPids) or 't<N>' (relay tuner N's EIT schedule through
      // to a single modulator, chosen via modOverride).
      eit: { source: 'default', tunerPids: buildDefaultTunerPids(18), modOverride: 'default', combinedMulticast: { enabled: false, destIp: '', destPort: 0 } },
      sdt: { tunerPids: buildDefaultTunerPids(17) },
      nit: {
        netid: 0,
        netname: '',
        modulators: {}
      },
      unrefPids: []
    },
    network: {
      eth1: { dhcp: false, ip: '192.168.0.31', mask: '255.255.255.0', gw: '192.168.0.1', dns1: '8.8.8.8', dns2: '8.8.4.4' },
      eth2: { dhcp: false, ip: '10.1.1.51', mask: '255.255.0.0', gw: '10.1.1.1', dns1: '8.8.8.8', dns2: '8.8.4.4' },
      snmp: { enabled: false, version: 'v1 / v2c', readCommunity: 'public', rwCommunity: 'private', trapHost: '', trapPort: 162 },
      smartportal: { username: 'support@axing.com', key: 'SP-2026-AXFF-0000', location: 'Hotel Ramsen', country: 'CH', town: 'Ramsen', postal: '8262', support: true }
    }
  };

  /* Keys that must never be copied from an overlay — prototype-pollution guard. */
  var FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];

  /* Deep merge: base gets overwritten by overlay where overlay has values */
  function deepMerge(base, overlay) {
    if (!overlay || typeof overlay !== 'object') return base;
    var result = {};
    for (var k in base) {
      if (base.hasOwnProperty(k)) {
        if (FORBIDDEN_KEYS.indexOf(k) !== -1) continue;
        if (overlay.hasOwnProperty(k)) {
          if (Array.isArray(base[k])) {
            result[k] = overlay[k];
          } else if (typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) {
            result[k] = deepMerge(base[k], overlay[k]);
          } else {
            result[k] = overlay[k];
          }
        } else {
          result[k] = base[k];
        }
      }
    }
    for (var k2 in overlay) {
      if (overlay.hasOwnProperty(k2) && !base.hasOwnProperty(k2)) {
        if (FORBIDDEN_KEYS.indexOf(k2) !== -1) continue;
        result[k2] = overlay[k2];
      }
    }
    return result;
  }

  function initMpts() {
    var arr = [];
    for (var i = 1; i <= MPTS_COUNT; i++) arr.push({id:i, ip:'239.1.1.'+i, port:1234, proto:'UDP', rate:'CBR auto', cbr:38, srcPort:1000, active:false, alias:''});
    return arr;
  }

  /* ── SPTS split/merge ──
     On disk: services have no ip/port/proto/streamOn — those live in spts[].
     In memory: services carry ip/port/proto/streamOn for code convenience.
     splitSpts() extracts them before save, mergeSpts() reattaches after load. */

  function splitSpts(cfg) {
    var spts = [];
    for (var tk in cfg.services) {
      (cfg.services[tk] || []).forEach(function(s) {
        if (s.ip || s.port || s.proto || s.streamOn !== undefined) {
          spts.push({ tuner: +tk, sid: s.id, ip: s.ip || '', port: s.port || 0, proto: s.proto || 'UDP', streamOn: s.streamOn !== undefined ? s.streamOn : false, tsId: s.tsId || 0, onId: s.onId || 0 });
        }
        // Remove output fields from service
        delete s.ip;
        delete s.port;
        delete s.proto;
        delete s.streamOn;
      });
    }
    cfg.spts = spts;
    return cfg;
  }

  function mergeSpts(cfg) {
    if (!cfg.spts || !cfg.spts.length) return cfg;
    // Build lookup: "tuner_sid" → spts entry
    var lookup = {};
    cfg.spts.forEach(function(sp) {
      lookup[sp.tuner + '_' + sp.sid] = sp;
    });
    // Merge into services
    for (var tk in cfg.services) {
      (cfg.services[tk] || []).forEach(function(s) {
        var sp = lookup[tk + '_' + s.id];
        if (sp) {
          s.ip = sp.ip;
          s.port = sp.port;
          s.proto = sp.proto;
          s.streamOn = sp.streamOn;
        }
      });
    }
    return cfg;
  }

  /* Load config from localStorage, merged with defaults */
  function load() {
    var raw = localStorage.getItem(STORAGE_KEY);
    var stored = null;
    if (raw) { try { stored = JSON.parse(raw); } catch (e) { stored = null; } }
    var cfg = deepMerge(DEFAULTS, stored || {});
    if (!cfg.mpts || !cfg.mpts.length) cfg.mpts = initMpts();
    for (var t = 1; t <= TUNER_COUNT; t++) {
      var k = String(t);
      if (!cfg.services[k]) cfg.services[k] = [];
    }
    for (var t2 = 1; t2 <= TUNER_COUNT; t2++) {
      var k2 = String(t2);
      if (!cfg.tuners[k2]) cfg.tuners[k2] = JSON.parse(JSON.stringify(TUNER_EMPTY));
    }
    // Merge spts into services for in-memory use
    cfg = mergeSpts(cfg);
    _seenMtime = cfg.mtime || 0;
    ensureCamSeed();
    return cfg;
  }

  /* Read {tsId, onId} for a tuner.
     Primary source: the raw mip-tuner-N scan payload.
     Fallback: the first service cached in cfg.services[tN] (same values,
     copied there by buildServicesFromScan). */
  function getTunerScanIds(tN, cfg) {
    var raw = localStorage.getItem('mip-tuner-' + tN);
    if (raw) { try { var s = JSON.parse(raw); return {tsId: s.tsId || 0, onId: s.onId || 0}; } catch(e) {} }
    if (cfg) {
      var svcs = cfg.services[String(tN)] || cfg.services[tN] || [];
      if (svcs.length > 0 && svcs[0].tsId !== undefined) return {tsId: svcs[0].tsId || 0, onId: svcs[0].onId || 0};
    }
    return {tsId: 0, onId: 0};
  }

  /* Resolve the effective {tsId, onId} for an MPTS modulator.
     Walks all tuners to find the first one with a selected service assigned
     to this modulator, reads that tuner's scan IDs, then applies any NIT
     per-modulator manual overrides from cfg.sipsi.nit.modulators. */
  function resolveMptsIds(cfg, mptsId) {
    var base = {tsId: 0, onId: 0};
    for (var t = 1; t <= TUNER_COUNT; t++) {
      var svcs = cfg.services[String(t)] || cfg.services[t] || [];
      if (svcs.some(function(s) { return s.select && s.mpts === mptsId; })) {
        base = getTunerScanIds(t, cfg);
        break;
      }
    }
    var mods = cfg.sipsi && cfg.sipsi.nit && cfg.sipsi.nit.modulators || {};
    var modCfg = mods[String(mptsId)];
    if (modCfg) {
      if (modCfg.tsid && modCfg.tsid.mode === 'manual') base.tsId = modCfg.tsid.val || 0;
      if (modCfg.onid && modCfg.onid.mode === 'manual') base.onId = modCfg.onid.val || 0;
    }
    return base;
  }

  /* Compute effective tsId/onId for each MPTS modulator */
  function enrichMptsIds(cfg) {
    var mods = cfg.sipsi && cfg.sipsi.nit && cfg.sipsi.nit.modulators || {};
    (cfg.mpts || []).forEach(function(m) {
      // Base: find first assigned service's tsId/onId
      var baseTs = 0, baseOn = 0;
      for (var tk in cfg.services) {
        var found = false;
        (cfg.services[tk] || []).forEach(function(s) {
          if (!found && s.select && s.mpts === m.id) {
            baseTs = s.tsId || 0;
            baseOn = s.onId || 0;
            found = true;
          }
        });
        if (found) break;
      }
      // Apply NIT per-modulator overrides
      var modCfg = mods[String(m.id)];
      if (modCfg) {
        if (modCfg.tsid && modCfg.tsid.mode === 'manual') baseTs = modCfg.tsid.val || 0;
        if (modCfg.onid && modCfg.onid.mode === 'manual') baseOn = modCfg.onid.val || 0;
      }
      m.tsId = baseTs;
      m.onId = baseOn;
    });
    return cfg;
  }

  /* Save config to localStorage — splits spts out of services, enriches mpts.
     Returns true on success, false if the write failed (e.g. quota exceeded).
     Detects concurrent writes from another tab: saves anyway (user's intent wins)
     but surfaces a warn toast + log entry so the user knows to reload. */
  function save(cfg) {
    // Stale-write detection: compare stored mtime against what we loaded
    var storedMtime = 0;
    try {
      var existing = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (existing && existing.mtime) storedMtime = existing.mtime;
    } catch (e) {}
    var stale = _seenMtime !== null && storedMtime > _seenMtime;

    cfg.mtime = Date.now();
    var toSave = JSON.parse(JSON.stringify(cfg));
    toSave = splitSpts(toSave);
    toSave = enrichMptsIds(toSave);

    var setter = window.safeLocalStorageSet;
    var ok = setter
      ? setter(STORAGE_KEY, JSON.stringify(toSave), 'device config')
      : (function() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave)); return true; } catch (e) { return false; } })();

    if (ok) {
      _seenMtime = cfg.mtime;
      if (stale) {
        var tr = window.t || function(k) { return k; };
        var msg = tr('Another session saved changes meanwhile — reload other tabs to reconcile.');
        if (window.showToast) window.showToast(msg, { variant: 'warning', duration: 5000 });
        if (window.addLog) window.addLog('warn', 'Overwrote concurrent changes from another tab/session');
      }
    }
    return ok;
  }

  /* Export config as JSON string (for download) — with spts split */
  function exportJson(cfg) {
    var toExport = JSON.parse(JSON.stringify(cfg));
    toExport = splitSpts(toExport);
    toExport = enrichMptsIds(toExport);
    return JSON.stringify(toExport, null, 2);
  }

  /* Recursively sanitize a parsed-JSON value before it touches deepMerge.
   * Defense-in-depth on the import boundary:
   *   - drops prototype-pollution keys (__proto__ / constructor / prototype)
   *   - caps nesting depth and array/object sizes (DoS guard)
   *   - strips angle-brackets + control chars from all strings — no legit
   *     config string (IP, name, alias, community, SID) needs them, and it
   *     neutralizes HTML injection at the data layer on top of escape-on-render
   * Throws on limit violation → importJson catches → import fails as a whole. */
  var MAX_IMPORT_DEPTH = 12;
  var MAX_ARRAY_LEN = 5000;
  var MAX_OBJECT_KEYS = 5000;
  function sanitizeImport(value, depth) {
    if (depth > MAX_IMPORT_DEPTH) throw new Error('import nesting too deep');
    if (typeof value === 'string') {
      // strip < > and ASCII control chars (keep \t \n)
      return value.replace(/[<>]/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
    }
    if (Array.isArray(value)) {
      if (value.length > MAX_ARRAY_LEN) throw new Error('import array too large');
      return value.map(function (v) { return sanitizeImport(v, depth + 1); });
    }
    if (value && typeof value === 'object') {
      var keys = Object.keys(value);
      if (keys.length > MAX_OBJECT_KEYS) throw new Error('import object too large');
      var clean = {};
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (FORBIDDEN_KEYS.indexOf(k) !== -1) continue;
        clean[k] = sanitizeImport(value[k], depth + 1);
      }
      return clean;
    }
    // number, boolean, null — pass through
    return value;
  }

  /* Type-check + sanitize an imported config. Returns a clean object, or
   * null if the input is not a usable config (rejected as a whole). */
  function validateImport(imported) {
    if (typeof imported !== 'object' || imported === null || Array.isArray(imported)) return null;
    try {
      return sanitizeImport(imported, 0);
    } catch (e) {
      return null;
    }
  }

  /* Import config from JSON string, returns config or null on error */
  function importJson(jsonStr) {
    try {
      var imported = JSON.parse(jsonStr);
      var clean = validateImport(imported);
      if (!clean) return null;
      var cfg = deepMerge(DEFAULTS, clean);
      cfg = mergeSpts(cfg);
      return cfg;
    } catch (e) {
      return null;
    }
  }

  /* Build services from scan data */
  var BITRATES = {TV:[3.5,4.2,5.1,6.0,7.3,4.8,5.5,6.8,3.9,4.5], Radio:[0.19,0.22,0.25,0.18], Data:[0.45,0.52,0.38]};

  /* Relative bandwidth weight per DVB serviceType. Used to distribute the
   * transponder's BR across its services so the sum is realistic and fits
   * (with overhead) inside the MPTS reference budget when the TP itself
   * does. Higher = wants more share. UHD ≫ HD > SD > Data > Radio. */
  var SVC_TYPE_WEIGHT = {31: 15, 25: 6, 1: 3, 12: 0.5, 2: 0.25};
  function svcTypeWeight(st) { return SVC_TYPE_WEIGHT[st] || 3; }

  /* Check if tuner is enabled (reads from config) */
  function isTunerEnabled(t) {
    var cfg = load();
    var tc = cfg.tuners[String(t)];
    if (!tc) return false;
    return tc.inputSignal !== 'off';
  }

  function buildServicesFromScan(cfg) {
    var brIdx = {TV:0, Radio:0, Data:0};
    function nextBr(type) { var arr = BITRATES[type] || BITRATES.Data; var i = brIdx[type] || 0; brIdx[type] = i + 1; return arr[i % arr.length]; }

    var scans = {};
    for (var t = 1; t <= TUNER_COUNT; t++) {
      var k = String(t);
      var tc = cfg.tuners[k];
      if (!tc || tc.inputSignal === 'off') { cfg.services[k] = []; continue; }
      var raw = localStorage.getItem('mip-tuner-' + t);
      var scan = null;
      if (raw) { try { scan = JSON.parse(raw); } catch (e) { scan = null; } }
      if (!scan || !scan.services || !scan.services.length) { cfg.services[k] = []; continue; }
      scans[t] = scan;
    }

    var scanIds = {};
    for (var ti = 1; ti <= TUNER_COUNT; ti++) {
      if (scans[ti]) scanIds[ti] = {tsId: scans[ti].tsId || 0, onId: scans[ti].onId || 0};
    }

    // No auto IP/port assignment — services come in with empty ip + port=0.
    // User assigns stream destinations explicitly in Output (per-row or
    // via the Batch Assignment modal). Existing services keep whatever was
    // previously stored (ip/port preserved across re-scans).

    for (var t2 = 1; t2 <= TUNER_COUNT; t2++) {
      var k2 = String(t2);
      if (!scans[t2]) continue;
      var existing = {};
      (cfg.services[k2] || []).forEach(function(s) { existing[s.id] = s; });

      // Per-service br is derived from the transponder's BR (Mbit/s from
      // SAT-DB) distributed by serviceType weight. 95% factor leaves room
      // for SI/PSI + null-packet overhead so a TP that fits MPTS_REF_MBIT
      // also fits after summing the service brs. Falls back to the
      // round-robin BITRATES table when the scan has no BR (BR=0 in some
      // SAT-DB entries). */
      var rawSvcs = scans[t2].services;
      var sts = rawSvcs.map(function(s) {
        return s.serviceType;
      });
      var tpBr = +scans[t2].br || 0;
      var brBudget = tpBr * 0.95;
      var totalWeight = 0;
      if (brBudget > 0) {
        totalWeight = sts.reduce(function(a, st) { return a + svcTypeWeight(st); }, 0);
      }

      cfg.services[k2] = rawSvcs.map(function(s, i) {
        var prev = existing[s.sid];
        var tIds = scanIds[t2] || {tsId: 0, onId: 0};
        var st = sts[i];
        var newBr;
        if (brBudget > 0 && totalWeight > 0) {
          newBr = +((svcTypeWeight(st) / totalWeight) * brBudget).toFixed(1);
        } else {
          newBr = nextBr(s.type || 'TV');
        }
        if (prev) {
          prev.name = s.name;
          prev.type = s.type || 'TV';
          prev.crypt = s.crypt || 'FTA';
          prev.serviceType = st;
          prev.tsId = tIds.tsId;
          prev.onId = tIds.onId;
          prev.br = newBr;
          // Preserve previously-stored output fields; default empty when
          // first encountered. proto stays 'UDP' as the protocol default.
          if (prev.ip === undefined) prev.ip = '';
          if (prev.port === undefined) prev.port = 1234;
          if (prev.proto === undefined) prev.proto = 'UDP';
          if (prev.streamOn === undefined) prev.streamOn = false;
          return prev;
        }
        return {
          id: s.sid, name: s.name, type: s.type || 'TV', crypt: s.crypt || 'FTA',
          serviceType: st, streamOn: false,
          select: 0, decrypt: 0, ip: '', port: 1234, proto: 'UDP',
          mpts: 0, lcn: 0, br: newBr, pids: null,
          tsId: tIds.tsId, onId: tIds.onId
        };
      });
    }
    return cfg;
  }

  /* Build TUNERS array from scan data — only enabled tuners with scan results */
  function loadTuners() {
    var cfg = load();
    var tuners = [];
    for (var t = 1; t <= TUNER_COUNT; t++) {
      var tc = cfg.tuners[String(t)];
      if (!tc || tc.inputSignal === 'off') continue;
      var raw = localStorage.getItem('mip-tuner-' + t);
      var scan = null;
      if (raw) { try { scan = JSON.parse(raw); } catch (e) { scan = null; } }
      if (scan && scan.services && scan.services.length) {
        tuners.push({n: t, freq: String(scan.freq), pol: scan.pol, std: scan.std || 'DVB-S2'});
      }
    }
    return tuners;
  }

  /* Clear all config */
  function clearAll() {
    var preservedTstype = DEFAULTS.output.tstype;
    var preservedNetwork = null;
    var raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        var stored = JSON.parse(raw);
        if (stored.output && stored.output.tstype) preservedTstype = stored.output.tstype;
        if (stored.network) preservedNetwork = stored.network;
      } catch (e) {}
    }
    localStorage.removeItem(STORAGE_KEY);
    var kept = { output: { tstype: preservedTstype } };
    if (preservedNetwork) kept.network = preservedNetwork;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    for (var t = 1; t <= TUNER_COUNT; t++) {
      localStorage.removeItem('mip-tuner-' + t);
    }
    var camRaw = localStorage.getItem('mip-cam');
    if (camRaw) {
      try {
        var cam = JSON.parse(camRaw);
        delete cam.pidSettings;
        localStorage.setItem('mip-cam', JSON.stringify(cam));
      } catch (e) {}
    }
  }

  /* ── mip-cam hardware defaults (CI 1+2 active, seeded on first load via ensureCamSeed) ── */
  var CAM_DEFAULTS = {
    slots: {
      "1": {
        status: 'active', module: 'CI+ 1.4', provider: 'Sky Deutschland',
        caSystem: 'Nagravision', caId: '0x1834',
        maxThroughput: 40.0, descrambled: 41823, errors: 2,
        lastError: '2026-04-06 08:44:11', insertedAt: '2026-04-05 06:00:07'
      },
      "2": {
        status: 'active', module: 'CI+ 1.3', provider: 'A1 TV',
        caSystem: 'Irdeto', caId: '0x0624',
        maxThroughput: 40.0, descrambled: 28547, errors: 0,
        lastError: '', insertedAt: '2026-04-05 06:00:07'
      },
      "3": { status:'empty', module:'', provider:'', caSystem:'', caId:'', maxThroughput:0, descrambled:0, errors:0, lastError:'', insertedAt:'' },
      "4": { status:'empty', module:'', provider:'', caSystem:'', caId:'', maxThroughput:0, descrambled:0, errors:0, lastError:'', insertedAt:'' },
      "5": { status:'empty', module:'', provider:'', caSystem:'', caId:'', maxThroughput:0, descrambled:0, errors:0, lastError:'', insertedAt:'' },
      "6": { status:'empty', module:'', provider:'', caSystem:'', caId:'', maxThroughput:0, descrambled:0, errors:0, lastError:'', insertedAt:'' }
    }
  };

  /* Seed mip-cam on first load. Invoked from load(), so shell.js has already
     loaded and window.safeLocalStorageSet is available for quota handling. */
  function ensureCamSeed() {
    if (localStorage.getItem('mip-cam')) return;
    var payload = JSON.stringify(CAM_DEFAULTS);
    if (window.safeLocalStorageSet) {
      window.safeLocalStorageSet('mip-cam', payload, 'CAM defaults');
    } else {
      try { localStorage.setItem('mip-cam', payload); } catch (e) {}
    }
  }

  return {
    load: load,
    save: save,
    exportJson: exportJson,
    importJson: importJson,
    buildServicesFromScan: buildServicesFromScan,
    loadTuners: loadTuners,
    isTunerEnabled: isTunerEnabled,
    clearAll: clearAll,
    toServiceType: toServiceType,
    serviceTypeLabel: serviceTypeLabel,
    lnbModeLabel: lnbModeLabel,
    getTunerScanIds: getTunerScanIds,
    resolveMptsIds: resolveMptsIds,
    BITRATES: BITRATES,
    TUNER_EMPTY: TUNER_EMPTY,
    CAM_DEFAULTS: CAM_DEFAULTS,
    ensureCamSeed: ensureCamSeed,
    TUNER_COUNT: TUNER_COUNT,
    MPTS_COUNT: MPTS_COUNT
  };
})();
