// How many calculation Workers may run at once on this device: one policy for the scenarios of FastSim and the parfor of EEVL Scripts. No DOM.

/** The most a person may ask for: the threads of the machine minus one (it stays with the operating system and the page). */
export const maxThreads = ({hardwareConcurrency} = {}) => Math.max(1, (Number.isSafeInteger(hardwareConcurrency) && hardwareConcurrency > 0 ? hardwareConcurrency : 2) - 1);

/**
 * What runs by default: `maxThreads`, and fewer only when the browser says there is little memory (`deviceMemory` is at most 8 and 8 means 8 GB or more:
 * a computer with many threads is not reduced).
 */
export const defaultThreads = (nav = {}) => { const m = nav.deviceMemory ?? 8; return Math.max(1, Math.min(maxThreads(nav), m <= 2 ? 2 : m <= 4 ? 4 : Infinity)); };
