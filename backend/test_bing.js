const { chromium } = require('playwright');
const path = require('path');

async function test() {
  console.log('Launching browser for Bing test...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const query = 'site:.co.uk "Toy Store" contact';
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  console.log(`Navigating to Bing: ${url}`);
  
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(3000);

  // Take screenshot
  const screenshotPath = path.join(__dirname, 'bing_search_test.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`Screenshot saved to: ${screenshotPath}`);

  const title = await page.title();
  console.log(`Page Title: ${title}`);

  // Extract organic links (Bing search results typically have .b_algo class on list items, links are h2 a)
  const links = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('li.b_algo h2 a, .b_algo h2 a'));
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
