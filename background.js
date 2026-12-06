// YouTube Kid Filter - background script
// Receives video info from the YouTube page, asks the local AI (LM Studio) and remembers answers.

if (typeof YKF_DEFAULTS === "undefined" && typeof importScripts === "function") {
  importScripts("defaults.js"); // Chrome/Brave service worker
}

const api = globalThis.browser ?? globalThis.chrome;

let settings = { ...YKF_DEFAULTS };
let settingsReady = loadSettings();
let visionUnsupported = false;
const memCache = new Map();   // videoId -> {verdict, reason}
const inflight = new Map();   // videoId -> Promise
let blockedLog = [];
let logLoaded = false;
let logSaveTimer = null;

async function loadSettings() {
  const s = await api.storage.local.get("settings");
  settings = { ...YKF_DEFAULTS, ...(s.settings || {}) };
}

api.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    settings = { ...YKF_DEFAULTS, ...(changes.settings.newValue || {}) };
    visionUnsupported = false;
  }
});

api.action.onClicked.addListener(() => api.runtime.openOptionsPage());

// ---------- helpers ----------

function norm(s) {
  return (s || "").toLowerCase().replace(/^@/, "").replace(/\s+/g, " ").trim();
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Serbian Cyrillic -> Latin, then strip accents (š->s, č->c, đ->dj), so one Latin word matches all spellings
const CYR = {"а":"a","б":"b","в":"v","г":"g","д":"d","ђ":"dj","е":"e","ж":"z","з":"z","и":"i","ј":"j","к":"k","л":"l","љ":"lj","м":"m","н":"n","њ":"nj","о":"o","п":"p","р":"r","с":"s","т":"t","ћ":"c","у":"u","ф":"f","х":"h","ц":"c","ч":"c","џ":"dz","ш":"s"};
function fold(s) {
  return (s || "").toLowerCase()
    .replace(/[\u0400-\u04FF]/g, (ch) => CYR[ch] ?? ch)
    .replace(/đ/g, "dj")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// A word ending in * matches any ending: "strasn*" catches strasno, strašni, страшна...
function matchBlockedWord(text) {
  const t = fold(text);
  for (const w of settings.blockedWords || []) {
    let word = fold(norm(w));
    if (!word) continue;
    const prefix = word.endsWith("*");
    if (prefix) word = word.slice(0, -1);
    if (!word) continue;
    const re = new RegExp("(?<![\\p{L}\\p{N}])" + escapeRe(word) + (prefix ? "" : "(?![\\p{L}\\p{N}])"), "u");
    if (re.test(t)) return w;
  }
  return null;
}

function isAllowedChannel(item) {
  const allowed = (settings.allowedChannels || []).map(norm).filter(Boolean);
  if (!allowed.length) return false;
  const names = [norm(item.channel), norm(item.handle)].filter(Boolean);
  return names.some((n) => allowed.includes(n));
}

function serverBase() {
  return (settings.serverUrl || "http://localhost:1234").replace(/\/+$/, "");
}

async function fetchWithTimeout(url, opts = {}, ms = 60000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || "image/jpeg"};base64,` + btoa(s);
}

async function getThumbnail(id) {
  for (const name of ["mqdefault.jpg", "hqdefault.jpg"]) {
    try {
      const r = await fetchWithTimeout(`https://i.ytimg.com/vi/${id}/${name}`, {}, 10000);
      if (r.ok) return await blobToDataUrl(await r.blob());
    } catch (e) { /* try next */ }
  }
  return null;
}

function authHeaders(key) {
  key = (key ?? settings.apiKey ?? "").trim();
  return key ? { Authorization: "Bearer " + key } : {};
}

async function listModels(base, key) {
  const r = await fetchWithTimeout((base || serverBase()) + "/v1/models", { headers: authHeaders(key) }, 8000);
  if (r.status === 401 || r.status === 403) {
    throw new Error("LM Studio needs an API token (HTTP " + r.status + "). Paste the token in 'API token', or turn off 'Require Authentication' in LM Studio's server settings");
  }
  if (!r.ok) throw new Error("Server answered HTTP " + r.status);
  const j = await r.json();
  return (j.data || []).map((m) => m.id).filter((id) => !/embed/i.test(id));
}

let autoModel = null;
async function currentModel() {
  if (settings.model) return settings.model;
  if (!autoModel) {
    const models = await listModels();
    if (!models.length) throw new Error("No model loaded in LM Studio");
    autoModel = models[0];
  }
  return autoModel;
}

