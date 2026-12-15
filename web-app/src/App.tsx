import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  supabase,
  APP_ORIGIN,
  LANDING_ORIGIN,
  isLandingHost,
  isAppSubdomainHost,
  getSharedUserRole,
  setSharedUserRole,
} from './utils/supabase';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import AdminDashboard from './pages/AdminDashboard';
import PrincipalDashboard from './pages/PrincipalDashboard';
import FoundationDashboard from './pages/FoundationDashboard';
import ParentDashboard from './pages/ParentDashboard';
import KaihLoadingScreen from './components/KaihLoadingScreen';

function ExternalRedirect({ to, message }: { to: string; message: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);

  return <KaihLoadingScreen message={message} />;
}

function App() {
  const [session, setSession] = useState<any>(null);
  const [role, setRole] = useState<string | null>(() => {
    return getSharedUserRole() || null;
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const fetchRole = async (userId: string) => {
      try {
        const { data } = await supabase
          .from('users')
          .select('role, is_active')
          .eq('id', userId)
          .single();
        if (isMounted) {
          const userRole = data?.is_active === false ? null : (data?.role || null);
          setRole(userRole);
          setSharedUserRole(userRole);
        }
      } catch (err) {
        console.error('Error fetching role:', err);
      }
    };

    // Initial session retrieval
    supabase.auth.getSession().then(async ({ data: { session: currentSession } }) => {
      if (!isMounted) return;
      setSession(currentSession);
      if (currentSession?.user) {
        await fetchRole(currentSession.user.id);
      } else {
        setRole(null);
        setSharedUserRole(null);
      }
      if (isMounted) {
        setLoading(false);
      }
    });

    // Handle Auth Changes silently (prevent unmounting on tab switch or token refresh)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, currentSession) => {
      if (!isMounted) return;

      if (event === 'SIGNED_OUT' || !currentSession) {
        setSession(null);
        setRole(null);
        setSharedUserRole(null);
        return;
      }

      setSession(currentSession);

      // Only re-fetch role if signed in or not yet set
      if (currentSession?.user) {
        const cachedRole = getSharedUserRole();
        if (!cachedRole || event === 'SIGNED_IN') {
          await fetchRole(currentSession.user.id);
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  if (loading) {
    return <KaihLoadingScreen message="Memverifikasi Sesi Masuk..." />;
  }

  // Redirect logic based on role
  // Kepsek & Yayasan use the same rich claymorphic portal as Guru (/dashboard) in read-only monitoring mode
  const getHomeRoute = () => {
    if (role === 'admin') return '/admin';
    if (role === 'ortu') return '/parent';
    if (['guru', 'kepsek', 'yayasan'].includes(role || '')) return '/dashboard';
    return '/'; // Fallback if no role or unauthenticated
  };

  const hasValidWebRole = Boolean(session && ['admin', 'guru', 'kepsek', 'yayasan', 'ortu'].includes(role || ''));
  const homeRoute = getHomeRoute();
  const onLandingDomain = isLandingHost();
  const onAppSubdomain = isAppSubdomainHost();

  // Root domain (budiutomo.id): serves Landing Page + Login.
  // Once authenticated with a valid web role, seamlessly move user to aktivitasku.budiutomo.id
  if (onLandingDomain) {
    if (hasValidWebRole && homeRoute !== '/') {
      return (
        <ExternalRedirect
          to={`${APP_ORIGIN}${homeRoute}`}
          message="Membuka Portal AKTIVITASKU..."
        />
      );
    }
    return <Login />;
  }

  // App subdomain (aktivitasku.budiutomo.id): requires active session,
  // otherwise returns user to budiutomo.id for login
  if (onAppSubdomain && !hasValidWebRole) {
    return (
      <ExternalRedirect
        to={`${LANDING_ORIGIN}/`}
        message="Mengarahkan ke Halaman Masuk..."
      />
    );
  }

  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={!hasValidWebRole ? <Login /> : <Navigate to={homeRoute} replace />}
        />
        <Route
          path="/dashboard"
          element={
            session && ['guru', 'admin', 'kepsek', 'yayasan'].includes(role || '') ? (
              <Dashboard />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/admin"
          element={
            session && role === 'admin' ? (
              <AdminDashboard />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/parent"
          element={
            session && role === 'ortu' ? (
              <ParentDashboard />
            ) : (
              <Navigate to={homeRoute} replace />
            )
          }
        />
        {/* Forward legacy routes to /dashboard for unified leadership experience */}
        <Route
          path="/principal"
          element={
            session && ['kepsek', 'admin'].includes(role || '') ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <PrincipalDashboard />
            )
          }
        />
        <Route
          path="/foundation"
          element={
            session && ['yayasan', 'admin'].includes(role || '') ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <FoundationDashboard />
            )
          }
        />
        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
