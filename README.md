# Negative Loupe

Live site: [https://peterkuo.github.io/neg-loupe/](https://peterkuo.github.io/neg-loupe/) · Directory: [TaiOne Web Apps](https://peterkuo.github.io/webApps/)

A local, offline darkroom viewer for phones, tablets, and desktops. Aim your rear camera at a C-41 color negative or black-and-white film strip placed on a white screen or lightbox—or import a local photo—to strip the orange film base mask and invert tones into a natural positive image in real time. A built-in 35mm C-41 sample and B&W sample open immediately so you can try inversion without a physical negative.

## Key features

- **C-41 orange mask removal:** detects unexposed film base automatically and applies a fast 256-entry lookup table inversion pipeline in optical transmission space.
- **Film base eyedropper:** tap **Sample** and touch any unexposed border edge to calibrate a specific film stock.
- **B&W & raw compare modes:** switch between **Color**, **B&W**, and **Raw** to inspect the original negative side by side in place.
- **Fine adjustments:** exposure, contrast, warmth, tint, mask removal strength, 90° rotation, and horizontal flip.
- **Freeze & local export:** freeze a frame to examine details and adjust settings before saving a PNG locally.
- **Built-in 35mm samples:** procedurally generated color negative (with C-41 orange mask and sprocket holes) and silver B&W sample for instant offline testing.

## Privacy and limitations

- **Zero uploads:** all camera decoding, pixel inversion, base sampling, and PNG export run locally inside your browser. No images or settings ever leave your device.
- **Camera requirement:** live rear-camera capture requires **HTTPS** or `localhost` and user camera permission. Built-in samples and local photo import work everywhere, including `file://` offline HTML copies.
- **Page views:** on the official site only, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page views under `/neg-loupe/` with a fixed title and random cache buster. Parameters, images, local previews, and downloaded files are excluded.

## Updates and offline use

Browser tabs check for a new release when opened or reloaded. Installed home-screen apps keep a separate copy and update only when you tap **? → Check for updates and install**.

Save a fixed offline copy anytime via `Ctrl+S`, `⌘S`, or **? → Download offline HTML**. The downloaded file never updates itself even online.

- **iPhone / iPad:** open in Safari, tap Share → Add to Home Screen → Add.
- **Android:** open in Chrome, tap ⋮ → Install or Add to Home screen.

Supports 18 languages (Automatic uses the browser’s primary language or falls back to English). Only the language choice and tone preferences are stored locally with safe fallbacks.

## Version history

Open **? → Version history** while online to inspect or download earlier fixed releases with isolated storage.

## Development

Use Node.js 22.15+ or 24+ and Git from the project root.

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
