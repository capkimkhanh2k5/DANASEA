import { Browser, sleep } from '../../.agents/skills/taste-skill/scripts/lib/cdp.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const BASE_URL = 'http://localhost:3000';
const DEMO_USER = {
  email: 'customer_1@danasea.test',
  password: 'Danasea@2026'
};

const results = {
  routesTested: [],
  visualIssues: [],
  brokenImages: [],
  overflows: [],
  networkErrors: [],
  consoleErrors: [],
  buttonFlows: [],
  urlFlows: []
};

async function runSuite() {
  console.log('=== DANASEA CUSTOMER SUBSYSTEM COMPREHENSIVE QA AUDIT ===');
  mkdirSync('.taste-skill/inspect/customer_audit', { recursive: true });

  const browser = await Browser.launch({ width: 1440, height: 900 });
  
  try {
    const page = await browser.newPage({ width: 1440, height: 900 });

    // Enable Network and Console tracking
    await page.send('Network.enable');
    await page.send('Console.enable');

    page.browser.on(page.sessionId, 'Network.responseReceived', (params) => {
      const { response } = params;
      if (response && response.url.includes('/api/')) {
        if (response.status >= 400) {
          console.warn(`[NETWORK FAIL] ${response.status} ${response.url}`);
          results.networkErrors.push({
            status: response.status,
            url: response.url,
            statusText: response.statusText
          });
        }
      }
    });

    page.browser.on(page.sessionId, 'Console.messageAdded', (params) => {
      const { message } = params;
      if (message && message.level === 'error') {
        if (!message.text.includes('favicon.ico')) {
          console.warn(`[CONSOLE ERROR] ${message.text}`);
          results.consoleErrors.push(message.text.slice(0, 300));
        }
      }
    });

    // Helper: evaluate visual health
    async function auditCurrentView(routeName) {
      // Scroll to trigger lazy loading and inspect full page
      await page.eval(() => window.scrollTo(0, document.body.scrollHeight / 2));
      await sleep(500);
      await page.eval(() => window.scrollTo(0, document.body.scrollHeight));
      await sleep(800);
      await page.eval(() => window.scrollTo(0, 0));
      await sleep(300);

      const viewReport = await page.eval(`(() => {
        const issues = [];
        // 1. Horizontal Overflow
        if (document.documentElement.scrollWidth > window.innerWidth + 2) {
          issues.push({
            type: 'horizontal-overflow',
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth
          });
        }
        // 2. Broken Images
        const imgs = Array.from(document.querySelectorAll('img'));
        const brokenImgs = [];
        imgs.forEach(img => {
          if (img.complete && img.naturalWidth === 0 && !img.src.includes('data:image')) {
            brokenImgs.push(img.src);
          }
        });
        // 3. Small tap targets (< 28px) on critical buttons/links
        const clickables = Array.from(document.querySelectorAll('button:not([hidden]):not([disabled]), a:not([hidden])'));
        const smallTargets = [];
        clickables.forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.width < 28 || r.height < 28)) {
            if (!el.closest('.ignore-tap-target')) {
              smallTargets.push({
                text: el.textContent.trim().slice(0, 25),
                w: Math.round(r.width),
                h: Math.round(r.height)
              });
            }
          }
        });
        // 4. Blank screen check
        const bodyText = document.body.innerText.trim();
        const isBlank = bodyText.length < 20;

        return {
          issues,
          brokenImgs,
          smallTargets: smallTargets.slice(0, 5),
          isBlank,
          bodyTextLength: bodyText.length
        };
      })()`);

      results.routesTested.push(routeName);
      if (viewReport.isBlank) {
        results.visualIssues.push({ route: routeName, issue: 'BLANK_SCREEN' });
      }
      if (viewReport.issues.length > 0) {
        results.overflows.push({ route: routeName, issues: viewReport.issues });
      }
      if (viewReport.brokenImgs.length > 0) {
        results.brokenImages.push({ route: routeName, images: viewReport.brokenImgs });
      }
      return viewReport;
    }

    // ----------------------------------------------------
    // PHASE 1: PUBLIC / VISITOR PAGES AUDIT
    // ----------------------------------------------------
    console.log('\n--- AUDITING PUBLIC ROUTES ---');

    // 1. Home Page
    console.log('Visiting Home (/) ...');
    await page.goto(`${BASE_URL}/`, { timeoutMs: 15000, settleMs: 1500 });
    let vReport = await auditCurrentView('Home (/)');
    console.log(`Home visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}, Overflows: ${vReport.issues.length}`);

    // 2. Explore Page
    console.log('Visiting Explore (/explore) ...');
    await page.goto(`${BASE_URL}/explore`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Explore (/explore)');
    console.log(`Explore visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // 3. Search Page
    console.log('Visiting Search (/search) ...');
    await page.goto(`${BASE_URL}/search`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Search (/search)');
    console.log(`Search visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // 4. Experience Detail
    const sampleServiceId = '088d874c-a61e-5b58-a7a9-497f32a56901';
    console.log(`Visiting Experience Detail (/experience/${sampleServiceId}) ...`);
    await page.goto(`${BASE_URL}/experience/${sampleServiceId}`, { timeoutMs: 15000, settleMs: 2000 });
    vReport = await auditCurrentView(`ExperienceDetail (/experience/${sampleServiceId})`);
    console.log(`Detail visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // 5. Auth Pages
    console.log('Visiting Auth (/auth) ...');
    await page.goto(`${BASE_URL}/auth`, { timeoutMs: 15000, settleMs: 1200 });
    vReport = await auditCurrentView('Auth (/auth)');
    console.log(`Auth visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    console.log('Visiting Forgot Password (/auth/forgot-password) ...');
    await page.goto(`${BASE_URL}/auth/forgot-password`, { timeoutMs: 15000, settleMs: 1000 });
    vReport = await auditCurrentView('ForgotPassword (/auth/forgot-password)');
    console.log(`ForgotPassword visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    // 6. Policy Pages
    console.log('Visiting Policy (/policy) ...');
    await page.goto(`${BASE_URL}/policy`, { timeoutMs: 15000, settleMs: 1000 });
    vReport = await auditCurrentView('Policy (/policy)');
    console.log(`Policy visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    // ----------------------------------------------------
    // PHASE 2: URL ROUTING & QUERY PARAMS FLOW AUDIT
    // ----------------------------------------------------
    console.log('\n--- AUDITING URL ROUTING & QUERY SYNC FLOWS ---');

    // Flow 2.1: Home search capsule button click -> navigates to /search
    console.log('Testing Home search capsule action...');
    await page.goto(`${BASE_URL}/`, { timeoutMs: 15000, settleMs: 1500 });
    
    await page.eval(() => {
      const btn = document.querySelector('button[aria-label="Search"]');
      if (btn) btn.click();
    });
    await sleep(2000);

    const currentUrlAfterSearch = await page.eval(() => window.location.href);
    console.log(`After Home search click: URL is ${currentUrlAfterSearch}`);
    results.urlFlows.push({
      flow: 'Home Search Capsule to /search',
      targetUrl: currentUrlAfterSearch,
      success: currentUrlAfterSearch.includes('/search')
    });

    // Flow 2.2: Search Page Deep Link & Category Query Synchronization
    console.log('Testing Search filter with query parameters: /search?category=mo-to-nuoc-jetski ...');
    await page.goto(`${BASE_URL}/search?category=mo-to-nuoc-jetski`, { timeoutMs: 15000, settleMs: 1800 });
    const searchFilterCheck = await page.eval(() => {
      const url = window.location.href;
      const cards = document.querySelectorAll('article[data-ui="traveloka-experience-card"]');
      const text = document.body.innerText;
      return {
        url,
        cardCount: cards.length,
        hasJetski: text.includes('Mô tô nước')
      };
    });
    console.log(`Search deep link state: cards rendered = ${searchFilterCheck.cardCount}, hasJetski = ${searchFilterCheck.hasJetski}, url = ${searchFilterCheck.url}`);
    results.urlFlows.push({
      flow: 'Search category query parsing',
      url: searchFilterCheck.url,
      cardsFound: searchFilterCheck.cardCount,
      success: searchFilterCheck.cardCount > 0 && searchFilterCheck.hasJetski
    });

    // Flow 2.3: Location Filter Query Synchronization
    console.log('Testing Search filter with location parameter: /search?location=Sơn%20Trà ...');
    await page.goto(`${BASE_URL}/search?location=S%C6%A1n%20Tr%C3%A0`, { timeoutMs: 15000, settleMs: 1800 });
    const searchLocationCheck = await page.eval(() => {
      const cards = document.querySelectorAll('article[data-ui="traveloka-experience-card"]');
      return {
        url: window.location.href,
        cardCount: cards.length
      };
    });
    console.log(`Search location query state: cards = ${searchLocationCheck.cardCount}`);
    results.urlFlows.push({
      flow: 'Search location query parsing',
      url: searchLocationCheck.url,
      cardsFound: searchLocationCheck.cardCount,
      success: searchLocationCheck.cardCount > 0
    });

    // Flow 2.4: Policy Tab deep link (/terms -> /privacy)
    console.log('Testing Policy tab deep links (/terms, /privacy) ...');
    await page.goto(`${BASE_URL}/terms`, { timeoutMs: 15000, settleMs: 1000 });
    const termsUrl = await page.eval(() => window.location.href);
    await page.goto(`${BASE_URL}/privacy`, { timeoutMs: 15000, settleMs: 1000 });
    const privacyUrl = await page.eval(() => window.location.href);
    results.urlFlows.push({
      flow: 'Policy Tab deep links',
      termsUrl,
      privacyUrl,
      success: termsUrl.includes('terms') && privacyUrl.includes('privacy')
    });

    // ----------------------------------------------------
    // PHASE 3: INTERACTIVE BUTTONS & AUTHENTICATED FLOWS
    // ----------------------------------------------------
    console.log('\n--- AUDITING AUTHENTICATED USER & INTERACTIVE BUTTON FLOWS ---');

    // Step 3.1: Log in as customer_1@danasea.test via UI form
    console.log('Testing Login Form submission on /auth ...');
    await page.goto(`${BASE_URL}/auth`, { timeoutMs: 15000, settleMs: 1200 });

    await page.eval((creds) => {
      const emailInput = document.querySelector('input[type="email"]');
      const passInput = document.querySelector('input[type="password"]');
      const form = document.querySelector('form');

      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(emailInput, creds.email);
      emailInput.dispatchEvent(new Event('input', { bubbles: true }));

      setter.call(passInput, creds.password);
      passInput.dispatchEvent(new Event('input', { bubbles: true }));

      form.requestSubmit();
    }, DEMO_USER);

    await sleep(2500);

    // Verify session persistence in localStorage
    const authState = await page.eval(() => {
      const raw = localStorage.getItem('danasea_auth_storage');
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        return {
          isAuthenticated: parsed.state?.isAuthenticated,
          email: parsed.state?.user?.email,
          role: parsed.state?.user?.role,
          hasToken: Boolean(parsed.state?.accessToken)
        };
      } catch (e) {
        return null;
      }
    });

    console.log('Auth state after login action:', authState);
    results.buttonFlows.push({
      name: 'Customer Login Form',
      result: authState?.isAuthenticated ? 'PASS' : 'FAIL',
      detail: authState
    });

    // Step 3.2: Visit Authenticated Customer Routes (/profile, /profile/orders, /profile/wishlist, /inbox)
    console.log('\nVisiting Customer Protected Routes...');
    
    // Profile
    await page.goto(`${BASE_URL}/profile`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Profile (/profile)');
    console.log(`Profile visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // Orders
    await page.goto(`${BASE_URL}/profile/orders`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Orders (/profile/orders)');
    console.log(`Orders visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // Wishlist
    await page.goto(`${BASE_URL}/profile/wishlist`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Wishlist (/profile/wishlist)');
    console.log(`Wishlist visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // Change Password
    await page.goto(`${BASE_URL}/profile/change-password`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('ChangePassword (/profile/change-password)');
    console.log(`ChangePassword visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    // Inbox
    await page.goto(`${BASE_URL}/inbox`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Inbox (/inbox)');
    console.log(`Inbox visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    // Step 3.3: Interactive Booking Engine on ExperienceDetail (/experience/:id)
    console.log(`\nTesting Interactive Booking Engine on /experience/${sampleServiceId} ...`);
    await page.goto(`${BASE_URL}/experience/${sampleServiceId}`, { timeoutMs: 15000, settleMs: 2000 });

    const bookingEngineResult = await page.eval(() => {
      const dateSelect = document.querySelector('select');
      const timeSlots = document.querySelectorAll('div[class*="border-sky-500"], div[class*="border-slate-200"]');
      const addToCartBtn = Array.from(document.querySelectorAll('button')).find(b => 
        b.textContent.includes('Thêm vào giỏ') || b.textContent.includes('thêm vào giỏ')
      );

      let addCartClicked = false;
      if (addToCartBtn) {
        addToCartBtn.click();
        addCartClicked = true;
      }

      return {
        hasDateSelect: Boolean(dateSelect),
        dateOptionsCount: dateSelect ? dateSelect.options.length : 0,
        hasTimeSlots: timeSlots.length > 0,
        hasAddToCartBtn: Boolean(addToCartBtn),
        addCartClicked
      };
    });
    console.log('Booking engine interactions:', bookingEngineResult);
    results.buttonFlows.push({
      name: 'ExperienceDetail Booking Engine Buttons',
      result: (bookingEngineResult.hasDateSelect && bookingEngineResult.hasAddToCartBtn) ? 'PASS' : 'FAIL',
      detail: bookingEngineResult
    });

    await sleep(2000);

    // Step 3.4: Cart Page (/cart)
    console.log('Visiting Cart (/cart) ...');
    await page.goto(`${BASE_URL}/cart`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('Cart (/cart)');
    console.log(`Cart visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    // Check checkout button on cart
    const cartButtonResult = await page.eval(() => {
      const checkoutBtn = Array.from(document.querySelectorAll('button, a')).find(b => 
        b.textContent.includes('Thanh toán') || b.textContent.includes('thanh toán') || b.textContent.includes('Tiến hành')
      );
      if (checkoutBtn) checkoutBtn.click();
      return {
        hasCheckoutBtn: Boolean(checkoutBtn),
        btnText: checkoutBtn ? checkoutBtn.textContent.trim() : null
      };
    });
    results.buttonFlows.push({
      name: 'Cart Checkout Action',
      result: cartButtonResult.hasCheckoutBtn ? 'PASS' : 'EMPTY_OR_UNAVAILABLE',
      detail: cartButtonResult
    });

    await sleep(2500);

    // Step 3.5: Checkout Page (/checkout)
    console.log('Visiting Checkout (/checkout) ...');
    vReport = await auditCurrentView('Checkout (/checkout)');
    console.log(`Checkout visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}, Broken imgs: ${vReport.brokenImgs.length}`);

    const checkoutFormAudit = await page.eval(() => {
      const nameInput = document.querySelector('input[placeholder*="họ và tên"]');
      const phoneInput = document.querySelector('input[placeholder*="Số điện thoại"]');
      const emailInput = document.querySelector('input[placeholder*="Email"]');
      const holdTimer = document.body.innerText.includes('15:00') || document.body.innerText.includes('giữ chỗ');
      const paymentBtn = Array.from(document.querySelectorAll('button')).find(b => 
        b.textContent.includes('Thanh toán') || b.textContent.includes('Xác nhận')
      );
      return {
        hasName: Boolean(nameInput && nameInput.value.length > 0),
        hasPhone: Boolean(phoneInput && phoneInput.value.length > 0),
        hasEmail: Boolean(emailInput && emailInput.value.length > 0),
        hasHoldTimer: holdTimer,
        hasPaymentBtn: Boolean(paymentBtn)
      };
    });
    results.buttonFlows.push({
      name: 'Checkout Form and Hold Slot Engine',
      result: (checkoutFormAudit.hasName && checkoutFormAudit.hasHoldTimer) ? 'PASS' : 'FAIL',
      detail: checkoutFormAudit
    });

    // Step 3.6: Payment Result Pages (/checkout/result & /payment/cancel)
    console.log('Visiting Payment Result (/checkout/result) ...');
    await page.goto(`${BASE_URL}/checkout/result`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('PaymentResult (/checkout/result)');
    console.log(`PaymentResult visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

    console.log('Visiting Payment Cancel (/payment/cancel) ...');
    await page.goto(`${BASE_URL}/payment/cancel`, { timeoutMs: 15000, settleMs: 1500 });
    vReport = await auditCurrentView('PaymentCancel (/payment/cancel)');
    console.log(`PaymentCancel visual check: ${vReport.isBlank ? 'FAIL (BLANK)' : 'PASS'}`);

  } catch (err) {
    console.error('Audit run encountered error:', err);
  } finally {
    await browser.close();
  }

  // ----------------------------------------------------
  // REPORT GENERATION
  // ----------------------------------------------------
  console.log('\n======================================================');
  console.log('AUDIT SUMMARY:');
  console.log(`Total Routes Tested: ${results.routesTested.length}`);
  console.log(`Blank Screens: ${results.visualIssues.length}`);
  console.log(`Horizontal Overflows: ${results.overflows.length}`);
  console.log(`Broken Images: ${results.brokenImages.length}`);
  console.log(`Network 4xx/5xx Errors: ${results.networkErrors.length}`);
  console.log(`Console Errors: ${results.consoleErrors.length}`);
  console.log('======================================================\n');

  writeFileSync('.taste-skill/inspect/customer_audit/audit_summary.json', JSON.stringify(results, null, 2));
}

runSuite().catch(console.error);
