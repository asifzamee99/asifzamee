/* A small simulated electric car. The car state is packed into CAN payloads, and
   everything on screen is then read back out of those bytes, the way a real
   dashboard has to do it. IDs, scaling and data are samples, not a real vehicle's. */
(function () {
  var CELLS = 16;

  // Packing and unpacking: 16-bit values are little-endian, unused bytes are FF.
  function u16(v) { v = Math.max(0, Math.min(65535, Math.round(v))); return [v & 255, v >> 8]; }
  function rd(b, i) { return b[i] + b[i + 1] * 256; }

  function pack(s) {
    var f = {};
    f['18FF0128'] = u16(s.volts * 10).concat(u16((s.amps + 1000) * 10), [Math.round(s.soc * 2), s.amps < -1 ? 2 : 1, 255, 255]);
    for (var k = 0; k < CELLS / 4; k++) {
      var b = [];
      for (var i = 0; i < 4; i++) b = b.concat(u16(s.cells[k * 4 + i] * 1000));
      f['18FF1' + (k + 1) + '28'] = b;
    }
    f['18FF0230'] = u16(s.rpm).concat([Math.round(s.temp) + 40, 255, 255, 255, 255, 255]);
    return f;
  }

  function unpack(f) {
    var a = f['18FF0128'], m = f['18FF0230'], cells = [];
    for (var k = 0; k < CELLS / 4; k++) for (var i = 0; i < 4; i++) cells.push(rd(f['18FF1' + (k + 1) + '28'], i * 2) / 1000);
    return { volts: rd(a, 0) / 10, amps: rd(a, 2) / 10 - 1000, soc: a[4] / 2, cells: cells, rpm: rd(m, 0), temp: m[2] - 40 };
  }

  if (typeof module !== 'undefined') { module.exports = { pack: pack, unpack: unpack }; return; }

  var root = document.getElementById('drive');
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); };
  var pedal = $('pedal'), weak = $('weak'), low = $('low');
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  var offsets = [];
  for (var i = 0; i < CELLS; i++) offsets.push(((i * 7) % 11 - 5) / 1000);

  var s = { throttle: 0, speed: 0, amps: 0, soc: 78, temp: 34, weak: 0, cells: [], volts: 0, rpm: 0 };
  var held = false, touched = false, clock = 0, socBefore = 78;

  function step(dt) {
    clock += dt;
    var want = touched ? (held ? 1 : 0) : (!reduced && clock % 8 < 4.2 ? 0.75 : 0);
    s.throttle += (want - s.throttle) * Math.min(1, dt * 5);
    var drive = s.throttle * 42 * (1 - s.speed / 92);
    var coast = (1 - s.throttle) * (s.speed > 0.5 ? 9 + s.speed * 0.1 : s.speed * 4);
    s.speed = Math.max(0, s.speed + (drive * 0.55 - coast) * dt);
    var regen = s.throttle < 0.2 ? Math.min(34, s.speed * 0.7) : 0;
    var target = s.throttle * (35 + s.speed * 1.35) - regen;
    s.amps += (target - s.amps) * Math.min(1, dt * 6);
    s.soc = Math.max(4, Math.min(100, s.soc - s.amps * dt * 0.0016));
    s.temp += ((34 + Math.max(0, s.amps) * 0.42) - s.temp) * dt * 0.08;
    s.weak += ((weak.checked ? 0.118 : 0) - s.weak) * Math.min(1, dt * 3);
    s.rpm = s.speed * 58;
    var open = 3.2 + s.soc * 0.0011 - (s.soc < 20 ? (20 - s.soc) * 0.008 : 0), sum = 0;
    s.cells = offsets.map(function (o, i) {
      var v = open + o - s.amps * 0.0006 - (i === 6 ? s.weak + Math.max(0, s.amps) * 0.0003 * (s.weak / 0.118) : 0);
      sum += v; return v;
    });
    s.volts = sum;
  }

  // Build the message table and the cell bars once, then only change their contents.
  var NAMES = { '18FF0128': 'Battery', '18FF1128': 'Cells 1 to 4', '18FF1228': 'Cells 5 to 8', '18FF1328': 'Cells 9 to 12', '18FF1428': 'Cells 13 to 16', '18FF0230': 'Motor' };
  var rows = {}, bars = [];
  Object.keys(NAMES).forEach(function (id) {
    var tr = document.createElement('tr'), bytes = [];
    var name = document.createElement('th'); name.scope = 'row'; name.textContent = NAMES[id];
    var code = document.createElement('td'); code.className = 'hex id'; code.textContent = id;
    var data = document.createElement('td'); data.className = 'hex';
    for (var i = 0; i < 8; i++) { var b = document.createElement('span'); data.appendChild(b); bytes.push(b); }
    var mean = document.createElement('td'); mean.className = 'mean';
    tr.append(name, code, data, mean); $('frames').appendChild(tr);
    rows[id] = { tr: tr, bytes: bytes, mean: mean, last: [] };
  });
  for (i = 0; i < CELLS; i++) { var c = document.createElement('i'); $('cells').appendChild(c); bars.push(c); }

  var hist = [], shown = '';
  function show() {
    var f = pack(s), d = unpack(f);
    var min = Math.min.apply(0, d.cells), max = Math.max.apply(0, d.cells);
    var spread = Math.round((max - min) * 1000), at = d.cells.indexOf(min);
    var unbalanced = spread > 100, flat = d.soc < 20;

    Object.keys(f).forEach(function (id) {
      var r = rows[id];
      f[id].forEach(function (v, i) {
        if (r.last[i] !== v) r.bytes[i].textContent = ('0' + v.toString(16)).slice(-2).toUpperCase();
        r.bytes[i].className = r.last[i] !== undefined && r.last[i] !== v ? 'new' : v === 255 && id[4] === '0' ? 'idle' : '';
        r.last[i] = v;
      });
    });
    rows['18FF0128'].mean.textContent = d.volts.toFixed(1) + ' V, ' + d.amps.toFixed(0) + ' A, ' + d.soc.toFixed(1) + '%';
    rows['18FF0230'].mean.textContent = d.rpm.toLocaleString('en') + ' rpm, ' + d.temp + ' °C';
    for (var k = 0; k < 4; k++) {
      var r = rows['18FF1' + (k + 1) + '28'];
      r.mean.textContent = d.cells.slice(k * 4, k * 4 + 4).map(function (v) { return v.toFixed(3); }).join('  ') + ' V';
      r.tr.className = unbalanced && Math.floor(at / 4) === k ? 'bad' : '';
    }
    rows['18FF0128'].tr.className = flat ? 'bad' : '';

    bars.forEach(function (b, i) {
      b.style.height = Math.max(4, Math.min(100, (d.cells[i] - 2.95) / 0.4 * 100)) + '%';
      b.className = unbalanced && i === at ? 'bad' : '';
    });
    $('spread').textContent = spread + ' mV';
    $('soc').textContent = Math.round(d.soc) + '%';
    $('socbar').style.width = d.soc + '%';
    $('socbar').className = flat ? 'bad' : '';
    $('amps').textContent = (d.amps < -1 ? 'Recovering ' : 'Drawing ') + Math.abs(d.amps).toFixed(0) + ' A';

    var msg = unbalanced ? 'Warning: cell ' + (at + 1) + ' has drifted from the others by more than 100 mV.'
      : flat ? 'Warning: charge is below 20%.' : 'All readings normal.';
    if (unbalanced && flat) msg += ' Charge is also below 20%.';
    if (msg !== shown) { shown = msg; $('alert').textContent = msg; $('alert').className = unbalanced || flat ? 'bad' : ''; }

    hist.push(d.amps); if (hist.length > 90) hist.shift();
    var n = 90 - hist.length;
    $('plot').setAttribute('points', hist.map(function (a, i) { return (i + n) + ',' + (30 - a * 0.19).toFixed(1); }).join(' '));
  }
  function dial() {
    $('speed').textContent = Math.round(s.speed);
    $('arc').setAttribute('stroke-dasharray', Math.min(100, s.speed / 90 * 100).toFixed(1) + ' 200');
  }

  function press(on) {
    touched = true; held = on;
    pedal.classList.toggle('down', on);
    if (on && !running) start();
  }
  pedal.addEventListener('pointerdown', function (e) { if (e.button) return; pedal.setPointerCapture(e.pointerId); press(true); });
  ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach(function (n) { pedal.addEventListener(n, function () { if (held) press(false); }); });
  pedal.addEventListener('keydown', function (e) { if ((e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (!e.repeat) press(true); } });
  pedal.addEventListener('keyup', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(false); } });
  pedal.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  low.addEventListener('change', function () {
    if (low.checked) { socBefore = s.soc; s.soc = Math.min(s.soc, 18); } else s.soc = Math.max(socBefore, 40);
    if (!running) start();
  });
  weak.addEventListener('change', function () { if (!running) start(); });

  var running = false, visible = false, then = 0, acc = 0;
  function loop(t) {
    if (!running) return;
    var dt = Math.min(0.05, (t - then) / 1000 || 0); then = t;
    step(dt); dial();
    acc += dt; if (acc > 0.12) { acc = 0; show(); }
    requestAnimationFrame(loop);
  }
  function start() { if (running || !visible) return; running = true; then = performance.now(); requestAnimationFrame(loop); }
  step(0.01); dial(); show();
  new IntersectionObserver(function (e) {
    visible = e[e.length - 1].isIntersecting;
    if (!visible) { running = false; if (held) press(false); }
    else if (!reduced || touched) start();
  }, { threshold: 0.05 }).observe(root);
})();
