const { Markup } = require('telegraf');
const { admin, getDb } = require('../config/firebase');
const { ADMIN_ID, TARIFFS, USERS_COL } = require('../config/constants');
const { escapeHTML, sleep } = require('../utils/errors');
const {
    safeReply,
    safeSendMessage,
    safeCopyMessage,
    safeForwardMessage,
    safeEditMessageText,
    safeEditMessageCaption,
    safeAnswerCbQuery
} = require('../utils/telegramSafe');
const { setUserPremium, getStats } = require('../services/userService');
const {
    getChannels,
    addChannel,
    deleteChannel,
    getSettings,
    updateSettings
} = require('../services/subscriptionService');
const { getMainMenu } = require('../keyboards');

async function broadcast(telegram, adminChatId, fromChatId, msgId, isForward, kb = null) {
    try {
        const db = getDb();
        const usersSnap = await db.collection(USERS_COL).get();
        const users = usersSnap.docs.map((doc) => doc.data());

        const activeUsers = users.filter((u) => !u.blocked && u.status !== 'blocked');
        const skippedBlocked = users.length - activeUsers.length;

        await safeSendMessage(
            telegram,
            adminChatId,
            `🚀 ${activeUsers.length} ta faol foydalanuvchiga yuborish boshlandi...` +
            (skippedBlocked > 0 ? `\n⏭ Oldindan bloklaganlar o'tkazib yuborildi: ${skippedBlocked}` : '')
        );

        let count = 0;
        let blocked = 0;
        let failed = 0;

        for (const u of activeUsers) {
            const res = isForward
                ? await safeForwardMessage(telegram, u.userId, fromChatId, msgId)
                : await safeCopyMessage(telegram, u.userId, fromChatId, msgId, kb || undefined);

            if (res.ok) {
                count++;
                if (count % 25 === 0) {
                    await sleep(1000);
                }
            } else if (res.blocked || res.notFound) {
                blocked++;
            } else {
                failed++;
            }
        }

        await safeSendMessage(
            telegram,
            adminChatId,
            `✅ Tugatildi!\n✅ Yetkazildi: ${count}\n🚫 Bloklagan (yangi): ${blocked}` +
            (failed > 0 ? `\n⚠️ Boshqa xatolar: ${failed}` : '')
        );
    } catch (err) {
        console.error('Broadcast Error:', err);
        await safeSendMessage(telegram, adminChatId, `❌ Xabar yuborishda xato yuz berdi: ${err.message}`);
    }
}

function startBroadcastInBackground(ctx, msgId, isForward, kb = null) {
    broadcast(ctx.telegram, ctx.chat.id, ctx.from.id, msgId, isForward, kb).catch((err) => {
        console.error('Background broadcast error:', err);
    });
}

