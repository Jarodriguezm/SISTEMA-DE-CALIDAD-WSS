import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/AuthContext'
import Layout from './components/layout/Layout'
import OfflineIndicator from './components/OfflineIndicator'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import OTs from './pages/OTs'
import DetalleOT from './pages/DetalleOT'
import Auditoria from './pages/Auditoria'
import Usuarios from './pages/Usuarios'
import Asignaciones from './pages/Asignaciones'
import Actas from './pages/Actas'
import ReservaInformes from './pages/ReservaInformes'
import Calendario from './pages/Calendario'
import Jornada from './pages/Jornada'
// Radar comercial en pausa: reactivar import y ruta cuando se suba src/pages/Radar.jsx
// import Radar from './pages/Radar'
import Clientes from './pages/Clientes'
import Procedimientos from './pages/Procedimientos'
import Acreditaciones from './pages/Acreditaciones'
import Informes from './pages/Informes'
import NuevoInforme from './pages/NuevoInforme'
import FirmaActaCliente from './pages/FirmaActaCliente'
import DetalleInforme from './pages/DetalleInforme'
import Documentos from './pages/Documentos'
import Supervisor from './pages/Supervisor'
import Personal from './pages/Personal'
import EPP from './pages/EPP'
import Arranque from './pages/Arranque'
import MatrizRiesgos from './pages/MatrizRiesgos'
import './styles/global.css'
import { useRegisterSW } from 'virtual:pwa-register/react'

// Ruta protegida
function RutaPrivada({ children }) {
  const { usuario, cargando } = useAuth()

  // Carga inicial (aún no sabemos si hay sesión) → mostrar spinner
  // Si YA hay usuario y solo está recargando datos (ej: token refresh) → NO desmontar
  if (cargando && !usuario) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        background: 'var(--fondo)'
      }}>
        <div className="spinner" style={{ width: 40, height: 40 }} />
        <p style={{ color: 'var(--gris)' }}>Cargando sistema WSS...</p>
      </div>
    )
  }

  if (!usuario) return <Navigate to="/login" replace />

  return <Layout>{children}</Layout>
}

function AppRoutes() {
  const { usuario, cargando } = useAuth()

  // Solo bloquear en carga inicial — si ya hay usuario, seguir mostrando la app
  if (cargando && !usuario) return null

  return (
    <Routes>
      {/* ── RUTAS PÚBLICAS (sin login) ────────────────────────
          Se enlazan desde cotizaciones y material comercial.  */}
      <Route path="/matriz-riesgos"  element={<MatrizRiesgos />} />
      <Route path="/matriz-de-riesgos" element={<Navigate to="/matriz-riesgos" replace />} />
      <Route path="/miper"           element={<Navigate to="/matriz-riesgos" replace />} />
      {/* Firma remota del acta por el cliente (link único, sin cuenta) */}
      <Route path="/firma-acta/:token" element={<FirmaActaCliente />} />

      <Route
        path="/login"
        element={usuario ? <Navigate to="/dashboard" replace /> : <Login />}
      />

      <Route path="/" element={<Navigate to="/dashboard" replace />} />

      <Route path="/dashboard" element={
        <RutaPrivada><Dashboard /></RutaPrivada>
      } />

      <Route path="/ots" element={<RutaPrivada><OTs /></RutaPrivada>} />
      <Route path="/ots/:numero" element={<RutaPrivada><DetalleOT /></RutaPrivada>} />
      <Route path="/ots/:numero/editar" element={<RutaPrivada><DetalleOT /></RutaPrivada>} />

      <Route path="/asignaciones" element={<RutaPrivada><Asignaciones /></RutaPrivada>} />
      <Route path="/actas" element={<RutaPrivada><Actas /></RutaPrivada>} />
      <Route path="/reservas" element={<RutaPrivada><ReservaInformes /></RutaPrivada>} />
      <Route path="/reservas-informes" element={<RutaPrivada><ReservaInformes /></RutaPrivada>} />

      <Route path="/usuarios" element={<RutaPrivada><Usuarios /></RutaPrivada>} />
      <Route path="/calendario" element={<RutaPrivada><Calendario /></RutaPrivada>} />
      <Route path="/jornada" element={<RutaPrivada><Jornada /></RutaPrivada>} />
      {/* <Route path="/radar" element={<RutaPrivada><Radar /></RutaPrivada>} /> */}
      <Route path="/clientes" element={<RutaPrivada><Clientes /></RutaPrivada>} />
      <Route path="/procedimientos" element={<RutaPrivada><Procedimientos /></RutaPrivada>} />
      <Route path="/acreditaciones" element={<RutaPrivada><Acreditaciones /></RutaPrivada>} />
      <Route path="/informes" element={<RutaPrivada><Informes /></RutaPrivada>} />
      <Route path="/informes/nuevo" element={<RutaPrivada><NuevoInforme /></RutaPrivada>} />
      <Route path="/informes/:id" element={<RutaPrivada><DetalleInforme /></RutaPrivada>} />
      <Route path="/documentos" element={<RutaPrivada><Documentos /></RutaPrivada>} />

      <Route path="/supervisor" element={<RutaPrivada><Supervisor /></RutaPrivada>} />
      <Route path="/personal"   element={<RutaPrivada><Personal /></RutaPrivada>} />
      <Route path="/epp"        element={<RutaPrivada><EPP /></RutaPrivada>} />
      <Route path="/arranque"   element={<RutaPrivada><Arranque /></RutaPrivada>} />

      <Route path="/auditoria" element={<RutaPrivada><Auditoria /></RutaPrivada>} />
      <Route path="/catalogos" element={<RutaPrivada><Navigate to="/dashboard" replace /></RutaPrivada>} />
      <Route path="/admin" element={<RutaPrivada><Navigate to="/dashboard" replace /></RutaPrivada>} />

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  // Registrar Service Worker para PWA offline
  useRegisterSW({ immediate: true })

  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        <OfflineIndicator />
      </AuthProvider>
    </BrowserRouter>
  )
}
