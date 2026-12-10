# Media Snap & Edit Pro

A lightweight, high-precision browser extension for Chrome and Opera that captures native-resolution frames from HTML5 videos, video posters, and web images, paired with a built-in lossless image editor.

### 1. Instant Frame Capture on Any Video
Hover over the top-right corner of any HTML5 video (such as YouTube) to reveal the floating capture button (`VID`) and grab the exact frame cleanly without player controls.

<img width="1920" height="1040" alt="Screenshot 2026-12-11 000127" src="https://github.com/user-attachments/assets/87e67e6b-12d0-4c0b-b24d-d1a91c7987ac" />

### 2. Built-in Lossless Image Editor
The captured frame opens immediately at its native resolution (`1280 × 720 px`) inside an isolated, distraction-free editor ready for annotations, blurring, cropping, or instant saving.

<img width="1293" height="819" alt="Screenshot 2026-12-11 000218" src="https://github.com/user-attachments/assets/166bbdf5-f6eb-49f6-b6ca-d6f55e4e8e5d" />

## ✨ Key Features

* **Instant Native Capture:** Grab exact frames from any playing HTML5 video (`VID`), idle video thumbnails (`POSTER`), or full-resolution images (`IMG`) with a single hover click or keyboard shortcut (`Alt + X`).
* **Smart Max-Resolution Extraction:** Automatically detects and upgrades image URLs to their highest available resolution (`srcset`, `data-full-src`, original Twitter/Google image endpoints).
* **Built-in Lossless Editor:**
  * **Annotation Tools:** Freehand pen, arrows, boxes, circles, and customizable text (supports both LTR and RTL languages).
  * **Smart Privacy Blur:** Blur sensitive areas by selection or blur the entire image with adjustable pixel intensity.
  * **Advanced Selection & Cut:** Rectangular, circular, freehand lasso, and **Magnetic Edge-Snap** selection with adjustable edge feathering.
  * **Filters:** Thermal vision, High Contrast, B&W, Sepia, and Invert.
* **Privacy-First & Isolated:** Runs 100% locally in your browser. The editor UI is isolated inside a closed Shadow DOM so it never interferes with webpage styles.

## 🚀 How to Install

### Option 1: Using the Pre-packaged `.crx` or `.zip` (Recommended)
1. Go to the [Releases](../../releases) page and download the latest `Media-Snap-Edit-Pro.crx` (or `.zip`) file.
2. Open your browser and navigate to `chrome://extensions` (for Chrome) or `opera://extensions` (for Opera).
3. Enable **Developer mode** in the top-right corner.
4. Drag and drop the `.crx` file directly onto the extensions page (or extract the `.zip` file and click **Load unpacked**).

### Option 2: From Source Code
1. Clone or download this repository.
2. Open `chrome://extensions` or `opera://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the project folder.

## ⌨️ Usage & Shortcuts
* **Hover & Click:** Move your mouse over any image or the top-right corner of a video to reveal the capture button.
* **Keyboard Shortcut:** Press `Alt + X` while hovering over any media element to capture it instantly.
* **Context Menu:** Right-click on any image, video, or link and select **Capture & Edit High-Res Media (Media Snap Pro)**.

## 📄 License
This project is open-source and available under the [MIT License](LICENSE).
