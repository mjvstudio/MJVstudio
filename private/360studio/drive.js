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
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';

const gcfg = () => window.MJV_GOOGLE || {};
export const googleConfigured = () => !!(gcfg().clientId && /apps\.googleusercontent\.com$/.test(gcfg().clientId));

export async function initDrive() {
    if (googleConfigured()) { mode = 'google'; return true; }
    return null;
}
export const driveReady = () => !!mode;
export const driveMode = () => mode;
export const googleSignedIn = () => !!gToken && Date.now() < gTokenExp;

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
    if (mode !== 'google') throw { code: 'picker_failed' };
    if (!googleSignedIn()) await googleSignIn();
    await loadGapiPicker();
    const P = google.picker;
    return new Promise((resolve) => {
        const mine = new P.DocsView(P.ViewId.FOLDERS).setParent('root').setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(FOLDER).setLabel('Mi unidad');
        const shared = new P.DocsView(P.ViewId.FOLDERS).setOwnedByMe(false).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(FOLDER).setLabel('Compartido conmigo');
        const b = new P.PickerBuilder()
            .addView(mine).addView(shared)
            .setOAuthToken(gToken)
            .setAppId(String(gcfg().clientId).split('-')[0])
            .setLocale('es')
            .setTitle(title)
            .setSize(Math.min(1051, innerWidth - 40), Math.min(650, innerHeight - 60))
            .setCallback((r) => {
                const a = r[P.Response.ACTION];
                if (a === P.Action.PICKED) {
                    const f = r[P.Response.DOCUMENTS]?.[0];
                    resolve(f ? { id: f[P.Document.ID], title: f[P.Document.NAME] } : null);
                } else if (a === P.Action.CANCEL) resolve(null);
            });
        if (gcfg().apiKey) b.setDeveloperKey(gcfg().apiKey);
        b.build().setVisible(true);
    });
}

// Ventana de Google para entrar (tiene que llamarse desde un clic)
export async function googleSignIn() {
    await loadGsi();
    return new Promise((resolve, reject) => {
        gClient = google.accounts.oauth2.initTokenClient({
            client_id: gcfg().clientId,
            scope: SCOPE,
            callback: (r) => {
                if (r && r.access_token) {
                    gToken = r.access_token;
                    gTokenExp = Date.now() + ((+r.expires_in || 3600) - 60) * 1000;
                    resolve(true);
                } else reject({ code: 'google_denied', detail: r && r.error });
            },
            error_callback: (e) => reject({ code: e && e.type === 'popup_closed' ? 'google_closed' : 'google_denied' })
        });
        gClient.requestAccessToken({ prompt: googleSignedIn() ? '' : 'select_account' });
    });
}

async function gfetch(url, asBlob) {
    if (!googleSignedIn()) throw { code: 'google_signin' };
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + gToken } });
    if (r.status === 401) { gToken = null; throw { code: 'google_signin' }; }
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
    if (c === 'no_images') return 'Esa carpeta no tiene imágenes.';
    if (c === 'not_found') return 'No se encontró el archivo en Drive.';
    return 'No se pudo leer Google Drive.';
}

const q = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");


