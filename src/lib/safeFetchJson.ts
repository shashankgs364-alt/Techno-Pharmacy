export async function safeFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, init);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const resolvedUrl = res.url || url;

  if (!contentType.includes('json')) {
    await res.text().catch(() => '');
    throw new Error(
      `Request to ${resolvedUrl} failed (HTTP ${res.status}): server returned ${contentType || 'non-JSON content'} instead of JSON.`
    );
  }

  let data: T & { error?: string };
  try {
    data = (await res.json()) as T & { error?: string };
  } catch {
    throw new Error(
      `Request to ${resolvedUrl} returned unreadable JSON (HTTP ${res.status}).`
    );
  }

  if (!res.ok) {
    throw new Error(
      data?.error || `Request to ${resolvedUrl} failed (HTTP ${res.status}).`
    );
  }

  return data;
}
