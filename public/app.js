// Rio sem Fio: upload, gallery, Pix modal. No framework on purpose: one page.
const $ = (s, el = document) => el.querySelector(s);

// ---------- gallery ----------
async function loadGallery(options) {
  const r = await fetch("/api/gallery", options).then((r) => r.json()).catch(() => null);
  if (!r) return;
  $("#empty").hidden = r.photos.length > 0;
  $("#gallery").replaceChildren(...r.photos.map(card));
}

function card(p, { eager = false } = {}) {
  const fig = document.createElement("figure");
  fig.className = "card";
  fig.innerHTML = `<div class="ba" tabindex="0" role="slider" aria-label="Comparar antes e depois"
      aria-valuemin="0" aria-valuemax="100">
      <img class="before" loading="lazy" alt="Antes: foto original com fios">
      <img class="after" loading="lazy" alt="Depois: a mesma foto sem fios">
      <span class="bar"></span><span class="knob" aria-hidden="true"></span>
      <span class="lbl l1">antes</span><span class="lbl l2">depois</span>
    </div>
    <div class="seg" role="group" aria-label="Ver foto">
      <button type="button" data-x="100">Antes</button><button type="button" data-x="0">Depois</button>
    </div>
    <figcaption><span class="cap"></span><span class="tags"></span></figcaption>`;
  const id = encodeURIComponent(p.id);
  for (const [selector, version] of [[".before", "o"], [".after", "g"]]) {
    const img = $(selector, fig);
    if (eager) img.loading = "eager";
    img.src = `/img/${version}/${id}`;
  }
  $(".cap", fig).textContent = p.caption || "Rio de Janeiro";
  if (p.score_wires != null) $(".tags", fig).textContent = `fio ${p.score_wires}/10`;
  const credit = photoCredit(p);
  if (credit) fig.append(credit);
  compare(fig);
  return fig;
}

function photoCredit(photo) {
  if (!photo.credit) return null;
  const link = Object.assign(document.createElement("a"), {
    className: "credit", textContent: photo.credit, target: "_blank", rel: "noopener",
  });
  if (photo.credit_url) link.href = photo.credit_url;
  return link;
}

/** Before/after: drag the divider, tap the photo or the Antes/Depois buttons to flip. x = % of "antes" showing. */
function compare(fig) {
  const ba = $(".ba", fig);
  const btns = fig.querySelectorAll(".seg button");
  let x = 50;
  const set = (v, anim) => {
    x = Math.max(0, Math.min(100, Math.round(v)));
    ba.classList.toggle("anim", !!anim);
    ba.style.setProperty("--x", x + "%");
    ba.setAttribute("aria-valuenow", x);
    ba.setAttribute("aria-valuetext", x === 100 ? "antes" : x === 0 ? "depois" : `${100 - x}% depois`);
    btns.forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.x) === x)));
  };
  const flip = () => set(x === 0 ? 100 : 0, true);
  set(50);

  btns.forEach((b) => b.addEventListener("click", () => set(Number(b.dataset.x), true)));

  // Tap = flip, horizontal drag = slide. touch-action: pan-y keeps vertical scroll native.
  let start = null, dragging = false;
  const at = (e) => ((e.clientX - ba.getBoundingClientRect().left) / ba.clientWidth) * 100;
  ba.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    start = e.clientX;
    dragging = false;
  });
  ba.addEventListener("pointermove", (e) => {
    if (start === null) return;
    if (!dragging && Math.abs(e.clientX - start) < 6) return;
    if (!dragging) (dragging = true), ba.setPointerCapture(e.pointerId), ba.classList.add("drag");
    set(at(e));
  });
  const end = (e) => {
    if (start !== null && !dragging && e.type === "pointerup") flip();
    start = null;
    dragging = false;
    ba.classList.remove("drag");
  };
  ba.addEventListener("pointerup", end);
  ba.addEventListener("pointercancel", end);

  ba.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 20 : 5;
    const k = { ArrowLeft: x - step, ArrowDown: x - step, ArrowRight: x + step, ArrowUp: x + step, Home: 0, End: 100 }[e.key];
    if (k !== undefined) set(k, e.key === "Home" || e.key === "End");
    else if (e.key === "Enter" || e.key === " ") flip();
    else return;
    e.preventDefault();
  });
}

// ---------- upload ----------
const progress = $("#upload-progress");
const uploadMessage = $("#up-msg");
const uploadSteps = progress.querySelectorAll(".upload-steps li");
const fileInput = $("#file");
const photoResult = $("#photo-result");
const openResult = $("#open-photo-result");
const uploadWires = $(".upload-wires", progress);
const PHOTO_STORAGE_KEY = "riosemfio:photo";
const PHOTO_STATUS = {
  uploading: { step: 0, pending: true, message: "Enviando tua foto…" },
  queued: { step: 1, pending: true, message: "Recebida! A IA tá olhando tua foto…" },
  classified: { step: 2, pending: true, message: "Aprovada! Tua foto entrou na fila. A geração depende do limite diário." },
  generated: { step: 3, message: "Tua foto ficou pronta!" },
  rejected: { step: 1, message: "Valeu! Essa não entrou. Manda uma rua do Rio com fios visíveis e sem rosto em destaque." },
  failed: { step: 2, message: "Não conseguimos processar essa foto. Tenta enviar outra." },
  missing: { step: -1, message: "Essa foto não está mais disponível. Quer mandar outra?" },
};
let trackedPhoto;
let pollTimer;
let pixTimer;
let uploading = false;
let readyPhoto;

