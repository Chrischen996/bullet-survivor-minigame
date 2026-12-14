/* eslint-disable */
// weapp-adapter for canvas 2d in WeChat Mini Game
(function () {
  var canvas = wx.createCanvas();
  var window = {
    innerWidth: canvas.width,
    innerHeight: canvas.height,
    devicePixelRatio: wx.getSystemInfoSync().pixelRatio
  };
  var performance = {
    now: function () { return Date.now(); }
  };
  var requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
  var cancelAnimationFrame = function (id) { clearTimeout(id); };

  if (typeof global !== 'undefined') {
    global.canvas = canvas;
    global.window = window;
    global.performance = performance;
    global.requestAnimationFrame = requestAnimationFrame;
    global.cancelAnimationFrame = cancelAnimationFrame;
  }
})();
