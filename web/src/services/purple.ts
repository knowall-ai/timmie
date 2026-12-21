function origin(value: string) {
  const input = value.trim().toLowerCase().replace(/\/$/, '');
  if (input.length > 250 || !/^https:\/\/[a-z0-9.-]+$/.test(input)) return null;
  try {
    return new URL(input).origin === input ? input : null;
  } catch {
    return null;
  }
}

export const purpleOrigins = (process.env.NEXT_PUBLIC_PURPLE_URL || 'https://purple.knowall.ai')
  .split(',')
  .map(origin)
  .filter((s): s is string => !!s);
export function trustedPortal(value: string) {
  const url = origin(value);
  return url && purpleOrigins.includes(url) ? url : null;
}

export async function verifyPortal(
  value: string,
  company: string,
  environment: string,
  enabled: boolean
) {
  const portal = trustedPortal(value);
  if (!portal || !company || !environment) throw Error('Choose an approved HTTPS Portal address.');
  const url = new URL('/api/timmie/connection', portal);
  url.search = new URLSearchParams({ company, environment }).toString();
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) throw Error('Sign in to Purple Team and test again.');
  if (!response.ok)
    throw Error('Check the Portal configuration and company access, then test again.');
  const data = await response.json();
  if (
    data?.service !== 'purple-team' ||
    data.portal !== portal ||
    data.company?.toLowerCase() !== company.toLowerCase() ||
    data.environment?.toLowerCase() !== environment.toLowerCase() ||
    data.enabled !== enabled
  )
    throw Error('Connection details changed. Refresh settings and test again.');
  return portal;
}
