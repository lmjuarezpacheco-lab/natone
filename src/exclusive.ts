/**
 * Runs one task at a time. A call made while a task runs is dropped, so a double click cannot roll or write
 * twice. `onChange` hears when the runner becomes busy and free again, to disable buttons meanwhile.
 */
export function exclusive(onChange: (busy: boolean) => void) {
  let running = false;
  return async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    if (running) return undefined;
    running = true;
    onChange(true);
    try {
      return await task();
    } finally {
      running = false;
      onChange(false);
    }
  };
}
