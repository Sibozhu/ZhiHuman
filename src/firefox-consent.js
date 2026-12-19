// Browser grants and the extension switches are independent. Never persist a
// grant: an event page can sleep through changes made in about:addons.
const active = typeof __FIREFOX__ !== "undefined" && __FIREFOX__ && !!__PULSE_URL__;
const basic = "technicalAndInteraction";
const details = ["browsingActivity","websiteActivity","websiteContent","personallyIdentifyingInfo","personalCommunications"];
let granted = new Set(), revision = 0, pending;
const has = type => !active || granted.has(type);
function read() {
  if (pending) return pending;
  const job = refresh().finally(() => { if (pending === job) pending = null; });
  return pending = job;
}
async function refresh() {
  const token = ++revision;
  try {
    const data = (await browser.permissions.getAll()).data_collection;
    if (token !== revision) return false;
    granted = new Set(data || []);
    return true;
  } catch {
    if (token === revision) granted.clear();
    return false;
  }
}
export const firefoxConsent = {
  active,
  counts: () => has(basic),
  sites: () => has("browsingActivity"),
  posts: () => details.every(has),
  read,
  async request(posts) {
    const types = posts ? details : [basic];
    try {
      if (!await browser.permissions.request({data_collection:types})) return false;
      return await read() && types.every(has);
    } catch { return false; }
  },
  watch(notify) {
    const update = () => read().then(ok => { if (ok) notify(); });
    browser.permissions.onAdded.addListener(({data_collection}) => {
      if (!data_collection?.length) return;
      ++revision;
      pending = null;
      update();
    });
    browser.permissions.onRemoved.addListener(removed => {
      if (!removed.data_collection?.length) return;
      ++revision;
      pending = null;
      const knewGrant = granted.size > 0;
      for (const key of removed.data_collection) granted.delete(key);
      if (knewGrant) notify();
      update();
    });
    update();
  }
};
