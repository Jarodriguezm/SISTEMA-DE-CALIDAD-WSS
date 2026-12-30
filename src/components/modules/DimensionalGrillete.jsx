// ============================================================
// DimensionalGrillete.jsx — Control dimensional de grilletes
//
// Referencia (en este orden):
//   1. Catálogo del fabricante (catalogo_grilletes)
//   2. Primera medición registrada de ese mismo grillete (sello / serie)
//   3. Medida de referencia ingresada a mano, con su fuente
// Criterio: ±10% (ASME B30.26: reducción de 10% de la dimensión original
// o de catálogo → retiro). Diámetros: se evalúa la reducción. Abertura y
// largo interior: se evalúa la variación (deformación / estiramiento).
// ============================================================
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/AuthContext'

export const TOLERANCIA_PCT = 10

export const DIMENSIONES = [
  { k: 'pin',      label: 'Ø Pasador',      modo: 'reduccion' },
  { k: 'cuerpo',   label: 'Ø Cuerpo',       modo: 'reduccion' },
  { k: 'abertura', label: 'Abertura',       modo: 'variacion' },
  { k: 'largo',    label: 'Largo interior', modo: 'variacion' },
]
const COL_CAT = { pin: 'pin_mm', cuerpo: 'cuerpo_mm', abertura: 'abertura_mm', largo: 'largo_interior_mm' }
const COL_MED = { pin: 'pin_mm', cuerpo: 'cuerpo_mm', abertura: 'abertura_mm', largo: 'largo_mm' }
const COL_REF = { pin: 'ref_pin_mm', cuerpo: 'ref_cuerpo_mm', abertura: 'ref_abertura_mm', largo: 'ref_largo_mm' }

const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null }
// Normaliza para comparar: sin tildes, espacios, comillas ni "pulg" (5/8", 5/8 pulg, 5/8 → 5/8)
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/pulgadas?|pulg\.?|in\b/g, '').replace(/["'”″\s-]/g, '')   // "1-1/8" = "1 1/8"

// ── Diagrama de referencia: dónde se toma cada medida ────────────────────────
// Esquema genérico (no es el dibujo de ninguna marca). Los números coinciden
// con las columnas de la tabla. "recto" dibuja el grillete en D.
const NARANJA = '#E8590C'
// dx: desplaza el número al costado (cotas cortas, para no tapar las flechas)
function Cota({ x1, y1, x2, y2, n, dx = 0 }) {
  const mx = (x1 + x2) / 2 + dx, my = (y1 + y2) / 2
  return (
    <g stroke={NARANJA} fill={NARANJA}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="1.6" markerStart="url(#flecha)" markerEnd="url(#flecha)" />
      {dx !== 0 && <line x1={(x1 + x2) / 2} y1={my} x2={mx - Math.sign(dx) * 8.5} y2={my} strokeWidth="0.8" />}
      <circle cx={mx} cy={my} r="8.5" fill="#fff" strokeWidth="1.6" />
      <text x={mx} y={my + 3.6} textAnchor="middle" fontSize="10.5" fontWeight="800" stroke="none">{n}</text>
    </g>
  )
}
export function DiagramaGrillete({ tipo }) {
  const recto = String(tipo || '').toLowerCase().startsWith('recto')
  // Línea media del cuerpo (se dibuja con trazo grueso = Ø cuerpo)
  const cuerpo = recto
    ? 'M62 150 L62 78 A48 48 0 0 1 158 78 L158 150'
    : 'M62 150 C 30 112, 22 40, 110 32 C 198 40, 190 112, 158 150'
  const interiorCorona = recto ? 38 : 40
  return (
    <svg viewBox="0 0 232 205" width="232" height="205" role="img" aria-label="Dónde medir el grillete"
      style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, flex: '0 0 auto' }}>
      <defs>
        <marker id="flecha" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={NARANJA} />
        </marker>
      </defs>
      {/* Cuerpo */}
      <path d={cuerpo} fill="none" stroke="#94A3B8" strokeWidth="16" strokeLinecap="round" />
      <path d={cuerpo} fill="none" stroke="#CBD5E1" strokeWidth="11" strokeLinecap="round" />
      {/* Orejas y pasador */}
      <circle cx="62" cy="157" r="15" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="2" />
      <circle cx="158" cy="157" r="15" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="2" />
      <rect x="36" y="150" width="150" height="14" rx="3" fill="#F97316" stroke="#C2410C" strokeWidth="1.5" />
      <rect x="186" y="147" width="10" height="20" rx="2" fill="#F97316" stroke="#C2410C" strokeWidth="1.5" />

      {/* 1 · Ø pasador: a través del pasador, en el centro (zona de contacto) */}
      <Cota x1={110} y1={150} x2={110} y2={164} n="1" dx={-22} />
      {/* 2 · Ø cuerpo: grosor del arco en la corona (zona de apoyo de la carga) */}
      <Cota x1={200} y1={recto ? 22 : 24} x2={200} y2={interiorCorona} n="2" dx={18} />
      <line x1={110} y1={recto ? 22 : 24} x2={200} y2={recto ? 22 : 24} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      <line x1={110} y1={interiorCorona} x2={200} y2={interiorCorona} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      {/* 3 · Abertura: entre las caras interiores de las orejas, a la altura del pasador */}
      <Cota x1={77} y1={188} x2={143} y2={188} n="3" />
      <line x1={77} y1={170} x2={77} y2={192} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      <line x1={143} y1={170} x2={143} y2={192} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      {/* 4 · Largo interior: desde el pasador hasta el interior de la corona */}
      <Cota x1={14} y1={interiorCorona} x2={14} y2={150} n="4" />
      <line x1={14} y1={interiorCorona} x2={110} y2={interiorCorona} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      <line x1={14} y1={150} x2={40} y2={150} stroke={NARANJA} strokeWidth="0.8" strokeDasharray="3 2" />
      <text x="115" y="201" textAnchor="middle" fontSize="9" fill="#64748B">Esquema {recto ? 'recto (D)' : 'lira'} · referencial</text>
    </svg>
  )
}

