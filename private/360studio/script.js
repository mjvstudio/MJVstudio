// ==========================================
// SCRIPT PRINCIPAL - VISOR 360 CON ESFERA ALÁMBRICA
// ==========================================
import * as THREE from 'three';
import { 
    renderHotspots, 
    createTempLinkHotspot, 
    onAddInfoClick,
    initHotspotEditor,
    updateHotspotPositions,
    updateDirectrices
} from './hotspot-editor.js';

import {
    initBlueprint,
    preloadBlueprintImage,
    updateBlueprintFromScene,
    updateBlueprintRotation,
    setBlueprintProjectData,
    isSceneAligned
} from './blueprint.js';

import * as Cloud from './cloud.js';
import * as Drive from './drive.js';
import * as Local from './local.js';
import { alignPlans } from './plan-align.js';

// ==========================================
// BLOQUE 1: CONFIGURACIÓN DE LA ESFERA ALÁMBRICA
// ==========================================
const WF = {
    radius:       1.0,
    colorNormal:  0xffffff,
    colorEquator: 0x44ccff,
    opacityNormal:  0.30,
    opacityEquator: 0.75,
    meridianStep: 30,
    parallelLats: [-60, -30, 0, 30, 60],
    position:     { x: 0, y: 0, z: 0 }
};

// ==========================================
// BLOQUE 2: VARIABLES GLOBALES
// ==========================================
let scene, camera, renderer;
let currentSceneIndex = 0;
let projectData = null;
const PLANTA_URL = 'project/planta.png';

let cameraYaw = 0;
let cameraPitch = 0;
let isMouseDown = false;
let lastMouseX = 0, lastMouseY = 0;
let cameraDragEnabled = true;

let wireframeGroup = null;
let wireframeVisible = false;
let wireframeLabelsEl = null;
let wireframeTooltipEl = null;
let wireframeMouseHandler = null;

let blueprintContainer = null;
let blueprintToggle = null;
let blueprintConfigToggle = null;
let blueprintControls = null;
let blueprintEyeBtn = null;
let blueprintAreaBtn = null;

// Mapa en memoria de blobs de imágenes (debe declararse antes de loadScene)
const sceneImageBlobs = {};
const blobUrlCache = new Map();   // blob -> objectURL (evita crear URLs nuevas en cada carga)

// Proyecto en la nube actualmente abierto
let currentProjectId = null;
let readOnly = false;

// ==========================================
// RESOLUCIÓN DE RUTAS DE IMAGEN (memoria → nube → servidor)
// ==========================================
function blobURL(blob) {
    let u = blobUrlCache.get(blob);
    if (!u) { u = URL.createObjectURL(blob); blobUrlCache.set(blob, u); }
    return u;
}
function clearBlobs() {
    for (const key of Object.keys(sceneImageBlobs)) delete sceneImageBlobs[key];
    blobUrlCache.forEach(u => URL.revokeObjectURL(u));
    blobUrlCache.clear();
}
function hasImage(path) {
    return !!(sceneImageBlobs[path] || (projectData && projectData.assetMap && projectData.assetMap[path]));
}
// En el visor para clientes los archivos del recorrido están en recorridos/<nombre>/
const SERVER_BASE = window.PROJECT_BASE || '';
export function resolveUrl(path) {
    if (sceneImageBlobs[path]) return blobURL(sceneImageBlobs[path]);
    const id = projectData && projectData.assetMap && projectData.assetMap[path];
    if (id) return Cloud.assetUrl(id);
    return SERVER_BASE + path;
}
window.resolveUrl = resolveUrl;

// Guarda una imagen del proyecto: la muestra al instante desde memoria y,
// si estamos online, la sube a la nube y anota su id en projectData.assetMap.
async function storeImage(path, blob, { keepPng = false } = {}) {
    if (!Cloud.isCloud()) { sceneImageBlobs[path] = blob; return path; }
    const r = await Cloud.uploadImage(blob, { keepPng });
    let finalPath = path;
    if (!keepPng && r.type === 'image/jpeg') finalPath = path.replace(/\.(png|jpeg|webp|jpg)$/i, '.jpg');
    if (!projectData.assetMap) projectData.assetMap = {};
    projectData.assetMap[finalPath] = r.id;
    sceneImageBlobs[finalPath] = blob;
    return finalPath;
}
// Borra referencias anteriores de las caras de una escena (al reemplazarla)
function forgetScenePaths(base) {
    for (const key of Object.keys(sceneImageBlobs)) if (key.startsWith(base)) delete sceneImageBlobs[key];
    if (projectData.assetMap) for (const key of Object.keys(projectData.assetMap)) if (key.startsWith(base)) delete projectData.assetMap[key];
}

// localStorage puede no estar disponible (ventana privada, vista previa): nunca romper por eso
const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
};

// Diálogo dentro de la página (en el link online el navegador bloquea prompt()/confirm())
function uiAsk({ title, text = '', input = null, okLabel = 'Aceptar', cancelLabel = null, danger = false }) {
    return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'pm-modal open ui-ask';
        wrap.innerHTML = `<div class="pm-modal-box" style="max-width:380px">
            <div class="pm-modal-header"><span></span><div class="pm-modal-close">&times;</div></div>
            <div class="pm-modal-body">
                <p class="pm-hint ui-ask-text" style="margin:0 0 12px"></p>
                ${input !== null ? '<input type="text" id="uiAskInput" class="pm-input" style="width:100%;box-sizing:border-box">' : ''}
                <div class="pm-actions">
                    <div class="pm-btn pm-btn--primary ui-ok"></div>
                    <div class="pm-btn pm-btn--secondary ui-cancel">Cancelar</div>
                </div>
            </div></div>`;
        wrap.querySelector('.pm-modal-header span').textContent = title;
        wrap.querySelector('.ui-ask-text').textContent = text;
        const ok = wrap.querySelector('.ui-ok');
        ok.textContent = okLabel;
        if (danger) ok.style.background = 'linear-gradient(135deg,#b00000,#700000)';
        const inp = wrap.querySelector('#uiAskInput');
        if (inp) inp.value = input;
        if (cancelLabel) wrap.querySelector('.ui-cancel').textContent = cancelLabel;
        const close = (v) => { wrap.remove(); window.enableCameraDrag?.(); resolve(v); };
        ok.addEventListener('click', () => close(inp ? inp.value : true));
        // con un segundo botón propio, la ✕ cierra sin elegir y el segundo botón devuelve 'alt'
        wrap.querySelector('.ui-cancel').addEventListener('click', () => close(inp ? null : cancelLabel ? 'alt' : false));
        wrap.querySelector('.pm-modal-close').addEventListener('click', () => close(inp ? null : false));
        wrap.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') ok.click();
            if (e.key === 'Escape') close(inp ? null : false);
        });
        document.body.appendChild(wrap);
        window.disableCameraDrag?.();
        setTimeout(() => (inp || ok).focus?.(), 50);
        if (inp) setTimeout(() => inp.select(), 60);
    });
}

function escapeHTML(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
window.escapeHTML = escapeHTML;

// ==========================================
// BLOQUE 3: REFERENCIAS DOM
// ==========================================
const infoDiv = document.getElementById('info');
const projectNameEl = document.getElementById('projectName');
const sceneNameDisplay = document.getElementById('sceneNameDisplay');
const sceneListEl = document.getElementById('sceneList');
const sceneListUl = document.querySelector('#sceneList .scenes');
const sceneListToggle = document.getElementById('sceneListToggle');
const fullscreenToggle = document.getElementById('fullscreenToggle');
const saveChangesBtn = document.getElementById('saveChangesBtn');
const infoGeneralBtn = document.getElementById('infoGeneralBtn');
const addLinkBtn = document.getElementById('addLinkBtn');
const addInfoBtn = document.getElementById('addInfoBtn');
const wireframeToggle = document.getElementById('wireframeToggle');
const infoTextContainer = document.getElementById('infoTextContainer');
const infoTextContent = document.getElementById('infoTextContent');
const infoModal = document.getElementById('infoModal');
const infoModalBody = document.querySelector('.info-modal-body');
const infoModalClose = document.querySelector('.info-modal-close');

// ==========================================
// BLOQUE 4: FUNCIONES AUXILIARES
// ==========================================
export function showMessage(msg, duration = 2000) {
    if (!infoDiv) return;
    if (!msg) { infoDiv.style.display = 'none'; return; }
    infoDiv.textContent = msg;
    infoDiv.style.display = 'block';
    clearTimeout(infoDiv._timer);
    // duration 0 = mensaje persistente hasta el próximo showMessage
    if (duration > 0) {
        infoDiv._timer = setTimeout(() => {
            if (infoDiv.textContent === msg) infoDiv.style.display = 'none';
        }, duration);
    }
}

function saveToLocalStorage() {
    if (!projectData || readOnly) return;
    recordHistory();
    if (projectData.drive?.autosync) driveDirty = true;
    lastLocalEdit = Date.now();
    if (Cloud.isCloud()) {
        Cloud.scheduleProjectSave(currentProjectId, projectData);
        return;
    }
    dirtySinceExport = true;
    if (window.STUDIO_WEB) { scheduleLocalSave(); return; }
    if (!store.set('mjv_projectData', JSON.stringify(projectData))) {
        showMessage('No se pudo guardar en el navegador (espacio lleno)', 3000);
    }
}

// ==========================================
// GUARDADO AUTOMÁTICO EN ESTE NAVEGADOR (versión web)
// ==========================================
let localPid = null;          // proyecto guardado que está abierto (null = todavía sin guardar)
let localPaused = false;      // mientras se abre otro proyecto
let localPending = false;     // hay cambios sin guardar
let localStale = false;       // el mismo proyecto se cambió en otra pestaña
let localTimer = null;
let localChain = Promise.resolve();
let localChannel = null;
const localOn = () => !!window.STUDIO_WEB && !Cloud.isCloud() && Local.isReady();

function setLocalStatus(state, text) {
    const el = document.getElementById('saveStatus');
    if (el) { el.dataset.state = state; el.textContent = text; }
}

function scheduleLocalSave() {
    if (!localOn() || localPaused || localStale) return;
    if (!localPid && !projectData.scenes.length && !projectData.levels?.length) return;   // proyecto vacío
    localPending = true;
    setLocalStatus('pending', 'Guardando…');
    clearTimeout(localTimer);
    localTimer = setTimeout(flushLocalSave, 500);
}

function flushLocalSave() {
    clearTimeout(localTimer);
    if (!localPending || !localOn() || localStale) return localChain;
    localPending = false;
    if (!localPid) localPid = Local.newId();
    const pid = localPid, data = JSON.parse(JSON.stringify(projectData));
    const blobs = projectBlobs(data);
    localChain = localChain.then(async () => {
        try {
            await Local.save(pid, data, blobs);
            store.set('mjv_lastLocalProject', pid);
            localChannel?.postMessage({ pid });
            if (pid === localPid && !localPending) setLocalStatus('saved', 'Guardado en este navegador ✓');
            scheduleDriveSync();
        } catch (e) {
            console.error(e);
            if (pid === localPid) localPending = true;
            setLocalStatus('error', 'No se pudo guardar: exportá el ZIP');
        }
    });
    return localChain;
}

async function openLocalProject(pid) {
    await flushLocalSave();
    if (localPending) { showMessage('El proyecto actual no se pudo guardar: exportá el ZIP antes de abrir otro', 5000); return false; }
    localPaused = true;
    try {
        const rec = await Local.load(pid);
        if (!rec) return false;
        clearBlobs();
        Object.assign(sceneImageBlobs, rec.blobs);
        localPid = pid;
        localStale = false;
        store.set('mjv_lastLocalProject', pid);
        applyProject(rec.data, 0);
        dirtySinceExport = false;
        setLocalStatus('saved', 'Guardado en este navegador ✓');
        return true;
    } catch (e) {
        console.error(e);
        showMessage('No se pudo abrir el proyecto guardado', 4000);
        return false;
    } finally { localPaused = false; }
}

// Deja el Studio con un proyecto vacío (el anterior sigue guardado en la lista)
function startEmptyLocalProject(name) {
    localPid = null;
    localPending = false;
    localStale = false;
    clearTimeout(localTimer);
    clearBlobs();
    applyProject({ ...JSON.parse(JSON.stringify(window.ORIGINAL_APP_DATA)), name }, 0);
    setLocalStatus('', '');
}

async function initLocalSave() {
    if (!window.STUDIO_WEB || Cloud.isCloud() || !await Local.initLocal()) return;
    document.body.classList.add('local');
    navigator.storage?.persist?.().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushLocalSave(); });
    try {
        localChannel = new BroadcastChannel('mjv360studio');
        localChannel.onmessage = (e) => {
            if (e.data?.pid !== localPid) return;
            localStale = true;
            localPending = false;
            clearTimeout(localTimer);
            setLocalStatus('error', 'Abierto en otra pestaña: recargá para seguir acá');
        };
    } catch (e) {}
}

// ==========================================
// DESHACER / REHACER (Ctrl+Z · Ctrl+Y)
// ==========================================
// Cada cambio guarda cómo estaba el proyecto antes. Los cambios seguidos (arrastrar, deslizar)
// se agrupan en un solo paso.
let undoStack = [], redoStack = [], histBase = null, histOpen = false, histTimer = null, histApplying = false;
function resetHistory() {
    undoStack = []; redoStack = []; histOpen = false; clearTimeout(histTimer);
    histBase = projectData ? JSON.stringify(projectData) : null;
}
function recordHistory() {
    if (histApplying || !histBase) return;
    if (!histOpen) { undoStack.push(histBase); if (undoStack.length > 60) undoStack.shift(); redoStack = []; histOpen = true; }
    clearTimeout(histTimer);
    histTimer = setTimeout(closeHistoryStep, 700);
}
function closeHistoryStep() {
    clearTimeout(histTimer);
    if (!histOpen) return;
    histOpen = false;
    histBase = JSON.stringify(projectData);
}
function applyHistory(fromStack, toStack, label) {
    closeHistoryStep();
    if (!fromStack.length || readOnly || transitioning) { showMessage(`Nada para ${label}`, 1500); return; }
    toStack.push(JSON.stringify(projectData));
    const snap = fromStack.pop();
    const curId = projectData.scenes[currentSceneIndex]?.id;
    const data = JSON.parse(snap);
    data.drive = projectData.drive;   // los datos de Drive no se deshacen
    histApplying = true;
    projectData = normalizeProject(data);
    window.projectData = projectData;
    setBlueprintProjectData(projectData);
    histBase = snap;
    const idx = projectData.scenes.findIndex(s => s.id === curId);
    populateSceneList();
    applyGlobalSettings();
    syncSettingsPanel();
    projectNameEl.textContent = projectData.name || 'Proyecto sin nombre';
    if (idx >= 0) {
        currentSceneIndex = idx;
        updateBlueprintFromScene(projectData.scenes[idx], idx);
        window.renderPlanScenes?.();
        renderHotspots();
        updateHotspotPositions();
        syncYawLimitPanel();
        updateCameraRotation();
    } else { currentSceneIndex = 0; loadScene(0); }
    saveToLocalStorage();
    histApplying = false;
    showMessage(label === 'deshacer' ? 'Deshecho ↶' : 'Rehecho ↷', 1200);
}
window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || readOnly || document.body.classList.contains('presentation')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;   // ahí deshace el texto
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); applyHistory(undoStack, redoStack, 'deshacer'); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); applyHistory(redoStack, undoStack, 'rehacer'); }
});

// Solo las imágenes de escenas y planos que siguen en el proyecto
function projectBlobs(data) {
    const blobs = {};
    const bases = data.scenes.map(s => `project/${s.id}/`);
    const levels = new Set((data.levels || []).map(l => `project/niveles/${l}`));
    for (const [path, blob] of Object.entries(sceneImageBlobs)) {
        if (levels.has(path) || bases.some(b => path.startsWith(b))) blobs[path] = blob;
    }
    return blobs;
}

// ==========================================
// GUARDADO EN GOOGLE DRIVE (además del navegador)
// ==========================================
let driveDirty = false, driveTimer = null, driveBusy = false;
let driveLastError = '';
function setDriveStatus(state, text) {
    const el = document.getElementById('driveStatus');
    if (!el) return;
    const was = el.dataset.state;
    el.dataset.state = state || '';
    el.textContent = text || '';
    el.title = state === 'connect' ? 'Tocá para entrar con Google y seguir guardando en Drive'
        : state === 'error' ? `${driveLastError ? driveLastError + ' · ' : ''}Tocá para reintentar` : '';
    // la sesión de Google dura una hora: se reconecta con tu próximo clic
    if (state === 'connect' && !reconnectFailed) { el.textContent = 'Drive: se reconecta con tu próximo clic'; armDriveReconnect(); }
    if (state === 'saved') reconnectFailed = false;
}
function scheduleDriveSync(delay = 3000) {
    if (!Drive.canSaveToDrive?.() || !projectData?.drive?.autosync || !driveDirty) return;
    clearTimeout(driveTimer);
    driveTimer = setTimeout(() => runDriveSync(), delay);
}
async function runDriveSync(force = false) {
    if (!projectData?.drive?.autosync || rendersOnly) return;
    if (driveBusy) { scheduleDriveSync(2000); return; }
    if (!Drive.googleSignedIn()) { setDriveStatus('connect', 'Drive: tocá para conectar'); return; }
    driveBusy = true;
    const project = projectData, meta = project.drive;
    const data = JSON.parse(JSON.stringify(project));
    delete data.drive;
    driveDirty = false;
    try {
        await Drive.saveToDrive(data, projectBlobs(data), meta, { force, onProgress: t => setDriveStatus('pending', t) });
        if (projectData === project) { localPending = true; scheduleLocalSave(); }   // guardar los ids de Drive (sin volver a subir)
        setDriveStatus('saved', 'Drive ✓');
        renderDriveChangesUi();
        if (projectData === project) setTimeout(checkDriveLocation, 800);
    } catch (e) {
        console.warn(e);
        if (projectData === project) driveDirty = true;
        if (e?.code === 'google_signin') setDriveStatus('connect', 'Drive: tocá para conectar');
        else if (e?.code === 'drive_conflict') {
            setDriveStatus('error', 'Drive: cambiado desde otro lado');
            const ok = await uiAsk({ title: 'Hay una versión más nueva en Drive',
                text: 'Este proyecto se guardó en Drive desde otra compu, otra pestaña o por otra persona después de que lo abriste acá. ¿Con cuál te quedás?',
                okLabel: 'Usar la mía (pisa la de Drive)', cancelLabel: 'Traer la de Drive', danger: true });
            if (ok === true) { driveBusy = false; return runDriveSync(true); }
            if (ok === 'alt' && meta.jsonId) { driveBusy = false; await openDriveProject(meta.jsonId, project.name); return; }
        } else setDriveStatus('error', 'Drive: no se pudo guardar');
    } finally { driveBusy = false; }
    if (driveDirty && projectData === project) scheduleDriveSync(5000);
}
async function driveSignInIfNeeded() {
    if (Drive.googleSignedIn()) return true;
    try { await Drive.googleSignIn(); return true; }
    catch (e) { showMessage(Drive.driveErrorText(e), 5000); return false; }
}
// ==========================================
// v1.6.0: PROYECTO VINCULADO A UNA CARPETA DE DRIVE
// ==========================================
// "<Proyecto> - 360studio" / proyecto.mjv360.json · Renders/ · Planos/ · _studio/
const driveLinked = () => !!(Drive.canSaveToDrive?.() && projectData?.drive?.folderId);
const projectBaseName = (t) => String(t || '').replace(/\s*-\s*360\s*studio\s*$/i, '').trim();
let driveChanges = null;          // { added: [], changed: [], removed: [] } contra lo último que se cargó
let sourcesBusy = false, sourcesTimer = null;

function setDriveLinkUi() {
    const linked = driveLinked();
    document.body.classList.toggle('drive-linked', linked);
    const btn = document.getElementById('driveLinkBtn');
    if (btn) btn.style.display = Drive.canSaveToDrive?.() && !linked && !readOnly ? '' : 'none';
    if (!linked) { driveChanges = null; renderDriveChangesUi(); }
}

// Dónde guardar: Mi unidad › Proyectos 360 (baja sola a la PC) u otra carpeta que elijas
async function chooseDriveLocation(title) {
    const c = await uiAsk({ title, text: 'Recomendado: Mi unidad › Proyectos 360. Lo que está en Mi unidad se guarda en la nube, baja solo a tu PC (con Drive para escritorio en "Duplicar archivos") y se abre desde cualquier compu.',
        okLabel: 'Mi unidad › Proyectos 360', cancelLabel: 'Elegir otra carpeta' });
    if (c === true) { showMessage('Preparando Proyectos 360…', 0); const f = await Drive.proyectos360(); showMessage(''); return f; }
    if (c === 'alt') return Drive.pickDriveFolder(title);
    return null;
}

// Si el proyecto quedó en una carpeta respaldada desde una compu (no baja a otras PC), se ofrece moverlo una vez
async function checkDriveLocation() {
    const meta = projectData.drive;
    if (!driveLinked() || readOnly || meta.locChecked || !Drive.googleSignedIn()) return;
    meta.locChecked = 1;
    try {
        if (await Drive.inMyDrive(meta.folderId)) return;
        const ok = await uiAsk({ title: 'Este proyecto no baja a tu PC', text: `"${meta.folderName || projectData.name}" está en una carpeta respaldada desde una compu: se guarda en la nube, pero no baja sola a tu PC ni a otras. ¿Moverlo a Mi unidad › Proyectos 360?`,
            okLabel: 'Mover a Proyectos 360', cancelLabel: 'Dejarlo ahí' });
        if (ok === true) {
            const dest = await Drive.proyectos360();
            await Drive.moveDriveFolder(meta.folderId, dest.id);
            showMessage(`Proyecto movido a Mi unidad › Proyectos 360 ✓`, 4000);
        }
        saveToLocalStorage();
    } catch (e) { console.warn('Drive: no se pudo revisar la ubicación', e); }
}

