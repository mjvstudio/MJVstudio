/* =====================================================================
   PROPUESTA · PROTOTIPO MODULAR (se carga después de private.js y secciones.js)
   1) Pantalla de carga: se va cuando la página terminó de cargar (mínimo 3,8 s para que se alcance a leer el mensaje)
   2) Etapa 2: botones Modelado 3D / Recorrido 360° (el 360 se carga al elegirlo; data-src de #pp-tour)
   3) Estadísticas (analytics.js / Umami): tiempo en cada sección y uso del configurador
      Eventos: propuesta-tiempo {seccion, segundos} · propuesta-config-<n>-modulos · propuesta-360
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
        var model = document.getElementById('pp-model');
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

        /* Configurador: qué opciones prueba el cliente */
        document.addEventListener('ppconfig', function (e) {
            var d = e.detail || {};
            if (d.mods) trackOnce('m-' + d.mods, 'propuesta-config-' + d.mods + '-modulos');
        });
    });
})();
