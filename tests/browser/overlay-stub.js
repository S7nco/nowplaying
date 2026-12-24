// Runs before script.js in every overlay the tests load: no live song (the probe sends its own),
// no WebSocket, and script errors are remembered so the probe can report them
window.WebSocket = class {
    constructor(url) {
        (window.__socketUrls ??= []).push(url); // what the overlay asks the app for
    }
    close() {}
};

const realFetch = window.fetch;
window.fetch = (url, options) => {
    if (String(url).includes("/nowplaying")) return new Promise(() => {});
    // the sound wave: the probe answers, when it wants to
    if (String(url).endsWith("/wave"))
        return new Promise(resolve => {
            window.__answerWave = wave => resolve(new Response(JSON.stringify({ wave })));
        });
    return realFetch(url, options);
};

window.addEventListener("error", e => {
    window.__probeErrors = (window.__probeErrors || "") + e.message + "; ";
});
