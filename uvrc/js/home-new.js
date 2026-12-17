/* Improved home page (review draft): bottom action bar and reviews carousel.
   No scroll effects. Reviews change by themselves only once a Pause button is added alongside real reviews. */
(function () {
  'use strict';
  var doc = document, win = window;
  var reduce = win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- once the hero has scrolled out of view: show the bottom action bar (tablet and phone, via CSS).
          The site header is handled by site.js, the same as on every page. ---- */
  var bar = doc.querySelector('[data-hn-bar]'), hero = doc.querySelector('[data-hn-hero]');
  var setGone = function (gone) { if (bar) bar.classList.toggle('is-on', gone); };
  if (hero) {
    if ('IntersectionObserver' in win) {
      new IntersectionObserver(function (entries) { setGone(!entries[0].isIntersecting); }, { rootMargin: '-80px 0px 0px 0px' }).observe(hero);
    } else { setGone(true); }
  }

  /* ---- reviews: one at a time, changes every 7 s, pauses on hover, focus or the Pause button ---- */
  var car = doc.querySelector('[data-hn-carousel]');
  if (car) {
    var slides = Array.prototype.slice.call(car.querySelectorAll('[data-hn-slide]'));
    var dotsBox = car.querySelector('[data-hn-dots]'), pauseBtn = car.querySelector('[data-hn-pause]');
    var at = 0, timer = null, userPaused = !!(reduce && reduce.matches), hold = false;
    var dots = slides.map(function (s, i) {
      var b = doc.createElement('button'); b.type = 'button';
      b.setAttribute('aria-label', 'Review ' + (i + 1) + ' of ' + slides.length);
      b.addEventListener('click', function () { show(i); });
      dotsBox.appendChild(b); return b;
    });
    function show(i) {
      at = (i + slides.length) % slides.length;
      slides.forEach(function (s, n) { s.hidden = n !== at; });
      dots.forEach(function (d, n) { if (n === at) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    }
    function tick() { if (!userPaused && !hold) show(at + 1); }
    function label() { if (!pauseBtn) return; pauseBtn.textContent = userPaused ? 'Play' : 'Pause'; pauseBtn.setAttribute('aria-pressed', userPaused ? 'true' : 'false'); }
    if (pauseBtn) pauseBtn.addEventListener('click', function () { userPaused = !userPaused; label(); });
    car.addEventListener('mouseenter', function () { hold = true; });
    car.addEventListener('mouseleave', function () { hold = false; });
    car.addEventListener('focusin', function () { hold = true; });
    car.addEventListener('focusout', function () { hold = false; });
    show(0); label();
    if (slides.length > 1 && pauseBtn) timer = win.setInterval(tick, 7000);
  }
})();
