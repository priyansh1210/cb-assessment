// Every call to the server goes through here, so errors always carry a readable message and a status.
export async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("The server could not be reached. Check your connection.");
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  // FastAPI sends a list instead of a sentence when a value has the wrong format.
  const message = typeof body?.detail === "string" ? body.detail : `The server answered with status ${response.status}.`;
  throw Object.assign(new Error(message), { status: response.status });
}
