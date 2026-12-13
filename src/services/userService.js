const { admin, getDb } = require('../config/firebase');
const { USERS_COL, CHANNELS_COL, BLOCKED_USER_ACTION } = require('../config/constants');

async function getOrCreateUser(userId, firstName) {
    const db = getDb();
    const ref = db.collection(USERS_COL).doc(String(userId));
    const doc = await ref.get();
    const now = admin.firestore.Timestamp.now();

    if (!doc.exists) {
        const newUser = {
            userId,
            name: firstName || '',
            status: 'active',
            blocked: false,
            isPremium: false,
            premiumExpiresAt: null,
            premiumType: null,
            createdAt: now,
            lastActive: now
        };
        await ref.set(newUser);
        return newUser;
    }

    await ref.set(
        {
            name: firstName || '',
            status: 'active',
            blocked: false,
            lastActive: now
        },
        { merge: true }
    );

    const updated = await ref.get();
    return updated.data();
}

async function getUser(userId) {
    const db = getDb();
    const doc = await db.collection(USERS_COL).doc(String(userId)).get();
    return doc.exists ? doc.data() : null;
}

async function setUserPremium(userId, tariffKey, expiresAt) {
    const db = getDb();
    await db.collection(USERS_COL).doc(String(userId)).set(
        {
            userId: Number(userId),
            isPremium: true,
            premiumType: tariffKey,
            premiumExpiresAt: expiresAt
        },
        { merge: true }
    );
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

    const db = getDb();
    await db.collection(USERS_COL).doc(String(userData.userId)).set(
        {
            isPremium: false,
            premiumType: null,
            premiumExpiresAt: null
        },
        { merge: true }
    );
    return false;
}

/**
 * Bloklagan foydalanuvchini bazada belgilash (status: 'blocked', blocked: true)
 */
async function markUserBlocked(userId, reason = 'bot was blocked by the user') {
    const numericId = Number(userId);
    if (!Number.isFinite(numericId) || numericId <= 0) return false;

    try {
        const db = getDb();
        await db.collection(USERS_COL).doc(String(numericId)).set(
            {
                userId: numericId,
                status: 'blocked',
                blocked: true,
                blockedAt: admin.firestore.Timestamp.now(),
                blockReason: String(reason).slice(0, 200)
            },
            { merge: true }
        );
        return true;
    } catch (err) {
        console.error(`⚠️ Foydalanuvchini (${numericId}) blocked deb belgilashda xato:`, err.message);
        return false;
    }
}

/**
 * Ixtiyoriy: bloklagan foydalanuvchini bazadan o'chirish funksiyasi
 */
async function deleteBlockedUser(userId) {
    const numericId = Number(userId);
    if (!Number.isFinite(numericId) || numericId <= 0) return false;

    try {
        const db = getDb();
        await db.collection(USERS_COL).doc(String(numericId)).delete();
        return true;
    } catch (err) {
        console.error(`⚠️ Bloklagan foydalanuvchini (${numericId}) o'chirishda xato:`, err.message);
        return false;
    }
}

/**
 * Konfiguratsiyaga ko'ra bloklagan foydalanuvchini boshqarish ('mark' yoki 'delete')
 */
async function handleBlockedUser(userId, reason) {
    if (BLOCKED_USER_ACTION === 'delete') {
        return deleteBlockedUser(userId);
    }
    return markUserBlocked(userId, reason);
}

async function getStats() {
    const db = getDb();
    const last24h = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 86400000));

    const [totalSnap, activeSnap, premiumSnap, blockedSnap, channelsSnap] = await Promise.all([
        db.collection(USERS_COL).get(),
        db.collection(USERS_COL).where('lastActive', '>=', last24h).get(),
        db.collection(USERS_COL).where('isPremium', '==', true).get(),
        db.collection(USERS_COL).where('status', '==', 'blocked').get(),
        db.collection(CHANNELS_COL).get()
    ]);

    return {
        total: totalSnap.size,
        active: activeSnap.size,
        premium: premiumSnap.size,
        blocked: blockedSnap.size,
        channels: channelsSnap.size
    };
}

module.exports = {
    getOrCreateUser,
    getUser,
    setUserPremium,
    checkUserPremium,
    markUserBlocked,
    deleteBlockedUser,
    handleBlockedUser,
    getStats
};
