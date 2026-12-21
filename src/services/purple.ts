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

export class PortalVerificationError extends Error {}

export async function verifyPortal(
  value: string,
  company: string,
  environment: string,
  enabled: boolean
) {
  const portal = trustedPortal(value);
  if (!portal || !company || !environment)
    throw new PortalVerificationError('Choose an approved HTTPS Portal address.');
  const url = new URL('/api/timmie/connection', portal);
  url.search = new URLSearchParams({ company, environment }).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      error.name === 'TimeoutError'
    ) {
      throw new PortalVerificationError(
        'Purple Team did not respond within 15 seconds. Test the connection again.'
      );
    }
    throw new PortalVerificationError(
      'Your browser could not reach Purple Team. Open the sign-in link to check access, then test again.'
    );
  }
  if (response.status === 403)
    throw new PortalVerificationError(
      'Access denied. Check your Purple Team account and company permissions.'
    );
  if (response.status === 404)
    throw new PortalVerificationError(
      'Check that Purple Team is configured for this Business Central company and environment.'
    );
  if (response.status === 409)
    throw new PortalVerificationError(
      'The saved Portal URL does not match the connected Purple Team site. Check the company settings.'
    );
  if (response.status === 503)
    throw new PortalVerificationError(
      'Purple Team could not verify its Business Central setup. Try again or contact your administrator.'
    );
  if (response.status === 401)
    throw new PortalVerificationError('Sign in to Purple Team and test again.');
  if (!response.ok)
    throw new PortalVerificationError(
      'Check the Portal configuration and company access, then test again.'
    );
  const data = await response.json().catch(() => null);
  if (
    data?.service !== 'purple-team' ||
    data.portal !== portal ||
    typeof data.company !== 'string' ||
    data.company.toLowerCase() !== company.toLowerCase() ||
    typeof data.environment !== 'string' ||
    data.environment.toLowerCase() !== environment.toLowerCase() ||
    data.enabled !== enabled
  )
    throw new PortalVerificationError(
      'Connection details changed. Refresh settings and test again.'
    );
  return portal;
}
