export function googleEndpoint(id) {
  if (!id) return "";
  if (!/^AKfycb[a-zA-Z0-9_-]{35,150}$/.test(id)) throw Error("Expected an Apps Script deployment ID");
  return "https://script.google.com/macros/s/"+id+"/exec";
}

// Only an explicitly configured, single HTTPS host can receive pilot traffic.
export function pilotEndpoint(origin) {
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/.test(origin))
    throw Error("Expected a workers.dev pilot origin");
  return new URL("/batch", origin).href;
}
