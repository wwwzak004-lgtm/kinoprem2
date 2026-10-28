const { Telegraf, Markup } = require('telegraf');
const admin = require('firebase-admin');
const http = require('http');
require('dotenv').config();

// 1. Render Mini-Server
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200);
    res.end("Bot is running...");
}).listen(port, "0.0.0.0", () => {
    console.log(`📡 Mini-server ${port}-portda ishlamoqda`);
});

// 2. Firebase Initialization
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();
console.log("✅ Firebase Firestore ulandi");

// 3. Firestore Collection nomlari
const USERS_COL    = 'users';
const CHANNELS_COL = 'channels';
const REQUESTS_COL = 'requests';
const CONFIG_COL   = 'config';

const bot      = new Telegraf(process.env.BOT_TOKEN);
const ADMIN_ID = parseInt(process.env.ADMIN_ID);

let adminState = {};
let userState  = {};

// Tariflar
const TARIFFS = {
    '1_week' : { name: '1-haftalik',          price: "15 000 so'm", days: 7    },
    '1_month': { name: '1-oylik',             price: "35 000 so'm", days: 30   },
    'vip'    : { name: 'VIP-tarif (Cheksiz)', price: "45 000 so'm", days: null }
};

// ─── Yordamchi funksiyalar ───────────────────────────────────────────────────

async function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

function escapeHTML(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

async function getOrCreateUser(userId, firstName) {
    const ref = db.collection(USERS_COL).doc(String(userId));
    const doc = await ref.get();
    const now = admin.firestore.Timestamp.now();
    if (!doc.exists) {
        await ref.set({
            userId, name: firstName || '', status: 'active',
            isPremium: false, premiumExpiresAt: null, premiumType: null,
            createdAt: now, lastActive: now
        });
        return (await ref.get()).data();
    }
    await ref.update({ name: firstName || '', lastActive: now });
    return doc.data();
}

async function getUnsubscribedChannels(ctx) {
    const userId   = ctx.from.id;
    const snapshot = await db.collection(CHANNELS_COL).get();
    const channels = snapshot.docs.map(d => d.data());
    const result   = [];

    for (const ch of channels) {
        try {
            const member   = await ctx.telegram.getChatMember(ch.channelId, userId);
            const isMember = ['member', 'administrator', 'creator'].includes(member.status);
            if (!isMember) {
                const req = await db.collection(REQUESTS_COL)
                    .where('userId', '==', userId)
                    .where('channelId', '==', String(ch.channelId))
                    .limit(1).get();
                if (req.empty) result.push(ch);
            }
        } catch {
            const req = await db.collection(REQUESTS_COL)
                .where('userId', '==', userId)
                .where('channelId', '==', String(ch.channelId))
                .limit(1).get();
            if (req.empty) result.push(ch);
        }
    }
    return result;
}

async function checkUserPremium(userData) {
    if (!userData || !userData.isPremium) return false;
    if (userData.premiumType === 'vip') return true;
    if (userData.premiumExpiresAt) {
        const exp = userData.premiumExpiresAt.toDate
            ? userData.premiumExpiresAt.toDate()
            : new Date(userData.premiumExpiresAt);
        if (exp > new Date()) return true;
    }
    await db.collection(USERS_COL).doc(String(userData.userId)).update({
        isPremium: false, premiumType: null, premiumExpiresAt: null
    });
    return false;
}

// ─── Klaviaturalar ───────────────────────────────────────────────────────────

function getTariffKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("⏳ 1-haftalik — 15 000 so'm",          'tariff_1_week')],
        [Markup.button.callback("📅 1-oylik — 35 000 so'm",             'tariff_1_month')],
        [Markup.button.callback("👑 VIP-tarif (Cheksiz) — 45 000 so'm", 'tariff_vip')]
    ]);
}

// Asosiy menyu (foydalanuvchi uchun)
function getMainMenu(isPremium) {
    if (isPremium) {
        return Markup.keyboard([
            ['🎬 Kinolar katalogi', '🔍 Qidirish'],
            ['👑 VIP UZB',          'ℹ️ Ma\'lumot']
        ]).resize();
    }
    return Markup.keyboard([
        ['🎬 Kinolar katalogi'],
        ['👑 VIP UZB',    'ℹ️ Ma\'lumot']
    ]).resize();
}

