#!/usr/bin/env node
/**
 * `npm run check:providers`
 *
 * Prints the active provider for every integration (mock/local/live). For each
 * selected real provider it performs a harmless live ping and reports PASS or
 * FAIL. Missing credentials fail fast with the exact env var name.
 */
async function main() {
  try {
    const [{ env }, providersModule] = await Promise.all([
      import('../src/config/env.js'),
      import('../src/providers/index.js'),
    ]);

    const { formatActiveProviders, getProviders, checkProviders } = providersModule;
    const active = getProviders(env);

    console.log(`[providers] ${env.APP_NAME} provider configuration`);
    console.log(`[providers] active: ${formatActiveProviders(active)}`);

    const results = await checkProviders({ config: env, providers: active });

    for (const result of results) {
      const status = result.status === 'pass' ? 'PASS' : 'FAIL';
      const mode = result.mode.padEnd(5);
      console.log(
        `${status}  ${result.domain.padEnd(9)} ${result.envVar}=${result.selected} [${mode}] ${result.detail}`,
      );
    }

    const failed = results.filter((result) => !result.ok);
    const liveCount = results.filter((result) => result.mode === 'live').length;
    console.log(
      `[providers] ${results.length - failed.length}/${results.length} passed ` +
        `(${liveCount} live, ${results.length - liveCount} mock/local)`,
    );

    if (failed.length > 0) {
      console.error(
        `[providers] ${failed.length} provider check(s) failed: ${failed
          .map((result) => result.domain)
          .join(', ')}`,
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`[providers] Configuration error: ${error?.message || error}`);
    process.exitCode = 1;
  }
}

void main();
