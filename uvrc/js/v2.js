/* University Village V2 behaviour. Each part checks its own body class (see site/v2.json). */
(function () {
  'use strict';
  var doc = document, win = window, body = doc.body;
  function sbw() { doc.documentElement.style.setProperty('--sbw', (win.innerWidth - doc.documentElement.clientWidth) + 'px'); }
  sbw(); win.addEventListener('resize', sbw);
  function on(name) { return body.classList.contains('v2-' + name); }

  /* ---- call / bar: the header stays on screen and turns crimson once the page moves ---- */
  var header = doc.querySelector('[data-header]');
  if (header && (on('call') || on('bar'))) {
    var solid = function () { header.classList.toggle('v2-solid', win.pageYOffset > 2); };
    win.addEventListener('scroll', solid, { passive: true }); solid();
  }
  /* "Contact us" dials on a phone; elsewhere it opens the contact page */
  var contact = doc.querySelector('[data-v2-contact]');
  if (contact && win.matchMedia && win.matchMedia('(pointer: coarse)').matches) contact.setAttribute('href', 'tel:+19182992661');

  /* ---- visit: on a page that has the form, every "Schedule a visit" in the header and footer jumps to it ---- */
  if (doc.getElementById('visit')) {
    [].forEach.call(doc.querySelectorAll('a[data-v2-visit]'), function (a) { a.setAttribute('href', '#visit'); });
  }

  /* ---- visit: the calendar. Days from tomorrow on; the chosen day goes in the hidden visit_day field ---- */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  [].forEach.call(doc.querySelectorAll('[data-v2-cal]'), function (cal) {
    var field = cal.querySelector('input[type="hidden"]'), grid = cal.querySelector('.v2-cal__grid');
    var label = cal.querySelector('.v2-cal__month'), picked = cal.querySelector('.v2-cal__picked');
    var prev = cal.querySelector('[data-v2-cal-prev]'), next = cal.querySelector('[data-v2-cal-next]');
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var start = new Date(today.getFullYear(), today.getMonth(), 1), last = new Date(today.getFullYear(), today.getMonth() + 5, 1);
    var month = new Date(start), chosen = null;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function says(d) { return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); }
    function render(focusDay) {
      label.textContent = MONTHS[month.getMonth()] + ' ' + month.getFullYear();
      prev.disabled = month <= start; next.disabled = month >= last;
      grid.textContent = '';
      ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach(function (d) { var s = doc.createElement('span'); s.className = 'v2-cal__dow'; s.setAttribute('aria-hidden', 'true'); s.textContent = d; grid.appendChild(s); });
      for (var i = 0; i < month.getDay(); i++) grid.appendChild(doc.createElement('span'));
      var count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
      for (var n = 1; n <= count; n++) {
        var d = new Date(month.getFullYear(), month.getMonth(), n), b = doc.createElement('button');
        b.type = 'button'; b.className = 'v2-cal__day'; b.textContent = n; b.setAttribute('aria-label', says(d));
        b.disabled = d <= today;
        b.setAttribute('aria-pressed', chosen && +chosen === +d ? 'true' : 'false');
        b.addEventListener('click', (function (day) { return function () {
          chosen = day; field.value = day.getFullYear() + '-' + pad(day.getMonth() + 1) + '-' + pad(day.getDate());
          picked.textContent = 'Visit day: ' + says(day); render(day.getDate());
        }; })(d));
        grid.appendChild(b);
        if (focusDay === n) b.focus();
      }
    }
    prev.addEventListener('click', function () { month.setMonth(month.getMonth() - 1); render(); });
    next.addEventListener('click', function () { month.setMonth(month.getMonth() + 1); render(); });
    render();
  });
})();
