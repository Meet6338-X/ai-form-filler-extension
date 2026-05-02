# AI Form Filler Extension

AI Form Filler Extension is a Chrome extension that scans forms, generates answers with Groq, and fills fields without auto-submitting the page.

## Marketing Kit

![AI Form Filler marketing overview](./assets/marketing/marketing-kit-overview.png)

![AI Form Filler marketing showcase](./assets/marketing/marketing-kit-showcase.png)

## Features

- Google Forms support with priority handling for common field types
- Generic website form filling for text inputs, textareas, selects, radios, and checkboxes
- Answer preview before filling
- Groq-powered answer generation using your own API key
- No automatic form submission

## Installation

1. Download or clone this repository.
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this project folder.

## Setup

1. Open the extension popup.
2. Paste your Groq API key.
3. Add your resume, profile, or custom context.
4. Open a form page and click **Scan Form**.
5. Click **Generate** to create answers.
6. Review the preview and click **Fill Form Now**.

## Project Structure

- `manifest.json` - extension manifest
- `popup.html`, `popup.css`, `popup.js` - popup UI and logic
- `content.js` - form scanning and filling runtime
- `content-dom.js` - DOM input helpers
- `field-descriptors.js` - field descriptor utilities
- `generation-planner.js` - request batching and token budgeting
- `generation-response-parser.js` - safe response parsing
- `extension-bridge.js` - tab messaging fallback bridge
- `tests/` - automated regression tests

## Development

Run the test suite with:

```powershell
node --test tests\content-dom.test.js tests\extension-bridge.test.js tests\field-descriptors.test.js tests\generation-planner.test.js tests\generation-response-parser.test.js
```

## Permissions

The extension requests:

- `activeTab`
- `scripting`
- `storage`
- `tabs`
- host access for form scanning and filling

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.
