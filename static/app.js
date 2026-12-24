"use strict";

const $ = (id) => document.getElementById(id);
const items = []; // {name, file, url, status, segments, duration, language, error, controller}
let current = null;
let running = false;
let modelReady = false;
let unsaved = false;

const languageNames = new Intl.DisplayNames(["fr"], { type: "language" });
const pad = (n, size = 2) => String(n).padStart(size, "0");

function clock(seconds) {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  return `${h ? h + ":" : ""}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

function stamp(seconds, separator) {
  const ms = Math.round(seconds * 1000);
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}${separator}${pad(ms % 1000, 3)}`;
}

/* ── Model status ─────────────────────────────────────────────── */

async function pollStatus() {
  let state;
  try {
    state = await (await fetch("/api/status")).json();
  } catch {
    state = { status: "offline" };
  }
  modelReady = state.status === "ready";
  const text = {
    ready: `Prêt sur ${state.device === "GPU" ? "GPU" : "processeur (plus lent)"}`,
    loading: "Chargement du modèle…",
    downloading: "Téléchargement du modèle (1,6 Go)…",
    error: `Modèle indisponible : ${state.error}`,
    offline: "Serveur arrêté : relancez start.bat",
  }[state.status];
  if ($("status").textContent !== text) $("status").textContent = text;
  $("status").dataset.state = state.status === "offline" ? "error" : state.status;
  updateGo();
  setTimeout(pollStatus, modelReady ? 10000 : 1500);
}

/* ── Files ────────────────────────────────────────────────────── */

function addFiles(files) {
  for (const file of files) {
    items.push({ name: file.name, file, url: URL.createObjectURL(file), status: "new", segments: [], duration: 0 });
  }
  if (files.length) select(items[items.length - files.length]);
}

function removeItem(item) {
  if (item.edited && !confirm(`Retirer « ${item.name} » et vos corrections ?`)) return;
  item.controller?.abort();
  URL.revokeObjectURL(item.url);
  const index = items.indexOf(item);
  items.splice(index, 1);
  if (current === item) select(items[Math.min(index, items.length - 1)] ?? null);
  else renderList();
}

function describe(item) {
  switch (item.status) {
    case "new": return "À transcrire";
    case "queued": return "En attente…";
    case "running": return `Transcription… ${percent(item)} %`;
    case "done": return `Terminé, ${clock(item.duration)}`;
    case "cancelled": return "Interrompu";
    default: return "Échec";
  }
}

function percent(item) {
  if (item.status === "done") return 100;
  const last = item.segments.at(-1);
  return last && item.duration ? Math.min(99, Math.round((last.end / item.duration) * 100)) : 0;
}

function renderList() {
  $("list").replaceChildren(...items.map((item) => {
    const li = document.createElement("li");
    li.classList.toggle("current", item === current);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "file-open";
    const name = document.createElement("b");
    name.textContent = item.name;
    item.label = document.createElement("small");
    item.label.textContent = describe(item);
    open.append(name, item.label);
    open.onclick = () => select(item);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "file-remove";
    remove.setAttribute("aria-label", `Retirer ${item.name}`);
    remove.innerHTML = '<svg class="ic"><use href="#i-close"/></svg>';
    remove.onclick = () => removeItem(item);
    li.append(open, remove);
    return li;
  }));
  updateGo();
}

function updateGo() {
  const waiting = items.filter((i) => i.status === "new").length;
  $("go").classList.toggle("ghost", running);
  $("go").disabled = !running && !(modelReady && waiting);
  $("go").textContent = running ? "Arrêter" : waiting > 1 ? `Transcrire ${waiting} fichiers` : "Transcrire";
}

/* ── Transcript ───────────────────────────────────────────────── */

function select(item) {
  current = item;
  renderList();
  $("empty").hidden = !!item;
  $("result").hidden = !item;
  $("title").textContent = item ? item.name : "Transcription";
  $("segments").replaceChildren();
  if (!item) {
    $("player").removeAttribute("src");
    $("player").load();
    return;
  }
  $("player").src = item.url;
  $("segments").append(...item.segments.map((s) => segmentRow(item, s)));
  renderProgress(item);
}

function renderProgress(item) {
  if (item.label) item.label.textContent = describe(item);
  if (item !== current) return;
  const value = percent(item);
  $("progress").hidden = !["queued", "running"].includes(item.status);
  $("progress").setAttribute("aria-valuenow", value);
  $("progress").firstElementChild.style.width = `${value}%`;
  $("actions").hidden = !item.segments.length || item.status === "running";
  $("retry").hidden = !["done", "cancelled", "error"].includes(item.status);
  $("meta").classList.toggle("error", item.status === "error");
  $("meta").textContent = {
    new: "Prêt à transcrire.",
    queued: "Préparation de l’audio…",
    running: "Transcription en cours…",
    cancelled: "Transcription interrompue. Le texte déjà obtenu est conservé.",
    error: `Échec de la transcription : ${item.error}`,
    done: item.segments.length
      ? `Langue : ${languageNames.of(item.language || "fr")}. Durée : ${clock(item.duration)}. Cliquez sur une phrase pour la corriger, sur un temps pour l’écouter.`
      : "Aucune parole détectée dans ce fichier.",
  }[item.status];
}

