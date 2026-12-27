// Downloads for the development scripts. A server that is briefly out of reach must not fail a whole check.
import {setTimeout as pause} from 'node:timers/promises';

/** Answers that can be different in a moment. Any other one, as a 404, is final. */
const PASSING = status => status === 408 || status === 429 || status >= 500;

/**
 * The bytes at `url`. Tries up to `attempts` times, waiting `wait` ms before the second one and twice as long before each of the next.
 * Who asks still has to verify the bytes: this only insists on getting them.
 */
export async function fetchBytes(url, {attempts = 5, wait = 2000, timeout = 30000, log = console.error} = {}) {
  for (let attempt = 1; ; attempt++) {
    let problem, final = false;
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(timeout)});
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      await response.body?.cancel();
      problem = `HTTP ${response.status}`;
      final = !PASSING(response.status);
    } catch (error) { problem = error.cause?.message || error.message; }
    if (final || attempt >= attempts) throw new Error(`${url}: ${problem}${attempt > 1 ? ` (${attempt} attempts)` : ''}`);
    log(`${url}: ${problem}. Trying again (${attempt + 1}/${attempts}).`);
    await pause(wait * 2 ** (attempt - 1));
  }
}
