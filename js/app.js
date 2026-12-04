/* Scan Facile: the simplest document scanner, in French. One page, three steps:
   1. photo  2. the edges (corners already placed on the page; she checks, then "Valider")
   3. the straightened page, with "Envoyer" (one photo) or "Reprendre la photo".
   The scanning itself is in engine.js (copied from Pocket Scanner). Nothing is stored. */
"use strict";
const $ = (s) => document.querySelector(s);

const MAX_SRC = 3000;     // longest side kept from the photo
const VIEW_MAX = 1600;    // longest side used to find the page and to show the photo
const PREVIEW_MAX = 1400; // longest side of the page shown on screen

const S = {
  cur: null,      // the photo: { photo, src, view, kv, srcData, auto, corners, folds, base, jpeg }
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
function toast(text, ms = 3500) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
function canvasOf(img) {
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  if (img instanceof ImageData) c.getContext("2d").putImageData(img, 0, 0);
  else c.getContext("2d").drawImage(img, 0, 0);
  return c;
}
function scaled(src, max, into) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const c = into || document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
const toBlob = (c, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", q));

/* ---------- Screens and the phone's back button ----------
   On the edges and result screens, the phone's back button goes back one step
   (result -> edges -> start) instead of leaving the app. */
let guarded = false, ignorePop = false;
function show(id) {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== "s-" + id;
  S.screen = id;
  if (id !== "start" && !guarded) { history.pushState({ scanfacile: 1 }, ""); guarded = true; }
  else if (id === "start" && guarded) { guarded = false; ignorePop = true; history.back(); }
  if (id === "edges") requestAnimationFrame(layoutEditor);
}
window.addEventListener("popstate", () => {
  if (ignorePop) { ignorePop = false; return; }
  guarded = false;
  if (!$("#busy").hidden) { history.pushState({ scanfacile: 1 }, ""); guarded = true; return; } // wait for the work to finish
  if (S.screen === "result") show("edges");
  else if (S.screen === "edges") { S.cur = null; show("start"); }
});

/* ---------- 1. The photo ---------- */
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
function defaultCorners(w, h) {
  const mx = w * 0.1, my = h * 0.1;
  return [[mx, my], [w - mx, my], [w - mx, h - my], [mx, h - my]];
}
$("#camera").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = ""; // the same photo can be chosen again
  if (!file) return;
  busy("Un instant…");
  await nextFrame();
  try {
    const { src, view, kv } = await decodePhoto(file);
    let found = null;
    try { found = detectDocument(view); } catch (err) { console.warn(err); }
    const toSrc = ([x, y]) => [clamp(x / kv, 0, src.width), clamp(y / kv, 0, src.height)];
    const auto = found && { corners: found.quad.map(toSrc), folds: found.folds && { axis: found.folds.axis, lines: found.folds.lines.map((l) => l.map(toSrc)) } };
    S.cur = {
      photo: file, src, view, kv, srcData: null, auto, base: null, jpeg: null,
      corners: auto ? copyPts(auto.corners) : defaultCorners(src.width, src.height),
      folds: auto ? copyFolds(auto.folds) : null,
    };
    $("#edgesHint").textContent = auto
      ? "Les ronds bleus sont sur les coins de la feuille. Corrigez-les si besoin, puis touchez « Valider »."
      : "La feuille n'a pas été trouvée. Faites glisser les 4 ronds bleus sur ses coins.";
    show("edges");
  } catch (err) {
    console.error(err);
    toast("Cette photo n'a pas pu être ouverte. Réessayez.");
  } finally {
    busy("");
  }
});

/* ---------- 2. The edges (corner circles) ----------
   Same editor as Pocket Scanner, simplified: only the 4 corners, bigger circles. */
const stage = $("#stage"), ecv = $("#editCanvas"), ectx = ecv.getContext("2d");
const loupe = $("#loupe"), lctx = loupe.getContext("2d");
let layout = null, drag = null;