// ---------- prompt ----------

function systemPrompt() {
  const age = settings.childAge || 7;
  return `You are a strict content filter protecting a ${age}-year-old child on YouTube.
You get a video's title, channel, the text shown on its card and (usually) its thumbnail.
Titles can be in ANY language: often English or Serbian (Cyrillic or Latin script), sometimes others. Understand them in their own language and apply the same rules, including slang and meme words.
Decide whether the child may see this video.

BLOCK if ANY of these apply (to the title OR the thumbnail):
- scary, creepy, horror or disturbing imagery or themes: monsters, jumpscares, "don't watch at 3AM", creepy dolls/clowns, distorted or melting faces, dark eerie scenes, blood
- violence, weapons, fighting, injuries, gore, dangerous stunts or challenges
- sexual or suggestive content, kissing/dating focus, revealing outfits as the focus
- "brainrot": chaotic meme content, Skibidi Toilet, "Italian brainrot" characters, random screaming, nonsense edits, overstimulating compilations, meme songs
- low-quality mass-produced or AI-generated "slop": famous cartoon or superhero characters in bizarre, gross, medical, injection, pregnancy, toilet or violent situations; odd fake "kids" animations
- shock/clickbait: screaming or shocked faces, red arrows/circles, "GONE WRONG", "24 HOURS IN...", pranks, fake danger, extreme challenges
- mean behaviour, bullying, swearing, gross-out humour, gambling, loot boxes, drugs, alcohol, smoking
- adult topics: crime, war, death, true crime, conspiracies, influencer drama
Otherwise SAFE: calm, educational, creative, nature, science, kids' music, well-known children's shows, crafts, calm gameplay, sports.
If unsure, BLOCK.
${settings.extraRules ? "Extra rules from the parent:\n" + settings.extraRules + "\n" : ""}
Reply with JSON only, no other text: {"verdict":"SAFE" or "BLOCK","reason":"at most 8 words"}`;
}

function parseAnswer(text) {
  let t = (text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")   // thinking that was cut off before it finished
    .trim();
  const m = t.match(/\{[\s\S]*?\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      const v = String(j.verdict || "").toUpperCase();
      if (v === "SAFE" || v === "BLOCK") return { verdict: v, reason: String(j.reason || "").slice(0, 120) };
    } catch (e) { /* fall through */ }
  }
  const hasBlock = /\bBLOCK\b/i.test(t);
  const hasSafe = /\bSAFE\b/i.test(t);
  if (hasBlock) return { verdict: "BLOCK", reason: "model said block" };
  if (hasSafe) return { verdict: "SAFE", reason: "model said safe" };
  return { verdict: "BLOCK", reason: "unclear answer from model" };
}

async function askModel(item) {
  const model = await currentModel();
  const textPart =
    `Title: ${item.title || "(unknown)"}\n` +
    `Channel: ${item.channel || item.handle || "(unknown)"}\n` +
    `Type: ${item.isShort ? "YouTube Short" : "video"}\n` +
    `Card text: ${(item.cardText || "").slice(0, 300)}`;

  let thumb = null;
  if (settings.useThumbnails && !visionUnsupported) thumb = await getThumbnail(item.id);

  const send = async (withImage) => {
    const userContent = withImage
      ? [{ type: "text", text: textPart }, { type: "image_url", image_url: { url: thumb } }]
      : textPart;
    return fetchWithTimeout(serverBase() + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt() },
          { role: "user", content: userContent }
        ],
        temperature: 0,
        // The answer itself is ~30 tokens. The extra room is so a model that "thinks" first
        // still gets to the answer instead of being cut off mid-thought.
        max_tokens: 2048,
        stream: false
      })
    }, 90000);
  };

  let r = await send(!!thumb);
  if (!r.ok && thumb && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403) {
    // Model probably can't read images - fall back to text only
    visionUnsupported = true;
    r = await send(false);
  }
  if (!r.ok) {
    let detail = "";
    try { detail = (await r.text()).slice(0, 150); } catch (e) {}
    throw new Error(`LM Studio HTTP ${r.status} ${detail}`);
  }
  const j = await r.json();
  const choice = j.choices?.[0] || {};
  const content = choice.message?.content ?? "";
  const result = parseAnswer(content);
  if (result.reason === "unclear answer from model" &&
      (choice.finish_reason === "length" || (!content.trim() && choice.message?.reasoning_content))) {
    // Cut off while thinking: report an error (retried later, not saved) instead of a saved BLOCK.
    throw new Error("The model spent its whole answer thinking. Turn off thinking/reasoning for this model in LM Studio");
  }
  return result;
}

