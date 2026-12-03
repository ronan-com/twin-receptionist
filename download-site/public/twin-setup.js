// Presentation only. This channel never sends a setup URL, a cookie, or any buyer data.
(function () {
  'use strict';
  var origin = document.body.getAttribute('data-twin-parent');
  if (!origin || window.parent === window) return;
  var previous = 0;
  window.addEventListener('message', function (event) {
    if (event.origin !== origin || event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.type !== 'twin-inline-setup:brand' || typeof data.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(data.accent)) return;
    document.body.style.setProperty('--twin-inline-accent', data.accent);
    var value = parseInt(data.accent.slice(1), 16);
    var luminance = function (x) { x /= 255; return x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); };
    var brightness = luminance((value >> 16) & 255) * .2126 + luminance((value >> 8) & 255) * .7152 + luminance(value & 255) * .0722;
    document.body.style.setProperty('--twin-inline-button-ink', brightness > .179 ? '#000' : '#fff');
  });
  function report() {
    var wizard = document.querySelector('.wiz') || document.querySelector('main');
    var end = wizard ? Math.ceil(wizard.getBoundingClientRect().bottom + window.scrollY + 24) : document.body.scrollHeight;
    var height = Math.min(6000, Math.max(320, end));
    if (height !== previous) {
      previous = height;
      window.parent.postMessage({ type: 'twin-inline-setup:height', height: height }, origin);
    }
  }
  if (window.ResizeObserver) new ResizeObserver(report).observe(document.body);
  window.addEventListener('resize', report);
  window.addEventListener('load', report);
  document.addEventListener('toggle', report, true);
  report();
}());
