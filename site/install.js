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
