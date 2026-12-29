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

  // Historial del mismo grillete
  const sello = String(el.sello_wss || '').trim(), serie = String(el.n_serie || '').trim()
  useEffect(() => {
    if (!abierto || (!sello && !serie)) { setHistorial([]); return }
    let vivo = true
    const q = v => `"${String(v).replace(/"/g, '')}"`
    const filtros = [sello && `sello_wss.eq.${q(sello)}`, serie && serie.toUpperCase() !== 'S/I' && `n_serie.eq.${q(serie)}`].filter(Boolean)
    if (!filtros.length) return
    supabase.from('mediciones_grilletes').select('*').or(filtros.join(','))
      .order('fecha_inspeccion', { ascending: true })
      .then(({ data }) => { if (vivo) setHistorial(data || []) })
    return () => { vivo = false }
  }, [abierto, sello, serie])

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

      {/* Tabla referencia / medido / % */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#E0ECFA', color: '#1A3A5C' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>mm</th>
              {DIMENSIONES.map(d => <th key={d.k} style={{ padding: '4px 6px' }}>{d.label}</th>)}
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
        n_serie: String(e.n_serie || '').trim() || null,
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
  const { error } = await supabase.from('mediciones_grilletes').insert(filas)
  if (error) console.warn('[grilletes] historial no registrado:', error.message)
}
