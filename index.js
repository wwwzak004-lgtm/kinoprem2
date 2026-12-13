require('dotenv').config();

const { initFirebase } = require('./src/config/firebase');
const { startMiniServer, stopMiniServer } = require('./src/services/server');
const { createBot } = require('./src/bot/setupBot');
const { launchBotWithRetry, stopBotSafely } = require('./src/bot/launcher');
const { isBlockedError, isChatNotFoundError, getErrorText } = require('./src/utils/errors');

// ─── Global Process Xatolik Ushlagichlari ─────────────────────────────────────
// Bitta foydalanuvchi xatosi yoki vaqtinchalik tarmoq uzilishi butun Render servisini yiqitmasligi uchun
process.on('unhandledRejection', (reason) => {
    if (isBlockedError(reason) || isChatNotFoundError(reason)) {
        console.warn('⚠️ [unhandledRejection] Foydalanuvchi bloklagan/chat topilmadi:', getErrorText(reason));
        return;
    }
    console.error('🔴 [unhandledRejection]:', reason);
});

process.on('uncaughtException', (err, origin) => {
    if (isBlockedError(err) || isChatNotFoundError(err)) {
        console.warn(`⚠️ [uncaughtException:${origin}] E'tiborsiz Telegram xatosi:`, getErrorText(err));
        return;
    }
    console.error(`🔴 [uncaughtException:${origin}]:`, err);
    // Agar port band bo'lsa (EADDRINUSE), servis qayta ishga tushishi maqsadga muvofiq
    if (err?.code === 'EADDRINUSE') {
        process.exit(1);
    }
});

// ─── Asosiy Ishga Tushirish ───────────────────────────────────────────────────
let miniServer = null;
let bot = null;

async function main() {
    miniServer = startMiniServer();
    initFirebase();

    bot = createBot();

    const shutdown = async (signal) => {
        console.log(`\n🛑 ${signal} signali qabul qilindi, servis yopilmoqda...`);
        stopBotSafely(bot, signal);
        await stopMiniServer(miniServer);
        process.exit(0);
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));

    await launchBotWithRetry(bot);
}

main().catch((err) => {
    console.error('❌ Servisni ishga tushirishda jiddiy xato:', err);
    process.exit(1);
});
