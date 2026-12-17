/* UV Okies hero carousel + POW scroll + gap fix. Scoped to .uvk-site, runs once. */
(function () {
  function init(root) {
    if (!root || root.dataset.uvkReady) return;
    root.dataset.uvkReady = "1";

    // Close any gap the theme leaves above the hero
    function closeGap() {
      root.style.removeProperty("margin-top");
      var top = root.getBoundingClientRect().top + window.scrollY;
      if (top > 0 && top < 80) root.style.setProperty("margin-top", (-top) + "px", "important");
    }
    closeGap();
    window.addEventListener("resize", closeGap);
    window.addEventListener("load", closeGap);

    var track = root.querySelector(".uvk-track");
    var slides = track ? track.children.length : 0;
    var dotsWrap = root.querySelector(".uvk-dots");
    var i = 0, timer = null;

    // build dots (clear any leftovers first)
    var dots = [];
    if (dotsWrap) {
      dotsWrap.innerHTML = "";
      for (var d = 0; d < slides; d++) {
        var b = document.createElement("button");
        b.setAttribute("aria-label", "Go to photo " + (d + 1));
        b.style.cssText = "height:11px; border-radius:6px; cursor:pointer; border:2px solid #2a1710; padding:0; transition:.3s;";
        (function (idx) { b.addEventListener("click", function () { go(idx); rest(); }); })(d);
        dotsWrap.appendChild(b);
        dots.push(b);
      }
    }
    function paint() {
      if (track) track.style.transform = "translateX(-" + (i * 100) + "%)";
      for (var k = 0; k < dots.length; k++) {
        var on = k === i;
        dots[k].style.width = on ? "26px" : "11px";
        dots[k].style.background = on ? "#f2b705" : "rgba(246,236,216,.55)";
      }
    }
    function go(n) { i = (n + slides) % slides; paint(); }
    function next() { go(i + 1); }
    function prev() { go(i - 1); }
    function start() { if (slides > 1) timer = setInterval(next, 5000); }
    function rest() { if (timer) { clearInterval(timer); start(); } }

    var pv = root.querySelector(".uvk-prev"), nx = root.querySelector(".uvk-next");
    if (pv) pv.addEventListener("click", function () { prev(); rest(); });
    if (nx) nx.addEventListener("click", function () { next(); rest(); });

    paint();
    start();

    // POW -> scroll to the press section
    var pow = root.querySelector(".uvk-pow"), news = root.querySelector("#uvk-news");
    if (pow && news) {
      pow.addEventListener("click", function () {
        var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        news.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      });
    }
  }
  function boot() {
    var roots = document.querySelectorAll(".uvk-site");
    for (var j = 0; j < roots.length; j++) init(roots[j]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