// Crear: elegís dónde y con qué nombre; el proyecto que está abierto pasa a vivir ahí
async function newDriveProject() {
    if (readOnly || !await driveSignInIfNeeded()) return;
    let where;
    try { where = await chooseDriveLocation('¿Dónde creamos la carpeta del proyecto?'); }
    catch (e) { showMessage(Drive.driveErrorText(e), 5000); return; }
    if (!where) return;
    const generic = /^(proyecto nuevo|mjv studio|proyecto sin nombre|sin nombre)?$/i.test((projectData.name || '').trim());
    const name = await uiAsk({ title: 'Nombre del proyecto', text: `Se crea "<nombre> - 360studio" dentro de "${where.title}", con las carpetas Renders y Planos.`,
        input: generic ? '' : projectData.name, okLabel: 'Crear' });
    if (!name || !name.trim()) return;
    showMessage('Creando la carpeta en Drive…', 0);
    try {
        const meta = await Drive.createProjectFolder(where.id, name.trim());
        meta.locChecked = 1;
        projectData.name = name.trim();
        projectNameEl.textContent = projectData.name;
        projectData.drive = { ...meta, autosync: true };
        setDriveLinkUi();
        driveDirty = true;
        saveToLocalStorage();
        await runDriveSync(true);
        showMessage(`Listo: "${meta.folderName}" en tu Drive ✓ · subí los renders a la carpeta Renders`, 5000);
        checkDriveSources(true);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

// Abrir: elegís la carpeta del proyecto. Si no tiene proyecto del Studio, se usa como carpeta nueva
async function openDriveFolderProject() {
    if (!await driveSignInIfNeeded()) return;
    let folder;
    try { folder = await Drive.pickDriveFolder('Elegí la carpeta del proyecto ("… - 360studio")'); }
    catch (e) { showMessage(Drive.driveErrorText(e), 5000); return; }
    if (!folder) return;
    try {
        const info = await Drive.inspectFolder(folder.id);
        if (info.jsonId) {
            await openDriveProject(info.jsonId, projectBaseName(folder.title));
            if (projectData.drive) {
                projectData.drive.folderId = projectData.drive.folderId || folder.id;
                projectData.drive.folderName = folder.title;
            }
            setDriveLinkUi();
            checkDriveSources(true);
            return;
        }
        if (readOnly) { showMessage('Esa carpeta no tiene un proyecto del Studio', 4000); return; }
        const ok = await uiAsk({ title: 'Carpeta sin proyecto', text: `"${folder.title}" todavía no tiene un proyecto del Studio. ¿Usarla como carpeta del proyecto? Adentro se crean Renders y Planos (si ya las tiene, se usan esas) y se cargan los renders que haya.`, okLabel: 'Usar esta carpeta' });
        if (ok !== true) return;
        await flushLocalSave();
        startEmptyLocalProject(projectBaseName(folder.title) || 'Proyecto');
        const meta = await Drive.ensureProjectStructure({ folderId: folder.id, folderName: folder.title, assets: {}, sources: {} });
        projectData.drive = { ...meta, autosync: true };
        setDriveLinkUi();
        driveDirty = true;
        saveToLocalStorage();
        await checkDriveSources(true);
        if (driveChanges && (driveChanges.added.length || driveChanges.changed.length)) await applyDriveChanges();
        else runDriveSync(true);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

// Archivo → Guardar en Drive: sin vincular crea la carpeta; ya vinculado la mueve a donde elijas
async function saveProjectToDrive() {
    if (!driveLinked()) return newDriveProject();
    if (!await driveSignInIfNeeded()) return;
    let where;
    try { where = await chooseDriveLocation(`¿A dónde movemos "${projectData.drive.folderName || projectData.name}"?`); }
    catch (e) { showMessage(Drive.driveErrorText(e), 5000); return; }
    if (!where) return;
    try {
        await Drive.moveDriveFolder(projectData.drive.folderId, where.id);
        projectData.drive.locChecked = 1;
        driveDirty = true;
        await runDriveSync();
        showMessage(`Proyecto movido a "${where.title}" ✓`, 3500);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

// ---------- Cambios en Renders / Planos ----------
async function checkDriveSources(force = false) {
    if (!driveLinked() || readOnly) return;
    if (sourcesBusy || addingScenes) { if (force) setTimeout(() => checkDriveSources(true), 1500); return; }
    if (!Drive.googleSignedIn()) return;
    if (!force && document.hidden) return;
    sourcesBusy = true;
    try {
        const meta = projectData.drive;
        await Drive.ensureProjectStructure(meta);
        const units = await Drive.scanSources(meta);
        const known = meta.sources || {};
        const added = [], changed = [], removed = [];
        for (const u of Object.values(units)) {
            const k = known[u.key];
            if (!k) added.push(u);
            else if (k.ids !== u.ids || k.mod !== u.mod) changed.push({ ...u, sceneId: k.sceneId, level: k.level });
        }
        for (const [key, k] of Object.entries(known)) if (!units[key]) removed.push({ key, ...k });
        driveChanges = (added.length || changed.length || removed.length) ? { added, changed, removed } : null;
    } catch (e) { console.warn('Drive: no se pudo revisar Renders', e); }
    finally { sourcesBusy = false; }
    renderDriveChangesUi();
}
function renderDriveChangesUi() {
    const c = driveChanges;
    const n = c ? c.added.length + c.changed.length + c.removed.length : 0;
    document.getElementById('sceneListToggle')?.classList.toggle('has-update', n > 0);
    const b = document.getElementById('driveUpdateBtn');
    if (b) {
        b.classList.toggle('available', n > 0);
        const parts = [];
        if (c?.added.length) parts.push(`${c.added.length} nuevo${c.added.length > 1 ? 's' : ''}`);
        if (c?.changed.length) parts.push(`${c.changed.length} cambiado${c.changed.length > 1 ? 's' : ''}`);
        if (c?.removed.length) parts.push(`${c.removed.length} borrado${c.removed.length > 1 ? 's' : ''}`);
        b.dataset.tip = n ? `Actualizar escenas desde Drive (${parts.join(', ')})` : 'Actualizar escenas desde Drive';
    }
    const st = document.getElementById('driveStatus');
    if (st && st.dataset.state === 'saved') st.textContent = n ? `Drive ✓ · ${n} cambio${n > 1 ? 's' : ''} en Renders` : 'Drive ✓';
}
function scheduleSourcesCheck() {
    clearInterval(sourcesTimer);
    sourcesTimer = setInterval(() => checkDriveSources(), 45000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDriveSources(); });
}

// Aplica lo que cambió en Drive: nuevos → escenas nuevas · cambiados → nueva imagen · borrados → pregunta
async function applyDriveChanges() {
    if (!driveChanges || readOnly || addingScenes) return;
    const meta = projectData.drive;
    meta.sources = meta.sources || {};
    const { added, changed, removed } = driveChanges;
    const all = [...added, ...changed];
    const variantUnits = all.filter(u => u.kind !== 'plano' && variantOf(u.name));
    const renders = all.filter(u => u.kind !== 'plano' && !variantOf(u.name));
    const planos = all.filter(u => u.kind === 'plano');
    sourcesBusy = true;
    try {
        // 1) renders
        if (renders.length) {
            const list = renders.flatMap(u => u.files.map(f => ({ ...f, unit: u.key })));
            showMessage('Bajando renders de Drive…', 0);
            const files = await Drive.downloadDriveFiles(list, (d, t) => showMessage(`Bajando renders de Drive ${d}/${t}…`, 0));
            const byUnit = {};
            files.forEach((f, i) => { (byUnit[list[i].unit] = byUnit[list[i].unit] || []).push(f); });
            detectedScenes = [];
            const taken = new Set();
            for (const u of renders) {
                const fl = byUnit[u.key] || [];
                const name = u.kind === 'cubemap' ? u.name.replace(/_/g, ' ') : cleanSceneName(u.name);
                let existing = (u.sceneId && projectData.scenes.find(s => s.id === u.sceneId)) ||
                    projectData.scenes.find(s => sceneKey(s.name || '') === sceneKey(name));
                if (existing && taken.has(existing.id)) existing = null;
                if (existing) taken.add(existing.id);
                const base = { id: existing ? existing.id : name, name: existing ? existing.name : name, updatesExisting: !!existing, sourceUnit: u };
                if (u.kind === 'cubemap') detectedScenes.push({ ...base, faces: parseCubemapFolder(fl), faceCount: 6, type: 'cubemap' });
                else detectedScenes.push({ ...base, equirectFile: fl[0], faceCount: 1, type: 'equirect', yaw: 0, fovDeg: 0 });
            }
            showMessage('');
            addScenesMode = 'equirect';
            const done = await confirmAddScenes();
            for (const sc of done || []) {
                const u = sc.sourceUnit;
                if (u && sc.finalId) meta.sources[u.key] = { ids: u.ids, mod: u.mod, sceneId: sc.finalId, kind: u.kind };
            }
        }
        // 1b) versiones por nombre: "Living @noche.jpg" o la carpeta "Living @noche" → versión "noche" de Living
        const skipped = [];
        for (const u of variantUnits) {
            const v = variantOf(u.name);
            const s = (u.sceneId && projectData.scenes.find(x => x.id === u.sceneId)) ||
                projectData.scenes.find(x => sceneKey(x.name || '') === sceneKey(cleanSceneName(v.base)));
            if (!s) { skipped.push(u.name); continue; }
            showMessage(`Versión "${v.variant}" de ${s.name}…`, 0);
            const files = await Drive.downloadDriveFiles(u.files);
            const key = await storeVariantFiles(s, files, v.variant);
            meta.sources[u.key] = { ids: u.ids, mod: u.mod, sceneId: s.id, variant: key, kind: u.kind };
        }
        if (variantUnits.length) { renderVariantBar(); if (projectData.scenes[currentSceneIndex]) loadScene(currentSceneIndex, { view: { yaw: cameraYaw, pitch: cameraPitch, fov: camera.fov / 50 } }).catch(() => {}); }
        if (skipped.length) setTimeout(() => showMessage(`No encontré la escena para: ${skipped.join(', ')} (la parte antes de @ tiene que ser el nombre de la escena)`, 6000), 3200);
        // 2) planos
        for (const u of planos) {
            const [file] = await Drive.downloadDriveFiles(u.files);
            const lvl = u.level ? (projectData.levels || []).findIndex(l => l.toLowerCase() === u.level.toLowerCase()) : -1;
            let final;
            if (lvl >= 0) final = await replaceLevelFile(file, lvl);
            else { await addLevelFiles([file]); loadLevelAspects(); final = file.name.replace(/\s+/g, '_'); }
            if (final) meta.sources[u.key] = { ids: u.ids, mod: u.mod, level: final, kind: 'plano' };
        }
        // 3) borrados en Drive
        const gone = removed.filter(r => r.kind !== 'plano' && !r.variant && r.sceneId && projectData.scenes.some(s => s.id === r.sceneId));
        removed.forEach(r => delete meta.sources[r.key]);
        if (gone.length) {
            const names = gone.map(r => projectData.scenes.find(s => s.id === r.sceneId).name).join(', ');
            const ok = await uiAsk({ title: 'Renders borrados en Drive', text: `Ya no están en Renders: ${names}. ¿Quitar ${gone.length > 1 ? 'esas escenas' : 'esa escena'} del recorrido?`,
                okLabel: 'Quitar', cancelLabel: 'Dejar', danger: true });
            if (ok === true) {
                const idxs = gone.map(r => projectData.scenes.findIndex(s => s.id === r.sceneId)).filter(i => i >= 0).sort((a, b) => b - a);
                for (const i of idxs) deleteScene(i);
            }
        }
        driveChanges = null;
        saveToLocalStorage();
        populateSceneList();
        loadLevelAspects?.();
        showMessage('Escenas actualizadas desde Drive ✓', 3000);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
    finally { sourcesBusy = false; }
    renderDriveChangesUi();
    setTimeout(() => checkDriveSources(true), 1500);
}

async function discardRendersOf(sceneId) {
    if (!driveLinked() || !Drive.googleSignedIn()) return;
    const meta = projectData.drive;
    const entries = Object.entries(meta.sources || {}).filter(([, v]) => v.sceneId === sceneId);
    if (!entries.length) return;
    for (const [key, src] of entries) {
        try { await Drive.discardSource(meta, src, key); delete meta.sources[key]; }
        catch (e) { console.warn('Drive: no se pudo descartar', key, e); }
    }
    saveToLocalStorage();
    showMessage('El render de la escena borrada pasó a Renders/_descartados', 3500);
}

// Reparar: vuelve a traer de Renders la imagen de cada escena (por si se borró algo de _studio)
async function repairFromRenders() {
    if (!driveLinked() || readOnly) { showMessage('Este proyecto no está vinculado a Drive', 3000); return; }
    if (!await driveSignInIfNeeded()) return;
    const ok = await uiAsk({ title: 'Reparar desde Renders', text: 'Se vuelven a cargar las imágenes de cada escena desde la carpeta Renders de Drive. Los vínculos, el plano y los nombres no cambian.', okLabel: 'Reparar' });
    if (ok !== true) return;
    try {
        const meta = projectData.drive;
        await Drive.ensureProjectStructure(meta);
        const units = await Drive.scanSources(meta);
        const known = meta.sources || {};
        const changed = Object.values(units).filter(u => known[u.key]?.sceneId || known[u.key]?.level)
            .map(u => ({ ...u, sceneId: known[u.key].sceneId, level: known[u.key].level, variant: known[u.key].variant }));
        if (!changed.length) { showMessage('No hay renders vinculados a escenas para reparar', 3500); return; }
        driveChanges = { added: [], changed, removed: [] };
        await applyDriveChanges();
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

// Guarda una versión de una escena (desde 6 caras o desde una imagen 360°), sin preguntar nada
async function storeVariantFiles(s, files, name) {
    let key = (s.variants || []).find(v => (v.name || '').toLowerCase() === name.toLowerCase())?.key;
    if (!key) key = String(Math.max(...variantKeys(s).map(Number)) + 1);
    const faces = files.length >= 6 ? parseCubemapFolder(files) : await equirectToCubemap(files[0]);
    for (const [face, blob] of Object.entries(faces)) await storeImage(`project/${s.id}/${key}/${face}.jpg`, blob);
    if (!s.variants?.length) s.variants = [{ key: '1', name: 'Principal' }];
    if (!s.variants.some(v => v.key === key)) s.variants.push({ key, name });
    return key;
}
const variantOf = (name) => { const m = String(name).replace(/\.[a-z]+$/i, '').match(/^(.*?)\s*@\s*(.+)$/); return m ? { base: m[1].trim(), variant: m[2].trim() } : null; };

// Copia en Renders lo que se añadió desde la compu (o desde otra carpeta de Drive)
let pendingSourceUpload = false;
async function uploadSourcesFor(scenes) {
    if (!driveLinked() || !scenes?.length || !Drive.googleSignedIn()) return;
    const meta = projectData.drive;
    sourcesBusy = true;
    try {
        await Drive.ensureProjectStructure(meta);
        meta.sources = meta.sources || {};
        let n = 0;
        const put = async (file, parent) => {
            if (file.driveId && file.driveParent === parent) { const i = await Drive.fileInfo(file.driveId); return { id: i.id, modifiedTime: i.modifiedTime }; }
            if (file.driveId) return Drive.copyIntoFolder(file.driveId, parent, file.name);
            return Drive.uploadRender(file, parent);
        };
        for (const sc of scenes) {
            setDriveStatus('pending', `Copiando a Renders ${++n}/${scenes.length}…`);
            if (sc.type === 'cubemap') {
                const folder = await Drive.createFolder(sc.name, meta.rendersId);
                const rs = [];
                for (const f of Object.values(sc.faces)) rs.push(await put(f, folder.id));
                meta.sources[`R/${sc.name}/`] = { ids: rs.map(r => r.id).sort().join(','), mod: rs.map(r => r.modifiedTime).sort().pop(), sceneId: sc.finalId, kind: 'cubemap' };
            } else {
                const r = await put(sc.equirectFile, meta.rendersId);
                // si ya había una fuente para esa escena con otro nombre, se reemplaza
                for (const [k, v] of Object.entries(meta.sources)) if (v.sceneId === sc.finalId && k !== `R/${sc.equirectFile.name}`) delete meta.sources[k];
                meta.sources[`R/${sc.equirectFile.name}`] = { ids: r.id, mod: r.modifiedTime, sceneId: sc.finalId, kind: 'equirect' };
            }
        }
        setDriveStatus('saved', 'Drive ✓');
        saveToLocalStorage();
    } catch (e) { console.warn(e); showMessage('Las escenas se añadieron, pero no se pudieron copiar a Renders: ' + Drive.driveErrorText(e), 5000); }
    finally { sourcesBusy = false; }
    setTimeout(() => checkDriveSources(true), 1500);
}

// Botón "Vincular Drive" del inicio: crear la carpeta del proyecto o abrir una
function openDriveLinkChooser() {
    if (readOnly) return;
    const wrap = document.createElement('div');
    wrap.className = 'pm-modal open ui-ask';
    wrap.id = 'driveLinkChooser';
    wrap.innerHTML = `<div class="pm-modal-box" style="max-width:440px">
        <div class="pm-modal-header"><span>Trabajar en Google Drive</span><div class="pm-modal-close">&times;</div></div>
        <div class="pm-modal-body">
            <div class="add-choose">
                <button type="button" class="add-opt" data-o="new"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v6M9 14h6"/></svg><span>Nuevo proyecto en Drive</span></button>
                <button type="button" class="add-opt" data-o="open"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v11a1 1 0 0 0 1 1h14l3-9H7l-3 9"/></svg><span>Abrir proyecto de Drive</span></button>
            </div>
            <p class="pm-hint" style="margin:12px 0 0;text-align:center">Se crea "&lt;Proyecto&gt; - 360studio" con las carpetas Renders y Planos. Lo que subas ahí aparece para actualizar en el Studio.</p>
        </div></div>`;
    const close = () => { wrap.remove(); window.enableCameraDrag?.(); };
    wrap.querySelector('.pm-modal-close').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('[data-o="new"]').addEventListener('click', () => { close(); newDriveProject(); });
    wrap.querySelector('[data-o="open"]').addEventListener('click', () => { close(); openDriveFolderProject(); });
    document.body.appendChild(wrap);
}

// Añadir escenas: dos caminos, este dispositivo o Drive
function openAddChooser() {
    if (readOnly) return;
    if (!Drive.canSaveToDrive?.()) { document.getElementById('addFromDeviceInput')?.click(); return; }
    const wrap = document.createElement('div');
    wrap.className = 'pm-modal open ui-ask';
    wrap.id = 'addChooser';
    wrap.innerHTML = `<div class="pm-modal-box" style="max-width:420px">
        <div class="pm-modal-header"><span>Añadir escenas</span><div class="pm-modal-close">&times;</div></div>
        <div class="pm-modal-body">
            <div class="add-choose">
                <button type="button" class="add-opt" data-o="device"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg><span>Buscar en este dispositivo</span></button>
                <button type="button" class="add-opt" data-o="drive"><svg viewBox="0 0 24 24"><path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/></svg><span>Buscar en Drive</span></button>
            </div>
            <p class="pm-hint" style="margin:12px 0 0;text-align:center">${driveLinked() ? 'Lo que añadas se copia también a la carpeta Renders del proyecto.' : 'Imágenes 360° o las 6 caras de una escena.'}</p>
        </div></div>`;
    const close = () => { wrap.remove(); window.enableCameraDrag?.(); };
    wrap.querySelector('.pm-modal-close').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('[data-o="device"]').addEventListener('click', () => { close(); document.getElementById('addFromDeviceInput')?.click(); });
    wrap.querySelector('[data-o="drive"]').addEventListener('click', () => { close(); addFromDrive(); });
    document.body.appendChild(wrap);
}
async function previewImagesToAdd(files) {
    openAddScenesModal();
    setAddScenesMode('equirect');
    pendingSourceUpload = true;
    await processImageFiles(files, 'asEquirectPreview');
}
async function addFromDrive() {
    if (!await driveSignInIfNeeded()) return;
    let docs;
    try { docs = await Drive.pickDriveImages('Elegí las imágenes (360° o las 6 caras)', projectData.drive?.rendersId || 'root'); }
    catch (e) { showMessage(Drive.driveErrorText(e), 5000); return; }
    if (!docs?.length) return;
    try {
        showMessage('Bajando de Drive…', 0);
        const files = await Drive.downloadDriveFiles(docs, (d, t) => showMessage(`Bajando de Drive ${d}/${t}…`, 0));
        showMessage('');
        await previewImagesToAdd(files);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

// Abre un proyecto guardado en Drive (reemplaza al que está abierto, que queda en el navegador)
async function openDriveProject(jsonId, name) {
    await flushLocalSave();
    try {
        const { data, blobs } = await Drive.openFromDrive(jsonId, t => showMessage(t, 0));
        const same = localOn() ? (await Local.list()).find(p => p.driveJson === jsonId) : null;
        localPaused = true;
        clearBlobs();
        Object.assign(sceneImageBlobs, blobs);
        localPid = same ? same.pid : null;
        localStale = false;
        data.drive.autosync = true;
        applyProject(data, 0);
        localPaused = false;
        driveDirty = false;
        localPending = true;
        scheduleLocalSave();
        setDriveStatus('saved', 'Drive ✓');
        setDriveLinkUi();
        showMessage(`"${data.name || name || 'Proyecto'}" abierto desde Drive ✓`, 3000);
    } catch (e) { localPaused = false; console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}

function normalizeProject(p) {
    p.scenes = p.scenes || [];
    p.scenes.forEach(s => {
        s.linkHotspots = s.linkHotspots || [];
        s.infoHotspots = s.infoHotspots || [];
        s.planPosition = s.planPosition || { x: 0.5, y: 0.5 };
        s.planOrientation = s.planOrientation ?? 0;
        s.level = s.level ?? 0;
        // v1.5.3: el límite existe solo con los dos lados marcados; un límite apagado de antes se descarta
        if (s.yawLimit?.on === false && Number.isFinite(s.yawLimit.left) && Number.isFinite(s.yawLimit.right)) delete s.yawLimit;
    });
    if (!p.levelScales) p.levelScales = {};
    if (!p.levels) p.levels = [];
    if (!p.assetMap) p.assetMap = {};
    if (!p.settings) p.settings = {};
    if (!p.settings.transition) p.settings.transition = 'zoom';
    if (!p.settings.transitionMs) p.settings.transitionMs = 900;
    return p;
}

function loadFromLocalStorage() {
    const saved = store.get('mjv_projectData');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            parsed.scenes.forEach(s => {
                s.linkHotspots = s.linkHotspots || [];
                s.infoHotspots = s.infoHotspots || [];
                s.planPosition = s.planPosition || { x: 0.5, y: 0.5 };
                s.planOrientation = s.planOrientation ?? 0;
                s.level = s.level ?? 0;
            });
            if (!parsed.levelScales) parsed.levelScales = {};
            projectData = parsed;
            showMessage('Datos cargados desde localStorage', 1500);
            return true;
        } catch(e) { console.warn(e); }
    }
    return false;
}

function restoreOriginalData() {} // legacy, no longer used

// ==========================================
// BLOQUE 5: INICIALIZACIÓN THREE.JS Y CONTROL DE CÁMARA
// ==========================================
function initThree() {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.01, 1000);
    camera.position.set(0, 0, 0);
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.cssText = 'position:absolute;top:0;left:0;';
    document.body.appendChild(renderer.domElement);

    updateCameraRotation();

    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: false });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // Capa para las transiciones entre escenas
    transitionCanvas = document.createElement('canvas');
    transitionCanvas.id = 'transitionCanvas';
    document.body.appendChild(transitionCanvas);

    window.camera = camera;
    window.renderer = renderer;
    window.THREE = THREE;
}

// ==========================================
// LÍMITE DE GIRO POR ESCENA
// ==========================================
// scene.yawLimit = { on, left, right }: yaw de la cámara mirando al borde izquierdo y al derecho.
// Girar a la izquierda sube el yaw, así que lo permitido va de "right" subiendo hasta "left".
const TAU = Math.PI * 2;
const mod2pi = a => ((a % TAU) + TAU) % TAU;
let yawLimitEditing = false;
let gridByPanel = false;      // la cuadrícula la prendió el panel Vista   // con el panel abierto se puede girar libre para marcar

function limitWidth(l) { return mod2pi(l.left - l.right); }

function clampYaw() {
    const l = projectData?.scenes?.[currentSceneIndex]?.yawLimit;
    // con los dos lados marcados la escena queda limitada
    if (yawLimitEditing || !l || !Number.isFinite(l.left) || !Number.isFinite(l.right)) return;
    const w = limitWidth(l), d = mod2pi(cameraYaw - l.right);
    if (d <= w) return;
    // fuera del rango: al borde más cercano, sin saltar de vuelta entera
    if (d - w < TAU - d) cameraYaw -= d - w;
    else cameraYaw += TAU - d;
}

function syncYawLimitPanel() {
    const panel = document.getElementById('yawLimitPanel');
    if (!panel?.classList.contains('enabled')) return;
    const s = projectData.scenes[currentSceneIndex];
    const l = s?.yawLimit || {};
    const hasL = Number.isFinite(l.left), hasR = Number.isFinite(l.right);
    const L = document.getElementById('yawLimitLeft'), R = document.getElementById('yawLimitRight');
    L.classList.toggle('on', hasL); L.setAttribute('aria-pressed', hasL);
    R.classList.toggle('on', hasR); R.setAttribute('aria-pressed', hasR);
    const deg = hasL && hasR ? Math.round(limitWidth(l) * 180 / Math.PI) : 0;
    const both = hasL && hasR ? ` · límite activo (${deg}°)` : '';
    L.dataset.tip = hasL ? 'Izquierda marcada' + both + ' · tocá para soltar' : 'Marcar izquierda';
    R.dataset.tip = hasR ? 'Derecha marcada' + both + ' · tocá para soltar' : 'Marcar derecha';
}

function openYawLimitPanel(open) {
    const panel = document.getElementById('yawLimitPanel');
    const btn = document.getElementById('yawLimitBtn');
    if (!panel) return;
    panel.classList.toggle('enabled', open);
    btn?.classList.toggle('enabled', open);
    yawLimitEditing = open;
    // la cuadrícula esférica acompaña al panel: ayuda a marcar los bordes y la vista inicial
    if (open && !wireframeVisible) { toggleWireframe(true); gridByPanel = true; }
    if (!open && gridByPanel) { if (wireframeVisible) toggleWireframe(true); gridByPanel = false; }
    renderVariantBar();
    if (open) syncYawLimitPanel();
    else updateCameraRotation();   // al cerrar se aplica el límite
}

// ==========================================
// UN SOLO PANEL DE CONFIGURACIÓN A LA VEZ
// ==========================================
// Al abrir uno, se cierran los demás (antes se encimaban)
function initExclusivePanels() {
    const closers = {
        settingsPanel: () => { document.getElementById('settingsPanel')?.classList.remove('enabled'); document.getElementById('settingsBtn')?.classList.remove('enabled'); },
        yawLimitPanel: () => openYawLimitPanel(false),
        infoStylePanel: () => document.getElementById('infoStylePanel')?.classList.remove('enabled'),
        commentEditPanel: () => document.getElementById('commentEditPanel')?.classList.remove('enabled'),
        blueprintEyePanel: () => document.getElementById('blueprintEyePanel')?.classList.remove('enabled'),
        blueprintAreaPanel: () => document.getElementById('blueprintAreaPanel')?.classList.remove('enabled'),
        blueprintControls: () => document.getElementById('blueprintControls')?.classList.remove('enabled'),
        linkMode: () => window.setPlanLinkMode?.(false)
    };
    const closeOthers = (keep) => Object.entries(closers).forEach(([k, fn]) => { if (k !== keep) fn(); });
    Object.keys(closers).forEach(id => {
        const el = id === 'linkMode' ? document.getElementById('blueprintContainer') : document.getElementById(id);
        if (!el) return;
        const cls = id === 'linkMode' ? 'link-mode' : 'enabled';
        let was = el.classList.contains(cls);
        new MutationObserver(() => {
            const now = el.classList.contains(cls);
            if (now && !was) closeOthers(id);
            was = now;
        }).observe(el, { attributes: true, attributeFilter: ['class'] });
    });
}

function initYawLimitPanel() {
    const panel = document.getElementById('yawLimitPanel');
    if (!panel) return;
    document.getElementById('yawLimitBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (readOnly || !projectData.scenes.length) { showMessage('Primero añadí una escena', 2000); return; }
        const opening = !panel.classList.contains('enabled');
        if (opening) closeAllPanels();   // cierra la lista de escenas, el plano y los demás paneles
        openYawLimitPanel(opening);
    });
    document.getElementById('yawLimitClose')?.addEventListener('click', () => openYawLimitPanel(false));
    // tocar un lado lo marca y queda apretado; tocarlo de nuevo lo suelta
    const mark = (side) => {
        const s = projectData.scenes[currentSceneIndex];
        if (!s || readOnly) return;
        const l = { ...(s.yawLimit || {}) };
        if (Number.isFinite(l[side])) delete l[side]; else l[side] = cameraYaw;
        l.on = Number.isFinite(l.left) && Number.isFinite(l.right);
        if (!Number.isFinite(l.left) && !Number.isFinite(l.right)) delete s.yawLimit; else s.yawLimit = l;
        saveToLocalStorage();
        syncYawLimitPanel();
    };
    document.getElementById('addVariantInput')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) addVariantFromFile(f);
    });
    document.getElementById('setInitialViewBtn')?.addEventListener('click', () => {
        const s = projectData.scenes[currentSceneIndex];
        if (!s || readOnly) return;
        const old = s.initialViewParameters?.yaw || 0;
        s.initialViewParameters = { yaw: cameraYaw, pitch: cameraPitch, fov: camera.fov / 50 };
        // el ojo del plano tiene que seguir apuntando igual: se compensa su orientación
        s.planOrientation = Math.round(((s.planOrientation || 0) - (cameraYaw - old) * 180 / Math.PI) * 10) / 10;
        s.planOrientation = ((s.planOrientation % 360) + 540) % 360 - 180;
        saveToLocalStorage();
        updateBlueprintFromScene(s, currentSceneIndex);
        showMessage('Vista inicial guardada ✓', 2000);
    });
    document.getElementById('yawLimitLeft')?.addEventListener('click', () => mark('left'));
    document.getElementById('yawLimitRight')?.addEventListener('click', () => mark('right'));
}

function updateCameraRotation() {
    clampYaw();
    cameraPitch = Math.max(-Math.PI/2 + 0.01, Math.min(Math.PI/2 - 0.01, cameraPitch));
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(cameraPitch, cameraYaw, 0, 'YXZ'));
    camera.quaternion.copy(quat);
    if (blueprintContainer?.classList.contains('enabled')) {
        updateBlueprintRotation();
    }
}

// ==========================================
// GIRO AUTOMÁTICO (modo presentación y link del cliente)
// ==========================================
let lastUserInput = performance.now();
let autoDir = -1;            // hacia la derecha
let lastFrame = performance.now();
const touchedNow = () => { lastUserInput = performance.now(); };
['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(t => window.addEventListener(t, touchedNow, { passive: true, capture: true }));

function autoRotateStep(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    const s = projectData?.settings;
    if (tourOn && !transitioning && !document.hidden && scene?.background) {
        // recorrido guiado: gira despacio mientras muestra cada espacio
        const want = cameraYaw + autoDir * (6 * Math.PI / 180) * dt;
        cameraYaw = want;
        cameraPitch *= 1 - Math.min(1, dt * 0.8);
        updateCameraRotation();
        if (Math.abs(cameraYaw - want) > 1e-6) autoDir = -autoDir;
        return;
    }
    if (!s?.autoRotate || transitioning || isMouseDown || document.hidden || !scene?.background) return;
    if (!document.body.classList.contains('presentation') && !window.STUDIO_VIEWER) return;   // al editar no molesta
    if (now - lastUserInput < (s.autoRotateDelay ?? 4) * 1000) return;
    const step = autoDir * ((s.autoRotateSpeed ?? 4) * Math.PI / 180) * dt;
    const want = cameraYaw + step;
    cameraYaw = want;
    cameraPitch *= 1 - Math.min(1, dt * 0.8);    // vuelve despacio a mirar al frente
    updateCameraRotation();
    if (Math.abs(cameraYaw - want) > 1e-6) autoDir = -autoDir;   // llegó al borde del límite de giro: vuelve
}

// ==========================================
// MOVER LA VISTA CON EL CELULAR (giroscopio)
// ==========================================
let gyroOn = false, gyroLast = null;
const gyroQ = new THREE.Quaternion(), gyroE = new THREE.Euler(), gyroQ1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const gyroZ = new THREE.Vector3(0, 0, 1), gyroQ0 = new THREE.Quaternion();
function onDeviceOrientation(ev) {
    if (!gyroOn || ev.alpha == null || transitioning) return;
    const D = Math.PI / 180;
    const orient = (screen.orientation?.angle ?? window.orientation ?? 0) * D;
    gyroE.set(ev.beta * D, ev.alpha * D, -ev.gamma * D, 'YXZ');
    gyroQ.setFromEuler(gyroE).multiply(gyroQ1).multiply(gyroQ0.setFromAxisAngle(gyroZ, -orient));
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(gyroQ);
    const yaw = Math.atan2(-f.x, -f.z), pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
    // se suma lo que se movió el teléfono, así también se puede arrastrar con el dedo
    if (gyroLast) {
        cameraYaw += Math.atan2(Math.sin(yaw - gyroLast.yaw), Math.cos(yaw - gyroLast.yaw));
        cameraPitch += pitch - gyroLast.pitch;
        updateCameraRotation();
    }
    gyroLast = { yaw, pitch };
    touchedNow();
}
async function toggleGyro() {
    if (!gyroOn && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') { showMessage('Sin permiso para usar el movimiento del celular', 3000); return; } }
        catch (e) { showMessage('Sin permiso para usar el movimiento del celular', 3000); return; }
    }
    gyroOn = !gyroOn;
    gyroLast = null;
    if (gyroOn) window.addEventListener('deviceorientation', onDeviceOrientation);
    else window.removeEventListener('deviceorientation', onDeviceOrientation);
    document.getElementById('gyroBtn')?.classList.toggle('enabled', gyroOn);
    showMessage(gyroOn ? 'Mové el celular para mirar alrededor' : 'Movimiento del celular desactivado', 2000);
}

// ==========================================
// LINK DEL CLIENTE: WhatsApp y estadísticas
// ==========================================
function updateContactButton() {
    const a = document.getElementById('waBtn');
    if (!a) return;
    const num = projectData?.settings?.contactWhatsapp;
    a.classList.toggle('on', !!num);
    if (num) a.href = `https://wa.me/${num}?text=${encodeURIComponent(`Hola! Vi el recorrido 360° de "${projectData.name || 'el proyecto'}" y quería consultar.`)}`;
}
// Umami (analytics.js de la web): qué espacios mira el cliente y cuánto tiempo
let trackCur = null, trackT0 = 0;
function track(ev, data) { try { window.umami?.track?.(ev, data); } catch (e) {} }
function trackScene(s) {
    if (!window.STUDIO_VIEWER) return;
    const r = (window.PROJECT_BASE || '').split('/')[1] || '';
    if (trackCur) track('recorrido-tiempo', { recorrido: r, escena: trackCur, segundos: Math.round((Date.now() - trackT0) / 1000) });
    if (!trackCur) track('recorrido-abierto', { recorrido: r, proyecto: projectData.name || '' });
    trackCur = s.name || s.id; trackT0 = Date.now();
    track('recorrido-escena', { recorrido: r, escena: trackCur });
}
document.addEventListener('visibilitychange', () => {
    if (document.hidden && trackCur && window.STUDIO_VIEWER) {
        track('recorrido-tiempo', { recorrido: (window.PROJECT_BASE || '').split('/')[1] || '', escena: trackCur, segundos: Math.round((Date.now() - trackT0) / 1000) });
        trackT0 = Date.now();
    }
});

function onMouseDown(e) {
    if (e.button !== 0) return;
    if (!cameraDragEnabled) return;
    isMouseDown = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    document.querySelectorAll('.hs-picker.open').forEach(p => p.classList.remove('open'));
}

function onMouseMove(e) {
    if (!isMouseDown || !cameraDragEnabled) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    cameraYaw += dx * 0.005;
    cameraPitch += dy * 0.005;
    updateCameraRotation();
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
}

function onMouseUp() {
    isMouseDown = false;
}

// Zoom con rueda del mouse y con pellizco en pantallas táctiles
const FOV_MIN = 30, FOV_MAX = 100;
let pinchStartDist = 0, pinchStartFov = 60;
function setFov(f) {
    camera.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, f));
    camera.updateProjectionMatrix();
}
function onWheel(e) {
    if (transitioning) return;
    e.preventDefault();
    setFov(camera.fov + e.deltaY * 0.04);
}

