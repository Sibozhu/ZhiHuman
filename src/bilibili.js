// Subtitles of a Bilibili video. The reader runs in the video page's own JavaScript world (bilibili_main.js), so its
// requests are the page's own: same origin rules, and the reader's Bilibili login.
//
// What Bilibili does, as tested in December 2026:
// - Subtitle lists go only to a logged-in reader. Without a login the player API answers with an empty list and
//   need_login_subtitle: true. The subtitle file itself is a signed CDN address that needs no login.
// - The list has to come from the signed player API, /x/player/wbi/v2. The older /x/player/v2 often answers with another
//   video's subtitles (5 of 15 calls in a test), even for a video that has none.
// - Bilibili's own tracks have lan "ai-…" and type 1. ai_type tells how they were made: 0 is speech recognition, 1 is
//   machine translation (an English talk can have an "ai-zh" track and nothing else). Uploaded tracks have type 0.
import { md5 } from "./md5.js";

const API = "https://api.bilibili.com";

// The video a page shows: { bvid } or { aid }, and its part (p, from 1). Null for anything that is not a video page.
export function bilibiliVideo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/(^|\.)bilibili\.com$/.test(u.hostname) || u.hostname === "space.bilibili.com") return null;
  const p = Math.max(1, Number.parseInt(u.searchParams.get("p") ?? "1", 10) || 1);
  const path = u.pathname.replace(/^\/[a-z]{2}(?:-[a-zA-Z]+)?\//, "/");
  const m = /^\/video\/(?:(BV[0-9A-Za-z]{10})|av(\d+))/i.exec(path);
  if (m) return m[1] ? { bvid: m[1], p } : { aid: Number(m[2]), p };
  // Playlists and watch-later play a video named in the query.
  const bvid = path.startsWith("/list/") ? u.searchParams.get("bvid") : null;
  return bvid && /^BV[0-9A-Za-z]{10}$/.test(bvid) ? { bvid, p } : null;
}

