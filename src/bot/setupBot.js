const { Telegraf } = require('telegraf');
const {
    getErrorCode,
    getErrorText,
    isBlockedError,
    isChatNotFoundError,
    isIgnorableTelegramError,
    extractTargetUserId
} = require('../utils/errors');
const { handleBlockedUser } = require('../services/userService');
const { registerUserHandlers, handleUserMessage } = require('../handlers/userHandlers');
const { registerAdminHandlers, handleAdminMessage } = require('../handlers/adminHandlers');

function createBot() {
    const token = process.env.BOT_TOKEN;
    if (!token) {
        throw new Error('BOT_TOKEN muhit o\'zgaruvchisi topilmadi!');
    }

    const bot = new Telegraf(token);

    const state = {
        adminState: {},
        userState: {}
    };

    // Global Telegraf xatolik ushlagichi — bitta foydalanuvchi xatosi servisni yiqitmaydi
    bot.catch(async (err, ctx) => {
        const targetId = extractTargetUserId(err, ctx);
        const errorText = getErrorText(err);

        if (isBlockedError(err)) {
            console.warn(`🚫 [bot.catch] Foydalanuvchi (${targetId}) botni bloklagan: ${errorText}`);
            if (targetId) {
                await handleBlockedUser(targetId, errorText);
            }
            return;
        }

        if (isChatNotFoundError(err) || isIgnorableTelegramError(err)) {
            console.warn(`⚠️ [bot.catch] E'tiborsiz / 400 Telegram xatosi (chat_id=${targetId}): ${errorText}`);
            return;
        }

        console.error(
            `🔴 [bot.catch] Kutilmagan xato (updateType=${ctx?.updateType}, code=${getErrorCode(err)}, user=${targetId}):`,
            err
        );
    });

    registerUserHandlers(bot, state);
    registerAdminHandlers(bot, state);

    bot.on('message', async (ctx) => {
        try {
            if (!ctx.from) return;

            const handledByAdmin = await handleAdminMessage(ctx, state);
            if (handledByAdmin) return;

            await handleUserMessage(ctx, state);
        } catch (err) {
            console.error('Message handler error:', err);
        }
    });

    return bot;
}

module.exports = {
    createBot
};
