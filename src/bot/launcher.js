const {
    sleep,
    getErrorCode,
    getErrorText,
    isTransientNetworkError,
    isConflictError
} = require('../utils/errors');

let isShuttingDown = false;

/**
 * Botni tarmoq uzilishlariga (ECONNRESET, ETIMEDOUT, ENOTFOUND, FetchError, 409 Conflict)
 * chidamli tarzda eksponensial qayta urinish (retry) bilan ishga tushirish.
 */
async function launchBotWithRetry(bot, options = {}) {
    const {
        baseDelayMs = 3000,
        maxDelayMs = 30000,
        launchConfig = {}
    } = options;

    let attempt = 0;

    while (!isShuttingDown) {
        attempt++;
        try {
            if (attempt > 1) {
                console.log(`🔄 Botni ishga tushirishga qayta urinish (#${attempt})...`);
            }

            await bot.launch(launchConfig, () => {
                attempt = 0; // Muvaffaqiyatli ulanishdan so'ng hisoblagichni nolga qaytaramiz
                console.log('🚀 Bot ishga tushdi!');
            });

            // Polling toza to'xtatilgan bo'lsa (masalan, SIGINT/SIGTERM)
            if (isShuttingDown) {
                break;
            }
        } catch (err) {
            if (isShuttingDown) {
                break;
            }

            const code = getErrorCode(err);
            const message = getErrorText(err);

            if (code === 401) {
                console.error('❌ BOT_TOKEN noto\'g\'ri yoki bekor qilingan (401 Unauthorized). Qayta urinish to\'xtatildi.');
                break;
            }

            const delayMs = Math.min(baseDelayMs * Math.pow(2, Math.min(attempt - 1, 4)), maxDelayMs);

            if (isTransientNetworkError(err)) {
                console.warn(
                    `🌐 Tarmoq uzilishi (${err.code || err.name || 'FetchError'}): ${message}. ` +
                    `${Math.round(delayMs / 1000)} soniyadan keyin qayta uriniladi...`
                );
            } else if (isConflictError(err)) {
                console.warn(
                    `⚠️ Telegram 409 Conflict (boshqa nusxa hali yopilmagan bo'lishi mumkin): ${message}. ` +
                    `${Math.round(delayMs / 1000)} soniyadan keyin qayta uriniladi...`
                );
            } else {
                console.error(
                    `❌ Bot ishga tushishda xato: ${message}. ` +
                    `${Math.round(delayMs / 1000)} soniyadan keyin qayta uriniladi...`
                );
            }

            // Oldingi polling qoldig'i bo'lsa xavfsiz to'xtatamiz
            try {
                if (bot.polling) bot.polling.stop();
            } catch {}

            await sleep(delayMs);
        }
    }
}

function stopBotSafely(bot, signal) {
    isShuttingDown = true;
    try {
        if (bot && (bot.polling || bot.webhookServer)) {
            bot.stop(signal);
            console.log(`🛑 Bot to'xtatildi (${signal})`);
        }
    } catch (err) {
        console.warn(`⚠️ Botni to'xtatishda ogohlantirish (${signal}):`, err.message);
    }
}

module.exports = {
    launchBotWithRetry,
    stopBotSafely
};