function segmentRow(item, segment) {
  const li = document.createElement("li");
  const time = document.createElement("button");
  time.type = "button";
  time.className = "time";
  time.textContent = clock(segment.start);
  time.setAttribute("aria-label", `Écouter à partir de ${clock(segment.start)}`);
  time.onclick = () => {
    $("player").currentTime = segment.start;
    $("player").play();
  };
  const line = document.createElement("div");
  line.className = "line";
  line.dir = "auto";
  line.contentEditable = "plaintext-only";
  line.setAttribute("role", "textbox");
  line.setAttribute("aria-label", `Phrase à ${clock(segment.start)}`);
  line.textContent = segment.text;
  line.oninput = () => {
    segment.text = line.textContent.replace(/\s+/g, " ").trim();
    item.edited = unsaved = true;
  };
  line.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); line.blur(); }
  };
  li.append(time, line);
  return li;
}

$("player").ontimeupdate = () => {
  if (!current) return;
  const t = $("player").currentTime;
  [...$("segments").children].forEach((li, i) => {
    const s = current.segments[i];
    li.classList.toggle("playing", t > 0 && t >= s.start && t < s.end);
  });
};

/* ── Transcription ────────────────────────────────────────────── */

function handle(item, event) {
  if (event.type === "info") {
    Object.assign(item, { status: "running", language: event.language, duration: event.duration });
  } else if (event.type === "segment") {
    item.segments.push(event);
    if (item === current) {
      const box = $("segments");
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      box.append(segmentRow(item, event));
      if (atBottom) box.scrollTop = box.scrollHeight;
    }
  } else if (event.type === "done") {
    item.status = "done";
  } else if (event.type === "error") {
    throw new Error(event.message);
  }
  renderProgress(item);
}

async function transcribe(item) {
  item.controller = new AbortController();
  item.status = "queued";
  renderProgress(item);
  try {
    const options = { language: $("language").value, vocabulary: $("vocabulary").value.trim() };
    const response = await fetch("/api/transcribe", {
      method: "POST",
      headers: { "X-Options": encodeURIComponent(JSON.stringify(options)) },
      body: item.file,
      signal: item.controller.signal,
    });
    if (!response.ok) throw new Error(`le serveur a répondu ${response.status}`);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop();
      for (const line of lines) handle(item, JSON.parse(line));
    }
    if (item.status !== "done") throw new Error("connexion interrompue");
  } catch (error) {
    item.status = error.name === "AbortError" ? "cancelled" : "error";
    item.error = error.message;
  }
  renderProgress(item);
}

$("retry").onclick = () => {
  if (current.edited && !confirm("Refaire la transcription et perdre vos corrections ?")) return;
  Object.assign(current, { status: "new", segments: [], edited: false, error: null });
  select(current);
  if (!running && modelReady) $("go").click();
};

$("go").onclick = async () => {
  if (running) {
    running = false;
    items.forEach((i) => i.controller?.abort());
    updateGo();
    return;
  }
  running = true;
  updateGo();
  let item;
  while (running && (item = items.find((i) => i.status === "new"))) {
    if (current?.status !== "done" || !current.edited) select(item);
    await transcribe(item);
  }
  running = false;
  updateGo();
};

/* ── Export ───────────────────────────────────────────────────── */

function build(format) {
  const lines = current.segments.filter((s) => s.text);
  if (format === "txt") return lines.map((s) => s.text).join("\n") + "\n";
  const separator = format === "srt" ? "," : ".";
  const cues = lines.map((s, i) => `${i + 1}\n${stamp(s.start, separator)} --> ${stamp(s.end, separator)}\n${s.text}\n`);
  return (format === "vtt" ? "WEBVTT\n\n" : "") + cues.join("\n");
}

document.querySelectorAll("[data-export]").forEach((button) => {
  button.onclick = () => {
    const format = button.dataset.export;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([build(format)], { type: "text/plain;charset=utf-8" }));
    link.download = `${current.name.replace(/\.[^.]+$/, "")}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    unsaved = false;
  };
});

$("copy").onclick = async () => {
  let message = "Texte copié";
  try {
    await navigator.clipboard.writeText(build("txt"));
    unsaved = false;
  } catch {
    message = "Copie refusée";
  }
  $("copy").textContent = message;
  setTimeout(() => ($("copy").textContent = "Copier le texte"), 1800);
};

/* ── Inputs ───────────────────────────────────────────────────── */

$("drop").onclick = () => $("files").click();
$("files").onchange = (e) => {
  addFiles([...e.target.files]);
  e.target.value = "";
};
addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dragging");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  addFiles([...e.dataTransfer.files]);
});

let recorder = null;
$("record").onclick = async () => {
  if (recorder) return recorder.stop();
  const label = $("record").querySelector("span");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    label.textContent = "Micro inaccessible : autorisez-le puis réessayez";
    return;
  }
  const chunks = [];
  const started = Date.now();
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const tick = () => (label.textContent = `Arrêter l’enregistrement (${clock((Date.now() - started) / 1000)})`);
  const timer = setInterval(tick, 500);
  recorder.onstop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    const now = new Date();
    const name = `Enregistrement ${pad(now.getHours())}h${pad(now.getMinutes())}m${pad(now.getSeconds())}.webm`;
    addFiles([new File(chunks, name, { type: recorder.mimeType })]);
    recorder = null;
    label.textContent = "Enregistrer au micro";
    $("record").classList.remove("on");
  };
  recorder.start();
  $("record").classList.add("on");
  tick();
};

for (const id of ["language", "vocabulary"]) {
  $(id).value = localStorage.getItem(id) ?? "";
  $(id).onchange = () => localStorage.setItem(id, $(id).value);
}

addEventListener("beforeunload", (e) => {
  if (unsaved || running) e.preventDefault();
});

pollStatus();
