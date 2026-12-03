import { createContext, useContext, useEffect, useState, type FC, type ReactNode } from "react";
import { clearSession, endSession, getAccessToken, getMyProfile, hasSession, session, setSession, signInWithPassword, type SessionUser } from "@/lib/dashboard-api";
import { useToast } from "@/hooks/use-toast";

interface AuthContextType {
  user: SessionUser | null;
  userRole: string | null;
  userAttribute: string | null;
  userName: string | null;
  allowedProgrammes: Record<string, boolean> | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};

type Profile = Awaited<ReturnType<typeof getMyProfile>>;
const profileUser = (profile: Profile): SessionUser => ({
  id: String(profile.id), email: profile.email, displayName: profile.name,
});
const programmeMap = (profile: Profile) => Object.fromEntries(profile.programmes.map((programme) => [programme.name, true]));

export const AuthProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [allowedProgrammes, setAllowedProgrammes] = useState<Record<string, boolean> | null>(null);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  const applyProfile = (profile: Profile) => {
    const dashboardUser = profileUser(profile);
    const access = getAccessToken();
    if (access) setSession({ access }, dashboardUser);
    setUser(dashboardUser);
    setUserRole(profile.role);
    setUserName(profile.name || profile.email);
    setAllowedProgrammes(programmeMap(profile));
  };

  useEffect(() => {
    if (!hasSession()) {
      setLoading(false);
      return;
    }
    getMyProfile().then(applyProfile).catch(clearSession).finally(() => setLoading(false));
  }, []);

  const signIn = async (email: string, password: string) => {
    setLoading(true);
    try {
      const tokens = await signInWithPassword(email, password);
      setSession(tokens, null);
      applyProfile(await getMyProfile());
      toast({ title: "Welcome back", description: "You have successfully signed in." });
    } catch (error) {
      clearSession();
      const message = error instanceof Error ? error.message : "Incorrect email or password.";
      toast({ title: "Sign in failed", description: message, variant: "destructive" });
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const signOutUser = async () => {
    await endSession();
    setUser(null); setUserRole(null); setUserName(null); setAllowedProgrammes(null);
    toast({ title: "Signed out", description: "You have been successfully signed out." });
  };

  return <AuthContext.Provider value={{ user: user ?? session.currentUser, userRole, userAttribute: userRole, userName, allowedProgrammes, loading, signIn, signOutUser }}>{children}</AuthContext.Provider>;
};
