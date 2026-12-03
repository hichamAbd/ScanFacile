/* Scan Facile: a very simple document scanner, in French.
   Flow: photo -> the page is found and straightened -> Garder / Reprendre
   -> "Ajouter une page" or "Terminé" -> Envoyer (one photo per page) or keep on the phone.
   The scanning itself is in engine.js (copied from Pocket Scanner). */
"use strict";
const $ = (s) => document.querySelector(s);

const MAX_SRC = 3000;     // longest side kept from the photo
const VIEW_MAX = 1600;    // longest side used to find the page and to show the photo
const PREVIEW_MAX = 1400; // longest side of the page shown on screen
const THUMB_MAX = 420;    // longest side of the small pictures
const STORE_PREFIX = "scanfacile"; // all storage names start with this (apps share the web address)

const S = {
  doc: [],     // kept pages, in order: { id, photo, auto, corners, folds, rotation, jpeg, w, h, thumbBlob, thumb }
  cur: null,   // the page on screen: photo being checked, or a kept page being changed
  screen: "start",
};

/* ---------- Small helpers ---------- */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const copyPts = (pts) => pts.map((p) => [p[0], p[1]]);
const copyFolds = (f) => f && { axis: f.axis, lines: f.lines.map(copyPts) };
function busy(text) {
  $("#busy").hidden = !text;
  if (text) $("#busyText").textContent = text;
}
let toastTimer = 0;
function toast(text, ms = 3200) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
// A question at the bottom of the screen. Resolves true (yes) or false (Annuler / back).
let sheetResolve = null;
function ask(text, yesLabel, { danger = false, noLabel = "Annuler" } = {}) {
  $("#toast").classList.remove("show"); // nothing may cover the answer buttons
  $("#sheetText").textContent = text;
  const yes = $("#sheetYes");
  yes.textContent = yesLabel;
  yes.classList.toggle("danger-solid", danger);
  yes.classList.toggle("primary", !danger);
  $("#sheetNo").textContent = noLabel;
  $("#sheetNo").hidden = !noLabel;
  $("#sheet").hidden = false;
  yes.focus();
  return new Promise((res) => { sheetResolve = res; });
}
function closeSheet(answer) {
  if (!sheetResolve) return;
  $("#sheet").hidden = true;
  const r = sheetResolve; sheetResolve = null; r(answer);
}
$("#sheetYes").onclick = () => closeSheet(true);
$("#sheetNo").onclick = () => closeSheet(false);
$("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(false); });

function canvasOf(img) {
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  if (img instanceof ImageData) c.getContext("2d").putImageData(img, 0, 0);
  else c.getContext("2d").drawImage(img, 0, 0);
  return c;
}
function scaled(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  if (k === 1) return src;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function turned(src, rot, into) {
  const r = ((rot % 4) + 4) % 4, c = into || document.createElement("canvas");
  c.width = r % 2 ? src.height : src.width;
  c.height = r % 2 ? src.width : src.height;
  const x = c.getContext("2d");
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.translate(c.width / 2, c.height / 2);
  x.rotate(r * Math.PI / 2);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
const toBlob = (c, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", q));

/* ---------- Screens and the phone's back button ----------
   Two screens are "home" screens: the start screen (no pages yet) and "Prêt à envoyer".
   On the others, the phone's back button goes back one step inside the app. */
const ROOTS = new Set(["start", "doc"]);
let guarded = false, ignorePop = false;
function show(id) {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== "s-" + id;
  S.screen = id;
  if (!ROOTS.has(id) && !guarded) { history.pushState({ scanfacile: 1 }, ""); guarded = true; }
  else if (ROOTS.has(id) && guarded) { guarded = false; ignorePop = true; history.back(); }
  if (id === "edges") requestAnimationFrame(layoutEditor);
}
const home = () => (S.doc.length ? showDoc() : show("start"));
window.addEventListener("popstate", () => {
  if (ignorePop) { ignorePop = false; return; }
  guarded = false;
  if (sheetResolve) { closeSheet(false); if (!ROOTS.has(S.screen)) { history.pushState({ scanfacile: 1 }, ""); guarded = true; } return; }
  if (!$("#busy").hidden) { history.pushState({ scanfacile: 1 }, ""); guarded = true; return; } // wait for the work to finish
  const back = { review: reviewBack, edges: edgesCancel, next: showDoc }[S.screen];
  if (back) back();
});

/* ---------- Taking a photo ---------- */
async function decodePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("image"));
      i.src = url;
    });
    // The browser turns the photo upright (as the camera held it) when drawing it.
    const k = Math.min(1, MAX_SRC / Math.max(img.naturalWidth, img.naturalHeight));
    const src = document.createElement("canvas");
    src.width = Math.round(img.naturalWidth * k); src.height = Math.round(img.naturalHeight * k);
    src.getContext("2d").drawImage(img, 0, 0, src.width, src.height);
    const view = scaled(src, VIEW_MAX);
    return { src, view, kv: view.width / src.width };
  } finally {
    URL.revokeObjectURL(url);
  }
}
// Opens a photo for checking. A kept page brings its corners; a new photo is searched.
async function openPhoto(photo, page) {
  const { src, view, kv } = await decodePhoto(photo);
  const cur = { isNew: !page, page: page || null, photo, src, view, kv, srcData: null, base: null, preview: null,
    rotation: page ? page.rotation : 0, changed: false };
  if (page) {
    Object.assign(cur, { auto: page.auto, corners: copyPts(page.corners), folds: copyFolds(page.folds) });
  } else {
    let found = null;
    try { found = detectDocument(view); } catch (e) { console.warn(e); }
    const toSrc = ([x, y]) => [clamp(x / kv, 0, src.width), clamp(y / kv, 0, src.height)];
    cur.auto = found && { corners: found.quad.map(toSrc), folds: found.folds && { axis: found.folds.axis, lines: found.folds.lines.map((l) => l.map(toSrc)) } };
    cur.corners = cur.auto ? copyPts(cur.auto.corners) : defaultCorners(src.width, src.height);
    cur.folds = cur.auto ? copyFolds(cur.auto.folds) : null;
  }
  return cur;
}
function defaultCorners(w, h) {
  const mx = w * 0.1, my = h * 0.1;
  return [[mx, my], [w - mx, my], [w - mx, h - my], [mx, h - my]];
}
function straighten(cur) {
  if (!cur.srcData) cur.srcData = cur.src.getContext("2d").getImageData(0, 0, cur.src.width, cur.src.height);
  cur.base = canvasOf(warp(outputLayout(cur.corners, cur.folds, cur.src.width, cur.src.height), cur.srcData));
  cur.preview = scaled(cur.base, PREVIEW_MAX);
}

