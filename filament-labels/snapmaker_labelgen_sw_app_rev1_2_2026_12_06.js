// File: snapmaker_labelgen_sw_app_rev1_2_2026_12_06.js (REV 1.2 — 0.80mm 4-Layer Crisp Default + Open-Counter Typography)
"use strict";

(() => {
  const PRESETS = {
    sm_pla:     { l1: "PLA",            l3: "Snapmaker", l4: "Nozzle: 190 - 220°C", l5: "Bed: 55 - 60°C" },
    sm_matte:   { l1: "Matte PLA",      l3: "Snapmaker", l4: "Nozzle: 190 - 220°C", l5: "Bed: 55 - 60°C" },
    sm_hs_pla:  { l1: "High Speed PLA", l3: "Snapmaker", l4: "Nozzle: 190 - 230°C", l5: "Bed: 55 - 60°C" },
    sm_silk:    { l1: "Silk PLA",       l3: "Snapmaker", l4: "Nozzle: 200 - 220°C", l5: "Bed: 55 - 60°C" },
    sm_petg:    { l1: "PETG",           l3: "Snapmaker", l4: "Nozzle: 220 - 250°C", l5: "Bed: 70 - 80°C" },
    sm_asa:     { l1: "ASA",            l3: "Snapmaker", l4: "Nozzle: 240 - 270°C", l5: "Bed: 90 - 100°C" },
    sm_tpu:     { l1: "TPU 95A",        l3: "Snapmaker", l4: "Nozzle: 210 - 230°C", l5: "Bed: 40 - 55°C" },
    elegoo_pla: { l1: "PLA",            l3: "Elegoo",    l4: "Nozzle: 190 - 220°C", l5: "Bed: 55 - 60°C" },
    inland_pla: { l1: "PLA+",           l3: "Inland",    l4: "Nozzle: 205 - 225°C", l5: "Bed: 55 - 65°C" }
  };

  const FONT_STACK = '"Liberation Sans", "DejaVu Sans", Arial, Helvetica, sans-serif';
  const LINE_SPECS = [
    { key: "l1", yMm: 49.2, baseMm: 7.6, weight: "700", strokeMm: 0.00, trackMm: 0.15 },
    { key: "l2", yMm: 38.8, baseMm: 6.5, weight: "700", strokeMm: 0.00, trackMm: 0.15 },
    { key: "l3", yMm: 28.8, baseMm: 5.5, weight: "400", strokeMm: 0.10, trackMm: 0.22 },
    { key: "l4", yMm: 19.0, baseMm: 5.3, weight: "400", strokeMm: 0.10, trackMm: 0.22 },
    { key: "l5", yMm:  9.4, baseMm: 5.3, weight: "400", strokeMm: 0.10, trackMm: 0.22 }
  ];

  const el = (id) => document.getElementById(id);
  let bodyMesh = null;
  let clipMesh = null;
  let queue = JSON.parse(localStorage.getItem("filamentLabelQueue_v2") || "[]");

  function b64ToTypedArray(b64, TypedCtor) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TypedCtor(bytes.buffer);
  }

  function initBakedGeometry() {
    const baked = window.BAKED_LABEL_TEMPLATE;
    const badge = el("templateStatus");
    if (!baked) {
      badge.textContent = "ERROR: blank_template.js missing!";
      badge.style.background = "#991b1b";
      return;
    }
    bodyMesh = {
      verts: b64ToTypedArray(baked.vertsB64, Float32Array),
      tris:  b64ToTypedArray(baked.trisB64, Uint32Array),
      overall: baked.overall,
      swatch:  baked.swatch
    };
    if (baked.clipVertsB64 && baked.clipTrisB64) {
      clipMesh = {
        verts: b64ToTypedArray(baked.clipVertsB64, Float32Array),
        tris:  b64ToTypedArray(baked.clipTrisB64, Uint32Array),
        dims:  baked.clipDims
      };
    }
    badge.textContent = `REV 1.2 Ready (Label 60 × 88 mm + Clip ${baked.clipDims.width} × ${baked.clipDims.height} mm)`;
  }

  function setStatus(msg, isError = false) {
    const s = el("statusMsg");
    s.textContent = msg;
    s.style.color = isError ? "#fca5a5" : "#93c5fd";
  }

  function autoContrastHex(hex) {
    const c = hex.replace("#", "");
    const r = parseInt(c.substring(0, 2), 16) || 0;
    const g = parseInt(c.substring(2, 4), 16) || 0;
    const b = parseInt(c.substring(4, 6), 16) || 0;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.54 ? "#111111" : "#FFFFFF";
  }

  function getCurrentState() {
    const bodyHex = el("bodyColor").value.toUpperCase();
    const sel = el("textColorSelect").value;
    const textHex = (sel === "custom" ? el("textColorCustom").value : sel).toUpperCase();
    return {
      l1: el("line1").value.trim(),
      l2: el("line2").value.trim(),
      l3: el("line3").value.trim(),
      l4: el("line4").value.trim(),
      l5: el("line5").value.trim(),
      bodyHex,
      textHex,
      relief: parseFloat(el("reliefHeight").value) || 0.80,
      scale: (parseInt(el("fontScale").value, 10) || 100) / 100,
      includeClip: el("includeClipCheck").checked
    };
  }

  function drawLinesOnContext(ctx, widthPx, heightPx, heightMm, state, fillColor) {
    const pxPerMm = widthPx / 60.0;
    const maxTextWidthPx = 55.2 * pxPerMm;
    ctx.fillStyle = fillColor;
    ctx.strokeStyle = fillColor;
    ctx.lineJoin = "round";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const spec of LINE_SPECS) {
      const txt = state[spec.key];
      if (!txt) continue;
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${(spec.trackMm * pxPerMm).toFixed(2)}px`;
      let fontPx = spec.baseMm * state.scale * pxPerMm;
      ctx.font = `${spec.weight} ${fontPx.toFixed(1)}px ${FONT_STACK}`;
      const measured = ctx.measureText(txt).width;
      if (measured > maxTextWidthPx) {
        fontPx = Math.max(3.4 * pxPerMm, fontPx * (maxTextWidthPx / measured));
        ctx.font = `${spec.weight} ${fontPx.toFixed(1)}px ${FONT_STACK}`;
      }
      const cy = heightPx - (spec.yMm / heightMm) * heightPx;
      if (spec.strokeMm > 0) {
        ctx.lineWidth = spec.strokeMm * pxPerMm;
        ctx.strokeText(txt, widthPx * 0.5, cy);
      }
      ctx.fillText(txt, widthPx * 0.5, cy);
    }
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  }

  function renderPreview() {
    const cv = el("previewCanvas");
    const ctx = cv.getContext("2d");
    const W = cv.width, H = cv.height;
    const pxMm = W / 60.0;
    const st = getCurrentState();

    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = st.bodyHex;
    const hookH = (88.0 - 60.8) * pxMm;
    ctx.beginPath();
    ctx.roundRect(0, 0, W, hookH, 8);
    ctx.fill();

    ctx.fillStyle = "#111318";
    ctx.fillRect(0, 5.2 * pxMm, 17 * pxMm, 3.8 * pxMm);
    ctx.beginPath();
    ctx.roundRect(16 * pxMm, 4.7 * pxMm, 27.5 * pxMm, 4.8 * pxMm, 10);
    ctx.fill();

    const swTop = (88.0 - 60.0) * pxMm;
    ctx.fillStyle = st.bodyHex;
    ctx.beginPath();
    ctx.roundRect(0, swTop, W, 60.0 * pxMm, 8);
    ctx.fill();

    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 2;
    for (const kx of [12.5, 35.5]) {
      ctx.fillStyle = st.bodyHex;
      ctx.fillRect(kx * pxMm, (88.0 - 63.8) * pxMm, 12.0 * pxMm, 8.0 * pxMm);
      ctx.strokeRect(kx * pxMm, (88.0 - 63.8) * pxMm, 12.0 * pxMm, 8.0 * pxMm);
    }

    drawLinesOnContext(ctx, W, H, 88.0, st, st.textHex);
  }

  function buildTextMaskForSwatch(state, swatchBounds) {
    const swW = swatchBounds.maxX - swatchBounds.minX;
    const swH = swatchBounds.maxY - swatchBounds.minY;
    const pxPerMm = 16.0;
    const mask = document.createElement("canvas");
    mask.width = Math.round(swW * pxPerMm);
    mask.height = Math.round(swH * pxPerMm);
    const mctx = mask.getContext("2d", { willReadFrequently: true });
    mctx.clearRect(0, 0, mask.width, mask.height);
    drawLinesOnContext(mctx, mask.width, mask.height, swH, state, "#FFFFFF");
    return mask;
  }

  function makeSafeSlug(state) {
    const raw = `${state.l3}_${state.l1}_${state.l2}`.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    return raw || "filament_label";
  }

  function generateSingle3MFBlob(state) {
    if (!bodyMesh) throw new Error("Built-in template geometry failed to load.");
    const mask = buildTextMaskForSwatch(state, bodyMesh.swatch);
    const textMesh = Mesh3MF.extrudeCanvasMask(mask, bodyMesh.swatch, state.relief, 0.04);
    const assemblyName = `${state.l3} ${state.l1} - ${state.l2}`.trim();
    return Mesh3MF.buildLabel3MF({
      assemblyName,
      bodyMesh,
      textMesh,
      clipMesh: state.includeClip ? clipMesh : null,
      bodyColorHex: state.bodyHex,
      textColorHex: state.textHex
    });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  function saveQueue() {
    localStorage.setItem("filamentLabelQueue_v2", JSON.stringify(queue));
    renderQueueTable();
  }

  function renderQueueTable() {
    el("queueCount").textContent = String(queue.length);
    const tbody = el("queueTableBody");
    tbody.innerHTML = "";
    queue.forEach((item, idx) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><span class="swatch-dot" style="background:${item.bodyHex}"></span>${item.bodyHex}</td>
        <td>${item.l1}</td>
        <td><strong>${item.l2}</strong></td>
        <td>${item.l3}</td>
        <td>${item.includeClip !== false ? "Yes" : "No"}</td>
        <td><span class="swatch-dot" style="background:${item.textHex}"></span></td>
        <td>
          <button type="button" class="secondary" data-edit="${idx}" style="padding:3px 6px;font-size:11px;">Load</button>
          <button type="button" class="danger" data-del="${idx}" style="padding:3px 6px;font-size:11px;">×</button>
        </td>`;
      tbody.appendChild(tr);
    });
  }

  el("presetSelect").addEventListener("change", (e) => {
    const p = PRESETS[e.target.value];
    if (!p) return;
    el("line1").value = p.l1;
    el("line3").value = p.l3;
    el("line4").value = p.l4;
    el("line5").value = p.l5;
    renderPreview();
  });

  ["line1", "line2", "line3", "line4", "line5", "reliefHeight"].forEach((id) => {
    el(id).addEventListener("input", renderPreview);
  });

  el("fontScale").addEventListener("input", (e) => {
    el("fontScaleVal").textContent = `${e.target.value}%`;
    renderPreview();
  });

  function syncBodyColor(hex) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) return;
    el("bodyColor").value = hex.toLowerCase();
    el("bodyColorHex").value = hex.toUpperCase();
    if (el("autoContrastCheck").checked) {
      el("textColorSelect").value = autoContrastHex(hex);
      el("textColorCustom").style.display = "none";
    }
    renderPreview();
  }

  el("bodyColor").addEventListener("input", (e) => syncBodyColor(e.target.value));
  el("bodyColorHex").addEventListener("input", (e) => syncBodyColor(e.target.value.trim()));
  el("autoContrastCheck").addEventListener("change", () => syncBodyColor(el("bodyColor").value));

  el("textColorSelect").addEventListener("change", (e) => {
    el("textColorCustom").style.display = e.target.value === "custom" ? "inline-block" : "none";
    if (e.target.value !== "custom") el("autoContrastCheck").checked = false;
    renderPreview();
  });
  el("textColorCustom").addEventListener("input", renderPreview);

  el("downloadSingleBtn").addEventListener("click", () => {
    const st = getCurrentState();
    setStatus("Extruding 3D text & building .3mf...");
    setTimeout(() => {
      try {
        const blob = generateSingle3MFBlob(st);
        const fname = `${makeSafeSlug(st)}.3mf`;
        triggerDownload(blob, fname);
        setStatus(`Downloaded ${fname}${st.includeClip ? " (with Tub Mounting Clip)" : ""}`);
      } catch (err) {
        setStatus(err.message, true);
      }
    }, 20);
  });

  el("addToQueueBtn").addEventListener("click", () => {
    queue.push(getCurrentState());
    saveQueue();
    setStatus(`Added "${el("line2").value}" to Batch Queue.`);
  });

  el("queueTableBody").addEventListener("click", (e) => {
    const editIdx = e.target.getAttribute("data-edit");
    const delIdx = e.target.getAttribute("data-del");
    if (editIdx !== null) {
      const item = queue[Number(editIdx)];
      el("line1").value = item.l1; el("line2").value = item.l2; el("line3").value = item.l3;
      el("line4").value = item.l4; el("line5").value = item.l5;
      el("includeClipCheck").checked = item.includeClip !== false;
      el("autoContrastCheck").checked = false;
      syncBodyColor(item.bodyHex);
      if (item.textHex === "#FFFFFF" || item.textHex === "#111111") {
        el("textColorSelect").value = item.textHex;
        el("textColorCustom").style.display = "none";
      } else {
        el("textColorSelect").value = "custom";
        el("textColorCustom").value = item.textHex.toLowerCase();
        el("textColorCustom").style.display = "inline-block";
      }
      renderPreview();
    } else if (delIdx !== null) {
      queue.splice(Number(delIdx), 1);
      saveQueue();
    }
  });

  el("importQuickPasteBtn").addEventListener("click", () => {
    const raw = el("quickPasteInput").value.trim();
    if (!raw) return;
    const incClip = el("includeClipCheck").checked;
    let added = 0;
    for (const line of raw.split(/\r?\n/)) {
      const parts = line.split(",").map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) continue;
      const hex = (parts[5] && /^#[0-9A-Fa-f]{6}$/.test(parts[5])) ? parts[5].toUpperCase() : "#3B82F6";
      queue.push({
        l1: parts[0] || "PLA",
        l2: parts[1] || "Color",
        l3: parts[2] || "Snapmaker",
        l4: parts[3] || "Nozzle: 190 - 220°C",
        l5: parts[4] || "Bed: 55 - 60°C",
        bodyHex: hex,
        textHex: autoContrastHex(hex),
        relief: parseFloat(el("reliefHeight").value) || 0.80,
        scale: (parseInt(el("fontScale").value, 10) || 100) / 100,
        includeClip: incClip
      });
      added++;
    }
    saveQueue();
    el("quickPasteInput").value = "";
    setStatus(`Appended ${added} rolls to queue.`);
  });

  el("exportQueueZipBtn").addEventListener("click", async () => {
    if (!queue.length) return setStatus("Queue is empty.", true);
    try {
      const zipEntries = [];
      const usedNames = new Set();
      for (let i = 0; i < queue.length; i++) {
        setStatus(`Generating ${i + 1} of ${queue.length}: ${queue[i].l2}...`);
        await new Promise((r) => setTimeout(r, 15));
        const blob = generateSingle3MFBlob(queue[i]);
        let base = makeSafeSlug(queue[i]);
        if (usedNames.has(base)) base = `${base}_${i + 1}`;
        usedNames.add(base);
        zipEntries.push({ name: `${base}.3mf`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const d = new Date().toISOString().slice(0, 10).replace(/-/g, "_");
      const zipBlob = Mesh3MF.buildZipStore(zipEntries);
      triggerDownload(zipBlob, `filament_labels_batch_${d}.zip`);
      setStatus(`Generated ${zipEntries.length} .3mf files inside filament_labels_batch_${d}.zip!`);
    } catch (err) {
      setStatus(`Batch error: ${err.message}`, true);
    }
  });

  el("exportCsvBtn").addEventListener("click", () => {
    if (!queue.length) return;
    const rows = queue.map((q) => [q.l1, q.l2, q.l3, q.l4, q.l5, q.bodyHex, q.textHex].join(", "));
    triggerDownload(new Blob([rows.join("\n")], { type: "text/csv" }), "filament_label_queue.csv");
  });

  el("clearQueueBtn").addEventListener("click", () => {
    if (!queue.length) return;
    queue = [];
    saveQueue();
    setStatus("Cleared queue.");
  });

  initBakedGeometry();
  renderQueueTable();
  syncBodyColor(el("bodyColor").value);
})();
