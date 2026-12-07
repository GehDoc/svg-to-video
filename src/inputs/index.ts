export type { CLIRendererStrategy, CLISetupOptions } from './types.js';
export { SvgCLIStrategy } from './SvgCLIStrategy.js';
export { LottieCLIStrategy } from './LottieCLIStrategy.js';
export {
  CLIInputStrategyRegistry,
  cliInputStrategyRegistry,
  detectCliInputProvider,
} from './registry.js';
