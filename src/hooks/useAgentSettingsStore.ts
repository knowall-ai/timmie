import { create } from 'zustand';
import {
  OrgSettingsError,
  fetchOrgSettings,
  saveAgentSettings,
  type OrgSettings,
} from '@/services/settings/orgSettingsService';
import { TIMMIE_AGENT, type AgentSettings } from '@/utils/agentSettings';

/**
 * The organisation's AI agent (Timmie's, or the organisation's own), loaded once per
 * session after the organisation is approved. Until it loads, or if it can't, Timmie's
 * agent is assumed.
 */
interface AgentSettingsStore {
  tenantId: string | null;
  agent: AgentSettings;
  canEdit: boolean;
  /** Can the server store settings? (False: it isn't configured with settings storage) */
  canSave: boolean;
  loaded: boolean;
  /** Why the last load failed (cleared when a load starts), or null */
  loadError: string | null;

  /** Load the settings (no-op once loaded or while loading; after a failure it tries again) */
  load: (tenantId?: string | null) => Promise<void>;
  /** Save new settings (admins only); throws OrgSettingsError on failure */
  save: (agent: AgentSettings) => Promise<void>;
}

let generation = 0;
let inFlight: Promise<void> | null = null;

export const useAgentSettingsStore = create<AgentSettingsStore>((set, get) => ({
  tenantId: null,
  agent: TIMMIE_AGENT,
  canEdit: false,
  canSave: true,
  loaded: false,
  loadError: null,

  load: (tenantId = get().tenantId) => {
    if (tenantId !== get().tenantId) {
      generation++;
      inFlight = null;
      set({
        tenantId,
        agent: TIMMIE_AGENT,
        canEdit: false,
        canSave: true,
        loaded: false,
        loadError: null,
      });
    }
    const current = generation;
    if (get().loaded) return Promise.resolve();
    if (!inFlight) set({ loadError: null });
    inFlight ??= fetchOrgSettings()
      .then((settings: OrgSettings) => {
        if (current === generation) set({ ...settings, loaded: true, loadError: null });
      })
      .catch((error) => {
        if (current !== generation) return;
        console.warn('Could not load organisation settings', error);
        set({
          loadError:
            error instanceof OrgSettingsError ? error.message : 'Settings couldn’t be loaded.',
        });
      })
      .finally(() => {
        if (current === generation) inFlight = null;
      });
    return inFlight;
  },

  save: async (agent) => {
    const current = generation;
    const settings = await saveAgentSettings(agent);
    if (current !== generation) return;
    set({ ...settings, loaded: true, loadError: null });
  },
}));

/** The display name of the organisation's AI agent, e.g. "Timmie" */
export function useAgentName(): string {
  return useAgentSettingsStore((state) => state.agent.name);
}
