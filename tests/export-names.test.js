// Names of the exported files (22 December 2026).
// A risk assessment saves as RA_<task name> <reference>_<assessment date>, for
// both the PDF and the Word file. Method statement and COSHH names are as before.
//
// Headless Chrome against the offline app from file://, real downloads.
//
//   node tests/export-names.test.js [path to the app html]
//
// Needs puppeteer-core: set OPRAMS_TEST_MODULES to a node_modules folder that
// has it, and CHROME_PATH if Chrome is not in the usual place.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const MODS = process.env.OPRAMS_TEST_MODULES || "";
const puppeteer = require(MODS ? path.join(MODS, "puppeteer-core") : "puppeteer-core");
const FILE = process.argv[2] || path.join(__dirname, "..", "index.html");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const run = fs.mkdtempSync(path.join(os.tmpdir(), "oprams-names-"));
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
    page.on("pageerror", e => errors.push(e.message));
    await page.setViewport({ width: 1366, height: 768 });
    const load = async () => {
      await page.goto(pathToFileURL(FILE).href, { waitUntil: "load", timeout: 90000 });
      await page.waitForFunction(() => window.docx && (window.jspdf || window.jsPDF) && window.html2canvas, { timeout: 60000 });
    };
    const type = async (key, text) => {
      await page.$eval('[data-key="' + key + '"]', e => { e.focus(); document.execCommand("selectAll"); });
      await page.keyboard.type(text);
    };
    const setDate = v => page.$eval("#tab-ra .lh-date-input", (e, x) => { e.value = x; e.dispatchEvent(new Event("change", { bubbles: true })); }, v);
    const nameOf = id => page.evaluate(i => exportFileName(i, "pdf"), id);
    // Run an export and return the file that lands in the download folder.
    const saved = async fn => {
      const before = new Set(fs.readdirSync(DL));
      await page.evaluate(f => window[f](), fn);
      for(let i = 0; i < 80; i++){
        const f = fs.readdirSync(DL).find(x => !before.has(x) && /\.(pdf|docx)$/i.test(x));
        if(f) return f;
        await sleep(250);
      }
      return "";
    };

    await load();
    await page.evaluate(() => activateTab("ra"));
    check("nothing filled in: still a sensible name", await nameOf("tab-ra") === "RA_No reference.pdf", await nameOf("tab-ra"));

    await type("ra.meta.task", "Concrete pour");
    await type("ra.meta.reference", "RA-12");
    check("no date yet: date left out, not guessed", await nameOf("tab-ra") === "RA_Concrete pour RA-12.pdf", await nameOf("tab-ra"));
    await setDate("2026-11-05");
    await sleep(600);
    await load();   // name must come from what was saved
    await page.evaluate(() => activateTab("ra"));

    const pdf = await saved("exportPDF");
    check("PDF lands as RA_name ref_date", pdf === "RA_Concrete pour RA-12_05-11-2026.pdf", pdf);
    check("PDF is a PDF", pdf && fs.readFileSync(path.join(DL, pdf)).subarray(0, 5).toString() === "%PDF-");
    const word = await saved("exportWord");
    check("Word lands as RA_name ref_date", word === "RA_Concrete pour RA-12_05-11-2026.docx", word);
    check("Word is a zip", word && fs.readFileSync(path.join(DL, word)).subarray(0, 2).toString() === "PK");

    await type("ra.meta.task", 'Lift / move: "plant" & kit?');
    await type("ra.meta.reference", "AHS/RA\\07");
    check("characters Windows refuses are taken out", await nameOf("tab-ra") === "RA_Lift move plant & kit AHS RA 07_05-11-2026.pdf", await nameOf("tab-ra"));
    const odd = await saved("exportWord");
    check("and that file saves under that name", odd === "RA_Lift move plant & kit AHS RA 07_05-11-2026.docx", odd);

    await type("ra.meta.task", "Installing temporary works ".repeat(8).trim());
    const long = await nameOf("tab-ra");
    check("long task is cut at a word, reference and date kept", long.length < 140 && / AHS RA 07_05-11-2026\.pdf$/.test(long) && /(Installing|temporary|works) AHS/.test(long), long);

    const today = new Date().toISOString().slice(0, 10);
    check("method statement name as before", await nameOf("tab-ms") === "AHS-MS-" + today + ".pdf", await nameOf("tab-ms"));
    check("COSHH name as before", await nameOf("tab-coshh") === "AHS-COSHH-" + today + ".pdf", await nameOf("tab-coshh"));
    check("no page errors", !errors.length, errors.join(" || ").slice(0, 400));
  } catch(e){
    check("ran to the end", false, e.stack);
  } finally {
    await browser.close();
  }
  results.forEach(r => console.log((r.ok ? "PASS  " : "FAIL  ") + r.name + (r.ok || !r.detail ? "" : "  ->  " + r.detail)));
  const bad = results.filter(r => !r.ok).length;
  console.log("\n" + (results.length - bad) + " passed, " + bad + " failed\n" + run);
  process.exit(bad ? 1 : 0);
})();
