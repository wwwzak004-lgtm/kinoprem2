const { admin, getDb } = require('../config/firebase');
const { CHANNELS_COL, REQUESTS_COL, CONFIG_COL } = require('../config/constants');
const { safeGetChatMember } = require('../utils/telegramSafe');

async function getChannels() {
    const db = getDb();
    const snapshot = await db.collection(CHANNELS_COL).get();
    return snapshot.docs.map((doc) => ({ docId: doc.id, ...doc.data() }));
}

async function addChannel({ channelId, link, name }) {
    const db = getDb();
    await db.collection(CHANNELS_COL).doc().set({ channelId, link, name });
}

async function deleteChannel(docId) {
    const db = getDb();
    await db.collection(CHANNELS_COL).doc(docId).delete();
}

async function saveJoinRequest(userId, channelId) {
    const db = getDb();
    await db.collection(REQUESTS_COL).doc(`${userId}_${channelId}`).set(
        {
            userId,
            channelId: String(channelId),
            timestamp: admin.firestore.Timestamp.now()
        },
        { merge: true }
    );
}

async function hasPendingJoinRequest(userId, channelId) {
    const db = getDb();
    const req = await db
        .collection(REQUESTS_COL)
        .where('userId', '==', userId)
        .where('channelId', '==', String(channelId))
        .limit(1)
        .get();
    return !req.empty;
}

async function getUnsubscribedChannels(ctx) {
    const userId = ctx.from.id;
    const channels = await getChannels();
    const result = [];

    for (const ch of channels) {
        const res = await safeGetChatMember(ctx.telegram, ch.channelId, userId);
        const member = res.ok ? res.result : null;
        const isMember = member && ['member', 'administrator', 'creator'].includes(member.status);

        if (!isMember) {
            const requested = await hasPendingJoinRequest(userId, ch.channelId);
            if (!requested) {
                result.push(ch);
            }
        }
    }

    return result;
}

async function getSettings() {
    const db = getDb();
    const doc = await db.collection(CONFIG_COL).doc('settings').get();
    return doc.exists ? doc.data() : {};
}

async function updateSettings(data) {
    const db = getDb();
    await db.collection(CONFIG_COL).doc('settings').set(data, { merge: true });
}

module.exports = {
    getChannels,
    addChannel,
    deleteChannel,
    saveJoinRequest,
    getUnsubscribedChannels,
    getSettings,
    updateSettings
};
