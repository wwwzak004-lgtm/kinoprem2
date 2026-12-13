const { Markup } = require('telegraf');
const { ADMIN_ID, TARIFFS } = require('../config/constants');
const { escapeHTML } = require('../utils/errors');
const {
    safeReply,
    safeSendPhoto,
    safeSendDocument,
    safeEditMessageText,
    safeEditMessageReplyMarkup,
    safeAnswerCbQuery
} = require('../utils/telegramSafe');
const { getOrCreateUser, checkUserPremium } = require('../services/userService');
const {
    getUnsubscribedChannels,
    saveJoinRequest,
    getSettings
} = require('../services/subscriptionService');
const {
    getTariffKeyboard,
    getMainMenu,
    getAdminMenu,
    getSubscribeKeyboard
} = require('../keyboards');

async function sendStart(ctx, state) {
    try {
        if (!ctx.from) return;
        const userId = ctx.from.id;
        const userName = ctx.from.first_name || '';

        delete state.userState[userId];
        delete state.adminState[userId];

        const userData = await getOrCreateUser(userId, userName);

        if (userId === ADMIN_ID) {
            return await safeReply(ctx, '🛠 Admin Panelga xush kelibsiz:', getAdminMenu());
        }

        const unsubbed = await getUnsubscribedChannels(ctx);
        if (unsubbed.length > 0) {
            return await safeReply(
                ctx,
                "🔴 Botdan foydalanish uchun quyidagi kanallarga obuna bo'ling:",
                getSubscribeKeyboard(unsubbed)
            );
        }

        const isPremium = await checkUserPremium(userData);
        const statusMsg = isPremium
            ? '✨ <b>Premium obunangiz faol!</b>'
            : "🔓 Siz botga kirdingiz. Kinolarni ko'rish uchun <b>👑 VIP UZB</b> tugmasini bosing.";

        return await safeReply(
            ctx,
            `👋 Xush kelibsiz, <b>${escapeHTML(userName)}</b>!\n\n${statusMsg}`,
            { parse_mode: 'HTML', ...getMainMenu(isPremium) }
        );
    } catch (err) {
        console.error('Start Error:', err);
    }
}

