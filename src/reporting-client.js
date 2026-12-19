// Identify the running browser, not its store. The same ZIP can be loaded in
// either browser. Never send brand strings, UA, versions, or installation source.
export function reportingClient(nav) {
  if (!nav) return undefined;
  const brands = nav.userAgentData?.brands?.map(x => x.brand) || [];
  const ua = nav.userAgent || "";
  if (/\bFirefox\//.test(ua)) return undefined;
  if (brands.includes("Microsoft Edge") || /\bEdg\//.test(ua)) return "edge";
  if (brands.includes("Google Chrome")) return "chrome";
  return "other";
}
