const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { before, after, test } = require("node:test");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = path.join(__dirname, "..");
const fixture = path.join(__dirname, "fixture.html");
const script = path.join(root, "vk_chat_exporter.js");
let browser;
let server;
let origin;

before(async () => {
    server = http.createServer(async (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(await fs.readFile(fixture));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.BROWSER_EXECUTABLE_PATH || undefined;
    browser = await chromium.launch({ executablePath, headless: true,
        args: ["--disable-background-networking", "--disable-sync", "--no-proxy-server"] });
});

after(async () => {
    await browser?.close();
    server?.closeAllConnections();
    await new Promise((resolve) => server ? server.close(resolve) : resolve());
});

async function open(query) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 770 }, acceptDownloads: true });
    const external = [];
    await context.route("**/*", (request) => {
        if (request.request().url().startsWith(origin + "/")) return request.continue();
        external.push(request.request().url());
        return request.abort();
    });
    const page = await context.newPage();
    const faults = [];
    page.on("pageerror", (error) => faults.push(error.message));
    await page.goto(origin + "/im?" + query);
    assert.ok(await page.locator(".fixture-row").count(), faults.join("\n"));
    await page.addScriptTag({ path: script });
    return { context, page, external, faults };
}

function panel(page) {
    return page.locator("[data-vk-exporter-version]");
}

function status(page) {
    return panel(page).locator("[role=status]");
}

function waitForTheme(page, theme) {
    return page.locator(`[data-vk-exporter-version][data-theme="${theme}"]`).waitFor();
}

test("the theme button switches modes and remembers a manual choice", async () => {
    const { context, page, faults } = await open("sel=903");
    try {
        const host = panel(page);
        const toggle = host.getByRole("button", { name: "Тёмная тема" });
        await page.emulateMedia({ colorScheme: "dark" });
        await waitForTheme(page, "dark");
        assert.equal(await toggle.getAttribute("aria-pressed"), "true");
        await toggle.click();
        assert.equal(await host.getAttribute("data-theme"), "light");
        assert.equal(await toggle.getAttribute("aria-pressed"), "false");
        await page.reload();
        await page.addScriptTag({ path: script });
        assert.equal(await host.getAttribute("data-theme"), "light");
        await toggle.click();
        assert.equal(await host.getAttribute("data-theme"), "dark");
        await page.emulateMedia({ colorScheme: "light" });
        assert.equal(await host.getAttribute("data-theme"), "dark");
        assert.deepEqual(faults, []);
    } finally { await context.close(); }
});

async function begin(page, selector) {
    const point = await page.locator(selector).evaluateAll((eligible) => {
        const viewport = document.querySelector(".viewport").getBoundingClientRect();
        return eligible.map((el) => el.getBoundingClientRect()).find((rect) =>
            rect.width && rect.top >= viewport.top + 4 && rect.bottom <= viewport.bottom - 4)?.toJSON();
    });
    assert.ok(point, "The fixture must have a visible message");
    await panel(page).locator("[data-delay]").fill("150");
    await panel(page).getByRole("button", { name: "Выбрать сообщение", exact: true }).click();
    await page.mouse.click(point.x + Math.min(point.width / 2, 20), point.y + point.height / 2);
}

async function exportFile(page, format) {
    const [download] = await Promise.all([
        page.waitForEvent("download"),
        panel(page).getByRole("button", { name: "Экспорт " + format, exact: true }).click(),
    ]);
    assert.match(download.suggestedFilename(), new RegExp("\\." + format.toLowerCase() + "$"));
    return fs.readFile(await download.path(), "utf8");
}

