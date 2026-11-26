/* =====================================================================
   PROPUESTA · PROTOTIPO MODULAR (se carga después de private.js y secciones.js)
   1) Pantalla de carga: se va cuando la página terminó de cargar (mínimo 1,8 s para leer el mensaje)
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
        var wait = Math.max(0, 1800 - (Date.now() - t0));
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
            document.querySelectorAll('main.pp').forEach(function (m) {
                var inn = m.querySelector('.pp-in'); if (!inn) return;
                inn.style.transform = ''; inn.style.width = '';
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
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

        /* Configurador: qué opciones prueba el cliente */
        document.addEventListener('ppconfig', function (e) {
            var d = e.detail || {};
            if (d.mods) trackOnce('m-' + d.mods, 'propuesta-config-' + d.mods + '-modulos');
        });
    });
})();
