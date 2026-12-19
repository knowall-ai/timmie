'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui';
import { bcClient } from '@/services/bc/bcClient';
import type { BCTimmieSetup } from '@/types';

export function PurpleIntegration() {
  const [setup, setSetup] = useState<BCTimmieSetup | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    bcClient.getTimmieSetup().then(
      (s) => {
        if (active) setSetup(s);
      },
      () => {
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, []);
  if (!setup?.canEditPurpleTeam) return null;
  async function change(current: BCTimmieSetup, enabled: boolean) {
    setSaving(true);
    try {
      const saved = await bcClient.setPurpleIntegration(current, enabled);
      if (saved.purpleTeamEnabled !== enabled) throw new Error('Not confirmed');
      setSetup(saved);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card variant="bordered" className="p-6">
      <h2 className="mb-4 text-lg font-semibold text-white">Integrations</h2>
      <label className="flex items-center gap-3 text-white">
        <input
          type="checkbox"
          className="accent-timmie-500 h-4 w-4"
          checked={setup.purpleTeamEnabled === true}
          disabled={saving || failed}
          onChange={(e) => void change(setup, e.target.checked)}
        />
        Purple Team
      </label>
      <p className="mt-2 text-sm text-gray-400">
        Show project policies and advisory trends under Linked sources. Switching off pauses
        connected work and keeps your project settings.
      </p>
      {failed && <p role="alert">Refresh to check the integration setting.</p>}
    </Card>
  );
}
