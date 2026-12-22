'use client';
import { useEffect, useState } from 'react';
import { ArrowTopRightOnSquareIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';
import { Card } from '@/components/ui';
import { activeCompanyKey } from '@/hooks/companyScope';
import { bcClient } from '@/services/bc/bcClient';
import {
  PortalVerificationError,
  purpleOrigins,
  trustedPortal,
  verifyPortal,
} from '@/services/purple';
import type { BCTimmieSetup } from '@/types';

export function PurpleIntegration() {
  const key = activeCompanyKey();
  const [loaded, setSetup] = useState<{ key: string; setup: BCTimmieSetup } | null>(null);
  const setup = loaded?.key === key ? loaded.setup : null;
  useEffect(() => {
    let live = true;
    bcClient.getTimmieSetup().then(
      (s) => {
        if (live && key === activeCompanyKey()) setSetup(s ? { key, setup: s } : null);
      },
      () => {
        if (live) setSetup(null);
      }
    );
    return () => {
      live = false;
    };
  }, [key]);
  return setup?.canEditPurpleTeam ? <Connection key={key} initial={setup} /> : null;
}

function Connection({ initial }: { initial: BCTimmieSetup }) {
  const [scope] = useState(activeCompanyKey);
  const [setup, setSetup] = useState(initial);
  const enabled = setup.purpleTeamEnabled === true;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initial.purpleTeamUrl || purpleOrigins[0] || '');
  const [pending, setPending] = useState<'test' | 'connect' | 'disconnect' | null>(
    enabled ? 'test' : null
  );
  const busy = pending !== null;
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const portal = trustedPortal(value);
  useEffect(() => {
    if (!initial.purpleTeamEnabled) return;
    let live = true;
    verifyPortal(initial.purpleTeamUrl || '', bcClient.companyId, bcClient.environment, true)
      .then(
        () => {
          if (live) setVerified(true);
        },
        (e) => {
          if (live)
            setError(
              e instanceof PortalVerificationError
                ? e.message
                : 'Could not verify the connection. Sign in and test again.'
            );
        }
      )
      .finally(() => {
        if (live) setPending(null);
      });
    return () => {
      live = false;
    };
  }, [initial]);
  async function run(action: 'test' | 'connect' | 'disconnect') {
    if (scope !== activeCompanyKey() || busy) return;
    setError('');
    setPending(action);
    setVerified(false);
    const connect = action === 'connect';
    try {
      if (action !== 'disconnect') {
        await verifyPortal(value, bcClient.companyId, bcClient.environment, enabled);
        if (scope !== activeCompanyKey()) return;
        if (action === 'test') {
          setVerified(true);
          return;
        }
      }
      const url = connect ? portal! : '';
      const saved = await bcClient.setPurpleIntegration(setup, connect, url);
      if (scope !== activeCompanyKey()) return;
      if (saved.purpleTeamEnabled !== connect || (saved.purpleTeamUrl ?? '') !== url) throw Error();
      setSetup(saved);
      setEditing(false);
      if (connect) await verifyPortal(url, bcClient.companyId, bcClient.environment, true);
      setVerified(connect);
    } catch (e) {
      setError(
        e instanceof PortalVerificationError
          ? e.message
          : 'Could not confirm the connection. Refresh settings and test again.'
      );
    } finally {
      setPending(null);
    }
  }
  function connectionStatus() {
    if (pending) {
      const labels = {
        test: 'Testing connection…',
        connect: 'Connecting…',
        disconnect: 'Disconnecting…',
      };
      return { label: labels[pending], dot: 'bg-green-500 motion-safe:animate-pulse' };
    }
    if (error) return { label: 'Needs attention', dot: 'bg-amber-400' };
    if (verified)
      return { label: enabled ? 'Connected to Purple Team' : 'Test passed', dot: 'bg-green-500' };
    return { label: 'Disconnected', dot: 'bg-gray-500' };
  }
  const { label, dot } = connectionStatus();
  const status = (
    <span role="status" className="text-dark-100 inline-flex items-center gap-2 text-sm">
      <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-full ${dot}`} />
      {label}
    </span>
  );
  const button =
    'rounded-lg border border-gray-600 px-3 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50';
  const primary =
    'rounded-lg bg-timmie-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50';
  return (
    <Card variant="bordered" className="p-6">
      <div className="flex flex-wrap items-center gap-3">
        <ShieldCheckIcon className="h-6 w-6 text-purple-400" />
        <h3 className="text-lg font-semibold text-white">Purple Team</h3>
        <div className="ml-auto">
          {enabled ? (
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={() => run('disconnect')}
            >
              Disconnect
            </button>
          ) : (
            !editing && (
              <button type="button" className={primary} onClick={() => setEditing(true)}>
                Connect
              </button>
            )
          )}
        </div>
      </div>
      <p className="mt-2 text-sm text-gray-400">
        Show Purple Team policies and monthly CVEs on this company’s projects.
      </p>
      {!enabled && !editing && <div className="mt-3">{status}</div>}
      {(enabled || editing) && (
        <div className="mt-4 space-y-3 border-t border-gray-700 pt-4 text-sm">
          <label className="block text-gray-300">
            Portal URL
            <input
              type="url"
              maxLength={250}
              disabled={busy || enabled}
              className="mt-1 block w-full rounded-lg border border-gray-600 bg-gray-900 px-3 py-2 text-white"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setVerified(false);
                setError('');
              }}
            />
          </label>
          {!portal && <p role="alert">Enter an HTTPS address approved for this installation.</p>}
          <div className="flex flex-wrap items-center gap-3">
            {portal && !busy && !verified && (editing || error) && (
              <a
                className={button + ' inline-flex items-center gap-2'}
                href={portal + '/login'}
                target="_blank"
                rel="noopener noreferrer"
              >
                Sign in to Purple Team
                <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4" />
              </a>
            )}
            <button
              type="button"
              className={button}
              disabled={busy || !portal}
              onClick={() => run('test')}
            >
              Test connection
            </button>
            {status}
            {!enabled && (
              <>
                <button
                  type="button"
                  className={primary}
                  disabled={busy || !verified || !portal}
                  onClick={() => run('connect')}
                >
                  Connect
                </button>
                <button
                  type="button"
                  className="text-gray-300"
                  disabled={busy}
                  onClick={() => {
                    setEditing(false);
                    setError('');
                    setVerified(false);
                  }}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="text-amber-300">
              {error}
            </p>
          )}
          {enabled && (
            <p className="text-gray-400">
              Disconnecting pauses work and preserves project policies.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
