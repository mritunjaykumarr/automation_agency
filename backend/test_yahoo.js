const { chromium } = require('playwright');
const path = require('path');

async function test() {
  console.log('Launching browser for Yahoo test...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const query = 'site:.co.uk "Toy Store" contact';
  const url = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
  console.log(`Navigating to Yahoo: ${url}`);
  
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(3000);

  // Take screenshot
  const screenshotPath = path.join(__dirname, 'yahoo_search_test.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`Screenshot saved to: ${screenshotPath}`);

  const title = await page.title();
  console.log(`Page Title: ${title}`);

  // Extract organic links (Yahoo typically has h3.title a selector for results)
  const links = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('h3.title a, .compTitle a'));
    return anchors.map(a => a.href).filter(Boolean);
  });

  console.log(`Discovered ${links.length} links:`);
  links.forEach((link, idx) => {
    console.log(`[${idx + 1}] ${link}`);
  });

  await browser.close();
}

test().catch(err => {
  console.error('Error running test:', err);
});
