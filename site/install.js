for (const button of document.querySelectorAll("[data-copy]")) {
  const source = document.getElementById(button.dataset.copy);
  const status = button.parentElement.querySelector(".copy-status");
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      status.textContent = "已复制";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(source);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "请手动复制所选内容";
    }
  });
}

// "复制链接" on a phone: the page's own address, to open on a computer. Where the clipboard is not allowed, the
// address is shown, selected, for the reader to copy.
for (const button of document.querySelectorAll("[data-copy-link]")) {
  const field = button.parentElement.querySelector(".copy-link");
  const status = button.parentElement.querySelector(".copy-status");
  const store = button.closest(".go")?.querySelector(".get-extension");
  const address = store?.href || location.href.split("#")[0];
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(address);
      status.textContent = "已复制，到电脑上打开";
    } catch {
      field.value = address;
      field.hidden = false;
      field.focus();
      field.select();
      field.setSelectionRange(0, address.length);
      status.textContent = store ? "" : "请复制选中的链接";
    }
  });
}

(()=>{
const el=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const hero=el('#stores');
if(!hero) return;
const choose=el('#choose'),opts=el('#choices');
const url={Edge:hero.dataset.edge,Chrome:hero.dataset.chrome};
const zip=k=>"https://github.com/Sibozhu/ZhiHuman/releases/latest/download/zhihuman-"+k.toLowerCase()+".zip";
const svg=body=>'<svg class="logotype" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
const logos={Chrome:svg('<circle cx="12" cy="12" r="10.2"/><circle cx="12" cy="12" r="4.3"/><path d="M12 7.7h9.1M8.3 14.1 3.6 6.3m12.1 7.8-4.8 8"/>'),Edge:svg('<path fill="currentColor" stroke="none" d="M21.6 17.3A10.75 10.75 0 0 1 2.1 16c-.1-2.9 2.5-6.5 6.3-6.5-4.3 4.8 2.1 13.6 13.2 7.8ZM1.2 12.6A10.8 10.8 0 0 1 12 1.2c6.4 0 10.7 4.8 10.7 10.1 0 3.6-2.4 5-5.7 5-3.9 0-6-1.8-6.6-3.6 1.6 1.2 5.3.8 5.3-1.6 0-2.1-2.1-4-5.6-4-4.3 0-7.2 2.4-8.9 5.5Z"/>'),pc:svg('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M7 21h10"/>')};
const ext='<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 13 13 3M3.5 3h9.5v9.5"/></svg>';
const down='<svg class="down" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 6 5 5 5-5"/></svg>';
const match=()=>['Chrome','Edge'].includes(client());
const phone=()=>client()==='Phone';
const names=['Chrome','Edge'];
const order=()=>client()==='Edge'?names.slice().reverse():names;
const attrs=' target="_blank" rel="noopener noreferrer"';
const storeLink=(k,cls,label)=>'<a class="'+cls+'" data-store="'+k+'" href="'+url[k]+'"'+attrs+'>'+label+'</a>';

const ua=navigator.userAgent;
const uaKind=/Mobi|Android|iPhone|iPad/.test(ua)?'Phone':/Edg\//.test(ua)?'Edge':/Firefox\//.test(ua)?'Firefox':/Chrome\//.test(ua)&&!/OPR\//.test(ua)?'Chrome':'Other';
const client=()=>uaKind;
function render(){
 const k=order()[0],ff=client()==='Firefox',mobile=phone();
 const main=mobile?'<button type="button" class="btn primary" data-store-copy="'+k+'">'+logos.pc+'复制 '+k+' 链接</button>':
  ff?'<a class="btn primary" href="install/firefox/"'+attrs+'>Firefox 临时安装 '+ext+'</a>':
  match()?storeLink(k,'btn primary',logos[k]+'安装到 '+k+ext):
  '<button type="button" class="btn primary" aria-haspopup="dialog" data-select>选择浏览器 '+down+'</button>';
 const label=mobile?'其他链接':'其他版本';
 const more='<span class="long">'+label+'</span><span class="short">更多</span>'+down;
 const secondary=client()==='Other'?'<a class="switch-store" href="#other-installs" aria-label="'+label+'">'+more+'</a>':
  '<button class="switch-store" type="button" aria-label="'+label+'" aria-haspopup="dialog" data-select>'+more+'</button>';
 hero.innerHTML=main+secondary;
 hero.querySelector('[data-select]')?.addEventListener('click',()=>chooser(mobile?'copy':'store'));
 all('#stores [data-store-copy]').forEach(b=>b.onclick=()=>copy(b.dataset.storeCopy));
 const g=el('.home-actions a'), altGuide=el('#other-installs a');
 if(k==='Edge'){
   g.href='install/edge/';
   g.firstChild.textContent='Edge 安装指南 ';
   el('.setup a').href='install/edge/#first-use';
   altGuide.querySelector('strong').firstChild.textContent='Google Chrome ';
 } else if(ff){
   g.href='install/firefox/';
   g.firstChild.textContent='Firefox 安装指南 ';
 }
 const other=k==='Chrome'?'Edge':'Chrome';
 altGuide.lastElementChild.textContent='从商店安装';
 altGuide.href=url[other];
 altGuide.target='_blank';
 altGuide.rel='noopener noreferrer';
}
let done;
async function copy(k){
 const feedback=choose.open?el('.feedback'):el('#snack');
 clearTimeout(done);feedback.replaceChildren();
 try{await navigator.clipboard.writeText(url[k]);feedback.textContent='已复制 '+k+' 链接，请在电脑上打开。';done=setTimeout(()=>feedback.replaceChildren(),3500)}
 catch{const input=document.createElement('input');input.readOnly=true;input.value=url[k];input.setAttribute('aria-label',k+' 安装链接');feedback.append('请选择并复制链接',input);input.select();input.focus()}
}
function chooser(purpose){
 const share=purpose==='copy',manual=purpose==='zip';
 el('#choose-label').textContent=share?'复制安装链接，在电脑上打开':manual?'下载 ZIP，手动安装':match()?'其他版本':'安装人乎';
 el('.feedback').replaceChildren();
 opts.innerHTML=order().filter(n=>manual||!match()||n!==client()).map(k=>{
  const label=logos[k]+'<span>'+(k==='Edge'?'Microsoft Edge':'Google Chrome')+(client()===k?'<span class="match">当前浏览器</span>':'')+'<small>'+(manual?'zhihuman-'+k.toLowerCase()+'.zip':share?'复制商店链接':k==='Edge'?'Microsoft Edge Add-ons':'Chrome Web Store')+'</small></span>'+ext;
  return share?'<button class="pick" data-store-copy="'+k+'">'+label+'</button>':manual?'<a class="pick" href="'+zip(k)+'"'+attrs+'>'+label+'</a>':storeLink(k,'pick',label);
 }).join('')+(share||manual?'':'<a class="pick" href="install/firefox/"'+attrs+'>'+logos.pc+'<span>Firefox<small>临时载入扩展</small></span>'+ext+'</a><button type="button" class="pick" id="pick-zip">'+down+'<span>手动安装 ZIP<small>Chrome 与 Edge</small></span>'+down+'</button>')+'<a href="#other-installs" class="more">油猴、DSH Web 与 macOS ↓</a>';
 if(el('#pick-zip'))el('#pick-zip').onclick=()=>chooser('zip');
 all('#choices [data-store-copy]').forEach(b=>b.onclick=()=>copy(b.dataset.storeCopy));
 opts.querySelector('.more').onclick=()=>choose.close();
 if(!choose.open)choose.showModal();else choose.querySelector('.pick')?.focus();
}
el('.home-note a').onclick=e=>{
 if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();chooser('zip');
};
choose.querySelector('.x').onclick=()=>choose.close();
choose.onclick=e=>{
 if(e.target!==choose)return;
 const r=choose.getBoundingClientRect();
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)choose.close();
};
render();
})();
