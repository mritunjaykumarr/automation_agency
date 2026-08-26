const { chromium } = require('playwright');
const path = require('path');

async function test() {
  console.log('Launching browser for DuckDuckGo test...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const query = 'site:.co.uk "Toy Store" contact';
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  console.log(`Navigating to DDG HTML: ${url}`);
  
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(3000);

  // Take screenshot
  const screenshotPath = path.join(__dirname, 'ddg_search_test.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`Screenshot saved to: ${screenshotPath}`);

  const title = await page.title();
  const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 1000));
  console.log(`Page Title: ${title}`);
  console.log(`Page Text: \n${bodyText}`);

  await browser.close();
}

test().catch(err => {
  console.error('Error running test:', err);
});
