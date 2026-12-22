// Completed actions on the risk assessment (22 December 2026).
// "Now in place" on Actions arising stamps the note with the day it was done.
// The assessment, the Word file and the PDF say "Completed dd/mm/yyyy", the
// Actions tab keeps a Completed list with an Undo, the swap button in the note
// editor clears the stamp, and the Compass file carries it as "done".
//
// Headless Chrome against the offline app from file://, in the user's order:
// open with no data, insert a snippet, mark one done, reload, export, undo.
//
//   node tests/completed-actions.test.js [path to the app html]
//
// Needs puppeteer-core and jszip: set OPRAMS_TEST_MODULES to a node_modules
// folder that has both, and CHROME_PATH if Chrome is not in the usual place.
// Screenshots and the saved PDFs are left in the run folder to look at.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const MODS = process.env.OPRAMS_TEST_MODULES || "";
const need = m => require(MODS ? path.join(MODS, m) : m);
const puppeteer = need("puppeteer-core");
const JSZip = need("jszip");

const FILE = process.argv[2] || path.join(__dirname, "..", "index.html");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const run = fs.mkdtempSync(path.join(os.tmpdir(), "oprams-completed-"));
const DL = path.join(run, "dl"); fs.mkdirSync(DL);
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail || "" }); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, userDataDir: path.join(run, "profile"),
    args: ["--no-first-run", "--no-default-browser-check"]
  });
  const errors = [];
  try {
    const bcdp = await browser.target().createCDPSession();
    await bcdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL });
    const page = await browser.newPage();
    page.on("pageerror", e => errors.push("pageerror: " + e.message));
    page.on("console", m => {
      if(m.type() !== "error") return;
      const at = (m.location() && m.location().url) || "";
      if(/\/icons\/[^/]+$/.test(at) && /ERR_FILE_NOT_FOUND/.test(m.text())) return;
      errors.push("console: " + m.text());
    });
    page.on("dialog", d => d.dismiss());
    await page.setViewport({ width: 1366, height: 768 });
    const load = async () => {
      await page.goto(pathToFileURL(FILE).href, { waitUntil: "load", timeout: 90000 });
      await page.waitForFunction(() => window.docx && (window.jspdf || window.jsPDF) && window.html2canvas, { timeout: 60000 });
    };
    const tab = name => page.evaluate(n => activateTab(n), name);
    const shot = name => page.screenshot({ path: path.join(run, name + ".png") });
    const state = () => page.evaluate(() => {
      const t = e => e.textContent.replace(/\s+/g, " ").trim();
      return {
        todo: _raAllTodo().map(i => i.text),
        listed: [...document.querySelectorAll("#actionsBody .arising-list:not(.is-done) li")].length,
        done: [...document.querySelectorAll("#actionsBody .arising-list.is-done li")].map(t),
        undo: document.querySelectorAll("#actionsBody .arising-undo").length,
        tags: [...document.querySelectorAll("#raForms [data-arr] .arr-list li")].filter(l => l.querySelector(".arr-done")).map(t),
        stamps: [...document.querySelectorAll("#raForms .row-note[data-done]")].map(n => n.getAttribute("data-done")),
        badge: document.querySelector("#actionsCount").textContent.trim()
      };
    });
    const d = new Date(), p2 = n => String(n).padStart(2, "0");
    const iso = d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
    const uk = p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear();
    const TAG = "Completed " + uk;

    // ── first use, no data ──
    await load();
    let s = await state();
    check("no data: no Completed list and no tags", !s.done.length && !s.tags.length && !s.undo);

    // ── a snippet with at least two outstanding notes ──
    await page.evaluate(() => {
      const i = SNIPPETS_RA.findIndex(x => (x.rows || []).reduce((n, r) => n + (r.notes || []).filter(k => k.status === "todo").length, 0) >= 2);
      const pg = document.querySelector("#raForms .form-page"), sel = pg.querySelector(".ra-snip-select");
      sel.value = String(i); sel.dispatchEvent(new Event("change", { bubbles: true }));
      pg.querySelector(".snip-insert-ra").click();
    });
    const s0 = await state();
    check("snippet: at least two outstanding, none completed", s0.todo.length >= 2 && !s0.done.length, JSON.stringify(s0.todo));
    const first = s0.todo[0], n0 = s0.todo.length;
    // A completed note is shown without its "To be confirmed by <client>:" opening.
    const OPENING = /^To be confirmed by [^:]+:\s*/i;
    const plain = t => { const x = t.replace(OPENING, ""); return x.charAt(0).toUpperCase() + x.slice(1); };
    const shown = plain(first);
    check("snippet: the note to complete has the opening", OPENING.test(first), first);

    // ── Now in place, by mouse ──
    await tab("actions");
    await page.click("#actionsBody .arising-done");
    s = await state();
    check("done: one fewer outstanding, count follows", s.todo.length === n0 - 1 && s.listed === n0 - 1 && s.badge === String(n0 - 1), JSON.stringify(s));
    check("done: note stamped with today, yyyy-mm-dd", s.stamps.length === 1 && s.stamps[0] === iso, s.stamps.join());
    check("done: Completed list has it, dated, with Undo", s.done.length === 1 && s.undo === 1 && s.done[0].includes(shown) && !/to be confirmed/i.test(s.done[0]) && s.done[0].includes(TAG), s.done.join());
    check("done: assessment shows it as completed", s.tags.length === 1 && s.tags[0].includes(shown) && !/to be confirmed/i.test(s.tags[0]) && s.tags[0].includes(TAG), s.tags.join());
    await shot("actions-one-done");
    await tab("ra");
    await page.$eval("#raForms [data-arr] .arr-done", e => e.scrollIntoView({ block: "center" }));
    check("done: tag is visible on the Risk Assessment tab", await page.$eval("#raForms [data-arr] .arr-done", e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }));
    await shot("assessment-one-done");

    // ── reload ──
    await sleep(600);
    await load();
    s = await state();
    check("reload: still completed in both places", s.done.length === 1 && s.tags.length === 1 && s.tags[0].includes(TAG) && s.todo.length === n0 - 1, JSON.stringify(s));

    // ── Compass file ──
    const notes = await page.evaluate(() => raCompassFile().hazards.flatMap(h => h.notes));
    const withDone = notes.filter(n => "done" in n);
    check("Compass: only the completed note carries done", withDone.length === 1 && withDone[0].done === iso && withDone[0].text === first && withDone[0].status === "have", JSON.stringify(withDone));

    // ── Word ──
    const b64 = await page.evaluate(async () => {
      let got = null; const real = window._wSave;
      window._wSave = (blob, name) => { got = { blob, name }; };
      try { await window.exportWord(); } finally { window._wSave = real; }
      if(!got) return null;
      const buf = new Uint8Array(await got.blob.arrayBuffer()); let bin = "";
      for(let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(bin);
    });
    check("Word: export built", !!b64);
    if(b64){
      fs.writeFileSync(path.join(run, "export.docx"), Buffer.from(b64, "base64"));
      const zip = await JSZip.loadAsync(Buffer.from(b64, "base64"));
      const text = (await zip.file("word/document.xml").async("string")).replace(/<[^>]+>/g, "");
      check("Word: says " + TAG + " once", text.split(TAG).length === 2, "found " + (text.split(TAG).length - 1));
      check("Word: completed note has lost its opening", text.includes(shown.replace(/&/g, "&amp;")) && !/to be confirmed by/i.test(text));
    }

    // ── PDF: what html2canvas is given ──
    await page.evaluate(() => {
      window.__tags = []; const real = window.html2canvas;
      window.html2canvas = function(node){
        if(node && node.querySelectorAll) node.querySelectorAll(".arr-done").forEach(e => window.__tags.push(e.textContent.trim()));
        return real.apply(this, arguments);
      };
    });
    await page.evaluate(() => window.exportPDF());
    const tags = await page.evaluate(() => window.__tags);
    check("PDF: the completed tag is captured", tags.includes(TAG), tags.join());
    await tab("actions");
    await page.evaluate(() => raActionsSheet());
    for(let i = 0; i < 40 && fs.readdirSync(DL).filter(f => /\.pdf$/i.test(f)).length < 2; i++) await sleep(250);
    const pdfs = fs.readdirSync(DL).filter(f => /\.pdf$/i.test(f));
    check("PDF and Actions sheet both saved", pdfs.length >= 2 && pdfs.every(f => fs.readFileSync(path.join(DL, f)).subarray(0, 5).toString() === "%PDF-"), pdfs.join(", "));

    // ── Undo ──
    await page.click("#actionsBody .arising-undo");
    s = await state();
    check("undo: back as outstanding, stamp and tag gone", s.todo.length === n0 && s.todo.includes(first) && !s.done.length && !s.tags.length && !s.stamps.length, JSON.stringify(s));
    await sleep(600);
    await load();
    s = await state();
    check("undo: holds after a reload", s.todo.length === n0 && !s.done.length && !s.stamps.length, JSON.stringify(s));

    // ── everything done: the empty panel still lists what was completed ──
    await tab("actions");
    for(let i = 0; i < n0; i++) await page.click("#actionsBody .arising-done");
    s = await state();
    check("all done: nothing outstanding, all in Completed, no count", !s.todo.length && s.done.length === n0 && s.badge === "", JSON.stringify(s));
    check("all done: Send to Compass still offered", !!(await page.$("#actionsBody .arising-compass")));

    // ── the second of the list undoes the right one ──
    const second = await page.$$eval("#actionsBody .is-done li .arising-text", e => e[1].textContent);
    await (await page.$$("#actionsBody .arising-undo"))[1].click();
    s = await state();
    check("undo picks the right note", s.todo.length === 1 && second.includes(plain(s.todo[0])), second + " / " + s.todo.join());

    // ── swap in the note editor clears the stamp, and swapping back leaves it plain ──
    await tab("ra");
    const flipped = await page.evaluate(() => {
      const n = document.querySelector("#raForms .row-note[data-done]"), tr = n.closest("tr"), text = n.textContent.trim();
      toggleNoteEditor(tr);
      const press = () => [...tr.nextElementSibling.querySelectorAll(".ne-item")].find(i => i.textContent.includes(text)).querySelector(".ne-flip").click();
      const now = () => { const m = [...tr.querySelectorAll(".row-note")].find(x => x.textContent.trim() === text); return m.getAttribute("data-status") + ":" + m.getAttribute("data-done"); };
      press(); const a = now(); press(); return [a, now()];
    });
    check("swap: clears the stamp both ways", flipped.join() === "todo:null,have:null", flipped.join());
    check("no page errors", errors.length === 0, errors.join(" || ").slice(0, 300));
  } catch(e){
    check("test ran to the end", false, e.stack || String(e));
  } finally {
    await browser.close();
  }
  results.forEach(r => console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : "\n       -> " + r.detail)));
  const bad = results.filter(r => !r.ok).length;
  console.log(bad ? bad + " of " + results.length + " failed" : "all " + results.length + " passed");
  console.log("run folder:", run);
  process.exitCode = bad ? 1 : 0;
})();
