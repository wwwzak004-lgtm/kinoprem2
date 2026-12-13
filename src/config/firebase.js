const admin = require('firebase-admin');

let dbInstance = null;

function initFirebase() {
    if (dbInstance) {
        return { admin, db: dbInstance };
    }

    const rawCredentials = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!rawCredentials) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT muhit o\'zgaruvchisi topilmadi (.env yoki Render Env tekshiring).');
    }

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(rawCredentials);
    } catch (err) {
        throw new Error(`FIREBASE_SERVICE_ACCOUNT JSON formatida xato: ${err.message}`);
    }

    if (!admin.apps.length) {
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
        });
    }

    dbInstance = admin.firestore();
    dbInstance.settings({ ignoreUndefinedProperties: true });
    console.log('✅ Firebase Firestore ulandi');

    return { admin, db: dbInstance };
}

function getDb() {
    if (!dbInstance) {
        return initFirebase().db;
    }
    return dbInstance;
}

module.exports = {
    admin,
    initFirebase,
    getDb
};
