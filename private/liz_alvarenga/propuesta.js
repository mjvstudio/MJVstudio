/* =====================================================================
   PROPUESTA · VIVIENDA LIZ ALVARENGA (se carga después de private.js y secciones.js)
   1) Pantalla de carga: se va cuando la página terminó de cargar (mínimo 3,8 s para que se alcance a leer el mensaje)
   2) Etapa 2: botones Modelado 3D / Recorrido 360° (el 360 se carga al elegirlo; data-src de #pp-tour)
   3) Estadísticas (analytics.js / Umami): tiempo en cada sección y uso del configurador
      Eventos: propuesta-tiempo {seccion, segundos} · propuesta-con-techo / propuesta-sin-techo · propuesta-360
   4) Una sola pantalla por sección: .pp-in se achica si el contenido no entra
   ===================================================================== */
(function () {
    'use strict';
    var t0 = Date.now();
    var loader = document.getElementById('pp-loader');
    var hide = function () {
        if (!loader || loader.classList.contains('is-done')) return;
        var wait = Math.max(0, 3800 - (Date.now() - t0));   // tiempo mínimo para leer el mensaje, aunque la página cargue al instante
        loader.classList.add('is-loaded');   // el logo termina de llenarse
        setTimeout(function () { loader.classList.add('is-done'); }, Math.max(wait, 600));
    };
    if (document.readyState === 'complete') hide(); else window.addEventListener('load', hide);
    setTimeout(hide, 7000);   // por si algún archivo tarda demasiado

    var track = function (name, data) { try { if (window.mjvAnalytics) window.mjvAnalytics.track(name, data); } catch (e) {} };
    var once = {};
    var trackOnce = function (key, name, data) { if (once[key]) return; once[key] = true; track(name, data); };

    document.addEventListener('DOMContentLoaded', function () {
        var el = document.querySelector('.swiper-container');
        var sw = el && el.swiper;
        var tour = document.getElementById('pp-tour');
        var frame = document.getElementById('pp-tour-frame');

        var slideOf = function () { return sw ? sw.slides[sw.activeIndex] : null; };
        var titleOf = function (s) { return s ? (s.dataset.title || '') : ''; };

        /* Etapa 2: botones "Modelado 3D" / "Recorrido 360°" debajo de la ventana. El 360 se pide recién al elegirlo */
        var model = document.getElementById('pg-model-wrap') || document.getElementById('pp-model');
        var viewTabs = Array.prototype.slice.call(document.querySelectorAll('.pp-view-tabs [data-view]'));
        var showView = function (v) {
            viewTabs.forEach(function (t) { t.setAttribute('aria-selected', t.dataset.view === v ? 'true' : 'false'); });
            if (model) model.hidden = v !== '3d';
            if (tour) tour.hidden = v !== '360';
            if (v === '360' && frame && !frame.getAttribute('src') && tour.dataset.src) frame.setAttribute('src', tour.dataset.src);
            if (v === '360') trackOnce('360', 'propuesta-360');
            window.dispatchEvent(new Event('resize'));
        };
        viewTabs.forEach(function (t) {
            t.addEventListener('click', function (e) {
                e.stopPropagation();
                if (t.getAttribute('aria-selected') === 'true') return;
                if (window.mjvSound && window.mjvSound.click) window.mjvSound.click();
                showView(t.dataset.view);
            });
        });

        /* Tiempo en cada sección */
        var cur = titleOf(slideOf()), since = Date.now();
        var flush = function () {
            var secs = Math.round((Date.now() - since) / 1000);
            if (cur && secs >= 2) track('propuesta-tiempo', { seccion: cur, segundos: secs });
            since = Date.now();
        };
        if (sw) sw.on('slideChange', function () {
            var next = titleOf(slideOf());
            if (next === cur) return;
            flush(); cur = next;
        });
        document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); else since = Date.now(); });
        window.addEventListener('pagehide', flush);

        /* Una sola pantalla: si el contenido de una sección no entra, se achica (nunca hay scroll vertical) */
        var fitAll = function () {
            var wide = window.matchMedia('(orientation: landscape) and (min-width: 901px)').matches;
            document.querySelectorAll('main.pp').forEach(function (m) {
                var inn = m.querySelector('.pp-in'); if (!inn) return;
                inn.style.transform = ''; inn.style.width = '';
                var stage = m.querySelector('.pp-stage');
                if (stage) Array.prototype.forEach.call(stage.children, function (c) { c.style.zoom = ''; });
                if (stage && wide) {
                    // etapas: el número no se achica nunca; si una columna no entra, se achica solo esa columna
                    var SH = stage.clientHeight;
                    Array.prototype.forEach.call(stage.children, function (c) {
                        if (c.classList.contains('pp-num')) return;
                        if (c.scrollHeight > SH) c.style.zoom = Math.max(0.55, SH / c.scrollHeight).toFixed(3);
                    });
                    return;
                }
                var H = m.clientHeight - parseFloat(getComputedStyle(m).paddingTop) - parseFloat(getComputedStyle(m).paddingBottom);
                if (!H || inn.scrollHeight <= H) return;
                var k = Math.max(0.55, H / inn.scrollHeight);
                for (var i = 0; i < 3; i++) { inn.style.width = (100 / k) + '%'; k = Math.max(0.55, H / inn.scrollHeight); }
                inn.style.width = (100 / k) + '%';
                inn.style.transform = 'scale(' + k + ')';
            });
        };
        var ft; var refit = function () { clearTimeout(ft); ft = setTimeout(fitAll, 120); };
        fitAll(); window.addEventListener('resize', refit); window.addEventListener('load', refit);
        document.addEventListener('mjvlangchange', refit);
        setTimeout(fitAll, 900); setTimeout(fitAll, 2500);   // celulares: el alto real de la pantalla se conoce un poco después
        window.addEventListener('orientationchange', refit);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

        /* Etapa 1: secuencia de diagramas conceptuales. Cambia sola cada 2,2 s mientras la sección está en pantalla */
        document.querySelectorAll('.bd-seq').forEach(function (seqEl) {
            var frames = seqEl.querySelectorAll('.bd-frame'), titles = seqEl.querySelectorAll('.bd-title'), dots = seqEl.querySelectorAll('.bd-dot');
            var n = frames.length, cur = 0;
            var show = function (i) {
                cur = (i + n) % n;
                [frames, titles, dots].forEach(function (list) { Array.prototype.forEach.call(list, function (el) { el.classList.toggle('is-on', +el.dataset.i === cur); }); });
            };
            setInterval(function () {
                if (document.hidden) return;
                var r = seqEl.getBoundingClientRect();
                if (r.width && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight) show(cur + 1);
            }, 2200);
        });


        // Animaciones: solo se mueven mientras su sección está a la vista (ahorra trabajo al navegador)
        var watchVis = function (el) { var v = { on: true }; if (window.IntersectionObserver) new IntersectionObserver(function (en) { v.on = en[0].isIntersecting; }).observe(el); return v; };
        /* Cómo trabajamos: los números 1-2-3-4 se llenan de abajo hacia arriba, uno después del otro, en bucle (12 s).
           Se mueve con JS para que funcione siempre, aunque el sistema tenga las animaciones reducidas */
        (function () {
            var steps = document.querySelector('.pp-steps'); if (!steps) return;
            var nums = [1, 2, 3, 4].map(function (n) { return steps.querySelector('.pp-s' + n + ' .pp-big'); });
            var arrows = steps.querySelectorAll(':scope > .pp-plus');
            if (nums.some(function (n) { return !n; })) return;
            document.documentElement.classList.add('lz-js');
            var CYCLE = 12000, FILL = 0.2, GAP = 0.05, start = performance.now();
            var vis = watchVis(steps);
            var tick = function (now) {
                if (!vis.on || document.hidden) { requestAnimationFrame(tick); return; }
                var t = ((now - start) % CYCLE) / CYCLE;
                var reset = t > 0.97;
                nums.forEach(function (el, i) {
                    var a = i * (FILL + GAP), k = reset ? 0 : Math.max(0, Math.min(1, (t - a) / FILL));
                    el.style.backgroundPosition = '0 ' + (k * 100).toFixed(1) + '%';
                });
                Array.prototype.forEach.call(arrows, function (ar, i) {
                    var done = !reset && t >= (i + 1) * (FILL + GAP) - GAP + 0.01;
                    ar.style.opacity = done ? '1' : '0.15';
                    ar.style.transition = 'opacity 0.4s ease';
                });
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        })();


        /* Etapa 1: rompecabezas. Las seis piezas (forma de vivir, programa, terreno, estilos, materiales, presupuesto)
           entran una por una y encajan; al final se lee "todo conectado" y el ciclo vuelve a empezar (14 s, en bucle) */
        (function () {
            var box = document.getElementById('lz-pz'); if (!box) return;
            var pcs = Array.prototype.slice.call(box.querySelectorAll('.lz-pc'));
            var cap = document.getElementById('lz-pz-cap'), capN = cap && cap.querySelector('.bd-n'), capT = cap && cap.querySelector('.lz-pz-t');
            var dots = box.querySelectorAll('.bd-dot');
            var caps = []; try { caps = JSON.parse(document.getElementById('lz-pz-caps').textContent); } catch (e) {}
            var from = [[-34, 0, 0], [0, -30, 0], [34, 0, 0], [-34, 0, 0], [0, 30, 0], [34, 0, 0]];   // entran deslizando, sin girar
            pcs.forEach(function (g) { g.style.transformBox = 'fill-box'; g.style.transformOrigin = 'center'; });
            var CYCLE = 14000, START = 400, STEP = 1600, MOVE = 900, start = performance.now(), shown = -1;
            var ease = function (x) { return 1 - Math.pow(1 - x, 3); };
            var vis = watchVis(box);
            var tick = function (now) {
                if (!vis.on || document.hidden) { requestAnimationFrame(tick); return; }
                var t = (now - start) % CYCLE, fade = t > CYCLE - 900 ? Math.max(0, (CYCLE - t) / 900) : 1, cur = -1;
                pcs.forEach(function (g, i) {
                    var k = Math.max(0, Math.min(1, (t - START - i * STEP) / MOVE)), e = ease(k), f = from[i];
                    if (k > 0) cur = i;
                    g.style.opacity = (Math.min(1, k * 2.5) * fade).toFixed(3);
                    g.style.transform = 'translate(' + (f[0] * (1 - e)).toFixed(1) + 'px,' + (f[1] * (1 - e)).toFixed(1) + 'px) rotate(' + (f[2] * (1 - e)).toFixed(1) + 'deg)';
                });
                if (t > START + 5 * STEP + MOVE + 300) cur = 6;
                if (cur < 0) cur = 0;
                if (cur !== shown && cap) {
                    shown = cur;
                    capN.textContent = cur === 6 ? '✓' : '0' + (cur + 1);
                    capT.textContent = caps[cur] || '';
                    Array.prototype.forEach.call(dots, function (d, j) { d.classList.toggle('is-on', j === cur); });
                }
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        })();


        /* Además del proyecto: recorrido 360 de Casa DA a pantalla completa.
           Se carga poco después de que la página terminó de cargar (o al llegar a la sección, lo que pase primero),
           arranca en la escena "Estar social" y gira despacio solo (el giro automático ya viene activado en el recorrido) */
        (function () {
            var box = document.getElementById('lz-tour'), fr = document.getElementById('lz-tour-frame');
            if (!box || !fr) return;
            var START = box.dataset.scene || '';
            // Cuando el recorrido ya arrancó (muestra el nombre de la primera escena), se pasa a la escena elegida
            var goScene = function () {
                if (!START) return;
                var tries = 0;
                var t = setInterval(function () {
                    tries++;
                    try {
                        var d = fr.contentDocument, name = d && d.querySelector('#titleBar .sceneName');
                        var el = d && d.querySelector('#sceneList .scene[data-id="' + START + '"]');
                        if (el && name && name.textContent) { clearInterval(t); el.click(); return; }
                    } catch (e) { clearInterval(t); return; }
                    if (tries > 100) clearInterval(t);
                }, 250);
            };
            var load = function () { if (!fr.getAttribute('src') && box.dataset.src) { fr.setAttribute('src', box.dataset.src); goScene(); trackOnce('360b', 'propuesta-360-pantalla'); } };
            if (window.IntersectionObserver) new IntersectionObserver(function (en) { if (en[0].isIntersecting) load(); }, { rootMargin: '0px 110% 0px 110%' }).observe(box);
            if (sw) sw.on('slideChange', function () {   // se pide al llegar a la sección anterior, así ya está listo
                var a = sw.slides[sw.activeIndex], n = sw.slides[sw.activeIndex + 1];
                if ((a && a.contains(box)) || (n && n.contains(box))) load();
            });
            box.addEventListener('wheel', function (e) { e.stopPropagation(); }, { passive: true });
        })();


        /* Solicitud del cliente: el mapa empieza a la altura del título y termina donde termina la planilla (márgenes parejos) */
        (function () {
            var fig = document.querySelector('.lz-map-fig'), wrap = fig && fig.querySelector('.lz-map-wrap');
            var text = document.querySelector('.lz-intro .pg-intro-text');
            if (!fig || !wrap || !text) return;
            var align = function () {
                wrap.style.marginTop = ''; wrap.style.height = '';
                if (!window.matchMedia('(orientation: landscape) and (min-width: 901px)').matches) return;
                var first = text.firstElementChild, last = text.lastElementChild;
                if (!first || !last || !fig.offsetParent) return;
                var endEl = text.querySelector('.lz-prog-left .pp-note') || last;
                var f = fig.getBoundingClientRect(), a = first.getBoundingClientRect(), z = endEl.getBoundingClientRect();
                if (!a.height || !f.height) return;
                wrap.style.marginTop = (a.top - f.top) + 'px';
                wrap.style.height = Math.max(260, z.bottom - a.top) + 'px';
            };
            var at; var re = function () { clearTimeout(at); at = setTimeout(align, 150); };
            align(); window.addEventListener('resize', re); window.addEventListener('load', re);
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(re);
            if (sw) sw.on('slideChangeTransitionEnd', re);
            setTimeout(align, 1000); setTimeout(align, 3000);
        })();

        /* Modelo 3D: se avisa al visor cuando el visitante llega a la Etapa 1, para que empiece a bajar el modelo */
        (function () {
            var m = document.getElementById('pg-model-wrap'); if (!m || !sw) return;
            var check = function () {
                var a = sw.slides[sw.activeIndex], n = sw.slides[sw.activeIndex + 1];
                if ((a && a.contains(m)) || (n && n.contains(m))) document.dispatchEvent(new Event('lz-model-near'));
            };
            sw.on('slideChange', check); check();
        })();

        /* Configurador: qué opciones prueba el cliente */
        document.addEventListener('ppconfig', function (e) {
            var d = e.detail || {};
            if (d.techo) trackOnce('t-' + d.techo, 'propuesta-' + d.techo + '-techo');
        });
    });
})();
