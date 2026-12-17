/* Blog: archives dropdown (go to the chosen month, same as the WordPress widget)
   and the category filter buttons on the blog index (show only cards of one category). */
(function () {
  'use strict';
  var doc = document;
  Array.prototype.forEach.call(doc.querySelectorAll('[data-archive-select]'), function (sel) {
    var lastKey = '';
    sel.addEventListener('keyup', function (e) { lastKey = e.key === 'Escape' ? 'escape' : ''; });
    sel.addEventListener('click', function () { lastKey = ''; });
    sel.addEventListener('change', function () {
      setTimeout(function () { if (lastKey !== 'escape' && sel.value) doc.location.href = sel.value; }, 250);
    });
  });

  Array.prototype.forEach.call(doc.querySelectorAll('[data-post-filters]'), function (bar) {
    var grid = doc.getElementById(bar.getAttribute('data-post-filters'));
    if (!grid) return;
    var buttons = bar.querySelectorAll('[data-filter]');
    function apply(f) {
      Array.prototype.forEach.call(buttons, function (b) {
        var on = b.getAttribute('data-filter') === f;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(grid.querySelectorAll('[data-cats]'), function (card) {
        card.hidden = !(f === '*' || (' ' + card.getAttribute('data-cats') + ' ').indexOf(' ' + f + ' ') >= 0);
      });
    }
    Array.prototype.forEach.call(buttons, function (b) {
      b.addEventListener('click', function () { apply(b.getAttribute('data-filter')); });
    });
  });
})();
