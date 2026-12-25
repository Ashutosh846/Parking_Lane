import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { AuthProvider, Guard, StaffLayout, Login, Profile, useAuth } from './Auth';
import { PublicHome, PublicDetail, About } from './Public';
import { Dashboard, ParkingList, ParkingDetail, SurveyPage, RevisionsQueue } from './Staff';
import { Users, Areas, AuditPage, OwnersAdmin, AssignmentsAdmin } from './Admin';
import { OwnerLogin, OwnerRegister, OwnerLayout, OwnerRoutes } from './Owner';
import { R, ToastProvider } from './ui';
import { staffLandingPath } from './staff-navigation';
import { Reports, Analytics, CodePage, ReportTracking, ReportSubmission } from './Extensions';
import { RestrictedZones } from './RestrictedZones';
import './styles.css';
import './map-first.css';

function Message({ code }) {
    return (
        <main className="center">
            <div>
                <h1>{code === 403 ? 'Access denied' : 'Page not found'}</h1>
                <p className="muted">{code === 403 ? 'Your role does not permit this page.' : 'The requested page does not exist.'}</p>
                <Link className="primary mt-4" to="/">Return to public map</Link>
            </div>
        </main>
    );
}

function StaffIndex() {
    const { user } = useAuth();
    return <Navigate to={staffLandingPath(user)} replace />;
}

function StaffDashboard() {
    const { user } = useAuth();
    return user.role === R.A ? <Navigate to={staffLandingPath(user)} replace /> : <Dashboard />;
}

function App() {
    return (
        <BrowserRouter>
            <ToastProvider>
                <AuthProvider>
                    <Routes>
                        <Route path="/" element={<PublicHome />} />
                        <Route path="/parking/:id" element={<PublicDetail />} />
                        <Route path="/p/:code" element={<CodePage />} />
                        <Route path="/report/new" element={<ReportSubmission />} />
                        <Route path="/report/:reference" element={<ReportTracking />} />
                        <Route path="/about" element={<About />} />

                        <Route path="/owner/login" element={<OwnerLogin />} />
                        <Route path="/owner/register" element={<OwnerRegister />} />
                        <Route path="/owner/*" element={<OwnerLayout />}>
                            <Route path="*" element={<OwnerRoutes />} />
                        </Route>

                        <Route path="/staff/login" element={<Login />} />
                        <Route path="/staff" element={<Guard><StaffLayout /></Guard>}>
                            <Route index element={<StaffIndex />} />
                            <Route path="dashboard" element={<StaffDashboard />} />
                            <Route path="parking" element={<ParkingList key="parking" />} />
                            <Route path="parking/new" element={<Guard roles={[R.A, R.S]}><SurveyPage /></Guard>} />
                            <Route path="parking/:id" element={<ParkingDetail />} />
                            <Route path="parking/:id/edit" element={<Guard roles={[R.A, R.S]}><SurveyPage /></Guard>} />
                            <Route path="reviews" element={<Guard roles={[R.A, R.T]}><ParkingList key="reviews" reviews /></Guard>} />
                            <Route path="reviews/:id" element={<Guard roles={[R.A, R.T]}><ParkingDetail /></Guard>} />
                            <Route path="revisions" element={<Guard roles={[R.A, R.T]}><RevisionsQueue /></Guard>} />
                            <Route path="owners" element={<Guard roles={[R.A]}><OwnersAdmin /></Guard>} />
                            <Route path="areas" element={<Guard roles={[R.A]}><Areas /></Guard>} />
                            <Route path="assignments" element={<Guard roles={[R.A, R.S]}><AssignmentsAdmin /></Guard>} />
                            <Route path="users" element={<Guard roles={[R.A]}><Users /></Guard>} />
                            <Route path="reports" element={<Guard roles={[R.A, R.T]}><Reports /></Guard>} />
                            <Route path="restricted-zones" element={<Guard roles={[R.A, R.T]}><RestrictedZones /></Guard>} />
                            <Route path="analytics" element={<Guard roles={[R.A]}><Analytics /></Guard>} />
                            <Route path="audit" element={<AuditPage />} />
                            <Route path="profile" element={<Profile />} />
                        </Route>

                        <Route path="/403" element={<Message code={403} />} />
                        <Route path="*" element={<Message code={404} />} />
                    </Routes>
                </AuthProvider>
            </ToastProvider>
        </BrowserRouter>
    );
}

createRoot(document.getElementById('root')).render(<App />);
