# WebPageCopier

A Chrome extension that takes a screenshot of the whole page, including the part below the fold, and copies it to the clipboard.

## Usage

Click the extension icon, or press **Alt+Shift+S**. The page scrolls to the end frame by frame, then scrolls back. When the screenshot is ready, a green notice appears and the badge shows ✓. Paste the screenshot anywhere with Ctrl+V.

If the page does not allow writing to the clipboard, the screenshot opens in a new tab with **Copy** and **Download PNG** buttons.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder.

To change the shortcut, open `chrome://extensions/shortcuts`.

## Limits

- Chrome allows two captures a second, so a long page takes a few seconds.
- Fixed and sticky elements, such as headers and chat buttons, appear only in the first frame, so they are not repeated down the page.
- Endless pages are cut at 30,000 CSS pixels. Very large screenshots are scaled down to fit the canvas limit of 32,000 pixels a side.
- Pages that scroll inside an inner block instead of the window (some web apps) are captured only as the visible screen.
- Chrome does not let extensions capture `chrome://` pages or the Chrome Web Store.

## License

MIT. See [LICENSE](LICENSE).
