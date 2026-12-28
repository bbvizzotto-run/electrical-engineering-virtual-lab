// Test-only deadline: cancel the timer when the operation settles so a successful
// Chromium check does not keep the Node event loop alive until the deadline.
// Without an error, expiration resolves undefined (bounded cleanup); otherwise
// it rejects with the supplied error. A rejected operation is never swallowed.
export async function raceDeadline(operation, ms, error) {
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => error === undefined ? resolve(undefined) : reject(error), ms);
  });
  try {
    return await Promise.race([operation, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
