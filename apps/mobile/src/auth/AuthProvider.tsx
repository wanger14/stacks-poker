import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getMyProfile, type Profile } from "../lib/api";
import { supabase } from "../lib/supabase";

/**
 * demo             : no Supabase keys, app runs on sample data
 * loading          : checking the saved session
 * signed_out       : show sign-in
 * needs_onboarding : signed in but no profile yet (age gate, username)
 * ready            : signed in with a profile
 * error            : couldn't load the profile (usually offline); offer retry
 */
export type AuthStatus = "demo" | "loading" | "signed_out" | "needs_onboarding" | "ready" | "error";

interface AuthValue {
  status: AuthStatus;
  session: Session | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<AuthStatus>(supabase ? "loading" : "demo");

  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setProfile(null);
      setStatus("signed_out");
      return;
    }
    try {
      const p = await getMyProfile(s.user.id);
      setProfile(p);
      setStatus(p ? "ready" : "needs_onboarding");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      // Defer: calling Supabase inside this callback can deadlock (documented supabase-js caveat).
      setTimeout(() => load(s), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [load]);

  const refreshProfile = useCallback(() => load(session), [load, session]);
  const value = useMemo(() => ({ status, session, profile, refreshProfile }), [status, session, profile, refreshProfile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
