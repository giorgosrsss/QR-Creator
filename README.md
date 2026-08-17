# QR Creator

A client-side QR code generator and scanner that runs entirely in the browser. Point it at any link, create Wi-Fi access cards, vCards, emails, phone numbers, or batch-generate codes in bulk.

No build step, no dependencies, no server. Nothing you type or scan leaves your machine.

Live demo: [https://qr-creator-seven-alpha.vercel.app/](https://qr-creator-seven-alpha.vercel.app/)

---

## Features

- **Content Types**
  - Links and URLs (auto-prefixes `https://` when omitted)
  - Plain text with live word and character counting
  - Wi-Fi credentials (WPA/WPA2, WEP, Open, and hidden networks)
  - vCard contact cards (name, phone, email, organization, website)
  - Pre-filled email messages (`mailto:`)
  - Phone numbers (`tel:`) and SMS messages (`SMSTO:`)
  - Batch generation from multi-line input exported as a ZIP archive of PNGs

- **Styling and Customization**
  - Module shapes: square, rounded, or circular dots
  - Corner eyes: square, rounded, or circular
  - Custom foreground and background colors with hex input
  - Curated high-contrast presets
  - Two-color linear gradients
  - Dedicated corner eye tinting
  - Custom logo overlays (PNG, JPG, SVG, WebP) with size control
  - Framed captioned stickers/posters (e.g. "SCAN ME")
  - Adjustable quiet zone margin (0 to 10 modules)

- **Verification and Safety Checks**
  - Built-in offline decoder verifies every rendered code in real time before export
  - Warnings for low contrast and inverted color schemes
  - Logo occlusion threshold warnings calibrated against error correction limits
  - Error correction levels: L (~7%), M (~15%), Q (~25%), H (~30%)

- **Export Formats**
  - PNG at 256px, 512px, 1024px, and 2048px
  - Vector SVG
  - Direct copy to clipboard as an image
  - Batch ZIP export
  - URL hash sharing (encodes state in URL fragment for sharing)

- **Built-in Scanner**
  - Live camera scanning with viewfinder reticle
  - Image file upload scanner
  - Actions to open links, copy raw text, or load scanned payload into editor

- **Themes & Shortcuts**
  - Light and dark themes
  - `Cmd+S` / `Ctrl+S` to instantly download the code (or ZIP in batch mode)
  - `Esc` to dismiss scanner dialog

---

## Running Locally

Because QR Creator is pure vanilla HTML, CSS, and JavaScript with no build pipeline, you can run it with any static web server:

```bash
# Python 3
python3 -m http.server 4173

# Node.js
npx serve .

# PHP
php -S localhost:4173
```

Then open `http://localhost:4173`. Opening `index.html` directly off disk also works (`file:///path/to/index.html`).

---

## Deployment

### GitHub Pages
1. In the repository settings, go to **Pages**.
2. Set **Source** to **Deploy from a branch**.
3. Select `main` branch and `/ (root)` folder.
4. Save. The site will be published at `https://<username>.github.io/<repo>/`.

### Vercel / Netlify / Cloudflare Pages
No build command or output directory configuration is needed. Deploy the root directory directly.

---

## Project Structure

```
qr-creator/
├── index.html            # Markup and inline SVG icons
├── assets/
│   ├── css/
│   │   └── app.css       # Tokens, layout, components, light/dark themes
│   └── js/
│       ├── qrcode.js     # ISO/IEC 18004 QR encoder implementation
│       ├── decoder.js    # Offline QR decoder for verification and scanning
│       ├── zip.js        # Minimal client-side ZIP builder for batch downloads
│       └── app.js        # Application controller and UI logic
└── README.md
```

---

## Developer API

### Standalone Encoder (`qrcode.js`)
`qrcode.js` is a standalone implementation of ISO/IEC 18004 supporting numeric, alphanumeric, and byte modes across versions 1 to 40, all four error correction levels, Reed-Solomon coding, and mask evaluation.

```javascript
// Generate QR matrix
const qr = QR.encode("https://github.com", { level: "M" });
// Returns: { version, mode, mask, size, modules, ... }

// Measure optimal encoding mode and byte length
const info = QR.measure("Hello world");

// Query character capacity for a given mode and error correction level
const maxChars = QR.maxLength("byte", "M"); // 2331
```

### Global UI Object (`window.QRCreator`)
The page exposes a global handle for console manipulation:

```javascript
// Get active payload string
window.QRCreator.payload();

// Get the current code as an SVG string
window.QRCreator.svg();

// Render and export the canvas at a given pixel width
const canvas = window.QRCreator.canvas(2048);
```

---

## Correctness & Validation

The encoder implementation was validated against ISO/IEC 18004 reference matrices across all 40 versions, every error correction level, and all three encoding modes. Generated outputs were rendered and tested with `zxing-cpp` to ensure 100% round-trip decoding accuracy and strict adherence to specification limits.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Cmd + S` / `Ctrl + S` | Download PNG (or ZIP in Batch mode) |
| `Esc` | Close scanner dialog |

---

## License & Credits

- Icons: [Tabler Icons](https://tabler.io/icons) (MIT License)
- Code: MIT License
