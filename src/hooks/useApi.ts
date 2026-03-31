import { useAuth } from "@clerk/clerk-react";
import { useMemo } from "react";
import { makeApiClient } from "@/lib/api";

export function useApi() {
  const { getToken } = useAuth();
  return useMemo(
    () => makeApiClient(() => getToken()),
    // getToken is stable across renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}
