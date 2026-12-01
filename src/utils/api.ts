export async function parseJsonResponse<T>(
  response: Response,
  fallbackError: string
): Promise<T> {
  if (response.type === 'opaqueredirect' || response.status === 0) {
    throw new Error(
      'The hosting authentication proxy redirected this API request. Please refresh the page to renew your session and retry.'
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();

  if (!rawText.trim()) {
    throw new Error(`${fallbackError} (HTTP ${response.status})`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const trimmed = rawText.trim().toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<html');

    if (isHtml) {
      const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
      const htmlTitle = titleMatch ? titleMatch[1].trim() : '';

      if (response.status === 413) {
        throw new Error(
          'The uploaded PDF exceeds the server upload limit. Please try a smaller PDF file.'
        );
      }
      if (response.status === 502 || response.status === 504) {
        throw new Error(
          'The analysis request timed out while processing the PDF. Please retry in a few seconds or upload a smaller PDF.'
        );
      }
      if (htmlTitle.toLowerCase().includes('starting server') || trimmed.includes('warmup')) {
        throw new Error(
          `Backend server restarted or timed out during PDF analysis (received "${htmlTitle || 'Starting Server'}" warmup page, HTTP ${response.status}). Please retry in a few seconds.`
        );
      }
      if (trimmed.includes('__cookie_check') || trimmed.includes('aistudio.google.com')) {
        throw new Error(
          `Session authentication check intercepted the API request (HTTP ${response.status}). Please refresh the page and retry.`
        );
      }
      if (htmlTitle.toLowerCase().includes('freedomflow') || trimmed.includes('<div id="root">')) {
        throw new Error(
          `API request reached the frontend HTML shell ("${htmlTitle || 'index.html'}") instead of the Express backend endpoint (HTTP ${response.status}).`
        );
      }

      throw new Error(
        `Received an unexpected HTML response from the server (HTTP ${response.status}${htmlTitle ? `, title: "${htmlTitle}"` : ''}).`
      );
    }

    throw new Error(
      `${fallbackError} (HTTP ${response.status}: ${rawText.slice(0, 140)})`
    );
  }

  if (!response.ok) {
    const errObj = parsed as { error?: unknown };
    throw new Error(
      typeof errObj?.error === 'string' && errObj.error.trim()
        ? errObj.error
        : `${fallbackError} (HTTP ${response.status})`
    );
  }

  return parsed as T;
}
