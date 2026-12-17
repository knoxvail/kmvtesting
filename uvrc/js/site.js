/* University Village - shared behaviour (no dependencies)
   1. Header: transparent over the hero, solid crimson + shrunk once scrolled past its own height (desktop only)
   2. Parallax background bands
   3. Scroll-to-top button
   4. Mobile slide-in menu
   5. Video lightbox
   6. Lead form (static placeholder - not connected)
   7. FAQ accordions, tabs, sliders, modals used on interior pages */
(function () {
  'use strict';
  var doc = document, win = window;
  var $ = function (s, c) { return (c || doc).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); };
  var reduceMotion = win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- 1. header ---- */
  var header = $('[data-header]');
  function onHeader() {
    if (!header) return;
    // desktop: the compact crimson bar as soon as the page is scrolled at all, so the menu never sits over page text
    header.classList.toggle('is-shrunk', win.innerWidth > 992 && win.pageYOffset > 2);
  }

  /* ---- 2. parallax: same maths as the live site (offset / speed, fixed attachment) ---- */
  var parallax = $$('[data-parallax]');
  // The live site switches parallax off by user agent (phones and tablets), not by touch support,
  // so touchscreen laptops still get it. Same test here.
  var touch = /Mobile|Android|Silk\/|Kindle|BlackBerry|Opera Mini|Opera Mobi|webOS/i.test(navigator.userAgent);
  function onParallax() {
    if (!parallax.length) return;
    var mobile = win.innerWidth <= 768 || touch;
    parallax.forEach(function (el) {
      if (mobile) { el.style.backgroundPosition = 'center center'; el.style.backgroundAttachment = 'scroll'; return; }
      var speed = parseFloat(el.getAttribute('data-parallax-speed')) || 2;
      var top = el.getBoundingClientRect().top + win.pageYOffset;
      el.style.backgroundAttachment = 'fixed';
      el.style.backgroundPosition = 'center ' + (-((win.pageYOffset - top) / speed)) + 'px';
    });
  }

  /* ---- 3. scroll to top ---- */
  var toTop = $('[data-to-top]');
  function onToTop() { if (toTop) toTop.classList.toggle('is-visible', win.pageYOffset > 800); }
  if (toTop) toTop.addEventListener('click', function () { win.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); });

  var ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    win.requestAnimationFrame(function () { onHeader(); onParallax(); onToTop(); ticking = false; });
  }
  win.addEventListener('scroll', onScroll, { passive: true });
  win.addEventListener('resize', onScroll);
  onHeader(); onParallax(); onToTop();

  /* ---- 4. mobile menu ---- */
  var panel = $('[data-nav-panel]'), toggle = $('[data-nav-toggle]');
  function setNav(open) {
    if (!panel) return;
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
    doc.body.classList.toggle('nav-open', open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { var c = $('[data-nav-close]', panel); if (c) c.focus(); } else if (toggle) toggle.focus();
  }
  if (toggle) toggle.addEventListener('click', function () { setNav(!panel.classList.contains('is-open')); });
  $$('[data-nav-close]').forEach(function (b) { b.addEventListener('click', function () { setNav(false); }); });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (panel && panel.classList.contains('is-open')) setNav(false); closeLightbox(); $$('.modal.is-open').forEach(closeModal); } });
  $$('.mobile-menu__toggle, .mobile-menu__label').forEach(function (el) {
    el.addEventListener('click', function () {
      var li = el.closest('.has-sub'); var open = !li.classList.contains('is-open');
      li.classList.toggle('is-open', open);
      var b = $('.mobile-menu__toggle', li); if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
  var here = (doc.body.getAttribute('data-path') || location.pathname).replace(/\/+$/, '/') || '/';
  $$('.mobile-menu a').forEach(function (a) { if (a.getAttribute('href') === here) a.classList.add('is-current'); });
  /* desktop dropdown parents are "#" links: keep them from jumping the page */
  $$('.menu__item--parent > a').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); var li = a.parentNode; var open = !li.classList.contains('is-open'); $$('.menu__item--parent.is-open').forEach(function (o) { o.classList.remove('is-open'); }); li.classList.toggle('is-open', open); }); });
  doc.addEventListener('click', function (e) { if (!e.target.closest('.menu__item--parent')) $$('.menu__item--parent.is-open').forEach(function (o) { o.classList.remove('is-open'); }); });

  /* ---- 5. video lightbox: <button data-video="https://player.vimeo.com/video/ID"> ---- */
  var lightbox;
  function closeLightbox() { if (lightbox && !lightbox.hidden) { lightbox.hidden = true; $('.lightbox__frame', lightbox).innerHTML = ''; if (lightbox._from) lightbox._from.focus(); } }
  $$('[data-video]').forEach(function (btn) {
    function open() {
      if (!lightbox) {
        lightbox = doc.createElement('div'); lightbox.className = 'lightbox'; lightbox.hidden = true;
        lightbox.setAttribute('role', 'dialog'); lightbox.setAttribute('aria-modal', 'true'); lightbox.setAttribute('aria-label', 'Video');
        lightbox.innerHTML = '<button class="lightbox__close" type="button" aria-label="Close video">&times;</button><div class="lightbox__frame"></div>';
        doc.body.appendChild(lightbox);
        lightbox.addEventListener('click', function (e) { if (e.target === lightbox || e.target.classList.contains('lightbox__close')) closeLightbox(); });
      }
      var src = btn.getAttribute('data-video'); src += (src.indexOf('?') < 0 ? '?' : '&') + 'autoplay=1';
      $('.lightbox__frame', lightbox).innerHTML = '<iframe allow="autoplay; fullscreen" allowfullscreen title="Video" src="' + src + '"></iframe>';
      lightbox._from = btn; lightbox.hidden = false; $('.lightbox__close', lightbox).focus();
    }
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });

  /* ---- 6. lead form: static placeholder, sends nothing ---- */
  $$('[data-lead-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var note = $('.lead-form__note', form); if (!note) return;
      note.hidden = false;
      note.textContent = 'This form is not connected yet. Nothing was sent. Please call (918) 299-2661.';
    });
  });

  /* ---- 7a. accordions: <div class="accordion"><div class="accordion__item"><button class="accordion__head">..</button><div class="accordion__body">..</div></div></div>
          data-single on .accordion closes the others when one opens ---- */
  $$('.accordion__head').forEach(function (head) {
    var item = head.closest('.accordion__item'), body = $('.accordion__body', item), acc = head.closest('.accordion');
    head.setAttribute('aria-expanded', item.classList.contains('is-open') ? 'true' : 'false');
    if (!item.classList.contains('is-open')) body.hidden = true;
    head.addEventListener('click', function () {
      var open = !item.classList.contains('is-open');
      if (open && acc && acc.hasAttribute('data-single')) $$('.accordion__item.is-open', acc).forEach(function (o) { if (o !== item) setItem(o, false); });
      setItem(item, open);
    });
  });
  function setItem(item, open) {
    var body = $('.accordion__body', item), head = $('.accordion__head', item);
    item.classList.toggle('is-open', open); head.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (reduceMotion) { body.hidden = !open; return; }
    if (open) { body.hidden = false; var h = body.scrollHeight; body.style.overflow = 'hidden'; body.style.height = '0px'; body.offsetHeight; body.style.transition = 'height .3s ease'; body.style.height = h + 'px'; setTimeout(function () { body.style.height = ''; body.style.overflow = ''; body.style.transition = ''; }, 320); }
    else { body.style.overflow = 'hidden'; body.style.height = body.scrollHeight + 'px'; body.offsetHeight; body.style.transition = 'height .3s ease'; body.style.height = '0px'; setTimeout(function () { body.hidden = true; body.style.height = ''; body.style.overflow = ''; body.style.transition = ''; }, 320); }
  }

  /* ---- 7b. modals: <button data-modal-open="id"> ... <div class="modal" id="id"><div class="modal__dialog">.. <button data-modal-close> ---- */
  function closeModal(m) { m.classList.remove('is-open'); m.setAttribute('aria-hidden', 'true'); doc.body.classList.remove('modal-open'); if (m._from) m._from.focus(); }
  $$('[data-modal-open]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      var m = doc.getElementById(b.getAttribute('data-modal-open')); if (!m) return;
      m._from = b; m.classList.add('is-open'); m.setAttribute('aria-hidden', 'false'); doc.body.classList.add('modal-open');
      var c = $('[data-modal-close]', m); if (c) c.focus();
    });
  });
  $$('.modal').forEach(function (m) { m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-modal-close]')) closeModal(m); }); });

  /* ---- 7c. carousels: <div class="carousel" data-carousel data-autoplay="5000" data-per-view="3"><div class="carousel__track"><div class="carousel__slide">.. ---- */
  $$('[data-carousel]').forEach(function (root) {
    var track = $('.carousel__track', root); if (!track) return;
    var slides = $$('.carousel__slide', track); if (!slides.length) return;
    var index = 0, timer = null;
    var perView = function () { var d = parseInt(root.getAttribute('data-per-view') || '1', 10), t = parseInt(root.getAttribute('data-per-view-tablet') || String(Math.min(d, 2)), 10), m = parseInt(root.getAttribute('data-per-view-mobile') || '1', 10); return win.innerWidth <= 768 ? m : win.innerWidth <= 992 ? t : d; };
    var max = function () { return Math.max(0, slides.length - perView()); };
    var dots = $('.carousel__dots', root);
    function render() {
      var pv = perView(); slides.forEach(function (s) { s.style.flex = '0 0 ' + (100 / pv) + '%'; });
      if (index > max()) index = 0; if (index < 0) index = max();
      track.style.transform = 'translateX(' + (-(100 / pv) * index) + '%)';
      if (dots) $$('button', dots).forEach(function (d, i) { d.classList.toggle('is-active', i === index); d.setAttribute('aria-current', i === index ? 'true' : 'false'); });
    }
    function go(i) { index = i; render(); }
    if (dots) { dots.innerHTML = ''; for (var i = 0; i <= max(); i++) (function (i) { var b = doc.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Go to slide ' + (i + 1)); b.addEventListener('click', function () { go(i); restart(); }); dots.appendChild(b); })(i); }
    var prev = $('.carousel__prev', root), next = $('.carousel__next', root);
    if (prev) prev.addEventListener('click', function () { go(index - 1); restart(); });
    if (next) next.addEventListener('click', function () { go(index + 1 > max() ? 0 : index + 1); restart(); });
    function restart() { if (timer) clearInterval(timer); var ms = parseInt(root.getAttribute('data-autoplay') || '0', 10); if (ms && !reduceMotion) timer = setInterval(function () { go(index + 1 > max() ? 0 : index + 1); }, ms); }
    root.addEventListener('mouseenter', function () { if (timer) clearInterval(timer); });
    root.addEventListener('mouseleave', restart);
    win.addEventListener('resize', render);
    render(); restart();
  });
})();
