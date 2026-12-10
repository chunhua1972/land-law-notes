(function () {
  "use strict";

  const body = document.getElementById("lessonBody");
  const stickyBar = document.querySelector(".law-sticky-bar");
  const course = document.currentScript?.dataset.reviewCourse;
  if (!body || !stickyBar || !course) return;

  const tools = document.createElement("section");
  tools.className = "review-tools";
  tools.setAttribute("aria-label", "螢光筆");
  tools.innerHTML = `
    <div class="review-row">
      <strong class="review-label"><span class="review-ink" aria-hidden="true"></span>螢光筆</strong>
      <p class="review-hint" id="review-hint" role="status">圈選講義文字，再按「標記選取」。</p>
      <button type="button" id="review-add" class="review-btn review-add">標記選取</button>
      <button type="button" id="review-toggle" class="review-btn" aria-expanded="false" aria-controls="review-panel">本課重點<span id="review-count" class="review-count">0</span></button>
    </div>
    <section class="review-panel" id="review-panel" aria-labelledby="review-panel-title" hidden>
      <div class="review-panel-head">
        <h2 id="review-panel-title" class="review-panel-title">本課重點</h2>
        <button type="button" id="review-close" class="review-btn">收合</button>
      </div>
      <p id="review-empty" class="review-empty">這一課還沒有標記。</p>
      <ul id="review-list" class="review-list"></ul>
    </section>`;
  stickyBar.appendChild(tools);

  const addButton = document.getElementById("review-add");
  const listButton = document.getElementById("review-toggle");
  const closeButton = document.getElementById("review-close");
  const count = document.getElementById("review-count");
  const panel = document.getElementById("review-panel");
  const list = document.getElementById("review-list");
  const empty = document.getElementById("review-empty");
  const hint = document.getElementById("review-hint");
  const supported = Boolean(window.CSS?.highlights && window.Highlight);
  const defaultHint = "圈選講義文字，再按「標記選取」。";
  const unsaved = new Map();
  let lessonId = "";
  let storageKey = "";
  let textNodes = [];
  let sourceText = "";
  let pending = null;
  let pointerSelection = null;
  let locateTimer;

  function records() {
    if (!lessonId) return [];
    if (unsaved.has(storageKey)) return unsaved.get(storageKey);
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved)
        ? saved.filter((item) => item && typeof item.quote === "string" && item.quote.trim()
          && Number.isSafeInteger(item.start) && item.start >= 0)
        : [];
    } catch {
      return [];
    }
  }

  function write(entries) {
    try {
      if (entries.length) localStorage.setItem(storageKey, JSON.stringify(entries));
      else localStorage.removeItem(storageKey);
      unsaved.delete(storageKey);
      return true;
    } catch {
      unsaved.set(storageKey, entries);
      return false;
    }
  }

  function capture() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !lessonId) return null;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null;

    const raw = range.toString();
    const quote = raw.trim();
    if (!quote) return null;
    const preceding = document.createRange();
    preceding.selectNodeContents(body);
    preceding.setEnd(range.startContainer, range.startOffset);
    return {
      lessonId,
      start: preceding.toString().length + raw.indexOf(quote),
      quote
    };
  }

  function findRange(entry) {
    let start = entry.start;
    if (sourceText.slice(start, start + entry.quote.length) !== entry.quote) {
      start = sourceText.indexOf(entry.quote);
      if (start < 0 || sourceText.indexOf(entry.quote, start + 1) >= 0) return null;
    }
    const end = start + entry.quote.length;
    const first = textNodes.find((node) => node.end > start);
    const last = textNodes.find((node) => node.end >= end);
    if (!first || !last) return null;
    const range = document.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    return range;
  }

  function setPanel(open, restoreFocus = false) {
    panel.hidden = !open;
    listButton.setAttribute("aria-expanded", String(open));
    if (restoreFocus) listButton.focus();
  }

  function locate(range) {
    setPanel(false, true);
    const anchor = range.startContainer.parentElement;
    for (let element = anchor; element && element !== body; element = element.parentElement) {
      if (element instanceof HTMLDetailsElement) element.open = true;
    }
    const box = Array.from(range.getClientRects()).find((rect) => rect.width && rect.height);
    const barBottom = stickyBar.getBoundingClientRect().bottom;
    if (box) {
      const position = Math.max(barBottom + 24, window.innerHeight * .4);
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: window.scrollY + box.top - position, behavior: reduceMotion ? "instant" : "smooth" });
    }
    const glow = new Highlight(range);
    glow.priority = 1;
    CSS.highlights.set("lesson-review-current", glow);
    clearTimeout(locateTimer);
    locateTimer = setTimeout(() => CSS.highlights.delete("lesson-review-current"), 1800);
  }

  function render() {
    const saved = records();
    const ordered = saved.map((entry) => ({ entry, range: findRange(entry) }))
      .sort((a, b) => a.entry.start - b.entry.start);
    if (supported) {
      const ranges = ordered.map(({ range }) => range).filter(Boolean);
      CSS.highlights.set("lesson-review", new Highlight(...ranges));
    }
    count.textContent = String(saved.length);
    empty.hidden = Boolean(saved.length);
    list.replaceChildren();
    ordered.forEach(({ entry, range }) => {
      const row = document.createElement("li");
      row.className = "review-item";
      const summary = entry.quote.replace(/\s+/g, " ");
      const excerpt = summary.length > 94 ? `${summary.slice(0, 94)}…` : summary;
      const jump = document.createElement("button");
      jump.type = "button";
      jump.className = "review-quote";
      jump.textContent = excerpt;
      jump.disabled = !range || !supported;
      jump.title = range ? "跳回原文" : "目前找不到這段原文";
      jump.addEventListener("click", () => locate(range));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "review-btn";
      remove.textContent = "移除";
      remove.setAttribute("aria-label", `移除標記 ${excerpt}`);
      remove.addEventListener("click", () => {
        const entries = records();
        const current = entries.findIndex((item) => item.start === entry.start && item.quote === entry.quote);
        if (current < 0) return;
        entries.splice(current, 1);
        const persisted = write(entries);
        clearTimeout(locateTimer);
        CSS.highlights?.delete("lesson-review-current");
        render();
        listButton.focus();
        hint.textContent = persisted ? "已移除標記。" : "已移除標記，儲存目前無法使用。";
      });
      row.append(jump, remove);
      list.append(row);
    });
  }

  function refreshLesson() {
    lessonId = body.dataset.reviewLesson || "";
    storageKey = `land-agent-review:v1:${course}:${lessonId}`;
    pending = null;
    pointerSelection = null;
    delete addButton.dataset.selection;
    clearTimeout(locateTimer);
    CSS.highlights?.delete("lesson-review-current");
    setPanel(false);
    if (supported) hint.textContent = defaultHint;

    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    textNodes = [];
    const parts = [];
    let offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const end = offset + node.length;
      if (end === offset) continue;
      textNodes.push({ node, start: offset, end });
      parts.push(node.data);
      offset = end;
    }
    sourceText = parts.join("");
    render();
    if (lessonId && window.parent !== window && location.origin !== "null") {
      window.parent.postMessage({ type: "course-hub:review-ready" }, location.origin);
    }
  }

  body.addEventListener("course-hub:locate-highlight", (event) => {
    const target = event.detail;
    if (target?.scope !== course || target.lessonId !== lessonId || !target.entry) return;
    event.preventDefault();

    // The original text and offset identify the saved mark even if two excerpts look alike.
    const entry = target.entry;
    const saved = records().find((item) => item.start === entry.start && item.quote === entry.quote);
    const range = supported && saved ? findRange(saved) : null;
    target.located = Boolean(range);
    if (range) locate(range);
  });

  document.addEventListener("selectionchange", () => {
    const selection = capture();
    if (selection || document.activeElement !== addButton) pending = selection;
    addButton.dataset.selection = String(Boolean(selection));
  });
  addButton.addEventListener("pointerdown", () => {
    pointerSelection = capture();
  });
  addButton.addEventListener("mousedown", (event) => {
    if (pointerSelection) event.preventDefault();
  });
  addButton.addEventListener("pointercancel", () => {
    pointerSelection = null;
  });
  addButton.addEventListener("click", (event) => {
    const selection = capture() || pointerSelection || (event.detail === 0 ? pending : null);
    pointerSelection = null;
    pending = null;
    if (!selection || selection.lessonId !== lessonId) {
      hint.textContent = "請先圈選講義正文裡想標記的文字。";
      return;
    }
    const { start, quote } = selection;
    const entries = records();
    if (entries.some((entry) => entry.start === start && entry.quote === quote)) {
      hint.textContent = "這段文字已在本課重點。";
      window.getSelection().removeAllRanges();
      return;
    }
    const persisted = write([...entries, { start, quote }]);
    render();
    window.getSelection().removeAllRanges();
    hint.textContent = persisted ? "已標記，並存於這個瀏覽器。" : "已標記，本次關閉頁面後可能無法保留。";
  });
  listButton.addEventListener("click", () => setPanel(panel.hidden));
  closeButton.addEventListener("click", () => setPanel(false, true));
  document.addEventListener("pointerdown", (event) => {
    if (!panel.hidden && !tools.contains(event.target)) setPanel(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) setPanel(false, tools.contains(document.activeElement));
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) render();
  });
  new MutationObserver(refreshLesson).observe(body, {
    childList: true,
    attributes: true,
    attributeFilter: ["data-review-lesson"]
  });
  if (!supported) {
    addButton.disabled = true;
    hint.textContent = "此瀏覽器無法顯示螢光筆標記。";
  }
  refreshLesson();
})();