function onTouchStart(e) {
    if (e.touches.length === 2) {
        isMouseDown = false;
        pinchStartDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        pinchStartFov = camera.fov;
        e.preventDefault();
        return;
    }
    if (e.touches.length === 1 && cameraDragEnabled) {
        isMouseDown = true;
        lastMouseX = e.touches[0].clientX;
        lastMouseY = e.touches[0].clientY;
        e.preventDefault();
        document.querySelectorAll('.hs-picker.open').forEach(p => p.classList.remove('open'));
    }
}

function onTouchMove(e) {
    if (e.touches.length === 2 && pinchStartDist > 0) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        setFov(pinchStartFov * (pinchStartDist / d));
        e.preventDefault();
        return;
    }
    if (!isMouseDown || !cameraDragEnabled || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - lastMouseX;
    const dy = e.touches[0].clientY - lastMouseY;
    cameraYaw += dx * 0.005;
    cameraPitch += dy * 0.005;
    updateCameraRotation();
    lastMouseX = e.touches[0].clientX;
    lastMouseY = e.touches[0].clientY;
    e.preventDefault();
}

function onTouchEnd(e) {
    isMouseDown = false;
    if (!e.touches || e.touches.length < 2) pinchStartDist = 0;
}

window.disableCameraDrag = () => { cameraDragEnabled = false; };
window.enableCameraDrag = () => { cameraDragEnabled = true; };

// ==========================================
// BLOQUE 6: CARGA DE ESCENAS
// ==========================================
let sceneLoadToken = 0;          // evita que una carga vieja pise a una más nueva
let transitionCanvas = null;
let transitioning = false;
const FACES = ['right', 'left', 'up', 'down', 'front', 'back'];

// Cada cara se busca por separado: una escena puede mezclar jpg y png
async function resolveFaceUrls(base) {
    const exts = ['jpg', 'png', 'jpeg', 'webp'];
    const urls = [];
    for (const f of FACES) {
        let found = exts.map(ext => `${base}${f}.${ext}`).find(hasImage);
        if (!found) {
            for (const ext of exts) {
                try {
                    const resp = await fetch(`${SERVER_BASE}${base}${f}.${ext}`, { method: 'HEAD' });
                    if (resp.ok) { found = `${base}${f}.${ext}`; break; }
                } catch (e) {}
            }
        }
        urls.push(resolveUrl(found || `${base}${f}.jpg`));
    }
    return urls;
}

// Pantalla de carga: se va al mostrar la primera escena
function hideBoot() {
    const b = document.getElementById('bootScreen');
    if (!b || b.classList.contains('gone')) return;
    b.classList.add('gone');
    setTimeout(() => b.remove(), 700);
    if (window.STUDIO_VIEWER) setTimeout(showDragHint, 900);
    initMiniPlan();
}
// Plano chico en el celular (no tapa el espacio); el botón ⤢ lo agranda y lo vuelve a achicar
function initMiniPlan() {
    const bp = document.getElementById('blueprintContainer');
    if (!bp || document.getElementById('bpExpandBtn')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'bpExpandBtn'; b.setAttribute('aria-label', 'Agrandar el plano');
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
    b.addEventListener('click', (e) => {
        e.stopPropagation();
        const big = bp.classList.toggle('bp-big');
        b.innerHTML = big ? '<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
        b.setAttribute('aria-label', big ? 'Achicar el plano' : 'Agrandar el plano');
        place(); setTimeout(place, 350);
    });
    bp.appendChild(b);
    // el botón va en la esquina de la imagen del plano (que puede estar achicada o centrada)
    const place = () => {
        const img = document.getElementById('blueprintImage');
        if (!img) return;
        const r = img.getBoundingClientRect(), c = bp.getBoundingClientRect();
        b.style.left = (r.right - c.left - 20) + 'px';
        b.style.top = (r.top - c.top - 14) + 'px';
    };
    new MutationObserver(() => { place(); setTimeout(place, 350); }).observe(bp, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', place);
    document.getElementById('blueprintImage')?.addEventListener('load', place);
    try { new ResizeObserver(place).observe(bp); } catch (e) {}
}

// Pista para el cliente, la primera vez: cómo mirar y cómo caminar
function showDragHint() {
    try { if (localStorage.getItem('mjv_hint_seen')) return; } catch (e) {}
    const touch = matchMedia('(pointer: coarse)').matches;
    const h = document.createElement('div');
    h.id = 'dragHint';
    h.innerHTML = `<div class="dh-hand"><svg viewBox="0 0 24 24"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10m0-1.5a1.5 1.5 0 0 1 3 0V11m0-1a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1-6 6h-.6a6 6 0 0 1-4.9-2.6L4 14.6a1.5 1.5 0 0 1 2.3-1.9L9 15"/></svg></div>
        <div class="dh-text"><b>${touch ? 'Deslizá' : 'Arrastrá'} para mirar alrededor</b><span>${touch ? 'Tocá' : 'Hacé clic en'} las flechas para pasar a otro espacio</span></div>`;
    document.body.appendChild(h);
    const done = () => {
        try { localStorage.setItem('mjv_hint_seen', '1'); } catch (e) {}
        h.classList.add('out');
        setTimeout(() => h.remove(), 400);
        document.removeEventListener('pointerdown', done, true);
    };
    document.addEventListener('pointerdown', done, true);
    setTimeout(done, 7000);
}

function showEmptyState(show) {
    let el = document.getElementById('emptyState');
    if (!show || !readOnly) { if (el) el.remove(); return; }   // al editar, la pantalla queda limpia
    if (el) return;
    el = document.createElement('div');
    el.id = 'emptyState';
    if (readOnly) {
        el.innerHTML = `<h2>Proyecto vacío</h2><p>Todavía no hay escenas en este proyecto.</p>`;
    } else {
        el.innerHTML = `<h2>Empezá un recorrido</h2>
            <p>Añadí tus imágenes 360° o la carpeta del proyecto.</p>
            <div class="empty-actions">
                <button type="button" class="pm-btn pm-btn--primary" data-open="project">📁 Elegir carpeta en esta compu</button>
            </div>`;
        el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openAddScenesAt(b.dataset.open)));
    }
    document.body.appendChild(el);
}

// Abre "Añadir escenas" directo en un modo (desde el inicio)
function openAddScenesAt(mode) {
    openAddScenesModal();
    setAddScenesMode(mode);
    // el selector de carpeta tiene que abrirse en el mismo clic (si no, el navegador lo bloquea)
    if (mode === 'project') document.getElementById('asProjectInput')?.click();
}
window.openAddScenesAt = openAddScenesAt;

// Carga la escena. Devuelve una promesa que se resuelve cuando la imagen está en pantalla.
function loadScene(index, opts = {}) {
    const sceneData = projectData.scenes[index];
    if (!sceneData) {
        sceneNameDisplay.textContent = projectData.scenes.length ? '' : 'Sin escenas';
        if (projectData.name) projectNameEl.textContent = projectData.name;
        showEmptyState(projectData.scenes.length === 0);
        hideBoot();
        return Promise.resolve(false);
    }
    showEmptyState(false);
    const token = ++sceneLoadToken;

    currentSceneIndex = index;
    sceneNameDisplay.textContent = sceneData.name || sceneData.id;
    if (projectData.name) projectNameEl.textContent = projectData.name;
    updateSceneListActive(index);
    if (window.removeTempHotspot) window.removeTempHotspot();

    const msgTimer = setTimeout(() => showMessage(`Cargando ${sceneData.name || sceneData.id}...`, 0), 250);

    const texP = opts.texture ? Promise.resolve(opts.texture) : fetchSceneTexture(sceneData);
    return texP.then(texture => {
        clearTimeout(msgTimer);
        if (!texture) {
            if (token === sceneLoadToken) showMessage('Error al cargar la escena', 4000);
            hideBoot();
            return false;
        }
        if (token !== sceneLoadToken) { if (!opts.texture) texture.dispose(); return false; }
        if (scene.background && scene.background.isTexture) scene.background.dispose();
        scene.background = texture;
        if (texture.userData?.hi) { scene.background = texture.userData.hi; texture.dispose(); }
        showMessage('');
        applyInitialView(sceneData, opts.view);
        loadInfoText(sceneData.id);

        updateBlueprintFromScene(sceneData);
        if (blueprintContainer?.classList.contains('enabled')) {
            preloadBlueprintImage().catch(err => console.warn('Error loading blueprint image', err));
        }

        renderHotspots();
        updateHotspotPositions();
        document.querySelectorAll('.dx-label').forEach(el => el.remove());
        updateDirectrices();
        updateCommentDisplay(index);
        prefetchNeighbors(sceneData);
        renderVariantBar();
        hideBoot();
        trackScene(sceneData);
        return true;
    });
}

// Carga las 6 caras de una escena (sin mostrarla). null si falla.
function loadCube(urls) {
    return new Promise(res => new THREE.CubeTextureLoader().load(urls, t => res(t), undefined, (err) => { console.error(err); res(null); }));
}
function fetchSceneTexture(sceneData, key = activeVariant(sceneData)) {
    const base = `project/${sceneData.id}/${key}/`;
    // link del cliente: primero la versión liviana (se ve al instante) y después la nítida, que la reemplaza sola
    if (projectData?.lowRes && SERVER_BASE) {
        const loUrls = FACES.map(f => resolveUrl(`${base}lo/${f}.jpg`));
        return loadCube(loUrls).then(lo => {
            if (!lo) return resolveFaceUrls(base).then(loadCube);
            resolveFaceUrls(base).then(loadCube).then(hi => {
                if (!hi) return;
                if (scene.background === lo) { scene.background = hi; lo.dispose(); }
                else lo.userData.hi = hi;          // se aplica cuando esta escena se muestre
            });
            return lo;
        });
    }
    return resolveFaceUrls(base).then(loadCube);
}
// Achica una imagen (lado mayor = max) y la devuelve como JPG
async function shrinkImage(blob, max, quality) {
    try {
        const bmp = await createImageBitmap(blob);
        if (Math.max(bmp.width, bmp.height) <= max * 1.5) { bmp.close?.(); return null; }   // ya es liviana
        const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close?.();
        return await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
    } catch (e) { return null; }
}

// Deja en la memoria del navegador las imágenes de los espacios vinculados,
// así al tocar un vínculo el paso es inmediato (sobre todo en el link del cliente)
const prefetched = new Set();
// ==========================================
// VERSIONES DE UN MISMO ESPACIO
// ==========================================
// scene.variants = [{ key: '1', name: 'Principal' }, { key: '2', name: 'Render IA' }, ...]
// Cada versión vive en project/<escena>/<key>/. La "1" es la de siempre.
const shownVariant = {};   // versión que se está mirando de cada escena (no se guarda)
const variantKeys = s => (s.variants?.length ? s.variants.map(v => v.key) : ['1']);
function activeVariant(s) {
    const k = shownVariant[s.id];
    return k && variantKeys(s).includes(k) ? k : '1';
}
function renderVariantBar() {
    const bar = document.getElementById('variantBar');
    const s = projectData?.scenes?.[currentSceneIndex];
    if (!bar) return;
    bar.innerHTML = '';
    // con la fila Vista abierta se editan las versiones acá mismo
    const edit = !!(s && yawLimitEditing && !readOnly);
    bar.classList.toggle('editing', edit);
    bar.classList.toggle('on', !!(s && (edit || s.variants?.length > 1)));
    if (!s || !(edit || s.variants?.length > 1)) return;
    const cur = activeVariant(s);
    const list = s.variants?.length ? s.variants : [{ key: '1', name: 'Principal' }];
    list.forEach(v => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'vb-chip';
        const t = document.createElement('span');
        t.textContent = v.name || (v.key === '1' ? 'Principal' : `Versión ${v.key}`);
        b.appendChild(t);
        b.classList.toggle('active', v.key === cur);
        b.addEventListener('click', () => switchVariant(v.key));
        if (edit) {
            b.title = 'Doble clic para cambiar el nombre';
            b.addEventListener('dblclick', () => {
                t.contentEditable = 'true'; t.focus();
                document.getSelection()?.selectAllChildren(t);
                const done = () => {
                    t.contentEditable = 'false';
                    if (!s.variants?.length) s.variants = [{ key: '1', name: 'Principal' }];
                    const x = s.variants.find(y => y.key === v.key);
                    if (x) x.name = t.textContent.trim() || x.name;
                    saveToLocalStorage(); renderVariantBar();
                };
                t.addEventListener('blur', done, { once: true });
                t.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); t.blur(); } });
            });
            if (v.key !== '1') {
                const x = document.createElement('i');
                x.className = 'vb-del'; x.textContent = '×'; x.title = 'Quitar esta versión';
                x.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (!await uiAsk({ title: 'Quitar versión', text: `Se quita "${v.name || v.key}" de este espacio.`, okLabel: 'Quitar', danger: true })) return;
                    if (activeVariant(s) === v.key) await switchVariant('1');
                    s.variants = s.variants.filter(y => y.key !== v.key);
                    if (s.variants.length < 2) delete s.variants;
                    forgetScenePaths(`project/${s.id}/${v.key}/`);
                    saveToLocalStorage();
                    renderVariantBar();
                });
                b.appendChild(x);
            }
        }
        bar.appendChild(b);
    });
    if (edit) {
        const add = document.createElement('button');
        add.type = 'button'; add.className = 'vb-add'; add.textContent = '+ Versión';
        add.title = 'Añadir otra versión de este espacio (imagen 360°): SketchUp y render, día y noche…';
        add.addEventListener('click', () => document.getElementById('addVariantInput')?.click());
        bar.appendChild(add);
    }
}
let switchingVariant = false;
async function switchVariant(key) {
    const s = projectData.scenes[currentSceneIndex];
    if (!s || switchingVariant || transitioning || activeVariant(s) === key) return;
    switchingVariant = true;
    try {
        const tex = await fetchSceneTexture(s, key);
        if (!tex || projectData.scenes[currentSceneIndex] !== s) { tex?.dispose(); return; }
        shownVariant[s.id] = key;
        snapshotToOverlay();
        if (scene.background && scene.background.isTexture) scene.background.dispose();
        scene.background = tex;
        const c = transitionCanvas;
        void c.offsetWidth;
        c.style.transition = 'opacity 600ms ease-in-out';
        c.style.opacity = '0';
        setTimeout(() => { if (!transitioning) c.style.display = 'none'; }, 650);
        renderVariantBar();
        if (window.STUDIO_VIEWER) track('recorrido-version', { escena: s.name || s.id, version: s.variants.find(v => v.key === key)?.name || key });
    } finally { switchingVariant = false; }
}
// Lista editable en el panel "Vista"
function renderVariantList() {
    const ul = document.getElementById('variantList');
    const s = projectData?.scenes?.[currentSceneIndex];
    if (!ul || !s) return;
    ul.innerHTML = '';
    const list = s.variants?.length ? s.variants : [{ key: '1', name: 'Principal' }];
    list.forEach(v => {
        const li = document.createElement('li');
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'pm-input';
        inp.value = v.name || '';
        inp.placeholder = v.key === '1' ? 'Principal' : `Versión ${v.key}`;
        inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
        inp.addEventListener('change', () => {
            if (!s.variants?.length) s.variants = [{ key: '1', name: 'Principal' }];
            const t = s.variants.find(x => x.key === v.key);
            if (t) t.name = inp.value.trim() || inp.placeholder;
            saveToLocalStorage();
            renderVariantBar();
        });
        const see = document.createElement('button');
        see.type = 'button'; see.textContent = '👁'; see.title = 'Ver esta versión';
        see.classList.toggle('active', activeVariant(s) === v.key);
        see.addEventListener('click', () => switchVariant(v.key));
        li.append(see, inp);
        if (v.key !== '1') {
            const del = document.createElement('button');
            del.type = 'button'; del.textContent = '×'; del.title = 'Quitar esta versión';
            del.addEventListener('click', async () => {
                if (!await uiAsk({ title: 'Quitar versión', text: `Se quita "${v.name || v.key}" de este espacio.`, okLabel: 'Quitar', danger: true })) return;
                if (activeVariant(s) === v.key) await switchVariant('1');
                s.variants = s.variants.filter(x => x.key !== v.key);
                if (s.variants.length < 2) delete s.variants;
                forgetScenePaths(`project/${s.id}/${v.key}/`);
                saveToLocalStorage();
                renderVariantBar(); renderVariantList();
            });
            li.appendChild(del);
        }
        ul.appendChild(li);
    });
}
async function addVariantFromFile(file) {
    const s = projectData.scenes[currentSceneIndex];
    if (!s || readOnly) return;
    const keys = variantKeys(s).map(Number);
    const key = String(Math.max(...keys) + 1);
    const name = await uiAsk({ title: 'Nueva versión', text: 'Nombre de esta versión (lo ve el cliente):', input: key === '2' ? 'Render' : `Versión ${key}`, okLabel: 'Añadir' });
    if (name === null) return;
    try {
        showMessage('Convirtiendo la imagen 360°...', 0);
        const faces = await equirectToCubemap(file, p => showMessage(`Convirtiendo la imagen 360°... ${Math.round(p * 100)}%`, 0));
        for (const [face, blob] of Object.entries(faces)) await storeImage(`project/${s.id}/${key}/${face}.jpg`, blob);
        if (!s.variants?.length) s.variants = [{ key: '1', name: 'Principal' }];
        s.variants.push({ key, name: name.trim() || `Versión ${key}` });
        saveToLocalStorage();
        showMessage('Versión añadida ✓', 2500);
        await switchVariant(key);
        renderVariantBar(); renderVariantList();
    } catch (e) { console.error(e); showMessage(uploadErrorText(e), 4000); }
}

function prefetchNeighbors(sceneData) {
    const ids = new Set((sceneData.linkHotspots || []).map(h => projectData.scenes[h.targetIndex]?.id).filter(Boolean));
    ids.forEach(id => {
        if (prefetched.has(id)) return;
        prefetched.add(id);
        resolveFaceUrls(`project/${id}/1/`).then(urls => urls.forEach(u => { const i = new Image(); i.src = u; })).catch(() => {});
    });
}

// ==========================================
// TRANSICIONES ENTRE ESCENAS
// ==========================================
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
function tween(ms, fn) {
    return new Promise(res => {
        const t0 = performance.now();
        const step = (now) => {
            const t = Math.min(1, (now - t0) / ms);
            fn(easeInOut(t));
            if (t < 1) requestAnimationFrame(step); else res();
        };
        requestAnimationFrame(step);
    });
}
function shortestAngle(from, to) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
}
// Copia el último frame del visor sobre la capa de transición
function snapshotToOverlay() {
    renderer.render(scene, camera);
    const c = transitionCanvas;
    c.width = renderer.domElement.width;
    c.height = renderer.domElement.height;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0);
    c.style.transition = 'none';
    c.style.opacity = '1';
    c.style.transform = 'scale(1)';
    c.style.filter = 'none';
    c.style.display = 'block';
}

// Navegar a otra escena con el efecto configurado.
//   from: { yaw, pitch } del hotspot clickeado (opcional, para el efecto "acercarse")
// Vista con la que se llega a una escena por un vínculo: se sigue mirando hacia adelante.
// Si no hay vínculo de regreso ni plano alineado, abre con su vista inicial.
function arrivalView(fromScene, toScene, hotspotYaw) {
    if (fromScene === toScene) return undefined;
    // 1) El plano: se conserva el rumbo que marca el ojo
    if (isSceneAligned(fromScene) && isSceneAligned(toScene)) {
        const rad = Math.PI / 180;
        const y0 = s => s.initialViewParameters?.yaw || 0;
        const o = s => (s.planOrientation || 0) * rad;
        const heading = o(fromScene) - (hotspotYaw + Math.PI - y0(fromScene));
        return { yaw: y0(toScene) + o(toScene) - heading, pitch: 0 };
    }
    // 2) Sin plano: el vínculo de regreso marca por dónde se entró, así que se llega de espaldas a él
    //    (el yaw del vínculo está a 180° del de la cámara que lo mira, por eso se usa tal cual)
    const fromIndex = projectData.scenes.indexOf(fromScene);
    const back = (toScene.linkHotspots || []).find(h => h.targetIndex === fromIndex && Number.isFinite(h.yaw));
    return back ? { yaw: back.yaw, pitch: 0 } : undefined;
}

// "Caminar hacia el espacio": un solo movimiento continuo. Con una misma curva de tiempo la cámara
// gira hacia el vínculo y avanza; a mitad de camino la imagen vieja se funde en la nueva, que sigue
// avanzando al mismo ritmo hasta su lugar. Nada se detiene ni arranca de golpe entre medio.
const smooth = t => t * t * t * (t * (t * 6 - 15) + 10);     // arranca y termina suave
function walkTransition(index, from, view, texP, dur, startFov) {
    const y0 = cameraYaw, p0 = cameraPitch;
    const dy = from ? shortestAngle(y0, from.yaw + Math.PI) : 0;   // la cámara mira hacia -Z
    const T = dur * (1 + 0.6 * Math.min(1, Math.abs(dy) / Math.PI));   // más giro, un poco más de tiempo
    const S = 0.45;                         // punto del recorrido donde empieza el fundido
    const Z = g => 1 + 0.4 * g;             // cuánto "se avanza" (aumento de la imagen)
    const c = transitionCanvas;
    let texture = null, failed = false;
    texP.then(t => { texture = t; if (!t) failed = true; });
    return new Promise(resolve => {
        let t0 = performance.now(), switched = false, zS = 1, endFov = startFov, holding = false;
        const frame = async (now) => {
            let p = Math.min(1, (now - t0) / T);
            if (!switched && p >= S) {
                if (failed) { camera.fov = startFov; camera.updateProjectionMatrix(); showMessage('Error al cargar la escena', 4000); return resolve(false); }
                if (!texture) {                 // todavía cargando: se espera en el mismo cuadro
                    holding = true;
                    t0 = now - S * T;
                    return requestAnimationFrame(frame);
                }
                switched = true;
                zS = Z(smooth(S));
                snapshotToOverlay();
                c.style.transition = 'none';
                c.style.transformOrigin = '50% 50%';
                const ok = await loadScene(index, { view, texture });
                if (!ok) { texture.dispose(); return resolve(false); }
                endFov = camera.fov;
                if (holding) t0 = performance.now() - S * T;   // retomar justo donde quedó
                p = S;
            }
            const g = smooth(p);
            if (!switched) {
                const r = smooth(Math.min(1, p / S));           // el giro termina justo al fundir
                cameraYaw = y0 + dy * r;
                cameraPitch = p0 * (1 - r);
                camera.fov = startFov / Z(g);
            } else {
                const f = (p - S) / (1 - S);
                c.style.transform = `scale(${Z(g) / zS})`;       // la vieja sigue avanzando
                c.style.opacity = String(1 - smooth(f));
                camera.fov = endFov * Z(1) / Z(g);              // la nueva llega desde atrás, al mismo ritmo
            }
            camera.updateProjectionMatrix();
            updateCameraRotation();
            if (p < 1) requestAnimationFrame(frame);
            else { camera.fov = endFov; camera.updateProjectionMatrix(); resolve(true); }
        };
        requestAnimationFrame(frame);
    });
}

async function navigateToScene(index, from = null) {
    if (transitioning || !projectData.scenes[index]) return;
    const settings = projectData.settings || {};
    const mode = settings.transition || 'zoom';
    const dur = Math.max(200, Math.min(3000, settings.transitionMs || 900));
    const view = from ? arrivalView(projectData.scenes[currentSceneIndex], projectData.scenes[index], from.yaw) : undefined;
    if (mode === 'none' || !scene.background || index === currentSceneIndex) {
        return loadScene(index, { view });
    }
    transitioning = true;
    document.body.classList.add('transitioning');
    const startFov = camera.fov;
    const target = projectData.scenes[index];
    try {
        // La imagen nueva se carga mientras la cámara gira: no queda la pantalla congelada esperando
        const texP = fetchSceneTexture(target);
        if (mode === 'zoom') {
            const ok = await walkTransition(index, from, view, texP, dur, startFov);
            if (!ok) return;
        } else {
            const texture = await texP;
            if (!texture) { showMessage('Error al cargar la escena', 4000); return; }
            snapshotToOverlay();
            const ok = await loadScene(index, { view, texture });
            if (!ok) { texture.dispose(); return; }
            const c = transitionCanvas;
            void c.offsetWidth;
            c.style.transition = `opacity ${dur}ms ease-in-out`;
            c.style.opacity = '0';
            await new Promise(r => setTimeout(r, dur));
        }
    } finally {
        transitionCanvas.style.display = 'none';
        document.body.classList.remove('transitioning');
        transitioning = false;
        touchedNow();   // al llegar, se espera antes de girar solo
    }
}
window.loadScene = (i) => navigateToScene(i);
window.navigateToScene = navigateToScene;

// ==========================================
// BLOQUE 7: PANELES LATERALES Y EDICIÓN DE NOMBRES
// ==========================================
function closeAllPanels() {
    window.hidePlanPreview?.();
    document.getElementById('fileMenu')?.classList.remove('enabled');
    document.getElementById('fileBtn')?.classList.remove('enabled');
    // también los paneles flotantes de configuración: nunca quedan dos cosas encimadas
    document.getElementById('settingsPanel')?.classList.remove('enabled');
    document.getElementById('settingsBtn')?.classList.remove('enabled');
    if (typeof openYawLimitPanel === 'function' && document.getElementById('yawLimitPanel')?.classList.contains('enabled')) openYawLimitPanel(false);
    sceneListEl.classList.remove('enabled');
    sceneListToggle.classList.remove('enabled');
    document.getElementById('addScenesBtn')?.classList.remove('enabled');
    if (blueprintContainer) blueprintContainer.classList.remove('enabled');
    if (blueprintToggle) blueprintToggle.classList.remove('enabled');
    document.getElementById('planEmptyPanel')?.classList.remove('enabled');
    document.getElementById('addPlanBtn')?.classList.remove('enabled');
    document.getElementById('replacePlanBtn')?.classList.remove('enabled');
    infoTextContainer.classList.remove('enabled');
    infoGeneralBtn?.classList.remove('enabled');
    document.getElementById('addInfoBtn')?.classList.remove('enabled');
    document.getElementById('infoStyleBtn')?.classList.remove('enabled');
    document.getElementById('infoStylePanel')?.classList.remove('enabled');
    document.getElementById('addCommentBtn')?.classList.remove('enabled');
    document.getElementById('commentEditPanel')?.classList.remove('enabled');
    if (blueprintConfigToggle) blueprintConfigToggle.classList.remove('enabled');
    if (blueprintControls) blueprintControls.classList.remove('enabled');
    if (blueprintEyeBtn) blueprintEyeBtn.classList.remove('enabled');
    if (blueprintAreaBtn) blueprintAreaBtn.classList.remove('enabled');
    document.getElementById('blueprintLinkBtn')?.classList.remove('enabled');
    window.setPlanLinkMode?.(false);
}

function toggleSceneList() {
    const was = sceneListEl.classList.contains('enabled');
    closeAllPanels();
    if (!was) {
        sceneListEl.classList.add('enabled');
        sceneListToggle.classList.add('enabled');
        document.getElementById('addScenesBtn')?.classList.add('enabled');
    }
}

function toggleBlueprint() {
    const was = blueprintContainer?.classList.contains('enabled');
    const emptyWas = document.getElementById('planEmptyPanel')?.classList.contains('enabled');
    closeAllPanels();
    // Todavía sin planos: panel con el botón para cargar el primero
    if (!projectData.levels?.length && !readOnly && !document.body.classList.contains('presentation')) {
        if (!emptyWas) {
            document.getElementById('planEmptyPanel')?.classList.add('enabled');
            blueprintToggle?.classList.add('enabled');
        }
        return;
    }
    if (!was) {
        const open = () => {
            blueprintContainer.classList.add('enabled');
            blueprintToggle.classList.add('enabled');
            blueprintConfigToggle.classList.add('enabled');
            if (blueprintEyeBtn) blueprintEyeBtn.classList.add('enabled');
            if (blueprintAreaBtn) blueprintAreaBtn.classList.add('enabled');
            document.getElementById('blueprintLinkBtn')?.classList.add('enabled');
            document.getElementById('addPlanBtn')?.classList.add('enabled');
            document.getElementById('replacePlanBtn')?.classList.add('enabled');
        };
        preloadBlueprintImage().then(() => { open(); updateBlueprintRotation(); window.renderPlanScenes?.(); })
            .catch(() => showMessage(projectData.levels?.length ? 'No se pudo cargar el plano' : 'Este proyecto todavía no tiene planos', 3000));
    } else {
        if (blueprintConfigToggle) blueprintConfigToggle.classList.remove('enabled');
        if (blueprintEyeBtn) blueprintEyeBtn.classList.remove('enabled');
    }
}

