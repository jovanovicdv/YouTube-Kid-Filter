const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

function lines(text) {
  return text.split("\n").map((s) => s.trim()).filter(Boolean);
}

function setMsg(el, text, ok) {
  el.textContent = text;
  el.className = ok ? "ok" : "err";
}

async function load() {
  const s = (await api.storage.local.get("settings")).settings || {};
  const st = { ...YKF_DEFAULTS, ...s };
  $("enabled").checked = st.enabled;
  $("serverUrl").value = st.serverUrl;
  $("apiKey").value = st.apiKey || "";
  $("useThumbnails").checked = st.useThumbnails;
  $("concurrency").value = st.concurrency;
  $("childAge").value = st.childAge;
  $("allowedChannels").value = st.allowedChannels.join("\n");
  $("blockedWords").value = st.blockedWords.join("\n");
  $("extraRules").value = st.extraRules;
  if (st.model) {
    const o = document.createElement("option");
    o.value = o.textContent = st.model;
    $("model").appendChild(o);
    $("model").value = st.model;
  }
  refreshLog();
}

async function ensurePermission(url) {
  try {
    const origin = new URL(url).origin + "/*";
    if (api.permissions && !(await api.permissions.contains({ origins: [origin] }))) {
      await api.permissions.request({ origins: [origin] });
    }
  } catch (e) { /* already covered by manifest */ }
}

async function save() {
  const serverUrl = $("serverUrl").value.trim().replace(/\/+$/, "") || YKF_DEFAULTS.serverUrl;
  await ensurePermission(serverUrl);
  const settings = {
    enabled: $("enabled").checked,
    serverUrl,
    apiKey: $("apiKey").value.trim(),
    model: $("model").value,
    useThumbnails: $("useThumbnails").checked,
    concurrency: Math.min(4, Math.max(1, parseInt($("concurrency").value, 10) || 1)),
    childAge: parseInt($("childAge").value, 10) || 7,
    allowedChannels: lines($("allowedChannels").value),
    blockedWords: lines($("blockedWords").value),
    extraRules: $("extraRules").value.trim()
  };
  await api.storage.local.set({ settings });
  setMsg($("status"), "Saved. Reload YouTube tabs to apply.", true);
}

async function loadModels() {
  const url = $("serverUrl").value.trim().replace(/\/+$/, "");
  await ensurePermission(url);
  setMsg($("testStatus"), "Connecting…", true);
  const res = await api.runtime.sendMessage({ type: "listModels", serverUrl: url, apiKey: $("apiKey").value.trim() });
  if (!res || !res.ok) {
    const err = String(res && res.error);
    setMsg($("testStatus"), "Couldn't connect: " + err +
      (/API token/.test(err) ? "." : ". Is the LM Studio server running (and 'Serve on Local Network' on, if this is the laptop)?"), false);
    return;
  }
  const sel = $("model");
  const current = sel.value;
  sel.innerHTML = '<option value="">(use whichever model is loaded)</option>';
  for (const m of res.models) {
    const o = document.createElement("option");
    o.value = o.textContent = m;
    sel.appendChild(o);
  }
  if (res.models.includes(current)) sel.value = current;
  setMsg($("testStatus"), `Connected. ${res.models.length} model(s) found. Pick one and Save.`, true);
}

function unblockFailed(res) {
  const err = String((res && res.error) || "no answer");
  const hint = err === "unknown message"
    ? "The extension needs reloading: open brave://extensions and click the reload arrow on Kid Filter, then reload this page."
    : "Reload this settings page and try again.";
  setMsg($("cacheStatus"), `Couldn't unblock (${err}). ${hint}`, false);
}

async function refreshLog() {
  const res = await api.runtime.sendMessage({ type: "getLog" });
  const tbody = $("log");
  tbody.innerHTML = "";
  for (const e of (res && res.log) || []) {
    const tr = document.createElement("tr");
    const a = document.createElement("a");
    a.href = "https://www.youtube.com/watch?v=" + e.id;
    a.target = "_blank";
    a.textContent = e.title || e.id;
    const tdTitle = document.createElement("td"); tdTitle.appendChild(a);
    const tdCh = document.createElement("td"); tdCh.textContent = e.channel || "";
    const tdReason = document.createElement("td"); tdReason.textContent = e.reason || "";
    const tdBtn = document.createElement("td");
    const b = document.createElement("button");
    b.textContent = "Unblock";
    b.onclick = async () => {
      let res = null;
      try { res = await api.runtime.sendMessage({ type: "unblock", id: e.id }); } catch (err) { res = { error: err.message }; }
      if (!res || !res.ok) return unblockFailed(res);
      tr.remove();
      if (!tbody.querySelector("button")) {
        tbody.innerHTML = '<tr><td colspan="4" class="hint">Nothing blocked yet.</td></tr>';
      }
    };
    tdBtn.appendChild(b);
    tr.append(tdTitle, tdCh, tdReason, tdBtn);
    tbody.appendChild(tr);
  }
  if (!tbody.children.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="hint">Nothing blocked yet.</td></tr>';
  }
}

$("save").onclick = save;
$("loadModels").onclick = loadModels;
$("refreshLog").onclick = refreshLog;
$("unblockAll").onclick = async () => {
  const n = $("log").querySelectorAll("button").length;
  if (!n) return setMsg($("cacheStatus"), "Nothing to unblock.", true);
  if (!confirm(`Unblock all ${n} videos in the list? They will be allowed from now on.`)) return;
  let res = null;
  try { res = await api.runtime.sendMessage({ type: "unblockAll" }); } catch (err) { res = { error: err.message }; }
  if (!res || !res.ok) return unblockFailed(res);
  await refreshLog();
  setMsg($("cacheStatus"), `Unblocked ${res && res.count} videos. Reload YouTube tabs to see them.`, true);
};
$("clearCache").onclick = async () => {
  const res = await api.runtime.sendMessage({ type: "clearCache" });
  setMsg($("cacheStatus"), `Cleared ${res.removed} saved answers.`, true);
};

load();
