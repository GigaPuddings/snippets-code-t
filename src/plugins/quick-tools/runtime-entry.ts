import type { PluginFrontendRuntimeContext } from '../runtime';
import { createQuickToolsSearchProvider } from './searchProvider';

export function activate(context: PluginFrontendRuntimeContext): void {
  context.search.registerProvider(
    createQuickToolsSearchProvider(context.network.fetch)
  );
}

export default activate;
