// ============================================================
// TabActa.jsx — Actas de Terreno REG-DII-001
// Modo digital (formulario completo + firmas canvas)
// Modo manual  (subir foto/scan del acta en papel)
// ============================================================
import { useState, useRef, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/AuthContext'
import { generarPdfActa, guardarArchivoActa, nombreArchivoActa, codigoActa, REVISION_ACTA } from '../../lib/actaPdf'

// Tras guardar el acta: genera el PDF (digital) o toma el archivo (manual),
// lo sube a la carpeta Drive de la etapa 08 con el N° correlativo en el
// nombre. Si falla, el acta igual queda guardada y se puede reintentar.
async function archivarActa(acta, ot, usuario, archivoManual = null) {
  try {
    let blob, nombre
    if (archivoManual) {
      const ext = (archivoManual.name.split('.').pop() || 'pdf').toLowerCase()
      blob = archivoManual; nombre = nombreArchivoActa(acta, ot, ext)
    } else {
      blob = await generarPdfActa(acta, ot); nombre = nombreArchivoActa(acta, ot)
    }
    const r = await guardarArchivoActa(blob, nombre, ot, usuario)
    return { ...r, nombre }
  } catch (e) {
    return { error: e.message || 'No se pudo generar o subir el archivo' }
  }
}

const ENSAYOS = ['VT','CD','PT','MT','UT','T','CG','CTK','CS','CV','PN','UTT','PH','Otros']

// ── Datos que vienen de la asignación ────────────────────────────────────────
// La asignación guarda listas como texto ("A, B" o "A · B") y los equipos
// anexados al final de la descripción: "Equipos/instrumentos: COD — Nombre, ..."
const MARCA_EQUIPOS = 'Equipos/instrumentos:'
const listaTexto = s => String(s || '').split(/\s*[·,;]\s*/).map(x => x.trim()).filter(Boolean)

function equiposDeAsignacion(asig) {
  const d = String(asig?.descripcion_actividad || '')
  const i = d.indexOf(MARCA_EQUIPOS)
  if (i < 0) return []
  return d.slice(i + MARCA_EQUIPOS.length).split(/\s*,\s*/).map(x => x.trim()).filter(Boolean).map(x => {
    const p = x.split(/\s+[—–]\s+/)
    return p.length >= 2 ? { codigo: p[0].trim(), nombre: p.slice(1).join(' — ').trim() } : { nombre: x, codigo: '' }
  })
}

function ordenarAsignaciones(lista) {
  return [...(lista || [])].sort((a, b) =>
    String(b.fecha_inspeccion || '').localeCompare(String(a.fecha_inspeccion || '')) ||
    String(b.created_at || '').localeCompare(String(a.created_at || '')))
}

const fechaCL = f => f ? String(f).slice(0, 10).split('-').reverse().join('-') : '—'

// ── RUT chileno ───────────────────────────────────────────────────────────────
export function rutValido(r) {
  const s = String(r || '').replace(/[^0-9kK]/g, '').toUpperCase()
  if (s.length < 2) return false
  const cuerpo = s.slice(0, -1), dv = s.slice(-1)
  let suma = 0, m = 2
  for (let i = cuerpo.length - 1; i >= 0; i--) { suma += Number(cuerpo[i]) * m; m = m === 7 ? 2 : m + 1 }
  const esp = 11 - (suma % 11)
  return dv === (esp === 11 ? '0' : esp === 10 ? 'K' : String(esp))
}
export function formatearRut(r) {
  const s = String(r || '').replace(/[^0-9kK]/g, '').toUpperCase()
  if (s.length < 2) return s
  return s.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + s.slice(-1)
}
const horaFirma = f => f ? new Date(f).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

// ── Helpers de estilo ─────────────────────────────────────────────────────────
const inp = {
  width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1',
  borderRadius: 6, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box',
  outline: 'none', transition: 'border .15s',
}
const inpRO = { ...inp, background: '#F8FAFC', color: '#475569', fontWeight: 600 }

function Seccion({ titulo, children }) {
  return (
    <div style={{ marginBottom: 18, border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden' }}>
      <div style={{
        background: 'linear-gradient(135deg,#1A3A5C,#185FA5)',
        color: '#fff', padding: '7px 14px',
        fontSize: 11, fontWeight: 700, letterSpacing: '.8px', textTransform: 'uppercase',
      }}>
        {titulo}
      </div>
      <div style={{ padding: '14px 16px' }}>{children}</div>
    </div>
  )
}

function Lbl({ children }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '.3px', marginBottom: 4 }}>
      {children}
    </div>
  )
}

function G2({ children }) { return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 16px' }}>{children}</div> }
function G3({ children }) { return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px 16px' }}>{children}</div> }
function G4({ children }) { return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '12px 16px' }}>{children}</div> }

