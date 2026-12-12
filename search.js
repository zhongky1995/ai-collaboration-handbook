// Index the rendered text once. Only block numbers travel in links, never reader queries.
function createReaderSearch(items, describe, intents) {
  const normalize = value => value.normalize("NFKC").toLowerCase()
    .replace(/wi[‐‑‒–—\s-]*fi/g, "wifi").replace(/[\s，。！？?!、]+/g, "");
  const selector = "h2,h3,h4,p,li,tr,pre,figcaption";
  function blocks(root) {
    return [...root.querySelectorAll(selector)].filter(el =>
      !el.closest("[data-template-preview],[data-experiment],.reader-heading,.reader-next,summary") && !el.querySelector(selector) && el.textContent.trim());
  }
  const index = items.map(item => {
    const {id, title, aliases = [], html} = describe(item);
    const template = document.createElement("template");
    template.innerHTML = html;
    let heading = "";
    const rows = blocks(template.content).map((el, i) => {
      const text = el.textContent.replace(/\s+/g, " ").trim();
      if (/^H\d$/.test(el.tagName)) heading = text;
      return {text, key:normalize(text), at:i+1, heading, practice:!!el.closest("details.reading-practice")};
    });
    return {item, id, title:normalize(title), aliases:aliases.map(normalize).filter(Boolean), rows};
  });
  function find(raw) {
    const q = normalize(raw);
    if (!q) return [];
    const clues = intents.filter(([, patterns]) => patterns.every(pattern => pattern.test(q)));
    const tokens = raw.trim().split(/\s+/).map(normalize).filter(Boolean);
    const hits = [];
    for (const entry of index) {
      const {item,id,title,aliases,rows} = entry;
      const clue = clues.find(([key]) => key === id);
      const match = rows.find(row => row.key.includes(q));
      const exact = title === q || aliases.includes(q);
      const score = (clue ? 60 : 0) + (exact ? 45 : title.includes(q) ? 30 :
        aliases.some(alias => alias.includes(q)) ? 15 : 0) + (match ? 5 : 0);
      const has = token => title.includes(token) || aliases.some(alias=>alias.includes(token)) ||
        rows.some(row=>row.key.includes(token));
      if (!score && !(tokens.length > 1 && tokens.every(has))) continue;
      const target = (clue && rows.find(row=>row.text.includes(clue[2]))) || match ||
        (!score && rows.find(row=>tokens.every(t=>row.key.includes(t))));
      const next = target && rows[target.at];
      const row = next && target.text === target.heading && next.heading === target.heading
        ? next : target || rows[0];
      const start = Math.max(0,(row?.key.indexOf(q) ?? 0)-34);
      const snippet = row ? (start ? "…" : "") + row.text.slice(start,start+108) +
        (row.text.length > start+108 ? "…" : "") : "";
      hits.push({item,score,at:target?.at,practice:!!target?.practice,snippet,heading:target?.heading});
    }
    return hits.sort((a,b)=>b.score-a.score);
  }
  function jump(root, at) {
    if (!root || !at) return false;
    const el = blocks(root)[Number(at)-1];
    if (!el) return false;
    for (let parent=el.parentElement; parent; parent=parent.parentElement) {
      if (parent.tagName === "DETAILS") parent.open=true;
    }
    root.querySelector(".reading-hit")?.classList.remove("reading-hit");
    el.classList.add("reading-hit");
    el.setAttribute("tabindex","-1");
    el.focus({preventScroll:true});
    el.scrollIntoView({block:"start",behavior:"instant"});
    return true;
  }
  return {find,jump};
}
