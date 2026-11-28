/* Which store the API uses.
   DATA_BACKEND=sqlite or firestore wins.
   With no choice, Firestore is used when a service account or the
   emulator is configured. Otherwise the local SQLite file is used. */

function resolveBackend() {
    const explicit = String(process.env.DATA_BACKEND || '').trim().toLowerCase();
    if (explicit === 'sqlite' || explicit === 'firestore') return explicit;
    if (explicit) {
        console.warn(`Unknown DATA_BACKEND "${explicit}". Using SQLite.`);
        return 'sqlite';
    }
    const account = String(process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
    if (account || process.env.FIRESTORE_EMULATOR_HOST) return 'firestore';
    return 'sqlite';
}

const backend = resolveBackend();

module.exports = { backend, resolveBackend };
