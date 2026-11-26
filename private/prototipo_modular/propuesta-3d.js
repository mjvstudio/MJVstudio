/* =====================================================================
   CONFIGURADOR 3D del módulo (Etapa 2) — usa three.js del sitio (private/vendor/three)
   - Terreno en pendiente con árboles; el módulo apoya sobre pilotes (más altos en la parte baja)
   - Arrastrar: gira · ruedita / pellizco: acerca · botones: cantidad de módulos
   - Solo dibuja mientras la sección está a la vista; gira solo hasta que la persona lo toca
   - Avisa cada cambio con el evento 'ppconfig' (propuesta.js lo cuenta en las estadísticas)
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
    const setSky = () => { renderer.setClearColor(skyCol()); scene.fog = new THREE.Fog(skyCol(), 34, 80); };
    setSky();
    new MutationObserver(() => { setSky(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a86, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(8, 14, 10); scene.add(sun);

    const M = {
        body: new THREE.MeshStandardMaterial({ color: 0xfff6ea, roughness: 0.85 }),
        roof: new THREE.MeshStandardMaterial({ color: 0xf29b7a, roughness: 0.8 }),
        glass: new THREE.MeshStandardMaterial({ color: 0x9fd6f2, roughness: 0.15, transparent: true, opacity: 0.85 }),
        wood: new THREE.MeshStandardMaterial({ color: 0xf5c15a, roughness: 0.7 }),
        pile: new THREE.MeshStandardMaterial({ color: 0xc3c0d6, roughness: 0.9 }),
        ground: new THREE.MeshStandardMaterial({ color: 0xcfeac0, roughness: 1, flatShading: true }),
        trunk: new THREE.MeshStandardMaterial({ color: 0xb48c6c, roughness: 1 }),
        leaf1: new THREE.MeshStandardMaterial({ color: 0x9fd89a, roughness: 1, flatShading: true }),
        leaf2: new THREE.MeshStandardMaterial({ color: 0x7cc7a0, roughness: 1, flatShading: true }),
        leaf3: new THREE.MeshStandardMaterial({ color: 0xc6e59a, roughness: 1, flatShading: true }),
        line: new THREE.LineBasicMaterial({ color: 0x3a3b3b })
    };
    const world = new THREE.Group(); scene.add(world);
    const S = { yaw: 0.75, pitch: 0.36, dist: 26, auto: !reduce, mods: 1 };
    const SLOPE = 0.22, gY = (x, z) => -SLOPE * x + 0.18 * Math.sin(x * 0.35 + z * 0.5);
    // árboles: posiciones fijas (siempre el mismo paisaje), fuera del lugar del módulo
    const trees = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    while (trees.length < 34) { const x = -26 + rnd() * 52, z = -22 + rnd() * 44; if (Math.abs(x) < 9 && Math.abs(z) < 6.5) continue; trees.push([x, z, 0.75 + rnd() * 0.7, rnd() > 0.5]); }
    function tree(x, z, k, round) {
        const g = new THREE.Group(), y = gY(x, z);
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * k, 0.18 * k, 1.6 * k, 6), M.trunk); t.position.set(x, y + 0.8 * k, z); g.add(t);
        const c = round ? new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 * k, 1), (x + z) % 2 > 0 ? M.leaf1 : M.leaf3) : new THREE.Mesh(new THREE.ConeGeometry(1.3 * k, 3.4 * k, 8), M.leaf2);
        c.position.set(x, y + (round ? 2.6 : 3.1) * k, z); g.add(c); return g;
    }

    const box = (w, h, d, m, x, y, z) => { const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.position.set(x, y, z); return g; };
    function module(z, floor) {
        const g = new THREE.Group(), L = 12, W = 2.5, H = 2.9;
        const b = box(L, H - 0.25, W, M.body, 0, floor + (H - 0.25) / 2, z); g.add(b);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), M.line); e.material.opacity = 0.35; e.material.transparent = true; e.position.copy(b.position); g.add(e);
        g.add(box(L + 0.3, 0.25, W + 0.3, M.roof, 0, floor + H - 0.12, z));
        g.add(box(3.2, 1.9, 0.06, M.glass, -2.6, floor + 1.25, z + W / 2 + 0.02));
        g.add(box(1.6, 1.3, 0.06, M.glass, 2.4, floor + 1.5, z + W / 2 + 0.02));
        g.add(box(0.9, 2.1, 0.06, M.wood, 4.6, floor + 1.08, z + W / 2 + 0.02));
        g.add(box(0.06, 1.3, 1.4, M.glass, L / 2 + 0.02, floor + 1.5, z));
        return g;
    }
    /* personitas que caminan alrededor de la casa */
    const PCOL = [0xf28c8c, 0x7fb3e6, 0xb79ce0, 0xf2b45a];
    function person(col) {
        const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 }), skin = new THREE.MeshStandardMaterial({ color: 0xf1d3bd, roughness: 0.9 });
        const body = new THREE.Mesh(new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.2, 0.55, 4, 8) : new THREE.CylinderGeometry(0.2, 0.2, 0.9, 8), m); body.position.y = 1.15; g.add(body);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skin); head.position.y = 1.75; g.add(head);
        const legs = [-0.09, 0.09].map((x) => { const p = new THREE.Group(); p.position.set(x, 0.75, 0); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.75, 6), skin); l.position.y = -0.37; p.add(l); g.add(p); return p; });
        g.userData = { legs };
        return g;
    }
    const walkers = [
        { g: person(PCOL[0]), f: (t) => ({ x: 9.6 * Math.cos(t * 0.16), z: 6.4 * Math.sin(t * 0.16) }) },
        { g: person(PCOL[1]), f: (t) => ({ x: 9.6 * Math.cos(-t * 0.13 + 2), z: 6.4 * Math.sin(-t * 0.13 + 2) }) },
        { g: person(PCOL[2]), f: (t) => ({ x: -12 + ((t * 0.9) % 24), z: 8.5 + Math.sin(t * 0.4) * 0.6 }) },
        { g: person(PCOL[3]), f: (t) => ({ x: 12 - ((t * 0.7 + 9) % 24), z: -8 + Math.sin(t * 0.3) * 0.8 }) }
    ];
    let clock = 0;
    function moveWalkers(dt) {
        clock += dt;
        walkers.forEach((w) => {
            const a = w.f(clock), b = w.f(clock + 0.05);
            w.g.position.set(a.x, gY(a.x, a.z), a.z);
            w.g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
            const ph = clock * 7;
            w.g.userData.legs[0].rotation.x = Math.sin(ph) * 0.5; w.g.userData.legs[1].rotation.x = -Math.sin(ph) * 0.5;
            w.g.position.y += Math.abs(Math.sin(ph)) * 0.05;
        });
    }

    function build() {
        world.clear();
        // terreno en pendiente, con una leve ondulación
        const geo = new THREE.PlaneGeometry(70, 60, 28, 24); geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setY(i, gY(pos.getX(i), pos.getZ(i)));
        geo.computeVertexNormals(); world.add(new THREE.Mesh(geo, M.ground));
        trees.forEach((t) => world.add(tree(t[0], t[1], t[2], t[3])));
        const zs = S.mods === 3 ? [-2.5, 0, 2.5] : S.mods === 2 ? [-1.25, 1.25] : [0];
        // piso del módulo: por encima del punto más alto del terreno debajo
        let top = -99; [-6, 6].forEach((x) => [-4, 4].forEach((z) => { top = Math.max(top, gY(x, z)); }));
        const floor = top + 0.5;
        zs.forEach((z) => {
            world.add(module(z, floor));
            [-5.6, -1.9, 1.9, 5.6].forEach((x) => [-1, 1].forEach((s) => {
                const zz = z + s * 1.05, gy = gY(x, zz), h = floor - gy + 0.4;
                const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, h, 12), M.pile);
                p.position.set(x, gy - 0.4 + h / 2, zz); world.add(p);
            }));
        });
        // deck de acceso sobre el lado alto
        const front = zs[zs.length - 1] + 1.25;
        world.add(box(2.2, 0.12, 1.4, M.wood, 4.6, floor - 0.06, front + 0.7));
        walkers.forEach((w) => world.add(w.g));
        moveWalkers(0);
        S.dist = S.mods === 3 ? 29 : 26;
        draw();
    }
    function draw() {
        const c = Math.cos(S.pitch);
        cam.position.set(S.dist * c * Math.sin(S.yaw), S.dist * Math.sin(S.pitch) + 1, S.dist * c * Math.cos(S.yaw));
        cam.lookAt(0, 1.2, 0);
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
            if (pinch) S.dist = Math.max(10, Math.min(44, S.dist * pinch / d)); pinch = d; draw(); return;
        }
        S.yaw -= (e.clientX - p.x) * 0.008;
        S.pitch = Math.max(0.05, Math.min(1.3, S.pitch + (e.clientY - p.y) * 0.006));
        p.x = e.clientX; p.y = e.clientY; draw();
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    // La ruedita acerca el modelo y no pasa de sección
    wrap.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); S.auto = false; S.dist = Math.max(10, Math.min(44, S.dist * (1 + Math.sign(e.deltaY) * 0.08))); draw(); }, { passive: false });

    const group = (id, key, apply) => {
        const g = document.getElementById(id); if (!g) return;
        g.addEventListener('click', (e) => {
            const b = e.target.closest('button'); if (!b) return;
            e.stopPropagation();
            g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
            if (window.mjvSound && window.mjvSound.click) window.mjvSound.click();
            apply(b.dataset[key]); build();
            document.dispatchEvent(new CustomEvent('ppconfig', { detail: { mods: S.mods } }));
        });
    };
    group('pp-mods', 'm', (v) => { S.mods = +v; });

    // Solo anima cuando la sección está en pantalla
    let visible = false;
    new IntersectionObserver((en) => { visible = en[0].isIntersecting; }, { threshold: 0.2 }).observe(wrap);
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; if (visible && !wrap.hidden) { if (S.auto) S.yaw += 0.003; moveWalkers(dt); draw(); } requestAnimationFrame(loop); };
    build(); fit();
    if (!reduce) requestAnimationFrame(loop);
    else { moveWalkers(3); draw(); }
}
