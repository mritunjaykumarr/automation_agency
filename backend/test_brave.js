const { chromium } = require('playwright');
const path = require('path');

async function test() {
  console.log('Launching browser for Brave Search test...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const query = 'site:.co.uk "Toy Store" contact';
  const url = `https://search.brave.com/search?q=${encodeURIComponent(query)}`;
  console.log(`Navigating to Brave: ${url}`);
  
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(3000);

  // Take screenshot
  const screenshotPath = path.join(__dirname, 'brave_search_test.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`Screenshot saved to: ${screenshotPath}`);

  const title = await page.title();
  console.log(`Page Title: ${title}`);

  // Extract organic links (Brave Search uses .result or a.title selectors)
  const links = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a.title, .result a'));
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
