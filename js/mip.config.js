// Shared configuration module. One UI manages up to MAX_HEADENDS headends
// (MIP 16-06); headend 1 is the device serving the UI.
//   mip-site              headend list + site-wide LCN order / external services
//   mip-config-<h>        device configuration of headend h
//   mip-tuner-<h>-<n>     scan data of tuner n (runtime data, not configuration)
//   mip-cam-<h>           CI slot hardware
// load(h) tags the object with cfg.hid; save() and the helpers that take a cfg
// use it, so callers never pass the headend twice.
//
// services[tuner][] = all received services (input side)
// spts[]            = SPTS output stream assignments (references services by tuner+sid)
// mpts[]            = MPTS modulator definitions

var MipConfig = (function() {
  var SITE_KEY = 'mip-site';
  var HOST = 1;
  var MAX_HEADENDS = 4;

  function cfgKey(h) { return 'mip-config-' + (h || HOST); }
  function scanKey(h, n) { return 'mip-tuner-' + (h || HOST) + '-' + n; }
  function noLockKey(h, n) { return 'mip-tuner-nolock-' + (h || HOST) + '-' + n; }
  function camKey(h) { return 'mip-cam-' + (h || HOST); }

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  /* Last scan of a tuner, or null (never locked, unreadable). */
  function loadScan(h, n) { return readJson(scanKey(h, n)); }
  /* CI hardware of a headend, always { slots: {…} }; seeds the demo modules on first use. */
  function loadCam(h) {
    ensureCamSeed(h);
    var c = readJson(camKey(h));
    return c && c.slots ? c : { slots: {} };
  }

  /* Pages over several headends address tuners and modulators by a running id. */
  function runId(h, n) { return (h - 1) * TUNER_COUNT + n; }
  function hidOf(id) { return Math.floor((id - 1) / TUNER_COUNT) + 1; }
  function numOf(id) { return (id - 1) % TUNER_COUNT + 1; }
  /* Identity per headend (see info). Tables ask for it in every row, so it is kept
     in memory until a config is written: here, or in another tab (storage event;
     pagehide, because a page in the back/forward cache gets no events). */
  var _info = {};
  function forgetInfo() { _info = {}; }
  window.addEventListener('storage', forgetInfo, true);   // capture: before the pages redraw
  window.addEventListener('pagehide', forgetInfo);

  function write(key, value, label) {
    forgetInfo();
    var str = JSON.stringify(value);
    if (window.safeLocalStorageSet) return window.safeLocalStorageSet(key, str, label);
    try { localStorage.setItem(key, str); return true; } catch (e) { return false; }
  }

  /* Device models. TUNER_COUNT is the largest model's size: the
     width of a headend's block in running IDs (runId) and the
     default shape. Loops over one headend use tunerCount(h) / mptsCount(h);
     CI/CAM exists only where ciSlots(h) > 0. */
  var MODELS = {
    'MIP 16-06': { tuners: 16, mpts: 16, ci: 6 },
    'MIP 8-00':  { tuners: 8,  mpts: 8,  ci: 0 }
  };
  var DEFAULT_MODEL = 'MIP 16-06';
  var TUNER_COUNT = 16;

  /* Devices found on the subnet (demo data until the real API exists). The
     discovered type decides the model of a headend added under that IP. */
  var NEIGHBORS = [
    { ip: '192.168.0.30', device: 'MK 16-06I', inputs: 16 },
    { ip: '192.168.0.34', device: 'MIE 16-00', inputs: 16 },
    { ip: '192.168.0.35', device: 'MIE 3-02N', inputs: 3 },
    { ip: '192.168.0.41', device: 'MIP 8-00', inputs: 8 },
    { ip: '192.168.0.42', device: 'MIP 16-06', inputs: 16 },
    { ip: '192.168.0.43', device: 'MIP 16-06', inputs: 16 }
  ];

  /* Two-tab race detection: track the mtime this tab last loaded/saved, per
     headend. If another tab writes in between, save() warns but proceeds —
     user's current edit is preserved, they can reload to reconcile. */
  var _seenMtime = {};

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
    freq: 0, pol: 'H', plsMode: 'None', plsCode: 0, isi: 0, plp: 0,
    // Tuner mode (MPTS): "default" | "all" (Include all: every program to modulator M<n>, tables rebuilt) | "transmod" (Transmodulator: whole stream unchanged to M<n>)
    mode: "default"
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

  /* Site-wide data, one LCN list across all headends.
     headends: ids in use, always including HOST.
     externalServices: user-curated entries from other headends that appear in
     the LCN channel list alongside the scanned services. Each entry:
     { id, lcn, name, type, serviceType, sid, tsId, onId, source }.
     lcnOrder: manual row sequence of the LCN tab — row-keys
     (H<h>_T<n>_<sid> internal, ext-<uid> external); null = natural order.
     lcnRemoved: row-keys of output programs taken off the LCN list.
     lcnKept: copy of every internal LCN row that has a number, so the row
     survives when its program is gone (tuner off, rescan, headend removed):
     { key, he, tuner, device, id, name, type, crypt, serviceType, tsId, onId, lcn }. */
  var LCN_KEY = /^[\w-]+$/;   // goes into data attributes; an import may carry anything
  function siteFrom(raw) {
    var ids = raw && Array.isArray(raw.headends) ? raw.headends : [];
    var seen = {};
    seen[HOST] = true;
    ids.forEach(function(h) { if (h >= 1 && h <= MAX_HEADENDS) seen[h | 0] = true; });
    return {
      headends: Object.keys(seen).map(Number).sort(),
      externalServices: raw && Array.isArray(raw.externalServices) ? raw.externalServices : [],
      lcnOrder: raw && Array.isArray(raw.lcnOrder) ? raw.lcnOrder : null,
      lcnRemoved: raw && Array.isArray(raw.lcnRemoved) ? raw.lcnRemoved.filter(function(k) { return LCN_KEY.test(k); }) : [],
      lcnKept: raw && Array.isArray(raw.lcnKept) ? raw.lcnKept.filter(function(k) { return k && LCN_KEY.test(k.key); }) : []
    };
  }
  function loadSite() { return siteFrom(readJson(SITE_KEY)); }
  function saveSite(site) { return write(SITE_KEY, site, 'site data'); }

  /* Detach a kept LCN row from its program: the key would otherwise match
     whatever later takes the same headend / tuner / SID. */
  function detachKept(site, k) {
    var key = 'gone-' + Date.now().toString(36) + '-' + k.key;
    if (site.lcnOrder) site.lcnOrder = site.lcnOrder.map(function(x) { return x === k.key ? key : x; });
    k.key = key;
  }
  function headends() { return loadSite().headends; }

  /* Model of a headend: the host is a MIP 16-06; a further headend keeps the
     model it was added with (device.model), whatever its IP becomes. */
  function modelOf(stored, h) {
    var m = stored && stored.device && stored.device.model;
    return h && h !== HOST && MODELS.hasOwnProperty(m) ? m : DEFAULT_MODEL;
  }
  function model(h) { return info(h).model; }
  function tunerCount(h) { return MODELS[model(h)].tuners; }
  function mptsCount(h) { return MODELS[model(h)].mpts; }
  function ciSlots(h) { return MODELS[model(h)].ci; }

  /* The headend that device-bound pages work on: ?he= wins and is remembered. */
  function current() {
    var list = headends();
    var fromUrl = +new URLSearchParams(window.location.search).get('he');
    if (list.indexOf(fromUrl) !== -1) {
      try { localStorage.setItem('mip-headend', String(fromUrl)); } catch (e) {}
      return fromUrl;
    }
    var stored = +localStorage.getItem('mip-headend');
    return list.indexOf(stored) !== -1 ? stored : HOST;
  }

  /* Device filter of Overview, Input and Output: "all" or a headend id, shared. */
  var FILTER_KEY = 'mip-headend-filter';
  function headendFilter() {
    var v = +localStorage.getItem(FILTER_KEY);
    return headends().indexOf(v) !== -1 ? v : 'all';
  }
  function setHeadendFilter(v) {
    try { localStorage.setItem(FILTER_KEY, String(v)); } catch (e) {}
  }

  /* Identity for labels and lists. */
  function info(h) {
    h = h || HOST;
    if (_info[h]) return _info[h];
    var c = readJson(cfgKey(h)) || {};
    var type = modelOf(c, h);
    return _info[h] = {
      id: h,
      model: type,
      name: (c.device && c.device.name && c.device.name !== DEFAULTS.device.name) ? c.device.name : type,
      ip: (c.network && c.network.eth1 && c.network.eth1.ip) || DEFAULTS.network.eth1.ip
    };
  }

  /* Register a further headend under its control IP. Returns the new id, or
     null if the list is full or the IP is taken. A new headend starts empty;
     its model is what the neighbor list reports for the IP. */
  function addHeadend(ip) {
    var site = loadSite();
    if (site.headends.length >= MAX_HEADENDS) return null;
    if (site.headends.some(function(h) { return info(h).ip === ip; })) return null;
    var id = 1;
    while (site.headends.indexOf(id) !== -1) id++;
    purge(id);
    var found = NEIGHBORS.filter(function(n) { return n.ip === ip && MODELS[n.device]; })[0];
    var fresh = { device: { model: found ? found.device : DEFAULT_MODEL }, network: { eth1: { ip: ip } } };
    if (!write(cfgKey(id), fresh, 'device configuration')) return null;
    site.headends.push(id);
    site.headends.sort();
    return saveSite(site) ? id : null;
  }

  function purge(h) {
    forgetInfo();
    localStorage.removeItem(cfgKey(h));
    localStorage.removeItem(camKey(h));
    for (var t = 1; t <= TUNER_COUNT; t++) {
      localStorage.removeItem(scanKey(h, t));
      localStorage.removeItem(noLockKey(h, t));
    }
  }

  function removeHeadend(h) {
    var site = loadSite();
    if (h === HOST || site.headends.indexOf(h) === -1) return false;
    site.headends = site.headends.filter(function(x) { return x !== h; });
    site.lcnKept.forEach(function(k) { if (k.he === h) { detachKept(site, k); k.he = 0; } });
    site.lcnRemoved = site.lcnRemoved.filter(function(k) { return k.indexOf('H' + h + '_') !== 0; });
    if (site.lcnOrder) site.lcnOrder = site.lcnOrder.filter(function(k) { return k.indexOf('H' + h + '_') !== 0; });
    purge(h);
    return saveSite(site);
  }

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

  /* Default multicast groups differ per headend (239.1.<h>.<n>). */
  function initMpts(h, count) {
    var arr = [];
    for (var i = 1; i <= count; i++) arr.push({id:i, ip:'239.1.'+(h || HOST)+'.'+i, port:1234, proto:'UDP', rate:'CBR auto', cbr:38, srcPort:1000, active:false, alias:''});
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

  /* Complete a stored or imported object to the full config shape. */
  function complete(stored, h) {
    // Fresh copy: deepMerge hands out base objects by reference, and several
    // headends are loaded side by side.
    var cfg = deepMerge(JSON.parse(JSON.stringify(DEFAULTS)), stored || {});
    // From `stored`, not model(h): an import is not in localStorage yet.
    var type = modelOf(stored, h), size = MODELS[type], tc = size.tuners;
    if (!cfg.mpts || !cfg.mpts.length) cfg.mpts = initMpts(h, size.mpts);
    cfg.mpts = cfg.mpts.slice(0, size.mpts);
    cfg.device.name = cfg.device.name === DEFAULTS.device.name ? type : cfg.device.name;
    for (var t = 1; t <= TUNER_COUNT; t++) {
      var k = String(t);
      if (t > tc) {
        delete cfg.services[k];
        delete cfg.tuners[k];
        delete cfg.sipsi.eit.tunerPids[k];
        delete cfg.sipsi.sdt.tunerPids[k];
        continue;
      }
      if (!cfg.services[k]) cfg.services[k] = [];
      if (!cfg.tuners[k]) cfg.tuners[k] = JSON.parse(JSON.stringify(TUNER_EMPTY));
    }
    for (var sk in cfg.services) if (+sk > tc) delete cfg.services[sk];
    // Merge spts into services for in-memory use
    cfg = mergeSpts(cfg);
    // MPTS: an assignment is the selection. The processing page keeps select and mpts in step
    // (setMpts), but select is shared with SPTS, so switching the output mode can leave select=0 on
    // a routed service — it would show as assigned yet count as not delivered.
    if (cfg.output && cfg.output.tstype === 'mpts') {
      for (var mk in cfg.services) {
        (cfg.services[mk] || []).forEach(function(s) { if (s.mpts > 0) s.select = 1; });
      }
      // Tuner in Include all / Transmodulator mode: all its services sit on its own modulator, nothing
      // else does (also covers services that only appeared with a new scan).
      for (var tt = 1; tt <= tc; tt++) {
        if (!(cfg.tuners[String(tt)] && cfg.tuners[String(tt)].mode && cfg.tuners[String(tt)].mode !== 'default')) continue;
        for (var fk in cfg.services) {
          (cfg.services[fk] || []).forEach(function(s) {
            if (+fk === tt) { s.mpts = tt; s.select = 1; }
            else if (+s.mpts === tt) { s.mpts = 0; s.select = 0; }
          });
        }
      }
    }
    cfg.hid = h;
    return cfg;
  }

  /* Load one headend's config, merged with defaults */
  function load(h) {
    h = h || HOST;
    var cfg = complete(readJson(cfgKey(h)), h);
    _seenMtime[h] = cfg.mtime || 0;
    ensureCamSeed(h);
    return cfg;
  }

  /* Read {tsId, onId} for a tuner.
     Primary source: the raw mip-tuner-N scan payload.
     Fallback: the first service cached in cfg.services[tN] (same values,
     copied there by buildServicesFromScan). */
  function getTunerScanIds(tN, cfg) {
    var s = loadScan(cfg && cfg.hid, tN);
    if (s) return {tsId: s.tsId || 0, onId: s.onId || 0};
    if (cfg) {
      var svcs = cfg.services[String(tN)] || cfg.services[tN] || [];
      if (svcs.length > 0 && svcs[0].tsId !== undefined) return {tsId: svcs[0].tsId || 0, onId: svcs[0].onId || 0};
    }
    return {tsId: 0, onId: 0};
  }

  /* Network ID "Manual" (Cross Multiplex): the TSID/ONID entered per modulator
     replace the scanned ids. */
  function applyNitIds(cfg, mptsId, ids) {
    var nit = (cfg.sipsi && cfg.sipsi.nit) || {};
    var m = nit.mode === 'manual' && nit.modulators && nit.modulators[String(mptsId)];
    return m ? {tsId: m.tsidVal || 0, onId: m.onidVal || 0} : ids;
  }

  /* Effective {tsId, onId} of an MPTS modulator: the scan ids of the tuner that
     feeds its first selected service, replaced by the manual ids (applyNitIds). */
  function resolveMptsIds(cfg, mptsId) {
    for (var tk in cfg.services) {
      if ((cfg.services[tk] || []).some(function(s) { return s.select && s.mpts === mptsId; })) {
        return applyNitIds(cfg, mptsId, getTunerScanIds(+tk, cfg));
      }
    }
    return applyNitIds(cfg, mptsId, {tsId: 0, onId: 0});
  }

  /* On-disk shape of one config: spts split out, mpts enriched, no hid. */
  function toStored(cfg) {
    var out = JSON.parse(JSON.stringify(cfg));
    (out.mpts || []).forEach(function(m) {
      var ids = resolveMptsIds(out, m.id);
      m.tsId = ids.tsId;
      m.onId = ids.onId;
    });
    delete out.hid;
    return splitSpts(out);
  }

  /* Save one headend's config (cfg.hid).
     Returns true on success, false if the write failed (e.g. quota exceeded).
     Detects concurrent writes from another tab: saves anyway (user's intent wins)
     but surfaces a warn toast + log entry so the user knows to reload. */
  function save(cfg) {
    var h = cfg.hid || HOST;
    // Stale-write detection: compare stored mtime against what we loaded
    var existing = readJson(cfgKey(h));
    var stale = _seenMtime[h] !== undefined && ((existing && existing.mtime) || 0) > _seenMtime[h];

    cfg.mtime = Date.now();
    var ok = write(cfgKey(h), toStored(cfg), 'device config');

    if (ok) {
      if (window.MipSession) window.MipSession.touch();   // a save counts as activity for the session timer
      _seenMtime[h] = cfg.mtime;
      if (stale) {
        var tr = window.t || function(k) { return k; };
        var msg = tr('Another session saved changes meanwhile — reload other tabs to reconcile.');
        if (window.showToast) window.showToast(msg, { variant: 'warning', duration: 5000 });
        if (window.addLog) window.addLog('warn', 'Overwrote concurrent changes from another tab/session');
      }
    }
    return ok;
  }

  /* Export the whole installation (all headends + site data) as JSON string */
  function exportJson() {
    var site = loadSite();
    var out = { site: site, headends: {} };
    site.headends.forEach(function(h) { out.headends[h] = toStored(load(h)); });
    return JSON.stringify(out, null, 2);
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

  /* Parse an exported installation; returns {site, headends:{h: cfg}} or
     null if the file is not usable. Nothing is written — see applyImport. */
  function importJson(jsonStr) {
    try {
      var clean = validateImport(JSON.parse(jsonStr));
      if (!clean || !clean.site || !clean.headends) return null;
      var site = siteFrom(clean.site);
      var list = {};
      for (var i = 0; i < site.headends.length; i++) {
        var h = site.headends[i];
        if (!clean.headends[h] || typeof clean.headends[h] !== 'object') return null;
        list[h] = complete(clean.headends[h], h);
      }
      return { site: site, headends: list };
    } catch (e) {
      return null;
    }
  }

  /* Replace the installation with an imported one. Scan data is dropped — the
     caller rescans. Returns false if a write failed. */
  function applyImport(bundle) {
    for (var h = 1; h <= MAX_HEADENDS; h++) purge(h);
    var ok = bundle.site.headends.every(function(id) {
      return write(cfgKey(id), toStored(bundle.headends[id]), 'device config');
    });
    _seenMtime = {};
    return ok && saveSite(bundle.site);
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
  function isTunerEnabled(t, h) {
    var cfg = load(h);
    var tc = cfg.tuners[String(t)];
    if (!tc) return false;
    return tc.inputSignal !== 'off';
  }

  function buildServicesFromScan(cfg) {
    var brIdx = {TV:0, Radio:0, Data:0};
    function nextBr(type) { var arr = BITRATES[type] || BITRATES.Data; var i = brIdx[type] || 0; brIdx[type] = i + 1; return arr[i % arr.length]; }

    var scans = {};
    var tcnt = tunerCount(cfg.hid);
    for (var t = 1; t <= tcnt; t++) {
      var k = String(t);
      var tc = cfg.tuners[k];
      if (!tc || tc.inputSignal === 'off') { cfg.services[k] = []; continue; }
      var scan = loadScan(cfg.hid, t);
      if (!scan || !scan.services || !scan.services.length) { cfg.services[k] = []; continue; }
      scans[t] = scan;
    }

    var scanIds = {};
    for (var ti = 1; ti <= tcnt; ti++) {
      if (scans[ti]) scanIds[ti] = {tsId: scans[ti].tsId || 0, onId: scans[ti].onId || 0};
    }

    // No auto IP/port assignment — services come in with empty ip + port=0.
    // User assigns stream destinations explicitly in Output (per-row or
    // via the Batch Assignment modal). Existing services keep whatever was
    // previously stored (ip/port preserved across re-scans).

    for (var t2 = 1; t2 <= tcnt; t2++) {
      var k2 = String(t2);
      if (!scans[t2]) continue;
      var existing = {};
      (cfg.services[k2] || []).forEach(function(s) { existing[s.id] = s; });

      // Per-service br is derived from the transponder's BR (Mbit/s from
      // SAT-DB) distributed by serviceType weight. 95% factor leaves room
      // for SI/PSI + null-packet overhead so a TP that fits 50 Mbps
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
  function loadTuners(h) {
    var cfg = load(h);
    var tuners = [];
    for (var t = 1; t <= tunerCount(h); t++) {
      var tc = cfg.tuners[String(t)];
      if (!tc || tc.inputSignal === 'off') continue;
      var scan = loadScan(cfg.hid, t);
      if (scan && scan.services && scan.services.length) {
        tuners.push({n: t, freq: String(scan.freq), pol: scan.pol, std: scan.std || 'DVB-S2'});
      }
    }
    return tuners;
  }

  /* Clear one headend's configuration and scans; output type and network
     (incl. its control IP) and the device model stay. With a single headend the site-wide LCN data
     goes too. */
  function clearAll(h) {
    h = h || HOST;
    var stored = readJson(cfgKey(h)) || {};
    var kept = { output: { tstype: (stored.output && stored.output.tstype) || DEFAULTS.output.tstype } };
    if (stored.network) kept.network = stored.network;
    if (stored.device && stored.device.model) kept.device = { model: stored.device.model };
    write(cfgKey(h), kept, 'device configuration');
    for (var t = 1; t <= TUNER_COUNT; t++) {
      localStorage.removeItem(scanKey(h, t));
      localStorage.removeItem(noLockKey(h, t));
    }
    var cam = readJson(camKey(h));
    if (cam) {
      delete cam.pidSettings;
      saveCam(h, cam);
    }
    var site = loadSite();
    if (site.headends.length === 1) saveSite({ headends: site.headends, externalServices: [], lcnOrder: null });
    else {
      site.lcnKept = site.lcnKept.filter(function(k) { return k.he !== h; });
      site.lcnRemoved = site.lcnRemoved.filter(function(k) { return k.indexOf('H' + h + '_') !== 0; });
      saveSite(site);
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

  function saveCam(h, cam) { return write(camKey(h), cam, 'CAM data'); }

  /* Decrypting services that do not reach the output (not selected, or the
     tuner is off), counted per CI slot: { slot: count }. */
  function orphanDecrypts(cfg) {
    var out = {};
    for (var tk in cfg.services) {
      var tc = cfg.tuners[tk];
      var on = !!tc && tc.inputSignal !== 'off';
      (cfg.services[tk] || []).forEach(function(s) {
        if (s.decrypt && (!s.select || !on)) out[s.decrypt] = (out[s.decrypt] || 0) + 1;
      });
    }
    return out;
  }

  /* Seed mip-cam-<h> on first load: the host gets the demo modules, added
     headends start with empty slots. Invoked from load(), so shell.js has
     already loaded and window.safeLocalStorageSet is available. */
  function ensureCamSeed(h) {
    h = h || HOST;
    var stored = readJson(camKey(h));
    if (stored) {
      // A headend of a model with fewer CI slots keeps none of the extra ones.
      var trimmed = false;
      for (var sk in (stored.slots || {})) {
        if (+sk > ciSlots(h)) { delete stored.slots[sk]; trimmed = true; }
      }
      if (trimmed) write(camKey(h), stored, 'CAM defaults');
      return;
    }
    var seed = JSON.parse(JSON.stringify(CAM_DEFAULTS));
    for (var slot in seed.slots) {
      if (+slot > ciSlots(h)) delete seed.slots[slot];
      else if (h !== HOST) seed.slots[slot] = JSON.parse(JSON.stringify(CAM_DEFAULTS.slots['3']));
    }
    write(camKey(h), seed, 'CAM defaults');
  }

  return {
    load: load,
    save: save,
    exportJson: exportJson,
    importJson: importJson,
    applyImport: applyImport,
    loadSite: loadSite,
    saveSite: saveSite,
    detachKept: detachKept,
    headends: headends,
    current: current,
    headendFilter: headendFilter,
    setHeadendFilter: setHeadendFilter,
    info: info,
    addHeadend: addHeadend,
    removeHeadend: removeHeadend,
    scanKey: scanKey,
    noLockKey: noLockKey,
    camKey: camKey,
    loadScan: loadScan,
    loadCam: loadCam,
    saveCam: saveCam,
    orphanDecrypts: orphanDecrypts,
    runId: runId,
    hidOf: hidOf,
    numOf: numOf,
    buildServicesFromScan: buildServicesFromScan,
    loadTuners: loadTuners,
    isTunerEnabled: isTunerEnabled,
    clearAll: clearAll,
    toServiceType: toServiceType,
    serviceTypeLabel: serviceTypeLabel,
    lnbModeLabel: lnbModeLabel,
    getTunerScanIds: getTunerScanIds,
    resolveMptsIds: resolveMptsIds,
    TUNER_EMPTY: TUNER_EMPTY,
    CAM_DEFAULTS: CAM_DEFAULTS,
    MODELS: MODELS,
    NEIGHBORS: NEIGHBORS,
    model: model,
    tunerCount: tunerCount,
    mptsCount: mptsCount,
    ciSlots: ciSlots,
    MAX_HEADENDS: MAX_HEADENDS,
    HOST: HOST
  };
})();
