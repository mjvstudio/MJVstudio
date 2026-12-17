// ==========================================
// GOOGLE DRIVE — guardar y abrir los proyectos del Studio
// ==========================================
// En TU WEB (mjvstudio.com) cada integrante entra con su cuenta de Google (ventana de Google).
// Puede ver tus carpetas para cargar escenas, pero solo modifica lo que crea él mismo.
// Necesita el "ID de cliente" de Google en google-config.js (ver instrucciones ahí).

const FOLDER = 'application/vnd.google-apps.folder';
let mode = null;          // 'google' cuando está configurado
let gToken = null, gTokenExp = 0, gClient = null;
// readonly: ver tus carpetas para cargar escenas · file: guardar los proyectos (solo toca lo que crea el Studio)
// drive: ver y guardar en las carpetas del proyecto, también las que te compartieron (trabajo en equipo)
const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive';
const TOK_KEY = 'mjv_gtok', EMAIL_KEY = 'mjv_gEmail';

const gcfg = () => window.MJV_GOOGLE || {};
export const googleConfigured = () => !!(gcfg().clientId && /apps\.googleusercontent\.com$/.test(gcfg().clientId));

export async function initDrive() {
    if (googleConfigured()) { mode = 'google'; return true; }
    return null;
}
export const driveReady = () => !!mode;
export const driveMode = () => mode;
export const googleSignedIn = () => !!gToken && Date.now() < gTokenExp;
// La sesión de Google (1 hora) se recuerda en esta pestaña: al recargar no hay que volver a conectar
function saveToken(t, exp) {
    gToken = t; gTokenExp = exp;
    try { sessionStorage.setItem(TOK_KEY, JSON.stringify({ t, exp })); } catch (e) {}
}
(function restoreToken() {
    try {
        const s = JSON.parse(sessionStorage.getItem(TOK_KEY) || 'null');
        if (s?.t && Date.now() < s.exp) { gToken = s.t; gTokenExp = s.exp; }
    } catch (e) {}
})();
export const googleEmail = () => { try { return localStorage.getItem(EMAIL_KEY) || ''; } catch (e) { return ''; } };
export const _expireForTest = () => { gTokenExp = 0; };
export const googleTokenLeft = () => Math.max(0, gTokenExp - Date.now());

function loadGsi() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => res();
        s.onerror = () => rej({ code: 'gsi_failed' });
        document.head.appendChild(s);
    });
}

// Ventana de Google Drive para elegir una carpeta (Google Picker API habilitada en Google Cloud)
function loadGapiPicker() {
    if (window.google?.picker) return Promise.resolve();
    return new Promise((res, rej) => {
        const go = () => window.gapi.load('picker', { callback: res, onerror: () => rej({ code: 'picker_failed' }) });
        if (window.gapi?.load) return go();
        const s = document.createElement('script');
        s.src = 'https://apis.google.com/js/api.js';
        s.async = true;
        s.onload = go;
        s.onerror = () => rej({ code: 'picker_failed' });
        document.head.appendChild(s);
    });
}
export async function pickDriveFolder(title = 'Elegí una carpeta') {
    const r = await openPicker({ title, folders: true });
    return r ? r[0] : null;
}
// Imágenes (varias): parent = carpeta donde arranca la ventana
export async function pickDriveImages(title = 'Elegí las imágenes', parent = 'root') {
    return openPicker({ title, folders: false, parent });
}
async function openPicker({ title, folders, parent = 'root' }) {
    if (mode !== 'google') throw { code: 'picker_failed' };
    if (!googleSignedIn()) await googleSignIn();
    await loadGapiPicker();
    const P = google.picker;
    return new Promise((resolve) => {
        const b = new P.PickerBuilder()
            .setOAuthToken(gToken)
            .setAppId(String(gcfg().clientId).split('-')[0])
            .setLocale('es')
            .setTitle(title)
            .setSize(Math.min(1051, innerWidth - 40), Math.min(650, innerHeight - 60))
            .setCallback((r) => {
                const a = r[P.Response.ACTION];
                if (a === P.Action.PICKED) {
                    const docs = (r[P.Response.DOCUMENTS] || []).map(f => ({ id: f[P.Document.ID], title: f[P.Document.NAME],
                        mimeType: f[P.Document.MIME_TYPE], parentId: f[P.Document.PARENT_ID] }));
                    resolve(docs.length ? docs : null);
                } else if (a === P.Action.CANCEL) resolve(null);
            });
        if (folders) {
            b.addView(new P.DocsView(P.ViewId.FOLDERS).setParent('root').setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(FOLDER).setLabel('Mi unidad'));
            b.addView(new P.DocsView(P.ViewId.FOLDERS).setOwnedByMe(false).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(FOLDER).setLabel('Compartido conmigo'));
        } else {
            b.addView(new P.DocsView(P.ViewId.DOCS).setParent(parent).setIncludeFolders(true).setMimeTypes('image/jpeg,image/png,image/webp').setLabel('Carpeta del proyecto'));
            b.addView(new P.DocsView(P.ViewId.DOCS).setParent('root').setIncludeFolders(true).setMimeTypes('image/jpeg,image/png,image/webp').setLabel('Mi unidad'));
            b.enableFeature(P.Feature.MULTISELECT_ENABLED);
        }
        if (gcfg().apiKey) b.setDeveloperKey(gcfg().apiKey);
        b.build().setVisible(true);
    });
}

