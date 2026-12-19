import { JSDOM } from "jsdom";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";
import { readFileSync } from "node:fs";

const html = readFileSync("dist/index.html", "utf8");
const errors = [];
const dom = new JSDOM(html, {
  url: "https://appassets.androidplatform.net/assets/index.html",
  runScripts: "outside-only",
  pretendToBeVisual: true,
});
const { window } = dom;
window.indexedDB = indexedDB;
window.IDBKeyRange = IDBKeyRange;
window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
window.HTMLElement.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
window.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
const origError = window.console.error.bind(window.console);
window.console.error = (...a) => { errors.push(a.map(String).join(" ").slice(0, 300)); origError(...a); };

const code = readFileSync("dist/main.js", "utf8");
try {
  window.eval(code);
} catch (e) {
  errors.push("eval: " + (e && e.stack ? e.stack.split("\n")[0] : String(e)));
}
await new Promise((r) => setTimeout(r, 4000));
const text = window.document.body.innerText || window.document.body.textContent || "";
console.log("TEXT_SAMPLE:", text.replace(/\s+/g, " ").slice(0, 600));
console.log("HAS_KANAME:", /Kaname/.test(text));
console.log("ERRORS:", JSON.stringify(errors.slice(0, 8), null, 1));
process.exit(/Kaname/.test(text) ? 0 : 1);