function showUploadStatus(status, message, completedStep) {
  const state = PHOTO_STATUS[status];
  const activeStep = completedStep ?? state?.step ?? -1;
  progress.hidden = false;
  progress.dataset.state = status;
  progress.classList.toggle("is-pending", Boolean(state?.pending));
  $(".upload-steps", progress).hidden = !state || state.step < 0;
  openResult.hidden = status !== "generated";
  uploadSteps.forEach((step, index) => {
    step.classList.toggle("complete", index < activeStep);
    if (index === activeStep) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  const text = message || state?.message;
  if (uploadMessage.textContent !== text) uploadMessage.textContent = text;
}

function rememberPhoto(photo) {
  try {
    localStorage.setItem(PHOTO_STORAGE_KEY, JSON.stringify({ id: photo.id, seen: photo.seen }));
  } catch {
    // A sessão atual continua funcionando quando o navegador bloqueia armazenamento.
  }
}

function savedPhoto() {
  try {
    const photo = JSON.parse(localStorage.getItem(PHOTO_STORAGE_KEY));
    return typeof photo?.id === "string" ? photo : null;
  } catch {
    return null;
  }
}

/** Shrink to <=1600px JPEG in the browser: faster on 4G and cheaper for the vision model. */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * k);
    cv.height = Math.round(bmp.height * k);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise((res) => cv.toBlob((b) => res(b || file), "image/jpeg", 0.88));
  } catch {
    return file; // HEIC etc: let the server decide
  }
}

async function upload(file, location) {
  if (!file || uploading) return;
  if (!/^image\//.test(file.type)) {
    showUploadStatus(trackedPhoto?.status || "error", "Isso não parece uma foto. Escolhe JPG, PNG ou WebP.");
    return;
  }
  uploading = true;
  fileInput.disabled = true;
  clearTimeout(pollTimer);
  clearTimeout(pixTimer);
  showUploadStatus("uploading");
  try {
    const fd = new FormData();
    fd.append("photo", await shrink(file), "foto.jpg");
    if (location) fd.append("location", JSON.stringify(location));
    const response = await fetch("/api/upload", { method: "POST", body: fd });
    const photo = await response.json().catch(() => ({}));
    if (!response.ok || typeof photo.id !== "string") {
      showUploadStatus(trackedPhoto?.status || "error", photo.error || "Deu ruim no envio. Tenta de novo?");
      return;
    }
    readyPhoto = null;
    trackedPhoto = { id: photo.id, seen: false, newUpload: true, status: "queued" };
    rememberPhoto(trackedPhoto);
    showUploadStatus("queued");
  } catch {
    showUploadStatus(trackedPhoto?.status || "error", "Não deu pra enviar a foto. Tenta de novo?");
  } finally {
    uploading = false;
    fileInput.value = "";
    fileInput.disabled = false;
    if (trackedPhoto && PHOTO_STATUS[trackedPhoto.status]?.pending) schedulePoll(trackedPhoto, 1500);
  }
}

// Every network loop has a cap: ~40 checks (a few minutes queued, ~15 min in line), then stop until the next visit.
const MAX_POLLS = 40;
function schedulePoll(photo, delay) {
  clearTimeout(pollTimer);
  photo.polls = (photo.polls || 0) + 1;
  if (photo.polls > MAX_POLLS) {
    showUploadStatus(photo.status, "Tua foto segue com a gente. Volta mais tarde pra ver o resultado.");
    progress.classList.remove("is-pending");
    return;
  }
  pollTimer = setTimeout(() => pollPhoto(photo), delay);
}

