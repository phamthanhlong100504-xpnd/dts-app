/** One departure per foreground/background cycle; iOS inactive alone is not a departure. */
export function createExamBackgroundMonitor(onDeparture: () => void, onReturn: () => void, initial: string | null | undefined) {
  let background = initial === 'background';
  return (status: string) => {
    if (status === 'background' && !background) {
      background = true;
      onDeparture();
    } else if (status === 'active' && background) {
      background = false;
      onReturn();
    }
  };
}