// ─── /start ──────────────────────────────────────────────────────────────────

async function sendStart(ctx) {
    try {
        const userId   = ctx.from.id;
        const userName = ctx.from.first_name || '';
        const userData = await getOrCreateUser(userId, userName);

        // Admin paneli
        if (userId === ADMIN_ID) {
            return ctx.reply("🛠 Admin Panelga xush kelibsiz:", Markup.keyboard([
                ['📊 Statistika',         '📢 Xabar yuborish'],
                ["➕ Kanal qo'shish",     '🗑 Kanallarni boshqarish'],
                ['💳 Karta raqami',       '🔗 Majburiy Link']
            ]).resize());
        }

        // Majburiy kanallarni tekshirish
        const unsubbed = await getUnsubscribedChannels(ctx);
        if (unsubbed.length > 0) {
            const buttons = unsubbed.map(l => [Markup.button.url(l.name, l.link)]);
            buttons.push([Markup.button.callback("✅ Obunani tekshirish", "check_sub")]);
            return ctx.reply(
                "🔴 Botdan foydalanish uchun quyidagi kanallarga obuna bo'ling:",
                Markup.inlineKeyboard(buttons)
            );
        }

        // Barcha kanallarga obuna bo'lgan — asosiy menyu
        const isPremium = await checkUserPremium(userData);
        const statusMsg = isPremium
            ? `✨ <b>Premium obunangiz faol!</b>`
            : `🔓 Siz botga kirdingiz. Kinolarni ko'rish uchun <b>👑 VIP UZB</b> tugmasini bosing.`;

        return ctx.reply(
            `👋 Xush kelibsiz, <b>${escapeHTML(userName)}</b>!\n\n${statusMsg}`,
            { parse_mode: 'HTML', ...getMainMenu(isPremium) }
        );
    } catch (e) { console.error("Start Error:", e); }
}

bot.start(sendStart);

// ─── Zayavkalar ──────────────────────────────────────────────────────────────

bot.on('chat_join_request', async (ctx) => {
    try {
        const userId    = ctx.from.id;
        const channelId = ctx.chat.id.toString();
        await db.collection(REQUESTS_COL).doc(`${userId}_${channelId}`).set(
            { userId, channelId, timestamp: admin.firestore.Timestamp.now() },
            { merge: true }
        );
    } catch (e) { console.error("Join Request Error:", e); }
});

// ─── Obunani tekshirish ───────────────────────────────────────────────────────

bot.action('check_sub', async (ctx) => {
    try {
        const unsubbed = await getUnsubscribedChannels(ctx);
        if (unsubbed.length === 0) {
            const userId   = ctx.from.id;
            const userName = ctx.from.first_name || '';
            const doc      = await db.collection(USERS_COL).doc(String(userId)).get();
            const userData = doc.data();
            const isPremium = await checkUserPremium(userData);

            const statusMsg = isPremium
                ? `✨ <b>Premium obunangiz faol!</b>`
                : `🔓 Kinolarni ko'rish uchun <b>👑 VIP UZB</b> tugmasini bosing.`;

            await ctx.editMessageText(`✅ <b>Obuna tasdiqlandi!</b>\n\n${statusMsg}`, { parse_mode: 'HTML' });
            await ctx.reply(
                `👋 Xush kelibsiz, <b>${escapeHTML(userName)}</b>!`,
                { parse_mode: 'HTML', ...getMainMenu(isPremium) }
            );
        } else {
            const buttons = unsubbed.map(l => [Markup.button.url(l.name, l.link)]);
            buttons.push([Markup.button.callback("✅ Obunani tekshirish", "check_sub")]);
            try { await ctx.editMessageReplyMarkup({ inline_keyboard: buttons }); } catch {}
            await ctx.answerCbQuery("❌ Shartni to'liq bajaring", { show_alert: true });
        }
    } catch (e) { console.error("check_sub error:", e); }
});

// ─── 👑 VIP UZB tugmasi ──────────────────────────────────────────────────────

