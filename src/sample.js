// Only supported public-format identifiers leave the card. Never forward raw URLs or titles.
export const types = {
  answer:"知乎回答", article:"知乎专栏", bili:"B 站视频",
  movie:"豆瓣影评", book:"豆瓣书评", music:"豆瓣乐评", www:"豆瓣长评"
};
export const topics=["未分类","科技","财经","教育","影视","图书","音乐","游戏"];
export function validSample(x) {
  if (!x || Object.keys(x).sort().join()!=="action,id,likes,score,topic,type" ||
      typeof x.type!=="string" || !Object.hasOwn(types,x.type) || typeof x.id!=="string") return false;
  return (x.type==="bili" ? /^BV[a-zA-Z0-9]{10}$/ : /^\d{1,24}$/).test(x.id)
    && (x.likes===null || Number.isSafeInteger(x.likes) && x.likes>=0 && x.likes<=1e9)
    && Number.isInteger(x.score) && x.score>=0 && x.score<=100 && topics.includes(x.topic)
    && ["unknown","collapsed","expanded","clicked","detail"].includes(x.action);
}

export function doubanId(raw) {
  try {
    const url=new URL(raw);
    const type=/^(movie|book|music|www)\.douban\.com$/.exec(url.hostname)?.[1];
    const id=/^\/review\/(\d{1,24})\/?$/.exec(url.pathname)?.[1];
    return id && type ? type+":"+id : null;
  } catch { return null; }
}
export function metadata(key,node,score,action) {
  if (!key || !node?.isConnected) return null;
  const [type,id]=key.split(":");
  const vote=node.querySelector('meta[itemprop="upvoteCount"], .VoteButton--up, .vote-up .vote-count, .up-count, .video-like-info, .like-count');
  const label=vote?.content ?? vote?.textContent ?? "";
  // "12", "1,234", "赞同 1.2 万". A count that is shown as 0 is 0; null means no count could be read.
  const count=label.replace(/[,\s\u200b-\u200d]/g,"").match(/^(?:赞同|有用|点赞)?(?:(\d+)|(\d+(?:\.\d+)?)万)$/);
  const likes=!count?null:count[1]!=null?Number(count[1]):Math.round(Number(count[2])*1e4);
  const title=node.querySelector(".ContentItem-title, h1, h2, h3, .bili-video-card__info--tit, .video-title")?.textContent || "";
  const topic=({movie:"影视",book:"图书",music:"音乐"})[type] ??
    (topics.slice(1).find(k=>title.includes(k)) ?? "未分类");
  const sample={type,id,likes,score,topic,action};
  return validSample(sample)?sample:null;
}

// Retain only the scores seen since opt-in. Card remounts do not count as reading.
export function observations(post) {
  const seen=new Map(), early=new Map();
  let active=false;
  function push(key,node,score,action,update) {
    if (!active || !key) return;
    try {
      const sample=metadata(key,node,score,action);
      if (!sample) return;
      seen.set(key,score);
      if (seen.size>200) seen.delete(seen.keys().next().value);
      post({type:"research",sample,update});
    } catch { /* Never interrupt scoring on a detached card. */ }
  }
  return {
    set(on) { active=!!on; if (!active) { seen.clear(); early.clear(); } },
    get active(){return active;},
    result(key,node,score,action) {
      push(key,node,score,early.get(key) ?? action,false);
      early.delete(key);
    },
    event(key,node,action) {
      if (!active || !key) return;
      if (seen.has(key)) push(key,node,seen.get(key),action,true);
      else {
        // The card may be opened while its first inference is in flight.
        early.set(key,action);
        if (early.size>100) early.delete(early.keys().next().value);
      }
    }
  };
}
