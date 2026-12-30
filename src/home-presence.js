// No extension identifiers, settings or user data are exposed to the site.
(() => {
  if (window.top !== window || location.origin !== "https://zhihuman.web.app" ||
      !["/", "/index.html"].includes(location.pathname)) return;
  const signal = () => {
    if (globalThis.browser?.runtime?.id) document.dispatchEvent(new Event("zhihuman:present"));
  };
  document.addEventListener("zhihuman:check", signal);
  signal();
})();