bot.hears('👑 VIP UZB', async (ctx) => {
    if (ctx.from.id === ADMIN_ID) return;
    try {
        const unsubbed = await getUnsubscribedChannels(ctx);
        if (unsubbed.length > 0) {
            const buttons = unsubbed.map(l => [Markup.button.url(l.name, l.link)]);
            buttons.push([Markup.button.callback("✅ Obunani tekshirish", "check_sub")]);
            return ctx.reply("⚠️ Avval kanallarga obuna bo'ling:", Markup.inlineKeyboard(buttons));
        }

        const doc = await db.collection(USERS_COL).doc(String(ctx.from.id)).get();
        const isPremium = await checkUserPremium(doc.data());

        if (isPremium) {
            const data = doc.data();
            let expireText = '';
            if (data.premiumType !== 'vip' && data.premiumExpiresAt) {
                const exp = data.premiumExpiresAt.toDate();
                expireText = `\n⏳ <b>Muddati:</b> ${exp.toLocaleDateString('uz-UZ')}`;
            }
            return ctx.reply(
                `👑 <b>Sizning Premium obunangiz allaqachon faol!</b>\n📦 Tarif: ${escapeHTML(TARIFFS[data.premiumType]?.name || data.premiumType)}${expireText}`,
                { parse_mode: 'HTML' }
            );
        }

        return ctx.reply(
            `👑 <b>VIP UZB — Premium obuna</b>\n\nPremium obuna orqali:\n✅ Barcha kinolarni cheksiz ko'ring\n✅ Yuqori sifatli kontentga kirish\n\nQuyidagi tariflardan birini tanlang:`,
            { parse_mode: 'HTML', ...getTariffKeyboard() }
        );
    } catch (e) { console.error("VIP UZB error:", e); }
});

// ─── 🎬 Kinolar katalogi ──────────────────────────────────────────────────────

bot.hears('🎬 Kinolar katalogi', async (ctx) => {
    if (ctx.from.id === ADMIN_ID) return;
    try {
        const unsubbed = await getUnsubscribedChannels(ctx);
        if (unsubbed.length > 0) {
            const buttons = unsubbed.map(l => [Markup.button.url(l.name, l.link)]);
            buttons.push([Markup.button.callback("✅ Obunani tekshirish", "check_sub")]);
            return ctx.reply("⚠️ Avval kanallarga obuna bo'ling:", Markup.inlineKeyboard(buttons));
        }

        const doc = await db.collection(USERS_COL).doc(String(ctx.from.id)).get();
        const isPremium = await checkUserPremium(doc.data());

        if (!isPremium) {
            return ctx.reply(
                "🔒 <b>Kinolar katalogiga kirish uchun Premium obuna kerak!</b>\n\n👑 VIP UZB tugmasini bosib obuna oling:",
                { parse_mode: 'HTML', ...getTariffKeyboard() }
            );
        }

        const configDoc = await db.collection(CONFIG_COL).doc('settings').get();
        const link = configDoc.exists ? configDoc.data().mandatoryLink : null;

        if (link) {
            return ctx.reply(
                `🎬 <b>Kinolar katalogi</b>\n\nQuyidagi havola orqali barcha kinolarni ko'ring:`,
                { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.url("🎬 Kinolarni ko'rish", link)]]) }
            );
        } else {
            return ctx.reply("❌ Katalog hali ulangan emas. Admin tez orada qo'shadi.");
        }
    } catch (e) { console.error("Kinolar error:", e); }
});

// ─── ℹ️ Ma'lumot ──────────────────────────────────────────────────────────────

bot.hears("ℹ️ Ma'lumot", async (ctx) => {
    if (ctx.from.id === ADMIN_ID) return;
    try {
        const doc = await db.collection(USERS_COL).doc(String(ctx.from.id)).get();
        const userData = doc.data();
        const isPremium = await checkUserPremium(userData);

        let premiumInfo = '❌ Faol emas';
        if (isPremium) {
            if (userData.premiumType === 'vip') {
                premiumInfo = '👑 VIP (Cheksiz)';
            } else {
                const exp = userData.premiumExpiresAt?.toDate();
                premiumInfo = `✅ ${TARIFFS[userData.premiumType]?.name} (${exp?.toLocaleDateString('uz-UZ')})`;
            }
        }

        ctx.reply(
            `ℹ️ <b>Profil ma'lumotlari</b>\n\n` +
            `👤 <b>Ism:</b> ${escapeHTML(ctx.from.first_name || '')}\n` +
            `🆔 <b>ID:</b> <code>${ctx.from.id}</code>\n` +
            `👑 <b>Premium:</b> ${premiumInfo}`,
            { parse_mode: 'HTML' }
        );
    } catch (e) { console.error("Info error:", e); }
});

