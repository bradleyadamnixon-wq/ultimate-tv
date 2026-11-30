const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const manifest = require('../ident-manifest.json');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-11-30T19:00:00Z'));
    await page.addInitScript(() => {
      if (window !== window.top) return;
      window.identAudio = { playing: 0, peak: 0, events: [] };
      const nativeStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = nativeStart.apply(this, args);
        const trace = window.identAudio;
        trace.playing++;
        trace.peak = Math.max(trace.peak, trace.playing);
        trace.events.push({ duration: this.buffer.duration, loop: this.loop });
        this.addEventListener('ended', () => trace.playing--, { once: true });
        return result;
      };
    });
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
    await page.getByRole('heading', { name: 'Seven-day guide' }).waitFor();
    const close = () => page.getByRole('button', { name: 'Close', exact: true }).click();
    const view = page.locator('.station-ident');
    const tune = id => page.locator(`[data-broadcast="tune"][data-value="${id}"]`).first().click();
    for (const [width, height] of [[390, 844], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const { id } of manifest.stations) {
        await tune(id);
        assert.equal(await view.getAttribute('data-ident-station'), id);
        await view.getByText('Intermission', { exact: true }).waitFor();
        assert.ok(await view.locator('[data-ident-countdown]').isVisible());
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (width === 844) {
          await page.getByRole('button', { name: 'Full screen', exact: false }).last().click();
          await page.waitForFunction(() => document.fullscreenElement === document.getElementById('modalbody'));
          assert.ok(await view.isVisible());
          await page.evaluate(() => document.exitFullscreen());
        }
        await close();
        await page.waitForFunction(() => window.identAudio.playing === 0);
      }
    }

    const beforeSwitch = await page.evaluate(() => window.identAudio.events.length);
    await tune('101');
    await page.waitForFunction(count => window.identAudio.events.length > count, beforeSwitch);
    await page.getByRole('button', { name: 'CH +' }).click();
    await page.waitForFunction(count => window.identAudio.events.length >= count + 2 && window.identAudio.playing === 1, beforeSwitch);
    assert.equal(await view.getAttribute('data-ident-station'), '102');
    await close();
    await page.waitForFunction(() => window.identAudio.playing === 0);

    await page.locator('#nav').getByRole('button', { name: 'Settings' }).click();
    for (const { id, assets } of manifest.stations) {
      await page.locator('#ident-station').selectOption(id);
      for (const variant of ['sting', 'loop', 'full']) {
        await page.locator('#ident-variant').selectOption(variant);
        const numberOfEvents = await page.evaluate(() => window.identAudio.events.length);
        await page.getByRole('button', { name: 'Preview ident' }).click();
        await page.waitForFunction(count => window.identAudio.events.length > count, numberOfEvents);
        const event = await page.evaluate(() => window.identAudio.events.at(-1));
        assert.ok(Math.abs(event.duration - assets[variant].durationSeconds) < 0.03, JSON.stringify({ id, variant, event, target: assets[variant].durationSeconds }));
        assert.equal(event.loop, variant === 'loop');
        if (variant === 'sting') assert.equal(await view.locator('.station-ident-logo').evaluate(el => getComputedStyle(el).animationDuration), '4s');
        await close();
        await page.waitForFunction(() => window.identAudio.playing === 0);
      }
    }

    await page.getByRole('checkbox', { name: 'Play ident music', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: 'Play music during longer intermissions' }).uncheck();
    await page.getByRole('slider', { name: 'Ident music volume' }).fill('0.25');
    await page.reload();
    await page.locator('#nav').getByRole('button', { name: 'Settings' }).click();
    assert.equal(await page.getByRole('checkbox', { name: 'Play ident music', exact: true }).isChecked(), false);
    assert.equal(await page.getByRole('checkbox', { name: 'Play music during longer intermissions' }).isChecked(), false);
    assert.equal(await page.getByRole('slider', { name: 'Ident music volume' }).inputValue(), '0.25');
    await page.getByRole('button', { name: 'Preview ident' }).click();
    assert.equal(await page.evaluate(() => window.identAudio.events.length), 0);
    await close();
    assert.deepEqual(errors, []);
    console.log('PASS all seven stations in portrait, landscape, desktop and fullscreen, with 21 decoded soundtrack previews and saved mute/volume settings');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
