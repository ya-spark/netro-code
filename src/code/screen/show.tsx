import { render } from 'ink';
import { App, type AppProps } from './app.js';

/** Shows the chat until the person closes it. */
export async function show(props: AppProps): Promise<void> {
  // The person closes it with Ctrl+C too, but what is under way is put away first.
  const screen = render(<App {...props} />, { exitOnCtrlC: false });
  const end = () => screen.unmount();
  const signals = ['SIGTERM', 'SIGHUP'] as const;
  for (const signal of signals) process.once(signal, end);
  try {
    await screen.waitUntilExit();
  } finally {
    for (const signal of signals) process.off(signal, end);
  }
}