// ─── 🔍 Qidirish ──────────────────────────────────────────────────────────────

bot.hears('🔍 Qidirish', async (ctx) => {
    if (ctx.from.id === ADMIN_ID) return;
    try {
        const doc = await db.collection(USERS_COL).doc(String(ctx.from.id)).get();
        const isPremium = await checkUserPremium(doc.data());
        if (!isPremium) {
            return ctx.reply("🔒 Qidirish faqat Premium foydalanuvchilar uchun!\n\n👑 VIP UZB tugmasini bosib obuna oling.");
        }
        userState[ctx.from.id] = { step: 'searching' };
        ctx.reply("🔍 Qidiriladigan kino nomini yuboring:");
    } catch (e) { console.error("Search error:", e); }
});

// ─── Tarif tanlash (inline) ───────────────────────────────────────────────────

bot.action(/^tariff_(.+)$/, async (ctx) => {
    try {
        const tariffKey = ctx.match[1];
        const tariff    = TARIFFS[tariffKey];
        if (!tariff) return ctx.answerCbQuery("Xatolik: Tarif topilmadi.");

        userState[ctx.from.id] = { step: 'selected_tariff', tariff: tariffKey };

        const configDoc    = await db.collection(CONFIG_COL).doc('settings').get();
        const cardDetails  = configDoc.exists && configDoc.data().cardDetails
            ? configDoc.data().cardDetails
            : '8600 0000 0000 0000 (Admin)';

        const text =
            `💳 <b>To'lov ma'lumotlari</b>\n\n` +
            `📦 <b>Tarif:</b> ${escapeHTML(tariff.name)}\n` +
            `💵 <b>Summa:</b> ${escapeHTML(tariff.price)}\n\n` +
            `💳 <b>Karta:</b> <code>${escapeHTML(cardDetails)}</code>\n\n` +
            `⚠️ To'lovdan so'ng <i>"💳 Chek yuborish"</i> tugmasini bosib, chek rasmini yuboring.`;

        await ctx.editMessageText(text, {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([
                [Markup.button.callback("💳 Chek yuborish", `send_receipt_${tariffKey}`)],
                [Markup.button.callback("⬅️ Orqaga",        "back_to_tariffs")]
            ])
        });
        await ctx.answerCbQuery();
    } catch (e) { console.error("Tariff action error:", e); }
});

bot.action('back_to_tariffs', async (ctx) => {
    try {
        delete userState[ctx.from.id];
        await ctx.editMessageText("👑 <b>VIP UZB</b> — tarifni tanlang:", {
            parse_mode: 'HTML', ...getTariffKeyboard()
        });
        await ctx.answerCbQuery();
    } catch (e) { }
});

bot.action(/^send_receipt_(.+)$/, async (ctx) => {
    try {
        const tariffKey = ctx.match[1];
        userState[ctx.from.id] = { step: 'awaiting_receipt', tariff: tariffKey };
        await ctx.reply("📸 To'lov cheki rasmini yuboring:");
        await ctx.answerCbQuery();
    } catch (e) { console.error("Send receipt error:", e); }
});

// ─── Admin tasdiqlash / rad etish ────────────────────────────────────────────

