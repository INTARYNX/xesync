/* =============================================================
 * XEsync Rowing — shared runtime
 *  - Screenshot viewer
 *  - Scroll-reveal via IntersectionObserver
 * ============================================================= */
(function () {
  'use strict';

  /* Native dialog keeps keyboard focus inside the image viewer. Links still
     open the original image if JavaScript or dialog support is unavailable. */
  var shots = document.querySelectorAll('.screenshot-link');
  if (shots.length && typeof HTMLDialogElement !== 'undefined') {
    var viewer = document.createElement('dialog');
    viewer.className = 'image-viewer';
    viewer.setAttribute('aria-label', 'Screenshot viewer');
    viewer.innerHTML = '<div class="viewer-toolbar"><button type="button" class="viewer-zoom" aria-pressed="false">Zoom in</button><button type="button" class="viewer-close" autofocus>Close <span aria-hidden="true">×</span></button></div><div class="viewer-scroll"><img class="viewer-image" alt=""></div><p class="viewer-caption"></p>';
    document.body.appendChild(viewer);
    var fullImage = viewer.querySelector('img');
    var zoom = viewer.querySelector('.viewer-zoom');
    var scroller = viewer.querySelector('.viewer-scroll');
    var opener;
    var previousOverflow;
    shots.forEach(function (link) {
      link.addEventListener('click', function (event) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        opener = link;
        fullImage.src = link.href;
        fullImage.alt = link.querySelector('img').alt;
        viewer.querySelector('.viewer-caption').textContent = fullImage.alt;
        viewer.classList.remove('is-zoomed');
        zoom.textContent = 'Zoom in';
        zoom.setAttribute('aria-pressed', 'false');
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        viewer.showModal();
        scroller.scrollTo(0, 0);
      });
    });
    zoom.addEventListener('click', function () {
      var expanded = viewer.classList.toggle('is-zoomed');
      zoom.textContent = expanded ? 'Fit image' : 'Zoom in';
      zoom.setAttribute('aria-pressed', String(expanded));
      scroller.scrollTo(0, 0);
    });
    viewer.querySelector('.viewer-close').addEventListener('click', function () { viewer.close(); });
    viewer.addEventListener('click', function (event) {
      if (event.target === viewer) {
        var bounds = viewer.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) viewer.close();
      }
    });
    viewer.addEventListener('close', function () {
      document.body.style.overflow = previousOverflow;
      if (opener) opener.focus({ preventScroll: true });
    });
  }

  /* ── SCROLL REVEAL ──────────────────────────────────────── */
  var revealEls = document.querySelectorAll('.reveal');
  if (revealEls.length) {
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            obs.unobserve(e.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -60px 0px' });
      revealEls.forEach(function (el) { obs.observe(el); });
    } else {
      // No IO support: just show everything
      revealEls.forEach(function (el) { el.classList.add('in'); });
    }
  }
})();