function registerUserHandlers(bot, state) {
    bot.start((ctx) => sendStart(ctx, state));

    bot.on('chat_join_request', async (ctx) => {
        try {
            if (!ctx.from || !ctx.chat) return;
            await saveJoinRequest(ctx.from.id, ctx.chat.id);
        } catch (err) {
            console.error('Join Request Error:', err);
        }
    });

    bot.action('check_sub', async (ctx) => {
        try {
            if (!ctx.from) return;
            const unsubbed = await getUnsubscribedChannels(ctx);

            if (unsubbed.length === 0) {
                const userId = ctx.from.id;
                const userName = ctx.from.first_name || '';
                const userData = await getOrCreateUser(userId, userName);
                const isPremium = await checkUserPremium(userData);

                const statusMsg = isPremium
                    ? '✨ <b>Premium obunangiz faol!</b>'
                    : "🔓 Kinolarni ko'rish uchun <b>👑 VIP UZB</b> tugmasini bosing.";

                await safeEditMessageText(
                    ctx,
                    `✅ <b>Obuna tasdiqlandi!</b>\n\n${statusMsg}`,
                    { parse_mode: 'HTML' }
                );
                await safeReply(
                    ctx,
                    `👋 Xush kelibsiz, <b>${escapeHTML(userName)}</b>!`,
                    { parse_mode: 'HTML', ...getMainMenu(isPremium) }
                );
                await safeAnswerCbQuery(ctx);
            } else {
                const kb = getSubscribeKeyboard(unsubbed);
                await safeEditMessageReplyMarkup(ctx, kb.reply_markup);
                await safeAnswerCbQuery(ctx, "❌ Shartni to'liq bajaring", { show_alert: true });
            }
        } catch (err) {
            console.error('check_sub error:', err);
        }
    });

    bot.hears('👑 VIP UZB', async (ctx) => {
        if (!ctx.from || ctx.from.id === ADMIN_ID) return;
        try {
            const unsubbed = await getUnsubscribedChannels(ctx);
            if (unsubbed.length > 0) {
                return await safeReply(
                    ctx,
                    "⚠️ Avval kanallarga obuna bo'ling:",
                    getSubscribeKeyboard(unsubbed)
                );
            }

            const userData = await getOrCreateUser(ctx.from.id, ctx.from.first_name);
            const isPremium = await checkUserPremium(userData);

            if (isPremium) {
                let expireText = '';
                if (userData.premiumType !== 'vip' && userData.premiumExpiresAt) {
                    const exp = userData.premiumExpiresAt.toDate
                        ? userData.premiumExpiresAt.toDate()
                        : new Date(userData.premiumExpiresAt);
                    expireText = `\n⏳ <b>Muddati:</b> ${exp.toLocaleDateString('uz-UZ')}`;
                }
                return await safeReply(
                    ctx,
                    `👑 <b>Sizning Premium obunangiz allaqachon faol!</b>\n📦 Tarif: ${escapeHTML(TARIFFS[userData.premiumType]?.name || userData.premiumType)}${expireText}`,
                    { parse_mode: 'HTML' }
                );
            }

            return await safeReply(
                ctx,
                `👑 <b>VIP UZB — Premium obuna</b>\n\nPremium obuna orqali:\n✅ Barcha kinolarni cheksiz ko'ring\n✅ Yuqori sifatli kontentga kirish\n\nQuyidagi tariflardan birini tanlang:`,
                { parse_mode: 'HTML', ...getTariffKeyboard() }
            );
        } catch (err) {
            console.error('VIP UZB error:', err);
        }
    });

    bot.hears('🎬 Kinolar katalogi', async (ctx) => {
        if (!ctx.from || ctx.from.id === ADMIN_ID) return;
        try {
            const unsubbed = await getUnsubscribedChannels(ctx);
            if (unsubbed.length > 0) {
                return await safeReply(
                    ctx,
                    "⚠️ Avval kanallarga obuna bo'ling:",
                    getSubscribeKeyboard(unsubbed)
                );
            }

            const userData = await getOrCreateUser(ctx.from.id, ctx.from.first_name);
            const isPremium = await checkUserPremium(userData);

            if (!isPremium) {
                return await safeReply(
                    ctx,
                    "🔒 <b>Kinolar katalogiga kirish uchun Premium obuna kerak!</b>\n\n👑 VIP UZB tugmasini bosib obuna oling:",
                    { parse_mode: 'HTML', ...getTariffKeyboard() }
                );
            }

            const settings = await getSettings();
            const link = settings.mandatoryLink || null;

            if (link) {
                return await safeReply(
                    ctx,
                    `🎬 <b>Kinolar katalogi</b>\n\nQuyidagi havola orqali barcha kinolarni ko'ring:`,
                    {
                        parse_mode: 'HTML',
                        ...Markup.inlineKeyboard([[Markup.button.url("🎬 Kinolarni ko'rish", link)]])
                    }
                );
            }

            return await safeReply(ctx, "❌ Katalog hali ulangan emas. Admin tez orada qo'shadi.");
        } catch (err) {
            console.error('Kinolar error:', err);
        }
    });

    bot.hears("ℹ️ Ma'lumot", async (ctx) => {
        if (!ctx.from || ctx.from.id === ADMIN_ID) return;
        try {
            const userData = await getOrCreateUser(ctx.from.id, ctx.from.first_name);
            const isPremium = await checkUserPremium(userData);

            let premiumInfo = '❌ Faol emas';
            if (isPremium) {
                if (userData.premiumType === 'vip') {
                    premiumInfo = '👑 VIP (Cheksiz)';
                } else {
                    const exp = userData.premiumExpiresAt?.toDate
                        ? userData.premiumExpiresAt.toDate()
                        : (userData.premiumExpiresAt ? new Date(userData.premiumExpiresAt) : null);
                    premiumInfo = `✅ ${TARIFFS[userData.premiumType]?.name || userData.premiumType} (${exp ? exp.toLocaleDateString('uz-UZ') : '-'})`;
                }
            }

            await safeReply(
                ctx,
                `ℹ️ <b>Profil ma'lumotlari</b>\n\n` +
                `👤 <b>Ism:</b> ${escapeHTML(ctx.from.first_name || '')}\n` +
                `🆔 <b>ID:</b> <code>${ctx.from.id}</code>\n` +
                `👑 <b>Premium:</b> ${premiumInfo}`,
                { parse_mode: 'HTML' }
            );
        } catch (err) {
            console.error('Info error:', err);
        }
    });

    bot.hears('🔍 Qidirish', async (ctx) => {
        if (!ctx.from || ctx.from.id === ADMIN_ID) return;
        try {
            const userData = await getOrCreateUser(ctx.from.id, ctx.from.first_name);
            const isPremium = await checkUserPremium(userData);

            if (!isPremium) {
                return await safeReply(
                    ctx,
                    '🔒 Qidirish faqat Premium foydalanuvchilar uchun!\n\n👑 VIP UZB tugmasini bosib obuna oling.'
                );
            }

            state.userState[ctx.from.id] = { step: 'searching' };
            await safeReply(ctx, '🔍 Qidiriladigan kino nomini yuboring:');
        } catch (err) {
            console.error('Search error:', err);
        }
    });

    bot.action(/^tariff_(.+)$/, async (ctx) => {
        try {
            if (!ctx.from) return;
            const tariffKey = ctx.match[1];
            const tariff = TARIFFS[tariffKey];
            if (!tariff) {
                return await safeAnswerCbQuery(ctx, 'Xatolik: Tarif topilmadi.');
            }

            state.userState[ctx.from.id] = { step: 'selected_tariff', tariff: tariffKey };

            const settings = await getSettings();
            const cardDetails = settings.cardDetails || '8600 0000 0000 0000 (Admin)';

            const text =
                `💳 <b>To'lov ma'lumotlari</b>\n\n` +
                `📦 <b>Tarif:</b> ${escapeHTML(tariff.name)}\n` +
                `💵 <b>Summa:</b> ${escapeHTML(tariff.price)}\n\n` +
                `💳 <b>Karta:</b> <code>${escapeHTML(cardDetails)}</code>\n\n` +
                `⚠️ To'lovdan so'ng <i>"💳 Chek yuborish"</i> tugmasini bosib, chek rasmini yuboring.`;

            await safeEditMessageText(ctx, text, {
                parse_mode: 'HTML',
                ...Markup.inlineKeyboard([
                    [Markup.button.callback('💳 Chek yuborish', `send_receipt_${tariffKey}`)],
                    [Markup.button.callback('⬅️ Orqaga', 'back_to_tariffs')]
                ])
            });
            await safeAnswerCbQuery(ctx);
        } catch (err) {
            console.error('Tariff action error:', err);
        }
    });

    bot.action('back_to_tariffs', async (ctx) => {
        try {
            if (!ctx.from) return;
            delete state.userState[ctx.from.id];
            await safeEditMessageText(ctx, '👑 <b>VIP UZB</b> — tarifni tanlang:', {
                parse_mode: 'HTML',
                ...getTariffKeyboard()
            });
            await safeAnswerCbQuery(ctx);
        } catch (err) {
            console.error('back_to_tariffs error:', err);
        }
    });

    bot.action(/^send_receipt_(.+)$/, async (ctx) => {
        try {
            if (!ctx.from) return;
            const tariffKey = ctx.match[1];
            state.userState[ctx.from.id] = { step: 'awaiting_receipt', tariff: tariffKey };
            await safeReply(ctx, "📸 To'lov cheki rasmini yuboring:");
            await safeAnswerCbQuery(ctx);
        } catch (err) {
            console.error('Send receipt error:', err);
        }
    });
}