bot.action(/^approve_(\d+)_(.+)$/, async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    try {
        const targetUserId = parseInt(ctx.match[1]);
        const tariffKey    = ctx.match[2];
        const tariff       = TARIFFS[tariffKey];
        if (!tariff) return ctx.answerCbQuery("Xato: Tarif topilmadi");

        let expiresAt = null;
        if (tariff.days) {
            expiresAt = admin.firestore.Timestamp.fromDate(
                new Date(Date.now() + tariff.days * 24 * 60 * 60 * 1000)
            );
        }

        await db.collection(USERS_COL).doc(String(targetUserId)).update({
            isPremium: true, premiumType: tariffKey, premiumExpiresAt: expiresAt
        });

        await ctx.answerCbQuery("✅ Obuna faollashtirildi!");
        const orig = ctx.callbackQuery.message.caption || ctx.callbackQuery.message.text || '';
        await ctx.editMessageCaption(orig + `\n\n✅ <b>TO'LOV TASDIQLANDI!</b>`, { parse_mode: 'HTML' });

        try {
            await ctx.telegram.sendMessage(
                targetUserId,
                `🎉 <b>To'lovingiz tasdiqlandi!</b>\n\n✨ <b>${escapeHTML(tariff.name)}</b> Premium obunangiz faollashtirildi!\n\n🎬 Kinolar katalogini ochish uchun pastdagi tugmani bosing:`,
                { parse_mode: 'HTML', ...Markup.keyboard([['🎬 Kinolar katalogi', '🔍 Qidirish'], ['👑 VIP UZB', "ℹ️ Ma'lumot"]]).resize() }
            );
        } catch (err) { console.error("User notify error:", err.message); }
    } catch (e) { console.error("Approve error:", e); }
});

bot.action(/^reject_(\d+)$/, async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    try {
        const targetUserId = parseInt(ctx.match[1]);
        await ctx.answerCbQuery("❌ Rad etildi.");
        const orig = ctx.callbackQuery.message.caption || ctx.callbackQuery.message.text || '';
        await ctx.editMessageCaption(orig + `\n\n❌ <b>TO'LOV RAD ETILDI.</b>`, { parse_mode: 'HTML' });
        try {
            await ctx.telegram.sendMessage(
                targetUserId,
                `❌ <b>To'lov chekingiz rad etildi.</b>\n\nQayta to'lov qilib chek yuborishingiz yoki adminga murojaat qilishingiz mumkin.`,
                { parse_mode: 'HTML' }
            );
        } catch (err) { console.error("User reject notify error:", err.message); }
    } catch (e) { console.error("Reject error:", e); }
});

// ─── Admin funksiyalari ───────────────────────────────────────────────────────

bot.hears('📊 Statistika', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    const last24h   = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000));
    const total     = (await db.collection(USERS_COL).get()).size;
    const active    = (await db.collection(USERS_COL).where('lastActive', '>=', last24h).get()).size;
    const premium   = (await db.collection(USERS_COL).where('isPremium', '==', true).get()).size;
    const blocked   = (await db.collection(USERS_COL).where('status', '==', 'blocked').get()).size;
    const channels  = (await db.collection(CHANNELS_COL).get()).size;

    ctx.reply(
        `📊 <b>Bot statistikasi:</b>\n\n` +
        `👤 Jami foydalanuvchilar: ${total}\n` +
        `👑 Premium: ${premium}\n` +
        `✅ Faol (24s): ${active}\n` +
        `🚫 Bloklaganlar: ${blocked}\n` +
        `📢 Kanallar: ${channels}`,
        { parse_mode: 'HTML' }
    );
});

bot.hears("➕ Kanal qo'shish", (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    adminState[ctx.from.id] = { step: 'add_ch_id' };
    ctx.reply("Kanal ID raqamini yuboring (-100...):");
});

bot.hears('🗑 Kanallarni boshqarish', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    const snap = await db.collection(CHANNELS_COL).get();
    if (snap.empty) return ctx.reply("Hech qanday kanal ulanmagan.");
    for (const doc of snap.docs) {
        const ch = doc.data();
        ctx.reply(`${ch.name}\nID: ${ch.channelId}\nLink: ${ch.link}`,
            Markup.inlineKeyboard([[Markup.button.callback("❌ O'chirish", `del_${doc.id}`)]]));
    }
});

bot.action(/^del_(.+)$/, async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    await db.collection(CHANNELS_COL).doc(ctx.match[1]).delete();
    ctx.answerCbQuery("O'chirildi!");
    ctx.editMessageText("🗑 Kanal o'chirildi.");
});

