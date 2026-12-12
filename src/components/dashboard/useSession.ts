"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { SessionDTO } from "@/lib/types";

/**
 * Who is signed in and what their role may do, used only to show or hide controls (the server checks every action again).
 * While the answer is not in, or if it cannot be loaded, `can()` says yes: the page then behaves as it always did and the server
 * still refuses what the person is not allowed to do, with its own message.
 */
export function useSession(): { session: SessionDTO | null; loaded: boolean; can: (action: string) => boolean } {
  const [state, setState] = useState<{ session: SessionDTO | null; loaded: boolean }>({ session: null, loaded: false });

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.me())
      .then((session) => !cancelled && setState({ session: session ?? null, loaded: true }))
      .catch(() => !cancelled && setState({ session: null, loaded: true }));
    return () => {
      cancelled = true;
    };
  }, []);

  const { session } = state;
  return { session, loaded: state.loaded, can: (action) => (session ? session.permissions.includes(action) : true) };
}
