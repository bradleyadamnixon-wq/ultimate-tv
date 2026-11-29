const assert = require('node:assert/strict');
const {chromium} = require('playwright');
(async () => {
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
 try{
 const context=await browser.newContext({serviceWorkers:'block'});
 const p=await context.newPage();
 p.setDefaultTimeout(6000);
 const errors=[], calls=[];
 const id='TEST0000123', channelId='UC'+'a'.repeat(22), playlist='PLfixtures12345678';
 p.on('pageerror',error=>errors.push(error.message));
 await p.route('https://www.googleapis.com/youtube/v3/**',route=>{
   const u=new URL(route.request().url());
   const path=u.pathname.split('/').at(-1);
   calls.push(path);
   const items=({
     channels:[{id:channelId,contentDetails:{relatedPlaylists:{uploads:'UUfixtures12345678'}}}],
     playlistItems:[{contentDetails:{videoId:id},snippet:{position:0}}],
     videos:[{id,snippet:{channelId,title:'Fictional Time Team episode',publishedAt:'2025-01-01T00:00:00Z',liveBroadcastContent:'none'},status:{privacyStatus:'public',embeddable:true},contentDetails:{duration:'PT45M'}}],
     playlists:[{id:playlist,snippet:{title:'Official fixture playlist',channelId},status:{privacyStatus:'public'},contentDetails:{itemCount:1}}]
   })[path]||[];
   return route.fulfill({json:{items}});
 });
 await p.route('https://www.youtube.com/embed/**',route=>route.fulfill({body:'<title>Fixture</title>'}));
 await p.route('https://www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',body:`
   window.YT={Player: function(f,o){setTimeout(()=>o.events.onReady({target:{playVideo(){}}}),0);return {destroy(){},getPlayerState(){return 0}};}};
   window.onYouTubeIframeAPIReady();
 `}));
 await p.addInitScript(() => {
   if (window !== window.top || localStorage.getItem('ultimate-tv-v1')) return;
   localStorage.setItem('ultimate-tv-v1', JSON.stringify({ key: 'fixture', lastSync: Date.now() }));
   const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(Date.now());
   localStorage.setItem('ultimate-tv-broadcast-v2', JSON.stringify({ dailyBuilt: Date.parse(date) }));
 });
 await p.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
 const nav=name=>p.locator('#nav button').filter({hasText:name}).click();
 await nav('Programme Catalogue');
 await p.locator('[data-field=selectedCreator]').selectOption({label:'Time Team Classics'});
 await p.getByRole('button',{name:'Sync creator',exact:true}).click();
 await p.getByText('Creator sync complete.').waitFor();
 assert.ok((await p.locator('#view').innerText()).includes('0 ready to schedule'));
 assert.deepEqual(calls,['channels','playlistItems','videos']);
 await p.getByRole('button',{name:'Find official playlists'}).click();
 await p.locator('[data-field=playlist]').selectOption(playlist);
 await p.getByRole('button',{name:'Load playlist / next page'}).click();
 await p.getByText('Verified episode IDs in broadcast order').waitFor();
 await p.getByRole('button',{name:'Review',exact:true}).click();
 await p.locator('[name=kind]').selectOption('full');
 await p.locator('[name=approved]').check();
 await p.getByRole('button',{name:'Save review'}).click();
 await p.getByText('1 ready to schedule',{exact:false}).waitFor();
 await p.getByRole('button',{name:'Play',exact:true}).click();
 await p.locator('#broadcast-player iframe').waitFor();
 assert.match(await p.locator('#broadcast-player iframe').getAttribute('src'), new RegExp(id));
 await p.getByRole('button',{name:'Close',exact:true}).click();
 await p.locator('[name=title]').fill('Time Team fixture');
 await p.locator('[name=ids]').fill(id);
 await p.getByRole('button',{name:'Save verified season'}).click();
 await p.getByText('Time Team fixture · 1 episodes').waitFor({state:'attached'});
 await nav('TV Guide');
 await p.locator('[data-field=channel]').selectOption('501');
 const scheduledDay = await p.evaluate(id => {
   const schedule = JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).schedule;
   const ukDay = t => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',dateStyle:'short'}).format(t);
   const match = schedule.channels['501'].find(row => row.id === id);
   if (!match) return -1;
   return Array.from({length:7},(_, i) => ukDay(Date.now()+i*86400000)).indexOf(ukDay(match.start));
 }, id);
 assert.ok(scheduledDay >= 0);
 await p.locator('[data-field=day]').selectOption(String(scheduledDay));
 await p.getByText('Fictional Time Team episode', {exact:true}).first().waitFor();
 const units = await p.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).quota.used);
 assert.equal(units, calls.length);
 assert.deepEqual(errors,[]);
 console.log('PASS mocked API candidate intake, playlist positions, classification, reviewed scheduling, series registration and unit accounting');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
