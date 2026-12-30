// ============================================================
// FirmaActaCliente.jsx — Página pública /firma-acta/:token
// El cliente revisa el acta de terreno y la firma desde su celular o PC,
// sin cuenta en el portal. Solo lee y firma a través de funciones de la
// base (fn_acta_publica / fn_acta_firmar_cliente); el link es de un uso.
// ============================================================
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { FirmaCanvas } from '../components/modules/TabActa'
import { LOGO_WSS_DATAURI } from '../lib/logoWss'

const fechaCL = f => f ? String(f).slice(0, 10).split('-').reverse().join('-') : '—'
const hhmm = h => h ? String(h).slice(0, 5) : ''

function Fila({ k, v }) {
  if (!v) return null
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 34%) 1fr', gap: 8, padding: '7px 0', borderBottom: '1px solid #EEF2F7', fontSize: 13.5 }}>
      <div style={{ color: '#64748B', fontWeight: 600 }}>{k}</div>
      <div style={{ color: '#0F172A', whiteSpace: 'pre-wrap' }}>{v}</div>
    </div>
  )
}

export default function FirmaActaCliente() {
  const { token } = useParams()
  const [acta, setActa] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)
  const [nombre, setNombre] = useState('')
  const [rut, setRut] = useState('')       // solo lectura (lo ingresa el inspector)
  const [cargo, setCargo] = useState('')   // solo lectura (lo ingresa el inspector)
  const [firma, setFirma] = useState(null)
  const [acepto, setAcepto] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [listo, setListo] = useState(null)
  const [errForm, setErrForm] = useState('')

  useEffect(() => {
    supabase.rpc('fn_acta_publica', { p_token: token }).then(({ data, error: e }) => {
      if (e) setError(e.message)
      else {
        setActa(data)
        setNombre(data?.nombre_cliente || data?.atencion || '')
        setCargo(data?.cargo_cliente || '')
        setRut(data?.rut_cliente || '')
      }
      setCargando(false)
    })
  }, [token])

  async function firmar() {
    setErrForm('')
    if (nombre.trim().length < 3) return setErrForm('Escribe tu nombre completo')
    if (!firma) return setErrForm('Firma en el recuadro')
    if (!acepto) return setErrForm('Confirma que revisaste el acta')
    setEnviando(true)
    const { data, error: e } = await supabase.rpc('fn_acta_firmar_cliente', {
      // RUT y cargo no los envía el cliente: quedan los del inspector
      p_token: token, p_nombre: nombre.trim(), p_rut: '', p_cargo: '', p_firma_b64: firma,
    })
    setEnviando(false)
    if (e) return setErrForm(e.message)
    setListo(data)
    // Aviso al inspector (si falla, la firma ya quedó guardada)
    if (data?.aviso_a) {
      supabase.functions.invoke('enviar-email', {
        body: {
          to: data.aviso_a,
          subject: `[WSS] Acta ${data.codigo_acta} firmada por el cliente · OT ${data.ot_numero}`,
          html: `<p>El cliente <b>${nombre.trim()}</b> firmó el acta <b>${data.codigo_acta}</b> (OT ${data.ot_numero}) el ${new Date().toLocaleString('es-CL')}.</p>
                 <p>Entra al portal, pestaña Actas de la OT, y genera el PDF con la firma del cliente.</p>`,
        },
      }).catch(() => {})
    }
  }

  const caja = { maxWidth: 760, margin: '0 auto', padding: '16px 14px 48px', fontFamily: 'Arial, Helvetica, sans-serif', color: '#0F172A' }
  const tarjeta = { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: '16px 18px', marginBottom: 14 }
  const inp = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 15 }

  const Cabecera = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
      <img src={LOGO_WSS_DATAURI} alt="WSS" style={{ width: 120, height: 'auto' }} />
      <div>
        <div style={{ fontWeight: 900, color: '#1A3A5C', fontSize: 18 }}>Acta de Terreno {acta?.codigo_acta || ''}</div>
        <div style={{ fontSize: 12, color: '#64748B' }}>World Survey Services S.A. · División Inspección Industrial · REG-DII-001</div>
      </div>
    </div>
  )

  if (cargando) return <div style={{ ...caja, textAlign: 'center', color: '#64748B' }}>Cargando acta…</div>

  if (error) return (
    <div style={caja}>
      <div style={{ ...tarjeta, textAlign: 'center' }}>
        <div style={{ fontSize: 40 }}>🔒</div>
        <h2 style={{ color: '#1A3A5C', margin: '8px 0' }}>No se puede abrir el acta</h2>
        <p style={{ color: '#475569' }}>{error}</p>
        <p style={{ fontSize: 13, color: '#64748B' }}>Si necesitas ayuda, escribe a tu contacto en WSS.</p>
      </div>
    </div>
  )

  if (listo) return (
    <div style={caja}>
      {Cabecera}
      <div style={{ ...tarjeta, textAlign: 'center', borderColor: '#86EFAC', background: '#F0FDF4' }}>
        <div style={{ fontSize: 48 }}>✅</div>
        <h2 style={{ color: '#166534', margin: '8px 0' }}>Acta {listo.codigo_acta} firmada</h2>
        <p style={{ color: '#334155' }}>Gracias. Tu firma quedó registrada el {new Date().toLocaleString('es-CL')}.
          WSS te enviará el acta en PDF con ambas firmas.</p>
        <p style={{ fontSize: 12, color: '#64748B' }}>Este link ya no se puede volver a usar.</p>
      </div>
    </div>
  )

  const a = acta
  const fecha = a.fecha_inspeccion_fin && a.fecha_inspeccion_fin !== a.fecha_inspeccion
    ? `${fechaCL(a.fecha_inspeccion)} al ${fechaCL(a.fecha_inspeccion_fin)}` : fechaCL(a.fecha_inspeccion)
  const equipos = Array.isArray(a.equipos) ? a.equipos.filter(e => e?.nombre || e?.codigo).map(e => [e.codigo, e.nombre].filter(Boolean).join(' — ')).join('\n') : ''

  return (
    <div style={{ background: '#F1F5F9', minHeight: '100vh' }}>
      <div style={caja}>
        {Cabecera}
        <div style={{ ...tarjeta, background: '#EFF6FF', borderColor: '#BFDBFE', fontSize: 13.5, color: '#1E3A8A' }}>
          Revisa el acta de la inspección realizada y, si estás de acuerdo, fírmala al final.
          El link es personal y vence el {fechaCL(a.expira)}.
        </div>

        <div style={tarjeta}>
          <div style={{ fontWeight: 800, color: '#1A3A5C', marginBottom: 6 }}>Datos del servicio</div>
          <Fila k="Cliente" v={a.solicitante} />
          <Fila k="Orden de trabajo" v={a.ot_numero} />
          <Fila k="Dirección" v={a.direccion} />
          <Fila k="Fecha de inspección" v={fecha} />
          <Fila k="Horario en terreno" v={[hhmm(a.horario_terreno_inicio), hhmm(a.horario_terreno_fin)].filter(Boolean).join(' a ')} />
          <Fila k="Inspector(es)" v={a.inspectores_nombres} />
          <Fila k="Proyecto" v={a.proyecto} />
          <Fila k="Ensayos" v={Array.isArray(a.ensayos) ? a.ensayos.join(', ') : ''} />
          <Fila k="Procedimientos WSS" v={a.procedimientos_wss} />
          <Fila k="Norma de ejecución" v={a.norma_ejecucion} />
          <Fila k="Norma de evaluación" v={a.norma_evaluacion} />
          <Fila k="Equipos utilizados" v={equipos} />
        </div>

        <div style={tarjeta}>
          <div style={{ fontWeight: 800, color: '#1A3A5C', marginBottom: 6 }}>Alcances y resultados</div>
          <div style={{ fontSize: 13.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{a.alcances_resultados || '—'}</div>
        </div>

        {a.firma_inspector_b64 && (
          <div style={tarjeta}>
            <div style={{ fontWeight: 800, color: '#1A3A5C', marginBottom: 6 }}>Firma del inspector WSS</div>
            <img src={a.firma_inspector_b64} alt="Firma inspector" style={{ maxHeight: 80, maxWidth: '100%' }} />
            <div style={{ fontSize: 13, color: '#475569' }}>{a.nombre_inspector_firma}{a.sede_wss ? ` · Sede ${a.sede_wss}` : ''}</div>
          </div>
        )}

        <div style={{ ...tarjeta, borderColor: '#1A3A5C' }}>
          <div style={{ fontWeight: 800, color: '#1A3A5C', marginBottom: 10 }}>Tu firma</div>
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>Nombre completo *
              <input style={inp} value={nombre} onChange={e => setNombre(e.target.value)} autoComplete="name" />
            </label>
            {/* RUT y cargo los registra el inspector: el cliente solo los ve */}
            {(rut || cargo) && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
                <div><div style={{ fontWeight: 600, color: '#64748B' }}>RUT</div><div>{rut || '—'}</div></div>
                <div><div style={{ fontWeight: 600, color: '#64748B' }}>Cargo</div><div>{cargo || '—'}</div></div>
              </div>
            )}
            <FirmaCanvas label="Firma aquí con el dedo o el mouse" value={firma} onChange={setFirma} />
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: '#334155' }}>
              <input type="checkbox" checked={acepto} onChange={e => setAcepto(e.target.checked)} style={{ marginTop: 3, width: 'auto' }} />
              Revisé el acta y doy conformidad de que la inspección descrita se realizó en la fecha indicada.
            </label>
            {errForm && <div style={{ fontSize: 13, color: '#B91C1C' }}>⚠ {errForm}</div>}
            <button type="button" onClick={firmar} disabled={enviando}
              style={{ padding: '13px 16px', borderRadius: 10, border: 'none', background: '#1A3A5C', color: '#fff', fontWeight: 800, fontSize: 16, cursor: 'pointer', opacity: enviando ? .7 : 1 }}>
              {enviando ? 'Guardando firma…' : '✍ Firmar acta'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
