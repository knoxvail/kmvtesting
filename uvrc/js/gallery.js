/* Photo gallery viewer. Every tile on the page ([data-gal-full]) opens the same viewer:
   large photo, caption, "3 of 9", previous / next (buttons, arrow keys, swipe, click on the photo), Esc or the X to close.
   Focus moves into the viewer, stays there, and goes back to the tile on close. */
(function () {
  'use strict';
  var doc = document;
  var tiles = Array.prototype.slice.call(doc.querySelectorAll('[data-gal-full]'));
  if (!tiles.length) return;
  var box, img, cap, count, at = 0, last = null;
  var icon = function (d) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>'; };

  function build() {
    box = doc.createElement('div');
    box.className = 'gal-box'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Photo gallery');
    box.innerHTML =
      '<button class="gal-box__btn gal-box__close" type="button" aria-label="Close">' + icon('M5 5l14 14M19 5L5 19') + '</button>' +
      '<button class="gal-box__btn gal-box__prev" type="button" aria-label="Previous photo">' + icon('M15 4l-8 8 8 8') + '</button>' +
      '<figure class="gal-box__fig"><img class="gal-box__img" alt=""><figcaption class="gal-box__info"><span class="gal-box__cap"></span><span class="gal-box__count" aria-live="polite"></span></figcaption></figure>' +
      '<button class="gal-box__btn gal-box__next" type="button" aria-label="Next photo">' + icon('M9 4l8 8-8 8') + '</button>';
    doc.body.appendChild(box);
    img = box.querySelector('.gal-box__img'); cap = box.querySelector('.gal-box__cap'); count = box.querySelector('.gal-box__count');
    box.querySelector('.gal-box__close').addEventListener('click', close);
    box.querySelector('.gal-box__prev').addEventListener('click', function () { show(at - 1); });
    box.querySelector('.gal-box__next').addEventListener('click', function () { show(at + 1); });
    img.addEventListener('click', function () { show(at + 1); });
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    var x0 = null;
    box.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) show(at + (dx < 0 ? 1 : -1));
    });
  }

  function show(i) {
    at = (i + tiles.length) % tiles.length;
    var t = tiles[at], thumb = t.querySelector('img'), c = t.querySelector('.gal__cap');
    img.src = t.getAttribute('data-gal-full');
    img.alt = thumb ? thumb.alt : '';
    cap.textContent = c ? c.textContent : '';
    count.textContent = (at + 1) + ' of ' + tiles.length;
    var next = tiles[(at + 1) % tiles.length].getAttribute('data-gal-full');
    if (next) { var pre = new Image(); pre.src = next; }
  }

  function open(i) {
    if (!box) build();
    last = doc.activeElement;
    show(i);
    box.hidden = false; doc.body.classList.add('gal-open');
    box.querySelector('.gal-box__close').focus();
  }

  function close() {
    if (!box || box.hidden) return;
    box.hidden = true; doc.body.classList.remove('gal-open');
    if (last && last.focus) last.focus();
  }

  tiles.forEach(function (t, i) { t.addEventListener('click', function () { open(i); }); });

  doc.addEventListener('keydown', function (e) {
    if (!box || box.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === 'ArrowRight') show(at + 1);
    else if (e.key === 'Tab') {
      var f = Array.prototype.slice.call(box.querySelectorAll('button'));
      var first = f[0], end = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && doc.activeElement === end) { e.preventDefault(); first.focus(); }
      else if (!box.contains(doc.activeElement)) { e.preventDefault(); first.focus(); }
    }
  }, true);
})();