// ── Canvas firma ──────────────────────────────────────────────────────────────
export function FirmaCanvas({ label, value, onChange }) {
  // El lienzo interno se ajusta al tamaño real en pantalla (y a la
  // densidad del celular). Antes medía 280 px fijos aunque se viera más
  // ancho: el trazo caía corrido y fuera de esa zona no dibujaba.
  const ref = useRef(null)
  const drawing = useRef(false)
  const last = useRef(null)

  function estilo(ctx) {
    ctx.strokeStyle = '#1A3A5C'; ctx.fillStyle = '#1A3A5C'
    ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  }

  useEffect(() => {
    const c = ref.current
    if (!c) return
    let primera = true
    const ajustar = () => {
      const r = c.getBoundingClientRect()
      if (!r.width) return
      const dpr = window.devicePixelRatio || 1
      const previo = primera ? null : c.toDataURL('image/png')
      primera = false
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr)
      const ctx = c.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); estilo(ctx)
      const src = previo || value
      if (src) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, r.width, r.height); img.src = src }
    }
    ajustar()
    let ancho = c.getBoundingClientRect().width
    const onResize = () => { const w = c.getBoundingClientRect().width; if (Math.abs(w - ancho) > 2) { ancho = w; ajustar() } }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function pos(e) {
    const r = ref.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function start(e) {
    e.preventDefault()
    ref.current.setPointerCapture?.(e.pointerId)   // sigue el trazo aunque salga del recuadro
    drawing.current = true
    const ctx = ref.current.getContext('2d'); estilo(ctx)
    const p = pos(e); last.current = p
    ctx.beginPath(); ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2); ctx.fill()   // un toque deja un punto
  }

  function draw(e) {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = ref.current.getContext('2d')
    const p = pos(e)
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p
  }

  function stop(e) {
    if (!drawing.current) return
    drawing.current = false
    ref.current.releasePointerCapture?.(e.pointerId)
    onChange(ref.current.toDataURL('image/png'))   // se guarda al levantar, y se puede seguir firmando
  }

  function clear() {
    const c = ref.current, ctx = c.getContext('2d')
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.restore()
    onChange(null)
  }

  return (
    <div>
      <Lbl>{label}</Lbl>
      <canvas
        ref={ref}
        style={{
          border: '1px solid #CBD5E1', borderRadius: 6, cursor: 'crosshair',
          display: 'block', touchAction: 'none', background: '#FAFBFF', width: '100%', height: 130,
          userSelect: 'none', WebkitUserSelect: 'none',
        }}
        onPointerDown={start} onPointerMove={draw} onPointerUp={stop} onPointerCancel={stop}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
        <button type="button" onClick={clear}
          style={{ fontSize: 11, color: '#94A3B8', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
          Limpiar
        </button>
        {value && <span style={{ fontSize: 10, color: '#22C55E', fontWeight: 700 }}>✓ Firmado</span>}
      </div>
    </div>
  )
}

// ── Formulario digital completo ───────────────────────────────────────────────
function FormActaDigital({ ot, asignacion, onGuardada, onCancel }) {
  const { usuario } = useAuth()
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const inspAsig = listaTexto(asignacion?.inspectores_asignados)
  const eqAsig   = equiposDeAsignacion(asignacion)

  const [form, setForm] = useState({
    // Cliente
    solicitante:            ot.cliente || '',
    atencion:               ot.contacto || '',
    direccion:              ot.direccion_faena || '',
    fecha_inspeccion:       asignacion?.fecha_inspeccion ? String(asignacion.fecha_inspeccion).slice(0, 10) : new Date().toISOString().split('T')[0],
    // Técnica (desde la asignación)
    proyecto:               '',
    procedimientos_wss:     listaTexto(asignacion?.procedimientos).join(', '),
    norma_evaluacion:       listaTexto(asignacion?.norma_evaluacion).join(', '),
    norma_ejecucion:        listaTexto(asignacion?.norma_ejecucion).join(', '),
    material:               '',
    tipo_junta:             '',
    espesor_material:       '',
    proceso_soldadura:      '',
    n_req_calidad:          '',
    // Inspector
    inspectores_nombres:    inspAsig.length ? inspAsig.join(', ') : (ot.inspector || ''),
    nivel_snt_tc1a:         '',
    condicion_superficial:  '',
    iluminacion:            '',
    temp_material:          '',
    // Ensayos
    ensayos:                listaTexto(asignacion?.tipos_inspeccion),
    // Alcances
    alcances_resultados:    '',
    // Equipos (desde la asignación)
    equipos:                eqAsig.length ? eqAsig : [{ nombre: '', codigo: '' }],
    // Horarios
    horario_terreno_inicio: asignacion?.hora ? String(asignacion.hora).slice(0, 5) : '',
    horario_terreno_fin:    '',
    horario_viaje_inicio:   '',
    horario_viaje_fin:      '',
    // Firmas
    nombre_cliente:         ot.contacto || '',
    cargo_cliente:          '',
    rut_cliente:            '',
    firma_cliente_modo:     'terreno',   // 'terreno' | 'remota' (link al cliente)
    firma_cliente_en:       null,
    firma_inspector_en:     null,
    firma_cliente_b64:      null,
    sede_wss:               ot.sede || '',
    nombre_inspector_firma: inspAsig[0] || ot.inspector || '',
    firma_inspector_b64:    null,
  })

  function set(k, v) { setForm(f => ({ ...f, [k]: v })) }

  function toggleEnsayo(t) {
    setForm(f => ({
      ...f,
      ensayos: f.ensayos.includes(t) ? f.ensayos.filter(e => e !== t) : [...f.ensayos, t],
    }))
  }

  function addEquipo() { setForm(f => ({ ...f, equipos: [...f.equipos, { nombre: '', codigo: '' }] })) }
  function setEquipo(i, k, v) {
    setForm(f => { const eq = [...f.equipos]; eq[i] = { ...eq[i], [k]: v }; return { ...f, equipos: eq } })
  }
  function removeEquipo(i) { setForm(f => ({ ...f, equipos: f.equipos.filter((_, idx) => idx !== i) })) }

  async function guardar() {
    if (form.firma_cliente_modo === 'remota') {
      const falta = [
        !String(form.nombre_cliente || '').trim() && 'nombre',
        !String(form.cargo_cliente || '').trim() && 'cargo',
        !String(form.rut_cliente || '').trim() && 'RUT',
      ].filter(Boolean)
      if (falta.length) {
        setError(`Para enviar el acta a firma, completa ${falta.join(', ')} del cliente: el cliente solo confirma su nombre y firma.`)
        return
      }
    }
    if (form.rut_cliente && !rutValido(form.rut_cliente)) {
      setError('El RUT del cliente no es válido. Revisa el número y el dígito verificador, o déjalo en blanco.')
      return
    }
    setGuardando(true)
    setError('')
    try {
      // Número correlativo por sede
      const sede = form.sede_wss || ot.sede || ''
      const { data: numData, error: numErr } = await supabase.rpc('siguiente_numero_acta', { p_sede: sede })
      if (numErr) throw numErr
      let numero_acta = numData || (sede.toLowerCase().includes('antofagasta') ? 3852 : 4152)

      const payload = {
        numero_acta,
        codigo_acta: `D-${numero_acta}`,
        ot_numero:              ot.ot_numero,
        solicitante:            form.solicitante,
        atencion:               form.atencion,
        direccion:              form.direccion,
        fecha_inspeccion:       form.fecha_inspeccion,
        // El acta digital es de un día. Se graba igual para que la columna
        // nunca quede nula y el calendario no tenga que adivinar.
        fecha_inspeccion_fin:   form.fecha_inspeccion,
        proyecto:               form.proyecto || null,
        procedimientos_wss:     form.procedimientos_wss || null,
        norma_evaluacion:       form.norma_evaluacion || null,
        norma_ejecucion:        form.norma_ejecucion || null,
        material:               form.material || null,
        tipo_junta:             form.tipo_junta || null,
        espesor_material:       form.espesor_material || null,
        proceso_soldadura:      form.proceso_soldadura || null,
        n_req_calidad:          form.n_req_calidad || null,
        inspectores_nombres:    form.inspectores_nombres,
        nivel_snt_tc1a:         form.nivel_snt_tc1a || null,
        condicion_superficial:  form.condicion_superficial || null,
        iluminacion:            form.iluminacion || null,
        temp_material:          form.temp_material || null,
        ensayos:                form.ensayos,
        alcances_resultados:    form.alcances_resultados || null,
        equipos:                form.equipos.filter(e => e.nombre || e.codigo),
        horario_terreno_inicio: form.horario_terreno_inicio || null,
        horario_terreno_fin:    form.horario_terreno_fin || null,
        horario_viaje_inicio:   form.horario_viaje_inicio || null,
        horario_viaje_fin:      form.horario_viaje_fin || null,
        nombre_cliente:         form.nombre_cliente || null,
        cargo_cliente:          form.cargo_cliente || null,
        rut_cliente:            form.rut_cliente ? formatearRut(form.rut_cliente) : null,
        firma_cliente_en:       form.firma_cliente_b64 ? form.firma_cliente_en : null,
        firma_inspector_en:     form.firma_inspector_b64 ? form.firma_inspector_en : null,
        firma_cliente_b64:      form.firma_cliente_b64 || null,
        sede_wss:               form.sede_wss,
        nombre_inspector_firma: form.nombre_inspector_firma || null,
        firma_inspector_b64:    form.firma_inspector_b64 || null,
        modo:                   'digital',
        estado:                 'Emitida',
        created_by:             usuario?.email || '',
      }

      const remota = form.firma_cliente_modo === 'remota'
      if (remota) { payload.firma_cliente_b64 = null; payload.firma_cliente_en = null }

      let insErr = null, actaId = null
      for (let intento = 0; intento < 5; intento++) {
        payload.numero_acta = numero_acta
        payload.codigo_acta = `D-${numero_acta}`
        const { data: ins, error: e } = await supabase.from('actas_terreno').insert(payload).select('id').single()
        if (!e) { insErr = null; actaId = ins?.id; break }
        if (e.code === '23505') { numero_acta++; insErr = e; continue }
        if (e.code === 'PGRST204' || e.code === '42703') {
          insErr = new Error('Faltan columnas nuevas en la base (RUT y hora de firma). Hay que correr sql_actas_firmas.sql en Supabase. El acta NO se emitió.')
          break
        }
        insErr = e; break
      }
      if (insErr) throw insErr

      // Firma remota: el acta queda "Pendiente firma" y se genera el link.
      // El PDF se genera cuando el cliente firme (así lleva las dos firmas).
      if (remota) {
        const { data: tk, error: eTk } = await supabase.rpc('fn_acta_solicitar_firma', { p_acta_id: String(actaId) })
        if (eTk) {
          onGuardada(`D-${numero_acta}`, { error: `El acta quedó emitida, pero no se pudo crear el link de firma: ${eTk.message}` })
        } else {
          onGuardada(`D-${numero_acta}`, { linkFirma: `${window.location.origin}/firma-acta/${tk}`, actaId })
        }
        return
      }

      const info = await archivarActa({ ...payload, created_at: new Date().toISOString() }, ot, usuario)
      onGuardada(`D-${numero_acta}`, info)
    } catch (e) {
      setError(e.message || 'Error al guardar el acta')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div>
      {/* Cabecera REG-DII-001 */}
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8,
        padding: '12px 16px', marginBottom: 18,
      }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: 18, color: '#1A3A5C', letterSpacing: '.5px' }}>ACTA DE TERRENO</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>World Survey Services S.A. · División Inspección Industrial</div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 11, color: '#64748B', lineHeight: 1.8 }}>
          <div><b>REG-DII-001</b></div>
          <div>Revisión: {REVISION_ACTA.numero} · {REVISION_ACTA.fecha}</div>
          <div style={{ fontSize: 13, color: '#185FA5', fontWeight: 700 }}>N° se asignará al guardar</div>
        </div>
      </div>

      {error && (
        <div style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: '#991B1B', marginBottom: 16 }}>
          ⚠️ {error}
        </div>
      )}

      {asignacion ? (
        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '10px 14px', fontSize: 12.5, color: '#1E3A8A', marginBottom: 16, lineHeight: 1.6 }}>
          📋 <b>Datos traídos de la asignación del {fechaCL(asignacion.fecha_inspeccion)}</b>
          {asignacion.supervisor ? <> · Supervisor: {asignacion.supervisor}</> : null}
          <br />Inspectores, procedimientos, normas, ensayos y equipos ya vienen llenos.
          Si en terreno se usó algo distinto, corrígelo aquí: el acta debe reflejar lo que realmente se hizo.
        </div>
      ) : (
        <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, padding: '10px 14px', fontSize: 12.5, color: '#92400E', marginBottom: 16 }}>
          ⚠️ Esta OT no tiene asignación registrada. Los datos técnicos hay que llenarlos a mano
          (o pedir al supervisor que cree la asignación primero).
        </div>
      )}

      {/* 1. Cliente */}
      <Seccion titulo="Solicitante / Cliente">
        <G2>
          <div>
            <Lbl>Solicitante</Lbl>
            <input style={inp} value={form.solicitante} onChange={e => set('solicitante', e.target.value)} />
          </div>
          <div>
            <Lbl>Orden de Trabajo</Lbl>
            <input style={inpRO} value={ot.ot_numero} readOnly />
          </div>
          <div>
            <Lbl>Atención</Lbl>
            <input style={inp} value={form.atencion} onChange={e => set('atencion', e.target.value)} />
          </div>
          <div>
            <Lbl>Fecha(s) de Inspección</Lbl>
            <input type="date" style={inp} value={form.fecha_inspeccion} onChange={e => set('fecha_inspeccion', e.target.value)} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <Lbl>Dirección</Lbl>
            <input style={inp} value={form.direccion} onChange={e => set('direccion', e.target.value)} />
          </div>
        </G2>
      </Seccion>

      {/* 2. Datos técnicos */}
      <Seccion titulo="Datos Técnicos del Trabajo">
        <G2>
          <div>
            <Lbl>Proyecto</Lbl>
            <input style={inp} value={form.proyecto} onChange={e => set('proyecto', e.target.value)} />
          </div>
          <div>
            <Lbl>Procedimiento(s) WSS</Lbl>
            <input style={inp} value={form.procedimientos_wss} onChange={e => set('procedimientos_wss', e.target.value)} placeholder="Pro-DII-002-004-024" />
          </div>
          <div>
            <Lbl>Norma de Evaluación</Lbl>
            <input style={inp} value={form.norma_evaluacion} onChange={e => set('norma_evaluacion', e.target.value)} placeholder="ASME B30.20" />
          </div>
          <div>
            <Lbl>Norma de Ejecución</Lbl>
            <input style={inp} value={form.norma_ejecucion} onChange={e => set('norma_ejecucion', e.target.value)} placeholder="ASME B30.20" />
          </div>
          <div>
            <Lbl>Material</Lbl>
            <input style={inp} value={form.material} onChange={e => set('material', e.target.value)} />
          </div>
          <div>
            <Lbl>Tipo Junta</Lbl>
            <input style={inp} value={form.tipo_junta} onChange={e => set('tipo_junta', e.target.value)} />
          </div>
          <div>
            <Lbl>Espesor del Material</Lbl>
            <input style={inp} value={form.espesor_material} onChange={e => set('espesor_material', e.target.value)} />
          </div>
          <div>
            <Lbl>Proceso de Soldadura</Lbl>
            <input style={inp} value={form.proceso_soldadura} onChange={e => set('proceso_soldadura', e.target.value)} />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <Lbl>N° Requerimiento Calidad</Lbl>
            <input style={inp} value={form.n_req_calidad} onChange={e => set('n_req_calidad', e.target.value)} />
          </div>
        </G2>
      </Seccion>

      {/* 3. Inspector */}
      <Seccion titulo="Inspector(es)">
        <div style={{ marginBottom: 14 }}>
          <Lbl>Nombre(s) Inspector(s)</Lbl>
          <input style={inp} value={form.inspectores_nombres} onChange={e => set('inspectores_nombres', e.target.value)} placeholder="Claudio López, Felipe Sandoval" />
        </div>
        <G4>
          <div>
            <Lbl>Nivel SNT-TC-1A</Lbl>
            <input style={inp} value={form.nivel_snt_tc1a} onChange={e => set('nivel_snt_tc1a', e.target.value)} placeholder="II" />
          </div>
          <div>
            <Lbl>Cond. Superficial</Lbl>
            <input style={inp} value={form.condicion_superficial} onChange={e => set('condicion_superficial', e.target.value)} placeholder="SSPC Sp 2" />
          </div>
          <div>
            <Lbl>Iluminación</Lbl>
            <input style={inp} value={form.iluminacion} onChange={e => set('iluminacion', e.target.value)} placeholder="Natural" />
          </div>
          <div>
            <Lbl>T° Material</Lbl>
            <input style={inp} value={form.temp_material} onChange={e => set('temp_material', e.target.value)} placeholder="16°C" />
          </div>
        </G4>
      </Seccion>

      {/* 4. Ensayos */}
      <Seccion titulo="Ensayos (marcar los aplicables)">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {[...ENSAYOS, ...form.ensayos.filter(e => !ENSAYOS.includes(e))].map(tipo => {
            const sel = form.ensayos.includes(tipo)
            return (
              <button key={tipo} type="button" onClick={() => toggleEnsayo(tipo)}
                style={{
                  padding: '7px 16px', borderRadius: 20, border: '2px solid',
                  borderColor: sel ? '#1A3A5C' : '#CBD5E1',
                  background: sel ? '#1A3A5C' : '#fff',
                  color: sel ? '#fff' : '#64748B',
                  fontWeight: 700, fontSize: 13, cursor: 'pointer', transition: 'all .15s',
                  boxShadow: sel ? '0 2px 6px rgba(26,58,92,.3)' : 'none',
                }}>
                {tipo}
              </button>
            )
          })}
        </div>
        {form.ensayos.length > 0 && (
          <div style={{ marginTop: 10, fontSize: 12, color: '#185FA5' }}>
            Seleccionados: <b>{form.ensayos.join(', ')}</b>
          </div>
        )}
      </Seccion>

      {/* 5. Alcances */}
      <Seccion titulo="Alcances y Resultados">
        <textarea
          style={{ ...inp, minHeight: 140, resize: 'vertical', lineHeight: 1.6 }}
          value={form.alcances_resultados}
          onChange={e => set('alcances_resultados', e.target.value)}
          placeholder="Descripción detallada de los alcances, elementos inspeccionados, hallazgos y resultados..."
        />
      </Seccion>

      {/* 6. Equipos */}
      <Seccion titulo="Equipos e Instrumentos Utilizados">
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 8 }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '4px 8px 8px 0', fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase', borderBottom: '2px solid #E2E8F0', width: '60%' }}>Nombre</th>
              <th style={{ textAlign: 'left', padding: '4px 8px 8px', fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase', borderBottom: '2px solid #E2E8F0' }}>Código</th>
              <th style={{ width: 28, borderBottom: '2px solid #E2E8F0' }}></th>
            </tr>
          </thead>
          <tbody>
            {form.equipos.map((eq, i) => (
              <tr key={i}>
                <td style={{ padding: '4px 4px 4px 0' }}>
                  <input style={inp} value={eq.nombre} onChange={e => setEquipo(i, 'nombre', e.target.value)} placeholder="Yugo Electromagnético" />
                </td>
                <td style={{ padding: '4px 4px' }}>
                  <input style={inp} value={eq.codigo} onChange={e => setEquipo(i, 'codigo', e.target.value)} placeholder="WSS-SCL-DII-002" />
                </td>
                <td style={{ textAlign: 'center' }}>
                  {form.equipos.length > 1 && (
                    <button type="button" onClick={() => removeEquipo(i)}
                      style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: 18, lineHeight: 1 }}>×</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" onClick={addEquipo}
          style={{
            width: '100%', padding: '8px', fontSize: 13, color: '#185FA5',
            background: 'none', border: '1px dashed #93C5FD', borderRadius: 6,
            cursor: 'pointer', fontWeight: 600,
          }}>
          + Agregar equipo / instrumento
        </button>
      </Seccion>

      {/* 7. Horarios */}
      <Seccion titulo="Horarios Efectivos">
        <G2>
          <div>
            <Lbl>Terreno — Hora inicio</Lbl>
            <input type="time" style={inp} value={form.horario_terreno_inicio} onChange={e => set('horario_terreno_inicio', e.target.value)} />
          </div>
          <div>
            <Lbl>Terreno — Hora fin</Lbl>
            <input type="time" style={inp} value={form.horario_terreno_fin} onChange={e => set('horario_terreno_fin', e.target.value)} />
          </div>
          <div>
            <Lbl>Viaje — Hora inicio</Lbl>
            <input type="time" style={inp} value={form.horario_viaje_inicio} onChange={e => set('horario_viaje_inicio', e.target.value)} />
          </div>
          <div>
            <Lbl>Viaje — Hora fin</Lbl>
            <input type="time" style={inp} value={form.horario_viaje_fin} onChange={e => set('horario_viaje_fin', e.target.value)} />
          </div>
        </G2>
      </Seccion>

      {/* 8. Firmas */}
      <Seccion titulo="Firmas">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
          {/* Cliente */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#1A3A5C', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '.5px' }}>
              Firma Cliente
            </div>
            {/* Cómo firma el cliente */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
              {[['terreno', '✍ Firma aquí, en terreno'], ['remota', '📨 Enviar link para que firme']].map(([v, t]) => (
                <button key={v} type="button" onClick={() => set('firma_cliente_modo', v)}
                  style={{ flex: '1 1 140px', padding: '7px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                    border: `2px solid ${form.firma_cliente_modo === v ? '#1A3A5C' : '#CBD5E1'}`,
                    background: form.firma_cliente_modo === v ? '#1A3A5C' : '#fff',
                    color: form.firma_cliente_modo === v ? '#fff' : '#475569' }}>
                  {t}
                </button>
              ))}
            </div>
            <div style={{ marginBottom: 10 }}>
              <Lbl>Nombre</Lbl>
              <input style={inp} value={form.nombre_cliente} onChange={e => set('nombre_cliente', e.target.value)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <Lbl>Cargo</Lbl>
                <input style={inp} value={form.cargo_cliente} onChange={e => set('cargo_cliente', e.target.value)} />
              </div>
              <div>
                <Lbl>RUT</Lbl>
                <input style={{ ...inp, borderColor: form.rut_cliente && !rutValido(form.rut_cliente) ? '#F87171' : '#CBD5E1' }}
                  value={form.rut_cliente} placeholder="12.345.678-9" inputMode="text"
                  onChange={e => set('rut_cliente', e.target.value)}
                  onBlur={() => { if (rutValido(form.rut_cliente)) set('rut_cliente', formatearRut(form.rut_cliente)) }} />
                {form.rut_cliente && !rutValido(form.rut_cliente) && (
                  <div style={{ fontSize: 10.5, color: '#B91C1C', marginTop: 3 }}>RUT no válido</div>
                )}
              </div>
            </div>
            {form.firma_cliente_modo === 'remota' ? (
              <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '10px 12px', fontSize: 12.5, color: '#1E3A8A', lineHeight: 1.55 }}>
                Al emitir, el acta queda <b>Pendiente firma</b> y se genera un link único para el cliente
                (válido 7 días, de un solo uso). Lo envías por correo o WhatsApp; el cliente revisa el acta y firma desde su celular.
                <b>Completa aquí nombre, cargo y RUT del cliente:</b> él solo confirma su nombre y firma.
              </div>
            ) : (
              <>
                <FirmaCanvas label="Firma cliente" value={form.firma_cliente_b64}
                  onChange={v => setForm(f => ({ ...f, firma_cliente_b64: v, firma_cliente_en: v ? new Date().toISOString() : null }))} />
                {form.firma_cliente_en && <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>Firmado el {horaFirma(form.firma_cliente_en)}</div>}
              </>
            )}
          </div>

          {/* Inspector */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#1A3A5C', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '.5px' }}>
              Firma Inspector WSS
            </div>
            <div style={{ marginBottom: 10 }}>
              <Lbl>Sede WSS</Lbl>
              <input style={inp} value={form.sede_wss} onChange={e => set('sede_wss', e.target.value)} />
            </div>
            <div style={{ marginBottom: 12 }}>
              <Lbl>Nombre Inspector</Lbl>
              <input style={inp} value={form.nombre_inspector_firma} onChange={e => set('nombre_inspector_firma', e.target.value)} />
            </div>
            <div style={{ fontSize: 11.5, color: '#475569', marginBottom: 8 }}>
              Bajo la firma se imprime: <b>Inspector{form.nivel_snt_tc1a ? ` Nivel ${form.nivel_snt_tc1a} SNT-TC-1A` : ''}{form.sede_wss ? ` · Sede ${form.sede_wss}` : ''}</b>
              {!form.nivel_snt_tc1a && <span style={{ color: '#92400E' }}> (completa el Nivel SNT-TC-1A en la sección Inspector)</span>}
            </div>
            <FirmaCanvas label="Firma inspector" value={form.firma_inspector_b64}
              onChange={v => setForm(f => ({ ...f, firma_inspector_b64: v, firma_inspector_en: v ? new Date().toISOString() : null }))} />
            {form.firma_inspector_en && <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>Firmado el {horaFirma(form.firma_inspector_en)}</div>}
          </div>
        </div>
      </Seccion>

      {/* Footer */}
      <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', paddingTop: 8 }}>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={guardando}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando}
          style={{ minWidth: 140 }}>
          {guardando ? (
            <><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Emitiendo, generando PDF y guardando en Drive…</>
          ) : '✓ Emitir Acta REG-DII-001'}
        </button>
      </div>
    </div>
  )
}

// ── Subir acta manual (foto/scan) ─────────────────────────────────────────────
function SubirActaManual({ ot, onGuardada, onCancel }) {
  const { usuario } = useAuth()
  const [archivo, setArchivo] = useState(null)
  const [preview, setPreview] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [numeroManual, setNumeroManual] = useState('')
  // La fecha de ejecución no se puede deducir: la fecha en que se sube la
  // foto no es la fecha en que se hizo el trabajo. Hay que preguntarla.
  const [fechaIni, setFechaIni] = useState('')
  const [fechaFin, setFechaFin] = useState('')

  function onFile(e) {
    const f = e.target.files[0]
    if (!f) return
    setArchivo(f)
    const url = URL.createObjectURL(f)
    setPreview(url)
  }

  async function guardar() {
    if (!archivo) { setError('Selecciona una foto o archivo del acta'); return }
    if (!fechaIni) { setError('Indica la fecha en que se ejecutó la inspección'); return }
    const hoy = new Date().toISOString().slice(0, 10)
    if (fechaIni > hoy) { setError('La fecha de ejecución no puede ser futura'); return }
    if (fechaFin && fechaFin < fechaIni) { setError('El término no puede ser anterior al inicio'); return }
    setGuardando(true)
    setError('')
    try {
      // Subir archivo a Supabase Storage
      const ext = archivo.name.split('.').pop()
      const path = `${ot.ot_numero}/${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage
        .from('actas-manuales')
        .upload(path, archivo, { upsert: true })
      if (upErr) throw upErr

      const { data: urlData } = supabase.storage.from('actas-manuales').getPublicUrl(path)
      const imagen_manual_url = urlData.publicUrl

      // Número correlativo por sede — con reintento si hay colisión
      const sede = ot.sede || ''
      const { data: numData } = await supabase.rpc('siguiente_numero_acta', { p_sede: sede })
      let numero_acta = numData || (sede.toLowerCase().includes('antofagasta') ? 3852 : 4152)

      let insErr = null
      for (let intento = 0; intento < 5; intento++) {
        const { error: e } = await supabase.from('actas_terreno').insert({
          numero_acta,
          codigo_acta:        `D-${numero_acta}`,
          ot_numero:          ot.ot_numero,
          solicitante:        ot.cliente || '',
          sede_wss:           sede,
          fecha_inspeccion:   fechaIni,
          fecha_inspeccion_fin: fechaFin || fechaIni,
          modo:               'manual',
          imagen_manual_url,
          numero_acta_manual: numeroManual || null,
          estado:             'Emitida',
          created_by:         usuario?.email || '',
        })
        if (!e) { insErr = null; break }
        // Si es colisión de clave, probar con el siguiente número
        if (e.code === '23505') { numero_acta++; insErr = e; continue }
        insErr = e; break
      }
      if (insErr) throw insErr

      const info = await archivarActa({ numero_acta, codigo_acta: `D-${numero_acta}`, modo: 'manual', ot_numero: ot.ot_numero }, ot, usuario, archivo)
      onGuardada(`D-${numero_acta}`, info)
    } catch (e) {
      setError(e.message || 'Error al subir el acta')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div>
      <div style={{
        background: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: 8,
        padding: '12px 16px', marginBottom: 20, fontSize: 13, color: '#92400E',
      }}>
        📸 Usa esta opción cuando el acta fue llenada en papel. Toma una foto clara o adjunta el PDF escaneado.
      </div>

      {error && (
        <div style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: '#991B1B', marginBottom: 16 }}>
          ⚠️ {error}
        </div>
      )}

      <div style={{ marginBottom: 16 }}>
        <Lbl>N° del Acta en papel (opcional)</Lbl>
        <input style={{ ...inp, maxWidth: 200 }} value={numeroManual} onChange={e => setNumeroManual(e.target.value)} placeholder="Ej: 4193" />
      </div>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <Lbl>Fecha en que se ejecutó *</Lbl>
          <input type="date" style={{ ...inp, maxWidth: 190 }} max={new Date().toISOString().slice(0, 10)}
            value={fechaIni}
            onChange={e => { setFechaIni(e.target.value); if (error) setError('')
                             if (e.target.value && (!fechaFin || fechaFin < e.target.value)) setFechaFin(e.target.value) }} />
        </div>
        <div>
          <Lbl>Fecha de término (si duró varios días)</Lbl>
          <input type="date" style={{ ...inp, maxWidth: 190 }} min={fechaIni || undefined}
            max={new Date().toISOString().slice(0, 10)}
            value={fechaFin} onChange={e => { setFechaFin(e.target.value); if (error) setError('') }} />
        </div>
      </div>
      <div style={{ fontSize: 12, color: '#92400E', background: '#FFFBEB', border: '1px solid #FCD34D',
                    borderRadius: 8, padding: '9px 13px', marginBottom: 18, lineHeight: 1.55 }}>
        Pon la fecha en que <b>se hizo el trabajo en terreno</b>, no la de hoy. Es el dato que
        queda como evidencia de cuándo se ejecutó la inspección, y el que usa el calendario.
      </div>

      <div style={{ marginBottom: 20 }}>
        <Lbl>Foto / Scan del Acta (JPG, PNG o PDF)</Lbl>
        <label style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
          border: '2px dashed #93C5FD', borderRadius: 10, padding: '32px 20px',
          cursor: 'pointer', background: '#F0F9FF', transition: 'background .15s',
        }}>
          <input type="file" accept="image/*,.pdf" onChange={onFile} style={{ display: 'none' }} />
          {preview ? (
            archivo?.type?.startsWith('image') ? (
              <img src={preview} alt="preview" style={{ maxHeight: 300, maxWidth: '100%', borderRadius: 6, boxShadow: '0 2px 12px rgba(0,0,0,.15)' }} />
            ) : (
              <div style={{ fontSize: 40 }}>📄</div>
            )
          ) : (
            <>
              <div style={{ fontSize: 36 }}>📸</div>
              <div style={{ fontSize: 14, color: '#0284C7', fontWeight: 600 }}>Toca aquí para seleccionar o tomar foto</div>
              <div style={{ fontSize: 12, color: '#64748B' }}>JPG · PNG · PDF · hasta 10 MB</div>
            </>
          )}
        </label>
        {archivo && (
          <div style={{ marginTop: 8, fontSize: 12, color: '#64748B' }}>
            📎 {archivo.name} ({(archivo.size / 1024 / 1024).toFixed(2)} MB)
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={guardando}>Cancelar</button>
        <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || !archivo || !fechaIni}
          style={{ minWidth: 140 }}>
          {guardando ? (
            <><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Subiendo...</>
          ) : '✓ Guardar Acta Manual'}
        </button>
      </div>
    </div>
  )
}

// ── Visor de acta existente ───────────────────────────────────────────────────
// ── Enviar acta por correo o WhatsApp ─────────────────────────────────────────
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const soloDigitos = t =>String(t || '').replace(/[^0-9]/g, '')
function telChile(t) {
  const d = soloDigitos(t)
  if (!d) return ''
  if (d.length === 9 && d.startsWith('9')) return '56' + d       // 9XXXXXXXX → 569XXXXXXXX
  if (d.length === 8) return '569' + d                             // XXXXXXXX → 569XXXXXXXX
  return d
}
const correoValido = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim())

async function blobABase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(bin)
}

function ModalEnviarActa({ acta, ot, archivo, onClose, linkFirma = null }) {
  const { usuario } = useAuth()
  const cod = codigoActa(acta)
  // Con linkFirma la ventana envía el link para que el cliente firme
  const esFirma = !!linkFirma
  const url = esFirma ? linkFirma : (archivo?.drive_url || '')
  const [dest, setDest] = useState(null)           // [{clave, rol, nombre, email, tel, sel}]
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState(null) // {ok, texto}
  const [historial, setHistorial] = useState([])

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const inspectores = listaTexto(acta.inspectores_nombres)
      const nombres = [...new Set([ot.supervisor, ...inspectores].filter(Boolean))]
      const { data: us } = nombres.length
        ? await supabase.from('v_usuarios_portal').select('nombre_completo,email,telefono_whatsapp').in('nombre_completo', nombres)
        : { data: [] }
      const buscar = n => (us || []).find(u => u.nombre_completo === n) || {}
      const lista = [
        { clave: 'cliente', rol: 'Cliente', nombre: acta.nombre_cliente || ot.contacto || ot.cliente || 'Cliente',
          email: ot.email_cliente || '', tel: ot.telefono_cliente || '', sel: true },
      ]
      if (ot.supervisor) {
        const s = buscar(ot.supervisor)
        lista.push({ clave: 'sup', rol: 'Supervisor', nombre: ot.supervisor, email: s.email || '', tel: s.telefono_whatsapp || '', sel: !esFirma })
      }
      inspectores.forEach((n, i) => {
        const u = buscar(n)
        lista.push({ clave: 'insp' + i, rol: 'Inspector', nombre: n, email: u.email || '', tel: u.telefono_whatsapp || '', sel: !esFirma })
      })
      const { data: h } = await supabase.from('actas_envios').select('medio,destinatario,rol_dest,contacto,enviado_por,created_at')
        .eq('acta_id', String(acta.id)).order('created_at', { ascending: false })
      if (vivo) { setDest(lista); setHistorial(h || []) }
    })()
    return () => { vivo = false }
  }, [acta.id])

  const cambiar = (clave, k, v) => setDest(d => d.map(x => x.clave === clave ? { ...x, [k]: v } : x))

  async function registrar(filas) {
    const { error } = await supabase.from('actas_envios').insert(filas.map(f => ({
      acta_id: String(acta.id), codigo_acta: cod, ot_numero: ot.ot_numero, pdf_url: url || null, ...f,
    })))
    if (error) console.warn('[acta] envío no registrado:', error.message)
  }

  const fechaTxt = acta.fecha_inspeccion_fin && acta.fecha_inspeccion_fin !== acta.fecha_inspeccion
    ? `${fechaCL(acta.fecha_inspeccion)} al ${fechaCL(acta.fecha_inspeccion_fin)}` : fechaCL(acta.fecha_inspeccion)

  function mensajeWA(d) {
    if (esFirma) {
      return `Hola ${d.nombre.split(' ')[0]}, junto con saludar le enviamos el Acta de Terreno N° ${cod} ` +
        `de la OT ${ot.ot_numero} · ${ot.cliente || acta.solicitante || ''} (inspección del ${fechaTxt}) para su revisión y firma.\n\n` +
        `Puede revisarla y firmarla desde su celular aquí:\n${url}\n\nEl link es personal y vence en 7 días.\n\n` +
        `World Survey Services S.A. · División Inspección Industrial`
    }
    return `Hola ${d.nombre.split(' ')[0]}, junto con saludar le enviamos el Acta de Terreno N° ${cod} ` +
      `(REG-DII-001) de la OT ${ot.ot_numero} · ${ot.cliente || acta.solicitante || ''}, inspección del ${fechaTxt}.\n\n` +
      (url ? `Puede verla y descargarla aquí:\n${url}\n\n` : '') +
      `World Survey Services S.A. · División Inspección Industrial`
  }

  async function enviarCorreo() {
    const sel = dest.filter(d => d.sel)
    const sinCorreo = sel.filter(d => !correoValido(d.email))
    if (!sel.length) { setResultado({ ok: false, texto: 'Marca al menos un destinatario' }); return }
    if (sinCorreo.length) { setResultado({ ok: false, texto: `Falta un correo válido para: ${sinCorreo.map(d => d.nombre).join(', ')}` }); return }
    setEnviando(true); setResultado(null)
    try {
      // El cliente va en "Para"; el equipo WSS en copia
      const cliente = sel.filter(d => d.clave === 'cliente').map(d => d.email.trim())
      const internos = sel.filter(d => d.clave !== 'cliente').map(d => d.email.trim())
      const to = cliente.length ? cliente : internos
      const cc = cliente.length ? internos : []

      let adjuntos = []
      // Acta escaneada: se envía el enlace a su archivo (no se rearma un PDF digital).
      // Link de firma: sin adjunto (el PDF final sale cuando el cliente firme).
      if (acta.modo !== 'manual' && !esFirma) try {
        const blob = await generarPdfActa(acta, ot)
        if (blob.size < 3.2 * 1024 * 1024) {
          adjuntos = [{ filename: nombreArchivoActa(acta, ot), content_base64: await blobABase64(blob), mime_type: 'application/pdf' }]
        }
      } catch (e) { console.warn('[acta] PDF para adjuntar:', e.message) }

      const html = `
<div style="font-family:Arial,sans-serif;max-width:620px;color:#1E293B">
  <div style="background:#1A3A5C;color:#fff;padding:14px 18px;border-radius:8px 8px 0 0">
    <div style="font-size:16px;font-weight:bold">Acta de Terreno N° ${esc(cod)}</div>
    <div style="font-size:12px;opacity:.85">REG-DII-001 · World Survey Services S.A. · División Inspección Industrial</div>
  </div>
  <div style="border:1px solid #E2E8F0;border-top:none;padding:18px;border-radius:0 0 8px 8px">
    <p style="margin:0 0 14px">${esFirma
      ? 'Estimado(a), junto con saludar le enviamos el acta de terreno de la inspección realizada para su <b>revisión y firma</b>. Puede firmarla desde su celular o computador, sin crear cuenta.'
      : 'Estimado(a), junto con saludar adjuntamos el acta de terreno de la inspección realizada.'}</p>
    <table style="border-collapse:collapse;font-size:13px;width:100%">
      <tr><td style="padding:5px 8px;color:#64748B;width:160px">Orden de trabajo</td><td style="padding:5px 8px"><b>${esc(ot.ot_numero)}</b></td></tr>
      <tr><td style="padding:5px 8px;color:#64748B">Cliente</td><td style="padding:5px 8px">${esc(ot.cliente || acta.solicitante || '')}</td></tr>
      <tr><td style="padding:5px 8px;color:#64748B">Fecha de inspección</td><td style="padding:5px 8px">${esc(fechaTxt)}</td></tr>
      <tr><td style="padding:5px 8px;color:#64748B">Inspector(es)</td><td style="padding:5px 8px">${esc(acta.inspectores_nombres || '')}</td></tr>
      ${Array.isArray(acta.ensayos) && acta.ensayos.length ? `<tr><td style="padding:5px 8px;color:#64748B">Ensayos</td><td style="padding:5px 8px">${esc(acta.ensayos.join(', '))}</td></tr>` : ''}
    </table>
    ${url ? `<p style="margin:18px 0"><a href="${url}" style="background:${esFirma ? '#16A34A' : '#185FA5'};color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;display:inline-block">${esFirma ? '✍ Revisar y firmar el acta' : 'Ver acta (PDF)'}</a></p>` : ''}
    ${esFirma ? '<p style="font-size:12px;color:#64748B">El link es personal, de un solo uso y vence en 7 días.</p>' : ''}
    <p style="font-size:12px;color:#64748B;margin:14px 0 0">${adjuntos.length ? 'El acta va adjunta en PDF. ' : ''}Este correo fue enviado desde el Sistema de Calidad WSS${usuario?.email ? ` por ${esc(usuario.email)}` : ''}.</p>
  </div>
</div>`

      const { data: r, error: e } = await supabase.functions.invoke('enviar-email', {
        body: { to, cc, subject: `[WSS] ${esFirma ? 'Firma requerida: ' : ''}Acta de terreno ${cod} · OT ${ot.ot_numero} · ${ot.cliente || ''}`, html, adjuntos },
      })
      if (e) throw e
      if (r?.ok === false) throw new Error(r.error || 'Envío rechazado')

      await registrar(sel.map(d => ({ medio: 'correo', destinatario: d.nombre, rol_dest: d.rol.toLowerCase(), contacto: d.email.trim() })))
      setResultado({ ok: true, texto: `Correo enviado a ${sel.length} destinatario(s)${adjuntos.length ? ' con el PDF adjunto' : ' con el enlace al PDF'}.` })
      setHistorial(h => [...sel.map(d => ({ medio: 'correo', destinatario: d.nombre, contacto: d.email, enviado_por: usuario?.email, created_at: new Date().toISOString() })), ...h])
    } catch (e) {
      setResultado({ ok: false, texto: e.message || 'No se pudo enviar el correo' })
    } finally { setEnviando(false) }
  }

  async function abrirWA(d) {
    const num = telChile(d.tel)
    if (num.length < 10) { setResultado({ ok: false, texto: `Falta un teléfono válido para ${d.nombre}` }); return }
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(mensajeWA(d))}`, '_blank', 'noopener')
    await registrar([{ medio: 'whatsapp', destinatario: d.nombre, rol_dest: d.rol.toLowerCase(), contacto: '+' + num }])
    setHistorial(h => [{ medio: 'whatsapp', destinatario: d.nombre, contacto: '+' + num, enviado_por: usuario?.email, created_at: new Date().toISOString() }, ...h])
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
      onClick={e => { if (e.target === e.currentTarget && !enviando) onClose() }}>
      <div style={{ background: '#fff', borderRadius: 12, padding: 20, width: '100%', maxWidth: 680, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <h3 style={{ margin: 0, color: '#1A3A5C' }}>{esFirma ? `📨 Enviar link de firma · acta ${cod}` : `📤 Enviar acta ${cod}`}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={enviando}>✕</button>
        </div>
        <p style={{ fontSize: 12.5, color: '#64748B', margin: '0 0 14px' }}>
          OT {ot.ot_numero} · {ot.cliente}. Revisa los datos de contacto: puedes corregirlos antes de enviar.
          {!url && <><br /><b style={{ color: '#92400E' }}>Esta acta aún no tiene PDF en Drive: el correo lo lleva adjunto, pero WhatsApp no tendrá enlace.</b></>}
          {esFirma && (
            <span style={{ display: 'block', marginTop: 8, background: '#F0FDF4', border: '1px solid #86EFAC', borderRadius: 8, padding: '8px 10px', color: '#166534' }}>
              Link de firma: <a href={url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{url}</a>
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }}
                onClick={() => navigator.clipboard?.writeText(url)}>📋 Copiar</button>
            </span>
          )}
        </p>

        {resultado && (
          <div style={{ background: resultado.ok ? '#DCFCE7' : '#FEE2E2', border: `1px solid ${resultado.ok ? '#86EFAC' : '#FCA5A5'}`, color: resultado.ok ? '#166534' : '#991B1B', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
            {resultado.ok ? '✅' : '⚠️'} {resultado.texto}
          </div>
        )}

        {!dest ? <div style={{ padding: 20, textAlign: 'center', color: '#94A3B8' }}>Cargando contactos…</div> : (
          <div style={{ display: 'grid', gap: 10 }}>
            {dest.map(d => (
              <div key={d.clave} style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', background: d.sel ? '#F8FAFC' : '#fff' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: '#1A3A5C', marginBottom: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={d.sel} onChange={e => cambiar(d.clave, 'sel', e.target.checked)} style={{ width: 'auto' }} />
                  <span className="badge" style={{ background: d.clave === 'cliente' ? '#DBEAFE' : '#F1F5F9', color: '#1E3A8A', fontSize: 10 }}>{d.rol}</span>
                  {d.nombre}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr) auto', gap: 8, alignItems: 'center' }}>
                  <input style={{ ...inp, borderColor: d.email && !correoValido(d.email) ? '#FCA5A5' : '#CBD5E1' }} value={d.email}
                    placeholder="correo@empresa.cl" onChange={e => cambiar(d.clave, 'email', e.target.value)} />
                  <input style={inp} value={d.tel} placeholder="+56 9 ..." onChange={e => cambiar(d.clave, 'tel', e.target.value)} />
                  <button type="button" className="btn btn-sm" onClick={() => abrirWA(d)} disabled={!d.tel}
                    style={{ background: '#25D366', color: '#fff', whiteSpace: 'nowrap' }}>WhatsApp</button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: '#64748B' }}>El correo va al cliente con copia al equipo WSS marcado, con el PDF adjunto.</span>
          <button type="button" className="btn btn-primary" onClick={enviarCorreo} disabled={enviando || !dest}>
            {enviando ? 'Enviando…' : '✉️ Enviar por correo a los marcados'}
          </button>
        </div>

        {historial.length > 0 && (
          <details style={{ marginTop: 16 }}>
            <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700, color: '#64748B' }}>Envíos registrados ({historial.length})</summary>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 8, display: 'grid', gap: 4 }}>
              {historial.map((h, i) => (
                <div key={i}>{new Date(h.created_at).toLocaleString('es-CL')} · {h.medio === 'correo' ? '✉️' : '💬'} {h.destinatario} ({h.contacto}) · por {h.enviado_por}</div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  )
}

// ── Anular acta (no se borra: queda con motivo e historial) ───────────────────
function ModalAnularActa({ acta, actas, onClose, onDone }) {
  const [motivo, setMotivo] = useState('')
  const [reemp, setReemp] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const cod = codigoActa(acta)
  const candidatas = actas.filter(a => a.id !== acta.id && a.estado !== 'Anulada')

  async function confirmar() {
    if (motivo.trim().length < 10) { setError('Escribe el motivo (mínimo 10 caracteres)'); return }
    setEnviando(true); setError('')
    const { error: e } = await supabase.rpc('fn_acta_anular', {
      p_id: String(acta.id), p_motivo: motivo.trim(), p_reemplazada_por: reemp || null,
    })
    setEnviando(false)
    if (e) { setError(e.message); return }
    onDone()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={e => { if (e.target === e.currentTarget && !enviando) onClose() }}>
      <div style={{ background: '#fff', borderRadius: 12, padding: 22, width: '100%', maxWidth: 520, boxShadow: '0 20px 50px rgba(0,0,0,.3)' }}>
        <h3 style={{ margin: '0 0 6px', color: '#991B1B' }}>Anular acta {cod}</h3>
        <p style={{ fontSize: 13, color: '#475569', margin: '0 0 14px', lineHeight: 1.55 }}>
          El acta <b>no se borra</b> y su número no se reutiliza. Queda marcada como <b>ANULADA</b>,
          con el motivo, quién la anuló y cuándo. Su PDF en Drive se reemplaza por uno con la marca de anulada.
        </p>
        {error && <div style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#991B1B', marginBottom: 12 }}>⚠️ {error}</div>}
        <Lbl>Motivo de la anulación *</Lbl>
        <textarea style={{ ...inp, minHeight: 80, resize: 'vertical' }} value={motivo} onChange={e => setMotivo(e.target.value)}
          placeholder="Ej: Normas de evaluación y ejecución mal registradas (fuera del alcance OI-377). Se reemplaza por acta corregida." />
        <div style={{ height: 12 }} />
        <Lbl>Reemplazada por (opcional)</Lbl>
        <select style={inp} value={reemp} onChange={e => setReemp(e.target.value)}>
          <option value="">— Sin acta de reemplazo —</option>
          {candidatas.map(a => <option key={a.id} value={codigoActa(a)}>{codigoActa(a)} · {fechaCL(a.fecha_inspeccion)}</option>)}
        </select>
        {candidatas.length === 0 && (
          <div style={{ fontSize: 12, color: '#92400E', marginTop: 6 }}>
            Si vas a emitir un acta corregida, emítela primero: así puedes dejarla indicada aquí como reemplazo.
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={enviando}>Cancelar</button>
          <button type="button" className="btn" onClick={confirmar} disabled={enviando || motivo.trim().length < 10}
            style={{ background: '#B91C1C', color: '#fff', minWidth: 140 }}>
            {enviando ? 'Anulando…' : `Anular ${cod}`}
          </button>
        </div>
      </div>
    </div>
  )
}

function VisorActa({ acta, archivo, archivando, onArchivar, puedeAnular, onAnular, reemplazaA, onEnviar, onSolicitarFirma }) {
  const anulada = acta.estado === 'Anulada'
  const pendienteFirma = acta.estado === 'Pendiente firma'
  // Firmada a distancia después de generado el último PDF: hay que regenerarlo
  const pdfSinFirmaCliente = acta.firma_remota && acta.firma_cliente_en
    && (!archivo || new Date(archivo.created_at || 0) < new Date(acta.firma_cliente_en))
  return (
    <div className="card" style={{ borderLeft: `4px solid ${anulada ? '#B91C1C' : 'var(--verde)'}`, marginBottom: 14, opacity: anulada ? 0.92 : 1 }}>
      {anulada && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: 8, padding: '9px 12px', fontSize: 12.5, color: '#991B1B', marginBottom: 12, lineHeight: 1.55 }}>
          <b>ACTA ANULADA</b> · {acta.motivo_anulacion}
          <br />Por {acta.anulada_por || '—'}{acta.anulada_en ? ` el ${new Date(acta.anulada_en).toLocaleString('es-CL')}` : ''}
          {acta.reemplazada_por && <> · Reemplazada por <b>{acta.reemplazada_por}</b></>}
        </div>
      )}
      {pendienteFirma && (
        <div style={{ background: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: 8, padding: '9px 12px', fontSize: 12.5, color: '#92400E', marginBottom: 12, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>
            ✍ <b>Pendiente firma del cliente.</b>
            {acta.firma_solicitada_en && ` Link enviado el ${new Date(acta.firma_solicitada_en).toLocaleString('es-CL')}`}
            {acta.firma_token_expira && ` · vence el ${fechaCL(acta.firma_token_expira)}`}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onSolicitarFirma}>📨 Reenviar link de firma</button>
        </div>
      )}
      {pdfSinFirmaCliente && (
        <div style={{ background: '#F0FDF4', border: '1px solid #86EFAC', borderRadius: 8, padding: '9px 12px', fontSize: 12.5, color: '#166534', marginBottom: 12, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>✅ <b>{acta.nombre_cliente || 'El cliente'}</b> firmó el {new Date(acta.firma_cliente_en).toLocaleString('es-CL')}. Falta generar el PDF con su firma.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onArchivar} disabled={archivando}>
            {archivando ? 'Generando…' : '📄 Generar PDF con la firma del cliente'}
          </button>
        </div>
      )}
      {reemplazaA?.length > 0 && (
        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '7px 12px', fontSize: 12.5, color: '#1E3A8A', marginBottom: 12 }}>
          Esta acta reemplaza a: <b>{reemplazaA.join(', ')}</b>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: 16, color: '#1A3A5C' }}>
            Acta {acta.codigo_acta || `D-${acta.numero_acta}`}
          </span>
          {acta.modo === 'manual' && (
            <span className="badge badge-amber" style={{ marginLeft: 10 }}>Manual</span>
          )}
          <span className={`badge ${anulada ? 'badge-red' : 'badge-green'}`} style={{ marginLeft: 8, ...(anulada ? { background: '#FEE2E2', color: '#991B1B' } : {}) }}>{acta.estado}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: '#64748B' }}>
            {acta.fecha_inspeccion ? fechaCL(acta.fecha_inspeccion) : '—'}
            {acta.created_at && ` · Emitida ${new Date(acta.created_at).toLocaleString('es-CL')}`}
          </span>
          {archivo ? (
            <>
              <a href={archivo.drive_url} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm"
                title={archivo.nombre_archivo}>📄 Ver PDF</a>
              {acta.modo !== 'manual' && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={archivando}
                  title="Vuelve a generar el PDF con el formato vigente. Mismo N° y mismo contenido."
                  onClick={() => {
                    if (window.confirm(`Se generará de nuevo el PDF del acta ${codigoActa(acta)} con el formato vigente.\n\nEl número y el contenido NO cambian. El PDF anterior queda en Drive: bórralo a mano si ya no sirve.\n\n¿Continuar?`)) onArchivar()
                  }}>
                  {archivando ? 'Generando…' : '🔄 Regenerar PDF'}
                </button>
              )}
            </>
          ) : acta.modo !== 'manual' ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onArchivar} disabled={archivando}>
              {archivando ? 'Generando…' : '📄 Generar PDF y guardar en Drive'}
            </button>
          ) : null}
          {/* Acta digital sin firma del cliente: se le puede pedir a distancia */}
          {!anulada && !pendienteFirma && acta.modo !== 'manual' && !acta.firma_cliente_b64 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onSolicitarFirma}
              title="Genera un link para que el cliente revise y firme el acta desde su celular">✍ Pedir firma al cliente</button>
          )}
          {!anulada && !pendienteFirma && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onEnviar}>📤 Enviar</button>
          )}
          {puedeAnular && !anulada && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onAnular}
              style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}>⛔ Anular</button>
          )}
        </div>
      </div>

      {acta.modo === 'manual' && acta.imagen_manual_url ? (
        <div>
          <a href={acta.imagen_manual_url} target="_blank" rel="noreferrer">
            <img src={acta.imagen_manual_url} alt="Acta manual" style={{ maxWidth: '100%', maxHeight: 400, borderRadius: 8, boxShadow: '0 2px 12px rgba(0,0,0,.15)', cursor: 'pointer' }} />
          </a>
          <div style={{ marginTop: 8 }}>
            <a href={acta.imagen_manual_url} target="_blank" rel="noreferrer">
              <button className="btn btn-secondary btn-sm">🔗 Ver / Descargar acta</button>
            </a>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: '8px 20px', fontSize: 13 }}>
          {acta.solicitante          && <Fila label="Solicitante"         valor={acta.solicitante} />}
          {acta.inspectores_nombres  && <Fila label="Inspector(es)"       valor={acta.inspectores_nombres} />}
          {acta.procedimientos_wss   && <Fila label="Procedimientos"      valor={acta.procedimientos_wss} />}
          {acta.norma_evaluacion     && <Fila label="Norma evaluación"    valor={acta.norma_evaluacion} />}
          {acta.ensayos?.length > 0  && <Fila label="Ensayos"            valor={acta.ensayos.join(', ')} />}
          {acta.horario_terreno_inicio && acta.horario_terreno_fin &&
            <Fila label="Terreno" valor={`${acta.horario_terreno_inicio} – ${acta.horario_terreno_fin}`} />}
          {acta.nombre_inspector_firma && <Fila label="Firma inspector"    valor={acta.nombre_inspector_firma} />}
          {acta.nombre_cliente       && <Fila label="Firma cliente"        valor={`${acta.nombre_cliente}${acta.cargo_cliente ? ` · ${acta.cargo_cliente}` : ''}${acta.rut_cliente ? ` · RUT ${acta.rut_cliente}` : ''}`} />}
        </div>
      )}

      {acta.alcances_resultados && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
            Alcances y resultados
          </summary>
          <p style={{ margin: '8px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
            {acta.alcances_resultados}
          </p>
        </details>
      )}

      {acta.firma_inspector_b64 && (
        <div style={{ marginTop: 12, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 4 }}>Firma Inspector</div>
            <img src={acta.firma_inspector_b64} alt="firma inspector" style={{ height: 60, border: '1px solid #E2E8F0', borderRadius: 4 }} />
          </div>
          {acta.firma_cliente_b64 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 4 }}>Firma Cliente</div>
              <img src={acta.firma_cliente_b64} alt="firma cliente" style={{ height: 60, border: '1px solid #E2E8F0', borderRadius: 4 }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Fila({ label, valor }) {
  return (
    <div style={{ borderBottom: '1px solid #F1F5F9', paddingBottom: 6 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 13, color: '#1E293B' }}>{valor}</div>
    </div>
  )
}

// ── Tab principal ─────────────────────────────────────────────────────────────
export default function TabActa({ ot, asignaciones = [], onActaCreada }) {
  const [pantalla, setPantalla] = useState('lista')   // 'lista' | 'digital' | 'manual'
  const [actas, setActas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [exito, setExito] = useState(null)             // número acta recién creada

  // Asignaciones para pre-llenar el acta: la más reciente por defecto.
  // Si no llegan desde la página, se cargan aquí.
  const [asigs, setAsigs] = useState(() => ordenarAsignaciones(asignaciones))
  const [asigIdx, setAsigIdx] = useState(0)
  const asigSel = asigs[asigIdx] || null

  useEffect(() => {
    if (asignaciones?.length) { setAsigs(ordenarAsignaciones(asignaciones)); setAsigIdx(0); return }
    let vivo = true
    supabase.rpc('obtener_asignaciones_por_ot', { p_ot_numero: ot.ot_numero })
      .then(({ data }) => { if (vivo && data?.length) { setAsigs(ordenarAsignaciones(data)); setAsigIdx(0) } })
    return () => { vivo = false }
  }, [ot.ot_numero, asignaciones])

  const { usuario } = useAuth()
  const [archivos, setArchivos] = useState([])        // documentos_ot tipo 'acta'
  const [archivando, setArchivando] = useState(null)  // id del acta que se está archivando
  const [anulando, setAnulando] = useState(null)      // acta en el modal de anulación
  const [enviandoActa, setEnviandoActa] = useState(null) // acta en el modal de envío
  const [linkFirmaModal, setLinkFirmaModal] = useState(null) // link de firma remota a enviar

  // Pide (o renueva) el link de firma del cliente y abre la ventana de envío
  async function solicitarFirma(acta) {
    const { data: tk, error } = await supabase.rpc('fn_acta_solicitar_firma', { p_acta_id: String(acta.id) })
    if (error) { alert(`No se pudo crear el link de firma: ${error.message}`); return }
    setLinkFirmaModal(`${window.location.origin}/firma-acta/${tk}`)
    setEnviandoActa({ ...acta, estado: 'Pendiente firma' })
    cargarActas()
  }
  const puedeAnular = ['SUPERVISOR', 'ADMIN', 'ADMINISTRADOR'].includes((usuario?.rol || '').toUpperCase())

  // Tras anular: se relee el acta y se sube su PDF con la marca ANULADA
  async function trasAnular(acta) {
    setAnulando(null)
    const { data: fila } = await supabase.from('actas_terreno').select('*').eq('id', acta.id).maybeSingle()
    if (fila && fila.modo !== 'manual') {
      setArchivando(fila.id)
      const info = await archivarActa(fila, ot, usuario)
      setArchivando(null)
      if (info.error) alert(`El acta quedó anulada, pero no se pudo subir el PDF con la marca: ${info.error}`)
    }
    cargarActas(); onActaCreada && onActaCreada()
  }

  useEffect(() => { cargarActas() }, [ot.ot_numero])

  async function cargarActas() {
    setCargando(true)
    try {
      const [{ data }, { data: docs }] = await Promise.all([
        supabase.from('actas_terreno').select('*').eq('ot_numero', ot.ot_numero).order('created_at', { ascending: false }),
        supabase.from('documentos_ot').select('id,nombre_archivo,drive_url,created_at').eq('ot_numero', ot.ot_numero).eq('tipo', 'acta').order('created_at', { ascending: false }),
      ])
      setActas(data || [])
      setArchivos(docs || [])
    } catch { /* silencioso */ } finally { setCargando(false) }
  }

  // El archivo de cada acta se reconoce por su N° correlativo en el nombre
  function archivoDe(acta) {
    const cod = codigoActa(acta).replace(/[^a-zA-Z0-9-]/g, '')
    return archivos.find(d => d.drive_url && new RegExp(`_${cod}_`).test(d.nombre_archivo || '')) || null
  }

  async function reArchivar(acta) {
    setArchivando(acta.id)
    const info = await archivarActa(acta, ot, usuario)
    setArchivando(null)
    if (info.error) { alert(`No se pudo guardar el PDF: ${info.error}`); return }
    if (info.url) window.open(info.url, '_blank', 'noopener')
    cargarActas(); onActaCreada && onActaCreada()
  }

  async function handleGuardada(numero, info = {}) {
    setExito({ numero, ...info })
    setPantalla('lista')
    cargarActas()
    // Si no se pudo archivar el PDF, igual se marca la etapa 08 como hecha
    if (!info.url) {
      const { data: docExist } = await supabase
        .from('documentos_ot').select('id')
        .eq('ot_numero', ot.ot_numero).eq('tipo', 'acta').limit(1)
      if (!docExist?.length) {
        await supabase.from('documentos_ot').insert({
          ot_numero: ot.ot_numero, tipo: 'acta', nombre_archivo: `Acta ${numero}`, subido_por: 'Inspector',
        })
      }
    }
    onActaCreada && onActaCreada()
  }

  if (cargando) return <div style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>Cargando actas…</div>

  // Pantalla éxito (flash)
  if (exito) {
    return (
      <div style={{ textAlign: 'center', padding: '48px 24px' }}>
        <div style={{ fontSize: 52, marginBottom: 16 }}>✅</div>
        <h2 style={{ color: '#1A3A5C', marginBottom: 8 }}>Acta N° {exito.numero} emitida</h2>
        <p style={{ color: '#64748B', marginBottom: 16 }}>Registrada correctamente para la OT {ot.ot_numero}</p>
        {exito.linkFirma ? (
          <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10, padding: '12px 16px', margin: '0 auto 22px', maxWidth: 560, fontSize: 13, color: '#1E3A8A' }}>
            El acta quedó <b>Pendiente firma del cliente</b>. Envíale el link para que la revise y firme;
            cuando firme, se genera el PDF con ambas firmas.
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => {
                const a = actas.find(x => codigoActa(x) === exito.numero)
                setExito(null); if (a) { setLinkFirmaModal(exito.linkFirma); setEnviandoActa(a) }
              }}>📨 Enviar link de firma al cliente</button>
            </div>
          </div>
        ) : exito.url ? (
          <div style={{ marginBottom: 22 }}>
            <div style={{ fontSize: 13, color: '#166534', marginBottom: 10 }}>
              {exito.enDrive ? '📁 Guardada en la carpeta Drive de la OT (08 · Acta)' : '💾 Guardada en el portal (la OT no tiene carpeta Drive vinculada para el Acta)'}
              <br /><span style={{ fontFamily: 'monospace', fontSize: 12 }}>{exito.nombre}</span>
            </div>
            <a href={exito.url} target="_blank" rel="noreferrer" className="btn btn-secondary">📄 Ver PDF</a>
          </div>
        ) : exito.error ? (
          <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: '#92400E', margin: '0 auto 22px', maxWidth: 520 }}>
            ⚠️ El acta quedó guardada con su número, pero el PDF no se pudo subir: {exito.error}.
            <br />Desde la lista puedes usar <b>“📄 Generar PDF”</b> para reintentar.
          </div>
        ) : null}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          {actas.some(a => codigoActa(a) === exito.numero) && (
            <button className="btn btn-primary" onClick={() => {
              const a = actas.find(x => codigoActa(x) === exito.numero)
              setExito(null); setEnviandoActa(a)
            }}>📤 Enviar al cliente, supervisor e inspector</button>
          )}
          <button className="btn btn-secondary" onClick={() => setExito(null)}>Ver actas</button>
        </div>
      </div>
    )
  }

  // Formulario digital
  if (pantalla === 'digital') {
    return (
      <div>
        <button className="btn btn-ghost btn-sm" onClick={() => setPantalla('lista')} style={{ marginBottom: 16 }}>
          ← Volver
        </button>
        {asigs.length > 1 && (
          <div style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#1A3A5C' }}>Esta OT tiene {asigs.length} asignaciones. Usar datos de:</span>
            <select value={asigIdx} onChange={e => setAsigIdx(Number(e.target.value))}
              style={{ ...inp, width: 'auto', minWidth: 280 }}>
              {asigs.map((a, i) => (
                <option key={a.id || i} value={i}>
                  {fechaCL(a.fecha_inspeccion)} · {listaTexto(a.inspectores_asignados).join(', ') || 'sin inspector'}
                </option>
              ))}
            </select>
          </div>
        )}
        <FormActaDigital key={asigSel?.id || asigIdx} ot={ot} asignacion={asigSel} onGuardada={handleGuardada} onCancel={() => setPantalla('lista')} />
      </div>
    )
  }

  // Subir acta manual
  if (pantalla === 'manual') {
    return (
      <div>
        <button className="btn btn-ghost btn-sm" onClick={() => setPantalla('lista')} style={{ marginBottom: 16 }}>
          ← Volver
        </button>
        <SubirActaManual ot={ot} onGuardada={handleGuardada} onCancel={() => setPantalla('lista')} />
      </div>
    )
  }

  // Lista + botones
  return (
    <div>
      {/* Botones nueva acta */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={() => setPantalla('digital')}>
          📝 Crear Acta Digital
        </button>
        <button className="btn btn-secondary" onClick={() => setPantalla('manual')}>
          📸 Subir Acta Escaneada
        </button>
      </div>

      {/* Lista de actas */}
      {actas.length === 0 ? (
        <div style={{
          textAlign: 'center', padding: '48px 24px', border: '2px dashed #E2E8F0',
          borderRadius: 12, color: '#94A3B8',
        }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
          <div style={{ fontWeight: 700, color: '#64748B', marginBottom: 6 }}>Sin actas emitidas</div>
          <div style={{ fontSize: 13 }}>Crea el acta de terreno cuando finalice la inspección</div>
        </div>
      ) : (
        <div>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 12 }}>
            {actas.length} acta{actas.length > 1 ? 's' : ''} emitida{actas.length > 1 ? 's' : ''}
          </div>
          {actas.map(a => (
            <VisorActa key={a.id} acta={a} archivo={archivoDe(a)}
              archivando={archivando === a.id} onArchivar={() => reArchivar(a)}
              puedeAnular={puedeAnular} onAnular={() => setAnulando(a)}
              onEnviar={() => { setLinkFirmaModal(null); setEnviandoActa(a) }}
              onSolicitarFirma={() => solicitarFirma(a)}
              reemplazaA={actas.filter(x => x.reemplazada_por === codigoActa(a)).map(codigoActa)} />
          ))}
          {enviandoActa && (
            <ModalEnviarActa acta={enviandoActa} ot={ot} archivo={archivoDe(enviandoActa)} linkFirma={linkFirmaModal}
              onClose={() => { setEnviandoActa(null); setLinkFirmaModal(null) }} />
          )}
          {anulando && (
            <ModalAnularActa acta={anulando} actas={actas}
              onClose={() => setAnulando(null)} onDone={() => trasAnular(anulando)} />
          )}
        </div>
      )}
    </div>
  )
}
