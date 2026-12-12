export const SANDBOX_SCREENSHOT_PATH = "/home/tenki/giftscout-proof.png";
export const SANDBOX_QUERIES_PATH = "/home/tenki/giftscout-queries.json";
export const SANDBOX_SCRIPT_PATH = "/home/tenki/giftscout-search.mjs";
export const SANDBOX_RUNNER_PATH = "/home/tenki/giftscout-run.sh";
export const SANDBOX_RESULTS_PATH = "/home/tenki/giftscout-results.json";

export const SANDBOX_SEARCH_SCRIPT = [
  'import { readFileSync, writeFileSync } from "node:fs";',
  'import { chromium } from "playwright-core";',
  "",
  `const input = JSON.parse(readFileSync("${SANDBOX_QUERIES_PATH}", "utf8"));`,
  'const queries = Array.isArray(input.queries) ? input.queries.slice(0, 5) : [];',
  'const shopSearch = typeof input.shopSearch === "string" ? input.shopSearch : "";',
  `const screenshotPath = "${SANDBOX_SCREENSHOT_PATH}";`,
  "const opened = [];",
  "const listings = [];",
  "const deadline = Date.now() + 25000;",
  "",
  "const browser = await chromium.launch({",
  "  headless: true,",
  "  executablePath: process.env.CHROME_PATH,",
  '  args: ["--no-sandbox", "--disable-dev-shm-usage"]',
  "});",
  "try {",
  "  const page = await browser.newPage();",
  "  let shot = false;",
  "  for (const query of queries) {",
  "    if (Date.now() > deadline) break;",
  "    const pageUrl = shopSearch + encodeURIComponent(String(query));",
  "    opened.push(pageUrl);",
  "    try {",
  '      await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 8000 });',
  "      if (!shot) {",
  "        await page.screenshot({ path: screenshotPath });",
  "        shot = true;",
  "      }",
  "      const found = await page.evaluate(() => {",
  "        const priceRe = /£\\s?(\\d{1,4}(?:,\\d{3})*(?:\\.\\d{2})?)/;",
  '        const links = Array.from(document.querySelectorAll("a[href]"));',
  "        for (const link of links) {",
  '          const href = link.href || "";',
  '          if (!href.startsWith("https://")) continue;',
  '          if (href.includes("/search")) continue;',
  '          const parentText = link.parentElement ? link.parentElement.innerText : "";',
          '          const text = (link.innerText || "") + " " + parentText;',
  "          const match = text.match(priceRe);",
  "          if (!match) continue;",
  '          const pounds = Number(match[1].replace(/,/g, ""));',
  "          if (!Number.isFinite(pounds)) continue;",
  '          return { url: href.split("?")[0], priceMinor: Math.round(pounds * 100), currency: "gbp" };',
  "        }",
  "        return null;",
  "      });",
  "      if (found && found.url) {",
  "        listings.push({ query, url: found.url, priceMinor: found.priceMinor, currency: found.currency });",
  "      }",
  "    } catch {",
  "      continue;",
  "    }",
  "  }",
  "} finally {",
  "  await browser.close();",
  "}",
  "const payload = { screenshotPath, opened, listings };",
  `writeFileSync("${SANDBOX_RESULTS_PATH}", JSON.stringify(payload));`,
  "console.log(JSON.stringify(payload));"
].join("\n");

export const SANDBOX_RUNNER = `set -u
cd /home/tenki
if ! command -v node >/dev/null 2>&1; then
  echo '{"opened":[],"listings":[],"screenshotPath":"${SANDBOX_SCREENSHOT_PATH}","error":"no-node"}'
  exit 2
fi
if [ ! -d /home/tenki/node_modules/playwright-core ]; then
  npm init -y >/dev/null 2>&1 || true
  npm install --no-audit --no-fund playwright-core
fi
CHROME=""
for bin in google-chrome google-chrome-stable chromium chromium-browser; do
  if command -v "$bin" >/dev/null 2>&1; then
    CHROME=$(command -v "$bin")
    break
  fi
done
if [ -z "$CHROME" ]; then
  echo '{"opened":[],"listings":[],"screenshotPath":"${SANDBOX_SCREENSHOT_PATH}","error":"no-chrome"}'
  exit 3
fi
export CHROME_PATH="$CHROME"
node ${SANDBOX_SCRIPT_PATH}
status=$?
if [ ! -f ${SANDBOX_SCREENSHOT_PATH} ]; then
  FIRST=$(node --input-type=module -e 'import { readFileSync } from "node:fs"; const input = JSON.parse(readFileSync("${SANDBOX_QUERIES_PATH}", "utf8")); const query = input.queries && input.queries[0] ? input.queries[0] : ""; process.stdout.write(String(input.shopSearch || "") + encodeURIComponent(query));')
  "$CHROME" --headless --no-sandbox --disable-gpu --window-size=1280,800 --screenshot=${SANDBOX_SCREENSHOT_PATH} "$FIRST" >/dev/null 2>&1 || true
fi
exit $status
`;