async function pollPhoto(photo) {
  if (photo !== trackedPhoto || uploading || photo.checking) return;
  photo.checking = true;
  let data;
  try {
    const response = await fetch(`/api/photo/${encodeURIComponent(photo.id)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout?.(8000),
    });
    if (response.status === 404) data = { status: "missing" };
    else if (response.ok) data = await response.json();
  } catch {
    // A próxima consulta tenta de novo sem reenviar a foto.
  } finally {
    photo.checking = false;
  }
  if (photo !== trackedPhoto || uploading) return;
  const status = data?.status === "removed" ? "missing" : data?.status;
  if (!Object.hasOwn(PHOTO_STATUS, status)) {
    showUploadStatus(photo.status, "Tua foto foi recebida. Tentando atualizar o status…");
    schedulePoll(photo, 10000);
    return;
  }
  const lastStatus = photo.status;
  photo.status = status;
  // Shown once; the next visit starts clean instead of repeating a "não entrou".
  if (status === "rejected" || status === "failed" || status === "missing") {
    try { localStorage.removeItem(PHOTO_STORAGE_KEY); } catch {}
  }
  showUploadStatus(status, undefined, status === "failed" ? PHOTO_STATUS[lastStatus].step : undefined);
  if (status === "classified" && lastStatus !== status && photo.newUpload) {
    pixTimer = setTimeout(() => {
      if (photo === trackedPhoto && photo.status === "classified" && !uploading) openPix();
    }, 1500);
  }
  if (PHOTO_STATUS[status].pending) {
    if (lastStatus !== status || !photo.statusSince) photo.statusSince = Date.now();
    const settledInQueue = status === "classified" && Date.now() - photo.statusSince > 60000;
    const delay = document.hidden || settledInQueue ? 30000 : status === "classified" ? 8000 : 2500;
    schedulePoll(photo, delay);
  } else {
    clearTimeout(pixTimer);
  }
  if (status === "generated") {
    readyPhoto = { ...data, id: photo.id };
    if (!photo.seen) showPhotoResult();
    loadGallery({ cache: "no-cache" });
    document.dispatchEvent(new CustomEvent("photo-ready", { detail: readyPhoto }));
  }
}

function showPhotoResult() {
  if (!readyPhoto || !showPhotoComparison(readyPhoto)) return;
  trackedPhoto.seen = true;
  rememberPhoto(trackedPhoto);
}

function showPhotoComparison(photo) {
  if (photoResult.open || $("#pix").open || $("#photo-place").open || document.hidden) return false;
  $("#photo-result-comparison").replaceChildren(card(photo, { eager: true }));
  photoResult.showModal();
  return true;
}

openResult.addEventListener("click", showPhotoResult);
photoResult.addEventListener("close", () => openResult.focus({ preventScroll: true }));
document.addEventListener("visibilitychange", () => {
  uploadWires.classList.toggle("page-hidden", document.hidden);
  if (document.hidden || !trackedPhoto || uploading) return;
  if (PHOTO_STATUS[trackedPhoto.status]?.pending) schedulePoll(trackedPhoto, 0);
  if (readyPhoto && !trackedPhoto.seen) showPhotoResult();
});
new IntersectionObserver(([entry]) => {
  uploadWires.classList.toggle("in-view", entry.isIntersecting);
}).observe(uploadWires);

function selectPhoto(file) {
  if (globalThis.L && typeof stagePhoto === "function") stagePhoto(file);
  else upload(file);
}

fileInput.addEventListener("change", (e) => selectPhoto(e.target.files[0]));
const drop = $("#up");
drop.addEventListener("dragover", (e) => (e.preventDefault(), drop.classList.add("over")));
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  selectPhoto(e.dataTransfer.files[0]);
});

// ---------- Pix ----------
const dlg = $("#pix");
dlg.addEventListener("close", () => {
  if (readyPhoto && !trackedPhoto.seen) showPhotoResult();
});
const view = (v) => dlg.querySelectorAll("[data-v]").forEach((el) => (el.hidden = el.dataset.v !== v));
function openPix() {
  if (photoResult.open || $("#photo-place").open) return;
  view("inicio");
  if (!dlg.open) dlg.showModal();
}
document.querySelectorAll("[data-open-pix]").forEach((b) => b.addEventListener("click", openPix));
dlg.addEventListener("click", (e) => {
  const t = e.target;
  if (t === dlg || t.closest("[data-fecha]")) dlg.close();
  else if (t.dataset.ir) view(t.dataset.ir);
  else if (t.dataset.reais) pix(Number(t.dataset.reais));
});
$("#pix-outro").addEventListener("submit", (e) => {
  e.preventDefault();
  pix(Number($("input", e.target).value));
});

async function pix(reais) {
  if (!(reais >= 1 && reais <= 1000)) return;
  view("carregando");
  const r = await fetch("/api/pix", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reais }),
  }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (j.soon) return view("breve");
  if (!r || !r.ok) {
    $("#pix-err").textContent = j.error || "O Pix não respondeu. Tenta de novo?";
    return view("erro");
  }
  $("#pix-val").textContent = `R$ ${reais}`;
  $("#pix-qr").src = j.qr;
  $("#pix-code").textContent = j.brCode;
  $("#pix-copy").textContent = "Copiar Pix copia e cola";
  view("qr");
}
$("#pix-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("#pix-code").textContent);
  $("#pix-copy").textContent = "Copiado! Agora cola no app do banco";
});

loadGallery();
const previousPhoto = savedPhoto();
if (previousPhoto) {
  trackedPhoto = { ...previousPhoto, status: "queued" };
  showUploadStatus("queued", "Buscando tua última foto…");
  pollPhoto(trackedPhoto);
}
