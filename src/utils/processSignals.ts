/**
 * Bridges `SIGINT`, `SIGTERM`, and `SIGHUP` into an `AbortSignal` for the
 * duration of `work`, ignoring repeat signals once aborted and removing all
 * listeners on completion.
 */
export async function withAbortSignals<T>(
  onSignal: (signal: string) => void,
  work: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const handle = (signal: string) => {
    if (controller.signal.aborted) return;
    onSignal(signal);
    controller.abort();
  };
  const onSigint = () => handle('SIGINT');
  const onSigterm = () => handle('SIGTERM');
  const onSighup = () => handle('SIGHUP');

  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  process.on('SIGHUP', onSighup);
  try {
    return await work(controller.signal);
  } finally {
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
    process.removeListener('SIGHUP', onSighup);
  }
}