function toggleInfoText() {
    const was = infoGeneralBtn?.classList.contains('enabled');
    closeAllPanels();
    if (!was) {
        infoGeneralBtn?.classList.add('enabled');
        document.getElementById('addInfoBtn')?.classList.add('enabled');
        document.getElementById('infoStyleBtn')?.classList.add('enabled');
        document.getElementById('addCommentBtn')?.classList.add('enabled');
    }
}

function editProjectName() {
    if (readOnly) return;
    const currentName = projectData.name || 'Proyecto sin nombre';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentName;
    input.className = 'project-name-input';
    projectNameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;   // Enter/Escape + blur no deben ejecutar dos veces
    const finishEdit = (save) => {
        if (done) return;
        done = true;
        if (save) {
            const newName = input.value.trim();
            if (newName && newName !== currentName) {
                projectData.name = newName;
                projectNameEl.textContent = newName;
                saveToLocalStorage();
                showMessage('Nombre del proyecto actualizado', 1500);
            }
        }
        input.replaceWith(projectNameEl);
    };
    input.addEventListener('blur', () => finishEdit(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finishEdit(true);
        if (e.key === 'Escape') finishEdit(false);
    });
}

function editCurrentSceneName() {
    if (readOnly) return;
    const scene = projectData.scenes[currentSceneIndex];
    if (!scene) return;
    const currentName = scene.name || scene.id;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentName;
    input.className = 'scene-name-input';
    sceneNameDisplay.replaceWith(input);
    input.focus();
    input.select();
    let done = false;   // Enter/Escape + blur no deben ejecutar dos veces
    const finishEdit = (save) => {
        if (done) return;
        done = true;
        if (save) {
            const newName = input.value.trim();
            if (newName && newName !== currentName) {
                scene.name = newName;
                sceneNameDisplay.textContent = newName;
                saveToLocalStorage();
                populateSceneList();
                renderHotspots();
                showMessage(`Escena renombrada a "${newName}"`, 1500);
            }
        }
        input.replaceWith(sceneNameDisplay);
    };
    input.addEventListener('blur', () => finishEdit(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finishEdit(true);
        if (e.key === 'Escape') finishEdit(false);
    });
}

// ==========================================
// LISTA DE ESCENAS (CON SELECTOR DE NIVEL)
// ==========================================
function populateSceneList() {
    sceneListUl.innerHTML = '';
    const levelsList = projectData.levels || [];

    projectData.scenes.forEach((s, idx) => {
        const li = document.createElement('li');
        li.className = 'scene';
        if (idx === currentSceneIndex) li.classList.add('current');
        // Eliminar escena (X a la izquierda)
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'scene-delete-btn';
        deleteBtn.textContent = '×';
        deleteBtn.title = 'Eliminar escena';
        deleteBtn.setAttribute('aria-label', `Eliminar ${s.name || s.id}`);
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteScene(idx);
        });

        // Orden: se arrastra desde ⠿ o se escribe el número
        const handle = document.createElement('span');
        handle.className = 'scene-drag';
        handle.textContent = '⠿';
        handle.title = 'Arrastrá para cambiar el orden';
        handle.addEventListener('click', e => e.stopPropagation());
        handle.addEventListener('pointerdown', e => startSceneDrag(e, li, idx));
        const num = document.createElement('input');
        num.className = 'scene-number';
        num.type = 'text';
        num.inputMode = 'numeric';
        num.value = idx + 1;
        num.title = 'Escribí la posición nueva y Enter';
        num.setAttribute('aria-label', `Posición de ${s.name || s.id}`);
        num.addEventListener('click', e => e.stopPropagation());
        num.addEventListener('focus', () => num.select());
        num.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Enter') num.blur();
            if (e.key === 'Escape') { num.value = idx + 1; num.blur(); }
        });
        num.addEventListener('blur', () => {
            const n = parseInt(num.value, 10);
            num.value = idx + 1;
            if (n >= 1) moveScene(s, n - 1);
        });

        const nameContainer = document.createElement('div');
        nameContainer.className = 'scene-name-wrap';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = s.name || s.id;
        nameSpan.className = 'scene-name-text';
        nameSpan.title = s.name || s.id;

        const editIcon = document.createElement('img');
        editIcon.src = 'img/pencil.png';
        editIcon.alt = 'Editar';
        editIcon.className = 'scene-edit-icon';
        editIcon.title = 'Editar nombre';
        editIcon.style.width = '14px';
        editIcon.style.height = '14px';
        editIcon.style.cursor = 'pointer';
        editIcon.addEventListener('click', (e) => {
            e.stopPropagation();
            editSceneName(idx, nameSpan);
        });

        const replaceIcon = document.createElement('img');
        replaceIcon.src = 'img/restore.png';
        replaceIcon.alt = 'Reemplazar';
        replaceIcon.className = 'scene-edit-icon';
        replaceIcon.title = 'Reemplazar imágenes de la escena';
        replaceIcon.style.width = '14px';
        replaceIcon.style.height = '14px';
        replaceIcon.style.cursor = 'pointer';
        replaceIcon.style.opacity = '0.6';
        replaceIcon.addEventListener('mouseover', () => replaceIcon.style.opacity = '1');
        replaceIcon.addEventListener('mouseout',  () => replaceIcon.style.opacity = '0.6');
        replaceIcon.addEventListener('click', (e) => {
            e.stopPropagation();
            openReplaceSceneModal(idx);
        });

        nameContainer.appendChild(nameSpan);
        nameContainer.appendChild(editIcon);
        nameContainer.appendChild(replaceIcon);

        const levelSelect = document.createElement('select');
        levelSelect.className = 'scene-level-select';
        levelSelect.title = 'Plano asociado a esta escena';
        levelSelect.style.backgroundColor = 'rgba(0,0,0,0.6)';
        levelSelect.style.color = 'white';
        levelSelect.style.border = '1px solid #ffaa00';
        levelSelect.style.borderRadius = '12px';
        levelSelect.style.padding = '4px 8px';
        levelSelect.style.fontSize = '11px';
        levelSelect.style.cursor = 'pointer';
        levelSelect.style.outline = 'none';

        levelsList.forEach((levelFile, levelIdx) => {
            const option = document.createElement('option');
            option.value = levelIdx;
            option.textContent = levelFile.replace(/\.(png|jpe?g|webp)$/i, '').replace(/_/g, ' ');
            if (s.level === levelIdx) option.selected = true;
            levelSelect.appendChild(option);
        });

        if (levelsList.length === 0) {
            const option = document.createElement('option');
            option.value = 0;
            option.textContent = 'nivel_1';
            levelSelect.appendChild(option);
            if (s.level === undefined || s.level === 0) option.selected = true;
        }

        levelSelect.addEventListener('change', (e) => {
            e.stopPropagation();
            const newLevel = parseInt(levelSelect.value, 10);
            if (s.level !== newLevel) {
                s.level = newLevel;
                saveToLocalStorage();
                const levelName = levelSelect.options[levelSelect.selectedIndex].text;
                showMessage(`Nivel "${levelName}" asignado a "${s.name || s.id}"`, 2000);
                if (idx === currentSceneIndex) {
                    updateBlueprintFromScene(s);
                    preloadBlueprintImage()
                        .then(() => {
                            if (window.updateBlueprintDotPosition) {
                                const pos = s.planPosition || { x: 0.5, y: 0.5 };
                                window.updateBlueprintDotPosition(pos.x, pos.y);
                            }
                            showMessage(`Plano cambiado a "${levelName}"`, 1500);
                        })
                        .catch(() => showMessage(`Error: No se pudo cargar el nivel "${levelName}"`, 3000));
                }
            }
        });

        if (readOnly) levelSelect.disabled = true;
        if (!readOnly) li.append(deleteBtn, handle, num);
        li.appendChild(nameContainer);
        // con un solo plano no hay nada para elegir
        if (levelsList.length > 1) li.appendChild(levelSelect);

        li.addEventListener('mouseenter', () => {
            if (draggingScene) return;
            if (window.showThumbnailForScene) window.showThumbnailForScene(s.id, li);
        });
        li.addEventListener('mouseleave', () => {
            if (window.hideThumbnail) window.hideThumbnail();
        });
        li.addEventListener('click', (e) => {
            if (e.target === levelSelect || editIcon.contains(e.target) || replaceIcon.contains(e.target) || e.target.closest?.('input')) return;
            closeAllPanels();
            if (window.hideThumbnail) window.hideThumbnail();
            navigateToScene(idx);
        });

        sceneListUl.appendChild(li);
    });
}

// ==========================================
// ORDENAR ESCENAS
// ==========================================
let draggingScene = false;

function moveScene(sceneObj, to) {
    const from = projectData.scenes.indexOf(sceneObj);
    to = Math.max(0, Math.min(to, projectData.scenes.length - 1));
    if (from < 0 || from === to) return;
    if (readOnly || transitioning || addingScenes) { populateSceneList(); return; }
    closeSceneUndo();
    window.hideThumbnail?.();
    window.removeTempHotspot?.();
    const before = [...projectData.scenes];
    projectData.scenes.splice(from, 1);
    projectData.scenes.splice(to, 0, sceneObj);
    // Los vínculos guardan el número de escena: se actualizan para que sigan yendo al mismo lugar
    const newIndex = before.map(s => projectData.scenes.indexOf(s));
    projectData.scenes.forEach(s => (s.linkHotspots || []).forEach(h => {
        if (newIndex[h.targetIndex] !== undefined) h.targetIndex = newIndex[h.targetIndex];
    }));
    currentSceneIndex = newIndex[currentSceneIndex] ?? 0;
    updateBlueprintFromScene(projectData.scenes[currentSceneIndex], currentSceneIndex);
    renderHotspots();
    const scroll = sceneListEl.scrollTop;
    populateSceneList();
    sceneListEl.scrollTop = scroll;
    saveToLocalStorage();
}

function startSceneDrag(e, li, idx) {
    if (readOnly || draggingScene || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    const sceneObj = projectData.scenes[idx];
    draggingScene = true;
    window.hideThumbnail?.();
    li.classList.add('dragging');
    let y = e.clientY;
    // Se corren las filas vecinas (no la arrastrada), así el dedo no pierde el elemento
    const reorder = () => {
        let sib;
        while ((sib = li.nextElementSibling) && y > sib.getBoundingClientRect().top + sib.offsetHeight / 2 - li.offsetHeight / 2 + 1 && y > li.getBoundingClientRect().bottom) li.before(sib);
        while ((sib = li.previousElementSibling) && y < li.getBoundingClientRect().top) li.after(sib);
    };
    const timer = setInterval(() => {
        const r = sceneListEl.getBoundingClientRect();
        if (y < r.top + 36) sceneListEl.scrollTop -= 10;
        else if (y > r.bottom - 36) sceneListEl.scrollTop += 10;
        else return;
        reorder();
    }, 16);
    const move = ev => { if (ev.pointerId === e.pointerId) { y = ev.clientY; reorder(); } };
    const finish = ev => {
        if (ev.pointerId !== e.pointerId) return;
        clearInterval(timer);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        draggingScene = false;
        li.classList.remove('dragging');
        const to = [...sceneListUl.children].indexOf(li);
        if (ev.type === 'pointerup' && to >= 0 && li.isConnected) moveScene(sceneObj, to);
        else populateSceneList();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
}

// ==========================================
// ELIMINAR ESCENA (con opción de deshacer)
// ==========================================
let pendingSceneUndo = null;

function closeSceneUndo() {
    if (!pendingSceneUndo) return;
    clearTimeout(pendingSceneUndo.timer);
    pendingSceneUndo.toast.remove();
    pendingSceneUndo = null;
}

// Muestra la escena idx después de cambiar la lista; sin escenas, deja el visor vacío
function refreshAfterSceneChange(idx) {
    currentSceneIndex = Math.max(0, Math.min(idx, projectData.scenes.length - 1));
    if (!projectData.scenes.length) {
        sceneLoadToken++;   // descarta una carga en curso
        if (scene.background && scene.background.isTexture) scene.background.dispose();
        scene.background = null;
        document.querySelectorAll('.dx-label').forEach(el => el.remove());
        updateDirectrices();
        updateCommentDisplay(0);
        closeAllPanels();
    }
    renderHotspots();
    loadScene(currentSceneIndex);
}

function deleteScene(idx) {
    const removed = projectData.scenes[idx];
    if (!removed || readOnly || transitioning || addingScenes) return;
    closeSceneUndo();
    window.hideThumbnail?.();
    const project = projectData;
    const wasCurrent = idx === currentSceneIndex;
    project.scenes.splice(idx, 1);

    // Los vínculos guardan el número de escena: se quitan los que iban a la eliminada y se corren los demás
    const removedLinks = [];
    project.scenes.forEach(s => {
        s.linkHotspots = (s.linkHotspots || []).filter(h => {
            if (h.targetIndex === idx) { removedLinks.push([s.id, h]); return false; }
            if (h.targetIndex > idx) h.targetIndex--;
            return true;
        });
    });
    (removed.linkHotspots || []).forEach(h => { if (h.targetIndex > idx) h.targetIndex--; });

    if (wasCurrent) refreshAfterSceneChange(idx);
    else {
        if (idx < currentSceneIndex) currentSceneIndex--;
        updateBlueprintFromScene(project.scenes[currentSceneIndex]);
        renderHotspots();
    }
    populateSceneList();
    saveToLocalStorage();

    const toast = document.createElement('div');
    toast.id = 'sceneUndoToast';
    const label = document.createElement('span');
    label.textContent = `Se eliminó "${removed.name || removed.id}"`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Deshacer';
    toast.append(label, btn);
    document.body.appendChild(toast);

    let undone = false;
    // si no se deshace, su render en Drive pasa a Renders/_descartados (así no vuelve a aparecer como nuevo)
    setTimeout(() => { if (!undone && projectData === project && !project.scenes.some(s => s.id === removed.id)) discardRendersOf(removed.id); }, 10500);
    btn.addEventListener('click', () => {
        if (transitioning || addingScenes) return;
        undone = true;
        closeSceneUndo();
        if (projectData !== project) { showMessage('El proyecto cambió: ya no se puede deshacer', 3000); return; }
        const at = Math.min(idx, project.scenes.length);
        project.scenes.forEach(s => s.linkHotspots.forEach(h => { if (h.targetIndex >= at) h.targetIndex++; }));
        (removed.linkHotspots || []).forEach(h => { if (h.targetIndex >= at) h.targetIndex++; });
        project.scenes.splice(at, 0, removed);
        removedLinks.forEach(([sid, h]) => {
            h.targetIndex = at;
            project.scenes.find(s => s.id === sid)?.linkHotspots.push(h);
        });
        if (wasCurrent) refreshAfterSceneChange(at);
        else {
            if (at <= currentSceneIndex) currentSceneIndex++;
            updateBlueprintFromScene(project.scenes[currentSceneIndex]);
            renderHotspots();
        }
        populateSceneList();
        saveToLocalStorage();
    });

    pendingSceneUndo = { toast, timer: setTimeout(closeSceneUndo, 10000) };
}

function editSceneName(sceneIndex, nameSpan) {
    const scene = projectData.scenes[sceneIndex];
    if (!scene) return;
    const currentName = scene.name || scene.id;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentName;
    input.className = 'scene-list-input';
    nameSpan.replaceWith(input);
    // el clic para ubicar el cursor no tiene que abrir la escena
    ['click', 'mousedown', 'pointerdown', 'dblclick'].forEach(t => input.addEventListener(t, e => e.stopPropagation()));
    input.focus();
    input.select();
    let done = false;   // Enter/Escape + blur no deben ejecutar dos veces
    const finishEdit = (save) => {
        if (done) return;
        done = true;
        if (save) {
            const newName = input.value.trim();
            if (newName && newName !== currentName) {
                scene.name = newName;
                nameSpan.textContent = newName;
                if (sceneIndex === currentSceneIndex) sceneNameDisplay.textContent = newName;
                saveToLocalStorage();
                populateSceneList();
                renderHotspots();
                showMessage(`Escena renombrada a "${newName}"`, 1500);
            }
        }
        input.replaceWith(nameSpan);
    };
    input.addEventListener('blur', () => finishEdit(true));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finishEdit(true);
        if (e.key === 'Escape') finishEdit(false);
    });
}

function updateSceneListActive(idx) {
    document.querySelectorAll('#sceneList .scene').forEach((item, i) => {
        item.classList.toggle('current', i === idx);
    });
}

// ==========================================
// REEMPLAZAR ESCENA
// ==========================================
let replaceSceneIndex = null;
let replaceSceneMode = 'cubemap';
let replaceSceneFiles = null;   // File objects
let replaceEquirectFile = null;

function openReplaceSceneModal(idx) {
    replaceSceneIndex = idx;
    replaceSceneMode = 'cubemap';
    replaceSceneFiles = null;
    replaceEquirectFile = null;
    const scene = projectData.scenes[idx];
    document.getElementById('replaceSceneTitle').textContent = scene.name || scene.id;
    document.getElementById('replaceSceneModal').classList.add('open');
    document.getElementById('rSceneProgress').style.display = 'none';
    document.getElementById('rCubemapPreview').style.display = 'none';
    document.getElementById('rCubemapPreview').innerHTML = '';
    document.getElementById('rEquirectPreview').style.display = 'none';
    document.querySelectorAll('#replaceSceneModal .pm-type-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.rmode === 'cubemap'));
    document.getElementById('rMode-cubemap').style.display = '';
    document.getElementById('rMode-equirect').style.display = 'none';
}
function closeReplaceSceneModal() {
    document.getElementById('replaceSceneModal').classList.remove('open');
    replaceSceneIndex = null;
}

function setReplaceMode(mode) {
    replaceSceneMode = mode;
    document.querySelectorAll('#replaceSceneModal .pm-type-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.rmode === mode));
    document.getElementById('rMode-cubemap').style.display  = mode === 'cubemap'  ? '' : 'none';
    document.getElementById('rMode-equirect').style.display = mode === 'equirect' ? '' : 'none';
}

function processReplaceCubemap(fileList) {
    const files = Array.from(fileList).filter(f => f.type.startsWith('image/'));
    const faces = parseCubemapFolder(files);
    replaceSceneFiles = faces;
    // Show mini preview
    const preview = document.getElementById('rCubemapPreview');
    preview.innerHTML = '';
    const faceOrder = ['right','left','up','down','front','back'];
    const missing = faceOrder.filter(f => !faces[f]);
    const chips = document.createElement('div');
    chips.className = 'pm-file-list';
    faceOrder.forEach(face => {
        const chip = document.createElement('div');
        chip.className = `pm-file-chip ${faces[face] ? 'ok' : 'warn'}`;
        chip.textContent = faces[face] ? `✓ ${face}` : `✗ ${face}`;
        chips.appendChild(chip);
    });
    preview.appendChild(chips);
    if (missing.length) {
        const warn = document.createElement('p');
        warn.className = 'pm-hint';
        warn.style.color = '#ffcc66';
        warn.textContent = `⚠ Faltan: ${missing.join(', ')}`;
        preview.appendChild(warn);
    }
    preview.style.display = '';
}

function processReplaceEquirect(file) {
    replaceEquirectFile = file;
    const url = URL.createObjectURL(file);
    const img = document.getElementById('rEquirectImg');
    const info = document.getElementById('rEquirectInfo');
    img.src = url;
    img.onload = () => {
        const ratio = img.naturalWidth / img.naturalHeight;
        const ok = Math.abs(ratio - 2) < 0.15;
        info.textContent = `${img.naturalWidth}×${img.naturalHeight}px · ratio ${ratio.toFixed(2)}:1 ${ok ? '✓' : '⚠ se esperaba 2:1'}`;
        info.style.color = ok ? '#88ffaa' : '#ffcc66';
    };
    document.getElementById('rEquirectPreview').style.display = '';
}

async function confirmReplaceScene() {
    if (replaceSceneIndex === null) return;
    const scene = projectData.scenes[replaceSceneIndex];
    const base = `project/${scene.id}/1/`;

    if (replaceSceneMode === 'cubemap' && !replaceSceneFiles) { showMessage('Seleccioná las imágenes primero', 2000); return; }
    if (replaceSceneMode === 'equirect' && !replaceEquirectFile) { showMessage('Seleccioná una imagen primero', 2000); return; }

    if (replaceSceneMode === 'cubemap') {
        const missing = FACE_NAMES.filter(f => !replaceSceneFiles[f]);
        if (missing.length) { showMessage(`Faltan caras: ${missing.join(', ')}`, 3000); return; }
    }

    const fillEl = document.getElementById('rSceneProgressFill');
    const statusEl = document.getElementById('rSceneStatus');
    document.getElementById('rSceneProgress').style.display = '';
    fillEl.style.width = '10%';
    const idxAtStart = replaceSceneIndex;

    try {
        let faceBlobs;
        if (replaceSceneMode === 'cubemap') {
            faceBlobs = replaceSceneFiles;
        } else {
            statusEl.textContent = 'Convirtiendo equirectangular...';
            faceBlobs = await equirectToCubemap(replaceEquirectFile, (p) => {
                fillEl.style.width = `${10 + p * 40}%`;
            });
        }
        // Borrar referencias anteriores de esta escena recién ahora (si algo falla antes, queda la vieja)
        forgetScenePaths(base);
        let i = 0;
        for (const [face, file] of Object.entries(faceBlobs)) {
            const ext = (file.name ? file.name.split('.').pop() : 'jpg').toLowerCase();
            statusEl.textContent = Cloud.isCloud() ? `Subiendo ${face} (${i + 1}/6)...` : 'Guardando imágenes...';
            await storeImage(`${base}${face}.${ext}`, file);
            fillEl.style.width = `${50 + (++i / 6) * 45}%`;
        }

        fillEl.style.width = '100%';
        statusEl.textContent = '¡Reemplazado!';
        saveToLocalStorage();

        setTimeout(() => {
            closeReplaceSceneModal();
            // Si es la escena activa, recargarla (replaceSceneIndex ya se limpió al cerrar)
            if (idxAtStart === currentSceneIndex) loadScene(currentSceneIndex);
            showMessage(`"${scene.name || scene.id}" actualizada ✓`, 3000);
        }, 400);

    } catch(err) {
        console.error(err);
        showMessage(uploadErrorText(err), 4000);
        document.getElementById('rSceneProgress').style.display = 'none';
    }
}

function initReplaceSceneModal() {
    document.getElementById('replaceSceneModalClose')?.addEventListener('click', closeReplaceSceneModal);
    document.getElementById('replaceSceneModalClose2')?.addEventListener('click', closeReplaceSceneModal);
    document.getElementById('replaceSceneModal')?.addEventListener('click', (e) => {
        if (e.target === document.getElementById('replaceSceneModal')) closeReplaceSceneModal();
    });
    document.querySelectorAll('#replaceSceneModal .pm-type-btn').forEach(btn => {
        btn.addEventListener('click', () => setReplaceMode(btn.dataset.rmode));
    });

    const cubemapDZ = document.getElementById('rCubemapDZ');
    const cubemapInput = document.getElementById('rCubemapInput');
    cubemapDZ?.addEventListener('click', () => cubemapInput.click());
    cubemapInput?.addEventListener('change', (e) => { if (e.target.files.length) processReplaceCubemap(e.target.files); });
    cubemapDZ?.addEventListener('dragover', (e) => { e.preventDefault(); cubemapDZ.classList.add('drag-over'); });
    cubemapDZ?.addEventListener('dragleave', () => cubemapDZ.classList.remove('drag-over'));
    cubemapDZ?.addEventListener('drop', (e) => {
        e.preventDefault(); cubemapDZ.classList.remove('drag-over');
        if (e.dataTransfer.files.length) processReplaceCubemap(e.dataTransfer.files);
    });

    const equirectDZ = document.getElementById('rEquirectDZ');
    const equirectInput = document.getElementById('rEquirectInput');
    equirectDZ?.addEventListener('click', () => equirectInput.click());
    equirectInput?.addEventListener('change', (e) => { if (e.target.files[0]) processReplaceEquirect(e.target.files[0]); });
    equirectDZ?.addEventListener('dragover', (e) => { e.preventDefault(); equirectDZ.classList.add('drag-over'); });
    equirectDZ?.addEventListener('dragleave', () => equirectDZ.classList.remove('drag-over'));
    equirectDZ?.addEventListener('drop', (e) => {
        e.preventDefault(); equirectDZ.classList.remove('drag-over');
        const f = e.dataTransfer.files[0];
        if (f && f.type.startsWith('image/')) processReplaceEquirect(f);
    });

    document.getElementById('rSceneConfirmBtn')?.addEventListener('click', confirmReplaceScene);
}



let addScenesMode = 'project';
let detectedLevels = [];
let detectedScenes = []; // [{ id, name, files: {right,left,...}, equirectFile, type }]

function openAddScenesModal() {
    if (readOnly) return;
    document.getElementById('addScenesModal').classList.add('open');
    detectedScenes = [];
    detectedLevels = [];
    // En el celular no se pueden elegir carpetas: se abre en imágenes 360°
    const phone = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
    setAddScenesMode(phone ? 'equirect' : 'project');
    document.getElementById('asProjectPreview').style.display = 'none';
    document.getElementById('asProjectPreview').innerHTML = '';
    document.getElementById('asSinglePreview').style.display = 'none';
    document.getElementById('asSinglePreview').innerHTML = '';
    document.getElementById('asEquirectPreview').style.display = 'none';
    document.getElementById('asScenesProgress').style.display = 'none';
}
function closeAddScenesModal() {
    if (!addingScenes) pendingSourceUpload = false;
    document.getElementById('addScenesModal').classList.remove('open');
    detectedScenes = [];
}

function setAddScenesMode(mode) {
    addScenesMode = mode;
    document.querySelectorAll('#addScenesModal .pm-type-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.mode === mode);
    });
    ['project','single','equirect'].forEach(m => {
        const el = document.getElementById(`asMode-${m}`);
        if (el) el.style.display = m === mode ? '' : 'none';
    });
    // La carpeta se añade sola: el botón "Añadir" queda para escena suelta y 360° suelta
    const btn = document.getElementById('asScenesConfirmBtn');
    if (btn) btn.style.display = mode === 'project' ? 'none' : '';
}

// Detecta el nombre de cara desde el nombre de archivo
function detectFace(filename) {
    const n = filename.toLowerCase().replace(/\.(jpg|jpeg|png|webp)$/, '');
    if (/right|_r$|_px/.test(n))           return 'right';
    if (/left|_l$|_nx/.test(n))            return 'left';
    if (/up|top|_u$|_py/.test(n))          return 'up';
    if (/down|bottom|_d$|_ny/.test(n))     return 'down';
    if (/front|forward|_f$|_pz/.test(n))   return 'front';
    if (/back|rear|_b$|_nz/.test(n))       return 'back';
    return null;
}

// Parsea los archivos de una carpeta de escena y devuelve las caras encontradas
function parseCubemapFolder(files) {
    const faces = {};
    const unmatched = [];
    for (const f of files) {
        if (!f.type.startsWith('image/')) continue;
        const face = detectFace(f.name);
        if (face && !faces[face]) faces[face] = f;
        else if (!face) unmatched.push(f);
    }
    // Asignar los no detectados en orden si faltan caras
    const faceOrder = ['right','left','up','down','front','back'];
    let ui = 0;
    for (const face of faceOrder) {
        if (!faces[face] && ui < unmatched.length) faces[face] = unmatched[ui++];
    }
    return faces;
}

// Genera un object URL para thumbnail (front o primera cara disponible)
function makeFaceThumbURL(faces) {
    const f = faces['front'] || faces['right'] || Object.values(faces)[0];
    if (!f) return null;
    return URL.createObjectURL(f);
}

// Procesar carpeta completa de proyecto

// Nombre del espacio a partir del nombre de archivo o carpeta ("Living_360.jpg" → "Living")
function cleanSceneName(name) {
    return String(name || '')
        .replace(/\.[^.\/]+$/, '')
        .replace(/[_\s-]+360(_[a-z_]+)?$/i, '')
        .replace(/_/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'Escena';
}
window.cleanSceneName = cleanSceneName;

// opts.container: dónde mostrar las escenas detectadas · opts.auto: añadirlas sin esperar el clic
async function processProjectFolder(fileList, opts = {}) {
    const container = opts.container || 'asProjectPreview';
    const auto = opts.auto !== false;
    const files = Array.from(fileList);
    // Planos: cualquier imagen dentro de una carpeta "niveles" / "planos"
    detectedLevels = files.filter(f => {
        const parts = (f.webkitRelativePath || f.name).toLowerCase().split('/');
        return /\.(png|jpe?g|webp)$/i.test(f.name) && parts.slice(0, -1).some(p => p === 'niveles' || p === 'planos');
    });
    // Agrupar por primer segmento de ruta relativa
    const folders = {};
    for (const f of files) {
        const parts = (f.webkitRelativePath || f.name).split('/');
        if (parts.slice(0, -1).some(p => /^(niveles|planos)$/i.test(p))) continue;
        // Estructura esperada: project/escenaN/1/face.jpg o escenaN/1/face.jpg
        // Detectar el segmento que parece ID de escena
        let sceneId = null;
        for (let i = 0; i < parts.length - 1; i++) {
            // Si el siguiente segmento es '1' o similar, este es el sceneId
            if (/^\d+$/.test(parts[i + 1]) || parts[i + 1] === '1') {
                sceneId = parts[i];
                break;
            }
        }
        if (!sceneId) continue;
        if (!folders[sceneId]) folders[sceneId] = [];
        folders[sceneId].push(f);
    }

    detectedScenes = [];
    for (const [sceneId, sceneFiles] of Object.entries(folders)) {
        const faces = parseCubemapFolder(sceneFiles);
        const faceCount = Object.keys(faces).length;
        detectedScenes.push({
            id: sceneId,
            name: sceneId.replace(/_/g, ' '),
            faces,
            faceCount,
            type: 'cubemap'
        });
    }

    // Ordenar por id natural
    detectedScenes.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    renderScenePreviewCards(container);
    if (detectedLevels.length) {
        const p = document.createElement('p');
        p.className = 'pm-hint';
        p.style.textAlign = 'center';
        p.textContent = `+ ${detectedLevels.length} plano${detectedLevels.length !== 1 ? 's' : ''}: ${detectedLevels.map(f => f.name).join(', ')}`;
        document.getElementById(container).appendChild(p);
    }
    // Nombre del proyecto desde la carpeta ("MJV 360 Studio - Casa DA" → "Casa DA") si todavía no tiene uno
    const rootName = ((files[0] && (files[0].webkitRelativePath || '')) || '').split('/')[0];
    if (rootName && /^(proyecto nuevo|mjv studio|proyecto sin nombre)?$/i.test((projectData.name || '').trim())) {
        const nm = rootName.replace(/^MJV 360 Studio\s*-\s*/i, '').trim();
        if (nm && nm !== rootName || /^MJV 360 Studio\s*-/i.test(rootName)) {
            projectData.name = nm || rootName;
            projectNameEl.textContent = projectData.name;
        }
    }
    // Elegir la carpeta alcanza: las escenas válidas se añaden solas
    const valid = detectedScenes.some(s => s.type === 'equirect' || s.faceCount >= 6) || detectedLevels.length;
    if (auto && valid && !readOnly) {
        await new Promise(r => setTimeout(r, 400));
        confirmAddScenes();
    } else if (!valid) {
        showMessage('No encontré escenas en esa carpeta. Elegí la carpeta "MJV 360 Studio - …" completa.', 4500);
    }
}

// Arrastrar una CARPETA: el navegador solo entrega la carpeta; se recorre por dentro
async function filesFromDrop(dt) {
    const items = Array.from(dt.items || []).map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!items.length) return Array.from(dt.files || []);
    const out = [];
    const readAll = (reader) => new Promise((res, rej) => {
        const acc = [];
        const next = () => reader.readEntries(batch => { if (!batch.length) res(acc); else { acc.push(...batch); next(); } }, rej);
        next();
    });
    const walk = async (entry, path) => {
        if (entry.isFile) {
            const f = await new Promise((res, rej) => entry.file(res, rej));
            const file = new File([f], f.name, { type: f.type, lastModified: f.lastModified });
            Object.defineProperty(file, 'webkitRelativePath', { value: path + f.name });
            out.push(file);
        } else if (entry.isDirectory) {
            if (/^_anteriores$|datos tecnicos/i.test(entry.name)) return;
            const kids = await readAll(entry.createReader());
            for (const k of kids) await walk(k, path + entry.name + '/');
        }
    };
    for (const it of items) await walk(it, '');
    return out;
}

// ---------- Google Drive (link de Claude) ----------
function fmtDay(iso) {
    try { return new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
}

// Sube/añade imágenes de planos al proyecto (sin duplicar nombres)
async function addLevelFiles(files, statusEl) {
    if (!projectData.levels) projectData.levels = [];
    let n = 0;
    for (const f of files) {
        const name = f.name.replace(/\s+/g, '_');
        if (statusEl) statusEl.textContent = `Subiendo plano ${name}...`;
        await storeImage(`project/niveles/${name}`, f, { keepPng: true });
        if (!projectData.levels.some(l => l.toLowerCase() === name.toLowerCase())) projectData.levels.push(name);
        n++;
    }
    return n;
}
window.addLevelFiles = async (files) => {
    try {
        showMessage('Subiendo plano...', 0);
        const first = !projectData.levels?.length;
        const n = await addLevelFiles(files);
        loadLevelAspects();
        saveToLocalStorage();
        populateSceneList();
        if (first) { closeAllPanels(); toggleBlueprint(); }   // mostrar el primer plano apenas se carga
        showMessage(`${n} plano${n !== 1 ? 's' : ''} añadido${n !== 1 ? 's' : ''} ✓ — asignalo a cada escena desde la lista`, 4000);
    } catch (e) { console.error(e); showMessage(uploadErrorText(e), 4000); }
};

// ==========================================
// ACTUALIZAR UN PLANO (reemplazar la imagen y reubicar los puntos solos)
// ==========================================
const loadImg = (src) => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('No se pudo leer la imagen'));
    i.src = src;
});

