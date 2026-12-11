const BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,figcaption,div,section,article,dd,dt,th,caption,body";

export function linesFromBlocks(root, filter = null) {
  // Text in the same block stays together, including text either side of inline markup.
  const lines = [];
  let block = null, text = "";
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, filter);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) { if (node.tagName === "BR") text += " "; continue; }
    const parentBlock = node.parentElement?.closest(BLOCKS) ?? root;
    if (parentBlock !== block) { lines.push(text); text = ""; block = parentBlock; }
    text += node.nodeValue;
  }
  lines.push(text);
  return lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}
