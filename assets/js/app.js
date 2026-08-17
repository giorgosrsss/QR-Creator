/* UI for the QR encoder in qrcode.js. No build step, no dependencies. */
(function () {
  'use strict';

  var STORE_KEY = 'qr-creator/v1';
  var CAPTION_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  // Foreground and background pairs. All dark on light, because inverted codes
  // trip up a fair number of phone cameras.
  var PRESETS = [
    ['#0c0c0d', '#ffffff'],
    ['#14342b', '#f0f7f3'],
    ['#1a2b57', '#eef1fb'],
    ['#5e2018', '#fdf0ec'],
    ['#123c46', '#e9f5f7'],
    ['#3b3a1c', '#f7f6e6']
  ];

  var ECC_NOTES = {
    L: 'Recovers about 7% damage. Smallest code, fine for a clean screen or print.',
    M: 'Recovers about 15% damage. The usual choice.',
    Q: 'Recovers about 25% damage. Good for stickers and posters that get scuffed.',
    H: 'Recovers about 30% damage. Use this if you are putting a logo on top.'
  };

  // Headline share of a symbol each level can lose and still be read.
  var RECOVERABLE = { L: 0.07, M: 0.15, Q: 0.25, H: 0.30 };

  var $ = function (id) { return document.getElementById(id); };

  var el = {
    stage: $('stage'),
    canvas: $('canvas'),
    error: $('encode-error'),
    errorText: $('encode-error-text'),
    warning: $('warning'),
    warningText: $('warning-text'),
    verify: $('verify'),
    verifyText: $('verify-text'),
    version: $('r-version'),
    grid: $('r-grid'),
    mode: $('r-mode'),
    capacity: $('r-capacity'),
    meter: $('meter-fill'),
    eccHint: $('ecc-hint'),
    swatches: $('swatches'),
    dropzone: $('dropzone'),
    logoLoaded: $('logo-loaded'),
    logoThumb: $('logo-thumb'),
    logoName: $('logo-name'),
    logoSizeField: $('logo-size-field'),
    toast: $('toast'),
    themeToggle: $('theme-toggle')
  };

  var ctx = el.canvas.getContext('2d');
  var logo = null;          // HTMLImageElement once one is loaded
  var current = null;       // last successfully encoded code
  var rafId = 0;
  var debounce = 0;

  // Chrome, Edge and recent Safari can decode an image natively with BarcodeDetector.
  // Everywhere else (such as iOS Safari and Firefox) we use the bundled offline jsQR decoder.
  var detector = null;
  if ('BarcodeDetector' in window) {
    try {
      detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch (err) {
      detector = null;
    }
  }

  var decodeCanvas = document.createElement('canvas');
  var decodeCtx = decodeCanvas.getContext('2d', { willReadFrequently: true });

  function decodeJsQr(source) {
    if (typeof window.jsQR !== 'function') return null;
    var w = source.videoWidth || source.naturalWidth || source.width;
    var h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return null;

    var maxDim = 800;
    var scale = Math.min(1, maxDim / Math.max(w, h));
    var sw = Math.round(w * scale);
    var sh = Math.round(h * scale);

    decodeCanvas.width = sw;
    decodeCanvas.height = sh;
    decodeCtx.drawImage(source, 0, 0, sw, sh);
    var imgData = decodeCtx.getImageData(0, 0, sw, sh);
    var res = window.jsQR(imgData.data, sw, sh, { inversionAttempts: 'attemptBoth' });
    return res ? res.data : null;
  }

  function readCode(source) {
    if (detector) {
      return detector.detect(source).then(function (results) {
        if (results && results.length && results[0].rawValue) {
          return results[0].rawValue;
        }
        return decodeJsQr(source);
      }).catch(function () {
        return decodeJsQr(source);
      });
    }
    return Promise.resolve(decodeJsQr(source));
  }

  /* ---- Payload assembly ---- */

  // Wi-Fi payloads treat these as delimiters, so they need escaping.
  function escapeWifi(value) {
    return value.replace(/([\\;,":])/g, '\\$1');
  }

  function escapeVcard(value) {
    return value.replace(/([\\,;])/g, '\\$1').replace(/\n/g, '\\n');
  }

  function payload() {
    var kind = document.querySelector('input[name="kind"]:checked').value;

    if (kind === 'link') {
      var url = $('in-url').value.trim();
      if (!url || /^https?:\/\/$/i.test(url)) return '';
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
      return url;
    }

    if (kind === 'text') return $('in-text').value;

    if (kind === 'wifi') {
      var ssid = $('in-ssid').value;
      if (!ssid.trim()) return '';
      var security = $('in-wifisec').value;
      var pass = $('in-wifipass').value;
      var out = 'WIFI:T:' + security + ';S:' + escapeWifi(ssid) + ';';
      if (security !== 'nopass' && pass) out += 'P:' + escapeWifi(pass) + ';';
      if ($('in-wifihidden').checked) out += 'H:true;';
      return out + ';';
    }

    if (kind === 'email') {
      var address = $('in-email').value.trim();
      if (!address) return '';
      var query = [];
      if ($('in-subject').value) query.push('subject=' + encodeURIComponent($('in-subject').value));
      if ($('in-body').value) query.push('body=' + encodeURIComponent($('in-body').value));
      return 'mailto:' + address + (query.length ? '?' + query.join('&') : '');
    }

    if (kind === 'phone') {
      // Scanners want the bare number, so spaces and brackets go.
      var number = $('in-phone').value.replace(/[^\d+]/g, '');
      if (!number) return '';
      if ($('in-phonemode').value === 'sms') {
        var message = $('in-smsbody').value;
        return 'SMSTO:' + number + (message ? ':' + message : '');
      }
      return 'tel:' + number;
    }

    if (kind === 'batch') {
      var lines = batchLines();
      return lines.length ? batchEntry(lines[0]) : '';
    }

    var first = $('in-vfirst').value.trim();
    var last = $('in-vlast').value.trim();
    if (!first && !last) return '';

    var lines = ['BEGIN:VCARD', 'VERSION:3.0',
      'N:' + escapeVcard(last) + ';' + escapeVcard(first) + ';;;',
      'FN:' + escapeVcard((first + ' ' + last).trim())];
    [['in-vorg', 'ORG:'], ['in-vphone', 'TEL;TYPE=CELL:'], ['in-vemail', 'EMAIL:'], ['in-vurl', 'URL:']]
      .forEach(function (pair) {
        var value = $(pair[0]).value.trim();
        if (value) lines.push(pair[1] + escapeVcard(value));
      });
    lines.push('END:VCARD');
    return lines.join('\n');
  }

  function batchLines() {
    return $('in-batch').value.split('\n').map(function (line) {
      return line.trim();
    }).filter(Boolean);
  }

  function batchEntry(line) {
    if ($('in-batchmode').value === 'text') return line;
    return /^[a-z][a-z0-9+.-]*:/i.test(line) ? line : 'https://' + line;
  }

  function slug(text) {
    return text.replace(/^[a-z]+:\/\//i, '').replace(/^mailto:/i, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }

  function filenameStem() {
    return 'qr-' + (slug(payload()) || 'code');
  }

  /* ---- Colour helpers ---- */

  function toRgb(hex) {
    var v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  function luminance(hex) {
    return toRgb(hex).map(function (c) {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }).reduce(function (acc, c, i) {
      return acc + c * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  }

  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function isHex(value) {
    return /^#[0-9a-f]{6}$/i.test(value);
  }

  /* ---- Geometry, built in module units so canvas and SVG can share it ---- */

  function roundRectPath(x, y, w, h, r) {
    if (!r[0] && !r[1] && !r[2] && !r[3]) {
      return 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + -w + 'Z';
    }
    return 'M' + (x + r[0]) + ' ' + y +
      'H' + (x + w - r[1]) + (r[1] ? 'A' + r[1] + ' ' + r[1] + ' 0 0 1 ' + (x + w) + ' ' + (y + r[1]) : '') +
      'V' + (y + h - r[2]) + (r[2] ? 'A' + r[2] + ' ' + r[2] + ' 0 0 1 ' + (x + w - r[2]) + ' ' + (y + h) : '') +
      'H' + (x + r[3]) + (r[3] ? 'A' + r[3] + ' ' + r[3] + ' 0 0 1 ' + x + ' ' + (y + h - r[3]) : '') +
      'V' + (y + r[0]) + (r[0] ? 'A' + r[0] + ' ' + r[0] + ' 0 0 1 ' + (x + r[0]) + ' ' + y : '') + 'Z';
  }

  function circlePath(cx, cy, r) {
    return 'M' + (cx - r) + ' ' + cy +
      'a' + r + ' ' + r + ' 0 1 0 ' + (r * 2) + ' 0' +
      'a' + r + ' ' + r + ' 0 1 0 ' + (-r * 2) + ' 0Z';
  }

  function inFinder(x, y, size) {
    return (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  }

  // Two path strings: the data modules, and the three corner eyes. They are kept
  // apart so the eyes can take their own colour. Each eye is a ring plus a core
  // and relies on the even-odd fill rule to punch the hole.
  function buildPath(code, opts) {
    var size = code.size;
    var pad = opts.quiet;
    var dark = function (x, y) {
      return x >= 0 && y >= 0 && x < size && y < size && code.modules[y][x] === 1;
    };
    var parts = [];
    var x, y;

    for (y = 0; y < size; y++) {
      for (x = 0; x < size; x++) {
        if (!dark(x, y) || inFinder(x, y, size)) continue;
        var px = x + pad, py = y + pad;

        if (opts.shape === 'dot') {
          parts.push(circlePath(px + 0.5, py + 0.5, 0.42));
        } else if (opts.shape === 'rounded') {
          var up = dark(x, y - 1), down = dark(x, y + 1);
          var left = dark(x - 1, y), right = dark(x + 1, y);
          var r = 0.42;
          parts.push(roundRectPath(px, py, 1, 1, [
            up || left ? 0 : r,
            up || right ? 0 : r,
            down || right ? 0 : r,
            down || left ? 0 : r
          ]));
        } else {
          // A hairline of overlap stops seams showing between modules.
          parts.push(roundRectPath(px, py, 1.02, 1.02, [0, 0, 0, 0]));
        }
      }
    }

    var eyeParts = [];
    var eyes = [[0, 0], [size - 7, 0], [0, size - 7]];
    for (var i = 0; i < eyes.length; i++) {
      var ox = eyes[i][0] + pad, oy = eyes[i][1] + pad;
      if (opts.eye === 'circle') {
        eyeParts.push(circlePath(ox + 3.5, oy + 3.5, 3.5));
        eyeParts.push(circlePath(ox + 3.5, oy + 3.5, 2.5));
        eyeParts.push(circlePath(ox + 3.5, oy + 3.5, 1.5));
      } else {
        var outer = opts.eye === 'rounded' ? 2 : 0;
        var mid = opts.eye === 'rounded' ? 1.4 : 0;
        var core = opts.eye === 'rounded' ? 0.9 : 0;
        eyeParts.push(roundRectPath(ox, oy, 7, 7, corners(outer)));
        eyeParts.push(roundRectPath(ox + 1, oy + 1, 5, 5, corners(mid)));
        eyeParts.push(roundRectPath(ox + 2, oy + 2, 3, 3, corners(core)));
      }
    }

    return { modules: parts.join(''), eyes: eyeParts.join('') };
  }

  /* ---- Painting ---- */

  function options() {
    return {
      fg: $('in-fg').value,
      fg2: $('in-fg2').value,
      gradient: $('in-gradient').checked,
      bg: $('in-bg').value,
      quiet: Number($('in-quiet').value),
      shape: $('in-shape').value,
      eye: $('in-eye').value,
      eyeTint: $('in-eyetint').checked,
      eyeFg: $('in-eyefg').value,
      frame: $('in-frame').checked,
      caption: $('in-caption').value,
      logoSize: Number($('in-logosize').value) / 100
    };
  }

  // Where everything sits for a given output width. Without a frame this is just
  // a square; with one there is a border and a caption bar under the code.
  function metrics(opts, width) {
    if (!opts.frame) {
      return { border: 0, caption: 0, radius: 0, qr: width, height: width };
    }
    var border = Math.round(width * 0.035);
    var caption = Math.round(width * 0.13);
    return {
      border: border,
      caption: caption,
      radius: width * 0.06,
      qr: width - border * 2,
      height: border + (width - border * 2) + caption
    };
  }

  function corners(r) { return [r, r, r, r]; }

  function paint(context, code, opts, width) {
    var m = metrics(opts, width);
    context.canvas.width = width;
    context.canvas.height = m.height;

    if (opts.frame) {
      context.fillStyle = opts.fg;
      context.fill(new Path2D(roundRectPath(0, 0, width, m.height, corners(m.radius))));
      context.fillStyle = opts.bg;
      context.fill(new Path2D(roundRectPath(m.border, m.border, m.qr, m.qr, corners(m.radius * 0.55))));
    } else {
      context.fillStyle = opts.bg;
      context.fillRect(0, 0, width, m.height);
    }

    var total = code.size + opts.quiet * 2;
    var scale = m.qr / total;

    var path = buildPath(code, opts);
    var main = opts.fg;
    context.save();
    context.translate(m.border, m.border);
    context.scale(scale, scale);
    if (opts.gradient) {
      main = context.createLinearGradient(0, 0, total, total);
      main.addColorStop(0, opts.fg);
      main.addColorStop(1, opts.fg2);
    }
    context.fillStyle = main;
    context.fill(new Path2D(path.modules), 'evenodd');
    context.fillStyle = opts.eyeTint ? opts.eyeFg : main;
    context.fill(new Path2D(path.eyes), 'evenodd');
    context.restore();

    if (logo) drawLogo(context, code, opts, m, scale);
    if (opts.frame) drawCaption(context, opts, width, m);
    return m;
  }

  // Some SVGs report no intrinsic size, which would turn the fit maths into NaN.
  function logoAspect() {
    return { w: logo.naturalWidth || 1, h: logo.naturalHeight || 1 };
  }

  // Measured against the code itself, not the padded canvas, so moving the quiet
  // zone slider does not change how much of the code the logo covers.
  function drawLogo(context, code, opts, m, scale) {
    var side = code.size * scale * opts.logoSize;
    var pad = side * 0.14;
    var centre = m.border + m.qr / 2;
    var natural = logoAspect();
    var ratio = Math.min(side / natural.w, side / natural.h);
    var w = natural.w * ratio, h = natural.h * ratio;

    context.save();
    context.fillStyle = opts.bg;
    context.fill(new Path2D(roundRectPath(centre - side / 2 - pad, centre - side / 2 - pad,
      side + pad * 2, side + pad * 2, corners(side * 0.18))));
    context.drawImage(logo, centre - w / 2, centre - h / 2, w, h);
    context.restore();
  }

  function drawCaption(context, opts, width, m) {
    var text = opts.caption.trim();
    if (!text) return;
    context.save();
    context.fillStyle = opts.bg;
    context.font = '600 ' + (m.caption * 0.4) + 'px ' + CAPTION_FONT;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.letterSpacing = '0.08em';
    context.fillText(text, width / 2, m.border + m.qr + m.caption / 2, width - m.border * 4);
    context.restore();
  }

  function escapeXml(value) {
    return value.replace(/[<>&"]/g, function (c) {
      return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c];
    });
  }

  function buildSvg(code, opts) {
    var width = 1000;
    var m = metrics(opts, width);
    var total = code.size + opts.quiet * 2;
    var fill = opts.gradient ? 'url(#fade)' : opts.fg;

    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + m.height +
      '" width="' + width + '" height="' + m.height + '">';

    if (opts.gradient) {
      svg += '<defs><linearGradient id="fade" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="' + opts.fg + '"/>' +
        '<stop offset="1" stop-color="' + opts.fg2 + '"/></linearGradient></defs>';
    }

    if (opts.frame) {
      svg += '<rect width="' + width + '" height="' + m.height + '" rx="' + m.radius +
        '" fill="' + opts.fg + '"/>' +
        '<rect x="' + m.border + '" y="' + m.border + '" width="' + m.qr + '" height="' + m.qr +
        '" rx="' + (m.radius * 0.55) + '" fill="' + opts.bg + '"/>';
    } else {
      svg += '<rect width="' + width + '" height="' + m.height + '" fill="' + opts.bg + '"/>';
    }

    var path = buildPath(code, opts);
    svg += '<g transform="translate(' + m.border + ' ' + m.border + ') scale(' + (m.qr / total) + ')">' +
      '<path fill="' + fill + '" fill-rule="evenodd" d="' + path.modules + '"/>' +
      '<path fill="' + (opts.eyeTint ? opts.eyeFg : fill) + '" fill-rule="evenodd" d="' + path.eyes + '"/></g>';

    if (logo) {
      var side = m.qr * (code.size / total) * opts.logoSize;
      var pad = side * 0.14;
      var centre = m.border + m.qr / 2;
      var natural = logoAspect();
      var ratio = Math.min(side / natural.w, side / natural.h);
      var w = natural.w * ratio, h = natural.h * ratio;
      svg += '<rect x="' + (centre - side / 2 - pad) + '" y="' + (centre - side / 2 - pad) +
        '" width="' + (side + pad * 2) + '" height="' + (side + pad * 2) +
        '" rx="' + (side * 0.18) + '" fill="' + opts.bg + '"/>' +
        '<image x="' + (centre - w / 2) + '" y="' + (centre - h / 2) +
        '" width="' + w + '" height="' + h + '" href="' + logo.src + '"/>';
    }

    if (opts.frame && opts.caption.trim()) {
      svg += '<text x="' + (width / 2) + '" y="' + (m.border + m.qr + m.caption / 2) +
        '" text-anchor="middle" dominant-baseline="central" fill="' + opts.bg +
        '" font-family="' + escapeXml(CAPTION_FONT) + '" font-weight="600" letter-spacing="0.08em"' +
        ' font-size="' + (m.caption * 0.4) + '">' + escapeXml(opts.caption.trim()) + '</text>';
    }

    return svg + '</svg>';
  }

  /* ---- State to screen ---- */

  function eccLevel() {
    return document.querySelector('input[name="ecc"]:checked').value;
  }

  // Live counter under the text box. Byte mode is measured in UTF-8 bytes since
  // that is what actually goes into the code.
  function updateTextMeta(level) {
    var text = $('in-text').value;
    var reading = QR.measure(text);
    var max = QR.maxLength(reading.mode, level);
    var unit = reading.mode === 'byte' ? 'bytes' : 'chars';
    var words = text.trim() ? text.trim().split(/\s+/).length : 0;

    $('text-words').textContent = words.toLocaleString() + (words === 1 ? ' word' : ' words');
    $('text-chars').textContent = reading.length.toLocaleString() + ' / ' +
      max.toLocaleString() + ' ' + unit;

    var counter = $('text-counter');
    counter.classList.toggle('is-over', reading.length > max);
    counter.classList.toggle('is-tight', reading.length <= max && reading.length > max * 0.9);

    var names = { byte: 'Byte mode', alnum: 'Alphanumeric mode', numeric: 'Numeric mode' };
    $('text-limits').textContent = names[reading.mode] + ', picked from what you typed. At level ' +
      level + ' a code holds ' + QR.maxLength('numeric', level).toLocaleString() + ' digits, ' +
      QR.maxLength('alnum', level).toLocaleString() + ' uppercase letters and digits, or ' +
      QR.maxLength('byte', level).toLocaleString() + ' bytes of anything else.';
  }

  function updateWarnings(opts) {
    var level = eccLevel();
    var against = opts.gradient
      ? Math.min(contrastRatio(opts.fg, opts.bg), contrastRatio(opts.fg2, opts.bg))
      : contrastRatio(opts.fg, opts.bg);
    var lighter = opts.gradient
      ? Math.min(luminance(opts.fg), luminance(opts.fg2)) > luminance(opts.bg)
      : luminance(opts.fg) > luminance(opts.bg);
    // Logo plus its padding ring, as a share of the code area.
    var covered = Math.pow(opts.logoSize * 1.28, 2);
    var message = '';

    if (against < 3) {
      message = 'Only ' + against.toFixed(1) + ':1 contrast against the background. Most cameras will not read this.';
    } else if (lighter) {
      message = 'This code is lighter than its background. Plenty of scanners refuse inverted codes.';
    } else if (logo && covered > RECOVERABLE[level] * 0.6) {
      // Threshold checked against real decodes: a 32% logo dies at M and Q, lives at H.
      message = 'This logo hides more of the code than level ' + level +
        ' can recover. Switch to level H or make the logo smaller.';
    }

    el.warning.hidden = !message;
    el.warningText.textContent = message;
  }

  function render() {
    var text = payload();
    var opts = options();
    var level = eccLevel();

    el.eccHint.textContent = ECC_NOTES[level];
    updateTextMeta(level);
    updateWarnings(opts);
    syncBatchUi();

    if (!text) {
      current = null;
      el.stage.classList.add('is-empty');
      el.error.hidden = true;
      el.verify.hidden = true;
      setReadout(null);
      setExportsEnabled(false);
      return;
    }

    var code;
    try {
      code = QR.encode(text, { level: level });
    } catch (err) {
      var reading = QR.measure(text);
      var max = QR.maxLength(reading.mode, level);
      current = null;
      el.stage.classList.add('is-empty');
      el.verify.hidden = true;
      el.error.hidden = false;
      el.errorText.textContent = 'This is ' + reading.length.toLocaleString() +
        (reading.mode === 'byte' ? ' bytes' : ' characters') + ' and level ' + level +
        ' tops out at ' + max.toLocaleString() + '. Cut ' +
        (reading.length - max).toLocaleString() +
        (level === 'L' ? ', or split it across two codes.' : ', or drop to a lower error correction level.');
      setReadout(null);
      setExportsEnabled(false);
      return;
    }

    current = code;
    el.error.hidden = true;
    el.stage.classList.remove('is-empty');
    setExportsEnabled(true);
    paint(ctx, code, opts, 1024);
    setReadout(code);
    checkItScans(text);
  }

  function setReadout(code) {
    if (!code) {
      el.version.textContent = el.grid.textContent = el.mode.textContent = el.capacity.textContent = '-';
      el.meter.style.width = '0%';
      return;
    }
    var used = Math.round((code.usedBits / code.capacityBits) * 100);
    el.version.textContent = String(code.version);
    el.grid.textContent = code.size + '×' + code.size;
    el.mode.textContent = { numeric: 'Numeric', alnum: 'Alnum', byte: 'Byte' }[code.mode];
    el.capacity.textContent = used + '%';
    el.meter.style.width = Math.max(2, used) + '%';
    el.meter.classList.toggle('is-tight', used > 90);
  }

  function setExportsEnabled(on) {
    ['dl-png', 'dl-svg', 'copy-png'].forEach(function (id) { $(id).disabled = !on; });
  }

  /* ---- Reading our own output back ---- */

  var checkToken = 0;

  function setVerify(state, text) {
    el.verify.className = 'verify is-' + state;
    el.verify.querySelector('use').setAttribute('href',
      state === 'ok' ? '#i-check' : state === 'bad' ? '#i-warning' : '#i-scan');
    el.verifyText.textContent = text;
  }

  function checkItScans(expected) {
    var token = ++checkToken;
    el.verify.hidden = false;
    setVerify('pending', 'Checking that it scans');

    readCode(el.canvas).then(function (foundText) {
      if (token !== checkToken) return;   // a newer render already started
      // Non-ASCII payloads come back through a charset guess, so only compare
      // the text when we know it is plain ASCII.
      var comparable = !/[^\x00-\x7F]/.test(expected);
      if (!foundText) {
        setVerify('bad', 'A decoder could not read this. Try level H, a smaller logo or more contrast.');
      } else if (!comparable || foundText === expected) {
        setVerify('ok', 'Scans back correctly');
      } else {
        setVerify('bad', 'It scans, but reads back as something else.');
      }
    }).catch(function () {
      if (token === checkToken) el.verify.hidden = true;
    });
  }

  function schedule() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      render();
    });
  }

  // Long payloads take a few milliseconds to encode, so keystrokes get a beat
  // to settle before we redraw.
  function scheduleTyped() {
    clearTimeout(debounce);
    debounce = setTimeout(schedule, 90);
  }

  /* ---- Exports ---- */

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    // Revoking straight away cancels the download in Safari.
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function exportCanvas(width) {
    var off = document.createElement('canvas');
    paint(off.getContext('2d'), current, options(), width);
    return off;
  }

  function canvasBytes(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) return reject(new Error('canvas produced nothing'));
        blob.arrayBuffer().then(function (buffer) { resolve(new Uint8Array(buffer)); }, reject);
      });
    });
  }

  // Two entries can slug to the same name, so keep a tally and suffix repeats.
  function uniqueName(taken, base) {
    var name = base || 'code';
    taken[name] = (taken[name] || 0) + 1;
    return (taken[name] > 1 ? name + '-' + taken[name] : name) + '.png';
  }

  async function downloadZip() {
    var lines = batchLines();
    if (!lines.length) return;

    var button = $('dl-zip');
    var label = button.querySelector('span');
    var original = label.textContent;
    var width = Number($('in-size').value);
    var opts = options();
    var level = eccLevel();
    var entries = [];
    var skipped = 0;
    var taken = {};

    button.disabled = true;
    try {
      for (var i = 0; i < lines.length; i++) {
        label.textContent = 'Building ' + (i + 1) + ' of ' + lines.length;
        var text = batchEntry(lines[i]);
        var code;
        try {
          code = QR.encode(text, { level: level });
        } catch (err) {
          skipped++;
          continue;
        }
        var off = document.createElement('canvas');
        paint(off.getContext('2d'), code, opts, width);
        entries.push({ name: uniqueName(taken, slug(text)), data: await canvasBytes(off) });
      }

      if (!entries.length) {
        toast('None of those would fit in a code at level ' + level);
        return;
      }
      download(Zip.build(entries), 'qr-codes.zip');
      toast(skipped
        ? entries.length + ' saved, ' + skipped + ' too long to encode at level ' + level
        : entries.length + ' codes saved');
    } finally {
      label.textContent = original;
      button.disabled = false;
    }
  }

  /* ---- Sharing the current settings as a link ---- */

  function toBase64Url(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(text) {
    var binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // Only the fields the active tab actually uses, otherwise a link drags along
  // every other tab's leftovers and gets enormous.
  var KIND_FIELDS = {
    link: ['in-url'],
    text: ['in-text'],
    wifi: ['in-ssid', 'in-wifipass', 'in-wifisec'],
    email: ['in-email', 'in-subject', 'in-body'],
    phone: ['in-phone', 'in-phonemode', 'in-smsbody'],
    vcard: ['in-vfirst', 'in-vlast', 'in-vphone', 'in-vemail', 'in-vorg', 'in-vurl'],
    batch: ['in-batch', 'in-batchmode']
  };

  var STYLE_FIELDS = ['in-fg', 'in-fg2', 'in-eyefg', 'in-bg', 'in-quiet', 'in-shape',
    'in-eye', 'in-caption', 'in-logosize', 'in-size'];

  function shareUrl() {
    var kind = document.querySelector('input[name="kind"]:checked').value;
    var data = { kind: kind, ecc: eccLevel() };

    KIND_FIELDS[kind].concat(STYLE_FIELDS).forEach(function (id) {
      if ($(id).value) data[id] = $(id).value;
    });
    CHECKS.forEach(function (id) {
      if ($(id).checked) data[id] = 1;
    });
    return location.origin + location.pathname + '#' + toBase64Url(JSON.stringify(data));
  }

  // A shared link carries settings and content, but not an uploaded logo.
  function applyHash() {
    var hash = location.hash.slice(1);
    if (!hash) return false;
    var data;
    try {
      data = JSON.parse(fromBase64Url(hash));
    } catch (err) {
      return false;
    }
    if (!data || typeof data !== 'object') return false;

    SAVED.forEach(function (id) {
      if (typeof data[id] === 'string') $(id).value = data[id];
    });
    CHECKS.forEach(function (id) { $(id).checked = !!data[id]; });
    ['kind', 'ecc'].forEach(function (group) {
      var chosen = data[group] &&
        document.querySelector('input[name="' + group + '"][value="' + data[group] + '"]');
      if (chosen) chosen.checked = true;
    });
    return true;
  }

  /* ---- Reading a code with the camera ---- */

  var scanStream = null;
  var scanTimer = 0;

  function openScanner() {
    var dialog = $('scanner');
    $('scan-result').hidden = true;
    $('scan-hint').textContent = 'Hold a QR code up to the camera.';
    dialog.showModal();

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }
      }).then(function (stream) {
        scanStream = stream;
        var video = $('scan-video');
        video.srcObject = stream;
        return video.play();
      }).then(pollScanner)
      .catch(function (err) {
        $('scan-hint').textContent = err && err.name === 'NotAllowedError'
          ? 'Camera access was refused. Allow it in settings, or scan an image file below.'
          : 'Could not start live camera. You can still scan an image file below.';
      });
    } else {
      $('scan-hint').textContent = 'Live camera is not available. Upload an image to scan.';
    }
  }

  function pollScanner() {
    if (!scanStream) return;
    var video = $('scan-video');
    if (video.readyState >= (video.HAVE_CURRENT_DATA || 2)) {
      readCode(video).then(function (text) {
        if (!scanStream) return;
        if (text) showScanResult(text);
        else scanTimer = setTimeout(pollScanner, 140);
      }).catch(function () {
        if (scanStream) scanTimer = setTimeout(pollScanner, 250);
      });
    } else {
      scanTimer = setTimeout(pollScanner, 140);
    }
  }

  function stopScanner() {
    clearTimeout(scanTimer);
    if (scanStream) {
      scanStream.getTracks().forEach(function (track) { track.stop(); });
      scanStream = null;
    }
    $('scan-video').srcObject = null;
  }

  function isWebUrl(text) {
    var trimmed = (text || '').trim();
    if (!trimmed) return null;
    if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return trimmed;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^\s]*)?$/i.test(trimmed)) return 'https://' + trimmed;
    return null;
  }

  function showScanResult(text) {
    stopScanner();
    $('scan-text').textContent = text;
    $('scan-result').hidden = false;
    $('scan-hint').textContent = 'Found one.';
    $('scan-use').dataset.value = text;
    $('scan-copy').dataset.value = text;

    var url = isWebUrl(text);
    var linkBtn = $('scan-open-link');
    var useBtn = $('scan-use');
    if (linkBtn) {
      if (url) {
        linkBtn.href = url;
        linkBtn.hidden = false;
        if (useBtn) useBtn.classList.remove('btn--primary');
      } else {
        linkBtn.hidden = true;
        if (useBtn) useBtn.classList.add('btn--primary');
      }
    }
  }

  function useScanResult(text) {
    var isLink = /^[a-z][a-z0-9+.-]*:/i.test(text);
    var kind = isLink && /^https?:/i.test(text) ? 'link' : 'text';
    document.querySelector('input[name="kind"][value="' + kind + '"]').checked = true;
    $(kind === 'link' ? 'in-url' : 'in-text').value = text;
    showPane(kind);
    $('scanner').close();
    schedule();
    save();
    toast('Loaded into the ' + (kind === 'link' ? 'Link' : 'Text') + ' tab');
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('is-visible');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      el.toast.classList.remove('is-visible');
    }, 2400);
  }

  function flashDone(button) {
    var span = button.querySelector('span');
    var label = span.textContent;
    var use = button.querySelector('use');
    span.textContent = 'Copied';
    use.setAttribute('href', '#i-check');
    button.classList.add('is-done');
    setTimeout(function () {
      span.textContent = label;
      use.setAttribute('href', '#i-copy');
      button.classList.remove('is-done');
    }, 1600);
  }

  /* ---- Logo loading ---- */

  function loadLogo(file) {
    if (!file || !/^image\//.test(file.type)) {
      toast('That file is not an image');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        logo = img;
        el.logoThumb.src = img.src;
        el.logoName.textContent = file.name;
        el.logoLoaded.hidden = false;
        el.dropzone.querySelector('.dropzone__label').hidden = true;
        el.logoSizeField.hidden = false;
        schedule();
      };
      img.onerror = function () {
        toast('Could not read that image');
      };
      img.src = reader.result;
    };
    reader.onerror = function () { toast('Could not open that file'); };
    reader.readAsDataURL(file);
  }

  function clearLogo() {
    logo = null;
    $('in-logo').value = '';
    el.logoLoaded.hidden = true;
    el.dropzone.querySelector('.dropzone__label').hidden = false;
    el.logoSizeField.hidden = true;
    schedule();
  }

  /* ---- Theme ---- */

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    var dark = theme === 'dark';
    el.themeToggle.querySelector('use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
    el.themeToggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#0c0c0d' : '#f6f6f4';
  }

  /* ---- Persistence ---- */

  var SAVED = ['in-url', 'in-text', 'in-ssid', 'in-wifipass', 'in-wifisec', 'in-email',
    'in-subject', 'in-body', 'in-phone', 'in-phonemode', 'in-smsbody', 'in-vfirst',
    'in-vlast', 'in-vphone', 'in-vemail', 'in-vorg', 'in-vurl', 'in-batch', 'in-batchmode',
    'in-fg', 'in-fg2', 'in-eyefg', 'in-bg', 'in-quiet', 'in-shape', 'in-eye',
    'in-caption', 'in-logosize', 'in-size'];

  var CHECKS = ['in-wifihidden', 'in-gradient', 'in-eyetint', 'in-frame'];

  function save() {
    var data = { theme: document.documentElement.dataset.theme };
    SAVED.forEach(function (id) { data[id] = $(id).value; });
    CHECKS.forEach(function (id) { data[id] = $(id).checked; });
    data.kind = document.querySelector('input[name="kind"]:checked').value;
    data.ecc = eccLevel();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch (err) {
      // Private browsing, quota, whatever. Losing settings is not worth a crash.
    }
  }

  function restore() {
    var data;
    try {
      data = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    } catch (err) {
      data = null;
    }
    if (!data) return null;

    SAVED.forEach(function (id) {
      if (typeof data[id] === 'string') $(id).value = data[id];
    });
    CHECKS.forEach(function (id) { $(id).checked = !!data[id]; });

    ['kind', 'ecc'].forEach(function (group) {
      var chosen = data[group] &&
        document.querySelector('input[name="' + group + '"][value="' + data[group] + '"]');
      if (chosen) chosen.checked = true;
    });
    return data.theme;
  }

  /* ---- Wiring ---- */

  function showPane(kind) {
    document.querySelectorAll('.pane').forEach(function (pane) {
      pane.hidden = pane.dataset.pane !== kind;
    });
  }

  function syncConditionalFields() {
    $('gradient-field').hidden = !$('in-gradient').checked;
    $('eyetint-field').hidden = !$('in-eyetint').checked;
    $('frame-field').hidden = !$('in-frame').checked;
    $('sms-body-field').hidden = $('in-phonemode').value !== 'sms';
  }

  // The batch tab swaps the single-code export for a ZIP of the whole list.
  function syncBatchUi() {
    var batching = document.querySelector('input[name="kind"]:checked').value === 'batch';
    var count = batching ? batchLines().length : 0;
    var button = $('dl-zip');

    button.hidden = !batching;
    button.disabled = count === 0;
    if (batching) {
      button.querySelector('span').textContent = count === 1
        ? 'Download 1 code as a ZIP'
        : 'Download ' + count + ' codes as a ZIP';
      $('batch-count').textContent = count === 1 ? '1 entry' : count.toLocaleString() + ' entries';
    }
  }

  function syncHex(colorId, hexId) {
    var color = $(colorId), hex = $(hexId);
    hex.value = color.value.toUpperCase();
    color.addEventListener('input', function () {
      hex.value = color.value.toUpperCase();
      markActiveSwatch();
      schedule();
      save();
    });
    hex.addEventListener('input', function () {
      var value = hex.value.trim();
      if (value[0] !== '#') value = '#' + value;
      if (isHex(value)) {
        color.value = value.toLowerCase();
        markActiveSwatch();
        schedule();
        save();
      }
    });
    hex.addEventListener('blur', function () {
      hex.value = color.value.toUpperCase();
    });
  }

  function buildSwatches() {
    PRESETS.forEach(function (pair) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch';
      button.style.background = 'linear-gradient(135deg, ' + pair[0] + ' 50%, ' + pair[1] + ' 50%)';
      button.setAttribute('aria-label', 'Use ' + pair[0] + ' on ' + pair[1]);
      button.addEventListener('click', function () {
        $('in-fg').value = pair[0];
        $('in-bg').value = pair[1];
        $('in-fg-hex').value = pair[0].toUpperCase();
        $('in-bg-hex').value = pair[1].toUpperCase();
        markActiveSwatch();
        schedule();
        save();
      });
      el.swatches.appendChild(button);
    });
  }

  function markActiveSwatch() {
    var fg = $('in-fg').value.toLowerCase(), bg = $('in-bg').value.toLowerCase();
    Array.prototype.forEach.call(el.swatches.children, function (button, i) {
      button.setAttribute('aria-pressed', PRESETS[i][0] === fg && PRESETS[i][1] === bg ? 'true' : 'false');
    });
  }

  function init() {
    // Nothing here is worth failing silently over.
    window.addEventListener('error', function (event) {
      toast('Something went wrong: ' + (event.message || 'unknown error'));
    });
    window.addEventListener('unhandledrejection', function () {
      toast('Something went wrong while handling that');
    });

    // A shared link wins over whatever was last used on this device.
    var savedTheme = restore();
    if (applyHash()) savedTheme = savedTheme || null;
    applyTheme(savedTheme ||
      (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

    buildSwatches();
    syncHex('in-fg', 'in-fg-hex');
    syncHex('in-fg2', 'in-fg2-hex');
    syncHex('in-eyefg', 'in-eyefg-hex');
    syncHex('in-bg', 'in-bg-hex');
    markActiveSwatch();
    showPane(document.querySelector('input[name="kind"]:checked').value);
    syncConditionalFields();
    $('out-quiet').value = $('in-quiet').value;
    $('out-logosize').value = $('in-logosize').value + '%';

    document.querySelectorAll('.panel, .preview__sticky > *').forEach(function (node, i) {
      node.style.setProperty('--i', i);
    });

    document.querySelectorAll('input[name="kind"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        showPane(radio.value);
        schedule();
        save();
      });
    });

    document.querySelectorAll('input[name="ecc"]').forEach(function (radio) {
      radio.addEventListener('change', function () { schedule(); save(); });
    });

    ['in-url', 'in-text', 'in-ssid', 'in-wifipass', 'in-email', 'in-subject', 'in-body',
      'in-phone', 'in-smsbody', 'in-vfirst', 'in-vlast', 'in-vphone', 'in-vemail',
      'in-vorg', 'in-vurl', 'in-batch', 'in-caption'].forEach(function (id) {
        $(id).addEventListener('input', function () { scheduleTyped(); save(); });
      });

    // The entry count and ZIP label should keep up with typing.
    $('in-batch').addEventListener('input', syncBatchUi);

    // The counter should not wait for the render debounce.
    $('in-text').addEventListener('input', function () { updateTextMeta(eccLevel()); });

    ['in-wifisec', 'in-shape', 'in-eye', 'in-wifihidden'].forEach(function (id) {
      $(id).addEventListener('change', function () { schedule(); save(); });
    });

    ['in-gradient', 'in-eyetint', 'in-frame', 'in-phonemode', 'in-batchmode'].forEach(function (id) {
      $(id).addEventListener('change', function () {
        syncConditionalFields();
        schedule();
        save();
      });
    });

    $('in-quiet').addEventListener('input', function () {
      $('out-quiet').value = $('in-quiet').value;
      schedule();
      save();
    });

    $('in-logosize').addEventListener('input', function () {
      $('out-logosize').value = $('in-logosize').value + '%';
      schedule();
      save();
    });

    $('in-size').addEventListener('change', save);

    el.themeToggle.addEventListener('click', function () {
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      save();
    });

    $('in-logo').addEventListener('change', function (event) {
      loadLogo(event.target.files[0]);
    });
    $('logo-clear').addEventListener('click', clearLogo);

    ['dragenter', 'dragover'].forEach(function (type) {
      el.dropzone.addEventListener(type, function (event) {
        event.preventDefault();
        el.dropzone.classList.add('is-over');
      });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      el.dropzone.addEventListener(type, function (event) {
        event.preventDefault();
        el.dropzone.classList.remove('is-over');
      });
    });
    el.dropzone.addEventListener('drop', function (event) {
      loadLogo(event.dataTransfer.files[0]);
    });

    $('dl-png').addEventListener('click', function () {
      if (!current) return;
      exportCanvas(Number($('in-size').value)).toBlob(function (blob) {
        download(blob, filenameStem() + '.png');
        toast('PNG saved');
      });
    });

    $('dl-svg').addEventListener('click', function () {
      if (!current) return;
      download(new Blob([buildSvg(current, options())], { type: 'image/svg+xml' }),
        filenameStem() + '.svg');
      toast('SVG saved');
    });

    $('copy-png').addEventListener('click', function () {
      if (!current) return;
      var button = this;
      exportCanvas(Number($('in-size').value)).toBlob(function (blob) {
        if (!navigator.clipboard || !window.ClipboardItem) {
          toast('This browser will not let a page write images to the clipboard');
          return;
        }
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          .then(function () { flashDone(button); })
          .catch(function () { toast('Clipboard blocked, use the PNG button instead'); });
      });
    });

    $('dl-zip').addEventListener('click', downloadZip);

    $('share-link').addEventListener('click', function () {
      var url = shareUrl();
      var note = logo ? 'Link copied. The logo is not part of it.' : 'Link copied';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { toast(note); },
          function () { window.prompt('Copy this link', url); });
      } else {
        window.prompt('Copy this link', url);
      }
    });

    // Scanner works on all devices via camera stream or image file upload.
    $('scan-open').hidden = false;
    $('scan-open').addEventListener('click', openScanner);
    $('scan-close').addEventListener('click', function () { $('scanner').close(); });
    $('scanner').addEventListener('close', stopScanner);
    $('scan-again').addEventListener('click', openScanner);
    $('scan-use').addEventListener('click', function () { useScanResult(this.dataset.value); });
    $('scan-copy').addEventListener('click', function () {
      navigator.clipboard.writeText(this.dataset.value).then(function () { toast('Text copied'); },
        function () { toast('Could not reach the clipboard'); });
    });

    var scanFile = $('scan-file');
    if (scanFile) {
      scanFile.addEventListener('change', function (event) {
        var file = event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var img = new Image();
          img.onload = function () {
            readCode(img).then(function (text) {
              if (text) {
                showScanResult(text);
              } else {
                toast('No QR code found in that image');
              }
            });
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
        scanFile.value = '';
      });
    }

    document.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === 's') {
        event.preventDefault();
        ($('dl-zip').hidden ? $('dl-png') : $('dl-zip')).click();
      }
    });

    // Handle for driving the page from the console or a bookmarklet.
    window.QRCreator = {
      payload: payload,
      svg: function () { return current ? buildSvg(current, options()) : null; },
      canvas: function (width) { return current ? exportCanvas(width || 1024) : null; }
    };

    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
