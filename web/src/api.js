// Every call to the server goes through here, so every screen gets the same errors in plain words.
export class ApiError extends Error {
  constructor({ error, message, ...details }) {
    super(message);
    this.code = error; // such as TOO_SOON, or OFFLINE when we got no answer
    this.details = details; // such as nextFree, the next time that an item is free
  }
}

const PATIENCE = 15_000;

export async function call(method, path, { token, body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(PATIENCE),
    });
  } catch {
    throw new ApiError({
      error: 'OFFLINE',
      message: "Can't reach Anyone? right now. Check your internet and try again.",
    });
  }
  // A proxy in front of the server can answer with a page instead of JSON, for example during a restart.
  const answer = await response.json().catch(() => null);
  if (!answer)
    throw new ApiError({ error: 'SERVER_ERROR', message: 'Anyone? is not answering. Try again in a moment.' });
  if (!response.ok) throw new ApiError(answer);
  return answer;
}

// Calls "onChange" each time the server says that something changed, until "signal" stops it.
// This uses fetch and not EventSource, because EventSource can't send the sign-in token.
export async function listen(token, onChange, signal) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  while (!signal.aborted) {
    try {
      const response = await fetch('/api/live', { headers: { Authorization: `Bearer ${token}` }, signal });
      if (!response.ok) throw new Error('No live updates');
      onChange(); // something may have changed while we were not connected
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.includes('data:')) onChange();
      }
    } catch {
      /* the connection broke, so try again below */
    }
    if (!signal.aborted) await wait(3000);
  }
}