// ==========================================
// CARGAR ESCENAS DESDE UNA CARPETA DE DRIVE
// ==========================================
// Devuelve File[] con webkitRelativePath "<Carpeta>/<sub>/<archivo>", igual que al elegir
// la carpeta en la compu, así se usa el mismo proceso de importación.
const isImg = f => /^image\/(jpeg|png|webp)$/.test(f.mimeType || '') || /\.(jpe?g|png|webp)$/i.test(f.title || '');
export async function loadDriveFolderImages(folder, onProgress = () => {}) {
    onProgress(0, 'Leyendo la carpeta en Drive…');
    const picks = [];
    const walk = async (id, path, depth) => {
        const items = await gList(`'${q(id)}' in parents and trashed = false`);
        for (const f of items) {
            if (f.mimeType === FOLDER) { if (depth < 4 && !/^[._]/.test(f.title)) await walk(f.id, `${path}/${f.title}`, depth + 1); }
            else if (isImg(f)) picks.push({ f, path: `${path}/${f.title}` });
            if (picks.length >= 400) return;
        }
    };
    await walk(folder.id, folder.title || 'Drive', 0);
    if (!picks.length) throw { code: 'no_images' };
    const files = new Array(picks.length);
    let i = 0, done = 0;
    const worker = async () => {
        while (i < picks.length) {
            const k = i++;
            const { f, path } = picks[k];
            const blob = await greq(`${GAPI}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`, { as: 'blob' });
            const file = new File([blob], f.title, { type: f.mimeType || blob.type || '', lastModified: Date.parse(f.modifiedTime) || Date.now() });
            Object.defineProperty(file, 'webkitRelativePath', { value: path });
            files[k] = file;
            onProgress(++done / picks.length, `Bajando de Drive ${done}/${picks.length}…`);
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return files;
}

// ==========================================
// GUARDAR PROYECTOS EN DRIVE (solo en tu web, con la cuenta de Google)
// ==========================================
// <carpeta que elegís> / <Proyecto> / proyecto.mjv360.json + imágenes
// meta (projectData.drive) = { parentId, parentName, folderId, jsonId, modified, assets: { ruta: fileId } }
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
const uploaded = new Map();    // ruta -> blob ya subido en esta sesión

async function greq(url, { method = 'GET', headers = {}, body = null, as = 'json' } = {}) {
    if (!googleSignedIn()) throw { code: 'google_signin' };
    const r = await fetch(url, { method, body, headers: { Authorization: 'Bearer ' + gToken, ...headers } });
    if (r.status === 401) { gToken = null; throw { code: 'google_signin' }; }
    if (r.status === 404) throw { code: 'not_found' };
    if (r.status === 403) throw { code: 'google_forbidden' };
    if (!r.ok) throw { code: 'server_unavailable' };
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

// Sube lo que cambió y el JSON. Si alguien guardó desde otro lado, avisa en vez de pisarlo.
export async function saveToDrive(data, blobs, meta, { force = false, onProgress = () => {} } = {}) {
    if (!meta.folderId) {
        const parent = meta.parentId ||
            ((await byProp('mjv360', 'root'))[0] || await gFolder('MJV 360 Studio - Proyectos guardados', undefined, { mjv360: 'root' })).id;
        meta.folderId = (await gFolder(data.name || 'Proyecto', [parent], { mjv360: 'project' })).id;
        meta.assets = {};
    }
    meta.assets = meta.assets || {};
    if (meta.jsonId && !force) {
        try {
            const cur = await greq(`${GAPI}/${encodeURIComponent(meta.jsonId)}?fields=modifiedTime,trashed`);
            if (cur.trashed) { meta.jsonId = null; }
            else if (meta.modified && cur.modifiedTime !== meta.modified) throw { code: 'drive_conflict' };
        } catch (e) { if (e.code === 'not_found') meta.jsonId = null; else throw e; }
    }
    const paths = Object.keys(blobs);
    const todo = paths.filter(p => !meta.assets[p] || uploaded.get(p) !== blobs[p]);
    let n = 0;
    for (const p of todo) {
        onProgress(`Subiendo a Drive ${++n}/${todo.length}…`);
        let r;
        try { r = await gUpload({ id: meta.assets[p], name: p.replace(/^project\//, '').replace(/\//g, ' · '), parents: [meta.folderId], appProperties: { mjv360: 'asset' }, blob: blobs[p], mime: blobs[p].type || mimeOf(p) }); }
        catch (e) { if (e.code !== 'not_found') throw e; r = await gUpload({ name: p.replace(/^project\//, '').replace(/\//g, ' · '), parents: [meta.folderId], appProperties: { mjv360: 'asset' }, blob: blobs[p], mime: blobs[p].type || mimeOf(p) }); }
        meta.assets[p] = r.id;
        uploaded.set(p, blobs[p]);
    }
    for (const p of Object.keys(meta.assets)) {
        if (blobs[p]) continue;
        greq(`${GAPI}/${encodeURIComponent(meta.assets[p])}`, { method: 'DELETE', as: 'none' }).catch(() => {});
        delete meta.assets[p];
    }
    onProgress('Guardando en Drive…');
    const json = new Blob([JSON.stringify({ ...data, drive: { ...meta } })], { type: 'application/json' });
    const r = await gUpload({ id: meta.jsonId, name: 'proyecto.mjv360.json', parents: [meta.folderId],
        appProperties: { mjv360: 'json', proyecto: String(data.name || 'Proyecto').slice(0, 100), escenas: String(data.scenes.length) }, blob: json, mime: 'application/json' });
    meta.jsonId = r.id;
    meta.modified = r.modifiedTime;
    return meta;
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
