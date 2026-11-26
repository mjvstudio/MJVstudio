/* =====================================================================
   ANIMACIÓN · Solicitud del cliente (sección 1)
   Llega el camión con el módulo y una grúa móvil; la grúa apoya el módulo
   sobre los pilotes, los dos vehículos se van, crece la vegetación y
   llegan dos personas caminando. Ciclo de 18 s, en bucle.
   Solo se mueve mientras la sección está a la vista; con "reducir movimiento"
   queda quieta en la escena final.
   ===================================================================== */
(function () {
    'use strict';
    var svg = document.getElementById('pa');
    if (!svg) return;
    var $ = function (id) { return document.getElementById(id); };
    var CYCLE = 18;
    var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
    var seg = function (t, a, b) { return clamp((t - a) / (b - a), 0, 1); };
    var eio = function (x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
    var eOut = function (x) { return 1 - Math.pow(1 - x, 3); };
    var eIn = function (x) { return x * x * x; };
    var back = function (x) { var c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
    var lerp = function (a, b, k) { return a + (b - a) * k; };
    var set = function (el, o) { for (var k in o) el.setAttribute(k, o[k]); };

    var scene = $('pa-scene'), truck = $('pa-truck'), mod = $('pa-mod'), crane = $('pa-crane');
    var b1o = $('pa-b1o'), b1 = $('pa-b1'), b2o = $('pa-b2o'), b2 = $('pa-b2'), cable = $('pa-cable'), hook = $('pa-hook');
    var out1 = $('pa-out1'), out2 = $('pa-out2');
    var caps = [$('pa-c1'), $('pa-c2'), $('pa-c3'), $('pa-c4')];
    var trees = Array.prototype.slice.call(svg.querySelectorAll('.pa-tree'));
    var people = [$('pa-p1'), $('pa-p2')].map(function (g) {
        return { g: g, l1: g.querySelector('.l1'), l2: g.querySelector('.l2'), t: g.querySelector('.t'), a1: g.querySelector('.a1'), a2: g.querySelector('.a2'), h: g.querySelector('.h') };
    });

    function drawPerson(p, x, phase, walk, scale, t) {
        var bob = walk * Math.abs(Math.sin(phase)) * 1.6 + (1 - walk) * Math.sin(t * 2.2) * 0.4;
        var hipY = 300 * scale + 320 * (1 - scale) - bob, sh = hipY - 15 * scale, leg = 20 * scale, arm = 13 * scale;
        var a = Math.sin(phase) * 0.42 * walk, sway = (1 - walk) * Math.sin(t * 1.1 + x) * 0.05;
        set(p.l1, { x1: x, y1: hipY, x2: x + Math.sin(a) * leg, y2: hipY + Math.cos(a) * leg });
        set(p.l2, { x1: x, y1: hipY, x2: x + Math.sin(-a) * leg, y2: hipY + Math.cos(-a) * leg });
        set(p.t, { x1: x, y1: hipY, x2: x + sway * 20, y2: sh });
        set(p.a1, { x1: x + sway * 20, y1: sh + 1, x2: x + sway * 20 + Math.sin(-a * 0.8) * arm, y2: sh + 1 + Math.cos(-a * 0.8) * arm });
        set(p.a2, { x1: x + sway * 20, y1: sh + 1, x2: x + sway * 20 + Math.sin(a * 0.8 + 0.1) * arm, y2: sh + 1 + Math.cos(a * 0.8 + 0.1) * arm });
        set(p.h, { cx: x + sway * 24, cy: sh - 6 * scale });
    }

    function frame(t) {
        // --- escena: aparece y se desvanece al cerrar el ciclo
        scene.style.opacity = Math.min(seg(t, 0, 0.5), 1 - seg(t, 17.3, 18));

        // --- camión con el módulo: entra, espera, se va
        var PARK = -90;   // el camión frena antes de los pilotes, así no queda debajo de la casa
        var tx = t < 8.2 ? lerp(-700, PARK, eio(seg(t, 0, 3))) : lerp(PARK, -760, eIn(seg(t, 8.2, 10.2)));
        truck.setAttribute('transform', 'translate(' + tx + ' 0)');

        // --- módulo: viaja en el camión, se levanta, se traslada y baja a los pilotes
        var dx, dy;
        if (t < 5) { dx = -270 + tx; dy = 0; }   // viaja sobre el camión
        else if (t < 6.5) { dx = -270 + PARK; dy = lerp(0, -95, eio(seg(t, 5, 6.5))); }
        else if (t < 8.5) { dx = lerp(-270 + PARK, 0, eio(seg(t, 6.5, 8.5))); dy = -95 + Math.sin(seg(t, 6.5, 8.5) * Math.PI) * -4; }
        else { dx = 0; dy = lerp(-95, 0, eio(seg(t, 8.5, 9.6))); }
        mod.setAttribute('transform', 'translate(' + dx + ' ' + dy + ')');

        // --- grúa móvil: llega desde la derecha, apoya los estabilizadores, trabaja y se va
        var cx = t < 11.6 ? lerp(430, 0, eio(seg(t, 0, 3))) : lerp(0, 470, eIn(seg(t, 11.6, 13.8)));
        crane.setAttribute('transform', 'translate(' + cx + ' 0)');
        var outH = 12 * eOut(seg(t, 3, 3.6)) * (1 - seg(t, 11, 11.5));
        out1.setAttribute('height', outH); out2.setAttribute('height', outH);
        var P = { x: 758 + cx, y: 266 };
        var rest = { x: P.x - 92, y: P.y - 6 };   // pluma recogida sobre la cabina, sin pisar la casa
        var mcx = 540 + dx, workY = 84;
        var tip;
        if (t < 3.6) tip = rest;
        else if (t < 4.4) { var k = eio(seg(t, 3.6, 4.4)); tip = { x: lerp(rest.x, mcx, k), y: lerp(rest.y, workY, k) }; }
        else if (t < 10.3) tip = { x: mcx, y: workY };
        else { var k2 = eio(seg(t, 10.3, 11.3)); tip = { x: lerp(mcx, rest.x, k2), y: lerp(workY, rest.y, k2) }; }
        var len = Math.hypot(tip.x - P.x, tip.y - P.y), ux = (tip.x - P.x) / len, uy = (tip.y - P.y) / len;
        var base = Math.min(len, 92), mid = { x: P.x + ux * base, y: P.y + uy * base };
        set(b1o, { x1: P.x, y1: P.y, x2: mid.x, y2: mid.y }); set(b1, { x1: P.x, y1: P.y, x2: mid.x, y2: mid.y });
        set(b2o, { x1: mid.x, y1: mid.y, x2: tip.x, y2: tip.y }); set(b2, { x1: mid.x, y1: mid.y, x2: tip.x, y2: tip.y });
        var hookUp = tip.y + 22, hookOn = 208 + dy, hy;
        if (t < 4.4) hy = hookUp;
        else if (t < 5) hy = lerp(hookUp, hookOn, eio(seg(t, 4.4, 5)));
        else if (t < 9.6) hy = hookOn;
        else hy = lerp(hookOn, hookUp, eio(seg(t, 9.6, 10.3)));
        set(cable, { x1: tip.x, y1: tip.y, x2: tip.x, y2: hy });
        set(hook, { x: tip.x - 4, y: hy - 3 });

        // --- vegetación: crece de a una y después se mueve apenas con el viento
        trees.forEach(function (g, i) {
            var x = +g.dataset.x, k = seg(t, 12.2 + i * 0.35, 13.4 + i * 0.35);
            var sc = k <= 0 ? 0.001 : back(k);
            var rot = k >= 1 ? Math.sin(t * 1.3 + i * 1.7) * 1.2 : 0;
            g.setAttribute('transform', 'translate(' + x + ' 320) rotate(' + rot + ') scale(' + sc + ') translate(' + (-x) + ' -320)');
        });

        // --- personas: entran caminando, frenan y se quedan mirando la casa
        [[13.0, 16.2, -30, 352, 1], [13.7, 16.6, -40, 300, 0.92]].forEach(function (c, i) {
            var k = seg(t, c[0], c[1]), e = eio(k), x = lerp(c[2], c[3], e);
            var speed = k > 0 && k < 1 ? Math.sin(k * Math.PI) : 0;
            var p = people[i];
            p.g.style.opacity = t < c[0] ? 0 : 1;
            drawPerson(p, x, (x - c[2]) * 0.16, Math.min(1, speed * 1.6), c[4], t);
        });

        // --- leyenda: se marca el paso en curso
        var step = t < 4.4 ? 0 : t < 9.6 ? 1 : t < 12 ? 2 : 3;
        caps.forEach(function (c, i) { if (c) c.style.opacity = i === step ? 1 : 0.3; });
    }

    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { frame(17); return; }
    if (/[?&]padebug/.test(location.search)) { window.__paFrame = frame; frame(0); return; }   // para revisar cuadro por cuadro

    var visible = true, start = performance.now(), paused = 0, last = 0;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }, { threshold: 0.15 }).observe(svg);
    function loop(now) {
        if (visible && !document.hidden) {
            var t = ((now - start - paused) / 1000) % CYCLE;
            frame(t);
        } else paused += now - last;
        last = now;
        requestAnimationFrame(loop);
    }
    frame(0);
    requestAnimationFrame(function (n) { last = n; loop(n); });
})();
