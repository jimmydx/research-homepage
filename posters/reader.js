const byId = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const timeLabel = (seconds) => {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

function position(element, [x, y, width, height], [canvasWidth, canvasHeight]) {
  Object.assign(element.style, {
    left: `${100 * x / canvasWidth}%`,
    top: `${100 * y / canvasHeight}%`,
    width: `${100 * width / canvasWidth}%`,
    height: `${100 * height / canvasHeight}%`,
  });
}

function hitArea(figure, polygon) {
  if (!polygon) return { box: figure.frame, clip: "" };
  const xs = polygon.map(([x]) => x);
  const ys = polygon.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const points = polygon.map(([x, y]) => `${100 * (x - left) / width}% ${100 * (y - top) / height}%`);
  return { box: [left, top, width, height], clip: `polygon(${points.join(", ")})` };
}

function runReader({ canvas, figures }) {
  const root = document.querySelector(".poster-reader");
  const toolbar = document.querySelector("[data-toolbar]");
  const stage = byId("poster-stage");
  const paper = byId("poster-paper");
  const art = byId("poster-art");
  const select = byId("figure-select");
  const play = byId("play-figure");
  const zoomOut = byId("zoom-out");
  const zoomIn = byId("zoom-in");
  const fullscreen = byId("expand-poster");
  const playback = byId("playback");
  const toggle = byId("toggle-playback");
  const seek = byId("seek-video");
  const note = byId("figure-note");
  const error = byId("poster-error");
  const status = byId("poster-status");
  const [canvasWidth, canvasHeight] = canvas;
  const figureById = new Map(figures.map((figure) => [figure.id, figure]));
  const maxZoom = 6;
  let zoom = 1;
  let active;
  let drag;
  let ignoreClick = false;

  const fitWidth = () => {
    const inset = 2 * parseFloat(getComputedStyle(document.querySelector(".poster-board")).paddingLeft);
    return Math.max(1, Math.min(stage.clientWidth - inset,
      (stage.clientHeight - inset) * canvasWidth / canvasHeight));
  };

  function canvasCenter() {
    const view = stage.getBoundingClientRect();
    const page = paper.getBoundingClientRect();
    return [
      clamp((view.left + stage.clientWidth / 2 - page.left) / page.width, 0, 1),
      clamp((view.top + stage.clientHeight / 2 - page.top) / page.height, 0, 1),
    ];
  }

  function layout(nextZoom, center = canvasCenter()) {
    zoom = clamp(nextZoom, 1, maxZoom);
    const width = Math.round(zoom * fitWidth());
    paper.style.width = `${width}px`;
    art.sizes = `${width}px`;
    const view = stage.getBoundingClientRect();
    const page = paper.getBoundingClientRect();
    stage.scrollLeft += page.left - view.left + center[0] * page.width - stage.clientWidth / 2;
    stage.scrollTop += page.top - view.top + center[1] * page.height - stage.clientHeight / 2;
    zoomOut.disabled = zoom <= 1;
    zoomIn.disabled = zoom >= maxZoom;
  }

  function frameFigure(figure) {
    const [x, y, width, height] = figure.frame;
    const needed = .94 * Math.min(stage.clientWidth * canvasWidth / width,
      stage.clientHeight * canvasWidth / height);
    layout(needed / fitWidth(), [(x + width / 2) / canvasWidth, (y + height / 2) / canvasHeight]);
  }

  function markHotspots(id) {
    for (const hit of paper.querySelectorAll(".poster-hotspot")) {
      hit.setAttribute("aria-pressed", String(hit.dataset.figure === id));
    }
  }

  function showTime() {
    if (!active) return;
    const { video, figure } = active;
    const duration = video.duration || figure.seconds;
    seek.max = duration;
    seek.value = video.currentTime;
    byId("video-time").textContent = `${timeLabel(video.currentTime)} / ${timeLabel(duration)}`;
    toggle.textContent = video.ended ? "Replay" : video.paused ? "Resume" : "Pause";
  }

  function removeMovie() {
    if (!active) return;
    const { video } = active;
    active = undefined;
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }

  function stopMovie({ restoreFocus = false } = {}) {
    const trigger = active?.trigger;
    removeMovie();
    markHotspots();
    playback.hidden = true;
    error.hidden = true;
    status.textContent = "Returned to the poster still.";
    if (restoreFocus) (trigger ?? select).focus({ preventScroll: true });
  }

  function attemptPlayback(movie) {
    error.hidden = true;
    movie.video.play().catch((playError) => {
      if (active !== movie || playError.name === "AbortError") return;
      error.textContent = "Playback could not start. Select Resume to try again.";
      error.hidden = false;
      showTime();
    });
  }

  function toggleMovie() {
    if (!active) return;
    const { video } = active;
    if (video.ended) video.currentTime = 0;
    if (video.paused) attemptPlayback(active);
    else video.pause();
  }

  function startMovie(figure, trigger, locate = false) {
    if (active?.figure === figure && !locate) {
      toggleMovie();
      return;
    }
    removeMovie();
    if (locate) frameFigure(figure);
    const video = document.createElement("video");
    video.playsInline = true;
    video.muted = true;
    video.preload = "none";
    video.hidden = true;
    video.setAttribute("aria-label", `${figure.label}. ${figure.title}`);
    position(video, figure.frame, canvas);
    const movie = { figure, video, trigger };
    active = movie;
    video.addEventListener("playing", () => {
      video.hidden = false;
      if (active === movie) status.textContent = `Playing ${figure.label}.`;
      showTime();
    });
    video.addEventListener("timeupdate", showTime);
    video.addEventListener("pause", showTime);
    video.addEventListener("ended", () => {
      video.hidden = true;
      status.textContent = `${figure.label} finished. The poster still is visible.`;
      showTime();
    });
    video.addEventListener("error", () => {
      if (active !== movie) return;
      video.hidden = true;
      error.textContent = "The animation could not load. Try Play again or choose another figure.";
      error.hidden = false;
    });
    select.value = figure.id;
    play.disabled = false;
    byId("active-figure").textContent = `${figure.label} · ${figure.title}`;
    note.hidden = !figure.note;
    note.textContent = figure.note;
    playback.hidden = false;
    markHotspots(figure.id);
    showTime();
    paper.append(video);
    video.src = figure.src;
    attemptPlayback(movie);
  }

  for (const figure of figures) {
    select.add(new Option(`${figure.label} · ${figure.title}`, figure.id));
    for (const [index, polygon] of (figure.hotspots ?? [null]).entries()) {
      const target = document.createElement("button");
      const icon = document.createElement("span");
      const part = figure.id === "1" && figure.hotspots ? ["apex", "airborne swath", "AWE swath"][index] : null;
      const label = `Play ${figure.label}: ${figure.title}${part ? `, ${part}` : ""}`;
      target.className = "poster-hotspot";
      target.type = "button";
      target.dataset.figure = figure.id;
      target.title = label;
      target.setAttribute("aria-label", label);
      target.setAttribute("aria-pressed", "false");
      icon.textContent = "▶";
      icon.setAttribute("aria-hidden", "true");
      target.append(icon);
      const { box, clip } = hitArea(figure, polygon);
      position(target, box, canvas);
      if (clip) target.style.clipPath = clip;
      target.addEventListener("click", () => startMovie(figure, target));
      paper.append(target);
    }
  }

  select.addEventListener("change", () => { play.disabled = !select.value; });
  play.addEventListener("click", () => startMovie(figureById.get(select.value), play, true));
  toggle.addEventListener("click", toggleMovie);
  seek.addEventListener("input", () => {
    if (!active || !active.video.duration) return;
    active.video.currentTime = Number(seek.value);
    active.video.hidden = false;
    showTime();
  });
  byId("stop-playback").addEventListener("click", () => stopMovie({ restoreFocus: true }));
  byId("fit-poster").addEventListener("click", () => layout(1, [.5, .5]));
  zoomIn.addEventListener("click", () => layout(zoom * 1.45));
  zoomOut.addEventListener("click", () => layout(zoom / 1.45));

  // Touch uses the browser's native scroll and pinch. A mouse can drag the
  // zoomed canvas while single clicks still activate a figure.
  stage.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || zoom <= 1) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
      left: stage.scrollLeft, top: stage.scrollTop, moved: false };
  });
  stage.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId || !event.buttons) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) {
      stage.setPointerCapture(event.pointerId);
      stage.classList.add("poster-panning");
      drag.moved = true;
    }
    stage.scrollLeft = drag.left - dx;
    stage.scrollTop = drag.top - dy;
    event.preventDefault();
  });
  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    ignoreClick = drag.moved;
    drag = undefined;
    stage.classList.remove("poster-panning");
    setTimeout(() => { ignoreClick = false; }, 0);
  }
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("click", (event) => {
    if (ignoreClick) event.stopPropagation();
  }, true);

  function syncFullscreen() {
    const expanded = document.fullscreenElement === root || root.classList.contains("is-expanded");
    fullscreen.setAttribute("aria-pressed", String(expanded));
    fullscreen.textContent = expanded ? "Exit fullscreen" : "Fullscreen";
  }
  function setExpanded(expanded) {
    root.classList.toggle("is-expanded", expanded);
    document.body.classList.toggle("poster-expanded", expanded);
    syncFullscreen();
  }
  fullscreen.addEventListener("click", async () => {
    if (document.fullscreenElement === root) await document.exitFullscreen();
    else if (root.classList.contains("is-expanded")) setExpanded(false);
    else if (document.fullscreenEnabled && root.requestFullscreen) {
      try { await root.requestFullscreen(); }
      catch { setExpanded(true); }
    } else setExpanded(true);
  });
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (root.classList.contains("is-expanded")) setExpanded(false);
    else if (active && !document.fullscreenElement) stopMovie({ restoreFocus: true });
  });

  toolbar.hidden = false;
  layout(1, [.5, .5]);
  new ResizeObserver(() => layout(zoom)).observe(stage);
}

try {
  const response = await fetch("figures.json");
  if (!response.ok) throw new Error("Figure index unavailable");
  runReader(await response.json());
} catch {
  const error = byId("poster-error");
  error.textContent = "The figure controls could not load. The poster image is still available.";
  error.hidden = false;
}
