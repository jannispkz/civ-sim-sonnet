import type { Tab } from './browser.ts';

export default async function streets(tab: Tab) {
  await tab.size(1280, 800);
  for (const [i, name] of ['camp', 'village', 'town', 'port', 'industry', 'modern'].entries()) {
    await tab.open('http://127.0.0.1:5322/street.html?scene=' + i);
    for (let n = 0; n < 100; n++) {
      if (await tab.run("Boolean(document.querySelector('.hs-map')?.dataset.inView)")) break;
      await tab.wait(100);
    }
    if (!(await tab.run("document.querySelector('.hs-map')?.dataset.people"))) throw new Error('No street in ' + name);
    await tab.shot(name);
    if (i === 0) {
      await tab.click('Pause');
      const target = await tab.run(`(async()=>{
        const {fetchEarth}=await import('/src/earth/fetch.ts');
        const {Stage}=await import('/src/street/stage.ts');
        const {StreetRegister}=await import('/src/street/register.ts');
        const {examplePlace}=await import('/src/street/examples.ts');
        const {position}=await import('/src/street/day.ts');
        const place=examplePlace(0),stage=new Stage(place,await fetchEarth(),new StreetRegister(place.seed));
        const minute=document.querySelector('.hs-date strong').textContent.split(':').reduce((a,b)=>a*60+Number(b),0);
        const box=document.querySelector('.hs-map').getBoundingClientRect();
        for(const w of stage.walkers)position(w,minute,stage.ground);
        const w=stage.walkers.find(w=>!w.indoors && w.plan[w.index].kind!=='travel' && Math.abs(w.x)<190 && Math.abs(w.y)<100 && !stage.walkers.some(q=>q!==w && Math.hypot(w.x-q.x,w.y-q.y)<9));
        return {x:box.x+box.width/2+w.x*2.3,y:box.y+box.height/2+(w.y-5)*2.3,name:w.p.name};
      })()`);
      await tab.mouse('mousePressed', target.x, target.y);
      await tab.mouse('mouseReleased', target.x, target.y);
      await tab.wait(300);
      if (await tab.run("document.querySelector('.hs-person-id h2')?.textContent") !== target.name) throw new Error('Pointer picked a different person');
      await tab.run("document.querySelector('.hs-close').click()");
      await tab.click('Slow');
    }
    if (i === 3 || i === 5) {
      await tab.run('document.querySelector(\'[aria-label="Show whole settlement"]\').click()');
      await tab.wait(1100);
      console.log(name, await tab.run("({...document.querySelector('.hs-map').dataset})"), await tab.frames(180));
      await tab.shot(name + '-overview');
    }
    await tab.run("document.querySelector('.hs-follow').click()");
    await tab.wait(750);
    console.log(name, await tab.run("document.querySelector('.hs-person-id').innerText"));
    await tab.shot(name + '-person');
    if (i === 5) {
      await tab.click('Day');
      if (!await tab.run("document.querySelector('.hs-agenda').innerText.includes('Taking the train')")) throw new Error('Missing nurse commute');
      await tab.click('Now');
      await tab.click('Faster');
      await tab.wait(7300);
      await tab.click('Pause');
      await tab.shot('modern-night');
    }
    if (i === 1) {
      await tab.click('Day');
      await tab.shot('village-day');
      await tab.click('Family');
      const family = await tab.run("document.querySelectorAll('.hs-relative').length");
      if (!family) throw new Error('Missing family');
      await tab.run("document.querySelector('.hs-relative').click()");
      await tab.click('Life');
      await tab.shot('village-family');
      await tab.click('1 year');
      await tab.wait(600);
      console.log('After one year', await tab.run("document.querySelector('.hs-date').innerText"));
      await tab.click('10 years');
      await tab.wait(600);
      console.log('After ten more', await tab.run("document.querySelector('.hs-date').innerText"));
      for (let skip = 0; skip < 11 && !await tab.run("Boolean(document.querySelector('.hs-main-action'))"); skip++) {
        await tab.click('10 years');
        await tab.wait(350);
      }
      const child = await tab.run("document.querySelector('.hs-main-action')?.textContent");
      if (!child) throw new Error('No child at the grave');
      await tab.shot('village-grave');
      await tab.click(child);
      await tab.wait(200);
      if (!child.includes(await tab.run("document.querySelector('.hs-person-id h2').textContent"))) throw new Error('Could not follow child');
    }
  }
  await tab.run("document.querySelector('.hs-back').click()");
  for (const count of [2000, 5000]) {
    const result = await tab.run("import('/scripts/street-crowd.ts').then(m=>m.crowdFrames(" + count + '))');
    if (result.drawn !== count) throw new Error('Crowd outside viewport');
    console.log('Outdoor detail', result);
  }
}