// Todo lo que está dibujado sobre el plano L, como referencias a {x, y} que se pueden mover
function planPoints(L) {
    const pts = [];
    projectData.scenes.forEach(s => {
        if ((s.level ?? 0) !== L) return;
        if (s.planPosition) pts.push({ obj: s.planPosition, kind: 'scene', name: s.name || s.id });
        (s.areas || []).forEach(a => (a.points || []).forEach(p => pts.push({ obj: p, kind: 'area' })));
    });
    (projectData.levelMarkers?.[L] || []).forEach(p => pts.push({ obj: p, kind: 'marker' }));
    return pts;
}

async function replaceLevelFile(file, levelIndex) {
    const s = projectData.scenes[currentSceneIndex];
    const L = Number.isInteger(levelIndex) ? levelIndex : (s ? (s.level ?? 0) : 0);
    const oldName = projectData.levels?.[L];
    if (!oldName || readOnly) return;
    showMessage('Ubicando los puntos en el plano nuevo...', 0);
    let oldImg, newImg, fit = null;
    const newUrl = URL.createObjectURL(file);
    try {
        [oldImg, newImg] = await Promise.all([loadImg(resolveUrl(`project/niveles/${oldName}`)), loadImg(newUrl)]);
        try { fit = await alignPlans(oldImg, newImg); } catch (e) { console.warn(e); }
    } catch (e) {
        URL.revokeObjectURL(newUrl);
        showMessage('No se pudo leer el plano', 4000);
        return;
    }
    showMessage('');
    const pts = planPoints(L);
    const good = !!fit && fit.score >= 2;
    const identity = p => ({ x: p.x, y: p.y });
    const choice = await previewPlanReplace({ newImg, pts, fit, good, identity, oldName });
    URL.revokeObjectURL(newUrl);
    if (!choice) return;
    const map = choice === 'fit' ? fit.map : identity;
    pts.forEach(({ obj }) => {
        const q = map(obj);
        obj.x = Math.max(0, Math.min(1, q.x));
        obj.y = Math.max(0, Math.min(1, q.y));
    });
    // la imagen nueva toma el lugar de la vieja (mismo nivel, mismas escenas asignadas)
    let name = file.name.replace(/\s+/g, '_');
    if (name.toLowerCase() !== oldName.toLowerCase() && projectData.levels.some(l => l.toLowerCase() === name.toLowerCase())) {
        name = name.replace(/(\.[^.]+)?$/, `_${Date.now().toString(36)}$1`);
    }
    try {
        const path = await storeImage(`project/niveles/${name}`, file, { keepPng: true });
        const finalName = path.split('/').pop();
        if (finalName !== oldName) {
            delete sceneImageBlobs[`project/niveles/${oldName}`];
            if (projectData.assetMap) delete projectData.assetMap[`project/niveles/${oldName}`];
        }
        projectData.levels[L] = finalName;
        loadLevelAspects();
    } catch (e) { console.error(e); showMessage(uploadErrorText(e), 4000); return; }
    saveToLocalStorage();
    populateSceneList();
    updateBlueprintFromScene(projectData.scenes[currentSceneIndex]);
    preloadBlueprintImage().catch(() => {});
    showMessage(choice === 'fit' ? 'Plano actualizado: los puntos se reubicaron solos ✓' : 'Plano actualizado ✓', 3500);
    return projectData.levels[L];
}

// Vista previa: el plano nuevo con los puntos donde van a quedar
function previewPlanReplace({ newImg, pts, fit, good, identity, oldName }) {
    return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'pm-modal open ui-ask plan-replace';
        wrap.innerHTML = `<div class="pm-modal-box" style="max-width:560px">
            <div class="pm-modal-header"><span>Actualizar plano</span><div class="pm-modal-close">&times;</div></div>
            <div class="pm-modal-body">
                <p class="pm-hint pr-msg" style="margin:0 0 10px"></p>
                <div class="pr-canvas-wrap"><canvas></canvas></div>
                <label class="pr-opt"><input type="checkbox"> Dejar los puntos en la misma proporción (sin reubicar)</label>
                <div class="pm-actions">
                    <div class="pm-btn pm-btn--primary pr-ok">Reemplazar plano</div>
                    <div class="pm-btn pm-btn--secondary pr-cancel">Cancelar</div>
                </div>
            </div></div>`;
        const msg = wrap.querySelector('.pr-msg');
        const chk = wrap.querySelector('.pr-opt input');
        const canvas = wrap.querySelector('canvas');
        const k = Math.min(520 / newImg.naturalWidth, (window.innerHeight * 0.55) / newImg.naturalHeight, 1);
        canvas.width = Math.round(newImg.naturalWidth * k);
        canvas.height = Math.round(newImg.naturalHeight * k);
        const draw = () => {
            const map = chk.checked ? identity : fit.map;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(newImg, 0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'rgba(255,255,255,0.25)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            const P = p => { const q = map(p); return [q.x * canvas.width, q.y * canvas.height]; };
            pts.forEach(({ obj, kind }) => {
                const [x, y] = P(obj);
                ctx.beginPath();
                ctx.arc(x, y, kind === 'scene' ? 6 : 3, 0, Math.PI * 2);
                ctx.fillStyle = kind === 'scene' ? '#d00000' : kind === 'marker' ? '#0070d0' : '#ff9900';
                ctx.fill();
                if (kind === 'scene') { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); }
            });
            const n = pts.filter(p => p.kind === 'scene').length;
            msg.textContent = chk.checked
                ? `Los ${n} puntos quedan en la misma proporción que en "${oldName}".`
                : good ? `Encontré dónde coincide con el plano anterior: los ${n} puntos se reubicaron solos. Revisá que estén bien.`
                       : `No encontré una coincidencia clara con el plano anterior. Revisá la vista previa antes de reemplazar.`;
        };
        if (!fit) { chk.checked = true; chk.disabled = true; } else chk.checked = !good && fit.sameScore >= fit.score;
        if (!pts.length) msg.textContent = '';
        chk.addEventListener('change', draw);
        draw();
        if (!pts.length) msg.textContent = 'Este plano todavía no tiene puntos ubicados.';
        const close = v => { wrap.remove(); window.enableCameraDrag?.(); resolve(v); };
        wrap.querySelector('.pr-ok').addEventListener('click', () => close(chk.checked ? 'same' : 'fit'));
        wrap.querySelector('.pr-cancel').addEventListener('click', () => close(null));
        wrap.querySelector('.pm-modal-close').addEventListener('click', () => close(null));
        wrap.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(null); });
        document.body.appendChild(wrap);
        window.disableCameraDrag?.();
    });
}

window.replaceLevelFile = (file) => replaceLevelFile(file).catch(e => { console.error(e); showMessage('No se pudo actualizar el plano', 4000); });

// ==========================================
// NAVEGAR Y VINCULAR DESDE EL PLANO
// ==========================================
// Yaw de la cámara en la escena a cuando mira hacia la escena b, según el plano
// Proporción (alto/ancho) de la imagen de cada plano, para medir ángulos aunque el plano no esté abierto
const levelAspects = {};
function loadLevelAspects() {
    (projectData.levels || []).forEach((name, L) => {
        const img = new Image();
        img.onload = () => { if (img.naturalWidth) levelAspects[name] = img.naturalHeight / img.naturalWidth; };
        img.src = resolveUrl(`project/niveles/${name}`);
    });
}
const aspectOf = (s) => levelAspects[projectData.levels?.[s.level ?? 0]] || window.getPlanAspect?.() || 1;
// ¿Se puede medir la dirección entre dos espacios en el plano?
const onSamePlan = (a, b) => !!(a && b && projectData.levels?.length && (a.level ?? 0) === (b.level ?? 0)
    && a.planPosition && b.planPosition && isSceneAligned(a) && isPlaced(a) && isPlaced(b));
const isPlaced = (s) => !!s.planPosition && !(s.planPosition.x === 0.5 && s.planPosition.y === 0.5);

// Al crear un vínculo a mano, se crea solo el de vuelta (si el plano permite calcular hacia dónde)
window.ensureReturnLink = (i, j) => {
    const A = projectData.scenes[i], B = projectData.scenes[j];
    if (!A || !B || i === j || B.linkHotspots.some(h => h.targetIndex === i) || !onSamePlan(B, A)) return false;
    B.linkHotspots.push({ id: `link_${Date.now()}_${Math.random()}`, yaw: wrapPi(planTowardYaw(B, A) - Math.PI), pitch: LINK_PITCH, targetIndex: i });
    return true;
};

function planTowardYaw(a, b) {
    const k = aspectOf(a);   // alto/ancho de la imagen del plano
    const H = Math.atan2(b.planPosition.x - a.planPosition.x, -(b.planPosition.y - a.planPosition.y) * k);
    return (a.initialViewParameters?.yaw || 0) + (a.planOrientation || 0) * Math.PI / 180 - H;
}
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const LINK_PITCH = -8 * Math.PI / 180;   // un poco hacia el piso, como los vínculos que ya tenés

window.goToSceneFromPlan = (i) => {
    if (transitioning || i === currentSceneIndex || !projectData.scenes[i]) return;
    const a = projectData.scenes[currentSceneIndex], b = projectData.scenes[i];
    // como si se tocara un vínculo en esa dirección: la vista sigue hacia adelante
    navigateToScene(i, isSceneAligned(a) ? { yaw: wrapPi(planTowardYaw(a, b) - Math.PI), pitch: 0 } : null);
};

// ==========================================
// REVISAR RECORRIDO
// ==========================================
const DEV_MAX = 12;   // grados de desvío que se toleran entre la flecha y el plano
function reviewProject() {
    const S = projectData.scenes, out = [];
    const nm = s => s.name || s.id;
    const hasPlan = !!projectData.levels?.length;
    if (S.length < 2) return out;
    // a qué espacios se llega desde el primero
    const seen = new Set([0]), q = [0];
    while (q.length) { const i = q.shift(); (S[i].linkHotspots || []).forEach(h => { if (S[h.targetIndex] && !seen.has(h.targetIndex)) { seen.add(h.targetIndex); q.push(h.targetIndex); } }); }
    S.forEach((s, i) => {
        const L = s.linkHotspots || [];
        if (hasPlan && !isPlaced(s)) out.push({ kind: 'place', i, text: `"${nm(s)}" no está ubicado en el plano.`, action: 'Ubicar' });
        if (!L.length) out.push({ kind: 'nolinks', i, text: `"${nm(s)}" no tiene vínculos: desde ahí no se puede ir a ningún lado.`, action: 'Ir' });
        else if (!seen.has(i)) out.push({ kind: 'unreach', i, text: `A "${nm(s)}" no se llega recorriendo desde "${nm(S[0])}".`, action: 'Ir' });
        const targets = new Set();
        L.forEach(h => {
            const t = S[h.targetIndex];
            if (!t) { out.push({ kind: 'broken', i, h, text: `"${nm(s)}" tiene un vínculo a un espacio que ya no existe.`, action: 'Quitar', fix: true }); return; }
            if (targets.has(h.targetIndex)) { out.push({ kind: 'dup', i, h, text: `"${nm(s)}" tiene dos vínculos hacia "${nm(t)}".`, action: 'Quitar repetido', fix: true }); return; }
            targets.add(h.targetIndex);
            if (!(t.linkHotspots || []).some(x => x.targetIndex === i)) {
                const can = onSamePlan(t, s);
                out.push({ kind: 'oneway', i, j: h.targetIndex, text: `Desde "${nm(t)}" no se puede volver a "${nm(s)}".`, action: can ? 'Crear vuelta' : 'Ir', fix: can });
            }
            if (onSamePlan(s, t)) {
                const dev = Math.abs(wrapPi(h.yaw - (planTowardYaw(s, t) - Math.PI))) * 180 / Math.PI;
                if (dev > DEV_MAX) out.push({ kind: 'dev', i, h, text: `La flecha de "${nm(s)}" hacia "${nm(t)}" está desviada ${Math.round(dev)}° de donde está ese espacio en el plano.`, action: 'Corregir', fix: true });
            }
        });
    });
    return out;
}
function fixIssue(it) {
    const S = projectData.scenes, s = S[it.i];
    if (it.kind === 'broken' || it.kind === 'dup') s.linkHotspots = s.linkHotspots.filter(h => h !== it.h);
    else if (it.kind === 'oneway') window.ensureReturnLink(it.i, it.j);
    else if (it.kind === 'dev') it.h.yaw = wrapPi(planTowardYaw(s, S[it.h.targetIndex]) - Math.PI);
}
async function goToIssue(it) {
    closeReview();
    const idx = it.kind === 'oneway' ? it.j : it.i;
    if (idx !== currentSceneIndex) await navigateToScene(idx);
    if (it.kind === 'place') {
        if (!blueprintContainer?.classList.contains('enabled')) toggleBlueprint();
        setTimeout(() => window.setPlanLinkMode?.(true), 600);
    }
}
function closeReview() { document.getElementById('reviewModal')?.remove(); window.enableCameraDrag?.(); }
function openReview() {
    closeReview();
    closeAllPanels();
    const wrap = document.createElement('div');
    wrap.id = 'reviewModal';
    wrap.className = 'pm-modal open ui-ask';
    wrap.innerHTML = `<div class="pm-modal-box" style="max-width:560px">
        <div class="pm-modal-header"><span>Revisar recorrido</span><div class="pm-modal-close">&times;</div></div>
        <div class="pm-modal-body"><p class="pm-hint rv-sum" style="margin:0 0 12px"></p><ul class="rv-list"></ul>
        <div class="pm-actions"><div class="pm-btn pm-btn--primary rv-all">Arreglar todo lo automático</div><div class="pm-btn pm-btn--secondary rv-close">Cerrar</div></div></div></div>`;
    const list = wrap.querySelector('.rv-list'), sum = wrap.querySelector('.rv-sum'), all = wrap.querySelector('.rv-all');
    const render = () => {
        const items = reviewProject();
        list.innerHTML = '';
        const fixable = items.filter(x => x.fix).length;
        sum.textContent = items.length ? `Encontré ${items.length} cosa${items.length > 1 ? 's' : ''} para revisar${fixable ? `, ${fixable} se arregla${fixable > 1 ? 'n' : ''} solas` : ''}.` : 'Todo en orden ✓ No encontré problemas en el recorrido.';
        all.style.display = fixable ? '' : 'none';
        items.forEach(it => {
            const li = document.createElement('li');
            const tx = document.createElement('span');
            tx.textContent = it.text;
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = it.action;
            b.className = it.fix ? 'rv-fix' : 'rv-go';
            b.addEventListener('click', () => {
                if (it.fix) { fixIssue(it); saveToLocalStorage(); renderHotspots(); window.renderPlanScenes?.(); render(); }
                else goToIssue(it);
            });
            li.append(tx, b);
            list.appendChild(li);
        });
    };
    all.addEventListener('click', () => {
        let n = 0, guard = 0;
        let items;
        while ((items = reviewProject().filter(x => x.fix)).length && guard++ < 10) { items.forEach(fixIssue); n += items.length; }
        saveToLocalStorage(); renderHotspots(); window.renderPlanScenes?.(); render();
        showMessage(`${n} arreglo${n !== 1 ? 's' : ''} hecho${n !== 1 ? 's' : ''} · Ctrl+Z para deshacer`, 3000);
    });
    wrap.querySelector('.rv-close').addEventListener('click', closeReview);
    wrap.querySelector('.pm-modal-close').addEventListener('click', closeReview);
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') closeReview(); });
    document.body.appendChild(wrap);
    window.disableCameraDrag?.();
    render();
}

// Une (o separa) la escena actual con la escena j, en los dos sentidos
window.toggleSceneLink = (j) => {
    const i = currentSceneIndex;
    const A = projectData.scenes[i], B = projectData.scenes[j];
    if (!A || !B || i === j || readOnly) return;
    const ab = A.linkHotspots.some(h => h.targetIndex === j), ba = B.linkHotspots.some(h => h.targetIndex === i);
    if (ab && ba) {
        A.linkHotspots = A.linkHotspots.filter(h => h.targetIndex !== j);
        B.linkHotspots = B.linkHotspots.filter(h => h.targetIndex !== i);
        showMessage(`Se quitó el vínculo ${A.name || A.id} ⇄ ${B.name || B.id}`, 2500);
    } else {
        const mk = (from, to, t) => ({ id: `link_${Date.now()}_${Math.random()}`, yaw: wrapPi(planTowardYaw(from, to) - Math.PI), pitch: LINK_PITCH, targetIndex: t });
        if (!ab) A.linkHotspots.push(mk(A, B, j));
        if (!ba) B.linkHotspots.push(mk(B, A, i));
        showMessage(`${A.name || A.id} ⇄ ${B.name || B.id} vinculados ✓ · si alguno no cae en la puerta, arrastralo`, 3500);
    }
    renderHotspots();
    updateHotspotPositions();
    saveToLocalStorage();
    window.renderPlanScenes?.();
};

function uploadErrorText(err) {
    const code = err && err.code;
    if (code === 'too_large') return 'Imagen demasiado grande (máx. 20 MB)';
    if (code === 'quota_or_state') return 'Se llenó el espacio de almacenamiento del Studio';
    if (code === 'rate_limited') return 'Demasiadas subidas seguidas, probá en unos segundos';
    if (err && /permiso/i.test(err.message || '')) return 'Tu usuario no tiene permiso para subir imágenes';
    return 'Error al procesar las imágenes';
}

// ---------- Escenas sueltas: una o varias imágenes (o la carpeta de un espacio) ----------
const isImgFile = f => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp)$/i.test(f.name || '');
const sceneKey = n => cleanSceneName(n).toLowerCase();

