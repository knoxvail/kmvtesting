/* Independent living / assisted living: photo gallery lightbox.
   site.js opens and closes the .modal (backdrop click, Esc, focus); this file only picks which photo shows,
   and adds prev / next (buttons, arrow keys, click on the photo), like the live Magnific Popup gallery. */
(function () {
  'use strict';
  var box = document.querySelector('[data-gallery]');
  if (!box) return;
  var items = Array.prototype.slice.call(box.querySelectorAll('.gl-lightbox__item'));
  var current = box.querySelector('[data-gallery-current]');
  var index = 0;
  function show(i) {
    index = (i + items.length) % items.length;
    items.forEach(function (el, n) { el.hidden = n !== index; });
    if (current) current.textContent = String(index + 1);
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-gallery-index]'), function (b) {
    b.addEventListener('click', function () { show(parseInt(b.getAttribute('data-gallery-index'), 10) || 0); });
  });
  box.querySelector('[data-gallery-prev]').addEventListener('click', function () { show(index - 1); });
  box.querySelector('[data-gallery-next]').addEventListener('click', function () { show(index + 1); });
  items.forEach(function (el) { el.addEventListener('click', function () { show(index + 1); }); });
  document.addEventListener('keydown', function (e) {
    if (!box.classList.contains('is-open')) return;
    if (e.key === 'ArrowLeft') show(index - 1);
    else if (e.key === 'ArrowRight') show(index + 1);
  });
})();
