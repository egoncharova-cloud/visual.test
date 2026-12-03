const journal = require('./journal.cjs');
const retryable = error => /net::ERR_NETWORK_CHANGED|net::ERR_CONNECTION_RESET|net::ERR_CONNECTION_CLOSED|net::ERR_EMPTY_RESPONSE/.test(String(error?.message || error));
async function navigate(goto, url, options, context, defaultTimeout) {
  const timeout=options.timeout ?? defaultTimeout;
  for(let attempt=1;attempt<=2;attempt++) {
    const finish=journal.start({...context,step:'navigation',timing:'navigation',navigationAttempt:attempt,timeoutMs:timeout,message:`Загрузка страницы: ожидаем ${options.waitUntil || 'load'}, до ${Math.round(timeout/1000)} с`});
    try {
      const response=await goto(url,options),failed=response?.status()>=400;
      finish({httpStatus:response?.status(),status:failed?'error':'done',level:failed?'error':'info',message:'Страница загружена'+(response?' · HTTP '+response.status():'')});
      return response;
    } catch(error) {
      finish({status:'error',level:'error',message:'Ошибка загрузки: '+error.message});
      if(attempt===2 || !retryable(error))throw error;
      journal.record({...context,step:'retry',resetShots:false,status:'warning',level:'warning',message:'Временный сетевой сбой. Повторяем только эту страницу через 1 с.'});
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
  }
}
module.exports={navigate,retryable};