const GUIA_MEDICION = [
  ['1', 'Ø Pasador', 'En el centro del pasador, donde apoya la carga. Ahí se concentra el desgaste.'],
  ['2', 'Ø Cuerpo', 'En la corona del arco (zona de contacto con la eslinga o gancho). Medir el menor valor.'],
  ['3', 'Abertura', 'Entre las caras interiores de las orejas, a la altura del pasador. Si aumenta: el grillete se abrió.'],
  ['4', 'Largo interior', 'Desde el pasador hasta el interior de la corona. Si aumenta: el grillete se estiró.'],
]

let cacheCatalogo = null
async function cargarCatalogo() {
  if (cacheCatalogo) return cacheCatalogo
  const { data } = await supabase.from('catalogo_grilletes').select('*').order('marca').order('modelo')
  cacheCatalogo = data || []
  return cacheCatalogo
}

// Cálculo puro: se usa en pantalla y al guardar
export function evaluarDimensional(ref, med) {
  const desv = {}
  let max = null, excede = false, completas = 0
  for (const d of DIMENSIONES) {
    const r = num(ref?.[d.k]), m = num(med?.[d.k])
    if (r == null || m == null) continue
    completas++
    const pct = d.modo === 'reduccion' ? ((r - m) / r) * 100 : ((m - r) / r) * 100
    desv[d.k] = Math.round(pct * 10) / 10
    const mag = d.modo === 'reduccion' ? pct : Math.abs(pct)
    if (max == null || mag > max) max = Math.round(mag * 10) / 10
    if (mag > TOLERANCIA_PCT) excede = true
  }
  return { desv, max, excede, completas }
}

