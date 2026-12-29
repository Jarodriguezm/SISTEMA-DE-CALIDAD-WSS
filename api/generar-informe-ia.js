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

  // ── MODO ASISTENTE DE TEXTO (resumir / ampliar secciones) ─────────────────
  const { accion } = req.body || {}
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
