import { useState } from 'react';
import { useToast } from './components/ui';
import { errorText } from './firebase';

/** Kjører en handling med opptatt-tilstand og viser resultat eller forståelig feilmelding. */
export function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
