function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeHTML(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function getErrorCode(err) {
    return err?.response?.error_code ?? err?.code ?? null;
}

function getErrorText(err) {
    return String(err?.response?.description || err?.description || err?.message || '');
}

/**
 * Foydalanuvchi botni bloklagan, hisobi o'chirilgan yoki chatdan chiqarilgan holatlar
 */
function isBlockedError(err) {
    if (!err) return false;
    const code = getErrorCode(err);
    const text = getErrorText(err).toLowerCase();

    if (code === 403) return true;

    return (
        text.includes('bot was blocked by the user') ||
        text.includes('user is deactivated') ||
        text.includes('bot was kicked') ||
        text.includes('chat was deleted') ||
        text.includes('forbidden: bot can\'t initiate conversation')
    );
}

/**
 * Chat yoki foydalanuvchi topilmagan (400 Bad Request) holatlar
 */
function isChatNotFoundError(err) {
    if (!err) return false;
    const code = getErrorCode(err);
    const text = getErrorText(err).toLowerCase();

    return (
        code === 400 &&
        (
            text.includes('chat not found') ||
            text.includes('user not found') ||
            text.includes('peer_id_invalid')
        )
    );
}

/**
 * Foydalanuvchi interfeysi uchun xavfsiz, e'tiborsiz qoldiriladigan Telegram xatolari
 */
function isIgnorableTelegramError(err) {
    if (!err) return false;
    const code = getErrorCode(err);
    const text = getErrorText(err).toLowerCase();

    if (code !== 400) return false;

    return (
        text.includes('message is not modified') ||
        text.includes('query is too old') ||
        text.includes('message to edit not found') ||
        text.includes('message can\'t be edited') ||
        text.includes('message to delete not found')
    );
}

/**
 * Telegram API rate-limit (429 Too Many Requests)
 */
function getRetryAfterSeconds(err) {
    const code = getErrorCode(err);
    if (code !== 429) return null;
    const retryAfter = err?.response?.parameters?.retry_after ?? err?.parameters?.retry_after;
    return Number.isFinite(Number(retryAfter)) ? Number(retryAfter) : 5;
}

/**
 * Vaqtinchalik tarmoq uzilishlari (ECONNRESET, ETIMEDOUT, ENOTFOUND, FetchError va h.k.)
 */
function isTransientNetworkError(err) {
    if (!err) return false;
    const code = String(err?.code || err?.errno || err?.cause?.code || '').toUpperCase();
    const name = String(err?.name || '');
    const msg = String(err?.message || '').toLowerCase();

    const networkCodes = new Set([
        'ECONNRESET',
        'ETIMEDOUT',
        'ENOTFOUND',
        'EAI_AGAIN',
        'ECONNREFUSED',
        'EPIPE',
        'EHOSTUNREACH',
        'ENETUNREACH',
        'UND_ERR_SOCKET',
        'UND_ERR_CONNECT_TIMEOUT'
    ]);

    if (networkCodes.has(code)) return true;
    if (name === 'FetchError' || name === 'AbortError') return true;

    return (
        msg.includes('econnreset') ||
        msg.includes('etimedout') ||
        msg.includes('enotfound') ||
        msg.includes('eai_again') ||
        msg.includes('socket hang up') ||
        msg.includes('network timeout') ||
        msg.includes('request to https://api.telegram.org')
    );
}

function isConflictError(err) {
    return getErrorCode(err) === 409;
}

function extractTargetUserId(err, ctx) {
    const payloadChatId = err?.on?.payload?.chat_id ?? err?.on?.payload?.user_id;
    if (payloadChatId !== undefined && payloadChatId !== null) {
        return payloadChatId;
    }
    if (ctx?.from?.id) return ctx.from.id;
    if (ctx?.chat?.id) return ctx.chat.id;
    return null;
}

module.exports = {
    sleep,
    escapeHTML,
    getErrorCode,
    getErrorText,
    isBlockedError,
    isChatNotFoundError,
    isIgnorableTelegramError,
    getRetryAfterSeconds,
    isTransientNetworkError,
    isConflictError,
    extractTargetUserId
};
