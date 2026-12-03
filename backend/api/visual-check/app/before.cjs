const journal = require('./journal.cjs');
const { navigate } = require('./navigate.cjs');
module.exports = async (page, scenario, viewport, isReference, browser) => {
  if (process.env.VC_EVENTS_FILE && scenario) {
    const context = {phase:'capture',url:scenario.url,viewport:viewport.label};
    page.vcTrace = context;
    const endPage = journal.start({...context,step:'page',message:'Обрабатываем страницу'});
    const goto = page.goto.bind(page), screenshot = page.screenshot.bind(page);
    page.goto = (url,options={}) => navigate(goto,url,options,context,45000);
    page.screenshot = options => journal.measure({...context,step:'screenshot',timing:'screenshot',message:'BackstopJS сохраняет скриншот'},()=>screenshot(options));
    if (browser) {
      const close = browser.close.bind(browser);
      browser.close = async () => { try { return await journal.measure({...context,step:'browser-close',timing:'browser',message:'Закрываем Chromium после страницы'},close); } finally { endPage({message:'Обработка страницы завершена'}); } };
    }
  }
  page.on('response', response => {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) page.visualCheckStatus = response.status();
  });
};