$("#camera").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = ""; // the same photo can be chosen again
  if (!file) return;
  busy("La page est redressée…");
  await nextFrame();
  try {
    S.cur = await openPhoto(file, null);
    if (S.cur.auto) { straighten(S.cur); showReview(); }
    else openEdges(true); // the page wasn't found: she places the corners
  } catch (err) {
    console.error(err);
    toast("Cette photo n'a pas pu être ouverte. Réessayez.");
  } finally {
    busy("");
  }
});

/* ---------- Checking a page ---------- */
function pageNumber(cur) { return cur.isNew ? S.doc.length + 1 : S.doc.indexOf(cur.page) + 1; }
function showReview() {
  const cur = S.cur;
  $("#reviewTitle").textContent = `Page ${pageNumber(cur)}`;
  turned(cur.preview, cur.rotation, $("#reviewCanvas"));
  $("#rvNew").hidden = !cur.isNew;
  $("#rvOld").hidden = cur.isNew;
  show("review");
}
$("#rvRotate").onclick = () => {
  const cur = S.cur;
  cur.rotation = (cur.rotation + 1) % 4; cur.changed = true;
  turned(cur.preview, cur.rotation, $("#reviewCanvas"));
};
$("#rvEdges").onclick = () => openEdges(false);

// The finished page: full-size JPEG and a small picture.
async function finishPage(cur) {
  const full = turned(cur.base, cur.rotation);
  const small = scaled(turned(cur.preview, cur.rotation), THUMB_MAX);
  const [jpeg, thumbBlob] = await Promise.all([toBlob(full, 0.9), toBlob(small, 0.8)]);
  return { jpeg, w: full.width, h: full.height, thumbBlob, thumb: URL.createObjectURL(thumbBlob) };
}
let nextId = 1;
$("#rvKeep").onclick = async () => {
  const cur = S.cur;
  busy("Un instant…");
  await nextFrame();
  try {
    const out = await finishPage(cur);
    S.doc.push({ id: nextId++, photo: cur.photo, auto: cur.auto, corners: cur.corners, folds: cur.folds, rotation: cur.rotation, ...out });
    S.cur = null;
    await saveDoc();
    showNext();
  } catch (e) {
    console.error(e);
    toast("Un problème est survenu. Réessayez.");
  } finally {
    busy("");
  }
};
// Leaving a kept page: save what was changed.
async function closePage() {
  const cur = S.cur;
  if (cur && cur.changed && cur.page) {
    busy("Un instant…");
    await nextFrame();
    try {
      const out = await finishPage(cur);
      if (cur.page.thumb) URL.revokeObjectURL(cur.page.thumb);
      Object.assign(cur.page, { corners: cur.corners, folds: cur.folds, rotation: cur.rotation, ...out });
      await saveDoc();
    } catch (e) {
      console.error(e);
      toast("La modification n'a pas pu être enregistrée.");
    } finally {
      busy("");
    }
  }
  S.cur = null;
  home();
}
$("#rvDone").onclick = closePage;
$("#rvDelete").onclick = async () => {
  const page = S.cur.page, n = S.doc.indexOf(page) + 1;
  if (!(await ask(`Supprimer la page ${n}\u00a0?`, "Oui, supprimer", { danger: true }))) return;
  S.doc.splice(S.doc.indexOf(page), 1);
  if (page.thumb) URL.revokeObjectURL(page.thumb);
  S.cur = null;
  await saveDoc();
  home();
  toast(`La page ${n} est supprimée.`);
};
// Back button while checking: a new photo is dropped, a kept page is saved.
function reviewBack() {
  if (S.cur && !S.cur.isNew) { closePage(); return; }
  S.cur = null;
  home();
}

