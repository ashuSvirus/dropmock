const intakeEl = document.querySelector("#intake");
const boardEl = document.querySelector("#board");
const specEl = document.querySelector("#spec");
const dropEl = document.querySelector(".drop");
const sampleEl = document.querySelector("#sample");
const newSpecEl = document.querySelector("#new-spec");
const msgEl = document.querySelector("#parse-msg");
const mastCopy = document.querySelector("#mast-copy");
const statusEl = document.querySelector("#server-status");
const lampEl = document.querySelector("#lamp");
const statusLabel = document.querySelector("#status-label");
const titleEl = document.querySelector("#spec-title");
const statusOps = document.querySelector("#status-ops");
const statusReqs = document.querySelector("#status-reqs");
const statusLast = document.querySelector("#status-last");
const urlEl = document.querySelector("#base-url");
const copyEl = document.querySelector("#copy");
const opsEl = document.querySelector("#ops");
const opsSearch = document.querySelector("#ops-search");
const opsCount = document.querySelector("#ops-count");
const trafficEl = document.querySelector("#traffic");
const tapeEmptyEl = document.querySelector("#tape-empty");

let timer = 0;
let lastSpec = "";
let current = null;
let operations = [];
let seenTraffic = 0;
let seenIds = new Set();
let pollTimer = 0;
let polling = false;

function setMessage(text, fault = false) {
  msgEl.textContent = text;
  msgEl.classList.toggle("fault", fault);
}

function setServerStatus(state) {
  statusEl.hidden = false;
  lampEl.classList.toggle("live", state === "live");
  lampEl.classList.toggle("down", state === "down");
  if (state === "live") statusLabel.textContent = "Live";
  else if (state === "down") statusLabel.textContent = "Unreachable";
  else statusLabel.textContent = "Standby";
}

function showIntake() {
  current = null;
  operations = [];
  seenTraffic = 0;
  seenIds = new Set();
  window.clearInterval(pollTimer);
  document.body.classList.remove("live");
  intakeEl.hidden = false;
  boardEl.hidden = true;
  mastCopy.hidden = false;
  mastCopy.textContent = "Drop an OpenAPI spec. A mock server comes up. Spec and data stay on your machine.";
  setServerStatus("standby");
  statusOps.textContent = "";
  statusReqs.textContent = "";
  statusLast.textContent = "";
  titleEl.textContent = "";
}

function showBoard(mock) {
  current = mock;
  operations = mock.operations ?? [];
  document.body.classList.add("live");
  intakeEl.hidden = true;
  boardEl.hidden = false;
  mastCopy.hidden = true;
  titleEl.textContent = `${mock.title} ${mock.version}`;
  urlEl.textContent = mock.baseUrl;
  opsSearch.value = "";
  trafficEl.replaceChildren();
  tapeEmptyEl.hidden = false;
  seenTraffic = 0;
  seenIds = new Set();
  setServerStatus("live");
  statusOps.textContent = `${operations.length} operations`;
  statusReqs.textContent = "0 requests";
  statusLast.textContent = "No requests yet";
  renderOps("");
  window.clearInterval(pollTimer);
  pollTraffic();
  pollTimer = window.setInterval(pollTraffic, 500);
}

function renderOps(query) {
  const needle = query.trim().toLowerCase();
  const matched = operations.filter((operation) => {
    if (!needle) return true;
    const hay = `${operation.method} ${operation.path} ${operation.summary ?? ""}`.toLowerCase();
    return hay.includes(needle);
  });
  opsEl.replaceChildren();
  opsCount.textContent = needle
    ? `${matched.length} of ${operations.length}`
    : `${operations.length} operations`;
  for (const operation of matched) {
    const row = document.createElement("li");
    const method = document.createElement("span");
    method.className = "method";
    method.textContent = operation.method.toUpperCase();
    const path = document.createElement("span");
    path.className = "path";
    path.textContent = operation.path;
    path.title = operation.summary ?? operation.path;
    const tryBtn = document.createElement("button");
    tryBtn.type = "button";
    tryBtn.textContent = "Try";
    tryBtn.addEventListener("click", () => tryOperation(current.baseUrl, operation));
    row.append(method, path, tryBtn);
    opsEl.append(row);
  }
}

