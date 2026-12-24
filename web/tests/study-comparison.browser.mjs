import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { withDashboard } from './dashboard-fixture.mjs';

const built = name => fileURLToPath(new URL('../dist/' + name, import.meta.url));

for (const width of [390, 1380]) {
  test('compare IBM rules and reprice option positions at ' + width + 'px', async () => {
    await withDashboard({ path: '/experiments/opening', width, respond() {} }, async page => {
      const checkWidth = async () =>
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      const archive = page.locator('.opening-archive');
      await archive.getByText(/Both readings trailed daily buying/).waitFor();
      assert.match(await archive.locator('.ia-take').innerText(), /-\$8\.18.*-\$8\.89/s);
      await archive.getByRole('button', { name: '25 bp cost' }).click();
      await archive.getByRole('button', { name: 'Basis points' }).click();
      assert.match(await archive.locator('.ia-take').innerText(), /-4\.43 bp.*\+3\.11 bp/s);
      await archive.getByRole('button', { name: 'Worst day' }).click();
      assert.match(await archive.locator('figure').first().innerText(), /-545\.53/);
      await checkWidth();
      await page.getByRole('button', { name: 'Run synthetic example' }).click();
      await page.locator('.os-outcome').getByText('Fictional example.').waitFor();
      assert.match(await page.locator('.os-outcome').innerText(), /skipped 3 of 6/);

      // The shared fixture serves a single page path. Permit just this additional
      // document and the packaged study catalog for the second route.
      const origin = new URL(page.url()).origin;
      const options = origin + '/experiments?desk=options';
      await page.route(url => url.href === options,
        route => route.fulfill({ path: built('index.html'), contentType: 'text/html' }));
      await page.route(origin + '/research/experiments.json',
        route => route.fulfill({ path: built('research/experiments.json'), contentType: 'application/json' }));
      await page.goto(options);
      const lab = page.locator('.os-lab');
      const call = lab.getByRole('button', { name: /^Long call/ });
      await call.waitFor();
      assert.match(await call.innerText(), /-\$172\.77/);
      await lab.getByRole('button', { name: 'Pin current exit' }).click();
      await lab.getByRole('combobox', { name:'Exit IV', exact: true }).selectOption('1');
      assert.match(await call.innerText(), /\+\$102\.88.*-\$172\.77/s);
      await lab.getByRole('combobox', { name:'Measure', exact: true }).selectOption('return');
      assert.match(await call.innerText(), /\+17\.53%.*-29\.43%.*pp/s);
      await lab.getByRole('button', { name: /^Straddle/ }).click();
      assert.equal(await lab.getByRole('combobox', { name:'Position', exact: true }).inputValue(), 'straddle');
      await lab.getByRole('button', { name: /^Spot \$95, IV 75%/ }).click();
      assert.equal(await lab.getByRole('combobox', { name:'Exit stock price', exact: true }).inputValue(), '1');
      assert.equal(await lab.getByRole('combobox', { name:'Exit IV', exact: true }).inputValue(), '2');
      assert.match(await lab.locator('.osc-steps').innerText(), /\+\$539\.78/);
      await lab.getByRole('button', { name: 'Reset reference' }).click();
      assert.match(await lab.locator('.osc-reference').innerText(), /\$100 .* 50% IV/);
      await checkWidth();
    });
  });
}