/* ---------- Page kept: another page, or finished ---------- */
function showNext() {
  const n = S.doc.length;
  $("#nextTitle").textContent = `Page ${n} gardée`;
  $("#nextLead").textContent = n === 1 ? "Y a-t-il une autre page\u00a0?" : `Votre document a ${n} pages. Y a-t-il une autre page\u00a0?`;
  const strip = $("#nextStrip");
  strip.textContent = "";
  for (const p of S.doc.slice(-4)) { const img = new Image(); img.src = p.thumb; img.alt = ""; strip.appendChild(img); }
  show("next");
}
$("#nextDone").onclick = () => showDoc();

/* ---------- Ready to send ---------- */
function showDoc() {
  const n = S.doc.length;
  if (!n) { show("start"); return; }
  $("#docCount").textContent = n === 1 ? "1 page" : `${n} pages`;
  const grid = $("#docGrid");
  grid.textContent = "";
  S.doc.forEach((p, i) => {
    const b = document.createElement("button");
    b.className = "tile";
    b.setAttribute("aria-label", `Page ${i + 1} : ouvrir`);
    const pic = document.createElement("span"); pic.className = "pic";
    const img = new Image(); img.src = p.thumb; img.alt = "";
    pic.appendChild(img);
    const label = document.createElement("span"); label.textContent = `Page ${i + 1}`;
    b.append(pic, label);
    b.onclick = () => openPage(p);
    grid.appendChild(b);
  });
  show("doc");
}
async function openPage(page) {
  busy("Ouverture de la page…");
  await nextFrame();
  try {
    S.cur = await openPhoto(page.photo, page);
    straighten(S.cur);
    showReview();
  } catch (e) {
    console.error(e);
    toast("Cette page n'a pas pu être ouverte.");
  } finally {
    busy("");
  }
}

