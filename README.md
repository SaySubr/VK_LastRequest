> Someone asked me for money for a pack of cigarettes.
>
> Instead, I decided to invest in software development.

# 💬 VK Chat Exporter

A JavaScript tool for exporting an open VK conversation to **JSON** or **HTML**. It runs in Chromium-based browsers such as Opera GX and works from a single [script](vk_chat_exporter.js).

I built it to collect long conversations from VK's virtualized message feed. As you scroll, the page can remove older rows from the DOM. The exporter keeps the messages it has already seen and checks the feed in both directions.

---

## ✨ Key Features

- 🎯 **One-click selection** — Pick the text of a message in an open chat. The exporter starts once it recognizes the feed and conversation header.
- ↕️ **Two-pass collection** — Scroll toward older messages first, then back toward the newest ones. The exporter waits for lazy loading at both edges.
- 🧹 **Deduplication** — Merge repeat observations by message ID when available. A fallback key uses the visible text, timestamp, and other metadata.
- 💾 **Local checkpoints** — Recover collected messages from IndexedDB after reloading the same conversation.
- ⏯️ **Collection controls** — Pause, resume, stop, adjust the scroll delay, or export the messages collected so far.
- 📄 **Two export formats** — Use JSON for analysis or open the HTML export as a readable transcript.
- 🎨 **Light and dark themes** — Use the theme button next to the close button to switch appearances. The panel follows your system theme until you choose one, then remembers your choice in the browser. The status panel and export buttons turn green after both passes finish.

---

## 🖼️ Screenshots

| Collecting messages | Both passes finished |
|---|---|
| ![Light theme while collecting messages](screenshots/collecting-light.png) | ![Dark theme with green completion status and export buttons](screenshots/completed-dark.png) |

Both screenshots use the synthetic conversation from the test suite.

---

## 🚀 Quick Start

1. Open the conversation you want to export in VK.
2. Open **DevTools → Console** with **Ctrl+Shift+J**, then run the contents of [vk_chat_exporter.js](vk_chat_exporter.js). For repeat use, save it in **Sources → Snippets**.
3. Click **Выбрать сообщение** (Select a message), then click the text of a message. If the panel asks for the feed or header, click the requested element.
4. Choose **Экспорт JSON** (Export JSON) or **Экспорт HTML** (Export HTML). A green check marks the end of both scroll passes.

Use **Esc** to cancel element selection. When picking the feed, **↑** selects the parent element and **↓** returns to the element under the pointer. The panel also supports a manual DOM profile.

If you reload the page, run the script again in the same conversation and select a message. The exporter restores its checkpoint from IndexedDB and starts the next pass from the current scroll position.

Click the **moon** to switch to dark mode or the **sun** to switch back to light mode. You can switch themes while a collection is running.

---

## 📦 Export Data

Each message can include its ID, author, timestamp, text, attachment types and labels, replies, quotes, and visible edit or deletion markers. Fields remain empty or `null` when the page does not expose them. An attachment entry describes the visible attachment. The HTML export escapes message text and renders as a local document.

The JSON `coverage` object records the earliest and latest observed dates, the outcome at each edge, and jumps between consecutive groups of collected messages. `coverage.complete` stays `null` because the visible DOM cannot establish server-side completeness. Identical short messages may collapse when IDs and distinguishing metadata are unavailable.

The script reads the DOM of the open conversation and saves the export locally. Keep exports with private messages outside the repository.

---

## 🗃️ Project Structure

```text
vk_chat_exporter.js    Browser script and export panel
screenshots/           Demo screenshots from the synthetic chat
test/fixture.html      Virtualized chat with delayed loading
test/exporter.test.cjs Playwright integration tests
package.json           Development and test commands
```

---

## 🧠 Lessons Learned

- **A scroll boundary is only a signal.** The feed can take time to load more messages after reaching an edge. Revisiting the edge and watching for new rows gives the page time to respond.
- **Deduplication depends on the data available.** Message IDs distinguish identical messages. Text-based fallback keys depend on the fields the page exposes.
- **Collection and storage are separate concerns.** A scan can continue while IndexedDB writes a checkpoint. Exports come from the messages already collected in memory.

---

## 🧰 Tech Stack and Tests

- **JavaScript, HTML, and CSS** for the browser script and panel
- **MutationObserver** for detecting updates to the message feed
- **IndexedDB** for local checkpoints
- **Node.js 20+ and Playwright** for development and browser tests

```sh
npm install
npx playwright install chromium
npm run check
npm test
```

Set `BROWSER_EXECUTABLE_PATH` to test with an installed Chromium-based browser. The tests cover message selection, delayed loading, deduplication, pause and resume, checkpoint recovery, export formats, the completion highlight, and theme switching and persistence.

---

Made with ❤️ SaySubr
