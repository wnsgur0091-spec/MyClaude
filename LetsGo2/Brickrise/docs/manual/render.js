/**
 * 조립 설명서 시안 렌더링: manual.html → sample/ 폴더에 PDF·PNG
 *   node render.js
 * 필요: playwright, qrcode (npm). 샘플 데이터를 읽어야 해서 LetsGo2/Brickrise 폴더를 로컬 HTTP로 띄워 연다.
 */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const QRCode = require("qrcode");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(__dirname, "sample");
// 예시 주소 (실제 서비스에서는 주문마다 추측할 수 없는 긴 무작위 토큰)
const QR_URL = "https://brickrize.vercel.app/m/sample-7Kq2xWp9LmZ4tR8v";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };

(async () => {
  fs.writeFileSync(path.join(__dirname, "qr-sample.svg"), await QRCode.toString(QR_URL, { type: "svg", margin: 0, errorCorrectionLevel: "M" }));
  fs.mkdirSync(OUT, { recursive: true });
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/docs/manual/manual.html`;
  const browser = await chromium.launch();
  const open = async (q, opts) => {
    const p = await browser.newPage(opts);
    await p.goto(`${base}?${q}`);
    await p.waitForSelector("body[data-ready='1']");
    return p;
  };

  // 인쇄용 PDF + 쪽 미리보기 PNG
  let p = await open("v=pdf", { viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1.5 });
  await p.pdf({ path: path.join(OUT, "manual_sample.pdf"), format: "A4", printBackground: true, preferCSSPageSize: true });
  const pages = await p.$$(".page");
  for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: path.join(OUT, `pdf_page_${i + 1}.png`) });
  console.log("pdf", pages.length, "pages");

  // QR 안내지
  p = await open("v=card", { viewport: { width: 500, height: 640 }, deviceScaleFactor: 2 });
  await (await p.$(".card")).screenshot({ path: path.join(OUT, "qr_card.png") });

  // 휴대폰 설명서: 1층, 4층, 4층 검정만
  for (const [q, name] of [["layer=0", "mobile_layer1"], ["layer=3", "mobile_layer4"], ["layer=3&hl=16", "mobile_layer4_black"]]) {
    p = await open(`v=mobile&${q}`, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await (await p.$(".m")).screenshot({ path: path.join(OUT, `${name}.png`) });
  }
  await browser.close();
  server.close();
  console.log("saved to", OUT);
})().catch((e) => { console.error(e); process.exit(1); });