// Ventana de Google para entrar (tiene que llamarse desde un clic)
let signingIn = null;
export function googleSignIn() {
    // si ya hay una ventana de Google abierta, se espera esa (no se abren dos)
    if (!signingIn) signingIn = doSignIn().finally(() => { signingIn = null; });
    return signingIn;
}
async function doSignIn() {
    await loadGsi();
    return new Promise((resolve, reject) => {
        gClient = google.accounts.oauth2.initTokenClient({
            client_id: gcfg().clientId,
            scope: SCOPE,
            callback: async (r) => {
                if (r && r.access_token) {
                    saveToken(r.access_token, Date.now() + ((+r.expires_in || 3600) - 60) * 1000);
                    // se recuerda la cuenta: la próxima vez Google no pregunta cuál
                    if (!googleEmail()) {
                        try {
                            const u = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + gToken } })).json();
                            if (u?.email) localStorage.setItem(EMAIL_KEY, u.email);
                        } catch (e) {}
                    }
                    resolve(true);
                } else reject({ code: 'google_denied', detail: r && r.error });
            },
            error_callback: (e) => reject({ code: e && e.type === 'popup_closed' ? 'google_closed' : 'google_denied' })
        });
        const hint = googleEmail();
        gClient.requestAccessToken(hint ? { prompt: '', login_hint: hint } : { prompt: 'select_account' });
    });
}

async function gfetch(url, asBlob) {
    if (!googleSignedIn()) throw { code: 'google_signin' };
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + gToken } });
    if (r.status === 401) { gToken = null; gTokenExp = 0; throw { code: 'google_signin' }; }
    if (r.status === 403 || r.status === 404) throw { code: 'google_forbidden' };
    if (!r.ok) throw { code: 'server_unavailable' };
    return asBlob ? r.blob() : r.json();
}
const GAPI = 'https://www.googleapis.com/drive/v3/files';
const G_FIELDS = 'nextPageToken,files(id,name,mimeType,size,modifiedTime)';
async function gList(query, max = 1000) {
    const out = [];
    let pageToken = '';
    for (let i = 0; i < 20 && out.length < max; i++) {
        const u = `${GAPI}?q=${encodeURIComponent(query)}&fields=${encodeURIComponent(G_FIELDS)}&pageSize=1000` +
                  `&supportsAllDrives=true&includeItemsFromAllDrives=true&orderBy=modifiedTime desc${pageToken ? '&pageToken=' + pageToken : ''}`;
        const p = await gfetch(u);
        (p.files || []).forEach(f => out.push({ id: f.id, title: f.name, mimeType: f.mimeType, fileSize: f.size, modifiedTime: f.modifiedTime }));
        pageToken = p.nextPageToken;
        if (!pageToken) break;
    }
    return out;
}

