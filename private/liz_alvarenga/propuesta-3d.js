/* =====================================================================
   MODELO 3D de la vivienda (Etapa 2) — usa three.js del sitio (private/vendor/three)
   - Terreno de 12 × 30 m con muro perimetral bajo, vivienda de una planta, garaje y quincho al fondo
   - Arrastrar: gira · ruedita / pellizco: acerca · botones: con techo / sin techo (se ven los ambientes)
   - Solo dibuja mientras la sección está a la vista; gira solo hasta que la persona lo toca
   - Avisa cada cambio con el evento 'ppconfig' (propuesta.js lo cuenta en las estadísticas)
   - Es una MUESTRA: la distribución es el esquema de la Etapa 1, no el diseño final
   ===================================================================== */
import * as THREE from 'three';

const wrap = document.getElementById('pp-model');
const canvas = document.getElementById('pp-canvas');
if (wrap && canvas) init();

function init() {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const scene = new THREE.Scene();
    const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
    const skyCol = () => (dark() ? 0x3c4650 : 0xeaf4fb);
    const setSky = () => { renderer.setClearColor(skyCol()); scene.fog = new THREE.Fog(skyCol(), 45, 95); };
    setSky();
    new MutationObserver(() => { setSky(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 250);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a86, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(6, 16, -10); scene.add(sun);

    const mat = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85 }, o));
    const M = {
        wall: mat(0xfff6ea), roof: mat(0xe9e4da), slab: mat(0xf29b7a, { roughness: 0.8 }),
        glass: mat(0x9fd6f2, { roughness: 0.15, transparent: true, opacity: 0.85 }), wood: mat(0xf5c15a, { roughness: 0.7 }),
        fence: mat(0xdcd7cf), path: mat(0xe8e2d6), lawn: mat(0xcfeac0, { roughness: 1 }), street: mat(0xb9b9b6, { roughness: 1 }),
        z1: mat(0xf7d9a8), z2: mat(0xbcd9ef), z3: mat(0xd9d2e9), z4: mat(0xf2b9a0), car: mat(0x7fb3e6, { roughness: 0.4 }),
        trunk: mat(0xb48c6c, { roughness: 1 }), leaf1: mat(0x9fd89a, { roughness: 1, flatShading: true }), leaf2: mat(0x7cc7a0, { roughness: 1, flatShading: true }),
        grill: mat(0x8a8580), line: new THREE.LineBasicMaterial({ color: 0x3a3b3b, transparent: true, opacity: 0.35 })
    };
    const world = new THREE.Group(); scene.add(world);
    const S = { yaw: -0.9, pitch: 0.55, dist: 40, auto: !reduce, roof: 1 };

    /* Planta en metros: x = fondo desde la calle (0 a 30), y = ancho (0 a 12). En 3D: X = x - 15, Z = y - 6 */
    const P = (x, y) => [x - 15, y - 6];
    const ROOMS = [ // x0, x1, y0, y1, zona
        [3, 8, 0, 3, 'z3'], [3, 7.5, 3, 7, 'z1'], [7.5, 10.5, 3, 7, 'z1'], [10.5, 13, 3, 7, 'z1'], [13, 15.3, 3, 5, 'z3'], [13, 15.3, 5, 7, 'z3'],
        [3, 15.3, 7, 8, 'path'], [3, 7.5, 8, 11, 'z2'], [7.5, 11, 8, 11, 'z2'], [11, 15.3, 8, 11, 'z2']];
    const H = 2.7;

    const box = (w, h, d, m, x, y, z, edges) => {
        const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.position.set(x, y, z);
        if (!edges) return g;
        const grp = new THREE.Group(); grp.add(g);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g.geometry), M.line); e.position.copy(g.position); grp.add(e); return grp;
    };
    const area = (x0, x1, y0, y1, h, m, yb = 0, edges = false) => {
        const [a, b] = P(x0, y0), [c, d] = P(x1, y1);
        return box(c - a, h, d - b, m, (a + c) / 2, yb + h / 2, (b + d) / 2, edges);
    };
    function tree(x, y, k, round) {
        const [X, Z] = P(x, y), g = new THREE.Group();
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * k, 0.18 * k, 1.6 * k, 6), M.trunk); t.position.set(X, 0.8 * k, Z); g.add(t);
        const c = round ? new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * k, 1), M.leaf1) : new THREE.Mesh(new THREE.ConeGeometry(1.2 * k, 3.2 * k, 8), M.leaf2);
        c.position.set(X, (round ? 2.5 : 3) * k, Z); g.add(c); return g;
    }

    /* personitas que pasean por el patio */
    const PCOL = [0xf28c8c, 0x7fb3e6, 0xb79ce0];
    function person(col) {
        const g = new THREE.Group(), m = mat(col, { roughness: 0.8 }), skin = mat(0xf1d3bd, { roughness: 0.9 });
        const body = new THREE.Mesh(THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.2, 0.55, 4, 8) : new THREE.CylinderGeometry(0.2, 0.2, 0.9, 8), m); body.position.y = 1.15; g.add(body);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skin); head.position.y = 1.75; g.add(head);
        const legs = [-0.09, 0.09].map((x) => { const p = new THREE.Group(); p.position.set(x, 0.75, 0); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.75, 6), skin); l.position.y = -0.37; p.add(l); g.add(p); return p; });
        g.userData = { legs }; return g;
    }
    const walkers = [
        { g: person(PCOL[0]), f: (t) => ({ x: 3.5 + 2.2 * Math.cos(t * 0.22), z: 2.5 + 1.8 * Math.sin(t * 0.22) }) },
        { g: person(PCOL[1]), f: (t) => ({ x: 3.5 + 2.2 * Math.cos(t * 0.22 + 0.5), z: 2.5 + 1.8 * Math.sin(t * 0.22 + 0.5) }) },
        { g: person(PCOL[2]), f: (t) => ({ x: -15.5 + Math.sin(t * 0.3) * 0.4, z: -1 + ((t * 0.5) % 6) }) }
    ];
    let clock = 0;
    function moveWalkers(dt) {
        clock += dt;
        walkers.forEach((w) => {
            const a = w.f(clock), b = w.f(clock + 0.05);
            w.g.position.set(a.x, 0, a.z);
            w.g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
            const ph = clock * 7;
            w.g.userData.legs[0].rotation.x = Math.sin(ph) * 0.5; w.g.userData.legs[1].rotation.x = -Math.sin(ph) * 0.5;
            w.g.position.y = Math.abs(Math.sin(ph)) * 0.05;
        });
    }

    function build() {
        world.clear();
        world.add(area(-60, 90, -40, 52, 0.02, M.lawn, -0.06));          // entorno
        world.add(area(-8, -0.2, -6, 18, 0.03, M.street, -0.04));        // calle
        world.add(area(0, 30, 0, 12, 0.04, M.lawn, -0.03));               // terreno
        world.add(area(0, 3, 0, 3, 0.05, M.path)); world.add(area(0, 3, 4.5, 6, 0.05, M.path));   // entrada de auto y vereda
        world.add(area(15.3, 21, 3.8, 5, 0.05, M.path));                  // caminero al quincho
        // muro perimetral bajo (sin el frente, para ver la casa)
        world.add(area(0, 30, -0.15, 0, 1.1, M.fence)); world.add(area(0, 30, 12, 12.15, 1.1, M.fence)); world.add(area(30, 30.15, -0.15, 12.15, 1.1, M.fence));

        if (S.roof) {
            // volumen de la casa con losa
            world.add(area(3, 15.3, 3, 11, H, M.wall, 0, true));
            world.add(area(3, 8, 0, 3, H - 0.3, M.wall, 0, true));
            world.add(area(2.6, 15.7, 2.6, 11.4, 0.25, M.slab, H));
            world.add(area(2.6, 8.4, -0.1, 2.9, 0.22, M.slab, H - 0.3));
            // portón del garaje, puerta y ventanas al frente y a los costados
            world.add(area(2.96, 3, 0.4, 2.6, 2.1, M.wood));
            world.add(area(2.96, 3, 5.0, 5.9, 2.1, M.wood));
            world.add(area(2.96, 3, 3.6, 4.7, 1.2, M.glass, 0.9)); world.add(area(2.96, 3, 8.6, 10.4, 1.2, M.glass, 0.9));
            [[4, 6.5], [8.5, 10], [11.5, 12.5]].forEach(([a, b]) => world.add(area(a, b, 2.96, 3, 1.3, M.glass, 0.9)));
            [[4, 6.5], [8, 10.4], [12, 14.4]].forEach(([a, b]) => world.add(area(a, b, 11, 11.04, 1.2, M.glass, 1.0)));
            world.add(area(15.3, 15.34, 3.6, 6.6, 2.1, M.glass));
        } else {
            // sin techo: pisos por zona y tabiques bajos, para leer la distribución
            ROOMS.forEach(([x0, x1, y0, y1, z]) => {
                world.add(area(x0, x1, y0, y1, 0.08, M[z] || M.path));
                const t = 0.12, h = 1.5;
                world.add(area(x0, x1, y0, y0 + t, h, M.wall, 0, true)); world.add(area(x0, x1, y1 - t, y1, h, M.wall, 0, true));
                world.add(area(x0, x0 + t, y0, y1, h, M.wall, 0, true)); world.add(area(x1 - t, x1, y0, y1, h, M.wall, 0, true));
            });
            { const [cx, cz] = P(5.4, 1.5); world.add(box(3.8, 1.3, 1.8, M.car, cx, 0.65, cz)); }
        }
        // quincho al fondo: losa sobre columnas, parrilla y mesada
        world.add(area(21, 25, 2.5, 6, 0.08, M.z4));
        [[21.1, 2.6], [24.9, 2.6], [21.1, 5.9], [24.9, 5.9]].forEach(([x, y]) => world.add(area(x - 0.12, x + 0.12, y - 0.12, y + 0.12, H, M.wall)));
        world.add(area(20.7, 25.3, 2.2, 6.3, 0.22, M.slab, H));
        world.add(area(23.6, 25, 2.5, 3.2, 1.0, M.grill)); world.add(area(24, 24.6, 2.6, 3.1, 1.7, M.grill, 1.0));
        world.add(area(22, 24, 4, 5, 0.75, M.wood));
        // árboles del patio
        [[27.5, 2, 1, true], [28, 9.5, 1.1, false], [19.5, 11.3, 0.8, true], [26, 10.5, 0.8, true], [1.2, 9.5, 0.7, true], [17.5, 1.3, 0.8, false]]
            .forEach((t) => world.add(tree(...t)));
        walkers.forEach((w) => world.add(w.g)); moveWalkers(0);
        draw();
    }
    function draw() {
        const c = Math.cos(S.pitch);
        cam.position.set(S.dist * c * Math.sin(S.yaw), S.dist * Math.sin(S.pitch) + 1, S.dist * c * Math.cos(S.yaw));
        cam.lookAt(-2, 0.8, 0);
        renderer.render(scene, cam);
    }
    function fit() {
        const w = wrap.clientWidth, h = wrap.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw();
    }
    new ResizeObserver(fit).observe(wrap);

    /* Girar con un dedo o el mouse, acercar con la ruedita o con dos dedos */
    const ptrs = new Map(); let pinch = 0;
    canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); S.auto = false; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
    canvas.addEventListener('pointermove', (e) => {
        const p = ptrs.get(e.pointerId); if (!p) return;
        if (ptrs.size === 2) {
            p.x = e.clientX; p.y = e.clientY;
            const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch) S.dist = Math.max(14, Math.min(70, S.dist * pinch / d)); pinch = d; draw(); return;
        }
        S.yaw -= (e.clientX - p.x) * 0.008;
        S.pitch = Math.max(0.08, Math.min(1.4, S.pitch + (e.clientY - p.y) * 0.006));
        p.x = e.clientX; p.y = e.clientY; draw();
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    wrap.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); S.auto = false; S.dist = Math.max(14, Math.min(70, S.dist * (1 + Math.sign(e.deltaY) * 0.08))); draw(); }, { passive: false });

    const g = document.getElementById('pp-roof');
    if (g) g.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        e.stopPropagation();
        g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        if (window.mjvSound && window.mjvSound.click) window.mjvSound.click();
        S.roof = +b.dataset.r;
        if (!S.roof) S.pitch = Math.max(S.pitch, 0.8);
        build();
        document.dispatchEvent(new CustomEvent('ppconfig', { detail: { techo: S.roof ? 'con' : 'sin' } }));
    });

    let visible = false;
    new IntersectionObserver((en) => { visible = en[0].isIntersecting; }, { threshold: 0.2 }).observe(wrap);
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; if (visible && !wrap.hidden) { if (S.auto) S.yaw += 0.003; moveWalkers(dt); draw(); } requestAnimationFrame(loop); };
    build(); fit();
    if (!reduce) requestAnimationFrame(loop);
    else { moveWalkers(3); draw(); }
}