test("click binds a conversation, visits virtual windows twice, and exports unique safe data", { timeout: 85000 }, async () => {
    const { context, page, external, faults } = await open("sel=911");
    try {
        const view = panel(page).getByRole("region", { name: "Экспорт переписки ВКонтакте" });
        const width = (await view.boundingBox()).width;
        assert.ok(width >= 480);
        await begin(page, ".MessageText");
        await panel(page).getByText("Тестовый диалог", { exact: true }).waitFor();
        await panel(page).getByRole("button", { name: "Пауза" }).click();
        await status(page).getByText("Пауза.", { exact: true }).waitFor();
        assert.equal(await view.getAttribute("data-state"), "paused");
        assert.equal(await view.locator(".symbol").textContent(), "↓");
        await panel(page).getByRole("button", { name: "Продолжить" }).click();
        await status(page).getByText(/Оба прохода закончены/).waitFor({ timeout: 73000 });
        assert.equal(await view.getAttribute("data-state"), "finished");
        assert.equal(await view.locator(".symbol").textContent(), "✓");
        const feedbackColors = async () => view.evaluate((element) => {
            const buttons = [...element.querySelectorAll(".export-button")];
            return [...buttons.map((button) => getComputedStyle(button).backgroundColor),
                getComputedStyle(element.querySelector(".feedback")).backgroundColor];
        });
        await page.emulateMedia({ colorScheme: "light" });
        await waitForTheme(page, "light");
        assert.deepEqual(await feedbackColors(), ["rgb(23, 101, 61)", "rgb(23, 101, 61)", "rgb(237, 248, 241)"]);
        await page.emulateMedia({ colorScheme: "dark" });
        await waitForTheme(page, "dark");
        assert.deepEqual(await feedbackColors(), ["rgb(107, 213, 151)", "rgb(107, 213, 151)", "rgb(24, 50, 42)"]);
        const data = JSON.parse(await exportFile(page, "JSON"));
        assert.deepEqual(data.messages.map((item) => Number(item.id)), Array.from({ length: 56 }, (_, i) => i + 1));
        assert.equal(data.dialog.name, "Тестовый диалог");
        assert.equal(data.coverage.complete, null);
        assert.equal(data.coverage.earliestObservedDate, "2022-03-16");
        assert.ok(data.coverage.maximumMountedMessages < 56);
        assert.ok(data.counts.duplicatesObserved > 0);
        assert.equal(data.messages[10].edited, true);
        assert.equal(data.messages[11].deleted, true);
        assert.equal(data.messages[17].attachments[0].label, "Синтетическое вложение");
        assert.deepEqual(data.messages[21].replies, ["Предыдущая реплика"]);
        assert.equal(data.messages[0].author, "Альфа");
        const readable = await exportFile(page, "HTML");
        assert.ok(readable.includes("&lt;script&gt;не исполняется&lt;/script&gt;"));
        assert.ok(!readable.includes("<script>"));
        assert.deepEqual(await page.evaluate(() => ({ clicks: window.fixture.clicks, loads: window.fixture.loads })),
            { clicks: 0, loads: 2 });
        assert.deepEqual(external, []);
        assert.deepEqual(faults, []);
    } finally { await context.close(); }
});

test("a generic DOM can be picked with a header fallback, saved, restored, and cleared", { timeout: 35000 }, async () => {
    const { context, page, faults } = await open("peer=902&generic=1");
    try {
        await begin(page, ".fixture-row p");
        await panel(page).getByText(/Щёлкните по названию диалога/).waitFor();
        const title = await page.locator(".caption").boundingBox();
        await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
        await panel(page).getByText("Тестовый чат без шапки", { exact: true }).waitFor();
        await page.waitForFunction(() => Number(document.querySelector("[data-vk-exporter-version]")
            .shadowRoot.querySelector('[data-stat="rows"]').textContent) >= 5);
        await panel(page).getByRole("button", { name: "Остановить" }).click();
        await status(page).getByText("Сбор остановлен.", { exact: true }).waitFor();
        assert.equal(await panel(page).locator("section[aria-label]").getAttribute("data-state"), "stopped");
        let data = JSON.parse(await exportFile(page, "JSON"));
        assert.equal(data.counts.withoutId, data.counts.uniqueMessages);
        assert.ok(data.messages.every((item) => item.text.startsWith("Сообщение") || item.text.startsWith("<script>")));
        await panel(page).getByRole("button", { name: "Закрыть" }).click();
        await panel(page).waitFor({ state: "detached" });
        await page.reload();
        await page.addScriptTag({ path: script });
        await begin(page, ".fixture-row p");
        await panel(page).getByText(/Щёлкните по названию диалога/).waitFor();
        await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
        await panel(page).getByText(/Из IndexedDB восстановлено/).waitFor();
        await panel(page).getByRole("button", { name: "Остановить" }).click();
        await status(page).getByText("Сбор остановлен.", { exact: true }).waitFor();
        const restored = JSON.parse(await exportFile(page, "JSON"));
        assert.ok(restored.counts.uniqueMessages >= data.counts.uniqueMessages);
        page.once("dialog", (dialog) => dialog.accept());
        await panel(page).getByRole("button", { name: "Очистить" }).click();
        await status(page).getByText("Собранные данные очищены.", { exact: true }).waitFor();
        assert.equal(await panel(page).locator('[data-stat="rows"]').innerText(), "0");
        assert.deepEqual(faults, []);
    } finally { await context.close(); }
});