function stamp() {
  const t = new Date(), p = (v) => String(v).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}
const pageFiles = () => S.doc.map((p, i) => new File([p.jpeg], `scan-${stamp()}-page-${i + 1}.jpg`, { type: "image/jpeg" }));
function download(file) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
async function downloadAll(files) {
  for (let i = 0; i < files.length; i++) {
    download(files[i]);
    if (i < files.length - 1) await new Promise((r) => setTimeout(r, 600));
  }
}
$("#docSend").onclick = async () => {
  const files = pageFiles();
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); }
    catch (e) { if (e.name !== "AbortError") toast("L'envoi n'a pas marché. Réessayez."); }
    return;
  }
  await downloadAll(files); // no share menu (computer): download instead
  toast(files.length > 1 ? "Les pages sont dans vos Téléchargements." : "La page est dans vos Téléchargements.");
};
$("#docKeep").onclick = async () => {
  const files = pageFiles();
  // Android asks once before a site saves several files: say so first.
  let warned = false;
  try { warned = localStorage.getItem(`${STORE_PREFIX}-several-ok`) === "1"; } catch { /* private mode */ }
  if (files.length > 1 && !warned) {
    const ok = await ask("Votre téléphone va peut-être demander s'il peut enregistrer plusieurs fichiers. Répondez «\u00a0Autoriser\u00a0».", "D'accord", { noLabel: "Annuler" });
    if (!ok) return;
    try { localStorage.setItem(`${STORE_PREFIX}-several-ok`, "1"); } catch { /* private mode */ }
  }
  await downloadAll(files);
  toast(files.length > 1
    ? `Les ${files.length} pages sont enregistrées dans vos Téléchargements (visibles dans la Galerie).`
    : "La page est enregistrée dans vos Téléchargements (visible dans la Galerie).", 5000);
};
$("#docNew").onclick = async () => {
  const n = S.doc.length;
  const ok = await ask(`Commencer un nouveau document\u00a0? ${n > 1 ? `Les ${n} pages actuelles seront effacées` : "La page actuelle sera effacée"} de l'application.`,
    "Oui, nouveau document", { danger: true });
  if (!ok) return;
  for (const p of S.doc) if (p.thumb) URL.revokeObjectURL(p.thumb);
  S.doc = [];
  await saveDoc();
  show("start");
};

/* ---------- Edges (corner circles) ----------
   Same editor as Pocket Scanner, simplified: only the 4 corners, bigger circles. */
const stage = $("#stage"), ecv = $("#editCanvas"), ectx = ecv.getContext("2d");
const loupe = $("#loupe"), lctx = loupe.getContext("2d");
let layout = null, drag = null, edgesBefore = null;

function openEdges(notFound) {
  const cur = S.cur;
  edgesBefore = { corners: copyPts(cur.corners), folds: copyFolds(cur.folds), notFound };
  $("#edgesHint").textContent = notFound
    ? "La feuille n'a pas été trouvée. Faites glisser les ronds bleus sur ses 4 coins."
    : "Faites glisser les ronds bleus sur les 4 coins de la feuille.";
  show("edges");
}
function edgesCancel() {
  const cur = S.cur, before = edgesBefore;
  if (before && before.notFound && !cur.base) { S.cur = null; home(); return; } // a new photo with no page found: drop it
  Object.assign(cur, { corners: before.corners, folds: before.folds });
  showReview();
}
$("#edCancel").onclick = edgesCancel;
$("#edOk").onclick = async () => {
  const cur = S.cur, q = orderCorners(cur.corners);
  if (!isConvex(q)) { toast("Les coins se croisent. Placez chaque rond sur un coin de la feuille."); return; }
  cur.corners = q;
  busy("La page est redressée…");
  await nextFrame();
  try {
    straighten(cur);
    cur.changed = true;
    showReview();
  } catch (e) {
    console.error(e);
    toast("Un problème est survenu. Réessayez.");
  } finally {
    busy("");
  }
};

