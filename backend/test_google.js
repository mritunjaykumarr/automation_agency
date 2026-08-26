const { chromium } = require('playwright');
const path = require('path');

async function test() {
  console.log('Launching browser with headless: false...');
  const browser = await chromium.launch({ 
    headless: false,
    args: ['--disable-blink-features=AutomationControlled']
  });
  
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 }
  });

  // Remove webdriver flag
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined,
    });
  });

  const page = await context.newPage();
  
  console.log('Navigating to Google homepage...');
  await page.goto('https://www.google.com', { waitUntil: 'load', timeout: 30000 });
  
  // Accept cookies if prompt appears
  try {
    const acceptBtn = await page.waitForSelector('button:has-text("Accept all"), button:has-text("I agree"), button:has-text("Agree")', { timeout: 5000 });
    if (acceptBtn) {
      console.log('Accepting Google cookie consent...');
      await acceptBtn.click();
      await page.waitForTimeout(1000);
    }
  } catch (err) {
    console.log('No cookie consent prompt found.');
  }

  const query = 'Toy Store in UK';
  console.log(`Typing query: "${query}"`);
  
  const searchInput = await page.waitForSelector('textarea[name="q"], input[name="q"]', { timeout: 10000 });
  await searchInput.click();
  await searchInput.fill(query);
  await page.waitForTimeout(500);
  await searchInput.press('Enter');

  console.log('Waiting for search results...');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(3000);

  // Take screenshot
  const screenshotPath = path.join(__dirname, 'google_search_test.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });
  console.log(`Screenshot saved to: ${screenshotPath}`);
  
  const title = await page.title();
  console.log(`Page Title: ${title}`);
  
  const resultsCount = await page.evaluate(() => {
    return document.querySelectorAll('h3').length;
  });
  console.log(`Number of H3 results found: ${resultsCount}`);

  await browser.close();
}

test().catch(err => {
  console.error('Error running test:', err);
});