export default function DimensionalGrillete({ el, onChange }) {
  const { usuario } = useAuth()
  const rol = (usuario?.rol || '').toUpperCase()
  const puedeCatalogar = ['ADMIN', 'ADMINISTRADOR', 'SUPERVISOR'].includes(rol)
  const dim = el.dim || {}
  const [catalogo, setCatalogo] = useState([])
  const [historial, setHistorial] = useState([])
  const [abierto, setAbierto] = useState(!!el.dim)
  const [msg, setMsg] = useState('')

  useEffect(() => { cargarCatalogo().then(setCatalogo).catch(() => setCatalogo([])) }, [])

  // Historial del mismo grillete, a través de los años.
  // Cada inspección pone un sello WSS nuevo y el anterior pasa a "sello
  // antiguo". Se busca por sello actual, sello antiguo y N° de serie, y se
  // sigue la cadena de sellos anteriores hacia atrás (año a año).
  const vacioS = v => { const s = String(v ?? '').trim(); return !s || /^s\/?i$/i.test(s) }
  const sello  = vacioS(el.sello_wss) ? '' : String(el.sello_wss).trim()
  const selloAnt = vacioS(el.n_sello) ? '' : String(el.n_sello).trim()
  const serie  = vacioS(el.n_serie) ? '' : String(el.n_serie).trim()
  useEffect(() => {
    if (!abierto || (!sello && !selloAnt && !serie)) { setHistorial([]); return }
    let vivo = true
    ;(async () => {
      const q = v => `"${String(v).replace(/"/g, '')}"`
      const vistos = new Map()
      let sellos = [sello, selloAnt].filter(Boolean)
      const usados = new Set()
      for (let paso = 0; paso < 10; paso++) {
        const nuevos = sellos.filter(s => !usados.has(s))
        const filtros = [
          ...nuevos.map(s => `sello_wss.eq.${q(s)}`),
          ...(paso === 0 && serie ? [`n_serie.eq.${q(serie)}`] : []),
        ]
        if (!filtros.length) break
        nuevos.forEach(s => usados.add(s))
        const { data } = await supabase.from('mediciones_grilletes').select('*').or(filtros.join(','))
        ;(data || []).forEach(r => vistos.set(r.id, r))
        sellos = (data || []).map(r => r.sello_anterior).filter(s => s && !usados.has(s))
        if (!sellos.length) break
      }
      const lista = [...vistos.values()].sort((a, b) => String(a.fecha_inspeccion || '').localeCompare(String(b.fecha_inspeccion || '')))
      if (vivo) setHistorial(lista)
    })()
    return () => { vivo = false }
  }, [abierto, sello, selloAnt, serie])

  const marcas = useMemo(() => [...new Set(catalogo.map(c => c.marca))], [catalogo])
  const marcaSel = dim.marca ?? (marcas.find(m => norm(m) === norm(el.marca)) || '')
  const modelos = useMemo(() => [...new Set(catalogo.filter(c => c.marca === marcaSel).map(c => c.modelo))], [catalogo, marcaSel])
  const modeloSel = dim.modelo ?? (modelos.find(m => norm(m) === norm(el.modelo)) || (modelos.length === 1 ? modelos[0] : ''))
  const tamanos = catalogo.filter(c => c.marca === marcaSel && c.modelo === modeloSel)
  const itemCat = catalogo.find(c => c.id === dim.catalogo_id) || null

  const baseHist = historial[0] || null   // primera medición = dimensión original
  const fuenteRef = itemCat ? 'catalogo' : (baseHist && !dim.ref_manual ? 'historial' : 'manual')
  const ref = fuenteRef === 'catalogo'
    ? Object.fromEntries(DIMENSIONES.map(d => [d.k, itemCat[COL_CAT[d.k]]]))
    : fuenteRef === 'historial'
      ? Object.fromEntries(DIMENSIONES.map(d => [d.k, baseHist[COL_MED[d.k]] ?? baseHist[COL_REF[d.k]]]))
      : (dim.ref || {})
  const med = dim.med || {}
  const ev = evaluarDimensional(ref, med)

  function emitir(cambios) {
    const nuevo = { ...dim, ...cambios }
    const refN = nuevo.catalogo_id ? Object.fromEntries(DIMENSIONES.map(d => [d.k, (catalogo.find(c => c.id === nuevo.catalogo_id) || {})[COL_CAT[d.k]]]))
      : (fuenteRef === 'historial' && !nuevo.ref_manual) ? ref : (nuevo.ref || {})
    const e = evaluarDimensional(refN, nuevo.med || {})
    onChange({ ...nuevo, fuente_ref: nuevo.catalogo_id ? 'catalogo' : (fuenteRef === 'historial' && !nuevo.ref_manual ? 'historial' : 'manual'),
      ref_usada: refN, desviacion: e.desv, desviacion_max_pct: e.max, excede: e.excede })
  }

  // Tamaño sugerido por la columna "Medida"
  useEffect(() => {
    if (dim.catalogo_id || !tamanos.length || !el.medida) return
    const t = tamanos.find(c => norm(c.tamano) === norm(el.medida))
    if (t) emitir({ marca: marcaSel, modelo: modeloSel, catalogo_id: t.id })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tamanos.length, el.medida])

  async function agregarAlCatalogo() {
    setMsg('')
    const marca = (dim.marca_manual || el.marca || '').trim(), modelo = (dim.modelo_manual || el.modelo || '').trim()
    const tamano = (el.medida || '').trim(), fuente = (dim.fuente_manual || '').trim()
    if (!marca || !tamano) { setMsg('Faltan marca y medida (columnas de la tabla)'); return }
    if (fuente.length < 5) { setMsg('Indica la fuente: catálogo del fabricante y página'); return }
    const fila = { marca, modelo, tamano, fuente, verificado: false }
    for (const d of DIMENSIONES) fila[COL_CAT[d.k]] = num(dim.ref?.[d.k])
    if (!DIMENSIONES.some(d => fila[COL_CAT[d.k]])) { setMsg('Ingresa al menos una medida de referencia'); return }
    const { data, error } = await supabase.from('catalogo_grilletes').insert(fila).select().single()
    if (error) { setMsg(error.message.includes('duplicate') ? 'Ese tamaño ya existe en el catálogo' : error.message); return }
    cacheCatalogo = null
    const nuevo = await cargarCatalogo(); setCatalogo(nuevo)
    emitir({ marca: data.marca, modelo: data.modelo, catalogo_id: data.id })
    setMsg('✓ Agregado al catálogo (queda "por verificar" hasta que administración lo revise contra la fuente)')
  }

  const inpS = { fontSize: 12, padding: '5px 7px', border: '1px solid #CBD5E1', borderRadius: 5, width: '100%', boxSizing: 'border-box' }
  const lbl = { fontSize: 10, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 3 }

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)} className="btn btn-ghost btn-sm" style={{ fontSize: 11 }}>
        📏 Control dimensional
      </button>
    )
  }

  return (
    <div style={{ border: '1px solid #BFDBFE', background: '#F8FBFF', borderRadius: 8, padding: '10px 12px', margin: '4px 0 8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 12, color: '#1A3A5C' }}>📏 Control dimensional {sello ? `· Sello ${sello}` : ''} {serie && serie !== 'S/I' ? `· Serie ${serie}` : ''}</b>
        <span style={{ fontSize: 11, color: '#475569' }}>Tolerancia ±{TOLERANCIA_PCT}% · ASME B30.26</span>
      </div>

      {/* Referencia desde catálogo */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, marginBottom: 8 }}>
        <div>
          <div style={lbl}>Marca (catálogo)</div>
          <select style={inpS} value={marcaSel} onChange={e => emitir({ marca: e.target.value, modelo: '', catalogo_id: null })}>
            <option value="">— {marcas.length ? 'Selecciona' : 'Catálogo vacío'} —</option>
            {marcas.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <div style={lbl}>Modelo</div>
          <select style={inpS} value={modeloSel} disabled={!marcaSel} onChange={e => emitir({ marca: marcaSel, modelo: e.target.value, catalogo_id: null })}>
            <option value="">—</option>
            {modelos.map(m => <option key={m} value={m}>{m || '(sin modelo)'}</option>)}
          </select>
        </div>
        <div>
          <div style={lbl}>Tamaño</div>
          <select style={inpS} value={dim.catalogo_id || ''} disabled={!tamanos.length}
            onChange={e => emitir({ marca: marcaSel, modelo: modeloSel, catalogo_id: e.target.value || null })}>
            <option value="">—</option>
            {tamanos.map(t => <option key={t.id} value={t.id}>{t.tamano}{t.wll_t ? ` · ${t.wll_t} t` : ''}{t.verificado ? '' : ' (por verificar)'}</option>)}
          </select>
        </div>
      </div>

      <div style={{ fontSize: 11.5, marginBottom: 8, color: '#334155' }}>
        Referencia: {fuenteRef === 'catalogo'
          ? <><b>catálogo</b> — {itemCat.fuente}{!itemCat.verificado && <span style={{ color: '#B45309' }}> · por verificar</span>}</>
          : fuenteRef === 'historial'
            ? <><b>primera medición de este grillete</b> ({String(baseHist.fecha_inspeccion || '').split('-').reverse().join('-')}, informe {baseHist.informe_id || '—'})
              {' '}<button type="button" className="btn btn-ghost btn-sm" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => emitir({ ref_manual: true })}>usar otra</button></>
            : <><b>manual</b> — ingresa la medida nominal y de dónde la sacaste</>}
      </div>

      {/* Dónde medir */}
      <details open={!historial.length} style={{ marginBottom: 10 }}>
        <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 6 }}>📐 Dónde medir</summary>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <DiagramaGrillete tipo={itemCat?.tipo || el.tipo_grillete || ''} />
          <div style={{ flex: '1 1 220px', display: 'grid', gap: 6 }}>
            {GUIA_MEDICION.map(([n, t, d]) => (
              <div key={n} style={{ display: 'flex', gap: 8, fontSize: 11.5, color: '#334155', lineHeight: 1.4 }}>
                <span style={{ flex: '0 0 20px', height: 20, borderRadius: '50%', border: `1.6px solid ${NARANJA}`, color: NARANJA, fontWeight: 800, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
                <span><b>{t}:</b> {d}</span>
              </div>
            ))}
            <div style={{ fontSize: 10.5, color: '#64748B' }}>
              Mide con pie de metro calibrado. El catálogo de cada marca usa sus propias letras: el sistema ya las traduce a estos 4 puntos.
            </div>
          </div>
        </div>
      </details>

      {/* Tabla referencia / medido / % */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#E0ECFA', color: '#1A3A5C' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>mm</th>
              {DIMENSIONES.map((d, i) => (
                <th key={d.k} style={{ padding: '4px 6px' }}>
                  <span style={{ display: 'inline-flex', width: 16, height: 16, borderRadius: '50%', border: `1.4px solid ${NARANJA}`, color: NARANJA, fontSize: 10, fontWeight: 800, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>{i + 1}</span>
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ padding: '4px 6px', fontWeight: 700, color: '#475569' }}>Referencia</td>
              {DIMENSIONES.map(d => (
                <td key={d.k} style={{ padding: 3 }}>
                  {fuenteRef === 'manual'
                    ? <input style={inpS} inputMode="decimal" value={dim.ref?.[d.k] ?? ''} placeholder="—"
                        onChange={e => emitir({ ref: { ...(dim.ref || {}), [d.k]: e.target.value } })} />
                    : <div style={{ textAlign: 'center', fontWeight: 700 }}>{ref[d.k] ?? '—'}</div>}
                </td>
              ))}
            </tr>
            <tr>
              <td style={{ padding: '4px 6px', fontWeight: 700, color: '#475569' }}>Medido</td>
              {DIMENSIONES.map(d => (
                <td key={d.k} style={{ padding: 3 }}>
                  <input style={inpS} inputMode="decimal" value={med[d.k] ?? ''} placeholder="—"
                    onChange={e => emitir({ med: { ...med, [d.k]: e.target.value } })} />
                </td>
              ))}
            </tr>
            <tr>
              <td style={{ padding: '4px 6px', fontWeight: 700, color: '#475569' }}>Desviación</td>
              {DIMENSIONES.map(d => {
                const v = ev.desv[d.k]
                const mag = v == null ? null : (d.modo === 'reduccion' ? v : Math.abs(v))
                const mal = mag != null && mag > TOLERANCIA_PCT
                const ojo = mag != null && !mal && mag > TOLERANCIA_PCT * 0.7
                return (
                  <td key={d.k} style={{ padding: '4px 6px', textAlign: 'center', fontWeight: 700,
                    color: mal ? '#B91C1C' : ojo ? '#B45309' : '#166534', background: mal ? '#FEE2E2' : ojo ? '#FEF3C7' : 'transparent' }}>
                    {v == null ? '—' : d.modo === 'reduccion'
                      ? `${v >= 0 ? '−' : '+'}${Math.abs(v)}%`
                      : `${v >= 0 ? '+' : '−'}${Math.abs(v)}%`}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {ev.completas > 0 && (
        <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: ev.excede ? '#B91C1C' : '#166534' }}>
          {ev.excede
            ? `✗ Fuera de tolerancia (máx. ${ev.max}%): el elemento queda RECHAZADO.`
            : `✓ Dentro de tolerancia (máx. ${ev.max}%).`}
          {!ev.excede && ev.max > TOLERANCIA_PCT * 0.7 && <span style={{ color: '#B45309', fontWeight: 600 }}> Cerca del límite: recomendar seguimiento.</span>}
        </div>
      )}

      {/* Alta en catálogo cuando la referencia es manual */}
      {fuenteRef === 'manual' && (
        <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 8, alignItems: 'end' }}>
          <div>
            <div style={lbl}>Fuente de la medida de referencia</div>
            <input style={inpS} value={dim.fuente_manual || ''} placeholder='Ej: Catálogo Crosby 2023, tabla G-2130, p. 12'
              onChange={e => emitir({ fuente_manual: e.target.value })} />
          </div>
          {puedeCatalogar && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={agregarAlCatalogo}>+ Guardar en catálogo</button>
          )}
        </div>
      )}
      {msg && <div style={{ fontSize: 11.5, marginTop: 6, color: msg.startsWith('✓') ? '#166534' : '#B91C1C' }}>{msg}</div>}

      {/* Historial */}
      {historial.length > 0 && (
        <details style={{ marginTop: 10 }} open>
          <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 700, color: '#475569' }}>
            Historial de este grillete ({historial.length} medición{historial.length > 1 ? 'es' : ''})
          </summary>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, marginTop: 6 }}>
            <thead><tr style={{ color: '#64748B' }}>
              <th style={{ textAlign: 'left' }}>Fecha</th><th>OT</th>
              {DIMENSIONES.map(d => <th key={d.k}>{d.label}</th>)}<th>Máx.</th><th>Resultado</th>
            </tr></thead>
            <tbody>
              {historial.map(h => (
                <tr key={h.id} style={{ borderTop: '1px solid #E2E8F0' }}>
                  <td>{String(h.fecha_inspeccion || '').split('-').reverse().join('-')}</td>
                  <td style={{ textAlign: 'center' }}>{h.ot_numero || '—'}</td>
                  {DIMENSIONES.map(d => <td key={d.k} style={{ textAlign: 'center' }}>{h[COL_MED[d.k]] ?? '—'}</td>)}
                  <td style={{ textAlign: 'center', color: h.excede_tolerancia ? '#B91C1C' : '#166534', fontWeight: 700 }}>{h.desviacion_max_pct != null ? `${h.desviacion_max_pct}%` : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{h.resultado === 'NO_CUMPLE' ? '✗' : h.resultado === 'CUMPLE' ? '✓' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {!sello && !serie && (
        <div style={{ fontSize: 11, color: '#92400E', marginTop: 6 }}>Ingresa el Sello WSS o el N° de serie para guardar el historial de este grillete.</div>
      )}
    </div>
  )
}

// Se llama al guardar el informe: registra cada medición en el historial
export async function registrarMedicionesGrilletes(informeId, elementos, general) {
  const filas = (elementos || [])
    .filter(e => String(e.tipo || '').startsWith('Grillete') && e.dim?.med && Object.values(e.dim.med).some(v => num(v)))
    .map(e => {
      const r = e.dim.ref_usada || {}
      const m = e.dim.med || {}
      return {
        informe_id: informeId ? String(informeId) : null,
        ot_numero: general?.ot_numero || null,
        fecha_inspeccion: general?.fecha_inspeccion || null,
        sello_wss: String(e.sello_wss || '').trim() || null,
        sello_anterior: /^s\/?i$/i.test(String(e.n_sello || '').trim()) ? null : (String(e.n_sello || '').trim() || null),
        n_serie: /^s\/?i$/i.test(String(e.n_serie || '').trim()) ? null : (String(e.n_serie || '').trim() || null),
        marca: e.dim.marca || e.marca || null,
        modelo: e.dim.modelo || e.modelo || null,
        tamano: e.medida || null,
        catalogo_id: e.dim.catalogo_id || null,
        fuente_ref: e.dim.fuente_ref || null,
        ref_pin_mm: num(r.pin), ref_cuerpo_mm: num(r.cuerpo), ref_abertura_mm: num(r.abertura), ref_largo_mm: num(r.largo),
        pin_mm: num(m.pin), cuerpo_mm: num(m.cuerpo), abertura_mm: num(m.abertura), largo_mm: num(m.largo),
        desviacion_max_pct: e.dim.desviacion_max_pct ?? null,
        excede_tolerancia: !!e.dim.excede,
        resultado: e.resultado || null,
      }
    })
  if (!filas.length) return
  // No duplicar: si este informe ya registró sus mediciones, no se repite
  if (informeId) {
    const { data: ya } = await supabase.from('mediciones_grilletes').select('id').eq('informe_id', String(informeId)).limit(1)
    if (ya?.length) return
  }
  const { error } = await supabase.from('mediciones_grilletes').insert(filas)
  if (error) console.warn('[grilletes] historial no registrado:', error.message)
}
