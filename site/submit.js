// /submit/ (see scripts/site.mjs, submitForward): a one-click appeal (#d=…) or a form link (#u=…) goes on to the form
// at /review/new/ with its # part unchanged; any other visit goes to how to appeal on the board.
(function () {
  var hash = location.hash;
  location.replace(/^#[du]=/.test(hash) ? "/review/new/" + hash : "/allowlist/#how");
})();
