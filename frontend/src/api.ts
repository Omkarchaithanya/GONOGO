let csrf = "";
export class AuthRequiredError extends Error {
  loginUrl = "/api/auth/login";
  constructor(message = "Sign in with Manus to open Mission Control.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}
export async function initializeSession() {
  const response = await fetch("/api/session", { credentials: "same-origin" });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok)
    throw new Error(
      "Cannot connect to the Mission Control backend. Refresh and retry.",
    );
  const value = await response.json();
  csrf = value.csrf;
}
export async function api<T>(
  path: string,
  body?: unknown,
  retried = false,
): Promise<T> {
  if (body !== undefined && !csrf) await initializeSession();
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      signal: AbortSignal.timeout(body === undefined ? 20_000 : 45_000),
      headers:
        body === undefined
          ? {}
          : { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (
      error instanceof DOMException &&
      ["AbortError", "TimeoutError"].includes(error.name)
    ) {
      throw new Error(
        body === undefined
          ? "The backend read timed out. The dashboard will retry automatically."
          : "The request timed out. Check the current record before retrying; the operation may have completed.",
      );
    }
    throw new Error(
      "Could not reach the Mission Control backend. Check the connection and retry.",
    );
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && result.code === "auth_required")
      throw new AuthRequiredError();
    if (response.status === 403 && result.code === "csrf_expired" && !retried) {
      await initializeSession();
      return api<T>(path, body, true);
    }
    throw new Error(
      typeof result.detail === "string"
        ? result.detail
        : `Request failed (${response.status})`,
    );
  }
  return result as T;
}
