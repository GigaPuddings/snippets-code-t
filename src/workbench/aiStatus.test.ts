import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { getAiProviderStatusSnapshots } from '@/ai';
import {
  registerPluginAiProvider,
  unregisterAiProvidersForPlugin
} from '@/plugins/ai-providers';
import { summarizeWorkbenchAi } from './summary';
import { buildWorkbenchMetrics } from './metrics';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

afterEach(() => {
  unregisterAiProvidersForPlugin('local-ai');
});

const localStatus = (hasModel: boolean, stoppedForIdle: boolean) => ({
  running: false,
  healthy: false,
  baseUrl: 'http://127.0.0.1:39281',
  ctxSize: 4096,
  activeRequests: 0,
  idleTimeoutMinutes: 10,
  keepAlive: false,
  autoStartOnRequest: true,
  stoppedForIdle,
  runtimeAvailable: true,
  modelScan: {
    modelDir: 'E:/models',
    exists: true,
    mainModels: hasModel ? ['E:/models/test.gguf'] : [],
    mmprojModels: [],
    selectedModelPath: hasModel ? 'E:/models/test.gguf' : null
  }
});

async function workbenchAiMetric(hasModel: boolean, stoppedForIdle: boolean) {
  registerPluginAiProvider('local-ai', {
    id: 'local-ai',
    label: 'Local AI',
    capabilities: ['chat'],
    async getStatus() {
      return { available: true, healthy: false };
    },
    async chat() {
      throw new Error('No chat request expected during a status check');
    }
  });
  vi.mocked(invoke).mockResolvedValueOnce(
    localStatus(hasModel, stoppedForIdle)
  );
  const snapshots = await getAiProviderStatusSnapshots({
    isPluginEnabled: (id) => id === 'local-ai'
  });
  const ai = summarizeWorkbenchAi(snapshots);
  const metric = buildWorkbenchMetrics({
    t: (key) => key,
    workspaceRoot: '',
    workspaceFailed: false,
    pluginsFailed: false,
    categoriesCount: 0,
    content: null,
    plugins: null,
    search: null,
    ai,
    settingsAction: () => ({ label: 'AI', path: '/settings' })
  }).find((entry) => entry.id === 'ai');
  return { status: snapshots[0]?.status, metric };
}

describe('workbench local AI availability', () => {
  it('counts a model whose process stopped due to inactivity', async () => {
    const { status, metric } = await workbenchAiMetric(true, true);
    expect(status).toMatchObject({
      available: true,
      healthy: false,
      modelName: 'test.gguf'
    });
    expect(metric).toMatchObject({
      value: 1,
      detail: 'settings.workbench.metrics.aiIdle'
    });
  });

  it('shows that the model needs configuration after its file disappears', async () => {
    const { status, metric } = await workbenchAiMetric(false, true);
    expect(status).toMatchObject({ available: false, modelName: '' });
    expect(metric).toMatchObject({
      value: 0,
      detail: 'localAi.noAvailableModel'
    });
  });
});
