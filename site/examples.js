// Six fictional examples scored offline by ZhiHuman 0.8. No inference or site requests here.
(() => {
  const $ = (id) => document.getElementById(id),
    one = (s, root = document) => root.querySelector(s),
    many = (s, root = document) => [...root.querySelectorAll(s)];
  const header = one("header.top");
  const escapeText = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
  const scores = {
    z6: {
      text: "海边最动人的时刻，往往藏在那些不经意的瞬间。清晨的第一缕阳光洒向海面，粼粼波光如同散落的碎金，在微风中轻轻跳跃。脚下的细沙柔软而温暖，耳畔的浪潮声此起彼伏，仿佛大自然为你奏响了一曲舒缓的乐章。\n——以上出自我订的那间房的介绍，哈哈哈。去的那天阵风8级，出门没五分钟，直接给我吹得美瞳都掉了……房东说想看海的话坐 6 路到终点站，也就十几站地吧，啥？十几站？我订的海景房诶！后来真去坐了，去程下的雨，原路坐回来雨停了，整整一路的彩虹，司机大哥还特意帮忙在观景台停了下，车上一共仨乘客，一老头一老太太加我，拍了可能有十多分钟。",
      pct: 100,
      level: "some",
      strongChars: 96,
      chars: 260,
      marks: [
        [0, 22, "strong"],
        [22, 56, "strong"],
        [56, 96, "strong"],
        [97, 117, "weak"],
        [117, 146, "weak"],
        [146, 186, "weak"],
        [186, 261, "weak"],
      ],
    },
    z9: {
      text: "我在渡口等末班船。卖橘子的阿姨收起了遮阳伞，留了把小凳子给我。晚霞把海面染成了温柔的橘红色，远处的灯塔在暮色中若隐若现。她喊我，说别光顾着看，脚底下的袋子要被潮水卷走了。\n沈家门过去的船票，一个人 100，来回就去了 400，住庙子湖，不记得是 80 还是 100 一晚了，反正是没空调的……坐船我晕得一塌糊涂，包里带了两盒晕船药的，死活找不到！\n晚上快十点小卖部都关了，楼下阿婆端上来个白色的搪瓷盆，让下去吃面。\n印象特别深的一点，那地方路灯少得可怜，阿婆家厨房后面门一开就能看见海，黑漆漆的一大片，渔船灯光稀稀拉拉的，算上我俩就仨人在那儿蹲着吸溜面条，那个舒服劲儿。\n（图拍糊了就不贴了，别问，问就是红米 2）",
      pct: 0,
      level: "clear",
      strongChars: 0,
      chars: 303,
      marks: [],
    },
    d3: {
      text: "二刷，补点细节。开场小孩拿手指在玻璃上画的那个圈，片尾有！我还很无聊地拿手机掐了个表，02分11秒和最后倒数第二个镜头。\n几个穿帮（？）：\n① 男主找他妈拿钥匙，前一个镜头里墙上挂历翻到 6 月了，下一秒变 5 月。这个我也没看太清，坐第三排脖子都快断了……\n② 去码头那段有点搞笑，老家就在那儿的表示，走后门出去拐个弯儿就到的事，两人骑小电驴骑了大概有两首歌的时间哈哈哈哈哈。\n③ 42 分左右那段，船上报站的方言念错了啊！东澳的澳我们这儿念ao一声，字幕倒是没打错。\n另，求插曲歌名！！散场亮灯保洁阿姨进来赶人，没等到字幕走完。",
      pct: 69,
      level: "some",
      n: 224,
    },
    d2: {
      text: "看完这部电影，我一直在想一个问题，究竟是什么让我们不断回望故乡？《渡口以南》给出了一个温柔而坚定的答案。影片以一座即将停运的渡口为切入点，通过一对母子的日常生活，展现了时代变迁下普通人的情感困境。从叙事层面来看，导演巧妙地运用双线并行的结构，将过去与现在交织在一起，赋予了故事更加丰富的层次感。在视听语言上，冷暖色调的交替与环境音的巧妙运用相得益彰，营造出极具感染力的氛围。更难能可贵的是，影片并没有刻意煽情，而是通过大量留白，让观众在沉默中感受到亲情的重量。这是一部值得反复品味的诚意之作。",
      pct: 100,
      level: "ai",
      n: 225,
    },
    b2: {
      text: "在这条蜿蜒的沿海公路尽头，矗立着一座守望了百年风浪的灯塔。每当夜幕降临，它就会准时亮起，为往来的船只指引方向。今天，就让我们一起走近这座海边的地标，揭开它鲜为人知的故事。沿着斑驳的石阶拾级而上，映入眼帘的是一望无际的蔚蓝大海。这里的每一块砖石，都见证了无数次潮起潮落，也承载着一代又一代守塔人的青春与梦想。随着时代的发展，现代化的导航设备逐渐普及，灯塔的功能也在悄然发生着变化。然而，它所象征的坚守与希望，依然深深地扎根在人们心中。如果有机会来到这里，不妨放慢脚步，感受这份跨越时光的宁静与美好。",
      pct: 100,
      level: "ai",
      n: 226,
    },
    b4: {
      text: "唉唉唉等会等会 是这个门不 啊前面儿 还在前面儿是吧 你们先走你们先走 哎呦我去 我这个背的太重了我 哦对了哥几个 刚才有人问我早上这趟轮渡能不能上小车啊 我过去问一下\n师傅咱这个六点这趟能上车不能啊 啥啊 那得走那边啊 噢噢这是光坐人的啊 人跟自行车是吧 哦哦好 好嘞好嘞谢谢您了\n听见了没 家人们 人这个说是啊 小车你得去那个西边的那个码头 我给你们指一下啊 看得见不 那个那个上头有个白的那个楼 就那边啊 我反正也没开车 我就骑的车 我就搁这儿走了啊",
      pct: 0,
      level: "clear",
      n: 201,
    },
  };
  let tag = 0;
  function coast(kind, small = false) {
    const k = "sea" + ++tag;
    const sunset = kind === 1;
    const [sky, mist, sea, deep, far, near, rock, light, moon] = [
      ["#569bb5", "#ffe8bd", "#69b0b9", "#115672", "#98b2b8", "#518796", "#17394f", "#fff7d7", "#fff4ca"],
      ["#f48b71", "#ffda87", "#f69d71", "#d96961", "#dc8161", "#995466", "#382b4b", "#ffedb9", "#fff1ab"],
      ["#776c9d", "#ffcca8", "#d79a94", "#555787", "#a67c91", "#6a5b83", "#2e375a", "#ffe1a2", "#fff3c5"],
    ][kind];
    const sx = sunset ? 425 : 350;
    let ripples = "",
      trees = "";
    for (let i = 0; i < 90; i++) {
      const t = ((i * 3571) % 89) / 89,
        y = 164 + t * 134,
        x = (i * 283) % 650;
      const h = 1 + t * 2,
        j = sx + Math.sin(i * 6.6) * (t * 48 + 17);
      ripples += `<path d="M${x} ${y}h${8 + t * 32}" stroke="${i % 3 ? light : rock}" opacity=".22" stroke-width="${h / 2}"/>`;
      if (i % 3 === 1)
        ripples += `<path d="M${j - 17} ${y}h${13 + 28 * t}" stroke="${light}" opacity=".83" stroke-width="${h}"/>`;
    }
    for (let i = 0; i < 45; i++) {
      const t = i / 45,
        x = 660 - 170 * t,
        y = 122 + 85 * t,
        ht = 10 + 21 * Math.sin(i * 75) ** 2 + 32 * (1 - t);
      trees += `<path d="M${x} ${y - ht}l${ht * 0.2} ${ht}h-${ht * 0.4}Z" fill="${near}"/>`;
    }
    return `<svg class="coast" viewBox="${small ? "150 0 350 350" : "0 0 640 360"}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs>
 <linearGradient id="${k}sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${mist}"/></linearGradient>
 <linearGradient id="${k}water" x2=".15" y2="1"><stop stop-color="${sea}"/><stop offset="1" stop-color="${deep}"/></linearGradient>
 </defs>
 <path d="M0 0h640v190H0z" fill="url(#${k}sky)"/>
 <circle cx="${sx}" cy="126" r="${sunset ? 60 : 53}" fill="${moon}"/>
 <path d="M0 63h143l54 4H0M224 98l132-4 24 4M470 77l170-10v10M394 104l167 3h-88" fill="${light}" opacity=".54"/>
 <path d="M0 98l83 35 69-21 92 34 38-11 89 29 112-22 60-27 32 10 65-19v81H0" fill="${far}"/>
 <path d="M0 118l127 23 40-4 130 35H0M640 109l-72 36-36-3-107 31h215" fill="${near}"/>
 <path d="M0 163h640v197H0z" fill="url(#${k}water)"/>
 ${ripples}
 <g fill="none" stroke="${rock}" stroke-width="3.2" stroke-linecap="round"><path d="M284 64q10 0 15 9 4-8 15-11M311 51q7 0 10 5 2-6 10-7M338 71q6-1 9 4 2-4 7-6"/></g>
 ${
   sunset
     ? `<path d="M0 198l53-9 57-36 31-13 35 8 17-3 27 23 72 31 54 12-129 22L0 228M640 164l-65 12-77 20 142 12" fill="${rock}"/>
 <g transform="translate(169 49)"><path fill="${rock}" d="M-17 24h34l9 90h-53zM-20 11 0-5 20 11zM-15 11h30v18h-30z"/><path fill="${light}" d="M4 30h10l8 71H8zM-10 14h20v9h-20z"/><path d="M-18 52h36l2 16h-39" fill="#b93a36"/><path fill="${rock}" d="M-56 84l23-15 29 15v28h-52zM-31 24h62v4h-62z"/><path d="M-47 88h7v8h-7z" fill="${light}"/></g>`
     : `
 ${trees}<path d="M640 112l-83 50-47 6-82 39h212M0 118l91 28 118 61H0" fill="${near}"/>
 <path d="M136 221l79-6 42 4-30 4-42-1-49 5" fill="${light}"/>
 <g transform="translate(210 204)"><path d="M0 0h78L66 12H11zM22-20h37V0H22zM15-23h48v4H15z" fill="${light}"/><path d="M26-15h8v7h-8zm11 0h8v7h-8zm11 0h7v7h-7zM7 7h62l-5 7H10zM38-42h2v19h-2" fill="${rock}"/><path d="M40-42l18 5-18 4" fill="#d74835"/></g>`
 }
 <path d="M640 222l-112 32-71 14-62 23-155 51L0 310v50h640" fill="${near}"/>
 <path d="M640 251l-101 15-58 28-77 3-112 39-149-40-143-16v80h640" fill="${rock}"/>
 </svg>`;
  }
  function glyph(name, size = 16) {
    const shapes = {
      search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
      play: '<rect x="2" y="4" width="20" height="16" rx="4"/><path d="m10 9 5 3-5 3z"/>',
      bili: '<rect x="2" y="6" width="20" height="15" rx="4"/><path d="m6 2 4 4m8-4-4 4M8 12v3m8-3v3"/>',
    };
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="${name === "bili" ? 2.2 : 1.7}" stroke-linecap="round" stroke-linejoin="round">${shapes[name]}</svg>`;
  }

  const $try = $("platforms"),
    list = $("scene-list"),
    readBox = $("reader"),
    caption = $("caption"),
    say = $("announce");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let platform = "z",
    timer,
    shown = true,
    running = false;
  const sites = {
    z: { name: "知乎", link: "zhihu", place: "知乎推荐流", scope: "回答全文", help: "点分数看标记，点标题读全文。" },
    b: {
      name: "B 站",
      link: "bilibili",
      place: "B 站字幕",
      nav: ["首页", "动态", "热门"],
      scope: "中文字幕",
      help: "分数来自中文字幕，点封面读字幕。",
    },
    d: {
      name: "豆瓣",
      link: "douban",
      place: "豆瓣影评",
      nav: ["影评", "选电影", "排行榜"],
      scope: "影评全文",
      help: "影评逐条标记，短评不足 200 字会跳过。",
    },
  };
  const info = {
    b2: ["沿海公路尽头，有座百年灯塔", "潮汐观察员", 1, "6.8 万", "08:42"],
    b4: ["赶上清晨六点的第一班渡船", "山河手记", 0, "3.2 万", "12:05"],
    d3: ["电影里的渡口，就在我家楼下", "夏末放映室", 2, "126", "18"],
    d2: ["关于离别，关于故乡", "浅滩", 0, "63", "12"],
  };
  const guides = (p) => `<a class="p-guide" href="install/chrome/#${sites[p].link}">${sites[p].name}指南 →</a>`;
  const dots = `<svg data-zh-dots width="20" height="8" viewBox="0 0 20 8" fill="currentColor" aria-hidden="true"><circle cx="3" cy="4" r="2.25" opacity=".45"/><circle cx="10" cy="4" r="2.25" opacity=".72"/><circle cx="17" cy="4" r="2.25"/></svg>`;
  function summary(id) {
    const s = scores[id];
    return `${sites[id[0]].scope}中，带有 AI 写作信号的句子占已检测文字的 ${s.pct}%。`;
  }
  function badge(id) {
    const p = id[0],
      s = scores[id],
      zh = p === "z",
      typ = zh ? "zhai" : p === "b" ? "zhb" : "zh-douban";
    const text = s.pct + "% AI",
      tip = summary(id) + (zh && s.pct ? " 点分数切换高亮。" : "");
    const bar = zh
      ? `<span class="zhai-bar"><i class="zhai-weak" style="width:${s.pct}%"></i><i class="zhai-strong" style="width:${(100 * s.strongChars) / s.chars}%"></i></span>`
      : "";

    const head = `class="${typ}-badge example-badge" data-ref="${id}" data-level="${s.level}" data-state="done" title="${tip}" aria-label="${text}。${tip}"`;
    const insides = `<span class="value">${bar}${text}</span><span class="waiting">${dots}</span>`;
    return zh ? `<button ${head} data-hl="" aria-pressed="false">${insides}</button>` : `<span ${head}>${insides}</span>`;
  }
  function story(id, limit = Infinity) {
    const { text, marks } = scores[id];
    let out = "",
      from = 0;
    for (const [a, b, level] of marks) {
      if (a >= limit) break;
      out +=
        escapeText(text.slice(from, a)) + `<mark class="${level}">${escapeText(text.slice(a, Math.min(b, limit)))}</mark>`;
      from = b;
    }
    return out + escapeText(text.slice(from, limit));
  }
  function avatar(kind) {
    return `<span class="profile">${coast(kind, true)}</span>`;
  }
  const feedItems = [
    ["z6", "在海边住一晚，真的有想象中那么浪漫吗？", "山海之间", 18, 5, 11, 3, 55, 21],
    ["z9", "去东极岛玩，有什么让你念念不忘的事？", "青屿来信", 653, 49, 185, 21, 70, 21],
  ];
  const downAngle = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 9.7 6 4.3 6-4.3" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1"/></svg>`;
  function island() {
    let village = "";
    for (let i = 0; i < 29; i++) {
      const x = 223 + ((i * 47) % 148),
        y = 99 - (x - 225) * 0.22 + Math.floor(i / 10) * 11,
        w = 10 + (i % 6),
        h = 10 + ((i * 5) % 7);
      village += `<g transform="translate(${x} ${y})"><path d="M0 0h${w}v${h}h-${w}z" fill="${["#fef1cd", "#e9caa6", "#f6e5c4", "#e0dfce"][i % 4]}"/><path d="M0 0l-3 3v${h}l3-3" fill="#678895"/><path d="M-3 1 3-4h${w - 4}l3 5z" fill="${["#af593f", "#34586d", "#d28252"][i % 3]}"/><path d="M3 3h3v4H3m6-4h2v4H9" fill="#315062"/></g>`;
    }
    let ripples = "";
    for (let j = 0; j < 86; j++)
      ripples += `<path d="M${(j * 173) % 296} ${106 + ((j * 11) % 105)}h${3 + (j % 16)}" stroke="${j % 2 ? "#ddffff" : "#106482"}" stroke-width="${0.6 + (j % 3) * 0.3}" opacity=".44"/>`;
    return `<svg role="img" aria-label="海岛渡口和沿岸的房子，示意插画" viewBox="0 0 380 210" preserveAspectRatio="xMidYMid slice">
 <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#599dc5"/><stop offset=".96" stop-color="#ffeacc"/></linearGradient><linearGradient id="lake" x2=".3" y2="1"><stop stop-color="#608fac"/><stop offset=".6" stop-color="#4099a5"/><stop offset="1" stop-color="#197187"/></linearGradient></defs>
 <path fill="url(#sky)" d="M0 0h380v114H0z"/><circle cx="111" cy="61" r="26" fill="#ffedc0" />
 <path d="M0 23l55 5-5 3 71 1-121 5M164 45l37-5 62 4-31 2zM13 60l64-4 60 5H13" fill="#fff4db" opacity=".7"/>
 <path d="M0 75 55 81 78 75 113 91 167 64 181 66 223 51 275 85 380 21V111H0" fill="#83a4b2"/>
 <path d="M0 64 31 68 46 84 67 91 91 103H0M380 27l-32 12-32 17-23-4-99 53h186" fill="#477786"/>
 <path d="M0 84l18-1 38 11 32 10H0M380 64l-39-9-37 27-52 5-57 15h185" fill="#265668"/>
 <path fill="url(#lake)" d="M0 103h380v107H0z"/>${ripples}
 <path d="M72 109h72m-56 5h37m-56 4h46m-16 6h43m-69 8h44" stroke="#ffdf9b" stroke-width="1.7"/>
 <path d="M380 68l-74 25-63 13-79 18 29 2 36 10 91 9 60 7" fill="#315755"/>
 ${village}
 <path d="M181 123h199v87H245l40-20-21-2 51-14-4-14-49-12z" fill="#485b52"/><path d="M173 123h169l38 10v12l-34-6-75 2-38-11h-60z" fill="#cbb89d"/>
 <path d="M205 133h74l39 33-17 6-53-29z" fill="#f2dab3"/><path d="M234 143h37l-8 5h-21M194 136h29l-5 4h-19" fill="#fff"/>
 <path d="M87 150h83l-11 11H97z" fill="#20394a"/><path d="M94 154h71l-6 4H99zM101 140h44v10h-44zM94 136h57v4H94" fill="#fff9e0"/><path d="M112 140v8m9-8v8m10-8v8m-15-25v15" stroke="#355166" stroke-width="2"/>
 <path d="M0 162l28 10 20 13 39 3 69 22H0M380 143l-28 12-26 32-48 12-29 11h131z" fill="#173c45"/>
 <path d="M171 36q6-2 10 4 3-7 10-8m-39 17q6-2 9 3 2-6 10-7" stroke="#203e4c" fill="none" stroke-width="2.2" stroke-linecap="round"/>
 </svg>`;
  }
  function toolbarIcon(k) {
    const icons = {
      up: "M3.5 18.5a1.6 1.6 0 0 1-1.4-2.4l8.5-14a1.7 1.7 0 0 1 2.8 0l8.5 14a1.6 1.6 0 0 1-1.4 2.4z",
      comment:
        "M12 2C5.7 2 1 6.1 1 11.6s4.6 9.6 11 9.6c1.6 0 3.2-.3 4.6-.9l4 1.8c.7.3 1.2-.3 1-1l-1.2-4C22 15.5 23 13.6 23 11.4 23 6.1 18 2 12 2Z",
      heart: "M12 21.8C8 19.4 1 14.1 1 8.1A6 6 0 0 1 12 5a6 6 0 0 1 11 3.1c0 6-7 11.3-11 13.7Z",
      star: "M10.6 1.9a1.6 1.6 0 0 1 2.8 0l2.8 5.7 6.1.9c1.4.2 1.7 1.8.8 2.7l-4.5 4.3 1 6.1c.3 1.4-1.1 2.3-2.3 1.7L12 20.4l-5.3 2.9c-1.2.6-2.6-.3-2.3-1.7l1-6.1L1 11.2c-1-.9-.7-2.5.8-2.7l6-.9Z",
      share:
        "M14.4 2.2c-.7-.6-1.6-.1-1.6.8v4C6 7.7 2.4 11.2 1 19.4c-.1 1 .8 1.6 1.5.9 3.2-3.3 6.9-4.3 10.3-4.3v4c0 .9 1 1.4 1.6.8l8.3-8.4a1.5 1.5 0 0 0 0-2.1Z",
    };
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
  }
  function feedRow([id, title, name, likes, comments, stars, hearts, limit, mobileLimit]) {
    const pic = id === "z9";
    const label = badge(id);
    const rich = story(id);
    const preview =
      '<span class="wide-snippet">' +
      story(id, limit) +
      '</span><span class="brief-snippet">' +
      story(id, mobileLimit) +
      "</span>";
    const media = pic ? '<span class="z-picture">' + island() + "</span>" : "";
    return `<article class="ContentItem AnswerItem feed-card" data-id="${id}">
 <h3 class="ContentItem-title"><button data-read aria-expanded="false" aria-controls="rich-${id}">${title}</button>${label}</h3>
 <div class="z-reading ${pic ? "with-pic" : ""}">${media}<div class="z-text"><span class="z-writer">${name}：</span><span class="z-cut">${preview}</span><span class="z-whole" id="rich-${id}" hidden>${rich}</span><span class="z-cut">... </span><button class="z-more" data-read aria-expanded="false" aria-controls="rich-${id}"><span>阅读全文</span>${downAngle}</button></div></div>
 <div class="z-reactions" aria-hidden="true"><span class="z-votes"><span>${toolbarIcon("up")}赞同 ${likes}</span><span>${toolbarIcon("up")}</span></span>
 <span>${toolbarIcon("comment")}${comments} 条评论</span><span>${toolbarIcon("star")}${stars}</span><span>${toolbarIcon("heart")}${hearts}</span><span>${toolbarIcon("share")}分享</span><span><svg width="14" height="16" viewBox="0 0 18 16" fill="currentColor"><circle cx="3" cy="8" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/></svg></span></div></article>`;
  }
  function feedPage() {
    return `<section class="window w-z zh-list" aria-label="知乎推荐流示例">${feedItems.map(feedRow).join("")}</section>`;
  }
  let tipTimer;
  function dismissTips() {
    clearTimeout(tipTimer);
    many(".zh-list [data-hint]").forEach((el) => delete el.dataset.hint);
  }
  function setHighlight(card, on) {
    const b = one(".zhai-badge", card);
    b.dataset.hl = on ? "on" : "";
    b.setAttribute("aria-pressed", String(on));
    card.classList.toggle("marked", on);
  }
  function switchMark(card) {
    if (!shown || running) return;
    const s = scores[card.dataset.id],
      b = one(".zhai-badge", card);
    dismissTips();
    if (!s?.marks.length) {
      b.dataset.hint = "这一条没有被标记的句子";
      say.textContent = b.dataset.hint;
      tipTimer = setTimeout(dismissTips, 2500);
      return;
    }
    const next = !card.classList.contains("marked");
    card.dataset.override = next ? "on" : "off";
    setHighlight(card, next);
  }
  function toggleStory(card) {
    dismissTips();
    const state = card.classList.toggle("unfold");
    for (const el of many("[data-read]", card)) el.setAttribute("aria-expanded", String(state));
    one(".z-whole", card).hidden = !state;
    many(".z-cut", card).forEach((el) => (el.hidden = state));
    one(".z-more span", card).textContent = state ? "收起" : "阅读全文";
    if (scores[card.dataset.id]?.marks.length && card.dataset.override !== "off")
      setHighlight(card, state || card.dataset.override === "on");
    const r = card.getBoundingClientRect(),
      margin = header.offsetHeight + 12;
    if (r.top < margin || r.top > innerHeight - 110) scrollTo({ top: scrollY + r.top - margin, behavior: "instant" });
  }
  $try.addEventListener("keydown", (e) => {
    if (e.key === "Escape") dismissTips();
  });

  function video(id) {
    const [title, name, k, plays, duration] = info[id];
    return `<article class="video-item" data-id="${id}"><button data-open="${id}" aria-label="查看示例字幕，${title}"><span class="video-face zhb-host">${coast(k)}${badge(id)}<span class="duration">${glyph("play")} ${plays}<span>${duration}</span></span></span>
 <strong>${title}</strong></button><div class="up-info"><b>UP</b> ${name} · 昨天</div></article>`;
  }
  function review(id) {
    const [title, name, k, likes, replies] = info[id];
    return `<article class="db-post" data-id="${id}">
 <div class="post-author">${avatar(k)}<span class="db-author">${name}</span><span class="stars">★★★★☆</span><span>看过《渡口以南》</span></div>
 <div class="db-title"><button data-open="${id}">${title}</button>${badge(id)}</div>
 <div class="post-text">${escapeText(scores[id].text.slice(0, id === "d3" ? 60 : 61))}… <button data-open="${id}">（展开）</button></div>
 <div class="post-tools"><span>有用 ${likes}</span><span>没用 3</span><span>${replies} 条回复</span></div></article>`;
  }
  function masthead(p) {
    const logo = p === "b" ? glyph("bili", 25) + "哔哩哔哩" : "豆瓣电影";
    return `<div class="fake-nav" aria-hidden="true"><strong>${logo}</strong>${sites[p].nav.map((t, i) => `<span class="${i ? "" : "here"}">${t}</span>`).join("")}<span class="search-icon">${glyph("search", 17)}</span></div>`;
  }
  function paper(p) {
    let inner;
    if (p === "z") return feedPage();
    if (p === "b") inner = `<div class="video-grid">${video("b2")}${video("b4")}</div>`;
    if (p === "d") inner = review("d3") + review("d2");
    return `<section class="window w-${p}" aria-label="${sites[p].place}示例">${masthead(p)}<div class="paper-body">${inner}</div></section>`;
  }
  function render() {
    stop();
    tag = 0;
    for (const btn of many("[data-site]", $try)) btn.setAttribute("aria-pressed", String(btn.dataset.site === platform));
    list.innerHTML = '<div class="display-case">' + paper(platform) + "</div>";
    updateState();
  }
  function stop() {
    clearTimeout(timer);
    running = false;
    dismissTips();
  }
  function updateState() {
    $try.dataset.phase = running ? "loading" : shown ? "on" : "off";
    one(".mode-toggle", $try).setAttribute("aria-checked", String(shown));
    const notice = !shown
      ? "已隐藏分数。打开「显示人乎标记」可查看变化。"
      : running
        ? "正在演示本机检测…"
        : sites[platform].help;
    caption.innerHTML = notice + " " + guides(platform);
    say.textContent =
      running || !shown
        ? notice
        : many(".example-badge", list)
            .map((el) => summary(el.dataset.ref))
            .join(" ");
    many(".example-badge", list).forEach((el) => {
      el.toggleAttribute("inert", !shown);
      if (!shown) delete el.dataset.hint;
      if (running) el.setAttribute("aria-busy", "true");
      else el.removeAttribute("aria-busy");
      el.title = running
        ? el.dataset.ref[0] === "b"
          ? "正在检测中文字幕…"
          : "正在本机检测…"
        : shown
          ? summary(el.dataset.ref) + (el.tagName === "BUTTON" && scores[el.dataset.ref]?.pct ? " 点分数切换高亮。" : "")
          : "";
    });
  }
  function animate() {
    stop();
    shown = true;
    running = !reduced.matches;
    updateState();
    if (running)
      timer = setTimeout(() => {
        running = false;
        updateState();
      }, 1550);
  }
  function openStory(id) {
    if (running) {
      stop();
      updateState();
    }
    const p = id[0],
      s = scores[id],
      site = sites[p];

    const [title, name] = info[id];
    const active = shown;
    $("reader-title").textContent = site.place + " · 示例";
    $("reader-body").innerHTML =
      `<article class="expanded w-${p}" data-id="${id}"><h3>${title}</h3><div class="byline">${name} <span>${s.n} 字</span>${active ? badge(id) : ""}</div>
 <div class="post-text">${escapeText(s.text)}</div>
 <div class="reader-note">${active ? summary(id) : "人乎标记已隐藏。"}<br>内容为虚构示例，分数由人乎 0.8 模型预先计算。${guides(p)}</div></article>`;
    readBox.showModal();
    readBox.scrollTop = 0;
  }
  readBox.addEventListener("click", (e) => {
    if (e.target === readBox) {
      const rect = readBox.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        readBox.close();
    }
  });
  one("button", readBox).onclick = () => readBox.close();
  readBox.onclose = () => {
    if (!readBox.open) $("reader-body").replaceChildren();
  };
  $try.addEventListener("click", (e) => {
    const zh = e.target.closest(".zh-list");
    if (zh) {
      const action = e.target.closest("button");
      if (action) {
        const card = action.closest("article");
        if (action.matches(".zhai-badge")) switchMark(card);
        else if (action.hasAttribute("data-read")) toggleStory(card);
      }
      return;
    }
    const open = e.target.closest("[data-open]");
    if (open) {
      openStory(open.dataset.open);
      return;
    }
    const tab = e.target.closest("[data-site]");
    if (tab) {
      if (platform !== tab.dataset.site) {
        platform = tab.dataset.site;
        render();
      }
      return;
    }
    if (e.target.closest(".mode-toggle")) {
      if (shown) {
        stop();
        shown = false;
        updateState();
      } else animate();
      return;
    }
  });
  render();
  $("example-controls").hidden = false;
})();