const quarter = () => ((S.cur.rotation % 4) + 4) % 4;
function layoutEditor() {
  if (S.screen !== "edges" || !S.cur) return;
  const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  ecv.width = Math.round(r.width * dpr); ecv.height = Math.round(r.height * dpr);
  ecv.style.width = r.width + "px"; ecv.style.height = r.height + "px";
  const pad = 34, rot = quarter(), iw = S.cur.src.width, ih = S.cur.src.height;
  const rw = rot % 2 ? ih : iw, rh = rot % 2 ? iw : ih;
  const s = Math.min((r.width - 2 * pad) / rw, (r.height - 2 * pad) / rh);
  layout = { s, rot, iw, ih, rw, rh, ox: (r.width - rw * s) / 2, oy: (r.height - rh * s) / 2, dpr, w: r.width, h: r.height };
  loupe.width = Math.round(140 * dpr); loupe.height = Math.round(140 * dpr);
  drawEditor();
}
function toScreen([x, y]) {
  const { rot, iw, ih, s, ox, oy } = layout;
  const [u, v] = rot === 0 ? [x, y] : rot === 1 ? [ih - y, x] : rot === 2 ? [iw - x, ih - y] : [y, iw - x];
  return [ox + u * s, oy + v * s];
}
function toImage(sx, sy) {
  const { rot, iw, ih, s, ox, oy } = layout, u = (sx - ox) / s, v = (sy - oy) / s;
  return rot === 0 ? [u, v] : rot === 1 ? [v, ih - u] : rot === 2 ? [iw - u, ih - v] : [iw - v, u];
}
function turnCanvas(ctx, rot, iw, ih) {
  if (rot === 1) { ctx.translate(ih, 0); ctx.rotate(Math.PI / 2); }
  else if (rot === 2) { ctx.translate(iw, ih); ctx.rotate(Math.PI); }
  else if (rot === 3) { ctx.translate(0, iw); ctx.rotate(-Math.PI / 2); }
}
function polyPath(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function drawEditor() {
  if (!layout) return;
  const { dpr, s, ox, oy, rot, iw, ih, rw, rh } = layout, cur = S.cur;
  ectx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ectx.clearRect(0, 0, layout.w, layout.h);
  ectx.save();
  ectx.translate(ox, oy); ectx.scale(s, s); turnCanvas(ectx, rot, iw, ih);
  ectx.imageSmoothingQuality = "high";
  ectx.drawImage(cur.view, 0, 0, iw, ih);
  ectx.restore();
  const pts = cur.corners.map(toScreen);
  ectx.beginPath(); ectx.rect(ox, oy, rw * s, rh * s); polyPath(ectx, pts);
  ectx.fillStyle = "rgba(0,0,0,.45)"; ectx.fill("evenodd");
  ectx.lineJoin = "round";
  ectx.beginPath(); polyPath(ectx, pts);
  ectx.strokeStyle = "rgba(0,0,0,.5)"; ectx.lineWidth = 6; ectx.stroke();
  ectx.strokeStyle = "#3f74ff"; ectx.lineWidth = 3; ectx.stroke();
  pts.forEach((p, i) => {
    const active = drag && drag.i === i;
    ectx.beginPath(); ectx.arc(p[0], p[1], active ? 28 : 22, 0, Math.PI * 2);
    ectx.fillStyle = active ? "rgba(63,116,255,.55)" : "rgba(63,116,255,.4)"; ectx.fill();
    ectx.lineWidth = 4; ectx.strokeStyle = "#fff"; ectx.stroke();
    ectx.beginPath(); ectx.arc(p[0], p[1], 4, 0, Math.PI * 2); ectx.fillStyle = "#fff"; ectx.fill();
  });
}
function drawLoupe() {
  if (!drag) { loupe.hidden = true; return; }
  const L = 140, { dpr } = layout, cur = S.cur, [cx, cy] = cur.corners[drag.i], sp = toScreen([cx, cy]);
  loupe.classList.toggle("right", sp[0] < 180 && sp[1] < 200); // keep it away from the finger
  loupe.hidden = false;
  const z = Math.max(layout.s * 3, 0.6);
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lctx.fillStyle = "#000"; lctx.fillRect(0, 0, L, L);
  lctx.save();
  lctx.translate(L / 2, L / 2); lctx.scale(z, z); lctx.rotate(layout.rot * Math.PI / 2); lctx.translate(-cx, -cy);
  lctx.imageSmoothingQuality = "high";
  lctx.drawImage(cur.src, 0, 0);
  lctx.beginPath(); polyPath(lctx, cur.corners);
  lctx.strokeStyle = "#3f74ff"; lctx.lineWidth = 2.5 / z; lctx.stroke();
  lctx.restore();
  lctx.strokeStyle = "#fff"; lctx.lineWidth = 2;
  lctx.beginPath();
  lctx.moveTo(L / 2 - 14, L / 2); lctx.lineTo(L / 2 - 5, L / 2); lctx.moveTo(L / 2 + 5, L / 2); lctx.lineTo(L / 2 + 14, L / 2);
  lctx.moveTo(L / 2, L / 2 - 14); lctx.lineTo(L / 2, L / 2 - 5); lctx.moveTo(L / 2, L / 2 + 5); lctx.lineTo(L / 2, L / 2 + 14);
  lctx.stroke();
}
const localXY = (e) => { const r = ecv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
ecv.addEventListener("pointerdown", (e) => {
  if (!layout || drag) return;
  const [sx, sy] = localXY(e), pts = S.cur.corners.map(toScreen);
  let best = -1, bd = e.pointerType === "mouse" ? 36 : 64;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - sx, p[1] - sy); if (d < bd) { bd = d; best = i; } });
  if (best < 0) return;
  e.preventDefault();
  ecv.setPointerCapture(e.pointerId);
  drag = { i: best, id: e.pointerId, dx: pts[best][0] - sx, dy: pts[best][1] - sy };
  S.cur.folds = null; // a corner moved by hand: straighten the page as one flat sheet
  drawEditor(); drawLoupe();
});
ecv.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const [sx, sy] = localXY(e), [x, y] = toImage(sx + drag.dx, sy + drag.dy);
  S.cur.corners[drag.i] = [clamp(x, 0, S.cur.src.width), clamp(y, 0, S.cur.src.height)];
  drawEditor(); drawLoupe();
});
const endDrag = (e) => { if (drag && e.pointerId === drag.id) { drag = null; drawEditor(); drawLoupe(); } };
ecv.addEventListener("pointerup", endDrag);
ecv.addEventListener("pointercancel", endDrag);
window.addEventListener("resize", () => requestAnimationFrame(layoutEditor));

