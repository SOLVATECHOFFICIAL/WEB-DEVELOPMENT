import { useEffect, useState } from 'react';
import { subscribeToRegistrationStatus } from '../services/registrationService';

export function useRegistrationStatus(): {
  loading: boolean;
  registrationOpen: boolean;
} {
  const [state, setState] = useState<{
    loading: boolean;
    registrationOpen: boolean;
  }>({
    loading: true,
    registrationOpen: false,
  });

  useEffect(() => {
    const unsub = subscribeToRegistrationStatus((status) => {
      if (status.resolved) {
        setState({
          loading: false,
          registrationOpen: status.registrationOpen,
        });
      }
    });
    return unsub;
  }, []);

  return state;
}
