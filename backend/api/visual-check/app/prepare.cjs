const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const journal = require('./journal.cjs');
module.exports = async page => {
  const step = (name,message,fn) => journal.measure({...page.vcTrace,step:name,timing:name,message},fn);
  if (page.visualCheckStatus >= 400) throw new Error('Сайт вернул ошибку HTTP ' + page.visualCheckStatus);
  const response = await page.evaluate(() => ({ url: location.href, text: document.body?.innerText || '' }));
  if (!/^https?:/.test(response.url) || !response.text.trim()) throw new Error('Страница не загрузилась или пуста.');
  await step('fonts','Ожидаем загрузку шрифтов',()=>page.evaluate(() => document.fonts.ready));
  await page.addStyleTag({ content: '*{transition:none!important;caret-color:transparent!important}*,*::before,*::after{animation-play-state:paused!important}html{scroll-behavior:auto!important}' });
  await page.evaluate(() => {
    document.querySelectorAll('video,audio').forEach(item => item.pause());
    document.querySelectorAll('*').forEach(item => {
      if (item.swiper) {
        item.swiper.autoplay?.stop();
        if (item.swiper.slideToLoop) item.swiper.slideToLoop(0, 0); else item.swiper.slideTo(0, 0);
      }
    });
  });
  await step('scroll','Прокручиваем страницу для загрузки отложенных изображений',async()=>{
  const height = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 30000));
  for (let y = 0; y < height; y += 700) { await page.evaluate(y => scrollTo(0, y), y); await wait(80); }
  await page.evaluate(() => scrollTo(0, 0));
  });
  await step('settle','Фиксированная пауза для стабилизации страницы: 1,2 с',()=>wait(1200));
  await step('images','Ожидаем декодирование изображений: до 4 с',()=>page.evaluate(async () => Promise.all([...document.images].map(image => Promise.race([image.decode().catch(() => {}), new Promise(resolve => setTimeout(resolve, 4000))])))));
};