/* ---------- Kept on the phone (survives the app being closed) ----------
   The pages in progress are stored in the browser on her phone (IndexedDB), so nothing
   is lost if Android closes the app while the camera is open. Never sent anywhere. */
function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(STORE_PREFIX, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("doc");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function saveDoc() {
  try {
    const db = await openDb();
    const pages = S.doc.map(({ thumb, ...p }) => p);
    await new Promise((res, rej) => {
      const tx = db.transaction("doc", "readwrite");
      tx.objectStore("doc").put({ pages, saved: Date.now() }, "current");
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch (e) { console.warn("Could not keep the pages on the phone", e); }
}
async function loadDoc() {
  try {
    const db = await openDb();
    const rec = await new Promise((res, rej) => {
      const r = db.transaction("doc").objectStore("doc").get("current");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    db.close();
    if (rec && rec.pages) {
      S.doc = rec.pages.map((p) => ({ ...p, thumb: URL.createObjectURL(p.thumbBlob) }));
      nextId = Math.max(0, ...S.doc.map((p) => p.id)) + 1;
    }
  } catch (e) { console.warn("Could not read the kept pages", e); }
}

/* ---------- Fixed zoom (no pinch, no double-tap zoom) ---------- */
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

/* ---------- Start ---------- */
(async () => {
  await loadDoc();
  home();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn(e));
})();
