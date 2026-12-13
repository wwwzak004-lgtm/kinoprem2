const {
    sleep,
    getErrorText,
    isBlockedError,
    isChatNotFoundError,
    isIgnorableTelegramError,
    getRetryAfterSeconds,
    isTransientNetworkError,
    extractTargetUserId
} = require('./errors');
const { handleBlockedUser } = require('../services/userService');

/**
 * Barcha Telegram API chaqiruvlari uchun yagona xavfsiz wrapper.
 * 403 (bot bloklangan / user deactivated), 400 (chat topilmadi / e'tiborsiz xato),
 * 429 (rate-limit) va vaqtinchalik tarmoq uzilishlarini jarayonni yiqitmasdan boshqaradi.
 */
async function safeTelegramCall(fn, options = {}) {
    const {
        ctx = null,
        userId = null,
        markBlocked = true,
        label = 'telegramApi',
        retries = 1
    } = options;

    let attempt = 0;

    while (true) {
        try {
            const result = await fn();
            return { ok: true, result, blocked: false, notFound: false, ignored: false };
        } catch (err) {
            if (isBlockedError(err)) {
                const targetId = userId ?? extractTargetUserId(err, ctx);
                const reason = getErrorText(err);
                console.warn(`🚫 [${label}] Bot bloklangan yoki user faol emas (chat_id=${targetId}): ${reason}`);
                if (markBlocked && targetId) {
                    await handleBlockedUser(targetId, reason);
                }
                return { ok: false, result: null, blocked: true, notFound: false, ignored: false, error: err };
            }

            if (isChatNotFoundError(err)) {
                const targetId = userId ?? extractTargetUserId(err, ctx);
                console.warn(`⚠️ [${label}] Chat topilmadi (chat_id=${targetId}): ${getErrorText(err)}`);
                return { ok: false, result: null, blocked: false, notFound: true, ignored: false, error: err };
            }

            if (isIgnorableTelegramError(err)) {
                return { ok: false, result: null, blocked: false, notFound: false, ignored: true, error: err };
            }

            const retryAfter = getRetryAfterSeconds(err);
            if (retryAfter !== null && attempt < retries + 1) {
                const waitSec = Math.min(retryAfter, 30);
                console.warn(`⏳ [${label}] Rate-limit (429), ${waitSec}s kutilmoqda...`);
                attempt++;
                await sleep(waitSec * 1000);
                continue;
            }

            if (isTransientNetworkError(err) && attempt < retries) {
                attempt++;
                const delayMs = 1500 * attempt;
                console.warn(`🌐 [${label}] Tarmoq xatosi (${err.code || err.name}), ${delayMs}ms dan keyin qayta uriniladi...`);
                await sleep(delayMs);
                continue;
            }

            console.error(`❌ [${label}] Telegram API xatosi:`, getErrorText(err));
            return { ok: false, result: null, blocked: false, notFound: false, ignored: false, error: err };
        }
    }
}

function safeReply(ctx, text, extra) {
    return safeTelegramCall(
        () => ctx.reply(text, extra),
        { ctx, userId: ctx?.from?.id ?? ctx?.chat?.id, label: 'reply' }
    );
}

function safeSendMessage(telegram, chatId, text, extra) {
    return safeTelegramCall(
        () => telegram.sendMessage(chatId, text, extra),
        { userId: chatId, label: 'sendMessage' }
    );
}

function safeSendPhoto(telegram, chatId, photo, extra) {
    return safeTelegramCall(
        () => telegram.sendPhoto(chatId, photo, extra),
        { userId: chatId, label: 'sendPhoto' }
    );
}

function safeSendVideo(telegram, chatId, video, extra) {
    return safeTelegramCall(
        () => telegram.sendVideo(chatId, video, extra),
        { userId: chatId, label: 'sendVideo' }
    );
}

function safeSendDocument(telegram, chatId, document, extra) {
    return safeTelegramCall(
        () => telegram.sendDocument(chatId, document, extra),
        { userId: chatId, label: 'sendDocument' }
    );
}

function safeCopyMessage(telegram, chatId, fromChatId, messageId, extra) {
    return safeTelegramCall(
        () => telegram.copyMessage(chatId, fromChatId, messageId, extra),
        { userId: chatId, label: 'copyMessage' }
    );
}

function safeForwardMessage(telegram, chatId, fromChatId, messageId, extra) {
    return safeTelegramCall(
        () => telegram.forwardMessage(chatId, fromChatId, messageId, extra),
        { userId: chatId, label: 'forwardMessage' }
    );
}

function safeEditMessageText(ctx, text, extra) {
    return safeTelegramCall(
        () => ctx.editMessageText(text, extra),
        { ctx, userId: ctx?.from?.id ?? ctx?.chat?.id, label: 'editMessageText' }
    );
}

function safeEditMessageCaption(ctx, caption, extra) {
    return safeTelegramCall(
        () => ctx.editMessageCaption(caption, extra),
        { ctx, userId: ctx?.from?.id ?? ctx?.chat?.id, label: 'editMessageCaption' }
    );
}

function safeEditMessageReplyMarkup(ctx, markup) {
    return safeTelegramCall(
        () => ctx.editMessageReplyMarkup(markup),
        { ctx, userId: ctx?.from?.id ?? ctx?.chat?.id, label: 'editMessageReplyMarkup' }
    );
}

function safeAnswerCbQuery(ctx, text, extra) {
    return safeTelegramCall(
        () => ctx.answerCbQuery(text, extra),
        { ctx, userId: ctx?.from?.id, markBlocked: false, label: 'answerCbQuery', retries: 0 }
    );
}

function safeGetChatMember(telegram, chatId, userId) {
    return safeTelegramCall(
        () => telegram.getChatMember(chatId, userId),
        { userId, markBlocked: false, label: 'getChatMember', retries: 1 }
    );
}

module.exports = {
    safeTelegramCall,
    safeReply,
    safeSendMessage,
    safeSendPhoto,
    safeSendVideo,
    safeSendDocument,
    safeCopyMessage,
    safeForwardMessage,
    safeEditMessageText,
    safeEditMessageCaption,
    safeEditMessageReplyMarkup,
    safeAnswerCbQuery,
    safeGetChatMember
};