function layoutEditor() {
  if (S.screen !== "edges" || !S.cur) return;
  const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  ecv.width = Math.round(r.width * dpr); ecv.height = Math.round(r.height * dpr);
  ecv.style.width = r.width + "px"; ecv.style.height = r.height + "px";
  const pad = 34, iw = S.cur.src.width, ih = S.cur.src.height;
  const s = Math.min((r.width - 2 * pad) / iw, (r.height - 2 * pad) / ih);
  layout = { s, iw, ih, ox: (r.width - iw * s) / 2, oy: (r.height - ih * s) / 2, dpr, w: r.width, h: r.height };
  loupe.width = Math.round(140 * dpr); loupe.height = Math.round(140 * dpr);
  drawEditor();
}
const toScreen = ([x, y]) => [layout.ox + x * layout.s, layout.oy + y * layout.s];
const toImage = (sx, sy) => [(sx - layout.ox) / layout.s, (sy - layout.oy) / layout.s];
function polyPath(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function drawEditor() {
  if (!layout) return;
  const { dpr, s, ox, oy, iw, ih } = layout, cur = S.cur;
  ectx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ectx.clearRect(0, 0, layout.w, layout.h);
  ectx.imageSmoothingQuality = "high";
  ectx.drawImage(cur.view, ox, oy, iw * s, ih * s);
  const pts = cur.corners.map(toScreen);
  ectx.beginPath(); ectx.rect(ox, oy, iw * s, ih * s); polyPath(ectx, pts);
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
  lctx.translate(L / 2, L / 2); lctx.scale(z, z); lctx.translate(-cx, -cy);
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

$("#edOk").onclick = async () => {
  const cur = S.cur, q = orderCorners(cur.corners);
  if (!isConvex(q)) { toast("Les coins se croisent. Placez chaque rond sur un coin de la feuille."); return; }
  cur.corners = q;
  busy("La page est redressée…");
  await nextFrame();
  try {
    if (!cur.srcData) cur.srcData = cur.src.getContext("2d").getImageData(0, 0, cur.src.width, cur.src.height);
    cur.base = canvasOf(warp(outputLayout(cur.corners, cur.folds, cur.src.width, cur.src.height), cur.srcData));
    cur.jpeg = await toBlob(cur.base, 0.9); // ready before she taps "Envoyer"
    scaled(cur.base, PREVIEW_MAX, $("#resultCanvas"));
    show("result");
  } catch (err) {
    console.error(err);
    toast("Un problème est survenu. Réessayez.");
  } finally {
    busy("");
  }
};

/* ---------- 3. Envoyer ---------- */
function stamp() {
  const t = new Date(), p = (v) => String(v).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}`;
}
$("#send").onclick = async () => {
  const cur = S.cur;
  if (!cur || !cur.jpeg) return;
  const file = new File([cur.jpeg], `scan-${stamp()}.jpg`, { type: "image/jpeg" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (err) { if (err.name !== "AbortError") toast("L'envoi n'a pas marché. Réessayez."); }
    return;
  }
  // No share menu (a computer): download the photo instead.
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  toast("La page est dans vos Téléchargements.");
};

/* ---------- Fixed zoom (no pinch, no double-tap zoom) ---------- */
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

/* ---------- Add to the home screen ----------
   No website can install itself: she always confirms. In Chrome on Android the app
   shows its own big button (instead of Chrome's small banner); she taps it, then
   "Installer". Other browsers don't offer that, so a short instruction is shown.
   Nothing is shown once the app runs from the home screen. */
const ua = navigator.userAgent;
const fromHomeScreen = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIPhone = /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isChrome = /Chrome\//.test(ua) && !/SamsungBrowser|EdgA|Edg\/|OPR|YaBrowser|Firefox|FxiOS/.test(ua);
let installEvent = null;
function showInstall(mode, help) {
  $("#install").hidden = !mode || fromHomeScreen();
  $("#installBtn").hidden = mode !== "button";
  $("#installHelp").hidden = mode !== "help";
  if (help) $("#installHelp").textContent = help;
}
const HELP_CHROME = "Pour l'ajouter plus tard\u00a0: touchez le menu \u22ee en haut à droite, puis «\u00a0Ajouter à l'écran d'accueil\u00a0» (ou «\u00a0Installer l'application\u00a0»).";
const HELP_OTHER = isIPhone
  ? "Pour l'ajouter\u00a0: touchez le bouton Partager, puis «\u00a0Sur l'écran d'accueil\u00a0»."
  : "Pour l'ajouter\u00a0: touchez le menu du navigateur (\u22ee ou \u2261), puis «\u00a0Ajouter à l'écran d'accueil\u00a0».";
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // our own big button instead of Chrome's small banner
  installEvent = e;
  showInstall("button");
});
$("#installBtn").onclick = async () => {
  const e = installEvent;
  if (!e) return;
  installEvent = null;
  e.prompt();
  const choice = await e.userChoice.catch(() => ({ outcome: "dismissed" }));
  if (choice.outcome === "accepted") showInstall(null);
  else showInstall("help", HELP_CHROME); // Chrome lets the app ask only once per visit
};
window.addEventListener("appinstalled", () => {
  installEvent = null;
  showInstall(null);
  toast("C'est fait : Scan Facile est sur votre écran d'accueil.", 6000);
});
// Browsers without the button (Samsung Internet, Firefox, iPhone): after a moment,
// show the instruction. In Chrome no event means the app is already installed.
if (!fromHomeScreen() && !isChrome && matchMedia("(pointer: coarse)").matches) {
  setTimeout(() => { if (!installEvent && !fromHomeScreen()) showInstall("help", HELP_OTHER); }, 3000);
}

/* ---------- Offline ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn(e));

// The first version kept pages on the phone; nothing is stored any more, so clear it.
try { indexedDB.deleteDatabase("scanfacile"); localStorage.removeItem("scanfacile-several-ok"); } catch { /* private mode */ }
