/* Encodes a CAN 2.0B extended data frame and draws it as a CAN_H / CAN_L trace.
   Bit order, CRC-15 (0x4599) and bit stuffing follow ISO 11898-1. */
(function () {
  var ID = 0x18ff2025; // 29-bit identifier, J1939 layout: priority 6, proprietary PGN
  var BITRATE = 250000;

  function bitsOf(value, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push(Math.floor(value / Math.pow(2, i)) % 2);
    return out;
  }

  function crc15(bits) {
    var crc = 0;
    bits.forEach(function (b) {
      var next = b ^ ((crc >> 14) & 1);
      crc = (crc << 1) & 0x7fff;
      if (next) crc ^= 0x4599;
    });
    return crc;
  }

  function encode(id, bytes) {
    var f = [];
    function add(bits, field, byte) {
      bits.forEach(function (b) { f.push({ v: b, field: field, byte: byte }); });
    }
    add([0], 'id');                                 // start of frame
    add(bitsOf(Math.floor(id / 262144), 11), 'id'); // base identifier
    add([1, 1], 'id');                              // SRR, IDE
    add(bitsOf(id % 262144, 18), 'id');             // identifier extension
    add([0, 0, 0], 'len');                          // RTR, r1, r0
    add(bitsOf(bytes.length, 4), 'len');            // data length code
    bytes.forEach(function (b, i) { add(bitsOf(b, 8), 'data', i); });
    var crc = crc15(f.map(function (x) { return x.v; }));
    add(bitsOf(crc, 15), 'crc');

    // After five equal bits the transmitter inserts one opposite bit.
    var wire = [], run = 0, last = -1;
    f.forEach(function (x) {
      wire.push(x);
      if (x.v === last) run++; else { run = 1; last = x.v; }
      if (run === 5) {
        last = 1 - x.v; run = 1;
        wire.push({ v: last, field: x.field, byte: x.byte, stuff: true });
      }
    });
    wire.push({ v: 1, field: 'crc' }); // CRC delimiter
    wire.push({ v: 0, field: 'end' }); // ACK slot, pulled low by a receiver
    for (var i = 0; i < 8; i++) wire.push({ v: 1, field: 'end' }); // ACK delimiter, end of frame
    return { wire: wire, crc: crc };
  }

  if (typeof module !== 'undefined') { module.exports = { encode: encode, ID: ID }; return; }

  var svg = document.getElementById('trace');
  var input = document.getElementById('message');
  var readout = document.getElementById('readout');
  if (!svg || !input) return;

  var LABEL = { id: 'Identifier', len: 'Length', crc: 'Checksum', end: 'End' };
  var NS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    svg.appendChild(e);
    return e;
  }

  function draw() {
    var text = input.value.replace(/[^\x20-\x7e]/g, '').slice(0, 8);
    if (text !== input.value) input.value = text;
    var bytes = text.split('').map(function (c) { return c.charCodeAt(0); });
    var frame = encode(ID, bytes), wire = frame.wire;

    var width = svg.parentNode.clientWidth;
    var rows = Math.max(1, Math.ceil(wire.length / Math.floor(width / 7.2)));
    var perRow = Math.ceil(wire.length / rows);
    var bw = width / perRow;
    var amp = rows > 1 ? 22 : 36, mid = amp + 12;
    var ruleY = mid + amp + 14, labelY = ruleY + 24, rowH = labelY + (rows > 1 ? 26 : 12);

    svg.textContent = '';
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + rowH * rows);
    svg.setAttribute('height', rowH * rows);
    svg.setAttribute('aria-label', 'CAN bus voltage trace of a frame carrying the text ' + (text || 'nothing'));

    for (var r = 0; r < rows; r++) {
      var y0 = r * rowH, row = wire.slice(r * perRow, (r + 1) * perRow);
      var hi = '', lo = '', s = Math.min(1.6, bw / 4);
      row.forEach(function (b, i) {
        var x = i * bw, d = b.v ? 0 : amp;
        var from = (i ? 'L' : 'M') + (x + (i ? s : 0)).toFixed(1) + ' ', to = 'L' + (x + bw).toFixed(1) + ' ';
        hi += from + (y0 + mid - 1.5 - d) + to + (y0 + mid - 1.5 - d);
        lo += from + (y0 + mid + 1.5 + d) + to + (y0 + mid + 1.5 + d);
      });

      // Group neighbouring bits that belong to the same field or data byte.
      var groups = [];
      row.forEach(function (b, i) {
        var key = b.field + (b.byte == null ? '' : b.byte), g = groups[groups.length - 1];
        if (g && g.key === key) g.n++;
        else groups.push({ key: key, field: b.field, byte: b.byte, start: i, n: 1 });
      });
      groups.forEach(function (g) {
        var x = g.start * bw, w = g.n * bw, isData = g.field === 'data';
        if (isData) el('rect', { x: x + 1.5, y: y0 + 2, width: Math.max(0, w - 3), height: ruleY - 2, class: 'byte' });
        el('line', { x1: x + 1.5, x2: x + w - 1.5, y1: y0 + ruleY, y2: y0 + ruleY, class: isData ? 'rule data' : 'rule' });
        if (isData && g.n >= 5) {
          var c = text[g.byte];
          el('text', { x: x + w / 2, y: y0 + labelY, class: c === ' ' ? 'char space' : 'char' }, c === ' ' ? 'space' : c);
        } else if (!isData && w > LABEL[g.field].length * 7) {
          el('text', { x: x + 2, y: y0 + labelY - 3, class: 'name' }, LABEL[g.field]);
        }
      });
      el('path', { d: lo, class: 'wire low' });
      el('path', { d: hi, class: 'wire high' });
    }

    var hex = bytes.map(function (b) { return ('0' + b.toString(16)).slice(-2).toUpperCase(); }).join(' ');
    readout.textContent = (hex ? 'Data ' + hex + '. ' : 'No data bytes. ') +
      'Checksum 0x' + ('000' + frame.crc.toString(16)).slice(-4).toUpperCase() + '. ' +
      wire.length + ' bits, sent in ' + Math.round(wire.length / BITRATE * 1e6) + ' microseconds at 250 kbit/s.';
  }

  input.addEventListener('input', draw);
  var last = 0;
  new ResizeObserver(function () {
    var now = svg.parentNode.clientWidth;
    if (now !== last) { last = now; draw(); }
  }).observe(svg.parentNode);
})();
