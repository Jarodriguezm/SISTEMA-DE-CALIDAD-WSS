// api/generar-informe-ia.js
// POST /api/generar-informe-ia
// Modo 1 (accion: 'resumir'|'ampliar'): asistente de texto por sección
// Modo 2 (sin accion): genera informe completo en JSON

export const config = { maxDuration: 60 }

const NOMBRES_SECCION = {
  introduccion:       'Procedimiento / Introduccion',
  descripcion_equipo: 'Descripcion del Equipo',
  end_realizados:     'Ensayos No Destructivos Realizados',
  hallazgos:          'Hallazgos de Inspeccion',
  evaluacion:         'Evaluacion Tecnica',
  conclusion:         'Conclusion',
  recomendaciones:    'Recomendaciones',
}

const NORMAS_POR_TIPO = {
  TANQUE:     'API 650, API 653, ASME, NCh2136, NCh2190',
  TUBERIA:    'API 570, API 574, ASME B31.3, ASME B31.1',
  ESTRUCTURA: 'AWS D1.1, AWS D1.2, ASME BPVC Secc. V',
  IZAJE:      'ASME B30.2, B30.5, B30.9, B30.23, NCh-ISO 17020:2012',
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada' })

  // ── MODO REVISIÓN (score + sugerencias + texto mejorado) ──────────────────
  // Antes corría en una Edge Function de Supabase que fallaba ("non-2xx").
  // Aquí usa la misma clave y servicio que la generación, que sí funciona.
  const { accion } = req.body || {}
  if (accion === 'revisar') {
    const inf = req.body.informe || {}
    const txt = inf.texto_ia || {}
    const de  = inf.datos_equipo || {}
    const els = Array.isArray(de.elementos_izaje) ? de.elementos_izaje : []
    const hall = Array.isArray(inf.hallazgos) ? inf.hallazgos : []
    const secciones = Object.keys(NOMBRES_SECCION)
      .map(k => `- ${k}: ${txt[k] ? String(txt[k]).slice(0, 600) : '(vacío)'}`).join('\n')
    const elemTxt = els.length
      ? els.map((e, i) => `  ${i + 1}. ${[e.tipo, e.medida, e.marca, e.modelo].filter(Boolean).join(' ')}${e.sello_wss ? ` sello ${e.sello_wss}` : ''}${e.dim?.desviacion_max_pct != null ? ` dim. máx ${e.dim.desviacion_max_pct}%` : ''} → ${e.resultado || 'sin evaluar'}`).join('\n')
      : '  (sin elementos)'
    const prompt = `Eres revisor técnico de calidad de WSS (organismo de inspección acreditado INN OI 376 / OI 377, NCh-ISO 17020:2012).
Revisa este informe y responde SOLO con JSON válido (sin markdown).

DATOS:
- Tipo: ${inf.tipo_equipo || '—'} · OT: ${inf.ot_numero || '—'} · Cliente: ${inf.cliente_nombre || '—'}
- N° acta: ${inf.numero_acta || 'NO INDICADO'} · Fecha inspección: ${inf.fecha_inspeccion || '—'}
- Inspector: ${inf.inspector_nombre || '—'} · Supervisor: ${inf.supervisor_nombre || '—'}
- Norma ejecución: ${inf.norma_ejecucion || 'NO INDICADA'}
- Norma evaluación: ${inf.norma_evaluacion || 'NO INDICADA'}
- Procedimientos: ${inf.procedimientos || 'NO INDICADOS'}
- Métodos: ${(inf.end_aplicados || []).join(', ') || '—'} · Resultado: ${inf.resultado || '—'}
- Elementos:
${elemTxt}
- Hallazgos: ${hall.length}
- Secciones de texto:
${secciones}

EVALÚA: secciones vacías o genéricas, coherencia entre resultado y elementos rechazados, normas citadas (ediciones válidas, sin textos mal escritos como "RDC 1999" o "EDIC 1999"), falta de N° de acta, conclusión con resultado claro.
REGLAS:
- No inventes datos. Incluye SOLO problemas reales: no incluyas ítems que estén bien (nada de "presente y válido").
- Para cada sugerencia indica:
  · "seccion_texto": la sección de texto a corregir (introduccion, descripcion_equipo, end_realizados, hallazgos, evaluacion, conclusion, recomendaciones) o null si el problema es de un dato del formulario (normas, acta, equipos, elementos).
  · "propuesta": el texto corregido COMPLETO de esa sección (2-3 oraciones) cuando puedas corregirlo solo con los datos entregados; si no, null.
  · "dato_faltante": la pregunta concreta al inspector cuando falte información real para corregir (ej. "¿Qué carga se aplicó en la prueba y por cuánto tiempo?"); si no falta nada, null.
- En texto_mejorado incluye SOLO secciones vacías o pobres, breves, usando solo los datos entregados.

FORMATO:
{"score": 0-100, "sugerencias": [{"tipo":"campo_faltante|inconsistencia|norma|mejora_texto","campo":"...","mensaje":"...","seccion_texto":"...|null","propuesta":"...|null","dato_faltante":"...|null"}], "texto_mejorado": {"seccion":"texto"}}`
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 4096, messages: [{ role: 'user', content: prompt }] }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return res.status(502).json({ error: d?.error?.message || `Error IA (${r.status})` })
      const t = (d.content || []).find(b => b.type === 'text')?.text || ''
      const m = t.match(/\{[\s\S]*\}/)
      if (!m) return res.status(502).json({ error: 'La IA no devolvió un análisis válido. Intenta de nuevo.' })
      let out
      try { out = JSON.parse(m[0]) } catch { return res.status(502).json({ error: 'La respuesta de la IA llegó incompleta. Intenta de nuevo.' }) }
      if (typeof out.score !== 'number') out.score = 50
      if (!Array.isArray(out.sugerencias)) out.sugerencias = []
      if (!out.texto_mejorado || typeof out.texto_mejorado !== 'object') out.texto_mejorado = {}
      return res.status(200).json(out)
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }

  // ── MODO CORREGIR SECCIÓN con un dato que entrega el inspector ────────────
  if (accion === 'corregir') {
    const { seccion = '', texto = '', dato = '', problema = '', contexto = {} } = req.body
    const nombreSec = NOMBRES_SECCION[seccion] || seccion.replace(/_/g, ' ')
    const ctx = Object.entries(contexto).filter(([, v]) => v && String(v).trim()).map(([k, v]) => `- ${k}: ${v}`).join('\n')
    const prompt = `Eres redactor técnico de informes de inspección de WSS (organismo acreditado INN, NCh-ISO 17020). Español técnico, breve y formal.
${ctx ? `Contexto del informe:\n${ctx}\n` : ''}
Sección: "${nombreSec}"
Texto actual:
${texto || '(vacío)'}

Problema detectado por la revisión: ${problema || '—'}
Dato que entrega el inspector para corregirlo: ${dato || '(ninguno)'}

Tarea: reescribe la sección incorporando el dato del inspector y corrigiendo el problema. 2 a 4 oraciones. Usa SOLO la información entregada: no inventes valores, marcas, normas ni resultados.
Devuelve ÚNICAMENTE el texto final de la sección.`
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return res.status(502).json({ error: d?.error?.message || `Error IA (${r.status})` })
      const t = (d.content || []).find(b => b.type === 'text')?.text || ''
      return res.json({ texto: t.trim() })
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }

  // ── MODO ASISTENTE DE TEXTO (resumir / ampliar secciones) ─────────────────
  if (accion === 'resumir' || accion === 'ampliar') {
    const { texto = '', seccion = '', contexto = {} } = req.body
    const nombreSec = NOMBRES_SECCION[seccion] || seccion.replace(/_/g, ' ')
    const ctxLineas = Object.entries(contexto)
      .filter(([, v]) => v && String(v).trim())
      .map(([k, v]) => `- ${k}: ${v}`)
      .join('\n')
    const base = `Eres un redactor tecnico especialista en informes de inspeccion industrial para WSS Testing & Certification Chile. Escribe en espanol tecnico, normativo y profesional. Jamas incluyas explicaciones, etiquetas ni texto fuera del cuerpo del informe.`
    const ctxBloque = ctxLineas ? `\nContexto del informe:\n${ctxLineas}\n` : ''
    const prompt = accion === 'resumir'
      ? `${base}${ctxBloque}\nSeccion: "${nombreSec}"\nTexto actual:\n${texto}\n\nTarea: Resume y compacta el texto. Mantén el lenguaje normativo sin perder informacion clave.\nDevuelve UNICAMENTE el texto resumido.`
      : `${base}${ctxBloque}\nSeccion: "${nombreSec}"\n${texto ? `Texto actual:\n${texto}\n\nTarea: Amplia con mayor detalle tecnico y referencias normativas relevantes.` : `Tarea: Redacta el texto completo para esta seccion con lenguaje tecnico normativo.`}\nDevuelve UNICAMENTE el texto mejorado.`
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }),
      })
      if (!r.ok) return res.status(502).json({ error: `Error IA (${r.status})` })
      const d = await r.json()
      const textoResult = (d.content || []).find(b => b.type === 'text')?.text || ''
      return res.json({ texto: textoResult.trim() })
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }

  // ── MODO GENERACION COMPLETA DE INFORME ───────────────────────────────────
  const {
    tipo_equipo, ot_numero, cliente_nombre, lugar, fecha_inspeccion,
    inspector_nombre, supervisor_nombre, datos_equipo, end_aplicados, mediciones, hallazgos, resultado,
    norma_ejecucion, norma_evaluacion, procedimientos, elementos_izaje, equipos_medicion,
  } = req.body

  // Elementos de izaje con sus datos y control dimensional
  const vacio = v => { const s = String(v ?? '').trim(); return !s || /^s\/?i$/i.test(s) }
  const elementosTexto = (elementos_izaje || []).length > 0
    ? '\nELEMENTOS INSPECCIONADOS (uno por línea):\n' + elementos_izaje.map((el, i) => {
        const id = [el.tipo, el.medida, el.marca, el.modelo].filter(v => !vacio(v)).join(' ')
        const extra = [
          !vacio(el.capacidad) ? `capacidad ${el.capacidad}` : '',
          !vacio(el.sello_wss) ? `sello WSS ${el.sello_wss}` : '',
          !vacio(el.n_serie)   ? `serie ${el.n_serie}` : '',
        ].filter(Boolean).join(', ')
        const d = el.dim
        const dim = d?.med ? ' | dimensional: ' + ['pin', 'cuerpo', 'abertura', 'largo'].map(k => {
            const m = d.med[k]; if (vacio(m)) return null
            const r = d.ref_usada?.[k]
            return `${k === 'pin' ? 'Ø pasador' : k === 'cuerpo' ? 'Ø cuerpo' : k === 'abertura' ? 'abertura' : 'largo interior'} ${m} mm${vacio(r) ? '' : ` (ref ${r})`}`
          }).filter(Boolean).join('; ') + (d.desviacion_max_pct != null ? `; desviación máx ${d.desviacion_max_pct}% (${d.excede ? 'FUERA' : 'dentro'} de ±10%)` : '')
          : ''
        const res = el.resultado === 'CUMPLE' ? 'CUMPLE' : el.resultado === 'NO_CUMPLE' ? `NO CUMPLE${el.observacion ? ` — ${el.observacion}` : ''}` : 'sin evaluar'
        return `  ${i + 1}. ${id}${extra ? ` (${extra})` : ''}${dim} → ${res}`
      }).join('\n')
    : ''
  const equiposTexto = (equipos_medicion || []).length > 0
    ? '\nINSTRUMENTOS UTILIZADOS: ' + equipos_medicion.map(e => [e.codigo_wss, e.equipo_instrumento].filter(Boolean).join(' ')).join('; ')
    : ''

  // Normas: combinar las definidas en la asignación con las de referencia del tipo
  const normasBase = NORMAS_POR_TIPO[tipo_equipo] || ''
  const normas = [
    norma_ejecucion  ? `Norma de ejecución del ensayo: ${norma_ejecucion}` : null,
    norma_evaluacion ? `Criterios de evaluación / aceptación: ${norma_evaluacion}` : null,
    `Normas de referencia del tipo de equipo: ${normasBase}`,
  ].filter(Boolean).join('\n')

  // Formatear mediciones
  const medicionesTexto = (mediciones || []).length > 0
    ? '\nMEDICIONES DE ESPESORES:\n' + mediciones.map(m =>
        `  - ${m.zona}: Nominal ${m.nominal_mm}mm | Medido ${m.medido_mm}mm | Pérdida: ${(((m.nominal_mm - m.medido_mm) / m.nominal_mm) * 100).toFixed(1)}%`
      ).join('\n')
    : ''

  // Formatear hallazgos
  const hallazgosTexto = (hallazgos || []).length > 0
    ? hallazgos.map((h, i) =>
        `  ${i + 1}. [${h.criticidad}] ${h.descripcion}\n     Ubicación: ${h.ubicacion || 'N/E'} | Norma: ${h.norma || 'N/E'}`
      ).join('\n')
    : '  Sin hallazgos significativos detectados.'

  const prompt = `Eres un ingeniero inspector industrial senior de WSS (World Survey Services S.A., Chile), organismo de inspección acreditado por el INN (OI 376 - Ensayos No Destructivos y OI 377 - Equipos de Izaje y Levante), según NCh-ISO 17020:2012, Tipo A, con reconocimiento internacional ILAC-MRA.

Redacta un informe técnico de inspección en español formal y normativo para:

TIPO DE EQUIPO: ${tipo_equipo}
OT: ${ot_numero || 'N/D'}
CLIENTE: ${cliente_nombre || 'N/D'}
LUGAR / INSTALACIÓN: ${lugar || 'N/D'}
FECHA DE INSPECCIÓN: ${fecha_inspeccion || 'N/D'}
INSPECTOR: ${inspector_nombre || 'N/D'}
SUPERVISOR: ${supervisor_nombre || 'N/D'}

CARACTERÍSTICAS DEL EQUIPO:
${Object.entries(datos_equipo || {}).map(([k, v]) => `  - ${k}: ${v}`).join('\n') || '  N/D'}

MÉTODOS END APLICADOS: ${(end_aplicados || []).join(', ') || 'N/D'}
${medicionesTexto}${elementosTexto}${equiposTexto}

HALLAZGOS DETECTADOS:
${hallazgosTexto}

RESULTADO: ${resultado || 'N/D'}

NORMAS Y PROCEDIMIENTOS APLICADOS:
${normas}
${procedimientos ? `\nPROCEDIMIENTOS WSS UTILIZADOS:\n${procedimientos}` : ''}

Genera el informe como JSON con exactamente estas 7 secciones. Cada sección es un párrafo técnico BREVE (2 a 3 oraciones, directo, sin relleno), con terminología normativa apropiada:

{
  "introduccion": "párrafo introductorio con alcance, cliente, equipo inspeccionado y acreditación WSS",
  "descripcion_equipo": "resumen por grupos de los elementos inspeccionados (cantidad, tipo, medida, marca, capacidad, rango de sellos WSS)",
  "end_realizados": "métodos aplicados y su alcance, en pocas palabras",
  "hallazgos": "hallazgos relevantes con su referencia normativa; si no hay, decirlo en una frase",
  "evaluacion": "evaluación técnica del estado general del equipo según las normas aplicables",
  "conclusion": "conclusión con resultado formal de la inspección (CONFORME/NO CONFORME/CONDICIONADO) y justificación técnica",
  "recomendaciones": "recomendaciones técnicas específicas, plazos y acciones correctivas si aplican"
}

REGLAS OBLIGATORIAS:
- Usa SOLO los datos entregados arriba. No inventes marcas, capacidades, medidas, números de serie ni resultados.
- Nunca escribas frases genéricas como "no se detallan características específicas".
- Las medidas de cada elemento ya van en una TABLA del informe: NO las enumeres una por una. Resume en una frase (ej.: "Los 12 elementos se encuentran dentro de la tolerancia dimensional ±10% de ASME B30.26; desviación máxima 3,1%").
- En "descripcion_equipo" resume por grupos (ej.: "4 grilletes lira 1\" Gorila de 8,5 t, sellos WSS 9975 a 9978"), no elemento por elemento.
- Si un dato no fue entregado, simplemente no lo menciones.

Responde ÚNICAMENTE con el JSON, sin texto adicional.`

  try {
    const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
      }),
    })

    const data = await anthropicRes.json()
    if (data.error) throw new Error(data.error.message)

    const texto = data.content?.[0]?.text || ''

    // Extraer JSON de la respuesta
    const jsonMatch = texto.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error('IA no retornó JSON válido')

    const resultado_ia = JSON.parse(jsonMatch[0])

    return res.status(200).json({ ok: true, texto_ia: resultado_ia })
  } catch (err) {
    console.error('[generar-informe-ia]', err)
    return res.status(500).json({ error: err.message })
  }
}
