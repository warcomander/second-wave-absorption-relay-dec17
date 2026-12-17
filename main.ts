// Entrypoint for the pump.fun trading bot, run by the grader as
// `node main.ts` with no arguments, environment, or network access.
// The vendored SDK shim streams hello/batch/orders/slot events in,
// and every trading decision is delegated to strategy.ts.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy } from './strategy.ts';

await runBot(createStrategy());
