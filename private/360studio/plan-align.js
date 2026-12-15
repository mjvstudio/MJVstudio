// ==========================================
// PLAN-ALIGN - Ubica el plano viejo dentro del plano nuevo
// ==========================================
// Compara las líneas (tinta) de los dos dibujos y busca la escala y el desplazamiento
// que mejor los superponen. Devuelve una función que pasa coordenadas 0–1 del plano
// viejo a coordenadas 0–1 del nuevo. No contempla giros: el plano tiene que seguir
// con la misma orientación.

function inkMap(img, maxDim) {
    const k = maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const w = Math.max(8, Math.round((img.naturalWidth || img.width) * k));
    const h = Math.max(8, Math.round((img.naturalHeight || img.height) * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const ink = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const lum = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
        ink[i] = Math.max(0, 235 - lum) / 235;
    }
    return { w, h, ink };
}

function blur(m, r) {
    const { w, h } = m;
    let a = m.ink, b = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < h; y++) {           // horizontal
            let s = 0; const row = y * w;
            for (let x = -r; x <= r; x++) s += a[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) {
                b[row + x] = s / (2 * r + 1);
                s += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
            }
        }
        const c = new Float32Array(w * h);
        for (let x = 0; x < w; x++) {           // vertical
            let s = 0;
            for (let y = -r; y <= r; y++) s += b[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) {
                c[y * w + x] = s / (2 * r + 1);
                s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
            }
        }
        a = c;
    }
    let mx = 0; for (let i = 0; i < a.length; i++) if (a[i] > mx) mx = a[i];
    if (mx > 0) for (let i = 0; i < a.length; i++) a[i] /= mx;
    return { w, h, ink: a };
}

// Contorno del dibujo, sin manchas sueltas (percentiles de la tinta por fila y columna)
function inkBox(m) {
    const { w, h, ink } = m;
    const col = new Float64Array(w), row = new Float64Array(h);
    let tot = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const v = ink[y * w + x] > 0.25 ? 1 : 0;
        col[x] += v; row[y] += v; tot += v;
    }
    const cut = (arr, q) => { let s = 0; for (let i = 0; i < arr.length; i++) { s += arr[i]; if (s >= q * tot) return i; } return arr.length - 1; };
    return { x0: cut(col, 0.003), x1: cut(col, 0.997) + 1, y0: cut(row, 0.003), y1: cut(row, 0.997) + 1, tot };
}

function samplePoints(m, n) {
    const pts = [];
    for (let i = 0; i < m.ink.length; i++) if (m.ink[i] > 0.35) pts.push(i);
    const step = Math.max(1, pts.length / n), out = [];
    for (let k = 0; k < pts.length && out.length < n; k += step) {
        const i = pts[Math.floor(k)];
        out.push((i % m.w) + 0.5, Math.floor(i / m.w) + 0.5);
    }
    return out;
}

function score(pts, map, s, tx, ty) {
    const { w, h, ink } = map;
    let sum = 0;
    for (let i = 0; i < pts.length; i += 2) {
        const x = (pts[i] * s + tx) | 0, y = (pts[i + 1] * s + ty) | 0;
        if (x >= 0 && y >= 0 && x < w && y < h) sum += ink[y * w + x];
    }
    return sum / (pts.length / 2);
}

const tick = () => new Promise(r => setTimeout(r, 0));

// Perfil de tinta por columna (axis 0) o por fila (axis 1)
function profile(m, axis) {
    const { w, h, ink } = m, n = axis ? h : w, out = new Float64Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[axis ? y : x] += ink[y * w + x];
    return out;
}

// Para una escala s, el desplazamiento t que mejor superpone los perfiles (correlación en la zona común)
function bestShift(pa, pb, s) {
    let best = { v: -2, t: 0 };
    const na = pa.length, nb = pb.length;
    for (let t = Math.round(-s * na * 0.5); t <= Math.round(nb - s * na * 0.5); t++) {
        let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
        for (let x = Math.max(0, t); x < Math.min(nb, t + s * na); x++) {
            const a = pa[Math.min(na - 1, ((x - t) / s) | 0)], b = pb[x];
            n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
        }
        if (n < Math.min(nb, s * na) * 0.6) continue;     // tienen que compartir buena parte
        const cov = sab - sa * sb / n, va = saa - sa * sa / n, vb = sbb - sb * sb / n;
        const v = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : -1;
        if (v > best.v) best = { v, t };
    }
    return best;
}

export async function alignPlans(oldImg, newImg) {
    // 1) Búsqueda gruesa con los perfiles de filas y columnas, a 300 px
    const A = inkMap(oldImg, 300), B = inkMap(newImg, 300);
    if (inkBox(A).tot < 30 || inkBox(B).tot < 30) return null;
    const ca = profile(A, 0), cb = profile(B, 0), ra = profile(A, 1), rb = profile(B, 1);
    const cands = [];
    for (let k = -50; k <= 50; k++) {
        const s = (B.w / A.w) * Math.pow(1.02, k);
        const c = bestShift(ca, cb, s), r = bestShift(ra, rb, s);
        cands.push({ v: c.v + r.v, s, tx: c.t, ty: r.t });
        if (k % 10 === 0) await tick();
    }
    cands.sort((x, y) => y.v - x.v);
    // los mejores candidatos se comparan en 2D
    const Bb = blur(B, 2), pts = samplePoints(A, 1500);
    let best = { v: -1 };
    for (const c of cands.slice(0, 6)) {
        for (let k = -2; k <= 2; k++) {
            const s = c.s * Math.pow(1.007, k);
            for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
                const v = score(pts, Bb, s, c.tx + dx, c.ty + dy);
                if (v > best.v) best = { v, s, tx: c.tx + dx, ty: c.ty + dy };
            }
        }
        await tick();
    }
    // 2) Ajuste fino, a 800 px
    const A2 = inkMap(oldImg, 800), B2 = inkMap(newImg, 800);
    const B2b = blur(B2, 1);
    const pts2 = samplePoints(A2, 4000);
    const ka = A2.w / A.w, kb = B2.w / B.w;
    let f = { v: -1, s: best.s * kb / ka, tx: best.tx * kb, ty: best.ty * kb };
    for (const [ds, dt] of [[0.006, 4], [0.0015, 1], [0.0004, 0.25]]) {
        const c = { ...f };
        for (let k = -4; k <= 4; k++) {
            const s = c.s * (1 + ds * k);
            for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
                const v = score(pts2, B2b, s, c.tx + dx * dt, c.ty + dy * dt);
                if (v > f.v) f = { v, s, tx: c.tx + dx * dt, ty: c.ty + dy * dt };
            }
        }
        await tick();
    }
    // Confianza: cuánto más tinta encuentran los puntos que si cayeran al azar en el plano nuevo
    let mean = 0; for (let i = 0; i < B2b.ink.length; i++) mean += B2b.ink[i];
    mean = mean / B2b.ink.length || 1e-6;
    const same = score(pts2, B2b, B2.w / A2.w, 0, 0);
    const { s, tx, ty } = f;
    return {
        score: f.v / mean,    // ~1 = como al azar; plano coincidente da bastante más
        sameScore: same / mean,
        map: (p) => ({ x: (p.x * A2.w * s + tx) / B2.w, y: (p.y * A2.h * s + ty) / B2.h })
    };
}
