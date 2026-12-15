{const h=document.querySelector("header.top"),s=()=>document.documentElement.style.setProperty("--header-h",h.offsetHeight+"px");s();if(window.ResizeObserver)new ResizeObserver(s).observe(h)}