// ---------- queue ----------

let running = 0;
const waiting = [];
function runLimited(fn) {
  return new Promise((resolve, reject) => {
    const go = async () => {
      running++;
      try { resolve(await fn()); } catch (e) { reject(e); }
      finally {
        running--;
        const next = waiting.shift();
        if (next) next();
      }
    };
    if (running < Math.max(1, settings.concurrency || 1)) go();
    else waiting.push(go);
  });
}

// ---------- log & cache ----------

async function ensureLog() {
  if (logLoaded) return;
  const s = await api.storage.local.get("blockedLog");
  blockedLog = s.blockedLog || [];
  logLoaded = true;
}

async function addToLog(item, result) {
  await ensureLog();
  blockedLog = blockedLog.filter((e) => e.id !== item.id);
  blockedLog.unshift({
    id: item.id, title: item.title, channel: item.channel || item.handle,
    reason: result.reason, time: Date.now()
  });
  blockedLog = blockedLog.slice(0, 300);
  clearTimeout(logSaveTimer);
  logSaveTimer = setTimeout(() => api.storage.local.set({ blockedLog }), 1000);
}

async function getCached(id) {
  if (memCache.has(id)) return memCache.get(id);
  const key = "v:" + id;
  const s = await api.storage.local.get(key);
  if (s[key]) { memCache.set(id, s[key]); return s[key]; }
  return null;
}

async function setCached(id, result) {
  memCache.set(id, result);
  await api.storage.local.set({ ["v:" + id]: { ...result, t: Date.now() } });
}

// ---------- main classify ----------

async function classify(item) {
  await settingsReady;
  if (!settings.enabled) return { verdict: "SAFE", reason: "filter turned off" };
  if (!item || !item.id) return { verdict: "BLOCK", reason: "no video id" };

  if (isAllowedChannel(item)) return { verdict: "SAFE", reason: "allowed channel" };

  const cached = await getCached(item.id);
  if (cached && cached.reason === "unblocked by parent") return cached;

  const word = matchBlockedWord(`${item.title} ${item.channel} ${item.handle}`);
  if (word) {
    const res = { verdict: "BLOCK", reason: `blocked word: ${word}` };
    addToLog(item, res);
    return res;
  }

  if (cached) return cached;

  if (inflight.has(item.id)) return inflight.get(item.id);
  const p = runLimited(() => askModel(item))
    .then(async (res) => {
      // the parent may have unblocked this video while the AI was still answering
      const now = await getCached(item.id);
      if (now && now.reason === "unblocked by parent") return now;
      await setCached(item.id, res);
      if (res.verdict === "BLOCK") addToLog(item, res);
      return res;
    })
    .catch((e) => ({ verdict: "ERROR", reason: String(e && e.message || e) }))
    .finally(() => inflight.delete(item.id));
  inflight.set(item.id, p);
  return p;
}

// ---------- messages ----------

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case "classify":
          return sendResponse(await classify(msg.item));
        case "listModels":
          return sendResponse({ ok: true, models: await listModels(msg.serverUrl, msg.apiKey) });
        case "unblock": {
          await setCached(msg.id, { verdict: "SAFE", reason: "unblocked by parent" });
          await ensureLog();
          blockedLog = blockedLog.filter((e) => e.id !== msg.id);
          await api.storage.local.set({ blockedLog });
          return sendResponse({ ok: true });
        }
        case "unblockAll": {
          await ensureLog();
          const safe = { verdict: "SAFE", reason: "unblocked by parent", t: Date.now() };
          const batch = {};
          for (const e of blockedLog) {
            memCache.set(e.id, safe);
            batch["v:" + e.id] = safe;
          }
          const count = blockedLog.length;
          blockedLog = [];
          clearTimeout(logSaveTimer);
          await api.storage.local.set({ ...batch, blockedLog });
          return sendResponse({ ok: true, count });
        }
        case "clearCache": {
          const all = await api.storage.local.get(null);
          const keys = Object.keys(all).filter((k) => k.startsWith("v:"));
          await api.storage.local.remove(keys);
          memCache.clear();
          autoModel = null;
          return sendResponse({ ok: true, removed: keys.length });
        }
        case "getLog":
          await ensureLog();
          return sendResponse({ ok: true, log: blockedLog });
        default:
          return sendResponse({ ok: false, error: "unknown message" });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // keep channel open for async reply
});