function pretty(value) {
  if (value === undefined || value === null || value === "") return "(empty)";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function appendTraffic(entries) {
  for (const entry of entries) {
    if (entry.id != null) {
      if (seenIds.has(entry.id)) continue;
      seenIds.add(entry.id);
      if (Number.isFinite(entry.id)) seenTraffic = Math.max(seenTraffic, entry.id);
    }
    const item = document.createElement("li");
    item.className = "hit";
    const header = document.createElement("header");
    const method = document.createElement("span");
    method.className = "method";
    method.textContent = entry.method;
    const path = document.createElement("span");
    path.className = "path";
    path.textContent = entry.path;
    const status = document.createElement("span");
    status.className = "status";
    if (entry.status >= 400) status.classList.add("fault");
    status.textContent = String(entry.status);
    const time = document.createElement("time");
    time.dateTime = entry.at;
    time.textContent = new Date(entry.at).toLocaleTimeString();
    header.append(method, path, status, time);

    const pair = document.createElement("div");
    pair.className = "pair";
    const req = document.createElement("figure");
    const reqCap = document.createElement("figcaption");
    reqCap.textContent = "Request";
    const reqPre = document.createElement("pre");
    reqPre.textContent = pretty(entry.requestBody);
    req.append(reqCap, reqPre);
    const res = document.createElement("figure");
    const resCap = document.createElement("figcaption");
    resCap.textContent = "Response";
    const resPre = document.createElement("pre");
    resPre.textContent = pretty(entry.responseBody);
    res.append(resCap, resPre);
    pair.append(req, res);

    item.append(header, pair);
    trafficEl.prepend(item);
  }
  tapeEmptyEl.hidden = trafficEl.children.length > 0;
}

function applyStatus(status) {
  if (!status) return;
  setServerStatus(status.live ? "live" : "down");
  if (status.title) titleEl.textContent = status.title;
  if (typeof status.operations === "number") statusOps.textContent = `${status.operations} operations`;
  if (typeof status.requests === "number") {
    statusReqs.textContent = `${status.requests} request${status.requests === 1 ? "" : "s"}`;
  }
  if (status.last) {
    statusLast.textContent = `Last ${status.last.method} ${status.last.path} ${status.last.status}`;
  }
}

async function pollTraffic() {
  if (!current || polling) return;
  polling = true;
  try {
    const after = Number.isFinite(seenTraffic) ? seenTraffic : 0;
    const response = await fetch(`/api/mocks/${current.id}/traffic?after=${after}`);
    if (!response.ok) {
      setServerStatus("down");
      return;
    }
    const data = await response.json();
    applyStatus(data.status);
    if (Array.isArray(data.entries) && data.entries.length > 0) appendTraffic(data.entries);
  } catch {
    setServerStatus("down");
  } finally {
    polling = false;
  }
}

async function tryOperation(baseUrl, operation) {
  const url = `${baseUrl}${operation.examplePath}`;
  const init = { method: operation.method.toUpperCase(), headers: {} };
  if (operation.exampleBody !== undefined && operation.method !== "get" && operation.method !== "head") {
    init.headers["content-type"] = operation.requestBody?.contentType ?? "application/json";
    init.body = JSON.stringify(operation.exampleBody);
  }
  await fetch(url, init);
  await pollTraffic();
}

async function createMock(spec) {
  const trimmed = spec.trim();
  if (!trimmed) {
    showIntake();
    setMessage("");
    return;
  }
  if (trimmed === lastSpec && current) return;
  setMessage("Reading spec…");
  const response = await fetch("/api/mocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ spec: trimmed }),
  });
  const data = await response.json();
  if (!response.ok) {
    showIntake();
    setMessage(data.error ?? "Could not read spec.", true);
    return;
  }
  lastSpec = trimmed;
  specEl.value = "";
  showBoard(data);
  setMessage("");
}

function queueParse() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    createMock(specEl.value).catch((error) => {
      showIntake();
      setMessage(error.message, true);
    });
  }, 350);
}

specEl.addEventListener("input", queueParse);
opsSearch.addEventListener("input", () => renderOps(opsSearch.value));

dropEl.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropEl.classList.add("over");
});

dropEl.addEventListener("dragleave", () => dropEl.classList.remove("over"));

dropEl.addEventListener("drop", async (event) => {
  event.preventDefault();
  dropEl.classList.remove("over");
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  specEl.value = await file.text();
  await createMock(specEl.value);
});

copyEl.addEventListener("click", async () => {
  if (!current) return;
  await navigator.clipboard.writeText(current.baseUrl);
  copyEl.textContent = "Copied";
  window.setTimeout(() => {
    copyEl.textContent = "Copy";
  }, 1200);
});

sampleEl.addEventListener("click", async () => {
  const response = await fetch("/examples/petstore.yaml");
  specEl.value = await response.text();
  await createMock(specEl.value);
});

newSpecEl.addEventListener("click", () => {
  lastSpec = "";
  specEl.value = "";
  showIntake();
  specEl.focus();
});

async function boot() {
  statusEl.hidden = false;
  try {
    const response = await fetch("/api/health");
    setServerStatus(response.ok ? "standby" : "down");
    if (response.ok) statusOps.textContent = "Waiting for a spec";
  } catch {
    setServerStatus("down");
  }
}

boot();
