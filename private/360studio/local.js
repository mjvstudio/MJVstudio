// ==========================================
// LOCAL - Guardado automático en este navegador (IndexedDB)
// ==========================================
// projects: { pid, name, scenes, updatedAt, data }   ·   images: "<pid>\n<ruta>" -> Blob
let db = null, ready = null;
let savedPid = null;
const saved = new Map();     // ruta -> blob ya guardado (para no reescribir imágenes que no cambiaron)

const done = tx => new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('No se pudo guardar'));
});
const ask = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
const range = pid => IDBKeyRange.bound(`${pid}\n`, `${pid}\n￿`);

export function initLocal() {
    if (ready) return ready;
    ready = new Promise(res => {
        const t = setTimeout(() => res(false), 4000);
        try {
            const rq = indexedDB.open('mjv360studio', 1);
            rq.onupgradeneeded = () => {
                rq.result.createObjectStore('projects', { keyPath: 'pid' });
                rq.result.createObjectStore('images');
            };
            rq.onsuccess = () => { db = rq.result; clearTimeout(t); res(true); };
            rq.onerror = () => { clearTimeout(t); res(false); };
        } catch (e) { clearTimeout(t); res(false); }
    });
    return ready;
}
export const isReady = () => !!db;
export const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Guarda datos e imágenes en una sola operación: o queda todo, o queda lo anterior
export async function save(pid, data, blobs) {
    if (savedPid !== pid) { saved.clear(); savedPid = pid; }
    const tx = db.transaction(['projects', 'images'], 'readwrite');
    const end = done(tx);
    tx.objectStore('projects').put({
        pid, name: data.name || 'Sin nombre', scenes: data.scenes.length, driveJson: data.drive?.jsonId || null,
        updatedAt: new Date().toISOString(), data: JSON.parse(JSON.stringify(data))
    });
    const images = tx.objectStore('images');
    const rq = images.getAllKeys(range(pid));
    rq.onsuccess = () => rq.result.forEach(k => { if (!blobs[k.slice(pid.length + 1)]) images.delete(k); });
    for (const [path, blob] of Object.entries(blobs)) if (saved.get(path) !== blob) images.put(blob, `${pid}\n${path}`);
    await end;
    if (savedPid === pid) { saved.clear(); Object.entries(blobs).forEach(([p, b]) => saved.set(p, b)); }
}

export async function load(pid) {
    const tx = db.transaction(['projects', 'images']);
    const images = tx.objectStore('images');
    const [rec, keys, vals] = await Promise.all([
        ask(tx.objectStore('projects').get(pid)), ask(images.getAllKeys(range(pid))), ask(images.getAll(range(pid)))
    ]);
    if (!rec) return null;
    const blobs = {};
    keys.forEach((k, i) => { blobs[k.slice(pid.length + 1)] = vals[i]; });
    savedPid = pid; saved.clear();
    Object.entries(blobs).forEach(([p, b]) => saved.set(p, b));
    return { data: rec.data, blobs };
}

export async function list() {
    const all = await ask(db.transaction('projects').objectStore('projects').getAll());
    return all.map(({ pid, name, scenes, updatedAt, driveJson }) => ({ pid, name, scenes, updatedAt, driveJson }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function remove(pid) {
    const tx = db.transaction(['projects', 'images'], 'readwrite');
    const end = done(tx);
    tx.objectStore('projects').delete(pid);
    tx.objectStore('images').delete(range(pid));
    await end;
    if (savedPid === pid) { savedPid = null; saved.clear(); }
}
