/* Express 4 does not forward a rejected async handler to the error
   middleware. Wrap route functions so a Firestore failure becomes a 500. */

function route(fn) {
    return function wrapped(req, res, next) {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

module.exports = { route };
