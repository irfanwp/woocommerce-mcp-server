/**
 * An error from talking to the store, with a message written for the AI (and the person reading
 * over its shoulder) to act on. Messages never contain credentials or signed URLs.
 */
export class WooError extends Error {
  override name = 'WooError';

  constructor(
    message: string,
    readonly status: number | undefined,
    readonly code: string | undefined,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

interface WooErrorBody {
  code?: unknown;
  message?: unknown;
}

function storeMessage(body: unknown): { code?: string; message?: string } {
  if (body && typeof body === 'object') {
    const { code, message } = body as WooErrorBody;
    return {
      code: typeof code === 'string' ? code : undefined,
      message: typeof message === 'string' ? message.replace(/<[^>]+>/g, '').trim() : undefined,
    };
  }
  return {};
}

/** Turns an HTTP error response into a WooError with a clear, actionable message. */
export function errorFromResponse(status: number, path: string, body: unknown): WooError {
  const { code, message } = storeMessage(body);
  const detail = message ? ` The store said: "${message}"` : '';

  switch (status) {
    case 400:
      return new WooError(
        `The store rejected the request for ${path} (400).${detail}`,
        status,
        code,
        false,
      );
    case 401:
      return new WooError(
        `Authentication failed (401). Check WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET, and that the ` +
          `key has Read permission.${detail}`,
        status,
        code,
        false,
      );
    case 403:
      return new WooError(
        `Permission denied (403) for ${path}. The API key's user may lack the capability for this ` +
          `data.${detail}`,
        status,
        code,
        false,
      );
    case 404:
      return new WooError(`Not found (404): ${path}.${detail}`, status, code, false);
    case 429:
      return new WooError(
        'The store is rate-limiting requests (429). Wait and try again.',
        status,
        code,
        true,
      );
    default:
      if (status >= 500) {
        return new WooError(
          `The store had a server error (${status}) for ${path}. Try again later.`,
          status,
          code,
          status !== 501,
        );
      }
      return new WooError(
        `Unexpected response ${status} for ${path}.${detail}`,
        status,
        code,
        false,
      );
  }
}
