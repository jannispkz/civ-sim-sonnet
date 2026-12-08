import { useEffect } from 'preact/hooks';

export function useMountEffect(setup: () => void | (() => void)) {
  useEffect(setup, []);
}
