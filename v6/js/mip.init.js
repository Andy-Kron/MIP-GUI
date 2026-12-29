/* Runs synchronously in <head>: puts the stored UI language on <html lang> before the first paint. */
(function () {
  try {
    const lang = localStorage.getItem("mip-lang");
    if (lang === "de") document.documentElement.lang = lang;
  } catch (e) { /* localStorage unavailable: keep the markup default */ }
})();
