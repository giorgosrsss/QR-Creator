# QR Creator

> 🚀 **Live Demo**: [https://giorgosrsss.github.io/qr-creator/](https://giorgosrsss.github.io/qr-creator/)

A fast, private, and fully customizable QR code generator and scanner that runs entirely in your browser. Point it at any link, create Wi-Fi access cards, vCards, emails, phone links, or batch-generate codes in bulk.

**No build step. Zero dependencies. No server. 100% offline-capable.**

---

## ✨ Features

- 🔒 **100% Private & Client-Side**: Everything runs in your browser. Nothing you type or generate ever touches a server.
- 📱 **Multi-Format Content**:
  - **Links & URLs**: Automatic `https://` protocol handling.
  - **Plain Text**: Live word count, character counter, and capacity limits.
  - **Wi-Fi Networks**: WPA/WPA2, WEP, or Open networks with hidden SSID support.
  - **vCard Contacts**: Name, phone, email, company, and website.
  - **Email**: Pre-filled recipient, subject, and body (`mailto:`).
  - **Phone & SMS**: Instant dialer or pre-filled SMS messages.
  - **Batch Generation**: Generate dozens or hundreds of QR codes from a list and export them as a single ZIP archive.
- 🎨 **Deep Visual Customization**:
  - **Module Shapes**: Square, rounded, or circular dots.
  - **Corner Eyes**: Square, rounded, or circular eye styling.
  - **Color Palette & Presets**: Custom foreground/background colors, curated dark-on-light presets, 2-color linear gradients, and independent eye tinting.
  - **Custom Logo Overlays**: Upload PNG, JPG, SVG, or WebP logos with adjustable scaling.
  - **Framed Captions**: Add a clean border with custom text captions (e.g., `"SCAN ME"`) for posters, flyers, and stickers.
  - **Quiet Zone Control**: Adjustable margin (0–10 modules).
- 🛡️ **Real-Time Verification & Smart Safeguards**:
  - **Self-Testing Decoder**: Every rendered code is decoded in the background to verify it scans correctly before you download it.
  - **Contrast & Inversion Alerts**: Flags low-contrast or inverted color combinations that trip up mobile camera sensors.
  - **Logo Occlusion Safety Check**: Warns if your logo covers more data modules than the selected Error Correction Level (L/M/Q/H) can recover.
- 📤 **High-Res Exports & Sharing**:
  - Export crisp PNG images at **256px**, **512px**, **1024px**, and **2048px**.
  - Export infinite-resolution scalable **SVG**.
  - One-click **Copy to Clipboard**.
  - Bulk **ZIP export** for batch mode.
  - **Shareable URL states**: Save and share designs via base64 URL hash.
- 📷 **Built-in Scanner**:
  - Scan live via webcam/camera with a real-time viewfinder.
  - Scan directly from uploaded image files.
  - Copy decoded text, open links, or immediately import decoded data into the editor.
- 🌙 **Dark & Light Modes**: Seamless theme switching adhering to system preferences.
- ⌨️ **Keyboard Shortcuts**: Press <kbd>Cmd</kbd> + <kbd>S</kbd> / <kbd>Ctrl</kbd> + <kbd>S</kbd> to save immediately.

---

## 🚀 Quick Start

Because QR Creator uses standard vanilla web technologies with no build step, you can run it immediately without `npm install` or bundlers.

### Option 1: Static Local Server (Recommended)

```bash
# Python 3
python3 -m http.server 4173

# Node.js (npx)
npx serve .

# PHP
php -S localhost:4173
```

Then open `http://localhost:4173` in your browser.

### Option 2: Open Directly

Simply double-click `index.html` or open it directly in any modern browser (`file:///path/to/index.html`).

---

## 🌐 Deploying to the Web

### GitHub Pages
1. Push this repository to GitHub.
2. Navigate to **Settings** → **Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**.
4. Choose `main` (or `master`) branch and set folder to `/ (root)`.
5. Click **Save**. Your site is live!

### Vercel / Netlify / Cloudflare Pages
Since there is no build command or output directory configuration needed:
- **Build Command**: *(leave blank)*
- **Output Directory**: `.` *(root)*

---

## 📂 Project Architecture

```
qr-creator/
├── index.html            # Semantic markup, SVG icon sprites, and accessible UI layout
├── assets/
│   ├── css/
│   │   └── app.css       # Design tokens, responsive grid, dark/light theme variables
│   └── js/
│       ├── qrcode.js     # Standalone ISO/IEC 18004 QR code matrix encoder
│       ├── decoder.js    # Offline pure-JS QR decoder for scanning & verification
│       ├── zip.js        # Lightweight client-side ZIP builder for batch downloads
│       └── app.js        # State management, UI rendering, canvas drawing & exports
└── README.md
```

---

## 💻 Developer API & Console Access

### Standalone Encoder (`qrcode.js`)
`qrcode.js` is a zero-dependency implementation of ISO/IEC 18004 supporting numeric, alphanumeric, and byte modes (Versions 1–40, Levels L/M/Q/H, Reed-Solomon error correction, and 8-mask penalty evaluation).

```javascript
// Encode text
const qr = QR.encode("https://github.com", { level: "M" });
// Returns: { version, mode, mask, size, modules, ... }

// Measure optimal mode and byte length
const info = QR.measure("Hello world");

// Query maximum capacity for a mode and level
const maxChars = QR.maxLength("byte", "M"); // 2331
```

### Global UI Handle (`window.QRCreator`)
You can programmatically drive or test the web interface from the browser developer console:

```javascript
// Get current payload data
window.QRCreator.payload();

// Get the current QR code rendered as an SVG string
window.QRCreator.svg();

// Export current QR canvas at custom pixel resolution (e.g. 2048px)
const canvas = window.QRCreator.canvas(2048);
```

---

## 🎯 Verification & Correctness

- **ISO/IEC 18004 Matrix Verification**: Verified module-by-module against reference test suites across all 40 versions, all 4 error correction levels, and all encoding modes.
- **Round-Trip Decodability**: Rendered outputs are systematically decoded using `zxing-cpp` and standard mobile decoders to ensure 100% round-trip fidelity.
- **Edge Cases**: Handles byte payloads, UTF-8 strings, quiet-zone tolerances, and logo occlusion thresholds with mathematical safety bounds.

---

## ⌨️ Shortcuts & Interaction

| Key Combination | Action |
| :--- | :--- |
| <kbd>Cmd</kbd> + <kbd>S</kbd> / <kbd>Ctrl</kbd> + <kbd>S</kbd> | Save current code as PNG (or ZIP in Batch mode) |
| <kbd>Esc</kbd> | Close camera scanner dialog |

---

## 📄 License & Attribution

- **Icons**: [Tabler Icons](https://tabler.io/icons) (MIT License)
- **Codebase**: MIT License. Feel free to use, modify, and distribute as you wish.
