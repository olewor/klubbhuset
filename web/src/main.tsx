import { WishPage } from './pages/WishPage';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, useParams } from 'react-router';
import './styles.css';
import { AuthProvider } from './auth';
import { ClubProvider, useClub } from './club';
import { ToastProvider, CenterSpinner, useToast } from './components/ui';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { CalendarPage } from './pages/CalendarPage';
import { NewBookingPage } from './pages/NewBookingPage';
import { MinePage } from './pages/MinePage';
import { AdminPage } from './pages/AdminPage';
import { ScreenPage } from './pages/ScreenPage';
import { TeamsPage, TeamPage } from './pages/TeamPage';
import { RentalPage } from './pages/RentalPage';
import { listenForeground } from './push';
import { PlatformPage } from './pages/PlatformPage';
import { RegisterClubPage } from './pages/RegisterClubPage';
import { SetupPage } from './pages/SetupPage';
import { ShopPage } from './pages/ShopPage';
import { ClubSuggestionPage } from './pages/ClubSuggestionPage';
import { TrialPage } from './pages/TrialPage';
import { firebaseConfig } from './firebase';
import { NotFound } from './components/NotFound';

/**
 * Når appen har eget domene (VITE_APP_HOST, f.eks. app.lagtid.no), sendes besøk på standardadressene
 * til Firebase ({prosjekt}.web.app og .firebaseapp.com) videre dit, med samme sti. Gamle lenker
 * i e-post og bokmerker virker da fortsatt. Forhåndsvisninger (prosjekt--kanal.web.app) berøres ikke.
 */
function redirectToAppHost(): boolean {
  const target = import.meta.env.VITE_APP_HOST as string | undefined;
  const p = firebaseConfig.projectId;
  const h = location.hostname;
  if (!target || h === target || (h !== `${p}.web.app` && h !== `${p}.firebaseapp.com`)) return false;
  location.replace(`https://${target}${location.pathname}${location.search}${location.hash}`);
  return true;
}


function ClubRoutes() {
  const { clubId = '' } = useParams();
  useEffect(() => {
    if (clubId) localStorage.setItem('klubbhuset.lastClub', clubId);
  }, [clubId]);
  return (
    <ClubProvider clubId={clubId}>
      <ClubGate>
        <Routes>
          <Route index element={<CalendarPage />} />
          <Route path="book" element={<NewBookingPage />} />
          <Route path="mine" element={<MinePage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="oppstart" element={<SetupPage />} />
          <Route path="skjerm" element={<ScreenPage />} />
          <Route path="lag" element={<TeamsPage />} />
          <Route path="lag/:teamId" element={<TeamPage />} />
          <Route path="leie" element={<RentalPage />} />
          <Route path="provetrening" element={<TrialPage />} />
          <Route path="forslag" element={<ClubSuggestionPage />} />
          <Route path="onsker/:roundId" element={<WishPage />} />
          <Route path="salg/:dugnadId" element={<ShopPage />} />
          <Route path="salg/:dugnadId/:sellerId" element={<ShopPage />} />
          <Route path="*" element={<NotFound home={`/c/${clubId}`} homeLabel="Til kalenderen" />} />
        </Routes>
      </ClubGate>
    </ClubProvider>
  );
}

function ClubGate({ children }: { children: React.ReactNode }) {
  const { loading, notFound } = useClub();
  if (loading) return <CenterSpinner />;
  if (notFound) {
    localStorage.removeItem('klubbhuset.lastClub');
    return <div className="center-page"><div className="card">Fant ikke klubben. Sjekk lenken.</div></div>;
  }
  return <>{children}</>;
}

function ForegroundPush() {
  const toast = useToast();
  useEffect(() => { listenForeground((t, b) => toast(`${t}: ${b}`)); }, [toast]);
  return null;
}

if (!redirectToAppHost()) createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <ToastProvider>
        <ForegroundPush />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/logg-inn" element={<LoginPage />} />
            <Route path="/drift" element={<PlatformPage />} />
            <Route path="/ny-klubb" element={<RegisterClubPage />} />
            <Route path="/c/:clubId/*" element={<ClubRoutes />} />
            <Route path="*" element={<NotFound home="/" homeLabel="Til forsiden" />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  </StrictMode>,
);