bot.hears('💳 Karta raqami', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    const doc  = await db.collection(CONFIG_COL).doc('settings').get();
    const card = doc.exists && doc.data().cardDetails ? doc.data().cardDetails : "8600 0000 0000 0000";
    adminState[ctx.from.id] = { step: 'set_card_details' };
    ctx.reply(`Hozirgi karta: ${card}\n\nYangi karta raqamini yuboring:`);
});

bot.hears('🔗 Majburiy Link', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    const doc  = await db.collection(CONFIG_COL).doc('settings').get();
    const link = doc.exists && doc.data().mandatoryLink ? doc.data().mandatoryLink : "O'rnatilmagan";
    adminState[ctx.from.id] = { step: 'set_mandatory_link' };
    ctx.reply(`Hozirgi link: ${link}\n\nYangi linkni yuboring:`);
});

bot.hears('📢 Xabar yuborish', (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    ctx.reply("Xabar turini tanlang:", Markup.inlineKeyboard([
        [Markup.button.callback("📝 Oddiy xabar", "msg_simple")],
        [Markup.button.callback("🔄 Forward",      "msg_forward")]
    ]));
});

bot.action('msg_simple',  ctx => { adminState[ctx.from.id] = { step: 'ad_content' };  ctx.reply("Xabarni yuboring:"); });
bot.action('msg_forward', ctx => { adminState[ctx.from.id] = { step: 'ad_forward' };  ctx.reply("Forward uchun xabarni yuboring:"); });

bot.action('btn_yes', ctx => {
    if (!adminState[ctx.from.id]) return;
    adminState[ctx.from.id].step = 'ad_btn_data';
    ctx.reply("Tugma formatini yuboring: <code>Nomi | Link</code>", { parse_mode: 'HTML' });
});

bot.action('btn_no', ctx => {
    if (!adminState[ctx.from.id]) return;
    const state = adminState[ctx.from.id];
    broadcast(ctx, state.msg.message_id, false);
    delete adminState[ctx.from.id];
});

// ─── Barcha xabarlarni qayta ishlash ─────────────────────────────────────────

