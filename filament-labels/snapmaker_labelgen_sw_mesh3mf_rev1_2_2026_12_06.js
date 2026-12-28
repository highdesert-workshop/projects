// File: snapmaker_labelgen_sw_mesh3mf_rev1_2_2026_12_06.js (REV 1.2 — 4-Wall Solid Text + 40mm/s Outer-First + 3-Wall Clip)
"use strict";

const Mesh3MF = (() => {
  // CRC32 Lookup Table for valid ZIP/3MF output
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  async function inflateRaw(compBytes) {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compBytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZipEntries(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Invalid .3mf / ZIP file (EOCD not found).");

    const count = dv.getUint16(eocd + 10, true);
    let cdPos = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder("utf-8");
    const files = {};

    for (let i = 0; i < count; i++) {
      if (dv.getUint32(cdPos, true) !== 0x02014b50) throw new Error("Bad Central Directory header.");
      const method = dv.getUint16(cdPos + 10, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const nameLen = dv.getUint16(cdPos + 28, true);
      const extraLen = dv.getUint16(cdPos + 30, true);
      const commentLen = dv.getUint16(cdPos + 32, true);
      const localOff = dv.getUint32(cdPos + 42, true);
      const rawName = dec.decode(u8.subarray(cdPos + 46, cdPos + 46 + nameLen));
      const cleanName = rawName.replace(/^\/+/, "");

      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = u8.subarray(dataStart, dataStart + compSize);

      if (!cleanName.endsWith("/")) {
        if (method === 0) files[cleanName] = slice;
        else if (method === 8) files[cleanName] = await inflateRaw(slice);
      }
      cdPos += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function buildZipStore(entries) {
    // entries: [{ name: "path", data: Uint8Array }]
    const enc = new TextEncoder();
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (const item of entries) {
      const nameBytes = enc.encode(item.name);
      const data = item.data instanceof Uint8Array ? item.data : enc.encode(item.data);
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(cd.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);

      localParts.push(lh, data);
      cdParts.push(cd);
      offset += lh.length + data.length;
    }

    const cdSize = cdParts.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, entries.length, true);
    edv.setUint16(10, entries.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, offset, true);

    return new Blob([...localParts, ...cdParts, eocd], { type: "application/octet-stream" });
  }

  function parseTransform(str) {
    if (!str) return [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
    const v = str.trim().split(/\s+/).map(Number);
    return v.length === 12 ? v : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  }

  function mulMat(A, B) {
    // 3MF row-vector affine 4x3: [m00 m01 m02 m10 m11 m12 m20 m21 m22 tx ty tz]
    return [
      A[0]*B[0] + A[1]*B[3] + A[2]*B[6], A[0]*B[1] + A[1]*B[4] + A[2]*B[7], A[0]*B[2] + A[1]*B[5] + A[2]*B[8],
      A[3]*B[0] + A[4]*B[3] + A[5]*B[6], A[3]*B[1] + A[4]*B[4] + A[5]*B[7], A[3]*B[2] + A[4]*B[5] + A[5]*B[8],
      A[6]*B[0] + A[7]*B[3] + A[8]*B[6], A[6]*B[1] + A[7]*B[4] + A[8]*B[7], A[6]*B[2] + A[7]*B[5] + A[8]*B[8],
      A[9]*B[0] + A[10]*B[3] + A[11]*B[6] + B[9],
      A[9]*B[1] + A[10]*B[4] + A[11]*B[7] + B[10],
      A[9]*B[2] + A[10]*B[5] + A[11]*B[8] + B[11]
    ];
  }

  function applyMat(x, y, z, M) {
    return [
      x*M[0] + y*M[3] + z*M[6] + M[9],
      x*M[1] + y*M[4] + z*M[7] + M[10],
      x*M[2] + y*M[5] + z*M[8] + M[11]
    ];
  }

  async function extractBlankBodyFrom3MF(arrayBuffer) {
    const files = await readZipEntries(arrayBuffer);
    const dec = new TextDecoder("utf-8");
    const parser = new DOMParser();

    // Parse all .model XML files into map of path -> { objectsById, buildItems }
    const models = {};
    for (const [path, bytes] of Object.entries(files)) {
      if (!path.endsWith(".model")) continue;
      const xml = parser.parseFromString(dec.decode(bytes), "application/xml");
      const objectsById = {};
      for (const objEl of xml.getElementsByTagName("object")) {
        const id = objEl.getAttribute("id");
        const name = objEl.getAttribute("name") || "";
        const meshEl = objEl.getElementsByTagName("mesh")[0];
        const compsEl = objEl.getElementsByTagName("components")[0];
        let mesh = null;
        if (meshEl) {
          const vEls = meshEl.getElementsByTagName("vertex");
          const tEls = meshEl.getElementsByTagName("triangle");
          const verts = new Float32Array(vEls.length * 3);
          for (let i = 0; i < vEls.length; i++) {
            verts[i*3]   = parseFloat(vEls[i].getAttribute("x"));
            verts[i*3+1] = parseFloat(vEls[i].getAttribute("y"));
            verts[i*3+2] = parseFloat(vEls[i].getAttribute("z"));
          }
          const tris = new Uint32Array(tEls.length * 3);
          for (let i = 0; i < tEls.length; i++) {
            tris[i*3]   = parseInt(tEls[i].getAttribute("v1"), 10);
            tris[i*3+1] = parseInt(tEls[i].getAttribute("v2"), 10);
            tris[i*3+2] = parseInt(tEls[i].getAttribute("v3"), 10);
          }
          mesh = { verts, tris };
        }
        const comps = [];
        if (compsEl) {
          for (const cEl of compsEl.getElementsByTagName("component")) {
            const pAttr = cEl.getAttribute("p:path") || cEl.getAttribute("path") || "";
            comps.push({
              objectid: cEl.getAttribute("objectid"),
              path: pAttr ? pAttr.replace(/^\/+/, "") : path,
              transform: parseTransform(cEl.getAttribute("transform"))
            });
          }
        }
        objectsById[id] = { id, name, mesh, comps };
      }
      const buildItems = [];
      for (const itemEl of xml.getElementsByTagName("item")) {
        buildItems.push({
          objectid: itemEl.getAttribute("objectid"),
          path: path,
          transform: parseTransform(itemEl.getAttribute("transform"))
        });
      }
      models[path] = { objectsById, buildItems };
    }

    // Parse Bambu/Orca model_settings.config for sub-part names (Label_Swatch, TEXT-*, etc.)
    const metaNames = {};
    if (files["Metadata/model_settings.config"]) {
      const cfgXml = parser.parseFromString(dec.decode(files["Metadata/model_settings.config"]), "application/xml");
      for (const objNode of cfgXml.getElementsByTagName("object")) {
        const oid = objNode.getAttribute("id");
        for (const pNode of objNode.getElementsByTagName("part")) {
          const pid = pNode.getAttribute("id");
          for (const mNode of pNode.children) {
            if (mNode.tagName === "metadata" && mNode.getAttribute("key") === "name") {
              metaNames[`${oid}:${pid}`] = mNode.getAttribute("value") || "";
              metaNames[`*:${pid}`] = mNode.getAttribute("value") || "";
            }
          }
        }
      }
    }

    const mainPath = models["3D/3dmodel.model"] ? "3D/3dmodel.model" : Object.keys(models)[0];
    if (!mainPath || !models[mainPath].buildItems.length) throw new Error("No printable object found in .3mf.");

    // Take ONLY the first label assembly from the build plate
    const firstItem = models[mainPath].buildItems[0];
    const rootId = firstItem.objectid;
    const keptParts = [];
    let swatchBounds = null;

    function traverse(modelPath, objId, mat) {
      const mdl = models[modelPath];
      if (!mdl || !mdl.objectsById[objId]) return;
      const obj = mdl.objectsById[objId];
      const partName = metaNames[`${rootId}:${objId}`] || metaNames[`*:${objId}`] || obj.name || `Part_${objId}`;

      // Strip all TEXT-* meshes
      if (/^text/i.test(partName.trim())) return;

      if (obj.mesh) {
        const vCount = obj.mesh.verts.length / 3;
        const tVerts = new Float32Array(obj.mesh.verts.length);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0; i < vCount; i++) {
          const [nx, ny, nz] = applyMat(obj.mesh.verts[i*3], obj.mesh.verts[i*3+1], obj.mesh.verts[i*3+2], mat);
          tVerts[i*3] = nx; tVerts[i*3+1] = ny; tVerts[i*3+2] = nz;
          if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
          if (ny < minY) minY = ny; if (ny > maxY) maxY = ny;
          if (nz < minZ) minZ = nz; if (nz > maxZ) maxZ = nz;
        }
        keptParts.push({ name: partName, verts: tVerts, tris: obj.mesh.tris, bounds: { minX, maxX, minY, maxY, minZ, maxZ } });
        if (/swatch/i.test(partName)) swatchBounds = { minX, maxX, minY, maxY, minZ, maxZ };
      }
      for (const c of obj.comps) {
        traverse(c.path || modelPath, c.objectid, mulMat(c.transform, mat));
      }
    }

    traverse(firstItem.path, rootId, firstItem.transform);
    if (!keptParts.length) throw new Error("No non-text body meshes found in .3mf.");

    // Merge kept parts & re-center X around 0, Y min at 0, Z min at 0
    let gMinX = Infinity, gMaxX = -Infinity, gMinY = Infinity, gMaxY = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity;
    let totalV = 0, totalT = 0;
    for (const p of keptParts) {
      totalV += p.verts.length / 3;
      totalT += p.tris.length / 3;
      if (p.bounds.minX < gMinX) gMinX = p.bounds.minX; if (p.bounds.maxX > gMaxX) gMaxX = p.bounds.maxX;
      if (p.bounds.minY < gMinY) gMinY = p.bounds.minY; if (p.bounds.maxY > gMaxY) gMaxY = p.bounds.maxY;
      if (p.bounds.minZ < gMinZ) gMinZ = p.bounds.minZ; if (p.bounds.maxZ > gMaxZ) gMaxZ = p.bounds.maxZ;
    }

    const shiftX = -0.5 * (gMinX + gMaxX);
    const shiftY = -gMinY;
    const shiftZ = -gMinZ;

    const mergedVerts = new Float32Array(totalV * 3);
    const mergedTris = new Uint32Array(totalT * 3);
    let vOff = 0, tOff = 0;
    for (const p of keptParts) {
      const vc = p.verts.length / 3;
      for (let i = 0; i < vc; i++) {
        mergedVerts[(vOff + i)*3]     = p.verts[i*3]   + shiftX;
        mergedVerts[(vOff + i)*3 + 1] = p.verts[i*3+1] + shiftY;
        mergedVerts[(vOff + i)*3 + 2] = p.verts[i*3+2] + shiftZ;
      }
      for (let i = 0; i < p.tris.length; i++) {
        mergedTris[tOff + i] = p.tris[i] + vOff;
      }
      vOff += vc;
      tOff += p.tris.length;
    }

    // Fallback swatch bounds if generic STL/3MF without "Label_Swatch" name
    const sw = swatchBounds ? {
      minX: swatchBounds.minX + shiftX, maxX: swatchBounds.maxX + shiftX,
      minY: swatchBounds.minY + shiftY, maxY: swatchBounds.maxY + shiftY,
      topZ: swatchBounds.maxZ + shiftZ
    } : {
      minX: -30, maxX: 30, minY: 0, maxY: 64.12, topZ: 3.20
    };

    return {
      verts: mergedVerts,
      tris: mergedTris,
      partNames: keptParts.map(p => p.name),
      overall: { width: gMaxX - gMinX, height: gMaxY - gMinY, depth: gMaxZ - gMinZ },
      swatch: sw
    };
  }

  // Watertight Marching-Squares 2D->3D Extruder for crisp manifold text
  function extrudeCanvasMask(maskCanvas, swatchBounds, reliefHeight, overlapDepth = 0.04) {
    const W = maskCanvas.width;
    const H = maskCanvas.height;
    const ctx = maskCanvas.getContext("2d", { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H).data;

    // Pad by 1px border of zeros so boundary contours always close cleanly
    const GW = W + 2;
    const GH = H + 2;
    const grid = new Uint8Array(GW * GH);
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        // Canvas Y=0 is top (maxY on swatch); flip Y so grid gy=1 is minY
        const srcIdx = ((H - 1 - py) * W + px) * 4;
        if (img[srcIdx + 3] > 127) {
          grid[(py + 1) * GW + (px + 1)] = 1;
        }
      }
    }

    const spanX = swatchBounds.maxX - swatchBounds.minX;
    const spanY = swatchBounds.maxY - swatchBounds.minY;
    const zBot = swatchBounds.topZ - overlapDepth;
    const zTop = swatchBounds.topZ + reliefHeight;

    const verts = [];
    const tris = [];
    const vMap = new Map();

    function getVertIdx(gx, gy, isTop) {
      // Quantize to half-grid integer keys so shared vertices weld 100% manifold
      const kx = Math.round(gx * 2);
      const ky = Math.round(gy * 2);
      const key = (kx * 8192 + ky) * 2 + (isTop ? 1 : 0);
      let idx = vMap.get(key);
      if (idx !== undefined) return idx;

      const x = swatchBounds.minX + ((gx - 1) / W) * spanX;
      const y = swatchBounds.minY + ((gy - 1) / H) * spanY;
      const z = isTop ? zTop : zBot;
      idx = verts.length / 3;
      verts.push(x, y, z);
      vMap.set(key, idx);
      return idx;
    }

    function addPolyAndWalls(pts, wallEdges) {
      // pts ordered CCW in XY plane: [ [x,y], ... ]
      const n = pts.length;
      for (let i = 1; i < n - 1; i++) {
        // Top face (+Z normal -> CCW)
        tris.push(
          getVertIdx(pts[0][0], pts[0][1], true),
          getVertIdx(pts[i][0], pts[i][1], true),
          getVertIdx(pts[i+1][0], pts[i+1][1], true)
        );
        // Bottom face (-Z normal -> CW)
        tris.push(
          getVertIdx(pts[0][0], pts[0][1], false),
          getVertIdx(pts[i+1][0], pts[i+1][1], false),
          getVertIdx(pts[i][0], pts[i][1], false)
        );
      }
      // Vertical side walls along boundary segments (inside is to the LEFT of A -> B)
      for (const [A, B] of wallEdges) {
        const bA = getVertIdx(A[0], A[1], false);
        const bB = getVertIdx(B[0], B[1], false);
        const tB = getVertIdx(B[0], B[1], true);
        const tA = getVertIdx(A[0], A[1], true);
        tris.push(bA, bB, tB);
        tris.push(bA, tB, tA);
      }
    }

    // Marching Squares across (GW-1) x (GH-1) cells
    for (let y = 0; y < GH - 1; y++) {
      for (let x = 0; x < GW - 1; x++) {
        const b0 = grid[y * GW + x];           // BL
        const b1 = grid[y * GW + (x + 1)];     // BR
        const b2 = grid[(y + 1) * GW + (x + 1)]; // TR
        const b3 = grid[(y + 1) * GW + x];     // TL
        const mask = b0 | (b1 << 1) | (b2 << 2) | (b3 << 3);
        if (mask === 0) continue;

        const BL = [x, y], BR = [x + 1, y], TR = [x + 1, y + 1], TL = [x, y + 1];
        const B  = [x + 0.5, y], R = [x + 1, y + 0.5], T = [x + 0.5, y + 1], L = [x, y + 0.5];

        switch (mask) {
          case 15: addPolyAndWalls([BL, BR, TR, TL], []); break;
          case 1:  addPolyAndWalls([BL, B, L], [[B, L]]); break;
          case 2:  addPolyAndWalls([B, BR, R], [[R, B]]); break;
          case 4:  addPolyAndWalls([R, TR, T], [[T, R]]); break;
          case 8:  addPolyAndWalls([L, T, TL], [[L, T]]); break;
          case 3:  addPolyAndWalls([BL, BR, R, L], [[R, L]]); break;
          case 6:  addPolyAndWalls([B, BR, TR, T], [[T, B]]); break;
          case 12: addPolyAndWalls([L, R, TR, TL], [[L, R]]); break;
          case 9:  addPolyAndWalls([BL, B, T, TL], [[B, T]]); break;
          case 5:  // Connected saddle BL + TR
            addPolyAndWalls([BL, B, R, TR, T, L], [[B, R], [T, L]]);
            break;
          case 10: // Connected saddle BR + TL
            addPolyAndWalls([B, BR, R, T, TL, L], [[R, T], [L, B]]);
            break;
          case 14: addPolyAndWalls([B, BR, TR, TL, L], [[L, B]]); break;
          case 13: addPolyAndWalls([BL, B, R, TR, TL], [[B, R]]); break;
          case 11: addPolyAndWalls([BL, BR, R, T, TL], [[R, T]]); break;
          case 7:  addPolyAndWalls([BL, BR, TR, T, L], [[T, L]]); break;
        }
      }
    }

    return {
      verts: new Float32Array(verts),
      tris: new Uint32Array(tris)
    };
  }

  function escapeXml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function meshToXmlObject(id, name, pid, pindex, verts, tris) {
    const lines = [];
    lines.push(`    <object id="${id}" name="${escapeXml(name)}" type="model" pid="${pid}" pindex="${pindex}">`);
    lines.push(`      <mesh>`);
    lines.push(`        <vertices>`);
    for (let i = 0; i < verts.length; i += 3) {
      lines.push(`          <vertex x="${verts[i].toFixed(4)}" y="${verts[i+1].toFixed(4)}" z="${verts[i+2].toFixed(4)}"/>`);
    }
    lines.push(`        </vertices>`);
    lines.push(`        <triangles>`);
    for (let i = 0; i < tris.length; i += 3) {
      lines.push(`          <triangle v1="${tris[i]}" v2="${tris[i+1]}" v3="${tris[i+2]}"/>`);
    }
    lines.push(`        </triangles>`);
    lines.push(`      </mesh>`);
    lines.push(`    </object>`);
    return lines.join("\n");
  }

  function buildLabel3MF({ assemblyName, bodyMesh, textMesh, clipMesh, bodyColorHex, textColorHex }) {
    const c1 = (bodyColorHex || "#D62828").toUpperCase() + "FF";
    const c2 = (textColorHex || "#FFFFFF").toUpperCase() + "FF";

    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="text/xml"/>
</Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

    const hasText = textMesh && textMesh.tris.length > 0;
    const hasClip = clipMesh && clipMesh.tris && clipMesh.tris.length > 0;

    const obj1Xml = meshToXmlObject(1, "Label_Body", 10, 0, bodyMesh.verts, bodyMesh.tris);
    const obj2Xml = hasText ? "\n" + meshToXmlObject(2, "Label_Text", 10, 1, textMesh.verts, textMesh.tris) : "";
    const obj4Xml = hasClip ? "\n" + meshToXmlObject(4, "Tub_Mounting_Clip", 10, 0, clipMesh.verts, clipMesh.tris) : "";

    const comp2Xml = hasText ? `\n        <component objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>` : "";
    const buildClipXml = hasClip ? `\n    <item objectid="4" transform="1 0 0 0 1 0 0 0 1 192 139 0"/>` : "";

    const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/2015/02/core">
  <metadata name="Application">Snapmaker_Label_Generator_rev1_2</metadata>
  <resources>
    <basematerials id="10">
      <base name="Swatch_Filament" displaycolor="${c1}"/>
      <base name="Text_Filament" displaycolor="${c2}"/>
    </basematerials>
${obj1Xml}${obj2Xml}
    <object id="3" name="${escapeXml(assemblyName)}" type="model">
      <components>
        <component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>${comp2Xml}
      </components>
    </object>${obj4Xml}
  </resources>
  <build>
    <item objectid="3" transform="1 0 0 0 1 0 0 0 1 125 95 0"/>${buildClipXml}
  </build>
</model>`;

    const part2Cfg = hasText ? `
    <part id="2" subtype="normal_part">
      <metadata key="name" value="Label_Text"/>
      <metadata key="extruder" value="2"/>
      <metadata key="wall_loops" value="4"/>
      <metadata key="top_shell_layers" value="4"/>
      <metadata key="only_one_wall_top" value="0"/>
      <metadata key="wall_sequence" value="outer wall/inner wall"/>
      <metadata key="outer_wall_speed" value="40"/>
      <metadata key="inner_wall_speed" value="40"/>
      <metadata key="top_surface_speed" value="40"/>
    </part>` : "";

    const clipCfg = hasClip ? `
  <object id="4">
    <metadata key="name" value="Tub_Mounting_Clip"/>
    <metadata key="wall_loops" value="3"/>
    <metadata key="extruder" value="1"/>
  </object>` : "";

    const modelSettingsCfg = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="3">
    <metadata key="name" value="${escapeXml(assemblyName)}"/>
    <metadata key="extruder" value="1"/>
    <metadata key="wall_loops" value="2"/>
    <metadata key="top_shell_layers" value="3"/>
    <metadata key="bottom_shell_layers" value="2"/>
    <metadata key="sparse_infill_density" value="15%"/>
    <metadata key="sparse_infill_pattern" value="rectilinear"/>
    <metadata key="wall_generator" value="arachne"/>
    <metadata key="wall_transition_angle" value="25"/>
    <metadata key="wall_transition_filter_margin" value="5%"/>
    <metadata key="wall_distribution_count" value="2"/>
    <metadata key="min_bead_width" value="50%"/>
    <metadata key="only_one_wall_top" value="0"/>
    <metadata key="initial_layer_speed" value="35"/>
    <metadata key="initial_layer_infill_speed" value="60"/>
    <metadata key="top_surface_speed" value="60"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="Label_Body"/>
      <metadata key="extruder" value="1"/>
    </part>${part2Cfg}
  </object>${clipCfg}
</config>`;

    return buildZipStore([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rels },
      { name: "3D/3dmodel.model", data: modelXml },
      { name: "Metadata/model_settings.config", data: modelSettingsCfg }
    ]);
  }

  return {
    extractBlankBodyFrom3MF,
    extrudeCanvasMask,
    buildLabel3MF,
    buildZipStore
  };
})();
