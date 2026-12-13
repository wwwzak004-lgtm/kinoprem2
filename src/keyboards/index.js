const { Markup } = require('telegraf');

function getTariffKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("⏳ 1-haftalik — 15 000 so'm", 'tariff_1_week')],
        [Markup.button.callback("📅 1-oylik — 35 000 so'm", 'tariff_1_month')],
        [Markup.button.callback("👑 VIP-tarif (Cheksiz) — 45 000 so'm", 'tariff_vip')]
    ]);
}

function getMainMenu(isPremium) {
    if (isPremium) {
        return Markup.keyboard([
            ['🎬 Kinolar katalogi', '🔍 Qidirish'],
            ['👑 VIP UZB', "ℹ️ Ma'lumot"]
        ]).resize();
    }
    return Markup.keyboard([
        ['🎬 Kinolar katalogi'],
        ['👑 VIP UZB', "ℹ️ Ma'lumot"]
    ]).resize();
}

function getAdminMenu() {
    return Markup.keyboard([
        ['📊 Statistika', '📢 Xabar yuborish'],
        ["➕ Kanal qo'shish", '🗑 Kanallarni boshqarish'],
        ['💳 Karta raqami', '🔗 Majburiy Link']
    ]).resize();
}

function getSubscribeKeyboard(channels) {
    const buttons = channels.map((ch) => [Markup.button.url(ch.name, ch.link)]);
    buttons.push([Markup.button.callback('✅ Obunani tekshirish', 'check_sub')]);
    return Markup.inlineKeyboard(buttons);
}

module.exports = {
    getTariffKeyboard,
    getMainMenu,
    getAdminMenu,
    getSubscribeKeyboard
};
