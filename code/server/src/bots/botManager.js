// Manage independent local players for the lifetime of the development server.
import { connectBot } from "./bot.js";

const names = ["Alex - Bot", "Sam - Bot", "Charlie - Bot"];

/** Start only after the server is listening. Return a shared cleanup callback.
 * @param {number} port
 * @param {number} count
 */
export function startBots(port, count) {
    const url = `http://127.0.0.1:${port}`;
    const bots = names.slice(0, count).map((name) => connectBot(url, name));
    return () => {
        for (const bot of bots) bot.disconnect();
    };
}