// Bilibili's WBI request signature: a key mixed from two image names the nav API returns, appended to the sorted
// query, hashed with MD5.
const MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52];
const keyOf = (url) => String(url).split("/").pop().split(".")[0];
export function wbiQuery(params, imgUrl, subUrl, wts = Math.floor(Date.now() / 1000)) {
  const raw = keyOf(imgUrl) + keyOf(subUrl);
  const mixin = MIXIN.map((i) => raw[i]).join("").slice(0, 32);
  const all = { ...params, wts };
  const query = Object.keys(all).sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ""))}`).join("&");
  return `${query}&w_rid=${md5(query + mixin)}`;
}

const isAi = (t) => String(t.lan).startsWith("ai-");
const machineTranslated = (t) => isAi(t) && t.ai_type === 1;

// The track to read in a language ("zh" unless another is asked for): one the uploader provided (usually a corrected
// transcript), else Bilibili's own speech recognition (ai-zh, ai-en…). A machine translation is never read: it is
// machine-written text whoever spoke.
export function pickTrack(subtitles, lang = "zh") {
  const list = (subtitles ?? []).filter((t) => t.subtitle_url && !machineTranslated(t));
  return list.find((t) => String(t.lan).toLowerCase().startsWith(lang)) ?? list.find((t) => t.lan === `ai-${lang}`) ?? null;
}

// What the tracks say about the language spoken: "zh" when Bilibili recognised Chinese speech, "other" when it
// recognised another language or translated into Chinese, null when they do not say (uploaded tracks only).
export function spokenLanguage(subtitles) {
  const ai = (subtitles ?? []).filter(isAi);
  if (ai.some((t) => t.lan === "ai-zh" && !machineTranslated(t))) return "zh";
  if (ai.some((t) => machineTranslated(t) || t.lan !== "ai-zh")) return "other";
  return null;
}

// The subtitle tracks of the part a page shows, and what is known of the part: { status: "list", subtitles, needLogin,
// aid, bvid, cid, title, part, duration, loggedIn, tracks, spoken }, or { status: "error", code, message } when Bilibili
// answers with an error. Throws when a request fails. `shared` is as for readBilibiliSubtitles.
export async function readSubtitleList(href, fetchJson = defaultFetchJson, shared = null) {
  const video = bilibiliVideo(href);
  if (!video) return { status: "error", message: "这不是 B站的视频页面" };
  const view = await fetchJson(`${API}/x/web-interface/view?${video.bvid ? `bvid=${video.bvid}` : `aid=${video.aid}`}`);
  if (view.code !== 0 || !view.data) return { status: "error", code: view.code, message: view.message || `视频信息请求失败(${view.code})` };
  const { aid, bvid, title } = view.data;
  const part = view.data.pages?.find((x) => x.page === video.p) ?? view.data.pages?.[0];
  const cid = part?.cid ?? view.data.cid;
  const fresh = shared?.nav && Date.now() - shared.navAt < 600e3;
  const nav = fresh ? shared.nav : await fetchJson(`${API}/x/web-interface/nav`);
  if (shared && !fresh && nav.data?.wbi_img) { shared.nav = nav; shared.navAt = Date.now(); }
  const img = nav.data?.wbi_img;
  if (!img?.img_url || !img?.sub_url) return { status: "error", code: nav.code || null, message: nav.code && !nav.data ? nav.message || `签名参数请求失败(${nav.code})` : "没有拿到 B站的请求签名参数" };
  const player = await fetchJson(`${API}/x/player/wbi/v2?${wbiQuery({ aid, cid }, img.img_url, img.sub_url)}`);
  if (player.code !== 0) return { status: "error", code: player.code, message: player.message || `字幕列表请求失败(${player.code})` };
  const subtitles = player.data?.subtitle?.subtitles ?? [];
  return { status: "list", subtitles, needLogin: player.data?.need_login_subtitle === true,
    aid, bvid, cid, title, part: (view.data.pages?.length ?? 1) > 1 ? { p: part?.page ?? 1, title: part?.part ?? "" } : null,
    duration: part?.duration ?? view.data.duration ?? null, loggedIn: nav.data?.isLogin === true, tracks: subtitles.map((t) => t.lan),
    spoken: spokenLanguage(subtitles) };
}

// The cues of a track from readSubtitleList: [{ start, end, text }], times in milliseconds. Throws when the request fails.
export async function readTrack(track, fetchJson = defaultFetchJson) {
  const file = await fetchJson(track.subtitle_url.replace(/^\/\//, "https://"), "omit");
  return (file.body ?? []).map((c) => ({ start: Math.round((c.from ?? 0) * 1000), end: Math.round((c.to ?? 0) * 1000), text: String(c.content ?? "") }));
}

// Runs in the page. Returns { status, ... }: "ok" with the cues, "login" when Bilibili wants a login for subtitles,
// "none" when the video has no subtitles, "translated" when its only Chinese subtitles are Bilibili's machine
// translation, "foreign" when it has only subtitles in other languages, "error" otherwise.
// `shared` may be an object kept between calls: the request-signing keys are then asked for once in ten minutes
// instead of once per video. An "error" result carries `code` when Bilibili or the network gave one (an API code such
// as -412, or an HTTP status), so a caller reading many videos can tell that it is being turned away.
export async function readBilibiliSubtitles(href = location.href, fetchJson = defaultFetchJson, shared = null) {
  try {
    const list = await readSubtitleList(href, fetchJson, shared);
    if (list.status !== "list") return list;
    const { status, subtitles, needLogin, ...base } = list;
    if (!subtitles.length) return { ...base, status: needLogin && !base.loggedIn ? "login" : "none" };
    const track = pickTrack(subtitles);
    if (!track && subtitles.some((t) => machineTranslated(t) && t.lan === "ai-zh")) return { ...base, status: "translated" };
    if (!track) return { ...base, status: "foreign", languages: subtitles.map((t) => t.lan_doc || t.lan) };
    const cues = await readTrack(track, fetchJson);
    return { ...base, status: "ok", lan: track.lan, lanDoc: track.lan_doc || track.lan, ai: track.lan.startsWith("ai-"), cues };
  } catch (e) {
    return { status: "error", code: e?.httpStatus ?? null, message: String(e?.message ?? e) };
  }
}

async function defaultFetchJson(url, credentials = "include") {
  const res = await fetch(url, { credentials });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status });
  return res.json();
}

// What the side panel says when there is nothing to score.
export function subtitleProblem(r) {
  if (r.status === "login") return "B站只向已登录的用户提供字幕。请在这个标签页登录 B站,然后再点「检测当前页面」。";
  if (r.status === "none") return "这个视频没有字幕:既没有 UP 主上传的字幕,也没有 B站 AI 字幕,无法检测。";
  if (r.status === "translated") return "这个视频说的不是中文,它的中文字幕是 B站用 AI 翻译的。机器翻译的文字本身就是 AI 写的,检测它看不出作者有没有用 AI,所以不检测。";
  if (r.status === "foreign") return `这个视频只有${r.languages?.length ? `「${r.languages.join("」「")}」` : "外语"}字幕。人乎目前只检测中文。`;
  if (r.status === "error") return `读取 B站字幕失败:${r.message}`;
  return null;
}
