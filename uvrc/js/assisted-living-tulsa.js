/* Assisted living page: FAQ follow-up scroll.
   site.js opens and closes the accordion. The live FAQ module also does this: when the item that just opened
   has ended up less than 100px from the top of the window (because a longer answer above it closed),
   the page scrolls so the item sits 100px below the top. */
(function () {
  'use strict';
  var faq = document.querySelector('.al-faq');
  if (!faq) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  Array.prototype.forEach.call(faq.querySelectorAll('.accordion__head'), function (head) {
    head.addEventListener('click', function () {
      var item = head.closest('.accordion__item');
      setTimeout(function () {
        if (!item.classList.contains('is-open')) return;
        var top = item.getBoundingClientRect().top;
        if (top < 100) window.scrollTo({ top: window.pageYOffset + top - 100, behavior: reduce ? 'auto' : 'smooth' });
      }, 360);
    });
  });
})();
