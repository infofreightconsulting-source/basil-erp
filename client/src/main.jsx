import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth, homeFor } from './auth.jsx';
import Shell from './components/Shell.jsx';
import Login from './pages/Login.jsx';
import Command from './pages/Command.jsx';
import Briefing from './pages/Briefing.jsx';
import Alerts from './pages/Alerts.jsx';
import Patients from './pages/Patients.jsx';
import PatientDetail from './pages/PatientDetail.jsx';
import Access from './pages/Access.jsx';
import Audit from './pages/Audit.jsx';
import Users from './pages/Users.jsx';
import Home from './pages/Home.jsx';
import { TourProvider } from './components/Tour.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { NotificationsProvider } from './components/Notifications.jsx';
import Notifications from './pages/Notifications.jsx';
import Desk from './pages/Desk.jsx';
import Pharmacy from './pages/Pharmacy.jsx';
import { PrintDischarge, PrintBill } from './pages/Print.jsx';
import PatientApp from './patient/PatientApp.jsx';
import Display from './display/Display.jsx';
import Clinic from './pages/Clinic.jsx';
import Journey from './pages/Journey.jsx';
import Radiology from './pages/Radiology.jsx';
import Stores from './pages/Stores.jsx';
import People from './pages/People.jsx';
import Accounts from './pages/Accounts.jsx';
import Doctors, { DoctorDetail } from './pages/Doctors.jsx';
import Finance from './pages/Finance.jsx';
import { Housekeeping, Lab, Theatre, GuardDesk } from './pages/Frontline.jsx';
import Pay from './pages/Pay.jsx';

function Guard({ module, children }) {
  const { me } = useAuth();
  if (module && !me.user.modules.includes(module)) return <Navigate to={homeFor(me.user.modules)} replace />;
  return children;
}

function App() {
  const { me, loading } = useAuth();
  if (loading) return <div className="grid h-full place-items-center text-ink-soft">Opening Basil…</div>;
  if (!me) return (
    <Routes>
      <Route path="*" element={<Login />} />
    </Routes>
  );
  // Printed documents open in their own tab, without the app's sidebar and header.
  if (window.location.pathname.startsWith('/print/')) {
    return (
      <Routes>
        <Route path="/print/discharge/:id" element={<PrintDischarge />} />
        <Route path="/print/bill/:id" element={<PrintBill />} />
      </Routes>
    );
  }
  return (
    <NotificationsProvider>
    <TourProvider>
    <Shell>
      <Routes>
        <Route path="/home" element={<Guard module="home"><Home /></Guard>} />
        <Route path="/" element={<Navigate to={homeFor(me.user.modules)} replace />} />
        <Route path="/login" element={<Navigate to={homeFor(me.user.modules)} replace />} />
        <Route path="/command" element={<Guard module="command"><Command /></Guard>} />
        <Route path="/briefing" element={<Guard module="briefing"><Briefing /></Guard>} />
        <Route path="/alerts" element={<Guard module="alerts"><Alerts /></Guard>} />
        <Route path="/patients" element={<Guard module="patients"><Patients /></Guard>} />
        <Route path="/patients/:id" element={<Guard module="patients"><PatientDetail /></Guard>} />
        <Route path="/desk" element={<Guard module="desk"><Desk /></Guard>} />
        <Route path="/pharmacy" element={<Guard module="pharmacy"><Pharmacy /></Guard>} />
        <Route path="/clinic" element={<Guard module="clinic"><Clinic /></Guard>} />
        <Route path="/journey" element={<Guard module="journey"><Journey /></Guard>} />
        <Route path="/radiology" element={<Guard module="radiology"><Radiology /></Guard>} />
        <Route path="/stores" element={<Guard module="stores"><Stores /></Guard>} />
        <Route path="/people" element={<Guard module="hr"><People /></Guard>} />
        <Route path="/accounts" element={<Guard module="accounts"><Accounts /></Guard>} />
        <Route path="/doctors" element={<Guard module="doctors"><Doctors /></Guard>} />
        <Route path="/doctors/:id" element={<Guard module="doctors"><DoctorDetail /></Guard>} />
        <Route path="/finance" element={<Guard module="finance"><Finance /></Guard>} />
        <Route path="/pay" element={<Guard module="pay"><Pay /></Guard>} />
        <Route path="/housekeeping" element={<Guard module="housekeeping"><Housekeeping /></Guard>} />
        <Route path="/lab" element={<Guard module="lab"><Lab /></Guard>} />
        <Route path="/theatre" element={<Guard module="theatre"><Theatre /></Guard>} />
        <Route path="/guard" element={<Guard module="guard"><GuardDesk /></Guard>} />
        <Route path="/access" element={<Guard module="access"><Access /></Guard>} />
        <Route path="/audit" element={<Guard module="audit"><Audit /></Guard>} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/users" element={<Guard module="users"><Users /></Guard>} />
        <Route path="/no-access" element={<p className="p-8 text-ink-soft">Your role has no modules switched on yet. Ask the system administrator.</p>} />
        <Route path="*" element={<Navigate to={homeFor(me.user.modules)} replace />} />
      </Routes>
    </Shell>
    </TourProvider>
    </NotificationsProvider>
  );
}

// One web address, three faces: the patient app (/app), the waiting-hall display (/display) and the staff ERP.
const face = window.location.pathname.startsWith('/app') ? 'patient' : window.location.pathname.startsWith('/display') ? 'display' : 'staff';
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      {face === 'patient' ? <PatientApp /> : face === 'display' ? <Display /> : <AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider>}
    </BrowserRouter>
  </React.StrictMode>,
);
