/* Storage facade. Routes keep calling these functions.
   SQLite stays the local and test default. Firestore is used when
   DATA_BACKEND=firestore, or when credentials (or the emulator) are set. */

const { backend } = require('./backend');

if (backend === 'firestore') {
    console.log('Data backend: Cloud Firestore');
    module.exports = require('./firestore-store');
} else {
    console.log('Data backend: SQLite');
    module.exports = require('./sqlite');
}
