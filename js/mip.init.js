/*
 * mip.init.js — runs synchronously in <head>, BEFORE js/theme-init.js (kit) and the stylesheets.
 *
 * Applies the persisted UI language to <html lang> before first paint, so screen-reader
 *    pronunciation matches the rendered text. Mirrors LANG_KEY ("mip-lang") in js/mip.shell.js.
 */
(function () {
  try {
    var lang = localStorage.getItem("mip-lang");
    document.documentElement.lang = (lang === "de" || lang === "en") ? lang : "en";
  } catch (e) {
    // localStorage unavailable (private mode, file://, etc.) — keep the markup defaults.
  }
})();