function registerAdminHandlers(bot, state) {
    bot.action(/^approve_(\d+)_(.+)$/, async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const targetUserId = Number.parseInt(ctx.match[1], 10);
            const tariffKey = ctx.match[2];
            const tariff = TARIFFS[tariffKey];

            if (!tariff) {
                return await safeAnswerCbQuery(ctx, 'Xato: Tarif topilmadi');
            }

            let expiresAt = null;
            if (tariff.days) {
                expiresAt = admin.firestore.Timestamp.fromDate(
                    new Date(Date.now() + tariff.days * 24 * 60 * 60 * 1000)
                );
            }

            await setUserPremium(targetUserId, tariffKey, expiresAt);
            await safeAnswerCbQuery(ctx, '✅ Obuna faollashtirildi!');

            const orig = ctx.callbackQuery?.message?.caption || ctx.callbackQuery?.message?.text || '';
            await safeEditMessageCaption(
                ctx,
                `${orig}\n\n✅ <b>TO'LOV TASDIQLANDI!</b>`,
                { parse_mode: 'HTML' }
            );

            const notifyRes = await safeSendMessage(
                ctx.telegram,
                targetUserId,
                `🎉 <b>To'lovingiz tasdiqlandi!</b>\n\n✨ <b>${escapeHTML(tariff.name)}</b> Premium obunangiz faollashtirildi!\n\n🎬 Kinolar katalogini ochish uchun pastdagi tugmani bosing:`,
                { parse_mode: 'HTML', ...getMainMenu(true) }
            );

            if (notifyRes.blocked) {
                await safeReply(ctx, `⚠️ Obuna faollashtirildi, lekin foydalanuvchi (${targetUserId}) botni bloklagan.`);
            }
        } catch (err) {
            console.error('Approve error:', err);
        }
    });

    bot.action(/^reject_(\d+)$/, async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const targetUserId = Number.parseInt(ctx.match[1], 10);
            await safeAnswerCbQuery(ctx, '❌ Rad etildi.');

            const orig = ctx.callbackQuery?.message?.caption || ctx.callbackQuery?.message?.text || '';
            await safeEditMessageCaption(
                ctx,
                `${orig}\n\n❌ <b>TO'LOV RAD ETILDI.</b>`,
                { parse_mode: 'HTML' }
            );

            await safeSendMessage(
                ctx.telegram,
                targetUserId,
                `❌ <b>To'lov chekingiz rad etildi.</b>\n\nQayta to'lov qilib chek yuborishingiz yoki adminga murojaat qilishingiz mumkin.`,
                { parse_mode: 'HTML' }
            );
        } catch (err) {
            console.error('Reject error:', err);
        }
    });

    bot.hears('📊 Statistika', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const stats = await getStats();
            await safeReply(
                ctx,
                `📊 <b>Bot statistikasi:</b>\n\n` +
                `👤 Jami foydalanuvchilar: ${stats.total}\n` +
                `👑 Premium: ${stats.premium}\n` +
                `✅ Faol (24s): ${stats.active}\n` +
                `🚫 Bloklaganlar: ${stats.blocked}\n` +
                `📢 Kanallar: ${stats.channels}`,
                { parse_mode: 'HTML' }
            );
        } catch (err) {
            console.error('Statistika error:', err);
            await safeReply(ctx, '❌ Statistikani olishda xatolik yuz berdi.');
        }
    });

    bot.hears("➕ Kanal qo'shish", async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        state.adminState[ctx.from.id] = { step: 'add_ch_id' };
        await safeReply(ctx, 'Kanal ID raqamini yuboring (-100...):');
    });

    bot.hears('🗑 Kanallarni boshqarish', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const channels = await getChannels();
            if (channels.length === 0) {
                return await safeReply(ctx, 'Hech qanday kanal ulanmagan.');
            }
            for (const ch of channels) {
                await safeReply(
                    ctx,
                    `${ch.name}\nID: ${ch.channelId}\nLink: ${ch.link}`,
                    Markup.inlineKeyboard([[Markup.button.callback("❌ O'chirish", `del_${ch.docId}`)]])
                );
            }
        } catch (err) {
            console.error('Channels list error:', err);
            await safeReply(ctx, "❌ Kanallar ro'yxatini olishda xato yuz berdi.");
        }
    });

    bot.action(/^del_(.+)$/, async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            await deleteChannel(ctx.match[1]);
            await safeAnswerCbQuery(ctx, "O'chirildi!");
            await safeEditMessageText(ctx, "🗑 Kanal o'chirildi.");
        } catch (err) {
            console.error('Delete channel error:', err);
            await safeAnswerCbQuery(ctx, "Xatolik yuz berdi.");
        }
    });

    bot.hears('💳 Karta raqami', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const settings = await getSettings();
            const card = settings.cardDetails || '8600 0000 0000 0000';
            state.adminState[ctx.from.id] = { step: 'set_card_details' };
            await safeReply(ctx, `Hozirgi karta: ${card}\n\nYangi karta raqamini yuboring:`);
        } catch (err) {
            console.error('Card settings error:', err);
        }
    });

    bot.hears('🔗 Majburiy Link', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        try {
            const settings = await getSettings();
            const link = settings.mandatoryLink || "O'rnatilmagan";
            state.adminState[ctx.from.id] = { step: 'set_mandatory_link' };
            await safeReply(ctx, `Hozirgi link: ${link}\n\nYangi linkni yuboring:`);
        } catch (err) {
            console.error('Link settings error:', err);
        }
    });

    bot.hears('📢 Xabar yuborish', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        await safeReply(
            ctx,
            'Xabar turini tanlang:',
            Markup.inlineKeyboard([
                [Markup.button.callback('📝 Oddiy xabar', 'msg_simple')],
                [Markup.button.callback('🔄 Forward', 'msg_forward')]
            ])
        );
    });

    bot.action('msg_simple', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        state.adminState[ctx.from.id] = { step: 'ad_content' };
        await safeAnswerCbQuery(ctx);
        await safeReply(ctx, 'Xabarni yuboring:');
    });

    bot.action('msg_forward', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        state.adminState[ctx.from.id] = { step: 'ad_forward' };
        await safeAnswerCbQuery(ctx);
        await safeReply(ctx, 'Forward uchun xabarni yuboring:');
    });

    bot.action('btn_yes', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        if (!state.adminState[ctx.from.id]) {
            return await safeAnswerCbQuery(ctx, 'Sessiya eskirgan.');
        }
        state.adminState[ctx.from.id].step = 'ad_btn_data';
        await safeAnswerCbQuery(ctx);
        await safeReply(ctx, 'Tugma formatini yuboring: <code>Nomi | Link</code>', { parse_mode: 'HTML' });
    });

    bot.action('btn_no', async (ctx) => {
        if (ctx.from?.id !== ADMIN_ID) return;
        const adState = state.adminState[ctx.from.id];
        if (!adState) {
            return await safeAnswerCbQuery(ctx, 'Sessiya eskirgan.');
        }
        delete state.adminState[ctx.from.id];
        await safeAnswerCbQuery(ctx, 'Yuborish boshlandi!');
        startBroadcastInBackground(ctx, adState.msg.message_id, false);
    });
}

