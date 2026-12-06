// YouTube Kid Filter - runs on youtube.com
// Finds video cards, covers their thumbnails until the background script (local AI) answers,
// and puts a "blocked" sign over unsafe ones (the video can still be opened, with a warning).

(() => {
  const api = globalThis.browser ?? globalThis.chrome;

  const CARD_SELECTORS = [
    "ytd-rich-item-renderer", "ytd-video-renderer", "ytd-compact-video-renderer",
    "ytd-grid-video-renderer", "ytd-reel-item-renderer", "ytd-playlist-video-renderer",
    "ytd-playlist-panel-video-renderer", "yt-lockup-view-model",
    "ytm-shorts-lockup-view-model", "ytm-shorts-lockup-view-model-v2",
    "ytd-radio-renderer", "ytd-compact-radio-renderer", "ytd-movie-renderer",
    "ytd-compact-movie-renderer", "ytd-channel-video-player-renderer"
  ];
  const CARD_SEL = CARD_SELECTORS.join(",");
  const RETRY_ERROR_MS = 20000;

  // Where the picture sits inside a card (newest YouTube layouts first)
  const THUMB_SEL = [
    "yt-thumbnail-view-model", "ytd-thumbnail", "ytd-playlist-thumbnail",
    ".shortsLockupViewModelHostThumbnailContainer", "[class*='ThumbnailContainer']"
  ].join(",");

  // ---------- extracting info ----------

  function idFromHref(href) {
    if (!href) return null;
    let m = href.match(/[?&]v=([\w-]{11})/);
    if (m) return { id: m[1], isShort: false };
    m = href.match(/\/shorts\/([\w-]{11})/);
    if (m) return { id: m[1], isShort: true };
    return null;
  }

  function txt(el) {
    return ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  }

  function extractCard(card) {
    const links = card.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"]');
    let info = null;
    for (const a of links) {
      info = idFromHref(a.getAttribute("href"));
      if (info) break;
    }
    if (!info) return null;

    let titleEl = null;
    for (const sel of ["#video-title", "a#video-title-link", ".yt-lockup-metadata-view-model__title", "h3", "[class*='Title']"]) {
      titleEl = card.querySelector(sel);
      if (titleEl && txt(titleEl)) break;
    }
    let title = txt(titleEl) || titleEl?.getAttribute("title") || titleEl?.getAttribute("aria-label") || "";
    if (!title) {
      const a = card.querySelector("a[title], a[aria-label]");
      title = a?.getAttribute("title") || a?.getAttribute("aria-label") || "";
    }

    const chEl = card.querySelector("ytd-channel-name #text, ytd-channel-name a, a[href^='/@'], a[href*='/channel/']");
    const channel = txt(chEl);
    const handleA = card.querySelector("a[href^='/@']");
    const handle = handleA ? decodeURIComponent(handleA.getAttribute("href").slice(1).split(/[/?]/)[0]) : "";

    const cardText = (card.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!title && !cardText) return null; // not rendered yet

    return { id: info.id, isShort: info.isShort, title: title || cardText.slice(0, 120), channel, handle, cardText };
  }

  // ---------- applying verdicts ----------

  function setState(card, state) {
    card.dataset.ykf = state;
    // mark nested card elements too, so the CSS treats them together
    for (const inner of card.querySelectorAll(CARD_SEL)) inner.dataset.ykf = state;
    renderCover(card);
  }

  function findThumb(card) {
    const t = card.querySelector(THUMB_SEL);
    if (t) return t;
    const img = card.querySelector("img");
    return img ? (img.closest("a") || img.parentElement) : null;
  }

  const COVER_TEXT = { pending: "Checking video…", error: "Can't check right now…", block: "Blocked" };
  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  // red "no entry" sign: a circle with a diagonal bar
  function blockSign() {
    const svg = svgEl("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" });
    svg.append(
      svgEl("circle", { cx: 50, cy: 50, r: 42, fill: "none", stroke: "#e53935", "stroke-width": 12 }),
      svgEl("line", { x1: 21, y1: 79, x2: 79, y2: 21, stroke: "#e53935", "stroke-width": 12 })
    );
    return svg;
  }

  // Black cover over the thumbnail while checking; a block sign if the AI said no. The cover lets
  // clicks through, so the video can still be opened (the watch page then asks "Are you sure?").
  // YouTube sometimes re-renders thumbnails, so this is re-applied on every scan.
  function renderCover(card) {
    const st = card.dataset.ykf;
    const text = COVER_TEXT[st];
    const thumb = text && findThumb(card);
    let cover = thumb ? thumb.querySelector(":scope > .ykf-cover") : null;
    for (const c of card.querySelectorAll(".ykf-cover")) if (c !== cover) c.remove();
    if (!thumb) return; // safe or nothing to cover (pictures stay hidden by CSS until "ok")
    if (!cover) {
      cover = document.createElement("div");
      cover.className = "ykf-cover";
      thumb.classList.add("ykf-thumb");
      thumb.appendChild(cover);
    }
    if (cover.dataset.state !== st) {
      cover.dataset.state = st;
      const label = document.createElement("span");
      label.className = "ykf-cover-text";
      label.textContent = text;
      cover.replaceChildren(...(st === "block" ? [blockSign(), label] : [label]));
    }
  }

  let errorCount = 0;
  function showBanner(msg) {
    let b = document.getElementById("ykf-banner");
    if (!msg) { b?.remove(); return; }
    if (!b) {
      b = document.createElement("div");
      b.id = "ykf-banner";
      (document.body || document.documentElement).appendChild(b);
    }
    b.textContent = "Kid filter: can't reach the AI on the PC (" + msg.slice(0, 120) + "). Videos stay hidden until it's back.";
  }

  async function ask(item) {
    try {
      return await api.runtime.sendMessage({ type: "classify", item });
    } catch (e) {
      return { verdict: "ERROR", reason: String(e && e.message || e) };
    }
  }

  function handleResult(res) {
    if (res.verdict === "ERROR") {
      errorCount++;
      showBanner(res.reason);
    } else if (errorCount) {
      errorCount = 0;
      showBanner(null);
    }
  }

  async function processCard(card) {
    const item = extractCard(card);
    if (!item) return;
    const sameVideo = card.dataset.ykfId === item.id;
    if (sameVideo) {
      const st = card.dataset.ykf;
      if (st === "ok" || st === "block" || st === "pending") return renderCover(card);
      if (st === "error" && Date.now() - Number(card.dataset.ykfT || 0) < RETRY_ERROR_MS) return renderCover(card);
    }
    card.dataset.ykfId = item.id;
    setState(card, "pending");

    const res = await ask(item);
    if (card.dataset.ykfId !== item.id) return; // YouTube reused this element for another video
    handleResult(res);
    if (res.verdict === "SAFE") setState(card, "ok");
    else if (res.verdict === "BLOCK") setState(card, "block");
    else { setState(card, "error"); card.dataset.ykfT = String(Date.now()); }
  }

  function scan() {
    for (const card of document.querySelectorAll(CARD_SEL)) {
      // only handle the outermost card; nested ones follow their parent
      if (card.parentElement && card.parentElement.closest(CARD_SEL)) continue;
      processCard(card);
    }
    checkPlayerPage();
  }

  // ---------- watch page & Shorts player ----------

  let playerState = { id: null, verdict: null };
  const allowedThisTab = new Set(); // videos the user chose to watch anyway

  function playerAllowed(id) {
    return playerState.id === id && (playerState.verdict === "SAFE" || allowedThisTab.has(id));
  }

  function currentPlayerVideo() {
    const u = new URL(location.href);
    if (u.pathname === "/watch") {
      const id = u.searchParams.get("v");
      return id ? { id, isShort: false } : null;
    }
    const m = u.pathname.match(/^\/shorts\/([\w-]{11})/);
    return m ? { id: m[1], isShort: true } : null;
  }

  // overlay(null) removes it; otherwise { text, sub, buttons: [{ label, onClick, kind }] }
  function overlay(opts) {
    let o = document.getElementById("ykf-overlay");
    if (!opts) { o?.remove(); return; }
    if (!o) {
      o = document.createElement("div");
      o.id = "ykf-overlay";
      (document.body || document.documentElement).appendChild(o);
    }
    o.innerHTML = "";
    const p = document.createElement("div");
    p.textContent = opts.text;
    o.appendChild(p);
    if (opts.sub) {
      const small = document.createElement("small");
      small.textContent = opts.sub;
      o.appendChild(small);
    }
    if (opts.buttons) {
      const row = document.createElement("div");
      row.className = "ykf-buttons";
      for (const b of opts.buttons) {
        const el = document.createElement("button");
        el.textContent = b.label;
        if (b.kind) el.className = "ykf-" + b.kind;
        el.onclick = b.onClick;
        row.appendChild(el);
      }
      o.appendChild(row);
    }
  }

  function goBack() { history.length > 1 ? history.back() : (location.href = "/"); }

  function watchAnyway(id) {
    allowedThisTab.add(id);
    overlay(null);
    const vid = document.querySelector("ytd-reel-video-renderer[is-active] video, #movie_player video, video.html5-main-video");
    vid?.play()?.catch(() => {});
  }

  function askToWatch(id, why) {
    overlay({
      text: "Are you sure you want to view it?",
      sub: why,
      buttons: [
        { label: "Go back", onClick: goBack, kind: "primary" },
        { label: "Home", onClick: () => (location.href = "/") },
        { label: "Yes, watch it", onClick: () => watchAnyway(id), kind: "quiet" }
      ]
    });
  }

  function pauseAllVideos() {
    for (const v of document.querySelectorAll("video")) {
      if (!v.paused) v.pause();
    }
  }

  function playerMeta(isShort) {
    let title = "", channel = "", handle = "";
    if (isShort) {
      const active = document.querySelector("ytd-reel-video-renderer[is-active]") || document;
      title = txt(active.querySelector("h2, .title, [class*='Title']"));
      channel = txt(active.querySelector("#channel-name, [class*='ChannelName'], a[href^='/@']"));
      const a = active.querySelector("a[href^='/@']");
      if (a) handle = a.getAttribute("href").slice(1).split(/[/?]/)[0];
    } else {
      title = txt(document.querySelector("h1.ytd-watch-metadata, #title h1")) ||
              document.querySelector('meta[name="title"]')?.content || "";
      channel = txt(document.querySelector("ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a"));
      const a = document.querySelector("ytd-watch-metadata a[href^='/@'], #owner a[href^='/@']");
      if (a) handle = a.getAttribute("href").slice(1).split(/[/?]/)[0];
    }
    return { title, channel, handle: handle ? decodeURIComponent(handle) : "" };
  }

  let playerCheckRunning = false;
  async function checkPlayerPage() {
    const v = currentPlayerVideo();
    if (!v) { overlay(null); playerState = { id: null, verdict: null }; return; }

    if (allowedThisTab.has(v.id)) { overlay(null); playerState = { id: v.id, verdict: "SAFE" }; return; }
    if (playerState.id === v.id) {
      if (playerState.verdict === "SAFE") { overlay(null); return; }
      pauseAllVideos();
      if (playerState.verdict === "BLOCK") return;
      if (playerState.verdict === "ERROR" && Date.now() - playerState.t < RETRY_ERROR_MS) return;
    }
    if (playerCheckRunning && playerState.id === v.id) { pauseAllVideos(); return; }

    // a retry after an error keeps the "Are you sure?" question on screen instead of flashing "Checking"
    const retrying = playerState.id === v.id && playerState.verdict === "ERROR";
    playerState = { id: v.id, verdict: retrying ? "ERROR" : "PENDING", t: Date.now() };
    playerCheckRunning = true;
    pauseAllVideos();
    if (!retrying) overlay({ text: "Checking this video…" });

    // give YouTube a moment to render title/channel (thumbnail works without it)
    let meta = playerMeta(v.isShort);
    for (let i = 0; i < 6 && !meta.title; i++) {
      await new Promise((r) => setTimeout(r, 300));
      meta = playerMeta(v.isShort);
    }
    const res = await ask({ id: v.id, isShort: v.isShort, ...meta, cardText: "" });
    playerCheckRunning = false;
    if (currentPlayerVideo()?.id !== v.id) return;
    handleResult(res);
    if (allowedThisTab.has(v.id)) return; // "Yes, watch it" was clicked while the retry was running
    playerState = { id: v.id, verdict: res.verdict, t: Date.now() };

    if (res.verdict === "SAFE") overlay(null);
    else if (res.verdict === "BLOCK") {
      pauseAllVideos();
      askToWatch(v.id, "The kid filter thinks this video may not be suitable" + (res.reason ? ` (${res.reason})` : "") + ".");
    } else if (!retrying) {
      pauseAllVideos();
      askToWatch(v.id, "The kid filter couldn't check this video right now.");
    }
  }

  // keep videos paused while a check is pending or blocked
  setInterval(() => {
    const v = currentPlayerVideo();
    if (v && !playerAllowed(v.id)) pauseAllVideos();
    else if (document.documentElement.hasAttribute("data-ykf-nopreview")) {
      for (const pv of document.querySelectorAll("ytd-video-preview video, #video-preview video")) if (!pv.paused) pv.pause();
    }
  }, 400);

  // No hover previews for videos that aren't approved yet (the preview plays the real video).
  document.addEventListener("mouseover", (e) => {
    const t = e.target;
    if (!t || !t.closest || t.closest("ytd-video-preview, #video-preview")) return; // moving onto the preview itself
    let card = t.closest(CARD_SEL);
    while (card && card.parentElement?.closest(CARD_SEL)) card = card.parentElement.closest(CARD_SEL);
    document.documentElement.toggleAttribute("data-ykf-nopreview", !!card && card.dataset.ykf !== "ok");
  }, true);

  // ---------- watching for changes ----------

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 150);
  }

  const obs = new MutationObserver(schedule);
  obs.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["href"]
  });

  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) { lastUrl = location.href; schedule(); }
  }, 300);
  setInterval(schedule, 5000); // retries for errored cards

  schedule();
})();
