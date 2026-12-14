export function googleEndpoint(id) {
  if (!id) return "";
  if (!/^AKfycb[a-zA-Z0-9_-]{35,150}$/.test(id)) throw Error("Expected an Apps Script deployment ID");
  return "https://script.google.com/macros/s/"+id+"/exec";
}