async function processImageFiles(fileList, containerId) {
    const all = Array.from(fileList || []);
    const imgs = all.filter(isImgFile);
    detectedScenes = [];
    if (!imgs.length) {
        renderScenePreviewCards(containerId);
        showMessage('Elegí imágenes JPG, PNG o WEBP', 3000);
        return;
    }
    // Las 6 caras de un cubemap
    const faces = parseCubemapFolder(imgs.filter(f => detectFace(f.name)));
    if (Object.keys(faces).length >= 6) {
        const folder = ((imgs[0].webkitRelativePath || '').split('/').slice(-2, -1)[0]) || 'Escena';
        detectedScenes = [{ id: folder, name: cleanSceneName(folder), faces, faceCount: 6, type: 'cubemap' }];
        renderScenePreviewCards(containerId);
        return;
    }
    // Cada imagen es una escena; si hay varias con el mismo nombre, gana la más nueva
    const groups = new Map();
    for (const f of imgs) {
        const k = sceneKey(f.name);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(f);
    }
    for (const list of groups.values()) {
        const file = list.slice().sort((a, b) => b.lastModified - a.lastModified)[0];
        const name = cleanSceneName(file.name);
        // Si ya hay una escena con ese nombre, se actualiza su imagen en lugar de duplicarla
        const existing = projectData.scenes.find(x => x.id === name.replace(/[^\w\-. ]+/g, '_')) ||
                         projectData.scenes.find(x => sceneKey(x.name || '') === sceneKey(name));
        detectedScenes.push({
            id: existing ? existing.id : name,
            name: existing ? existing.name : name,
            equirectFile: file,
            hasRender: true,
            description: '',
            yaw: 0,
            fovDeg: 0,
            updatesExisting: !!existing,
            faceCount: 1,
            type: 'equirect'
        });
    }
    // mismo orden que la lista de escenas del proyecto
    const pos = s => { const i = projectData.scenes.findIndex(x => x.id === s.id); return i < 0 ? 9999 : i; };
    detectedScenes.sort((a, b) => pos(a) - pos(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    renderScenePreviewCards(containerId);
}
window.processImageFiles = processImageFiles;

// Renderiza las tarjetas de preview
function renderScenePreviewCards(containerId) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    container.style.display = '';

    if (detectedScenes.length === 0) {
        container.innerHTML = '<p class="pm-hint" style="text-align:center;padding:12px 0">No se detectaron escenas válidas</p>';
        return;
    }

    const cards = document.createElement('div');
    cards.className = 'as-scene-cards';

    detectedScenes.forEach((sc, idx) => {
        const card = document.createElement('div');
        card.className = `as-scene-card ${sc.faceCount < 6 && sc.type === 'cubemap' ? 'error' : ''}`;

        // Thumbnail
        if (sc.type === 'cubemap' && sc.faces) {
            const thumbURL = makeFaceThumbURL(sc.faces);
            if (thumbURL) {
                const img = document.createElement('img');
                img.className = 'as-scene-thumb';
                img.src = thumbURL;
                card.appendChild(img);
            } else {
                const ph = document.createElement('div');
                ph.className = 'as-scene-thumb-placeholder';
                ph.textContent = '⬡';
                card.appendChild(ph);
            }
        } else if (sc.type === 'equirect' && sc.equirectFile) {
            const img = document.createElement('img');
            img.className = 'as-scene-thumb';
            img.src = URL.createObjectURL(sc.equirectFile);
            card.appendChild(img);
        }

        // Info
        const info = document.createElement('div');
        info.className = 'as-scene-info';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'as-scene-name-input';
        nameInput.value = sc.name;
        nameInput.addEventListener('input', () => { detectedScenes[idx].name = nameInput.value; });

        const meta = document.createElement('div');
        meta.className = `as-scene-meta ${sc.type === 'cubemap' && sc.faceCount >= 6 ? 'ok' : sc.type === 'equirect' ? 'ok' : 'warn'}`;
        if (sc.type === 'cubemap') {
            const found = Object.keys(sc.faces || {});
            const missing = ['right','left','up','down','front','back'].filter(f => !sc.faces[f]);
            meta.textContent = sc.faceCount >= 6
                ? `✓ 6 caras detectadas`
                : `⚠ Faltan: ${missing.join(', ')}`;
        } else {
            const exists = sc.updatesExisting;
            meta.textContent = '✓ Imagen 360°' + (exists ? ' · reemplaza la imagen de la escena existente' : ' · escena nueva');
        }

        info.appendChild(nameInput);
        info.appendChild(meta);
        card.appendChild(info);

        // Botón quitar
        const remove = document.createElement('div');
        remove.className = 'as-scene-remove';
        remove.textContent = '×';
        remove.title = 'Quitar de la lista';
        remove.addEventListener('click', () => {
            detectedScenes.splice(idx, 1);
            renderScenePreviewCards(containerId);
        });
        card.appendChild(remove);
        cards.appendChild(card);
    });

    container.appendChild(cards);

    // Resumen
    const summary = document.createElement('p');
    summary.className = 'pm-hint';
    summary.style.textAlign = 'center';
    summary.style.marginTop = '8px';
    const valid = detectedScenes.filter(s => s.type === 'equirect' || s.faceCount >= 6).length;
    summary.textContent = `${detectedScenes.length} escena${detectedScenes.length !== 1 ? 's' : ''} detectada${detectedScenes.length !== 1 ? 's' : ''} · ${valid} lista${valid !== 1 ? 's' : ''} para añadir`;
    container.appendChild(summary);
}

// Confirmar y añadir todas las escenas detectadas
async function confirmAddScenes() {
    if (addingScenes) return;
    const toAdd = detectedScenes.filter(s => s.type === 'equirect' || s.faceCount >= 6);
    const levelsToAdd = addScenesMode === 'project' ? detectedLevels : [];
    if (toAdd.length === 0 && levelsToAdd.length === 0) { showMessage('No hay escenas válidas para añadir', 2500); return; }
    if (readOnly) return;
    closeSceneUndo();
    addingScenes = true;
    const copyToDrive = pendingSourceUpload;
    pendingSourceUpload = false;
    const doneList = [];
    const startCount = projectData.scenes.length;
    let added = 0, updated = 0;

    const progressEl = document.getElementById('asScenesProgress');
    const fillEl = document.getElementById('asScenesProgressFill');
    const statusEl = document.getElementById('asScenesStatus');
    progressEl.style.display = '';

    const existingIds = projectData.scenes.map(s => s.id);
    let counter = projectData.scenes.length + 1;
    const getUniqueId = (preferredId) => {
        if (!existingIds.includes(preferredId)) { existingIds.push(preferredId); return preferredId; }
        while (existingIds.includes(`escena${counter}`)) counter++;
        const id = `escena${counter++}`;
        existingIds.push(id);
        return id;
    };

    for (let i = 0; i < toAdd.length; i++) {
        const sc = toAdd[i];
        const pct = Math.round((i / toAdd.length) * 90);
        fillEl.style.width = `${pct}%`;
        statusEl.textContent = `Procesando "${sc.name}" (${i + 1}/${toAdd.length})...`;

        // Una escena que ya está en el proyecto: solo se actualiza su imagen
        // (se conservan links, directrices, posición en el plano y comentarios)
        const existing = sc.updatesExisting ? projectData.scenes.find(x => x.id === sc.id) : null;
        const sceneId = existing ? existing.id : getUniqueId(sc.id);
        const base = `project/${sceneId}/1/`;

        try {
            let faceBlobs = sc.faces;
            if (sc.type !== 'cubemap') {
                // Convertir equirectangular
                statusEl.textContent = `Convirtiendo "${sc.name}" a cubemap...`;
                faceBlobs = await equirectToCubemap(sc.equirectFile, (p) => {
                    fillEl.style.width = `${pct + Math.round(p * (45 / toAdd.length))}%`;
                });
            }
            forgetScenePaths(base);   // también limpia restos de una escena eliminada con el mismo nombre
            let fi = 0;
            for (const [face, file] of Object.entries(faceBlobs)) {
                const ext = (file.name ? file.name.split('.').pop() : 'jpg').toLowerCase();
                if (Cloud.isCloud()) statusEl.textContent = `Subiendo "${sc.name}" (${i + 1}/${toAdd.length}) · ${++fi}/6`;
                await storeImage(`${base}${face}.${ext}`, file);
            }
            sc.finalId = sceneId;
            doneList.push(sc);
            if (existing) {
                updated++;
                continue;
            }
            added++;

            // vista inicial cómoda en el visor
            const fov = sc.fovDeg ? Math.max(1.1, Math.min(1.9, sc.fovDeg / 50)) : 1.2;
            projectData.scenes.push({
                id: sceneId,
                name: sc.name || sceneId,
                initialViewParameters: { yaw: sc.yaw || 0, pitch: 0, fov },
                planPosition: { x: 0.5, y: 0.5 },
                planOrientation: 0,
                level: 0,
                linkHotspots: [],
                infoHotspots: []
            });
        } catch(err) {
            console.error(`Error procesando ${sc.name}:`, err);
            showMessage(`Error con "${sc.name}": ${uploadErrorText(err)}`, 4000);
            if (err && err.code === 'quota_or_state') break;
        }
        // Guardar a medida que avanza: si se corta la subida no se pierde lo ya subido
        if (Cloud.isCloud()) saveToLocalStorage();
    }

    let levelsAdded = 0;
    try { levelsAdded = await addLevelFiles(levelsToAdd, statusEl); }
    catch (err) { console.error(err); showMessage(`Planos: ${uploadErrorText(err)}`, 4000); }

    fillEl.style.width = '100%';
    const doneTxt = [added ? `${added} escena${added !== 1 ? 's' : ''} añadida${added !== 1 ? 's' : ''}` : '',
                     updated ? `${updated} actualizada${updated !== 1 ? 's' : ''} con el render nuevo` : ''].filter(Boolean).join(' · ') || 'Sin cambios';
    statusEl.textContent = `¡${doneTxt}!`;
    window.projectData = projectData;
    saveToLocalStorage();
    populateSceneList();
    addingScenes = false;

    setTimeout(() => {
        closeAddScenesModal();
        // Navegar a la primera escena añadida (antes se calculaba mal si alguna fallaba)
        if (added > 0) loadScene(startCount);
        else if (updated > 0) loadScene(currentSceneIndex);
        const extra = levelsAdded ? ` · ${levelsAdded} plano${levelsAdded !== 1 ? 's' : ''}` : '';
        showMessage(`${doneTxt}${extra} ✓`, 3500);
    }, 500);
    // lo que se añadió desde la compu o desde otra carpeta de Drive se copia a Renders
    if (copyToDrive && doneList.length) uploadSourcesFor(doneList);
    return doneList;
}
let addingScenes = false;

function initAddScenesModal() {
    // Abrir desde botón en la lista
    document.getElementById('addScenesBtn')?.addEventListener('click', openAddChooser);
    document.getElementById('addScenesModalClose')?.addEventListener('click', closeAddScenesModal);
    document.getElementById('addScenesModalClose2')?.addEventListener('click', closeAddScenesModal);
    document.getElementById('addScenesModal')?.addEventListener('click', (e) => {
        if (e.target === document.getElementById('addScenesModal')) closeAddScenesModal();
    });

    // Selector de modo
    document.querySelectorAll('#addScenesModal .pm-type-btn').forEach(btn => {
        btn.addEventListener('click', () => setAddScenesMode(btn.dataset.mode));
    });

    // Modo proyecto completo
    const projectDZ = document.getElementById('asProjectDZ');
    const projectInput = document.getElementById('asProjectInput');
    projectDZ?.addEventListener('click', () => projectInput.click());
    projectInput?.addEventListener('change', (e) => { if (e.target.files.length) processProjectFolder(e.target.files).catch(err => { console.error(err); showMessage('No se pudo leer la carpeta', 3000); }); });
    projectDZ?.addEventListener('dragover', (e) => { e.preventDefault(); projectDZ.classList.add('drag-over'); });
    projectDZ?.addEventListener('dragleave', () => projectDZ.classList.remove('drag-over'));
    projectDZ?.addEventListener('drop', async (e) => {
        e.preventDefault(); projectDZ.classList.remove('drag-over');
        try {
            const files = await filesFromDrop(e.dataTransfer);
            if (files.length) await processProjectFolder(files);
        } catch (err) { console.error(err); showMessage('No se pudo leer la carpeta arrastrada', 3000); }
    });

    // Escena suelta / imágenes 360°: elegir imágenes (o arrastrar imágenes o la carpeta del espacio)
    [['asSingleDZ', 'asSingleInput', 'asSinglePreview'], ['asEquirectDZ', 'asEquirectInput', 'asEquirectPreview']].forEach(([dzId, inId, prevId]) => {
        const dz = document.getElementById(dzId);
        const input = document.getElementById(inId);
        if (!dz || !input) return;
        const run = (files) => processImageFiles(files, prevId).catch(err => { console.error(err); showMessage('No se pudieron leer las imágenes', 3000); });
        dz.addEventListener('click', () => input.click());
        input.addEventListener('change', (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';   // para poder elegir de nuevo la misma imagen
            if (files.length) run(files);
        });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', async (e) => {
            e.preventDefault(); dz.classList.remove('drag-over');
            try { const files = await filesFromDrop(e.dataTransfer); if (files.length) run(files); }
            catch (err) { console.error(err); showMessage('No se pudo leer lo que arrastraste', 3000); }
        });
    });

    // Confirmar
    document.getElementById('asScenesConfirmBtn')?.addEventListener('click', confirmAddScenes);
}

function handleSaveChanges() {
    exportProjectAsZip();
}

// prefix: carpeta dentro del ZIP (para el link del cliente: recorridos/<nombre>/)
async function exportProjectAsZip({ prefix = '', filename: forcedName = null, doneMsg = 'Proyecto exportado ✓', extra = {}, lowRes = false } = {}) {
    showMessage('Preparando ZIP...', 0);
    const zip = new JSZip();
    Object.entries(extra).forEach(([p, v]) => zip.file(prefix + p, v));


    // Solo se exportan las escenas y planos que siguen en el proyecto
    const added = new Set();
    let loMade = 0;
    const addPath = async (path) => {
        if (added.has(path)) return true;
        if (sceneImageBlobs[path]) { zip.file(prefix + path, sceneImageBlobs[path]); added.add(path); return true; }
        if (!hasImage(path) && Cloud.isCloud()) return false;
        try {
            const r = await fetch(resolveUrl(path));
            if (r.ok) { zip.file(prefix + path, await r.blob()); added.add(path); return true; }
        } catch (e) {}
        return false;
    };

    let n = 0;
    for (const s of projectData.scenes) {
        showMessage(`Preparando ZIP... escena ${++n}/${projectData.scenes.length}`, 0);
        for (const key of variantKeys(s)) {
            const base = `project/${s.id}/${key}/`;
            for (const face of FACES) {
                for (const ext of ['jpg','png','jpeg','webp']) {
                    if (await addPath(`${base}${face}.${ext}`)) {
                        // para el link del cliente: una copia liviana de cada cara, que se ve primero
                        if (lowRes) {
                            const p = `${base}${face}.${ext}`;
                            const src = sceneImageBlobs[p] || await fetch(resolveUrl(p)).then(r => r.ok ? r.blob() : null).catch(() => null);
                            const lo = src && await shrinkImage(src, 512, 0.72);
                            if (lo) { zip.file(`${prefix}${base}lo/${face}.jpg`, lo); loMade++; }
                        }
                        break;
                    }
                }
            }
        }
        if (!Cloud.isCloud()) {
            try { const r = await fetch(`project/${s.id}/info.txt`); if (r.ok) zip.file(`${prefix}project/${s.id}/info.txt`, await r.text()); } catch(e) {}
        }
    }

    // Planos / niveles
    for (const level of (projectData.levels || [])) await addPath(`project/niveles/${level}`);
    if (!Cloud.isCloud()) await addPath('project/planta.png');

    // data.js sin el mapa de la nube (es interno de esta instalación)
    const exportData = JSON.parse(JSON.stringify(projectData));
    delete exportData.assetMap;
    delete exportData.drive;
    if (lowRes && loMade) exportData.lowRes = true;
    zip.file(prefix + 'indice de escenas.txt', projectData.scenes.map((s, i) => `${i + 1}. ${s.name || s.id}  →  carpeta project/${s.id}`).join('\r\n') + '\r\n');
    zip.file(prefix + 'data.js', `var APP_DATA = ${JSON.stringify(exportData, null, 4)};\n`);

    const content = await zip.generateAsync({ type: 'blob' }, (meta) => {
        showMessage(`Generando ZIP... ${Math.round(meta.percent)}%`, 0);
    });
    const filename = forcedName || `${(projectData.name || 'proyecto').replace(/[^\w\-]+/g,'_')}.zip`;
    const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (dl) {
        try {
            showMessage('');
            await dl.save({ filename, data: content });
            if (!prefix) dirtySinceExport = false;
            showMessage(doneMsg, 4000);
        } catch (e) {
            showMessage(e && e.code === 'declined' ? 'Descarga cancelada' : 'No se pudo descargar el ZIP', 3000);
        }
        return;
    }
    const url = URL.createObjectURL(content);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revocar enseguida cancelaba la descarga en algunos navegadores
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    if (!prefix) dirtySinceExport = false;
    showMessage(doneMsg, 4000);
}
let dirtySinceExport = false;
// Versión web: avisar antes de cerrar si hay cambios sin exportar (no quedan guardados en el servidor)
window.addEventListener('beforeunload', (e) => {
    if (!window.STUDIO_WEB || Cloud.isCloud()) return;
    if (localOn() ? !localPending : !dirtySinceExport) return;   // ya está guardado en el navegador
    e.preventDefault();
    e.returnValue = '';
});

// ---- CARGAR PROYECTO DESDE ZIP ----
function openLoadProjectModal() {
    document.getElementById('loadProjectModal').classList.add('open');
}
function closeLoadProjectModal() {
    document.getElementById('loadProjectModal').classList.remove('open');
    document.getElementById('loadProjectProgress').style.display = 'none';
}

async function loadProjectFromZip(file) {
    const progressEl = document.getElementById('loadProjectProgress');
    const fillEl = document.getElementById('loadProjectProgressFill');
    const statusEl = document.getElementById('loadProjectStatus');
    progressEl.style.display = '';
    fillEl.style.width = '10%';
    statusEl.textContent = 'Leyendo ZIP...';

    try {
        const zip = await JSZip.loadAsync(file);
        fillEl.style.width = '30%';
        statusEl.textContent = 'Cargando datos...';

        // Leer data.js (también si el ZIP tiene una carpeta raíz, ej. "MiProyecto/data.js")
        const dataName = Object.keys(zip.files).filter(n => /(^|\/)data\.js$/i.test(n))
            .sort((a, b) => a.split('/').length - b.split('/').length)[0];
        if (!dataName) { showMessage('ZIP inválido: falta data.js', 4000); closeLoadProjectModal(); return; }
        const prefix = dataName.slice(0, dataName.length - 'data.js'.length);
        const dataText = await zip.file(dataName).async('text');
        const loadedData = parseDataJs(dataText);
        if (!loadedData || !loadedData.scenes) { showMessage('data.js inválido', 4000); closeLoadProjectModal(); return; }

        fillEl.style.width = '40%';
        statusEl.textContent = 'Cargando imágenes...';

        const newData = normalizeProject(loadedData);
        const previousData = projectData;
        const previousBlobs = { ...sceneImageBlobs };
        await flushLocalSave();
        if (localOn() && localPending) throw new Error('El proyecto actual no se pudo guardar');
        localPaused = true;
        projectData = newData;           // storeImage escribe en el assetMap del proyecto nuevo
        projectData.assetMap = {};
        clearBlobs();

        const imageFiles = Object.keys(zip.files)
            .filter(n => n.startsWith(prefix) && /\.(jpg|jpeg|png|webp)$/i.test(n) && !zip.files[n].dir);
        let loaded = 0;
        try {
            for (const imgPath of imageFiles) {
                const rel = imgPath.slice(prefix.length);
                if (!rel.startsWith('project/')) continue;
                const blob = await zip.file(imgPath).async('blob');
                const typed = blob.type ? blob : new Blob([blob], { type: /\.png$/i.test(rel) ? 'image/png' : 'image/jpeg' });
                statusEl.textContent = Cloud.isCloud() ? `Subiendo imágenes ${loaded + 1}/${imageFiles.length}...` : 'Cargando imágenes...';
                const isLevel = rel.startsWith('project/niveles/');
                const finalPath = await storeImage(rel, typed, { keepPng: isLevel });
                if (isLevel && finalPath !== rel) {
                    // el plano se convirtió a JPG: actualizar el nombre en la lista de niveles
                    const oldName = rel.split('/').pop(), newName = finalPath.split('/').pop();
                    projectData.levels = projectData.levels.map(l => l === oldName ? newName : l);
                }
                loaded++;
                fillEl.style.width = `${40 + Math.round((loaded / imageFiles.length) * 50)}%`;
            }
        } catch (e) {
            projectData = previousData;
            clearBlobs();
            Object.assign(sceneImageBlobs, previousBlobs);
            throw e;
        }

        fillEl.style.width = '95%';
        statusEl.textContent = 'Inicializando visor...';

        if (Cloud.isCloud()) currentProjectId = Cloud.newProjectId();
        localPid = null;   // un ZIP entra como proyecto nuevo: no pisa los guardados
        localPaused = localStale = false;
        applyProject(projectData, 0);
        saveToLocalStorage();
        if (Cloud.isCloud()) { await Cloud.flushProjectSave(); Cloud.watchProject(currentProjectId, onRemoteProjectChange); }

        dirtySinceExport = false;   // recién cargado: no hay nada nuevo que exportar
        fillEl.style.width = '100%';
        statusEl.textContent = '¡Listo!';

        setTimeout(() => {
            closeLoadProjectModal();
            showMessage(`Proyecto "${projectData.name || 'sin nombre'}" cargado ✓`, 3000);
        }, 400);

    } catch(err) {
        console.error(err);
        localPaused = false;
        showMessage(err && err.code ? uploadErrorText(err) : 'Error al cargar el ZIP', 4000);
        closeLoadProjectModal();
    }
}

// ---- AÑADIR ESCENA ----
let addSceneType = 'cubemap';
let cubemapFiles = {};   // { right: File, left: File, ... }
let equirectFileObj = null;

const FACE_NAMES = ['right','left','up','down','front','back'];

function openAddSceneModal() {
    document.getElementById('addSceneModal').classList.add('open');
    document.getElementById('newSceneName').value = '';
    document.getElementById('addSceneProgress').style.display = 'none';
    cubemapFiles = {};
    equirectFileObj = null;
    document.getElementById('cubemapFileList').innerHTML = '';
    document.getElementById('cubemapMapping').style.display = 'none';
    document.getElementById('equirectPreview').style.display = 'none';
    setAddSceneType('cubemap');
}
function closeAddSceneModal() {
    document.getElementById('addSceneModal').classList.remove('open');
}

function setAddSceneType(type) {
    addSceneType = type;
    document.querySelectorAll('.pm-type-btn').forEach(b => b.classList.toggle('active', b.dataset.type === type));
    document.getElementById('cubemapZone').style.display   = type === 'cubemap'  ? '' : 'none';
    document.getElementById('equirectZone').style.display  = type === 'equirect' ? '' : 'none';
}

function detectFaceFromFilename(filename) {
    const n = filename.toLowerCase().replace(/\.(jpg|jpeg|png|webp)$/, '');
    if (/right|_r$|_px/.test(n)) return 'right';
    if (/left|_l$|_nx/.test(n))  return 'left';
    if (/up|top|_u$|_py/.test(n)) return 'up';
    if (/down|bottom|_d$|_ny/.test(n)) return 'down';
    if (/front|_f$|_pz/.test(n)) return 'front';
    if (/back|rear|_b$|_nz/.test(n)) return 'back';
    return null;
}

function renderCubemapFileList(files) {
    const listEl = document.getElementById('cubemapFileList');
    const mappingEl = document.getElementById('cubemapMapping');
    const rowsEl = document.getElementById('cubemapMappingRows');
    listEl.innerHTML = '';
    rowsEl.innerHTML = '';

    // Auto-detect faces
    const assigned = {};
    for (const f of files) {
        const face = detectFaceFromFilename(f.name);
        if (face && !assigned[face]) assigned[face] = f;
    }
    // For undetected, assign in order
    let unassigned = files.filter(f => !Object.values(assigned).includes(f));
    for (const face of FACE_NAMES) {
        if (!assigned[face] && unassigned.length) assigned[face] = unassigned.shift();
    }
    cubemapFiles = assigned;

    // Chips
    for (const f of files) {
        const chip = document.createElement('div');
        const face = Object.keys(assigned).find(k => assigned[k] === f);
        chip.className = `pm-file-chip ${face ? 'ok' : 'warn'}`;
        chip.textContent = `${face ? face + ': ' : ''}${f.name}`;
        listEl.appendChild(chip);
    }

    // Mapping selects
    mappingEl.style.display = '';
    for (const face of FACE_NAMES) {
        const row = document.createElement('div');
        row.className = 'pm-mapping-row';
        const label = document.createElement('div');
        label.className = 'pm-mapping-face';
        label.textContent = face;
        const sel = document.createElement('select');
        sel.className = 'pm-mapping-select';
        sel.dataset.face = face;
        const none = document.createElement('option');
        none.value = ''; none.textContent = '— sin asignar —';
        sel.appendChild(none);
        for (const f of files) {
            const opt = document.createElement('option');
            opt.value = f.name; opt.textContent = f.name;
            if (assigned[face] && assigned[face].name === f.name) opt.selected = true;
            sel.appendChild(opt);
        }
        sel.addEventListener('change', () => {
            const f = files.find(x => x.name === sel.value);
            cubemapFiles[face] = f || null;
        });
        row.appendChild(label);
        row.appendChild(sel);
        rowsEl.appendChild(row);
    }
}

function renderEquirectPreview(file) {
    equirectFileObj = file;
    const url = URL.createObjectURL(file);
    const img = document.getElementById('equirectPreviewImg');
    const info = document.getElementById('equirectInfo');
    img.src = url;
    img.onload = () => {
        const ratio = img.naturalWidth / img.naturalHeight;
        const ok = Math.abs(ratio - 2) < 0.15;
        info.textContent = `${img.naturalWidth} × ${img.naturalHeight}px — proporción ${ratio.toFixed(2)}:1 ${ok ? '✓ correcta' : '⚠ se esperaba 2:1'}`;
        info.style.color = ok ? '#88ffaa' : '#ffcc66';
    };
    document.getElementById('equirectPreview').style.display = '';
}

async function confirmAddScene() {
    const nameInput = document.getElementById('newSceneName').value.trim();
    if (!nameInput) { showMessage('Ingresá un nombre para la escena', 2000); return; }

    if (addSceneType === 'cubemap') {
        const missing = FACE_NAMES.filter(f => !cubemapFiles[f]);
        if (missing.length > 0) { showMessage(`Faltan caras: ${missing.join(', ')}`, 3000); return; }
    } else {
        if (!equirectFileObj) { showMessage('Seleccioná una imagen equirectangular', 2000); return; }
    }

    const progressEl = document.getElementById('addSceneProgress');
    const fillEl = document.getElementById('addSceneProgressFill');
    const statusEl = document.getElementById('addSceneStatus');
    progressEl.style.display = '';
    fillEl.style.width = '10%';

    // Generar ID único
    const existingIds = projectData.scenes.map(s => s.id);
    let n = projectData.scenes.length + 1;
    while (existingIds.includes(`escena${n}`)) n++;
    const sceneId = `escena${n}`;
    const base = `project/${sceneId}/1/`;

    try {
        if (addSceneType === 'cubemap') {
            statusEl.textContent = 'Guardando imágenes...';
            let i = 0;
            for (const face of FACE_NAMES) {
                const file = cubemapFiles[face];
                const ext = file.name.split('.').pop().toLowerCase();
                sceneImageBlobs[`${base}${face}.${ext}`] = file;
                i++;
                fillEl.style.width = `${10 + (i / 6) * 70}%`;
            }
        } else {
            statusEl.textContent = 'Procesando equirectangular...';
            fillEl.style.width = '40%';
            // Convertir equirectangular a cubemap usando Three.js
            const faces = await equirectToCubemap(equirectFileObj, (p) => {
                fillEl.style.width = `${40 + p * 50}%`;
            });
            for (const [face, blob] of Object.entries(faces)) {
                sceneImageBlobs[`${base}${face}.jpg`] = blob;
            }
        }

        fillEl.style.width = '90%';
        statusEl.textContent = 'Añadiendo escena...';

        // Añadir escena a projectData
        const newScene = {
            id: sceneId,
            name: nameInput,
            initialViewParameters: { yaw: 0, pitch: 0, fov: 1.2 },
            planPosition: { x: 0.5, y: 0.5 },
            planOrientation: 0,
            level: 0,
            linkHotspots: [],
            infoHotspots: []
        };
        projectData.scenes.push(newScene);
        window.projectData = projectData;
        saveToLocalStorage();
        populateSceneList();

        fillEl.style.width = '100%';
        statusEl.textContent = '¡Escena añadida!';

        setTimeout(() => {
            closeAddSceneModal();
            // Ir a la nueva escena
            currentSceneIndex = projectData.scenes.length - 1;
            loadScene(currentSceneIndex);
            showMessage(`Escena "${nameInput}" añadida ✓`, 3000);
        }, 400);

    } catch(err) {
        console.error(err);
        showMessage('Error al procesar las imágenes', 4000);
        progressEl.style.display = 'none';
    }
}

