const assert = require('node:assert/strict');
const {chromium} = require('playwright');
(async () => {
 const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
 try {
 const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const p = await context.newPage();
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://www.googleapis.com/**', route => route.fulfill({json:{items:[]}}));
 await p.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
 const original={key:'local-fixture',saved:['A2345678901'],history:{A2345678901:{time:24,at:1}},settings:{min:42},sources:[],channels:[]};
 await p.waitForFunction(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2'))?.approvedSchedule);
 await p.evaluate(data=>localStorage.setItem('ultimate-tv-v1',JSON.stringify(data)),original);
 await p.reload();
 const nav = name=>p.locator('#nav button').filter({hasText:name}).click();
 await nav('TV Guide');
 await p.getByRole('heading',{name:'Seven-day guide'}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Tune in',exact:true}).count(),7);
 await p.locator('#appfullscreen').click();
 await p.waitForFunction(() => document.fullscreenElement === document.documentElement);
 await p.getByRole('heading',{name:'Seven-day guide'}).waitFor();
 await p.locator('#appfullscreen').click();
 await p.waitForFunction(() => !document.fullscreenElement);

 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
 const schedule=await p.evaluate(()=>JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).approvedSchedule);
 await p.reload();
 await nav('TV Guide');
 await p.getByRole('heading',{name:'Seven-day guide'}).waitFor();
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).approvedSchedule.version),schedule.version);
 await p.getByRole('button',{name:'Tune in',exact:true}).first().click();
 await p.locator('#broadcast-player').waitFor();
 await p.getByRole('button',{name:'CH +'}).click();
 assert.equal(await p.locator('[data-field=tuner]').inputValue(),'102');
 await p.getByRole('button',{name:'Close',exact:true}).click();
 assert.deepEqual(await p.locator('#nav button').evaluateAll(buttons => buttons.map(button => button.dataset.id)),
  ['TV Guide','Sources','Settings']);
 assert.equal(await p.locator('.broadcast-station .channel-logo').count(),7);
 await nav('Sources');
 await p.getByRole('button',{name:'Import subscriptions'}).waitFor();
 await nav('Settings');
 await p.getByText('Test in-app player',{exact:false}).first().waitFor();
 const migrated=await p.evaluate(()=>JSON.parse(localStorage.getItem('ultimate-tv-v1')));
 for (const key of ['key','saved','history','sources','channels']) assert.deepEqual(migrated[key],original[key]);
 assert.equal(migrated.settings.min,original.settings.min);
 for (const [width,height] of [[844,390],[1366,768]]) {
  await p.setViewportSize({width,height});
  await nav('TV Guide');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
 }
 await p.evaluate(()=>navigator.serviceWorker.ready);
 await p.reload();
 await p.waitForFunction(()=>navigator.serviceWorker.controller);
 await context.setOffline(true);
 await p.reload();
 await nav('TV Guide');
 await p.getByRole('heading',{name:'Seven-day guide'}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Tune in',exact:true}).count(),7);
 assert.deepEqual(errors,[]);
 console.log('PASS guide, tuner, persistence, station logos, simplified navigation, migration, three layouts and offline shell');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
