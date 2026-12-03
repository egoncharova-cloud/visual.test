module.exports = function failureMessage(log, fallback) {
  if (/net::ERR_NETWORK_CHANGED/.test(log)) return 'Во время загрузки изменилось сетевое соединение. Повтор страницы не помог. Проверьте подключение и VPN; сохранённые ранее снимки не удалены.';
  if (/Target closed|Session closed|Connection closed|TargetCloseError|ConnectionClosedError|browser has disconnected/i.test(log)) return 'Chromium неожиданно закрыл тестовую вкладку. Автоматический повтор не помог. Эталон и результат этого запуска не созданы; предыдущие данные сохранены.';
  if (/WS endpoint|Failed to launch|Could not find Chrome|Browser was not found|spawn .*ENOENT/i.test(log)) {
    return 'Не удалось запустить Chromium для съёмки страницы. Это сбой запуска браузера, а не отказ сайта. Повторите запуск; если ошибка повторится, откройте подробности ниже.';
  }
  const http = log.match(/Сайт вернул ошибку HTTP (\d{3})/);
  if (http) return `Сайт вернул HTTP ${http[1]}. Эталон не сохранён: вместо страницы получен ответ с ошибкой.`;
  if (/net::ERR_NAME_NOT_RESOLVED/.test(log)) return 'Не удалось найти сайт по этому адресу. Проверьте адрес и подключение к интернету.';
  if (/net::ERR_CERT/.test(log)) return 'Браузер не смог установить защищённое соединение с сайтом. Подробности — ниже.';
  if (/Navigation timeout|net::ERR_TIMED_OUT/.test(log)) return 'Chromium запустился, но страница не загрузилась вовремя. Проверьте её доступность и повторите попытку.';
  if (/net::ERR_CONNECTION|net::ERR_PROXY|net::ERR_TUNNEL/.test(log)) return 'Не удалось соединиться с сайтом. Проверьте интернет, VPN или прокси. Подробности — ниже.';
  return fallback + ' Подробности запуска доступны ниже.';
};