// Convierte una equirectangular a las 6 caras del cubemap (CPU, sin WebGL extra).
// Convención: el centro de la imagen queda al frente de la vista inicial (yaw 0)
// y la imagen avanza hacia la derecha al girar a la derecha.
async function equirectToCubemap(file, onProgress) {
    const bmp = await createImageBitmap(file);
    const W = Math.min(bmp.width, 8192), H = Math.min(bmp.height, 4096);
    const src = document.createElement('canvas');
    src.width = W; src.height = H;
    const sctx = src.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(bmp, 0, 0, W, H);
    bmp.close && bmp.close();
    const sd = sctx.getImageData(0, 0, W, H).data;
    // Unión de los bordes: los renders de IA suelen dejar un salto entre el borde izquierdo y
    // el derecho (que son el mismo lugar). Se funden unas pocas columnas para que no se vea la costura.
    const SEAM = Math.max(4, Math.round(W * 0.006));
    for (let y = 0; y < H; y++) {
        const row = y * W * 4;
        for (let k = 0; k < SEAM; k++) {
            const t = 0.5 * (1 - k / SEAM);
            const a = row + k * 4, b = row + (W - 1 - k) * 4;
            for (let c = 0; c < 3; c++) {
                const va = sd[a + c], vb = sd[b + c];
                sd[a + c] = va * (1 - t) + vb * t;
                sd[b + c] = vb * (1 - t) + va * t;
            }
        }
    }
    const size = Math.max(256, Math.min(2048, Math.round(W / 4)));

    // Dirección de muestreo del cubemap (convención OpenGL) para cada cara y píxel
    // a = columna, b = fila, ambos en [-1, 1] (b hacia abajo)
    const faceDir = {
        right: (a, b) => [ 1, -b, -a],
        left:  (a, b) => [-1, -b,  a],
        up:    (a, b) => [ a,  1,  b],
        down:  (a, b) => [ a, -1, -b],
        front: (a, b) => [ a, -b,  1],
        back:  (a, b) => [-a, -b, -1],
    };
    const out = {};
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const names = Object.keys(faceDir);
    for (let fi = 0; fi < names.length; fi++) {
        const name = names[fi];
        const img = ctx.createImageData(size, size);
        const d = img.data;
        const fn = faceDir[name];
        for (let y = 0; y < size; y++) {
            const b = (2 * (y + 0.5) / size) - 1;
            for (let x = 0; x < size; x++) {
                const a = (2 * (x + 0.5) / size) - 1;
                const c = fn(a, b);
                // three.js dibuja los CubeTexture de fondo con X invertido
                const vx = -c[0], vy = c[1], vz = c[2];
                const len = Math.hypot(vx, vy, vz);
                const lon = Math.atan2(vx, -vz);              // 0 = frente (-Z), + = derecha
                const lat = Math.asin(vy / len);
                let u = (lon / (2 * Math.PI) + 0.5) * W - 0.5;
                let v = (0.5 - lat / Math.PI) * H - 0.5;
                // bilinear
                let x0 = Math.floor(u), y0 = Math.floor(v);
                const fx = u - x0, fy = v - y0;
                let x1 = x0 + 1, y1 = y0 + 1;
                x0 = ((x0 % W) + W) % W; x1 = ((x1 % W) + W) % W;
                y0 = Math.max(0, Math.min(H - 1, y0)); y1 = Math.max(0, Math.min(H - 1, y1));
                const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
                const o = (y * size + x) * 4;
                for (let k = 0; k < 3; k++) {
                    const top = sd[i00 + k] * (1 - fx) + sd[i10 + k] * fx;
                    const bot = sd[i01 + k] * (1 - fx) + sd[i11 + k] * fx;
                    d[o + k] = top * (1 - fy) + bot * fy;
                }
                d[o + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        out[name] = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
        if (onProgress) onProgress((fi + 1) / names.length);
        await new Promise(r => setTimeout(r, 0)); // no congelar la interfaz
    }
    return out;
}
window.equirectToCubemap = equirectToCubemap;

// ==========================================
// BLOQUE 9: ESFERA ALÁMBRICA (WIREFRAME)
// ==========================================
function createWireframeSphere() {
    const group = new THREE.Group();
    const matNormal  = new THREE.LineBasicMaterial({ color: WF.colorNormal,  transparent: true, opacity: WF.opacityNormal,  depthWrite: false });
    const matEquator = new THREE.LineBasicMaterial({ color: WF.colorEquator, transparent: true, opacity: WF.opacityEquator, depthWrite: false });

    const meridianCount = Math.round(360 / WF.meridianStep);
    for (let i = 0; i < meridianCount; i++) {
        const theta = (i / meridianCount) * Math.PI * 2;
        const pts = [];
        for (let lat = -88; lat <= 88; lat += 2) {
            const phi = (90 - lat) * Math.PI / 180;
            pts.push(new THREE.Vector3(
                WF.radius * Math.sin(phi) * Math.cos(theta) + WF.position.x,
                WF.radius * Math.cos(phi) + WF.position.y,
                WF.radius * Math.sin(phi) * Math.sin(theta) + WF.position.z
            ));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        group.add(new THREE.Line(geo, matNormal));
    }

    WF.parallelLats.forEach(lat => {
        const isEquator = lat === 0;
        const phi = (90 - lat) * Math.PI / 180;
        const r   = WF.radius * Math.sin(phi);
        const y   = WF.radius * Math.cos(phi);
        const pts = [];
        const segments = 128;
        for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(
                r * Math.cos(t) + WF.position.x,
                y + WF.position.y,
                r * Math.sin(t) + WF.position.z
            ));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        group.add(new THREE.LineLoop(geo, isEquator ? matEquator : matNormal));
    });
    return group;
}

function createWireframeLabels() {
    if (wireframeLabelsEl) { wireframeLabelsEl.remove(); wireframeLabelsEl = null; }
    const container = document.createElement('div');
    container.id = 'wf-labels';
    container.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:11;';
    const meridianCount = Math.round(360 / WF.meridianStep);
    for (let i = 0; i < meridianCount; i++) {
        const yawDeg = i * WF.meridianStep;
        const yawRad = yawDeg * Math.PI / 180;
        const baseX = Math.sin(yawRad) * WF.radius;
        const baseZ = Math.cos(yawRad) * WF.radius;
        const px = baseX + WF.position.x;
        const py = WF.position.y;
        const pz = baseZ + WF.position.z;
        const el = document.createElement('div');
        el.className = 'wf-label wf-label-yaw';
        el.textContent = yawDeg + '°';
        el.dataset.wx = px; el.dataset.wy = py; el.dataset.wz = pz;
        container.appendChild(el);
    }
    WF.parallelLats.forEach(lat => {
        if (lat === 0) return;
        const phi = (90 - lat) * Math.PI / 180;
        const baseX = Math.sin(phi) * WF.radius;
        const baseY = Math.cos(phi) * WF.radius;
        const px = baseX + WF.position.x;
        const py = baseY + WF.position.y;
        const pz = WF.position.z;
        const el = document.createElement('div');
        el.className = 'wf-label wf-label-pitch';
        el.textContent = (lat > 0 ? '+' : '') + lat + '°';
        el.dataset.wx = px; el.dataset.wy = py; el.dataset.wz = pz;
        container.appendChild(el);
    });
    document.body.appendChild(container);
    wireframeLabelsEl = container;
}

function updateWireframeLabels() {
    if (!wireframeLabelsEl || !wireframeVisible) return;
    const labels = wireframeLabelsEl.querySelectorAll('.wf-label');
    labels.forEach(el => {
        const worldPos = new THREE.Vector3(parseFloat(el.dataset.wx), parseFloat(el.dataset.wy), parseFloat(el.dataset.wz));
        const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        if (camDir.dot(worldPos) <= 0.1) {
            el.style.visibility = 'hidden';
            return;
        }
        const proj = worldPos.clone().project(camera);
        el.style.visibility = 'visible';
        el.style.left = ((proj.x + 1) / 2) * window.innerWidth + 'px';
        el.style.top  = ((-proj.y + 1) / 2) * window.innerHeight + 'px';
    });
}

function removeWireframeLabels() {
    if (wireframeLabelsEl) { wireframeLabelsEl.remove(); wireframeLabelsEl = null; }
}

function createWireframeTooltip() {
    if (wireframeTooltipEl) return;
    const el = document.createElement('div');
    el.id = 'wf-tooltip';
    el.style.cssText = 'display:none;';
    document.body.appendChild(el);
    wireframeTooltipEl = el;

    const getYawPitchFromScreen = (x, y) => {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((x - rect.left)/rect.width)*2-1, -((y - rect.top)/rect.height)*2+1);
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(ndc, camera);
        const sphereCenter = new THREE.Vector3(WF.position.x, WF.position.y, WF.position.z);
        const sphere = new THREE.Sphere(sphereCenter, WF.radius);
        const hitPoint = new THREE.Vector3();
        if (raycaster.ray.intersectSphere(sphere, hitPoint)) {
            const dx = hitPoint.x - sphereCenter.x;
            const dy = hitPoint.y - sphereCenter.y;
            const dz = hitPoint.z - sphereCenter.z;
            let yaw = Math.atan2(dx, dz);
            let pitch = Math.asin(Math.max(-1, Math.min(1, dy / WF.radius)));
            return { yaw, pitch };
        }
        return null;
    };

    wireframeMouseHandler = (e) => {
        if (!wireframeVisible) return;
        const coords = getYawPitchFromScreen(e.clientX, e.clientY);
        if (!coords) { el.style.display = 'none'; return; }
        const yawDeg   = (coords.yaw * 180 / Math.PI + 360) % 360;
        const pitchDeg = coords.pitch * 180 / Math.PI;
        el.textContent = `yaw ${yawDeg.toFixed(1)}°  pitch ${pitchDeg.toFixed(1)}°`;
        el.style.display = 'block';
        el.style.left = (e.clientX + 14) + 'px';
        el.style.top  = (e.clientY - 10) + 'px';
    };
    renderer.domElement.addEventListener('mousemove', wireframeMouseHandler);
}

function removeWireframeTooltip() {
    if (wireframeTooltipEl) { wireframeTooltipEl.remove(); wireframeTooltipEl = null; }
    if (wireframeMouseHandler) {
        renderer.domElement.removeEventListener('mousemove', wireframeMouseHandler);
        wireframeMouseHandler = null;
    }
}

function toggleWireframe(quiet) {
    const msg = quiet === true ? () => {} : showMessage;
    if (!wireframeGroup) {
        wireframeGroup = createWireframeSphere();
        scene.add(wireframeGroup);
        wireframeVisible = true;
        wireframeToggle?.classList.add('enabled');
        createWireframeLabels();
        createWireframeTooltip();
        msg('Cuadrícula activa — mueve el cursor para ver yaw/pitch', 3000);
    } else {
        wireframeGroup.visible = !wireframeGroup.visible;
        wireframeVisible = wireframeGroup.visible;
        if (wireframeVisible) {
            wireframeToggle?.classList.add('enabled');
            createWireframeLabels();
            createWireframeTooltip();
            msg('Cuadrícula visible', 1000);
        } else {
            wireframeToggle?.classList.remove('enabled');
            removeWireframeLabels();
            removeWireframeTooltip();
            msg('Cuadrícula oculta', 1000);
        }
    }
}

// ==========================================
// BLOQUE 10: PANEL DESTINO Y MODAL INFO
// ==========================================
function initDestinationPanel() {
    const panel = document.createElement('div');
    panel.id = 'destinationPanel';
    panel.innerHTML = `<div class="dp-header"><span class="dp-title">Ir a la escena…</span><button class="dp-cancel" title="Cancelar">✕</button></div><ul class="dp-list"></ul>`;
    document.body.appendChild(panel);
    panel.querySelector('.dp-cancel').addEventListener('click', () => {
        if (panel) panel.classList.remove('open');
    });
}

function initInfoModal() {
    infoModalClose.addEventListener('click', () => infoModal.style.display = 'none');
    window.addEventListener('click', (e) => { if (e.target === infoModal) infoModal.style.display = 'none'; });
}

// ==========================================
// BLOQUE 11: CONFIGURACIÓN GLOBAL Y ANIMACIÓN
// ==========================================
function applyGlobalSettings() {
    const s = projectData.settings || {};
    // en el editor siempre se ve: es también el botón del modo presentación
    if (fullscreenToggle) fullscreenToggle.style.display = (s.fullscreenButton !== false || !window.STUDIO_VIEWER) ? 'flex' : 'none';
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate(now = performance.now()) {
    requestAnimationFrame(animate);
    autoRotateStep(now);
    renderer.render(scene, camera);
    if (window.updateHotspotPositions) window.updateHotspotPositions();
    updateDirectrices();
    updateWireframeLabels();
}

// ==========================================
// SISTEMA DE COMENTARIOS DE ESCENA
// ==========================================

function getSceneComment(sceneIdx) {
    return projectData.scenes[sceneIdx]?.comment || '';
}

function setSceneComment(sceneIdx, text) {
    if (projectData.scenes[sceneIdx]) {
        projectData.scenes[sceneIdx].comment = text;
        saveToLocalStorage();
    }
}

function updateCommentDisplay(sceneIdx) {
    const panel = document.getElementById('commentDisplayPanel');
    const textEl = document.getElementById('commentDisplayText');
    const sceneEl = document.getElementById('commentDisplayScene');
    if (!panel || !textEl) return;

    const comment = getSceneComment(sceneIdx);
    if (comment && comment.trim()) {
        sceneEl.textContent = projectData.scenes[sceneIdx]?.name || '';
        textEl.textContent = comment;
        panel.classList.add('visible');
    } else {
        panel.classList.remove('visible');
    }
}

function openCommentEdit(sceneIdx) {
    const panel = document.getElementById('commentEditPanel');
    const textarea = document.getElementById('commentTextarea');
    const title = document.getElementById('commentEditTitle');
    if (!panel || !textarea) return;

    title.textContent = projectData.scenes[sceneIdx]?.name || 'Comentario de escena';
    textarea.value = getSceneComment(sceneIdx);
    panel.classList.add('enabled');
    setTimeout(() => textarea.focus(), 100);
}

function initCommentSystem() {
    const addBtn   = document.getElementById('addCommentBtn');
    const editPanel = document.getElementById('commentEditPanel');
    const closeBtn = document.getElementById('commentEditClose');
    const saveBtn  = document.getElementById('commentSaveBtn');
    const clearBtn = document.getElementById('commentClearBtn');
    const dispClose = document.getElementById('commentDisplayClose');

    addBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = editPanel?.classList.contains('enabled');
        document.getElementById('infoStylePanel')?.classList.remove('enabled');
        if (!isOpen) openCommentEdit(currentSceneIndex);
        else editPanel.classList.remove('enabled');
    });

    closeBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        editPanel.classList.remove('enabled');
    });

    saveBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const text = document.getElementById('commentTextarea').value.trim();
        setSceneComment(currentSceneIndex, text);
        editPanel.classList.remove('enabled');
        updateCommentDisplay(currentSceneIndex);
        showMessage('Comentario guardado ✓', 2000);
    });

    clearBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        document.getElementById('commentTextarea').value = '';
        setSceneComment(currentSceneIndex, '');
        editPanel.classList.remove('enabled');
        updateCommentDisplay(currentSceneIndex);
        showMessage('Comentario eliminado', 1500);
    });

    dispClose?.addEventListener('click', () => {
        document.getElementById('commentDisplayPanel').classList.remove('visible');
    });
}

// ==========================================
// BLOQUE 12: PROYECTOS (aplicar, nube, cambios remotos)
// ==========================================
function parseDataJs(text) {
    const m = text.match(/APP_DATA\s*=\s*([\s\S]*?);?\s*$/);
    if (m) { try { return JSON.parse(m[1].trim().replace(/;$/, '')); } catch (e) {} }
    // data.js escrito a mano (no es JSON estricto). Solo en modo local:
    // en la nube no se ejecuta código que venga dentro de un archivo.
    if (Cloud.isCloud()) return null;
    try { return new Function(text + '; return APP_DATA;')(); } catch (e) { return null; }
}

// Reemplaza el proyecto abierto y redibuja todo el Studio
function applyProject(data, sceneIdx = 0) {
    setTimeout(updateContactButton, 0);
    driveDirty = false;
    setTimeout(() => { setDriveLinkUi(); driveChanges = null; renderDriveChangesUi(); checkDriveSources(true); presenceOthers = []; renderPresence(); presenceTick(); }, 50);
    setTimeout(() => setDriveStatus(data?.drive?.autosync && Drive.canSaveToDrive?.() ? (Drive.googleSignedIn() ? 'saved' : 'connect') : '', data?.drive?.autosync && Drive.canSaveToDrive?.() ? (Drive.googleSignedIn() ? 'Drive ✓' : 'Drive: tocá para conectar') : ''), 0);
    projectData = normalizeProject(data);
    window.projectData = projectData;
    resetHistory();
    loadLevelAspects();
    setBlueprintProjectData(projectData);
    currentSceneIndex = Math.min(sceneIdx, Math.max(0, projectData.scenes.length - 1));
    populateSceneList();
    applyGlobalSettings();
    projectNameEl.textContent = projectData.name || 'Proyecto sin nombre';
    if (!projectData.scenes.length && scene.background) {
        if (scene.background.isTexture) scene.background.dispose();
        scene.background = null;
    }
    renderHotspots();
    loadScene(currentSceneIndex);
    syncSettingsPanel();
}

// Otro integrante guardó cambios en el mismo proyecto
let lastLocalEdit = 0;
function onRemoteProjectChange(data, byUid) {
    if (Date.now() - lastLocalEdit < 4000 || transitioning) return; // no pisar lo que estás editando
    const sceneId = projectData.scenes[currentSceneIndex]?.id;
    const sameScene = data.scenes?.findIndex(s => s.id === sceneId);
    projectData = normalizeProject(data);
    window.projectData = projectData;
    setBlueprintProjectData(projectData);
    if (sameScene >= 0) currentSceneIndex = sameScene;
    populateSceneList();
    projectNameEl.textContent = projectData.name || 'Proyecto sin nombre';
    renderHotspots();
    updateDirectrices();
    updateCommentDisplay(currentSceneIndex);
    if (projectData.scenes[currentSceneIndex]) updateBlueprintFromScene(projectData.scenes[currentSceneIndex]);
    Cloud.getProfileName(byUid).then(n => showMessage(`${n || 'Otro integrante'} actualizó el proyecto`, 2500));
}

async function openCloudProject(pid) {
    showMessage('Abriendo proyecto...', 0);
    const data = await Cloud.loadProject(pid);
    if (!data) { showMessage('No se encontró el proyecto', 3000); return false; }
    clearBlobs();
    currentProjectId = pid;
    Cloud.markSaved(data);
    store.set('mjv_lastProject', pid);
    applyProject(data, 0);
    Cloud.watchProject(pid, onRemoteProjectChange);
    showMessage(`Proyecto "${data.name || 'sin nombre'}" abierto`, 2000);
    return true;
}

async function createCloudProject(name) {
    clearBlobs();
    currentProjectId = Cloud.newProjectId();
    applyProject({ name: name || 'Proyecto nuevo', scenes: [], levels: [] }, 0);
    saveToLocalStorage();
    await Cloud.flushProjectSave();
    Cloud.watchProject(currentProjectId, onRemoteProjectChange);
}

// ---------- Modal de proyectos en la nube ----------
function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('es', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}
async function renderProjectList() {
    const list = document.getElementById('cloudProjectList');
    if (!list) return;
    list.innerHTML = '<p class="pm-hint" style="text-align:center">Cargando proyectos...</p>';
    let items = [];
    const local = !Cloud.isCloud();
    try { items = await (local ? Local : Cloud)[local ? 'list' : 'listProjects'](); } catch (e) { list.innerHTML = '<p class="pm-hint">No se pudo leer la lista</p>'; return; }
    if (!items.length) { list.innerHTML = '<p class="pm-hint" style="text-align:center">Todavía no hay proyectos guardados.</p>'; return; }
    const names = {};
    try {
        const ids = [...new Set(items.map(i => i.updatedBy).filter(Boolean))];
        await Promise.all(ids.map(async id => { names[id] = await Cloud.getProfileName(id); }));
    } catch (e) {}
    list.innerHTML = '';
    items.forEach(it => {
        const row = document.createElement('div');
        row.className = 'cloud-project-row' + (it.pid === (local ? localPid : currentProjectId) ? ' current' : '');
        const info = document.createElement('div');
        info.className = 'cloud-project-info';
        const t = document.createElement('div'); t.className = 'cloud-project-name'; t.textContent = it.name || 'Sin nombre';
        const m = document.createElement('div'); m.className = 'cloud-project-meta';
        m.textContent = `${it.scenes} escena${it.scenes !== 1 ? 's' : ''} · ${fmtDate(it.updatedAt)}${names[it.updatedBy] ? ' · ' + names[it.updatedBy] : ''}`;
        info.append(t, m);
        row.appendChild(info);
        if (!readOnly && (local || Cloud.getMe()?.canEdit)) {
            const del = document.createElement('div');
            del.className = 'cloud-project-del'; del.textContent = '×'; del.title = 'Eliminar proyecto';
            del.addEventListener('click', async (e) => {
                e.stopPropagation();
                const yes = await uiAsk({ title: 'Eliminar proyecto', text: local ? `Se elimina "${it.name}" de este navegador. No se puede deshacer.` : `Se elimina "${it.name}" para todo el equipo. No se puede deshacer.`, okLabel: 'Eliminar', danger: true });
                if (!yes) return;
                if (local) {
                    if (it.pid === localPid) startEmptyLocalProject('Proyecto nuevo');
                    await localChain;
                    await Local.remove(it.pid);
                } else await Cloud.deleteProject(it.pid);
                renderProjectList();
            });
            row.appendChild(del);
        }
        row.addEventListener('click', async () => {
            if (local && it.pid === localPid) return closeLoadProjectModal();
            if (await (local ? openLocalProject(it.pid) : openCloudProject(it.pid))) closeLoadProjectModal();
        });
        list.appendChild(row);
    });
}

// ---------- Panel de accesos (solo dueño / editores) ----------
async function openAccessPanel() {
    const modal = document.getElementById('accessModal');
    const body = document.getElementById('accessList');
    modal.classList.add('open');
    body.innerHTML = '<p class="pm-hint" style="text-align:center">Cargando...</p>';
    let rows = [];
    try { rows = await Cloud.listAccess(); } catch (e) {}
    if (!rows.length) { body.innerHTML = '<p class="pm-hint" style="text-align:center">Sin registros todavía.</p>'; return; }
    body.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'access-table';
    table.innerHTML = '<thead><tr><th>Integrante</th><th>Último ingreso</th><th>Ingresos</th></tr></thead>';
    const tb = document.createElement('tbody');
    rows.forEach(r => {
        const tr = document.createElement('tr');
        const c1 = document.createElement('td');
        const nm = document.createElement('div'); nm.textContent = r.name + (r.isMe ? ' (vos)' : '');
        const em = document.createElement('div'); em.className = 'access-email'; em.textContent = r.email || '';
        c1.append(nm, em);
        const c2 = document.createElement('td'); c2.textContent = fmtDate(r.last);
        const c3 = document.createElement('td'); c3.textContent = r.count || 1;
        c3.title = (r.history || []).slice(-10).reverse().map(fmtDate).join('\n');
        tr.append(c1, c2, c3);
        tb.appendChild(tr);
    });
    table.appendChild(tb);
    body.appendChild(table);
}

// ---------- Panel de ajustes del recorrido (transiciones) ----------
function syncSettingsPanel() {
    const s = projectData?.settings || {};
    const t = document.getElementById('setTransition');
    const d = document.getElementById('setTransitionMs');
    const dv = document.getElementById('setTransitionMsVal');
    if (t) t.value = s.transition || 'zoom';
    if (d) d.value = s.transitionMs || 900;
    if (dv) dv.textContent = `${((s.transitionMs || 900) / 1000).toFixed(1)} s`;
    document.getElementById('setAutoRotate')?.classList.toggle('active', !!s.autoRotate);
    document.getElementById('autoRotateOpts')?.classList.toggle('off', !s.autoRotate);
    const sp = document.getElementById('setAutoRotateSpeed'), dl = document.getElementById('setAutoRotateDelay');
    if (sp) { sp.value = s.autoRotateSpeed ?? 4; document.getElementById('setAutoRotateSpeedVal').textContent = `${sp.value}°/s`; }
    if (dl) { dl.value = s.autoRotateDelay ?? 4; document.getElementById('setAutoRotateDelayVal').textContent = `${dl.value} s`; }
}
function initSettingsPanel() {
    const btn = document.getElementById('settingsBtn');
    const panel = document.getElementById('settingsPanel');
    btn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const was = panel.classList.contains('enabled');
        if (!was) closeAllPanels();   // así no queda tapado por los botones del plano
        panel.classList.toggle('enabled', !was);
        btn.classList.toggle('enabled', !was);
        syncSettingsPanel();
    });
    document.getElementById('settingsPanelClose')?.addEventListener('click', () => {
        panel.classList.remove('enabled'); btn?.classList.remove('enabled');
    });
    document.getElementById('setAutoRotate')?.addEventListener('click', () => {
        projectData.settings.autoRotate = !projectData.settings.autoRotate;
        saveToLocalStorage();
        syncSettingsPanel();
    });
    document.getElementById('setAutoRotateSpeed')?.addEventListener('input', (e) => {
        projectData.settings.autoRotateSpeed = parseInt(e.target.value, 10);
        saveToLocalStorage();
        syncSettingsPanel();
    });
    document.getElementById('setAutoRotateDelay')?.addEventListener('input', (e) => {
        projectData.settings.autoRotateDelay = parseInt(e.target.value, 10);
        saveToLocalStorage();
        syncSettingsPanel();
    });
    document.getElementById('setTransition')?.addEventListener('change', (e) => {
        projectData.settings.transition = e.target.value;
        saveToLocalStorage();
    });
    document.getElementById('setTransitionMs')?.addEventListener('input', (e) => {
        projectData.settings.transitionMs = parseInt(e.target.value, 10);
        document.getElementById('setTransitionMsVal').textContent = `${(projectData.settings.transitionMs / 1000).toFixed(1)} s`;
        saveToLocalStorage();
    });
    document.getElementById('setTransitionPreview')?.addEventListener('click', () => {
        const n = projectData.scenes.length;
        if (n < 2) { showMessage('Necesitás al menos 2 escenas', 2000); return; }
        navigateToScene((currentSceneIndex + 1) % n, { yaw: cameraYaw + Math.PI, pitch: 0 });
    });
    document.getElementById('presentationBtn')?.addEventListener('click', () => setPresentation(true));
    document.getElementById('publishBtn')?.addEventListener('click', publishForClient);
    document.getElementById('repairBtn')?.addEventListener('click', repairFromRenders);
    document.getElementById('reviewBtn')?.addEventListener('click', openReview);
}

// ==========================================
// LINK PARA EL CLIENTE
// ==========================================
// Arma un ZIP con recorridos/<nombre>/ (datos + imágenes). Se descomprime dentro de
// private/360studio/ en la carpeta de la web y, al subirlo, queda en visor.html?r=<nombre>
const slugify = s => String(s || 'recorrido').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'recorrido';

const SITE = 'https://www.mjvstudio.com';
async function sha256hex(text) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// Imagen para compartir (WhatsApp, etc.): la vista actual, 1200×630, con el logo
async function makeCover() {
    renderer.render(scene, camera);
    const src = renderer.domElement;
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 630;
    const ctx = c.getContext('2d');
    const k = Math.max(1200 / src.width, 630 / src.height);
    ctx.drawImage(src, (1200 - src.width * k) / 2, (630 - src.height * k) / 2, src.width * k, src.height * k);
    try {
        const logo = await loadImg('img/logo.png');
        const w = 90, h = w * logo.naturalHeight / logo.naturalWidth;
        ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8;
        ctx.drawImage(logo, 1200 - w - 32, 32, w, h);
    } catch (e) {}
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
}
const escAttr = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function sharePage(slug, name, hasCover) {
    const url = `${SITE}/private/360studio/recorridos/${slug}/`;
    const title = `${name} · Recorrido 360° · MJV Studio`;
    const desc = 'Recorrido virtual 360° del proyecto. MJV Studio, arquitectura y diseño.';
    return `<!DOCTYPE html>
<html lang="es"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>${escAttr(title)}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="MJV Studio">
<meta property="og:title" content="${escAttr(title)}"><meta property="og:description" content="${escAttr(desc)}">
<meta property="og:url" content="${url}">
${hasCover ? `<meta property="og:image" content="${url}portada.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${url}portada.jpg">` : ''}
<meta http-equiv="refresh" content="0; url=../../visor.html?r=${slug}">
<script>location.replace('../../visor.html?r=${slug}' + location.hash);</script>
</head><body style="background:#000;color:#fff;font-family:sans-serif">
<p style="text-align:center;margin-top:40vh"><a style="color:#fff" href="../../visor.html?r=${slug}">Abrir el recorrido</a></p>
</body></html>
`;
}

async function publishForClient() {
    if (!projectData.scenes.length) { showMessage('El proyecto no tiene escenas', 2500); return; }
    if (!projectData.publishSlug) {
        projectData.publishSlug = `${slugify(projectData.name)}-${Math.random().toString(36).slice(2, 6)}`;
        saveToLocalStorage();
    }
    const slug = projectData.publishSlug;
    const link = `${SITE}/private/360studio/recorridos/${slug}/`;
    const pub = projectData.publish || {};
    const wrap = document.createElement('div');
    wrap.className = 'pm-modal open ui-ask publish-modal';
    wrap.innerHTML = `<div class="pm-modal-box" style="max-width:480px">
        <div class="pm-modal-header"><span>Link para el cliente</span><div class="pm-modal-close">&times;</div></div>
        <div class="pm-modal-body">
            <div class="pb-link"><input type="text" readonly class="pm-input"><button type="button" class="pb-copy">Copiar</button></div>
            <label class="pb-field"><span>Contraseña <small>(opcional)</small></span><input type="text" class="pm-input pb-pass" placeholder="${pub.passHash ? 'Tiene contraseña · escribí una nueva para cambiarla' : 'Sin contraseña'}"></label>
            ${pub.passHash ? '<label class="pb-check"><input type="checkbox" class="pb-nopass"> Quitar la contraseña</label>' : ''}
            <label class="pb-field"><span>Disponible hasta <small>(opcional)</small></span><input type="date" class="pm-input pb-exp"></label>
            <label class="pb-field"><span>WhatsApp para consultas <small>(opcional, con código de país)</small></span><input type="tel" class="pm-input pb-wa" placeholder="595 9XX XXX XXX"></label>
            <label class="pb-check"><input type="checkbox" class="pb-cover" checked> Usar la vista actual como imagen al compartir</label>
            <p class="pm-hint pb-steps">Se descarga <b>recorrido-${slug}.zip</b>. Descomprimilo dentro de <b>private/360studio</b> de tu web ("Extraer aquí") y hacé commit y push. Si cambiás algo, volvé a publicar: el link sigue igual.</p>
            <div class="pm-actions"><div class="pm-btn pm-btn--primary pb-ok">Descargar ZIP</div><div class="pm-btn pm-btn--secondary pb-cancel">Cancelar</div></div>
        </div></div>`;
    const $ = q => wrap.querySelector(q);
    $('.pb-link input').value = link;
    $('.pb-exp').value = pub.expires || '';
    $('.pb-wa').value = projectData.settings?.contactWhatsapp || '';
    $('.pb-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); $('.pb-copy').textContent = 'Copiado ✓'; } catch (e) { $('.pb-link input').select(); } });
    const close = () => { wrap.remove(); window.enableCameraDrag?.(); };
    $('.pm-modal-close').addEventListener('click', close);
    $('.pb-cancel').addEventListener('click', close);
    $('.pb-ok').addEventListener('click', async () => {
        const pass = $('.pb-pass').value.trim();
        const next = { ...pub, expires: $('.pb-exp').value || null };
        if ($('.pb-nopass')?.checked) { delete next.passHash; delete next.salt; }
        if (pass) {
            if (!crypto?.subtle) { showMessage('Para poner contraseña abrí el Studio desde https://', 4000); return; }
            next.salt = Math.random().toString(36).slice(2, 10);
            next.passHash = await sha256hex(next.salt + pass);
        }
        projectData.publish = next;
        projectData.settings.contactWhatsapp = $('.pb-wa').value.replace(/[^\d]/g, '');
        saveToLocalStorage();
        const cover = $('.pb-cover').checked ? await makeCover().catch(() => null) : null;
        close();
        try { await navigator.clipboard?.writeText(link); } catch (e) {}
        const extra = { 'index.html': sharePage(slug, projectData.name || 'Proyecto', !!cover) };
        if (cover) extra['portada.jpg'] = cover;
        await exportProjectAsZip({ prefix: `recorridos/${slug}/`, filename: `recorrido-${slug}.zip`, doneMsg: 'ZIP listo · el link quedó copiado', extra, lowRes: true });
    });
    document.body.appendChild(wrap);
    window.disableCameraDrag?.();
}

// Modo presentación: oculta todas las herramientas de edición
function setPresentation(on) {
    if (!on && window.STUDIO_VIEWER) return;   // el cliente no puede pasar a editar
    document.body.classList.toggle('presentation', on);
    if (!on) { fullscreenToggle?.classList.remove('enabled'); if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {}); }
    if (on && window.STUDIO_VIEWER) { closeAllPanels(); return; }
    if (on) {
        closeAllPanels();
        document.getElementById('settingsPanel')?.classList.remove('enabled');
        openYawLimitPanel(false);
        fullscreenToggle?.classList.add('enabled');
        showMessage('Modo presentación · tocá el botón de pantalla completa o Esc para volver a editar', 3000);
    }
}

// Usuario sin permiso de escritura: el Studio funciona como visor
function setReadOnly(on) {
    readOnly = on;
    document.body.classList.toggle('readonly', on);
}