bot.on('message', async (ctx) => {
    const userId  = ctx.from.id;
    const message = ctx.message;
    const text    = message.text;

    // ── Admin holatlari ──
    if (userId === ADMIN_ID && adminState[userId]) {
        const state = adminState[userId];

        if (state.step === 'add_ch_id') {
            adminState[userId] = { step: 'add_ch_link', id: text };
            return ctx.reply("Kanal linki (https://t.me/...):");
        }
        if (state.step === 'add_ch_link') {
            adminState[userId] = { step: 'add_ch_name', id: state.id, link: text };
            return ctx.reply("Tugma uchun nom:");
        }
        if (state.step === 'add_ch_name') {
            await db.collection(CHANNELS_COL).doc().set({ channelId: state.id, link: state.link, name: text });
            delete adminState[userId];
            return ctx.reply("✅ Kanal qo'shildi!");
        }
        if (state.step === 'set_card_details') {
            await db.collection(CONFIG_COL).doc('settings').set({ cardDetails: text }, { merge: true });
            delete adminState[userId];
            return ctx.reply("✅ Karta yangilandi!");
        }
        if (state.step === 'set_mandatory_link') {
            await db.collection(CONFIG_COL).doc('settings').set({ mandatoryLink: text }, { merge: true });
            delete adminState[userId];
            return ctx.reply("✅ Link yangilandi!");
        }
        if (state.step === 'ad_content') {
            adminState[userId] = { step: 'ad_btn_ask', msg: message };
            return ctx.reply("Tugma qo'shilsinmi?", Markup.inlineKeyboard([
                [Markup.button.callback("✅ Ha", "btn_yes"), Markup.button.callback("❌ Yo'q", "btn_no")]
            ]));
        }
        if (state.step === 'ad_btn_data') {
            const parts = text ? text.split('|') : [];
            if (parts.length < 2) return ctx.reply("Format: Nomi | Link");
            broadcast(ctx, state.msg.message_id, false,
                Markup.inlineKeyboard([[Markup.button.url(parts[0].trim(), parts[1].trim())]]));
            delete adminState[userId];
            return;
        }
        if (state.step === 'ad_forward') {
            broadcast(ctx, message.message_id, true);
            delete adminState[userId];
            return;
        }
    }

    // ── Foydalanuvchi chek yuborishi ──
    if (userState[userId]?.step === 'awaiting_receipt') {
        const isPhoto    = message.photo?.length > 0;
        const isDocument = message.document?.mime_type?.startsWith('image/');

        if (isPhoto || isDocument) {
            const tariffKey = userState[userId].tariff;
            const tariff    = TARIFFS[tariffKey] || { name: "Noma'lum", price: '-' };
            const uName     = ctx.from.first_name || '';
            const uUsername = ctx.from.username ? `@${ctx.from.username}` : "Mavjud emas";

            const caption =
                `📥 <b>YANGI TO'LOV CHEKI!</b>\n\n` +
                `👤 <b>Ism:</b> ${escapeHTML(uName)}\n` +
                `🆔 <b>ID:</b> <code>${userId}</code>\n` +
                `🏷 <b>Username:</b> ${escapeHTML(uUsername)}\n` +
                `📦 <b>Tarif:</b> ${escapeHTML(tariff.name)}\n` +
                `💵 <b>Summa:</b> ${escapeHTML(tariff.price)}`;

            const keyboard = Markup.inlineKeyboard([[
                Markup.button.callback("✅ Tasdiqlash", `approve_${userId}_${tariffKey}`),
                Markup.button.callback("❌ Rad etish",  `reject_${userId}`)
            ]]);

            try {
                if (isPhoto) {
                    const fileId = message.photo[message.photo.length - 1].file_id;
                    await ctx.telegram.sendPhoto(ADMIN_ID, fileId, { caption, parse_mode: 'HTML', ...keyboard });
                } else {
                    await ctx.telegram.sendDocument(ADMIN_ID, message.document.file_id, { caption, parse_mode: 'HTML', ...keyboard });
                }
                delete userState[userId];
                return ctx.reply("✅ Chekingiz adminga yuborildi! Admin tekshirib obunani faollashtirgach xabar keladi.");
            } catch (err) {
                console.error("Chek yuborishda xato:", err);
                return ctx.reply("❌ Xatolik yuz berdi. Qaytadan urinib ko'ring.");
            }
        } else {
            return ctx.reply("⚠️ Faqat rasm (chek skrinshoti) yuboring!");
        }
    }

    // ── Qidiruv holati ──
    if (userState[userId]?.step === 'searching' && text) {
        delete userState[userId];
        const configDoc = await db.collection(CONFIG_COL).doc('settings').get();
        const link = configDoc.exists ? configDoc.data().mandatoryLink : null;
        if (link) {
            return ctx.reply(
                `🔍 "<b>${escapeHTML(text)}</b>" bo'yicha natijalar:\n\n${link}`,
                { parse_mode: 'HTML' }
            );
        }
        return ctx.reply("❌ Katalog hali ulangan emas.");
    }
});

// ─── Reklama funksiyasi ───────────────────────────────────────────────────────

async function broadcast(ctx, msgId, isForward, kb = null) {
    const users = (await db.collection(USERS_COL).get()).docs.map(d => d.data());
    ctx.reply(`🚀 ${users.length} kishiga yuborish boshlandi...`);
    let count = 0, blocked = 0;
    for (const u of users) {
        try {
            if (isForward) await ctx.telegram.forwardMessage(u.userId, ctx.from.id, msgId);
            else           await ctx.telegram.copyMessage(u.userId, ctx.from.id, msgId, kb);
            count++;
            if (count % 25 === 0) await sleep(1000);
        } catch (e) {
            if (e.response?.error_code === 403 || e.response?.error_code === 400) {
                await db.collection(USERS_COL).doc(String(u.userId)).update({ status: 'blocked' });
                blocked++;
            }
        }
    }
    ctx.reply(`✅ Tugatildi!\n✅ Yetkazildi: ${count}\n❌ Bloklagan: ${blocked}`);
}

// ─── Ishga tushirish ──────────────────────────────────────────────────────────

bot.catch((err) => console.error("🔴 Global xato:", err.message));

bot.launch()
    .then(() => console.log("🚀 Bot ishga tushdi!"))
    .catch(err => console.error("❌ Bot ishga tushmadi:", err));

process.once('SIGINT',  () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