async function handleUserMessage(ctx, state) {
    const userId = ctx.from.id;
    const message = ctx.message;
    const text = message.text;

    if (state.userState[userId]?.step === 'awaiting_receipt') {
        const isPhoto = message.photo?.length > 0;
        const isDocument = message.document?.mime_type?.startsWith('image/');

        if (!isPhoto && !isDocument) {
            return await safeReply(ctx, '⚠️ Faqat rasm (chek skrinshoti) yuboring!');
        }

        const tariffKey = state.userState[userId].tariff;
        const tariff = TARIFFS[tariffKey] || { name: "Noma'lum", price: '-' };
        const uName = ctx.from.first_name || '';
        const uUsername = ctx.from.username ? `@${ctx.from.username}` : 'Mavjud emas';

        const caption =
            `📥 <b>YANGI TO'LOV CHEKI!</b>\n\n` +
            `👤 <b>Ism:</b> ${escapeHTML(uName)}\n` +
            `🆔 <b>ID:</b> <code>${userId}</code>\n` +
            `🏷 <b>Username:</b> ${escapeHTML(uUsername)}\n` +
            `📦 <b>Tarif:</b> ${escapeHTML(tariff.name)}\n` +
            `💵 <b>Summa:</b> ${escapeHTML(tariff.price)}`;

        const keyboard = Markup.inlineKeyboard([[
            Markup.button.callback('✅ Tasdiqlash', `approve_${userId}_${tariffKey}`),
            Markup.button.callback('❌ Rad etish', `reject_${userId}`)
        ]]);

        const sendRes = isPhoto
            ? await safeSendPhoto(
                ctx.telegram,
                ADMIN_ID,
                message.photo[message.photo.length - 1].file_id,
                { caption, parse_mode: 'HTML', ...keyboard }
            )
            : await safeSendDocument(
                ctx.telegram,
                ADMIN_ID,
                message.document.file_id,
                { caption, parse_mode: 'HTML', ...keyboard }
            );

        if (!sendRes.ok) {
            return await safeReply(ctx, "❌ Xatolik yuz berdi. Qaytadan urinib ko'ring.");
        }

        delete state.userState[userId];
        return await safeReply(
            ctx,
            '✅ Chekingiz adminga yuborildi! Admin tekshirib obunani faollashtirgach xabar keladi.'
        );
    }

    if (state.userState[userId]?.step === 'searching' && text) {
        delete state.userState[userId];
        const settings = await getSettings();
        const link = settings.mandatoryLink || null;

        if (link) {
            return await safeReply(
                ctx,
                `🔍 "<b>${escapeHTML(text)}</b>" bo'yicha natijalar:\n\n${link}`,
                { parse_mode: 'HTML' }
            );
        }

        return await safeReply(ctx, '❌ Katalog hali ulangan emas.');
    }
}

module.exports = {
    registerUserHandlers,
    handleUserMessage
};