// ==========================================
// BLOQUE 13: INICIALIZACIÓN PRINCIPAL
// ==========================================
async function init() {
    const cloud = await Cloud.initCloud();
    await Drive.initDrive();
    const params = new URLSearchParams(location.search);

    if (cloud) {
        document.body.classList.add('cloud');
        if (!cloud.canWrite) setReadOnly(true);
        projectData = normalizeProject({ name: 'MJV Studio', scenes: [], levels: [] });
    } else {
        if (!window.APP_DATA) { showMessage('Error: data.js no encontrado.', 10000); return; }
        window.ORIGINAL_APP_DATA = JSON.parse(JSON.stringify(window.APP_DATA));
        // En la web el último proyecto se recupera más abajo, con sus imágenes (initLocalSave)
        if (window.STUDIO_WEB || !loadFromLocalStorage()) projectData = JSON.parse(JSON.stringify(window.APP_DATA));
        normalizeProject(projectData);
    }
    window.projectData = projectData;
    const bootName = document.querySelector('#bootScreen .boot-name');
    if (bootName && projectData.name) bootName.textContent = projectData.name;

    initThree();
    initDestinationPanel();
    initInfoModal();
    populateSceneList();
    applyGlobalSettings();

    initBlueprint(projectData, currentSceneIndex, camera, () => { lastLocalEdit = Date.now(); saveToLocalStorage(); }, showMessage);

    window.updateBlueprintFromScene = updateBlueprintFromScene;
    window.preloadBlueprintImage = preloadBlueprintImage;
    window.updateBlueprintDotPosition = (await import('./blueprint.js')).updateBlueprintDotPosition;

    window.getCurrentSceneIndex = () => currentSceneIndex;
    window.saveToLocalStorage = () => { lastLocalEdit = Date.now(); saveToLocalStorage(); };
    window.isReadOnly = () => readOnly;
    window.showMessage = showMessage;
    window.WF = WF;

    initHotspotEditor();
    initAddScenesModal();
    initCommentSystem();
    initReplaceSceneModal();
    initSettingsPanel();
    initYawLimitPanel();
    initExclusivePanels();

    if (cloud) {
        Cloud.onSaveStatus((st, msg) => {
            const el = document.getElementById('saveStatus');
            if (!el) return;
            el.dataset.state = st;
            el.textContent = st === 'saving' ? 'Guardando…' : st === 'pending' ? 'Cambios sin guardar' : st === 'saved' ? 'Guardado en la nube ✓' : (msg || 'Error al guardar');
            if (st === 'error') showMessage(msg || 'Error al guardar', 4000);
        });
        window.addEventListener('beforeunload', () => Cloud.flushProjectSave());
        Cloud.logAccess();
        const me = Cloud.getMe();
        const userBadge = document.getElementById('userBadge');
        if (userBadge && me) {
            userBadge.textContent = (me.name || 'Usuario') + (readOnly ? ' · solo lectura' : '');
            userBadge.style.display = '';
        }
        if (me && (me.isOwner || me.canEdit)) {
            const ab = document.getElementById('accessBtn');
            if (ab) { ab.style.display = ''; ab.addEventListener('click', openAccessPanel); }
        }
        // Abrir el último proyecto usado (o el más reciente)
        let opened = false;
        const wanted = params.get('p') || store.get('mjv_lastProject');
        try {
            if (wanted) opened = await openCloudProject(wanted);
            if (!opened) {
                const list = await Cloud.listProjects();
                if (list.length) opened = await openCloudProject(list[0].pid);
            }
        } catch (e) { console.warn(e); }
        if (!opened) {
            if (readOnly) loadScene(0);
            else await createCloudProject('Proyecto nuevo');
        }
    } else {
        setBlueprintProjectData(projectData);
        await initLocalSave();
        const last = localOn() && store.get('mjv_lastLocalProject');
        if (!last || !await openLocalProject(last)) { resetHistory(); loadLevelAspects(); loadScene(0); }
        updateContactButton();
    }
    if (params.get('view') === '1') setPresentation(true);
    if (window.STUDIO_VIEWER) {
        document.body.classList.add('viewer');
        setReadOnly(true);
        setPresentation(true);
    }
    
    window.getHotspotWorldPos = (yawRad, pitchRad) => {
        const baseX = Math.sin(yawRad) * Math.cos(pitchRad) * WF.radius;
        const baseY = Math.sin(pitchRad) * WF.radius;
        const baseZ = Math.cos(yawRad) * Math.cos(pitchRad) * WF.radius;
        return new THREE.Vector3(baseX + WF.position.x, baseY + WF.position.y, baseZ + WF.position.z);
    };
    window.getScreenCoordsFromWorldPos = (worldPos) => {
        const proj = worldPos.clone().project(camera);
        const cameraDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        if (cameraDir.dot(worldPos) <= 0) return null;
        return { left: ((proj.x + 1) / 2) * window.innerWidth, top: ((-proj.y + 1) / 2) * window.innerHeight };
    };
    window.updateHotspotPositions = updateHotspotPositions;
    
    window.showThumbnailForScene = (sceneId, targetElement) => {
        if (window._currentThumbnailHover) window._currentThumbnailHover.remove();
        const thumbDiv = document.createElement('div');
        thumbDiv.className = 'scene-thumbnail-hover';
        const img = document.createElement('img');
        const base = `project/${sceneId}/1/front.`;
        const exts = ['jpg', 'png', 'jpeg', 'webp'];
        const known = exts.find(e => hasImage(base + e));
        if (known) img.src = resolveUrl(base + known);
        else {
            const tryNext = (i) => { if (i >= exts.length) return; img.onerror = () => tryNext(i + 1); img.src = SERVER_BASE + base + exts[i]; };
            tryNext(0);
        }
        thumbDiv.appendChild(img);
        document.body.appendChild(thumbDiv);
        window._currentThumbnailHover = thumbDiv;
        const rect = targetElement.getBoundingClientRect();
        thumbDiv.style.right = 'auto';
        thumbDiv.style.left = `${Math.max(8, rect.left - 170)}px`;
        thumbDiv.style.top = `${Math.min(rect.top + rect.height / 2, window.innerHeight - 110)}px`;
    };
    // Vista previa al pasar el mouse por un punto del plano
    window.showPlanPreview = (sceneObj, dot) => {
        window.hidePlanPreview();
        const card = document.createElement('div');
        card.id = 'planPreview';
        const img = document.createElement('img');
        const base = `project/${sceneObj.id}/1/front.`;
        const exts = ['jpg', 'png', 'jpeg', 'webp'];
        const known = exts.find(e => hasImage(base + e));
        if (known) img.src = resolveUrl(base + known);
        else {
            const tryNext = (i) => { if (i >= exts.length) return; img.onerror = () => tryNext(i + 1); img.src = SERVER_BASE + base + exts[i]; };
            tryNext(0);
        }
        const name = document.createElement('div');
        name.textContent = sceneObj.name || sceneObj.id;
        card.append(img, name);
        document.body.appendChild(card);
        // a la izquierda del punto (el plano está sobre la derecha de la pantalla)
        const r = dot.getBoundingClientRect();
        const w = 240, h = card.offsetHeight || 190;
        let left = r.left - w - 14;
        if (left < 8) left = Math.min(window.innerWidth - w - 8, r.right + 14);
        card.style.left = `${left}px`;
        card.style.top = `${Math.max(8, Math.min(window.innerHeight - h - 8, r.top + r.height / 2 - h / 2))}px`;
    };
    window.hidePlanPreview = () => document.getElementById('planPreview')?.remove();
    window.hideThumbnail = () => {
        if (window._currentThumbnailHover) {
            window._currentThumbnailHover.remove();
            window._currentThumbnailHover = null;
        }
    };
    
    saveChangesBtn?.addEventListener('click', handleSaveChanges);
    infoGeneralBtn?.addEventListener('click', toggleInfoText);
    addLinkBtn?.addEventListener('click', () => { if (!readOnly) createTempLinkHotspot(); });
    addInfoBtn?.addEventListener('click', () => { if (!readOnly) onAddInfoClick(); });
    wireframeToggle?.addEventListener('click', () => toggleWireframe());
    sceneListToggle.addEventListener('click', toggleSceneList);

    // Nuevo proyecto
    document.getElementById('newProjectBtn')?.addEventListener('click', async () => {
        if (readOnly) return;
        if (Cloud.isCloud()) {
            const name = await uiAsk({ title: 'Proyecto nuevo', text: 'Nombre del proyecto:', input: 'Proyecto nuevo', okLabel: 'Crear' });
            if (name === null) return;
            await Cloud.flushProjectSave();
            await createCloudProject(name.trim() || 'Proyecto nuevo');
            showMessage('Proyecto creado · añadí escenas desde la lista', 3000);
            return;
        }
        if (localOn()) {
            const name = await uiAsk({ title: 'Proyecto nuevo', text: 'El proyecto actual queda guardado en este navegador. Nombre del nuevo:', input: 'Proyecto nuevo', okLabel: 'Crear' });
            if (name === null) return;
            await flushLocalSave();
            if (localPending) { showMessage('El proyecto actual no se pudo guardar: exportá el ZIP primero', 5000); return; }
            startEmptyLocalProject(name.trim() || 'Proyecto nuevo');
            showMessage('Proyecto creado', 2000);
            return;
        }
        if (await uiAsk({ title: 'Proyecto nuevo', text: 'Se perderán los cambios no exportados del proyecto actual.', okLabel: 'Crear', danger: true })) {
            clearBlobs();
            applyProject(JSON.parse(JSON.stringify(window.ORIGINAL_APP_DATA)), 0);
            saveToLocalStorage();
            showMessage('Nuevo proyecto creado', 2000);
        }
    });

    // Cargar proyecto (nube) / ZIP
    document.getElementById('loadProjectBtn')?.addEventListener('click', () => {
        openLoadProjectModal();
        if (Cloud.isCloud()) renderProjectList();
        else if (localOn()) flushLocalSave().then(renderProjectList);
    });
    document.getElementById('loadProjectModalClose')?.addEventListener('click', closeLoadProjectModal);
    document.getElementById('loadProjectModal')?.addEventListener('click', (e) => {
        if (e.target === document.getElementById('loadProjectModal')) closeLoadProjectModal();
    });
    document.getElementById('accessModalClose')?.addEventListener('click', () => document.getElementById('accessModal').classList.remove('open'));
    document.getElementById('accessModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'accessModal') e.target.classList.remove('open');
    });
    const loadDropZone = document.getElementById('loadDropZone');
    const loadFileInput = document.getElementById('loadProjectFile');
    loadDropZone?.addEventListener('click', () => loadFileInput.click());
    loadFileInput?.addEventListener('change', (e) => { if (e.target.files[0]) loadProjectFromZip(e.target.files[0]); e.target.value = ''; });
    loadDropZone?.addEventListener('dragover', (e) => { e.preventDefault(); loadDropZone.classList.add('drag-over'); });
    loadDropZone?.addEventListener('dragleave', () => loadDropZone.classList.remove('drag-over'));
    loadDropZone?.addEventListener('drop', (e) => {
        e.preventDefault(); loadDropZone.classList.remove('drag-over');
        const f = e.dataTransfer.files[0];
        if (f && f.name.toLowerCase().endsWith('.zip')) loadProjectFromZip(f);
        else showMessage('Seleccioná un archivo .zip', 2000);
    });

    blueprintToggle = document.getElementById('blueprintToggle');
    blueprintContainer = document.getElementById('blueprintContainer');
    blueprintConfigToggle = document.getElementById('blueprintConfigToggle');
    blueprintControls = document.getElementById('blueprintControls');
    // fuera del contenedor del plano (que está transformado), así se ubica sobre los botones y no detrás
    if (blueprintControls && blueprintControls.parentElement !== document.body) document.body.appendChild(blueprintControls);
    blueprintEyeBtn = document.getElementById('blueprintEyeBtn');
    blueprintAreaBtn = document.getElementById('blueprintAreaBtn');
    
    if (blueprintToggle) blueprintToggle.addEventListener('click', toggleBlueprint);
    
    // Pantalla completa = modo presentación (al salir de pantalla completa se vuelve a editar)
    const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
    const fsEnter = () => {
        const el = document.documentElement;
        const r = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.();
        r?.catch?.(() => {});
    };
    const fsExit = () => { if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); };
    fullscreenToggle.addEventListener('click', () => {
        if (window.STUDIO_VIEWER) { fsOn() ? fsExit() : fsEnter(); return; }
        if (document.body.classList.contains('presentation')) { fsExit(); setPresentation(false); }
        else { setPresentation(true); fsEnter(); }
    });
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => {
        const on = fsOn();
        document.body.classList.toggle('fs', on);
        fullscreenToggle.classList.toggle('enabled', on || document.body.classList.contains('presentation'));
        if (!on && !window.STUDIO_VIEWER && document.body.classList.contains('presentation')) setPresentation(false);
    }));
    // Giroscopio: solo en pantallas táctiles con sensor
    const gyroBtn = document.getElementById('gyroBtn');
    if (gyroBtn && 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches) {
        gyroBtn.classList.add('available');
        gyroBtn.addEventListener('click', toggleGyro);
    }
    // Google Drive (solo en tu web, con el ID de Google configurado)
    if (Drive.canSaveToDrive?.()) document.body.classList.add('gdrive');
    document.getElementById('driveSaveBtn')?.addEventListener('click', saveProjectToDrive);
    document.getElementById('driveOpenBtn')?.addEventListener('click', openDriveFolderProject);
    document.getElementById('driveLinkBtn')?.addEventListener('click', openDriveLinkChooser);
    document.getElementById('driveUpdateBtn')?.addEventListener('click', applyDriveChanges);
    document.getElementById('addFromDeviceInput')?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length) previewImagesToAdd(files).catch(err => { console.error(err); showMessage('No se pudieron leer las imágenes', 3000); });
    });
    setDriveLinkUi();
    if (Drive.canSaveToDrive?.()) { scheduleSourcesCheck(); startPresence(); }
    document.getElementById('driveStatus')?.addEventListener('click', async (e) => {
        const st = e.currentTarget.dataset.state;
        if (st !== 'connect' && st !== 'error') return;
        if (st === 'error' && driveLastError) showMessage(driveLastError, 5000);
        if (await driveSignInIfNeeded()) { driveDirty = true; runDriveSync(true); checkDriveSources(true); }
    });
    // Menú Archivo
    const fileBtn = document.getElementById('fileBtn'), fileMenu = document.getElementById('fileMenu');
    fileBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !fileMenu.classList.contains('enabled');
        if (open) closeAllPanels();
        fileMenu.classList.toggle('enabled', open);
        fileBtn.classList.toggle('enabled', open);
    });
    fileMenu?.addEventListener('click', () => { fileMenu.classList.remove('enabled'); fileBtn?.classList.remove('enabled'); });
    document.addEventListener('pointerdown', (e) => {
        if (fileMenu?.classList.contains('enabled') && !fileMenu.contains(e.target) && !fileBtn.contains(e.target)) {
            fileMenu.classList.remove('enabled'); fileBtn?.classList.remove('enabled');
        }
    });
    initBarTips();
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.body.classList.contains('presentation')) setPresentation(false);
    });
    document.getElementById('exitPresentationBtn')?.addEventListener('click', () => setPresentation(false));
    
    projectNameEl.addEventListener('click', editProjectName);
    sceneNameDisplay.addEventListener('click', editCurrentSceneName);
    
    animate();
}

function applyInitialView(sceneData, view) {
    const params = { ...(sceneData.initialViewParameters || { yaw: 0, pitch: 0, fov: 1.2 }), ...(view || {}) };
    cameraYaw = params.yaw || 0;
    cameraPitch = params.pitch || 0;
    camera.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, (params.fov || 1.2) * 50));
    camera.updateProjectionMatrix();
    updateCameraRotation();
    setTimeout(syncYawLimitPanel, 0);   // el panel muestra la escena nueva
}

function loadInfoText(sceneId) {
    if (Cloud.isCloud()) { infoTextContent.textContent = 'No hay información adicional para esta escena.'; return; }
    fetch(`${SERVER_BASE}project/${sceneId}/info.txt`)
        .then(res => res.ok ? res.text() : null)
        .then(text => {
            if (text) infoTextContent.textContent = text;
            else infoTextContent.textContent = 'No hay información adicional para esta escena.';
        })
        .catch(() => { infoTextContent.textContent = 'No se pudo cargar la información.'; });
}

init();


// ==========================================
// v1.5.2: MENÚ ARCHIVO EN FILA Y NOMBRES DE LOS BOTONES
// ==========================================
// Nombre del botón: aparece suave justo encima del botón, en vez del cartel negro del navegador
const TIP_SEL = '.bar-btn, .file-item, .view-btn, #driveUpdateBtn, #addInfoBtn, #infoStyleBtn, #addCommentBtn, #addScenesBtn, #exitPresentationBtn';
function initBarTips() {
    const tip = document.createElement('div');
    tip.id = 'barTip';
    tip.innerHTML = '<span class="bt-label"></span>';
    document.body.appendChild(tip);
    const label = tip.querySelector('.bt-label');
    let current = null, timer = 0;
    const hide = () => { clearTimeout(timer); current = null; tip.classList.remove('show'); };
    const show = (el) => {
        const text = el.dataset.tip;
        if (!text) return;
        current = el;
        label.textContent = text;
        tip.classList.remove('show', 'down');
        const r = el.getBoundingClientRect();
        if (!r.width) return;
        const down = r.top < 70;                 // sin lugar arriba: baja
        tip.classList.toggle('down', down);
        const cx = r.left + r.width / 2;
        tip.style.left = cx + 'px';
        tip.style.top = (down ? r.bottom + 6 : r.top - 6) + 'px';
        // el texto se corre para no salir de la pantalla; la línea queda centrada en el botón
        const lw = label.offsetWidth;
        let shift = 0;
        if (cx - lw / 2 < 8) shift = 8 - (cx - lw / 2);
        if (cx + lw / 2 > innerWidth - 8) shift = (innerWidth - 8) - (cx + lw / 2);
        label.style.setProperty('--shift', shift + 'px');
        void tip.offsetWidth;
        tip.classList.add('show');
    };
    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const el = e.target.closest?.(TIP_SEL);
        if (!el || el === current) return;
        if (el.title) { el.dataset.tip = el.title; el.setAttribute('aria-label', el.title); el.removeAttribute('title'); }
        hide();
        current = el;
        timer = setTimeout(() => { if (current === el && el.matches(':hover')) show(el); }, 180);
    });
    document.addEventListener('pointerout', (e) => {
        if (!current) return;
        if (!current.contains(e.relatedTarget)) hide();
    });
    document.addEventListener('pointerdown', hide, true);
    // en pantallas táctiles: mantener apretado un botón muestra su nombre (y ese toque no lo activa)
    let lp = 0, lpEl = null, lpX = 0, lpY = 0, swallow = null;
    document.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        const el = e.target.closest?.(TIP_SEL);
        if (!el) return;
        if (el.title) { el.dataset.tip = el.title; el.setAttribute('aria-label', el.title); el.removeAttribute('title'); }
        lpEl = el; lpX = e.clientX; lpY = e.clientY;
        clearTimeout(lp);
        lp = setTimeout(() => {
            if (!lpEl) return;
            show(lpEl); swallow = lpEl;
            navigator.vibrate?.(10);
            setTimeout(hide, 1600);
        }, 450);
    }, true);
    const cancelLp = () => { clearTimeout(lp); lpEl = null; };
    document.addEventListener('pointermove', (e) => { if (lpEl && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) cancelLp(); }, true);
    document.addEventListener('pointerup', cancelLp, true);
    document.addEventListener('pointercancel', cancelLp, true);
    document.addEventListener('click', (e) => { if (swallow && swallow.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } swallow = null; }, true);
    document.addEventListener('contextmenu', (e) => { if (e.target.closest?.(TIP_SEL)) e.preventDefault(); }, true);
    window.addEventListener('blur', hide);
    window.addEventListener('wheel', hide, { passive: true });
}


// ==========================================
// v1.7.0 · ETAPA 1: RECONECTAR SOLO, QUIÉN ESTÁ EDITANDO, MODO "SOLO RENDERS"
// ==========================================
// Reconectar con Google en el primer clic (el navegador solo deja abrir la ventana de Google con un clic tuyo)
let reconnectArmed = false, reconnectFailed = false;
function armDriveReconnect() {
    if (reconnectArmed || reconnectFailed || (readOnly && !rendersOnly)) return;
    reconnectArmed = true;
    const go = async () => {
        document.removeEventListener('pointerdown', go, true);
        reconnectArmed = false;
        if (Drive.googleSignedIn() || !driveLinked()) return;
        try {
            await Drive.googleSignIn();
            driveDirty = true;
            if (!rendersOnly) runDriveSync(true);
            checkDriveSources(true);
            presenceTick();
        } catch (e) { reconnectFailed = true; setDriveStatus('connect', 'Drive: tocá para conectar'); }
    };
    document.addEventListener('pointerdown', go, true);
}
// un minuto antes de que venza la hora de Google se prepara la reconexión
setInterval(() => {
    if (driveLinked() && Drive.googleSignedIn() && Drive.googleTokenLeft() < 90000) armDriveReconnect();
}, 30000);

// ---------- Presencia ----------
const SESSION_ID = Math.random().toString(36).slice(2, 10);
const PRESENCE_TTL = 3 * 60 * 1000;
let rendersOnly = false, presenceOthers = [], presenceTimer = null, presenceAsked = null;
async function presenceTick() {
    if (!driveLinked() || !Drive.googleSignedIn() || document.hidden || window.STUDIO_VIEWER) return;
    const meta = projectData.drive, pid = meta.folderId;
    try {
        const map = await Drive.readPresence(meta);
        const now = Date.now();
        for (const k of Object.keys(map)) if (now - (map[k]?.t || 0) > PRESENCE_TTL) delete map[k];
        map[SESSION_ID] = { name: window.STUDIO_USER?.name || 'Alguien', user: window.STUDIO_USER?.user || '', t: now, mode: rendersOnly ? 'renders' : 'edit' };
        await Drive.writePresence(meta, map);
        if (projectData.drive?.folderId !== pid) return;
        const me = window.STUDIO_USER?.user;
        presenceOthers = Object.entries(map).filter(([k]) => k !== SESSION_ID)
            .map(([, v]) => (me && v.user === me) ? { ...v, name: 'Vos en otra pestaña o compu' } : v);
        renderPresence();
        // al abrir un proyecto que otro está editando, se ofrece entrar solo a subir renders
        const editing = presenceOthers.filter(o => o.mode === 'edit');
        if (editing.length && !rendersOnly && presenceAsked !== pid && !readOnly) {
            presenceAsked = pid;
            const who = [...new Set(editing.map(o => o.name))].join(' y ');
            const c = await uiAsk({ title: `${who} está editando este proyecto`,
                text: 'Si los dos cambian el recorrido a la vez, uno puede pisar lo del otro. Podés entrar solo a subir renders: se guardan en la carpeta Renders y a quien edita le aparece el aviso para actualizar.',
                okLabel: 'Solo subir renders', cancelLabel: 'Editar igual' });
            if (c === true) setRendersOnly(true);
        }
    } catch (e) { console.warn('Drive: presencia', e); }
}
function renderPresence() {
    let bar = document.getElementById('presenceBar');
    const others = presenceOthers;
    if (!others.length && !rendersOnly) { bar?.remove(); return; }
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'presenceBar';
        document.getElementById('cloudBar')?.appendChild(bar);
    }
    const names = others.map(o => `${o.name}${o.mode === 'renders' ? ' (subiendo renders)' : ''}`);
    bar.innerHTML = '';
    if (names.length) {
        const s = document.createElement('span');
        s.className = 'pr-who';
        s.textContent = `● ${[...new Set(names)].join(', ')} también ${others.length > 1 ? 'están' : 'está'} acá`;
        bar.appendChild(s);
    }
    if (rendersOnly) {
        const up = document.createElement('button');
        up.type = 'button'; up.className = 'pr-btn'; up.textContent = 'Subir renders';
        up.addEventListener('click', () => document.getElementById('rendersOnlyInput')?.click());
        const ex = document.createElement('button');
        ex.type = 'button'; ex.className = 'pr-btn pr-btn--ghost'; ex.textContent = 'Pasar a editar';
        ex.addEventListener('click', async () => {
            const ok = await uiAsk({ title: 'Pasar a editar', text: 'Se vuelve a abrir el proyecto desde Drive con lo último guardado, para que no pises lo de los demás.', okLabel: 'Pasar a editar' });
            if (ok !== true) return;
            setRendersOnly(false);
            if (projectData.drive?.jsonId) openDriveProject(projectData.drive.jsonId, projectData.name);
        });
        const tag = document.createElement('span');
        tag.className = 'pr-mode'; tag.textContent = 'Modo solo renders';
        bar.append(tag, up, ex);
    }
}
function setRendersOnly(on) {
    rendersOnly = on;
    setReadOnly(on);
    document.body.classList.toggle('renders-only', on);
    if (on) { clearTimeout(driveTimer); driveDirty = false; }
    renderPresence();
    presenceTick();
    showMessage(on ? 'Modo solo renders: lo que subas va a la carpeta Renders' : 'Modo edición', 3000);
}
// en modo solo renders, los archivos van derecho a Renders (cada 6 caras con el mismo nombre de carpeta, en una subcarpeta)
async function uploadRendersOnly(files) {
    if (!driveLinked() || !files.length) return;
    if (!await driveSignInIfNeeded()) return;
    const meta = projectData.drive;
    try {
        await Drive.ensureProjectStructure(meta);
        let n = 0;
        for (const f of files) {
            showMessage(`Subiendo a Renders ${++n}/${files.length}…`, 0);
            await Drive.uploadRender(f, meta.rendersId);
        }
        showMessage(`${files.length} render${files.length > 1 ? 's' : ''} en Drive ✓ · a quien edita le aparece el aviso para actualizar`, 5000);
    } catch (e) { console.error(e); showMessage(Drive.driveErrorText(e), 5000); }
}
function startPresence() {
    clearInterval(presenceTimer);
    presenceTimer = setInterval(presenceTick, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) presenceTick(); });
    document.getElementById('rendersOnlyInput')?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        uploadRendersOnly(files);
    });
}

// ==========================================
// v1.7.1: AVISO DE VERSIÓN NUEVA
// ==========================================
// Cada 5 minutos (y al volver a la pestaña) se mira la versión publicada; si hay otra, se ofrece actualizar
let newVersionShown = false;
async function checkNewVersion() {
    if (newVersionShown || window.STUDIO_VIEWER || !window.STUDIO_VERSION || location.protocol === 'file:') return;
    try {
        const html = await (await fetch(`index.html?_=${Date.now()}`, { cache: 'no-store' })).text();
        const m = html.match(/STUDIO_VERSION\s*=\s*'([^']+)'/);
        if (!m || m[1] === window.STUDIO_VERSION) return;
        newVersionShown = true;
        const bar = document.createElement('div');
        bar.id = 'newVersionBar';
        bar.innerHTML = `<span>Hay una versión nueva del Studio (v${m[1]})</span><button type="button">Actualizar</button>`;
        bar.querySelector('button').addEventListener('click', async () => {
            bar.querySelector('button').disabled = true;
            await flushLocalSave?.();
            if (driveDirty && !rendersOnly) { try { await runDriveSync(); } catch (e) {} }
            location.reload();
        });
        document.body.appendChild(bar);
    } catch (e) {}
}
if (!window.STUDIO_VIEWER) {
    setInterval(checkNewVersion, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNewVersion(); });
}

// ==========================================
// v1.7.4: RECORRIDO GUIADO
// ==========================================
// Pasa solo por todos los espacios, en el orden de la lista, girando despacio en cada uno.
// Cualquier toque, arrastre o tecla lo frena.
let tourOn = false, tourToken = 0;
const TOUR_DWELL = 9000;
function setTourBtn() {
    const b = document.getElementById('tourBtn');
    if (!b) return;
    b.classList.toggle('enabled', tourOn);
    b.dataset.tip = tourOn ? 'Frenar el recorrido' : 'Recorrido guiado (pasa solo por todos los espacios)';
    b.innerHTML = tourOn ? '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
}
async function startTour() {
    if (!projectData?.scenes?.length) return;
    tourOn = true;
    const token = ++tourToken;
    setTourBtn();
    closeAllPanels?.();
    track('recorrido-guiado', {});
    while (tourOn && token === tourToken) {
        await new Promise(r => setTimeout(r, TOUR_DWELL));
        if (!tourOn || token !== tourToken) break;
        const next = (currentSceneIndex + 1) % projectData.scenes.length;
        await navigateToScene(next);
    }
}
function stopTour() {
    if (!tourOn) return;
    tourOn = false; tourToken++;
    setTourBtn();
    touchedNow?.();
}
function initTour() {
    const b = document.getElementById('tourBtn');
    if (!b) return;
    setTourBtn();
    b.addEventListener('click', (e) => { e.stopPropagation(); tourOn ? stopTour() : startTour(); });
    const stopIfUser = (e) => { if (tourOn && !e.target.closest?.('#tourBtn')) stopTour(); };
    document.addEventListener('pointerdown', stopIfUser, true);
    document.addEventListener('wheel', stopIfUser, { capture: true, passive: true });
    document.addEventListener('keydown', (e) => { if (tourOn && e.key !== 'F11') stopTour(); }, true);
}
initTour();

// para pruebas automáticas
window.__dbg = { get idx() { return currentSceneIndex; }, get tourOn() { return tourOn; }, apply: () => applyDriveChanges(), variantOf: (n) => variantOf(n), sk: (n) => sceneKey(cleanSceneName(n)), deleteScene: (i) => deleteScene(i), checkVersion: () => checkNewVersion(), expire: () => Drive._expireForTest(), presence: () => presenceTick(), get rendersOnly() { return rendersOnly; }, checkDrive: (f) => checkDriveSources(f), get driveChanges() { return driveChanges; }, get yaw() { return cameraYaw; }, set yaw(v) { cameraYaw = v; updateCameraRotation(); }, get grid() { return wireframeVisible; } };
