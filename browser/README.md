# విహారి · Vihari

A desktop browser on Chromium 156 (through Electron 45), with tracker blocking, separate spaces, and Vidya and Jarvis built in.

## Run it

Needs Node 22 or newer.

```sh
cd browser
npm install
npm start
```

`npm run dist` builds an installer for the computer you run it on. The Mac build is not signed with an Apple
developer certificate, so on first launch allow it in System Settings ▸ Privacy & Security.

## What it does

| Area | Features |
|---|---|
| Privacy | Ad and tracker filter lists (EasyList, EasyPrivacy, uBlock), third-party cookie blocking, HTTPS upgrades, tracking-parameter removal, Global Privacy Control, WebRTC address protection, pop-up blocking, per-site switch, private windows. Public sites cannot reach your home network, Vidya or Jarvis |
| Tabs | Side or top tabs, pins, split view, automatic sleep to save memory, restore after restart |
| Spaces | Separate cookies and sign-ins per space, for example a personal and a work account on the same site |
| Tools | Command palette (Ctrl/⌘ K), reader, read aloud, picture in picture, screenshots, PDF, address-bar arithmetic and `!yt` style shortcuts, bookmark import |
| Assistants | Summaries, Telugu explanations, questions across up to six tabs, voice, pages saved to Vidya's library, and an agent that asks before it acts |
| Language | English or Telugu interface (some descriptions in Settings are English only) |

## Connect Vidya

Start `python chat.py BUNDLE` in the Vidya folder. Vihari finds it at `http://127.0.0.1:8766`.
Voice needs `--speech-model` and **Look at page** needs `--vision-model`. If you use `--api-key`, enter it in Settings.
Answer quality, summaries and agent skill all depend on the weights you load. The small pilot model is not
enough for them. Settings ▸ Other model accepts any OpenAI-compatible server, such as Ollama.

## Connect Jarvis

Start `./bridge.py` in the Jarvis folder, then paste the token from `./bridge.py --url` into Settings.
Jarvis can act on your whole computer, so page text goes to him only when you tick **Include this page** or press a page button.

## Let Vidya and Jarvis use the browser

Turn on Settings ▸ Agent access. They can then read open tabs and history. Opening, clicking and typing
wait for your approval in the browser. Password, card and code fields are always refused.

* **Jarvis:** `cp integrations/jarvis/browser.py ~/path/to/jarvis/agent/tools/`, add
  `"Bash(python3 tools/browser.py:*)"` to `agent/.claude/settings.json`, and mention the tool in `agent/CLAUDE.md`.
* **Vidya:** add to the MCP servers file you pass to `assistant.py`:
  `{"servers": {"browser": {"command": "node", "args": ["/full/path/browser/integrations/mcp.js"]}}}`
* **Claude Code:** `claude mcp add vihari -- node /full/path/browser/integrations/mcp.js`

## Limits compared with Brave or Chrome

* It uses Chromium's engine but is not a fork of Chromium's source, so the engine itself is unmodified.
* No Google Safe Browsing warnings, password manager, passkey sync, device sync, Tor windows or fingerprint randomising.
* No Widevine, so Netflix, Prime Video and similar sites will not play protected video. Google may refuse sign-in.
* No Chrome Web Store. Unpacked extensions load, but many work only partly.
* **No automatic updates.** Chromium security fixes arrive only when you raise the `electron` version in
  `package.json` and reinstall. Do this often if you browse with it daily.

## Tests

```sh
npm test                # address, privacy and arithmetic rules
npm run test:e2e        # drives the real browser; needs Playwright (Linux without a display: xvfb-run -a)
```