async function handleAdminMessage(ctx, state) {
    const userId = ctx.from.id;
    if (userId !== ADMIN_ID || !state.adminState[userId]) {
        return false;
    }

    const adState = state.adminState[userId];
    const message = ctx.message;
    const text = message.text;

    if (adState.step === 'add_ch_id') {
        state.adminState[userId] = { step: 'add_ch_link', id: text };
        await safeReply(ctx, 'Kanal linki (https://t.me/...):');
        return true;
    }

    if (adState.step === 'add_ch_link') {
        state.adminState[userId] = { step: 'add_ch_name', id: adState.id, link: text };
        await safeReply(ctx, 'Tugma uchun nom:');
        return true;
    }

    if (adState.step === 'add_ch_name') {
        await addChannel({ channelId: adState.id, link: adState.link, name: text });
        delete state.adminState[userId];
        await safeReply(ctx, "✅ Kanal qo'shildi!");
        return true;
    }

    if (adState.step === 'set_card_details') {
        await updateSettings({ cardDetails: text });
        delete state.adminState[userId];
        await safeReply(ctx, '✅ Karta yangilandi!');
        return true;
    }

    if (adState.step === 'set_mandatory_link') {
        await updateSettings({ mandatoryLink: text });
        delete state.adminState[userId];
        await safeReply(ctx, '✅ Link yangilandi!');
        return true;
    }

    if (adState.step === 'ad_content') {
        state.adminState[userId] = { step: 'ad_btn_ask', msg: message };
        await safeReply(
            ctx,
            "Tugma qo'shilsinmi?",
            Markup.inlineKeyboard([
                [Markup.button.callback('✅ Ha', 'btn_yes'), Markup.button.callback("❌ Yo'q", 'btn_no')]
            ])
        );
        return true;
    }

    if (adState.step === 'ad_btn_data') {
        const parts = text ? text.split('|') : [];
        if (parts.length < 2) {
            await safeReply(ctx, 'Format: Nomi | Link');
            return true;
        }
        const kb = Markup.inlineKeyboard([[Markup.button.url(parts[0].trim(), parts[1].trim())]]);
        const msgId = adState.msg.message_id;
        delete state.adminState[userId];
        startBroadcastInBackground(ctx, msgId, false, kb);
        return true;
    }

    if (adState.step === 'ad_forward') {
        const msgId = message.message_id;
        delete state.adminState[userId];
        startBroadcastInBackground(ctx, msgId, true);
        return true;
    }

    return false;
}

module.exports = {
    registerAdminHandlers,
    handleAdminMessage,
    broadcast
};
