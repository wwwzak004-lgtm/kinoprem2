require('dotenv').config();

const USERS_COL = 'users';
const CHANNELS_COL = 'channels';
const REQUESTS_COL = 'requests';
const CONFIG_COL = 'config';

const ADMIN_ID = Number.parseInt(process.env.ADMIN_ID, 10);
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;

// 'mark' (default): bazada blocked: true va status: 'blocked' qiladi
// 'delete': bloklagan foydalanuvchini bazadan o'chiradi
const BLOCKED_USER_ACTION = process.env.BLOCKED_USER_ACTION === 'delete' ? 'delete' : 'mark';

const TARIFFS = {
    '1_week': { name: '1-haftalik', price: "15 000 so'm", days: 7 },
    '1_month': { name: '1-oylik', price: "35 000 so'm", days: 30 },
    'vip': { name: 'VIP-tarif (Cheksiz)', price: "45 000 so'm", days: null }
};

module.exports = {
    USERS_COL,
    CHANNELS_COL,
    REQUESTS_COL,
    CONFIG_COL,
    ADMIN_ID,
    PORT,
    BLOCKED_USER_ACTION,
    TARIFFS
};