export function driveErrorText(e) {
    const c = e && e.code;
    if (c === 'google_signin') return 'Entrá con tu cuenta de Google para ver tu Drive.';
    if (c === 'google_closed') return 'Se cerró la ventana de Google antes de terminar.';
    if (c === 'google_denied') return 'Google no dio acceso. Revisá que tu cuenta esté en "Usuarios de prueba" del proyecto de Google.';
    if (c === 'google_forbidden') return 'Tu cuenta de Google no tiene acceso a ese archivo de Drive.';
    if (c === 'gsi_failed') return 'No se pudo abrir el inicio de sesión de Google (revisá la conexión o un bloqueador).';
    if (c === 'server_unavailable') return 'Google Drive no responde ahora. Probá en unos segundos.';
    if (c === 'drive_conflict') return 'Este proyecto se guardó en Drive desde otro lado. Abrilo de nuevo desde Drive o guardalo igual.';
    if (c === 'picker_failed') return 'No se pudo abrir la ventana de Google Drive.';
    if (c === 'not_linked') return 'Este proyecto todavía no está vinculado a una carpeta de Drive.';
    if (c === 'not_found') return 'No se encontró el archivo en Drive.';
    return 'No se pudo leer Google Drive.';
}

const q = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");


// ==========================================
// GUARDAR PROYECTOS EN DRIVE (solo en tu web, con la cuenta de Google)
// ==========================================
// <carpeta que elegís> / "<Proyecto> - 360studio" /
//      proyecto.mjv360.json   (configuración del recorrido)
//      Renders/               (lo que subís vos: imágenes 360° o carpetas con 6 caras)
//      Planos/                (los planos)
//      _studio/               (lo que genera el Studio para el visor: caras convertidas, planos guardados)
// meta (projectData.drive) = { folderId, folderName, rendersId, planosId, dataId, jsonId, modified,
//                              assets: { ruta: fileId }, sources: { clave: {...} } }
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const uploaded = new Map();    // ruta -> blob ya subido en esta sesión

