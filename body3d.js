/* Realistic body for the pain chart.
   Mesh: MakeHuman / MPFB base + male_muscle_13290 proxy, both CC0 (released Sept 2020).
   Built by source/body3d/build.py. Skinning is done on the CPU only when the pose changes,
   so raycasting (tap to pick) always hits the posed body. No network calls except the
   app's own files. */
(function () {
  'use strict';
  const T = () => window.THREE;
  const SIDED = ['shoulder', 'upperarm', 'elbow', 'forearm', 'wrist', 'hand', 'hip', 'thigh', 'knee', 'lowerleg', 'ankle', 'foot'];
  // Old mannequin: world position of each part's parent pivot (rest pose), used to place pins logged on the old model.
  const OLDPIV = { pelvis: [0, .95, 0], abdomen: [0, 1.035, 0], chest: [0, 1.235, 0], neck: [0, 1.535, 0], head: [0, 1.535, 0],
    shoulder: [.205, 1.5, 0], upperarm: [.205, 1.5, 0], elbow: [.205, 1.21, 0], forearm: [.205, 1.21, 0], wrist: [.205, .95, 0], hand: [.205, .95, 0],
    hip: [.09, .9, 0], thigh: [.09, .9, 0], knee: [.09, .47, 0], lowerleg: [.09, .47, 0], ankle: [.09, .07, 0], foot: [.09, .07, 0] };
  const NEWPIV = { pelvis: 'root', abdomen: 'spine', chest: 'spine', neck: 'neck', head: 'neck', shoulder: 'sh', upperarm: 'sh', elbow: 'el', forearm: 'el',
    wrist: 'wr', hand: 'wr', hip: 'hp', thigh: 'hp', knee: 'kn', lowerleg: 'kn', ankle: 'an', foot: 'an' };

  async function load(base, tone) {
    const THREE = T();
    const [meta, buf] = await Promise.all([
      fetch(base + 'body.json').then(r => { if (!r.ok) throw new Error('body.json ' + r.status); return r.json(); }),
      fetch(base + 'body.bin').then(r => { if (!r.ok) throw new Error('body.bin ' + r.status); return r.arrayBuffer(); })]);
    const { nO, nS, nT } = meta;
    let o = 0;
    const rest = new Float32Array(buf, o, nO * 3); o += nO * 12;
    const uvq = new Uint16Array(buf.slice(o, o + nS * 4)); o += nS * 4;
    const orig = new Uint16Array(buf.slice(o, o + nS * 2)); o += nS * 2;
    const idx = new Uint16Array(buf.slice(o, o + nT * 6)); o += nT * 6;
    const bi = new Uint8Array(buf, o, nO * 4); o += nO * 4;
    const bw = new Uint8Array(buf, o, nO * 4); o += nO * 4;
    const rid = new Uint8Array(buf, o, nO); o += nO;
    if (o !== buf.byteLength) throw new Error('body.bin size mismatch');

    const regions = meta.regions, cent = meta.cent;
    const uv = new Float32Array(nS * 2);
    for (let i = 0; i < nS * 2; i++) uv[i] = uvq[i] / 65535;
    const pos = new Float32Array(nS * 3), nor = new Float32Array(nS * 3), col = new Float32Array(nS * 3).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .72, metalness: 0, vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);

    // pivots: same names as the old mannequin, identity rest rotation, so the app's sliders work unchanged
    const group = new THREE.Group();
    const pv = [], piv = {};
    meta.piv.forEach((n, k) => {
      const g = new THREE.Group(), p = meta.pivpos[k], par = meta.par[k];
      if (par < 0) { g.position.set(p[0], p[1], p[2]); group.add(g); }
      else { const q = meta.pivpos[par]; g.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); pv[par].add(g); }
      pv.push(g); if (n !== 'root') piv[n] = g;
    });
    group.add(mesh);

    const sk = new Float32Array(nO * 3), on = new Float32Array(nO * 3);
    const M = meta.piv.map(() => new THREE.Matrix4()), inv = new THREE.Matrix4(), tmp = new THREE.Matrix4();
    let sig = '';
    function poseSig() { let s = ''; for (const g of pv) s += g.rotation.x.toFixed(4) + g.rotation.y.toFixed(4) + g.rotation.z.toFixed(4); return s; }
    function skin(force) {
      const s = poseSig(); if (!force && s === sig) return false; sig = s;
      group.updateMatrixWorld(true); inv.copy(group.matrixWorld).invert();
      meta.piv.forEach((n, k) => { const p = meta.pivpos[k]; M[k].multiplyMatrices(inv, pv[k].matrixWorld).multiply(tmp.makeTranslation(-p[0], -p[1], -p[2])); });
      for (let v = 0; v < nO; v++) {
        const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2]; let X = 0, Y = 0, Z = 0;
        for (let j = 0; j < 4; j++) {
          const w = bw[v * 4 + j]; if (!w) continue; const e = M[bi[v * 4 + j]].elements, f = w / 255;
          X += f * (e[0] * x + e[4] * y + e[8] * z + e[12]); Y += f * (e[1] * x + e[5] * y + e[9] * z + e[13]); Z += f * (e[2] * x + e[6] * y + e[10] * z + e[14]);
        }
        sk[v * 3] = X; sk[v * 3 + 1] = Y; sk[v * 3 + 2] = Z;
      }
      on.fill(0);
      for (let t = 0; t < nT; t++) {
        const a = orig[idx[t * 3]] * 3, b = orig[idx[t * 3 + 1]] * 3, c = orig[idx[t * 3 + 2]] * 3;
        const ux = sk[b] - sk[a], uy = sk[b + 1] - sk[a + 1], uz = sk[b + 2] - sk[a + 2], vx = sk[c] - sk[a], vy = sk[c + 1] - sk[a + 1], vz = sk[c + 2] - sk[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const q of [a, b, c]) { on[q] += nx; on[q + 1] += ny; on[q + 2] += nz; }
      }
      for (let i = 0; i < nS; i++) {
        const q = orig[i] * 3; pos[i * 3] = sk[q]; pos[i * 3 + 1] = sk[q + 1]; pos[i * 3 + 2] = sk[q + 2];
        const l = Math.hypot(on[q], on[q + 1], on[q + 2]) || 1; nor[i * 3] = on[q] / l; nor[i * 3 + 1] = on[q + 1] / l; nor[i * 3 + 2] = on[q + 2] / l;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      return true;
    }
    skin(true);

    // region colours
    const tint = new Float32Array(regions.length * 3).fill(1);
    function applyColours() {
      for (let i = 0; i < nS; i++) { const r = rid[orig[i]] * 3; col[i * 3] = tint[r]; col[i * 3 + 1] = tint[r + 1]; col[i * 3 + 2] = tint[r + 2]; }
      geo.attributes.color.needsUpdate = true;
    }
    let selKey = null;
    const hexRGB = h => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
    let lastFn = null;
    function paint(fn) {  // fn(key, side) -> hex colour or null (no pain)
      lastFn = fn;
      regions.forEach((r, k) => {
        const sd = /[LR]$/.test(r) && SIDED.includes(r.slice(0, -1));
        const key = sd ? r.slice(0, -1) : r, side = sd ? r.slice(-1) : '';
        let c = [1, 1, 1]; const h = fn ? fn(key, side) : null;
        if (h != null) { const p = hexRGB(h); c = c.map((v, i) => Math.min(1, v * .3 + p[i] * .85)); }
        if (selKey === key + side) c = [c[0] * .55 + .12, c[1] * .6 + .22, c[2] * .55 + .55];
        tint[k * 3] = c[0]; tint[k * 3 + 1] = c[1]; tint[k * 3 + 2] = c[2];
      });
      applyColours();
    }
    function highlight(ks) { selKey = ks; paint(lastFn); }

    // skin tone texture
    const TONES = { light: 0xf1cfb4, medium: 0xc99a76, dark: 0x8a5a3f };
    function setTone(t) {
      t = TONES[t] ? t : 'medium';
      mat.color.setHex(TONES[t]); mat.map = null; mat.needsUpdate = true;
      new THREE.TextureLoader().load(base + 'skin-' + t + '.jpg', tex => { mat.map = tex; mat.color.setHex(0xffffff); mat.needsUpdate = true; if (api.onchange) api.onchange(); });
    }
    setTone(tone);

    // picking
    const tri = new THREE.Triangle(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), bc = new THREE.Vector3();
    function regionOf(o) { const r = regions[rid[o]]; return SIDED.includes(r.slice(0, -1)) ? { key: r.slice(0, -1), side: r.slice(-1) } : { key: r, side: '' }; }
    function restAt(t, b) { const out = [0, 0, 0]; for (let j = 0; j < 3; j++) { const q = orig[idx[t * 3 + j]] * 3; for (let k = 0; k < 3; k++) out[k] += b[j] * rest[q + k]; } return out; }
    function hit(rc) {
      const h = rc.intersectObject(mesh, false)[0]; if (!h) return null;
      const t = h.faceIndex, p = mesh.worldToLocal(h.point.clone());
      A.fromArray(pos, idx[t * 3] * 3); B.fromArray(pos, idx[t * 3 + 1] * 3); C.fromArray(pos, idx[t * 3 + 2] * 3);
      tri.set(A, B, C); tri.getBarycoord(p, bc);
      const b = [bc.x, bc.y, bc.z].map(v => Math.max(0, v)); const s = b[0] + b[1] + b[2] || 1; for (let i = 0; i < 3; i++) b[i] /= s;
      const m = b.indexOf(Math.max(...b)); const o = orig[idx[t * 3 + m]];
      const { key, side } = regionOf(o); const rp = restAt(t, b);
      const face = rp[2] >= cent[key + side][2] ? 'front' : 'back';
      return { key, side, face, sv: [t, +b[0].toFixed(4), +b[1].toFixed(4)], pt: rp.map(n => +n.toFixed(3)) };
    }
    // locator -> current (posed) position in group space
    function posOf(loc) {
      if (loc && loc.o != null) return new THREE.Vector3(sk[loc.o * 3], sk[loc.o * 3 + 1], sk[loc.o * 3 + 2]);
      const [t, b0, b1] = loc, b = [b0, b1, 1 - b0 - b1], v = new THREE.Vector3();
      for (let j = 0; j < 3; j++) { const q = orig[idx[t * 3 + j]] * 3; v.x += b[j] * sk[q]; v.y += b[j] * sk[q + 1]; v.z += b[j] * sk[q + 2]; }
      return v;
    }
    // a pin logged on the old mannequin: nearest vertex of the same area and face
    function fromOld(e) {
      if (!e.pt || !OLDPIV[e.key]) return null;
      const pn = NEWPIV[e.key] + (['root', 'spine', 'neck'].includes(NEWPIV[e.key]) ? '' : e.side);
      const np = meta.pivpos[meta.piv.indexOf(pn)];
      const target = [np[0] + e.pt[0], np[1] + e.pt[1], np[2] + e.pt[2]];  // old pt is relative to its pivot
      const ks = e.key + (e.side || ''), cz = cent[ks] ? cent[ks][2] : 0; let best = -1, bd = 1e9;
      for (let v = 0; v < nO; v++) {
        if (regions[rid[v]] !== ks) continue; const z = rest[v * 3 + 2]; if ((z >= cz) !== (e.face !== 'back')) continue;
        const d = (rest[v * 3] - target[0]) ** 2 + (rest[v * 3 + 1] - target[1]) ** 2 + (z - target[2]) ** 2; if (d < bd) { bd = d; best = v; }
      }
      return best < 0 ? null : { o: best };
    }
    function locOf(e) { return e.sv && e.b === 2 ? e.sv : fromOld(e); }
    function centreOf(ks) { const c = cent[ks]; return c ? new THREE.Vector3(c[0], c[1], c[2]) : null; }

    const api = { group, mesh, piv, skin, paint, highlight, hit, posOf, locOf, setTone, centreOf, regions, onchange: null };
    return api;
  }
  window.Body3D = { load };
})();
