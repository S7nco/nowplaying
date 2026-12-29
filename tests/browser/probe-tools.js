// Shared by the probes. run.ps1 loads it before each one

const sleep = ms => new Promise(r => setTimeout(r, ms));
const gaveUp = []; // what until() waited for in vain. run.ps1 shows it

// Waits until test() is true, however fast or slow the PC is: await until("the Replay button", () => ...)
async function until(what, test, seconds = 10) {
    const end = performance.now() + seconds * 1000;
    while (!test()) {
        if (performance.now() > end) {
            gaveUp.push(what);
            return;
        }
        await sleep(20);
    }
}

// Until the page has reacted to a scroll or a new size: it does that just before it draws
const nextFrame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

// Hands what a probe found to run.ps1, which ends the page
const sendResult = r => fetch("/__result", { method: "POST", body: JSON.stringify({ ...r, gaveUp }) });
