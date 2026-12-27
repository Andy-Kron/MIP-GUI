// Demo data until the device API exists (Phase 6). Everything the UI shows
// that a real MIP would report lives here; pages read window.MIP_MOCK and
// never hold their own copies. Replace this file (or its parts) when the
// device delivers the values. Loaded before mip.config.js.
//
// Texts are English i18n keys; callers translate them with t().

window.MIP_MOCK = (function () {
  "use strict";

  /* Identity and live telemetry of the device serving the UI. */
  const device = {
    hardwareName: "MIP",
    hardwareVersion: "V465-20240515-U (IPO)",
    serial: "8689350",
    firmware: window.MIP_VERSION,
    buildDate: "2026-03-02 14:34:47",
    uptime: "12d 07h 41m",
    cpuTemp: 72,      // °C, shown as elevated
    boardTemp: 27,    // °C
    psu: [{ volt: 11.9, temp: 47 }, { volt: 12.0, temp: 48 }],
  };

  /* Devices found on the subnet. The type decides the model of a headend added
     under that IP (MipConfig.addHeadend). */
  const neighbors = [
    { ip: "192.168.0.30", device: "MK 16-06I", inputs: 16 },
    { ip: "192.168.0.34", device: "MIE 16-00", inputs: 16 },
    { ip: "192.168.0.35", device: "MIE 3-02N", inputs: 3 },
    { ip: "192.168.0.41", device: "MIP 8-00", inputs: 8, serial: "8691204" },
    { ip: "192.168.0.42", device: "MIP 16-06", inputs: 16, serial: "8689517" },
    { ip: "192.168.0.43", device: "MIP 16-06", inputs: 16, serial: "8689602" },
  ];

  /* CI hardware of the host (seeded once by MipConfig); further headends get empty slots. */
  const EMPTY_SLOT = { status: "empty", module: "", provider: "", caSystem: "", caId: "", maxThroughput: 0, descrambled: 0, errors: 0, lastError: "", insertedAt: "" };
  const cam = {
    slots: {
      "1": {
        status: "active", module: "CI+ 1.4", provider: "Sky Deutschland",
        caSystem: "Nagravision", caId: "0x1834",
        maxThroughput: 40.0, descrambled: 41823, errors: 2,
        lastError: "2026-04-06 08:44:11", insertedAt: "2026-04-05 06:00:07",
      },
      "2": {
        status: "active", module: "CI+ 1.3", provider: "A1 TV",
        caSystem: "Irdeto", caId: "0x0624",
        maxThroughput: 40.0, descrambled: 28547, errors: 0,
        lastError: "", insertedAt: "2026-04-05 06:00:07",
      },
      "3": EMPTY_SLOT, "4": EMPTY_SLOT, "5": EMPTY_SLOT, "6": EMPTY_SLOT,
    },
  };

  /* CI menus per slot. Row labels and some values are i18n keys (t). */
  function ciMenus(t) {
    return {
      "1": {
        title: "Sky Deutschland CI+ Module",
        items: [
          { label: t("Module Information"),   key: "info"     },
          { label: t("CA System Information"), key: "ca"       },
          { label: t("Subscription Status"),  key: "sub"      },
          { label: t("Settings"),             key: "settings" },
        ],
        sub: {
          info: { title: t("Module Information"), rows: [
            [t("Module type"), "CI+ 1.4"], [t("Manufacturer"), "SmarDTV"], [t("Firmware"), "v3.2.1"],
            [t("Serial"), "SKY-DE-0041823"], [t("CICAM ID"), "00A4-0018-34FF"],
          ]},
          ca: { title: t("CA System Information"), rows: [
            [t("CA System"), "Nagravision"], [t("CA System ID"), "0x1834"], [t("EMM PID"), "0x0641"],
            [t("Smart Card"), t("Inserted")], [t("Card Serial"), "0029-8174-5502"],
          ]},
          sub: { title: t("Subscription Status"), rows: [
            [t("Package"), "Sky Entertainment + Sport"], [t("Valid until"), "2027-03-31"],
            [t("Entitlements"), t("48 channels")], [t("Last update"), "2026-04-07 03:00"],
          ]},
          settings: { title: t("Settings"), rows: [
            [t("PIN protection"), t("Enabled")], [t("Parental rating"), "16+"],
            [t("Auto-update"), t("On")], [t("Language"), t("German")],
          ]},
        },
      },
      "2": {
        title: "A1 TV CI+ Module",
        items: [
          { label: t("Module Information"),   key: "info" },
          { label: t("CA System Information"), key: "ca"   },
          { label: t("Subscription Status"),  key: "sub"  },
        ],
        sub: {
          info: { title: t("Module Information"), rows: [
            [t("Module type"), "CI+ 1.3"], [t("Manufacturer"), "Neotion"], [t("Firmware"), "v2.8.4"],
            [t("Serial"), "A1-AT-0028547"], [t("CICAM ID"), "00B2-0624-11AA"],
          ]},
          ca: { title: t("CA System Information"), rows: [
            [t("CA System"), "Irdeto"], [t("CA System ID"), "0x0624"], [t("EMM PID"), "0x0712"],
            [t("Smart Card"), t("Inserted")], [t("Card Serial"), "0044-2901-8833"],
          ]},
          sub: { title: t("Subscription Status"), rows: [
            [t("Package"), "A1 TV Plus"], [t("Valid until"), "2026-12-31"],
            [t("Entitlements"), t("32 channels")], [t("Last update"), "2026-04-06 03:00"],
          ]},
        },
      },
    };
  }

  /* System log of the device (one line per event). */
  const systemLog = [
    "2026-04-05 06:00:03  [INFO ]  System started. Firmware " + window.MIP_VERSION + " (2026-03-02)",
    "2026-04-05 06:00:04  [INFO ]  ETH1 link up – 1000BASE-T full duplex",
    "2026-04-05 06:00:04  [INFO ]  ETH2 link up – 1000BASE-T full duplex",
    "2026-04-05 06:00:05  [INFO ]  Tuner T1 locked – DVB-S2 11362 MHz H SR 22000",
    "2026-04-05 06:00:05  [INFO ]  Tuner T2 locked – DVB-S2 11494 MHz V SR 22000",
    "2026-04-05 06:00:05  [INFO ]  Tuner T3 locked – DVB-S2 11054 MHz H SR 22000",
    "2026-04-05 06:00:06  [INFO ]  Tuner T4 locked – DVB-S2 12188 MHz H SR 27500",
    "2026-04-05 06:00:06  [INFO ]  Tuner T5 locked – DVB-T2 546 MHz",
    "2026-04-05 06:00:06  [INFO ]  Tuner T6 locked – DVB-C 130 MHz SR 6900",
    "2026-04-05 06:00:06  [INFO ]  Tuner T7 locked – DVB-S2 11054 MHz H SR 22000",
    "2026-04-05 06:00:07  [INFO ]  CAM slot 1 module detected – CI+ 1.4",
    "2026-04-05 06:00:07  [INFO ]  CAM slot 2 module detected – CI+ 1.3",
    "2026-04-05 06:00:08  [INFO ]  IPTV output started – 187.4 Mbit/s",
    "2026-04-05 06:00:12  [INFO ]  SMARTPortal check-in OK (HTTP 200)",
    "2026-04-05 06:05:01  [INFO ]  NTP sync OK – offset +14 ms",
    "2026-04-05 07:00:01  [INFO ]  NTP sync OK – offset +11 ms",
    "2026-04-05 08:00:01  [INFO ]  NTP sync OK – offset +9 ms",
    "2026-04-05 09:00:01  [INFO ]  NTP sync OK – offset +12 ms",
    "2026-04-05 11:22:08  [WARN ]  Tuner T3 signal weak – MER 10.4 dB",
    "2026-04-05 11:22:09  [WARN ]  Tuner T3 BER rising – 3.2e-5",
    "2026-04-05 11:35:17  [INFO ]  Tuner T3 signal recovered – MER 14.1 dB",
    "2026-04-05 12:00:01  [INFO ]  NTP sync OK – offset +8 ms",
    "2026-04-05 14:18:33  [INFO ]  Config saved by admin",
    "2026-04-05 14:18:34  [INFO ]  Output type changed to SPTS",
    "2026-04-05 16:41:02  [WARN ]  ETH2 link down",
    "2026-04-05 16:41:18  [INFO ]  ETH2 link up – 1000BASE-T full duplex",
    "2026-04-05 18:00:01  [INFO ]  NTP sync OK – offset +7 ms",
    "2026-04-05 23:15:44  [INFO ]  SMARTPortal check-in OK (HTTP 200)",
    "2026-04-06 00:00:01  [INFO ]  NTP sync OK – offset +10 ms",
    "2026-04-06 03:00:01  [INFO ]  NTP sync OK – offset +6 ms",
    "2026-04-06 06:00:01  [INFO ]  NTP sync OK – offset +13 ms",
    "2026-04-06 06:12:30  [INFO ]  SMARTPortal check-in OK (HTTP 200)",
    "2026-04-06 08:44:11  [ERR  ]  CAM slot 1 communication error – module not responding",
    "2026-04-06 08:44:12  [ERR  ]  CAM slot 1 descrambling stopped – 4 services affected",
    "2026-04-06 08:44:15  [WARN ]  Service 'Sky Cinema HD' output interrupted (CA without CAM)",
    "2026-04-06 08:44:15  [WARN ]  Service 'Sky Sport 1' output interrupted (CA without CAM)",
    "2026-04-06 08:45:01  [INFO ]  CAM slot 1 module reset initiated",
    "2026-04-06 08:45:08  [INFO ]  CAM slot 1 module detected – CI+ 1.4",
    "2026-04-06 08:45:10  [INFO ]  CAM slot 1 descrambling resumed – 4 services restored",
    "2026-04-06 09:00:01  [INFO ]  NTP sync OK – offset +9 ms",
    "2026-04-06 10:33:27  [ERR  ]  Tuner T5 not locked – DVB-T2 546 MHz – no signal",
    "2026-04-06 10:33:28  [ERR  ]  Tuner T5 all services lost – 0 of 3 available",
    "2026-04-06 10:35:02  [WARN ]  IPTV output bitrate dropped – 162.1 Mbit/s (was 187.4)",
    "2026-04-06 10:48:55  [INFO ]  Tuner T5 locked – DVB-T2 546 MHz – signal restored",
    "2026-04-06 10:48:56  [INFO ]  Tuner T5 services recovered – 3 of 3 available",
    "2026-04-06 10:49:01  [INFO ]  IPTV output bitrate nominal – 187.4 Mbit/s",
    "2026-04-06 12:00:01  [INFO ]  NTP sync OK – offset +11 ms",
    "2026-04-06 14:07:19  [INFO ]  Config saved by admin",
    "2026-04-06 15:00:01  [INFO ]  NTP sync OK – offset +8 ms",
    "2026-04-06 17:22:41  [WARN ]  Tuner T7 signal weak – MER 9.8 dB",
    "2026-04-06 17:22:42  [WARN ]  Tuner T7 TS errors – 23 uncorrectable",
    "2026-04-06 17:30:15  [INFO ]  Tuner T7 signal recovered – MER 13.6 dB",
    "2026-04-06 18:00:01  [INFO ]  NTP sync OK – offset +7 ms",
    "2026-04-06 21:00:01  [INFO ]  NTP sync OK – offset +9 ms",
    "2026-04-06 23:59:59  [INFO ]  SMARTPortal check-in OK (HTTP 200)",
    "2026-04-07 00:00:01  [INFO ]  NTP sync OK – offset +12 ms",
    "2026-04-07 03:00:01  [INFO ]  NTP sync OK – offset +5 ms",
    "2026-04-07 05:14:33  [ERR  ]  Tuner T6 not locked – DVB-C 130 MHz – signal lost",
    "2026-04-07 05:14:34  [ERR  ]  Tuner T6 all services lost – 0 of 5 available",
    "2026-04-07 05:15:01  [WARN ]  IPTV output bitrate dropped – 168.9 Mbit/s (was 187.4)",
    "2026-04-07 06:00:01  [INFO ]  NTP sync OK – offset +10 ms",
    "2026-04-07 06:12:45  [INFO ]  SMARTPortal check-in OK (HTTP 200)",
    "2026-04-07 07:31:08  [INFO ]  Tuner T6 locked – DVB-C 130 MHz – signal restored",
    "2026-04-07 07:31:09  [INFO ]  Tuner T6 services recovered – 5 of 5 available",
    "2026-04-07 07:31:15  [INFO ]  IPTV output bitrate nominal – 187.4 Mbit/s",
    "2026-04-07 08:00:01  [INFO ]  NTP sync OK – offset +8 ms",
    "2026-04-07 08:42:17  [WARN ]  CAM slot 2 throughput degraded – 12.3 Mbit/s (expected 28.0)",
    "2026-04-07 08:42:18  [WARN ]  Service 'HISTORY Channel' bitrate reduced",
    "2026-04-07 09:00:01  [INFO ]  NTP sync OK – offset +11 ms",
  ].join("\n");

  /* CAM log of the module (one line per event). */
  const camLog = [
    "2026-04-05 06:00:07  [INFO ]  CI 1  Module detected — CI+ 1.4 (Sky Deutschland)",
    "2026-04-05 06:00:07  [INFO ]  CI 2  Module detected — CI+ 1.3 (A1 TV)",
    "2026-04-05 06:00:08  [INFO ]  CI 1  CA system initialized — Nagravision (0x1834)",
    "2026-04-05 06:00:08  [INFO ]  CI 2  CA system initialized — Irdeto (0x0624)",
    "2026-04-05 06:00:09  [INFO ]  CI 1  Smart card detected — serial 0029-8174-5502",
    "2026-04-05 06:00:09  [INFO ]  CI 2  Smart card detected — serial 0044-2901-8833",
    "2026-04-05 06:00:10  [INFO ]  CI 1  Descrambling started — 4 services",
    "2026-04-05 06:00:10  [INFO ]  CI 2  Descrambling started — 3 services",
    "2026-04-05 14:18:35  [INFO ]  CI 1  Service list updated — 4 services assigned",
    "2026-04-06 08:44:11  [ERR  ]  CI 1  Communication error — module not responding",
    "2026-04-06 08:44:12  [ERR  ]  CI 1  Descrambling stopped — 4 services affected",
    "2026-04-06 08:45:01  [INFO ]  CI 1  Module reset initiated",
    "2026-04-06 08:45:08  [INFO ]  CI 1  Module detected — CI+ 1.4 (Sky Deutschland)",
    "2026-04-06 08:45:09  [INFO ]  CI 1  CA system initialized — Nagravision (0x1834)",
    "2026-04-06 08:45:10  [INFO ]  CI 1  Descrambling resumed — 4 services restored",
    "2026-04-07 08:42:17  [WARN ]  CI 2  Throughput degraded — 12.3 Mbit/s (expected 28.0)",
    "2026-04-07 08:42:18  [WARN ]  CI 2  Service 'HISTORY Channel' bitrate reduced",
    "2026-04-07 09:00:01  [INFO ]  CI 1  Descrambled packets: 41823 (2 errors)",
    "2026-04-07 09:00:01  [INFO ]  CI 2  Descrambled packets: 28547 (0 errors)",
  ].join("\n");

  /* PIDs of a program, per service type. Processing seeds its PID table from
     `pids`, the CAM area lists `camPids` (types are i18n keys there). */
  const pids = {
    TV: [
      { pid: 100, type: "PMT", mode: "Pass" },
      { pid: 256, type: "H.264 Video", mode: "Pass" },
      { pid: 257, type: "MPEG1 Audio", mode: "Pass" },
      { pid: 258, type: "MPEG1 Audio", mode: "Block" },
      { pid: 259, type: "Teletext", mode: "Pass" },
      { pid: 260, type: "Private data", mode: "Pass" },
    ],
    Radio: [
      { pid: 100, type: "PMT", mode: "Pass" },
      { pid: 300, type: "MPEG1 Audio", mode: "Pass" },
      { pid: 301, type: "Private data", mode: "Pass" },
    ],
    Data: [
      { pid: 100, type: "PMT", mode: "Pass" },
      { pid: 400, type: "Private data", mode: "Pass" },
    ],
  };
  const camPids = {
    TV:    [{ pid: 256, type: "Video" }, { pid: 257, type: "Audio DE" }, { pid: 258, type: "Audio EN" },
            { pid: 255, type: "PCR" }, { pid: 32, type: "ECM" }],
    Radio: [{ pid: 300, type: "Audio" }, { pid: 301, type: "PCR" }, { pid: 33, type: "ECM" }],
    Data:  [{ pid: 400, type: "Data" }, { pid: 34, type: "ECM" }],
  };

  /* Signal measured on a locked satellite transponder (tp = SAT-DB entry).
     Measurements only: level dBµV, MER dB, BER as mantissa + exponent. */
  function satSignal(tp) {
    const freqOffset = Math.random() < 0.33 ? (Math.random() < 0.5 ? -1 : 1) : 0;
    const mer = 11 + Math.random() * 5;
    return {
      level: Math.round(50 + Math.random() * 25),
      mer: Math.round(mer),
      berMant: (1 + Math.random() * 9).toFixed(1),
      berExp: 6 + Math.floor(Math.random() * 3),
      lockedFreq: tp.Frequency + freqOffset + Math.floor(Math.random() * 100) * 0.0025,
      status: mer >= 9 ? "Locked" : "Not locked",
    };
  }

  /* DVB-C / DVB-T2 lock without a transponder database. MER ranges are real
     operating values: DVB-C mostly 30–45 dB, DVB-T2 mostly 27–40 dB.
     Returns the signal plus the stream data a real lock would report. */
  function cableTerrestrialLock(freq, inputSignal) {
    const isCable = inputSignal === "DVB-C";
    const MODS = ["QAM-256", "QAM-128", "QAM-64", "QAM-16", "QPSK"];
    return {
      signal: {
        level: Math.round(isCable ? 55 + Math.random() * 20 : 45 + Math.random() * 20),
        mer: Math.round(isCable ? 30 + Math.random() * 15 : 27 + Math.random() * 13),
        berMant: (1 + Math.random() * 9).toFixed(1),
        berExp: 6 + Math.floor(Math.random() * 3),
        lockedFreq: freq,
        status: "Locked",
      },
      std: isCable ? "DVB-C" : "DVB-T2",
      sr: isCable ? 6900 : 0,
      br: isCable ? 38 : 31,
      modulation: MODS[Math.floor(Math.random() * MODS.length)],
      tsId: 1 + Math.floor(Math.random() * 999),
      onId: 1 + Math.floor(Math.random() * 99),
    };
  }

  return { device, neighbors, cam, ciMenus, systemLog, camLog, pids, camPids, satSignal, cableTerrestrialLock };
})();