async function greq(url, { method = 'GET', headers = {}, body = null, as = 'json' } = {}) {
    if (!googleSignedIn()) throw { code: 'google_signin' };
    const r = await fetch(url, { method, body, headers: { Authorization: 'Bearer ' + gToken, ...headers } });
    if (r.status === 401) { gToken = null; gTokenExp = 0; throw { code: 'google_signin' }; }
    if (r.status === 404) throw { code: 'not_found' };
    if (r.status === 403) { let m = ''; try { m = (await r.json())?.error?.message || ''; } catch (e) {} throw { code: 'google_forbidden', detail: m }; }
    if (!r.ok) { let m = ''; try { m = (await r.json())?.error?.message || ''; } catch (e) {} throw { code: 'server_unavailable', detail: `${r.status} ${m}` }; }
    if (as === 'none' || r.status === 204) return null;
    return as === 'blob' ? r.blob() : r.json();
}
async function gUpload({ id, name, parents, appProperties, blob, mime }) {
    const meta = id ? {} : { name, parents, appProperties, mimeType: mime };
    if (id && appProperties) meta.appProperties = appProperties;
    const b = 'mjv' + Math.random().toString(36).slice(2);
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, blob, `\r\n--${b}--`]);
    return greq(`${UP}${id ? '/' + encodeURIComponent(id) : ''}?uploadType=multipart&fields=id,modifiedTime`, {
        method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body
    });
}
async function gFolder(name, parents, appProperties) {
    return greq(`${GAPI}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parents, appProperties, mimeType: FOLDER }) });
}
const byProp = (k, v) => gList(`appProperties has { key='${k}' and value='${q(v)}' } and trashed = false`, 200);
const mimeOf = p => /\.png$/i.test(p) ? 'image/png' : /\.webp$/i.test(p) ? 'image/webp' : 'image/jpeg';

export const canSaveToDrive = () => mode === 'google';

const IMG_RE = /\.(jpe?g|png|webp)$/i;
const isImg = f => /^image\/(jpeg|png|webp)$/.test(f.mimeType || '') || IMG_RE.test(f.title || '');
const SUBS = [['rendersId', 'Renders', 'renders'], ['planosId', 'Planos', 'planos'], ['dataId', '_studio', 'data']];

// Crea "<nombre> - 360studio" con Renders, Planos y _studio adentro
export async function createProjectFolder(parentId, name) {
    const title = `${String(name || 'Proyecto').trim()} - 360studio`;
    const main = await gFolder(title, [parentId], { mjv360: 'project' });
    const meta = { folderId: main.id, folderName: title, assets: {}, sources: {}, tidy: 1 };
    await ensureProjectStructure(meta);
    return meta;
}
// Se asegura de que existan Renders, Planos y _studio (los reconoce aunque los hayas creado vos)
export async function ensureProjectStructure(meta) {
    if (meta.rendersId && meta.planosId && meta.dataId) return meta;
    const kids = await gList(`'${q(meta.folderId)}' in parents and mimeType = '${FOLDER}' and trashed = false`, 200);
    for (const [key, name, prop] of SUBS) {
        if (meta[key]) continue;
        const found = kids.find(k => k.title.trim().toLowerCase() === name.toLowerCase());
        meta[key] = found ? found.id : (await gFolder(name, [meta.folderId], { mjv360: prop })).id;
    }
    meta.sources = meta.sources || {};
    return meta;
}
// Ordena un proyecto guardado con versiones anteriores (una sola vez):
//  · la carpeta que creó el Studio pasa a llamarse "<nombre> - 360studio"
//  · las imágenes sueltas que guardaba el Studio pasan a _studio
export async function tidyProject(meta) {
    if (meta.tidy >= 1 || !meta.folderId) return false;
    await ensureProjectStructure(meta);
    const f = await greq(`${GAPI}/${encodeURIComponent(meta.folderId)}?fields=name,appProperties`);
    if (f.appProperties?.mjv360 === 'project' && !/-\s*360\s*studio\s*$/i.test(f.name || '')) {
        const name = `${String(f.name).trim()} - 360studio`;
        await greq(`${GAPI}/${encodeURIComponent(meta.folderId)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
        meta.folderName = name;
    } else meta.folderName = meta.folderName || f.name;
    const loose = await gList(`'${q(meta.folderId)}' in parents and appProperties has { key='mjv360' and value='asset' } and trashed = false`, 2000);
    let i = 0;
    const worker = async () => {
        while (i < loose.length) {
            const it = loose[i++];
            await greq(`${GAPI}/${encodeURIComponent(it.id)}?addParents=${encodeURIComponent(meta.dataId)}&removeParents=${encodeURIComponent(meta.folderId)}&fields=id`,
                { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    meta.tidy = 1;
    return true;
}

// ¿La carpeta está dentro de Mi unidad? (lo de Mi unidad baja solo a la PC con Drive para escritorio;
// las carpetas respaldadas desde una compu no)
let rootId = null;
export async function inMyDrive(folderId) {
    if (!rootId) rootId = (await greq(`${GAPI}/root?fields=id`)).id;
    let id = folderId;
    for (let i = 0; i < 25 && id; i++) {
        if (id === rootId) return true;
        const f = await greq(`${GAPI}/${encodeURIComponent(id)}?fields=parents`);
        id = f.parents?.[0];
    }
    return false;
}
// Mi unidad › "Proyectos 360" (la crea si no está)
export async function proyectos360() {
    const found = await gList(`'root' in parents and name = 'Proyectos 360' and mimeType = '${FOLDER}' and trashed = false`, 5);
    if (found[0]) return { id: found[0].id, title: 'Proyectos 360' };
    const f = await gFolder('Proyectos 360', ['root'], { mjv360: 'home' });
    return { id: f.id, title: 'Proyectos 360' };
}

// Mueve a Renders/_descartados los archivos de un render (el Studio no los mira ahí)
export async function discardSource(meta, src, key) {
    if (!meta.rendersId || !src?.ids) return;
    let bin = (await gList(`'${q(meta.rendersId)}' in parents and name = '_descartados' and mimeType = '${FOLDER}' and trashed = false`, 1))[0];
    if (!bin) bin = { id: (await gFolder('_descartados', [meta.rendersId])).id };
    const ids = String(src.ids).split(',').filter(Boolean);
    const move = async (id) => {
        const f = await greq(`${GAPI}/${encodeURIComponent(id)}?fields=parents`);
        const old = (f.parents || []).join(',');
        await greq(`${GAPI}/${encodeURIComponent(id)}?addParents=${encodeURIComponent(bin.id)}${old ? '&removeParents=' + encodeURIComponent(old) : ''}&fields=id`,
            { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    };
    if (key.endsWith('/') && ids[0]) {
        // carpeta con las 6 caras: se mueve la carpeta entera
        const f = await greq(`${GAPI}/${encodeURIComponent(ids[0])}?fields=parents`);
        if (f.parents?.[0] && f.parents[0] !== meta.rendersId) await move(f.parents[0]);
        else for (const id of ids) await move(id);
    } else for (const id of ids) await move(id);
}

// ---------- Quién está trabajando en el proyecto (archivo _studio/presencia.json) ----------
export async function readPresence(meta) {
    if (!meta.dataId) await ensureProjectStructure(meta);
    if (!meta.presenceId) {
        const f = (await gList(`'${q(meta.dataId)}' in parents and name = 'presencia.json' and trashed = false`, 1))[0];
        if (!f) return {};
        meta.presenceId = f.id;
    }
    try { return await greq(`${GAPI}/${encodeURIComponent(meta.presenceId)}?alt=media&supportsAllDrives=true`) || {}; }
    catch (e) { if (e.code === 'not_found') { delete meta.presenceId; return {}; } throw e; }
}
export async function writePresence(meta, map) {
    const blob = new Blob([JSON.stringify(map)], { type: 'application/json' });
    if (meta.presenceId) {
        try { await gUpload({ id: meta.presenceId, blob, mime: 'application/json' }); return; }
        catch (e) { if (e.code !== 'not_found') throw e; }
    }
    meta.presenceId = (await gUpload({ name: 'presencia.json', parents: [meta.dataId], appProperties: { mjv360: 'presence' }, blob, mime: 'application/json' })).id;
}

// Mira una carpeta elegida: si tiene un proyecto del Studio devuelve su JSON
export async function inspectFolder(folderId) {
    const kids = await gList(`'${q(folderId)}' in parents and trashed = false`, 500);
    const json = kids.find(k => k.title === 'proyecto.mjv360.json');
    return { jsonId: json?.id || null, isEmpty: !kids.length };
}

// Lo que hay hoy en Renders y Planos, agrupado en "unidades":
//  R/<archivo>          imagen 360° suelta
//  R/<carpeta>/         carpeta con las 6 caras (una escena)
//  R/<carpeta>/<arch>   imagen 360° dentro de una subcarpeta
//  P/<archivo>          plano
export async function scanSources(meta) {
    const units = {};
    const add = (key, kind, files, name) => {
        units[key] = { key, kind, name, files, ids: files.map(f => f.id).sort().join(','),
            mod: files.map(f => f.modifiedTime || '').sort().pop() || '' };
    };
    const faceOf = (fn) => {
        const n = fn.toLowerCase().replace(/\.(jpg|jpeg|png|webp)$/, '');
        if (/right|_r$|_px/.test(n)) return 'right';
        if (/left|_l$|_nx/.test(n)) return 'left';
        if (/up|top|_u$|_py/.test(n)) return 'up';
        if (/down|bottom|_d$|_ny/.test(n)) return 'down';
        if (/front|forward|_f$|_pz/.test(n)) return 'front';
        if (/back|rear|_b$|_nz/.test(n)) return 'back';
        return null;
    };
    const walk = async (id, rel, depth) => {
        const kids = await gList(`'${q(id)}' in parents and trashed = false`, 1000);
        const imgs = kids.filter(isImg), dirs = kids.filter(k => k.mimeType === FOLDER && !/^[._]/.test(k.title));
        if (depth > 0 && new Set(imgs.map(f => faceOf(f.title)).filter(Boolean)).size === 6) {
            // el nombre de la escena es la carpeta (si es "1", "2"… de una versión, la de arriba)
            const segs = rel.split('/');
            const name = [...segs].reverse().find(s => !/^\d+$/.test(s)) || segs.pop();
            add(`R/${rel}/`, 'cubemap', imgs.map(f => ({ ...f, path: `${name}/${f.title}` })), name);
        } else {
            // si hay dos con el mismo nombre gana el más nuevo (ya vienen ordenados por fecha)
            const seen = new Set();
            for (const f of imgs) {
                const key = `R/${rel ? rel + '/' : ''}${f.title}`;
                if (seen.has(key)) continue;
                seen.add(key);
                add(key, 'equirect', [f], f.title);
            }
        }
        if (depth < 3) for (const d of dirs) await walk(d.id, rel ? `${rel}/${d.title}` : d.title, depth + 1);
    };
    if (meta.rendersId) await walk(meta.rendersId, '', 0);
    if (meta.planosId) {
        const seen = new Set();
        for (const f of (await gList(`'${q(meta.planosId)}' in parents and trashed = false`, 500)).filter(isImg)) {
            if (seen.has(f.title)) continue;
            seen.add(f.title);
            add(`P/${f.title}`, 'plano', [f], f.title);
        }
    }
    return units;
}

// Baja archivos de Drive como File (con webkitRelativePath para reconocer las caras)
export async function downloadDriveFiles(list, onProgress = () => {}) {
    const out = new Array(list.length);
    let i = 0, done = 0;
    const worker = async () => {
        while (i < list.length) {
            const k = i++;
            const f = list[k];
            const blob = await greq(`${GAPI}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`, { as: 'blob' });
            const file = new File([blob], f.title, { type: f.mimeType || blob.type || 'image/jpeg', lastModified: Date.parse(f.modifiedTime) || Date.now() });
            if (f.path) Object.defineProperty(file, 'webkitRelativePath', { value: f.path });
            file.driveId = f.id;
            file.driveParent = f.parentId || null;
            out[k] = file;
            onProgress(++done, list.length);
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
}

// Sube un render de la compu a Renders (o a una subcarpeta para las 6 caras)
export async function uploadRender(file, parentId) {
    return gUpload({ name: file.name, parents: [parentId], blob: file, mime: file.type || mimeOf(file.name) });
}
// Copia a Renders una imagen que estaba en otra carpeta de Drive
export async function copyIntoFolder(fileId, parentId, name) {
    return greq(`${GAPI}/${encodeURIComponent(fileId)}/copy?fields=id,modifiedTime&supportsAllDrives=true`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parents: [parentId], name }) });
}
export async function createFolder(name, parentId) { return gFolder(name, [parentId]); }
export async function fileInfo(id) { return greq(`${GAPI}/${encodeURIComponent(id)}?fields=id,modifiedTime,parents`); }

// Sube lo que cambió y el JSON. Si alguien guardó desde otro lado, avisa en vez de pisarlo.
export async function saveToDrive(data, blobs, meta, { force = false, onProgress = () => {} } = {}) {
    if (!meta.folderId) throw { code: 'not_linked' };
    await ensureProjectStructure(meta);
    try { await tidyProject(meta); } catch (e) { console.warn('Drive: no se pudo ordenar la carpeta', e); }
    meta.assets = meta.assets || {};
    if (meta.jsonId && !force) {
        try {
            const cur = await greq(`${GAPI}/${encodeURIComponent(meta.jsonId)}?fields=modifiedTime,trashed`);
            if (cur.trashed) { meta.jsonId = null; }
            else if (meta.modified && cur.modifiedTime !== meta.modified) throw { code: 'drive_conflict' };
        } catch (e) { if (e.code === 'not_found') meta.jsonId = null; else throw e; }
    }
    const paths = Object.keys(blobs);
    // huella de cada imagen (tamaño + muestras) guardada en el proyecto: al recargar no se vuelve a subir lo que ya está
    meta.sig = meta.sig || {};
    const todo = [];
    for (const p of paths) {
        if (!meta.assets[p]) { todo.push(p); continue; }
        if (uploaded.get(p) === blobs[p]) continue;
        const s = await blobSig(blobs[p]);
        if (meta.sig[p] === s) { uploaded.set(p, blobs[p]); continue; }
        todo.push(p);
    }
    let n = 0;
    for (const p of todo) {
        onProgress(`Subiendo a Drive ${++n}/${todo.length}…`);
        let r;
        try { r = await gUpload({ id: meta.assets[p], name: p.replace(/^project\//, '').replace(/\//g, ' · '), parents: [meta.dataId], appProperties: { mjv360: 'asset' }, blob: blobs[p], mime: blobs[p].type || mimeOf(p) }); }
        catch (e) { if (e.code !== 'not_found') throw e; r = await gUpload({ name: p.replace(/^project\//, '').replace(/\//g, ' · '), parents: [meta.dataId], appProperties: { mjv360: 'asset' }, blob: blobs[p], mime: blobs[p].type || mimeOf(p) }); }
        meta.assets[p] = r.id;
        meta.sig[p] = await blobSig(blobs[p]);
        uploaded.set(p, blobs[p]);
    }
    for (const p of Object.keys(meta.assets)) {
        if (blobs[p]) continue;
        greq(`${GAPI}/${encodeURIComponent(meta.assets[p])}`, { method: 'DELETE', as: 'none' }).catch(() => {});
        delete meta.assets[p];
        delete meta.sig[p];
    }
    onProgress('Guardando en Drive…');
    const json = new Blob([JSON.stringify({ ...data, drive: { ...meta } })], { type: 'application/json' });
    const r = await gUpload({ id: meta.jsonId, name: 'proyecto.mjv360.json', parents: [meta.folderId],
        appProperties: { mjv360: 'json', proyecto: String(data.name || 'Proyecto').slice(0, 100), escenas: String(data.scenes.length) }, blob: json, mime: 'application/json' });
    meta.jsonId = r.id;
    meta.modified = r.modifiedTime;
    return meta;
}

async function blobSig(b) {
    const n = 65536;
    const parts = b.size <= n * 2 ? [b] : [b.slice(0, n), b.slice(b.size - n)];
    const buf = await new Blob(parts).arrayBuffer();
    const h = await crypto.subtle.digest('SHA-1', buf);
    return b.size + ':' + Array.from(new Uint8Array(h)).slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('');
}

// Mueve la carpeta del proyecto a otra carpeta de Drive
export async function moveDriveFolder(folderId, newParent) {
    const f = await greq(`${GAPI}/${encodeURIComponent(folderId)}?fields=parents,trashed`);
    if (f.trashed) throw { code: 'not_found' };
    const old = (f.parents || []).filter(p => p !== newParent).join(',');
    await greq(`${GAPI}/${encodeURIComponent(folderId)}?addParents=${encodeURIComponent(newParent)}${old ? '&removeParents=' + encodeURIComponent(old) : ''}&fields=id`,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
}

export async function listDriveProjects() {
    const q2 = encodeURIComponent(`appProperties has { key='mjv360' and value='json' } and trashed = false`);
    const r = await greq(`${GAPI}?q=${q2}&pageSize=200&orderBy=modifiedTime desc&fields=${encodeURIComponent('files(id,modifiedTime,appProperties,lastModifyingUser(displayName))')}`);
    return (r.files || []).map(f => ({ id: f.id, modifiedTime: f.modifiedTime, name: f.appProperties?.proyecto || 'Proyecto',
        scenes: +f.appProperties?.escenas || 0, by: f.lastModifyingUser?.displayName || '' }));
}
export async function driveProjectInfo(id) {
    return greq(`${GAPI}/${encodeURIComponent(id)}?fields=id,modifiedTime,appProperties,lastModifyingUser(displayName)`);
}
export async function openFromDrive(jsonId, onProgress = () => {}) {
    onProgress('Bajando el proyecto de Drive…');
    const data = await greq(`${GAPI}/${encodeURIComponent(jsonId)}?alt=media`);
    const info = await greq(`${GAPI}/${encodeURIComponent(jsonId)}?fields=modifiedTime`);
    const meta = data.drive || {};
    meta.jsonId = jsonId;
    meta.modified = info.modifiedTime;
    data.drive = meta;
    const list = Object.entries(meta.assets || {});
    const blobs = {};
    let i = 0, done = 0;
    const worker = async () => {
        while (i < list.length) {
            const [p, id] = list[i++];
            try { blobs[p] = await greq(`${GAPI}/${encodeURIComponent(id)}?alt=media`, { as: 'blob' }); uploaded.set(p, blobs[p]); }
            catch (e) { if (e.code !== 'not_found') throw e; }
            onProgress(`Bajando imágenes ${++done}/${list.length}…`);
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { data, blobs };
}
