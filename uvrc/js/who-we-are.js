/* Who We Are - team slide boxes (live: UABB Slide Box, style 2)
   Same rules as the live page:
   - a click anywhere on a card's face opens its bio panel; a second click closes it
   - a click on another card, or anywhere else on the page, closes every other open panel (one open at a time)
   - clicks inside an open bio panel (text, Send Email) leave it open
   The arrow is a real button, so Enter and Space do the same from the keyboard. */
(function () {
  'use strict';
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-slidebox]'));
  if (!boxes.length) return;

  function set(box, open) {
    if (open === box.classList.contains('is-open')) return;
    var btn = box.querySelector('.slidebox__toggle');
    box.classList.toggle('is-open', open);
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    clearTimeout(box._lower);
    if (open) box.classList.add('is-raised');
    /* keep the closing panel above its neighbours until it has slid away (live: 250ms) */
    else box._lower = setTimeout(function () { box.classList.remove('is-raised'); }, 250);
  }

  document.addEventListener('click', function (e) {
    var target = e.target.nodeType === 1 ? e.target : e.target.parentElement;
    var box = target ? target.closest('[data-slidebox]') : null;
    boxes.forEach(function (b) { if (b !== box) set(b, false); });
    if (box && target.closest('.slidebox__front')) set(box, !box.classList.contains('is-open'));
  });
})();
