// Applies the saved theme before the app loads, so a dark-mode user never sees a light flash.
// A file, not an inline script, because the Conduit MC's Content-Security-Policy blocks inline scripts.
try {
  if (localStorage.getItem('conduit-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch (e) {
  /* storage blocked: stay light */
}
