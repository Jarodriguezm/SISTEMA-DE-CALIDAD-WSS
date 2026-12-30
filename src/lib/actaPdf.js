// ============================================================
// actaPdf.js — PDF del Acta de Terreno REG-DII-001 y guardado en Drive
//
// generarPdfActa(acta, ot)        → Blob PDF (A4)
// nombreArchivoActa(acta, ot)     → "REG-DII-001_Acta_D-4153_OT122631762.pdf"
// guardarArchivoActa(blob, nombre, ot, usuario)
//     → sube a la carpeta Drive de la etapa 08 (Acta) de la OT; si la OT
//       no tiene carpeta Drive, lo deja en Storage. Registra el archivo en
//       documentos_ot. Devuelve { url, enDrive }.
// ============================================================
import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'
import { supabase } from './supabase'

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fechaCL = f => f ? String(f).slice(0, 10).split('-').reverse().join('-') : '—'
const hhmm = h => h ? String(h).slice(0, 5) : '—'
import { LOGO_WSS_DATAURI, LOGO_WSS_PROP } from './logoWss'
// Logo embebido (limpio, sin el cuadriculado de fondo del archivo original y
// sin depender de que el navegador lo descargue antes de dibujar el PDF).
const LOGO_WSS = LOGO_WSS_DATAURI
// Control documental REG-DII-001. Fecha FIJA de la revisión vigente:
// solo se cambia cuando se emite una nueva revisión del registro.
export const REVISION_ACTA = { numero: '05', fecha: '28.12.2026' }
const ENSAYOS_PDF =['VT', 'CD', 'PT', 'MT', 'UT', 'T', 'CG', 'CTK', 'CS', 'CV', 'PN', 'UTT', 'PH', 'Otros']

export function codigoActa(acta) {
  return acta.codigo_acta || `D-${acta.numero_acta}`
}

export function nombreArchivoActa(acta, ot, ext = 'pdf') {
  const limpio = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-]/g, '')
  const sufijo = (acta.modo === 'manual' ? '_manual' : '') + (acta.estado === 'Anulada' ? '_ANULADA' : '')
  return `REG-DII-001_Acta_${limpio(codigoActa(acta))}_${limpio(ot?.ot_numero || acta.ot_numero)}${sufijo}.${ext}`
}

// ── HTML del acta (formato REG-DII-001) ──────────────────────────────────────
export function htmlActa(a, ot) {
  const celda = (lbl, val, span = 1) => `
    <td colspan="${span}" style="border:1px solid #9CA3AF;padding:5px 7px;vertical-align:top">
      <div style="font-size:8.5px;font-weight:700;color:#475569;text-transform:uppercase">${esc(lbl)}</div>
      <div style="font-size:11px;color:#111;margin-top:2px;white-space:pre-wrap">${esc(val) || '&nbsp;'}</div>
    </td>`
  const titulo = t => `<tr><td colspan="4" style="background:#1A3A5C;color:#fff;font-weight:700;font-size:10px;letter-spacing:.6px;padding:5px 8px;text-transform:uppercase">${esc(t)}</td></tr>`
  const ensayos = Array.isArray(a.ensayos) ? a.ensayos : []
  const listaEns = [...ENSAYOS_PDF, ...ensayos.filter(e => !ENSAYOS_PDF.includes(e))]
  const equipos = Array.isArray(a.equipos) ? a.equipos.filter(e => e && (e.nombre || e.codigo)) : []
  // La firma va como fondo "contain": se ajusta al recuadro sin deformarse
  // ni recortarse (una <img> sin medidas fijas salía cortada en el PDF).
  const firma = (lbl, img, nombre, lineas, cuando) => `
    <td colspan="2" style="border:1px solid #9CA3AF;padding:8px;vertical-align:top;width:50%">
      <div style="font-size:8.5px;font-weight:700;color:#475569;text-transform:uppercase">${esc(lbl)}</div>
      ${img
        ? `<div style="height:80px;margin:4px 0;background:url('${img}') center / contain no-repeat"></div>`
        : '<div style="height:80px;margin:4px 0;display:flex;align-items:center;justify-content:center;color:#9CA3AF;font-size:10px">Sin firma</div>'}
      <div style="border-top:1px solid #111;padding-top:3px;font-size:10.5px;font-weight:700;text-align:center">${esc(nombre) || '&nbsp;'}</div>
      ${lineas.filter(Boolean).map(l => `<div style="font-size:9.5px;text-align:center;color:#475569">${esc(l)}</div>`).join('')}
      ${cuando ? `<div style="font-size:8.5px;text-align:center;color:#6B7280;margin-top:2px">Firmado el ${esc(new Date(cuando).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</div>` : ''}
    </td>`

  const anulada = a.estado === 'Anulada' ? `
  <div style="border:2px solid #B91C1C;background:#FEF2F2;color:#991B1B;padding:8px 10px;margin-bottom:8px;font-size:10.5px;line-height:1.5">
    <div style="font-size:15px;font-weight:900;letter-spacing:1px">ACTA ANULADA — SIN VALIDEZ</div>
    Motivo: ${esc(a.motivo_anulacion)}<br/>
    Anulada por ${esc(a.anulada_por)}${a.anulada_en ? ` el ${new Date(a.anulada_en).toLocaleString('es-CL')}` : ''}${a.reemplazada_por ? ` · Reemplazada por el acta <b>${esc(a.reemplazada_por)}</b>` : ''}
  </div>
  <div style="position:absolute;left:0;right:0;top:330px;text-align:center;font-size:120px;font-weight:900;color:rgba(185,28,28,.14);transform:rotate(-28deg);pointer-events:none;z-index:5">ANULADA</div>` : ''
  return `${anulada}
  <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
    <tr>
      <td style="border:1px solid #9CA3AF;padding:6px 8px;width:24%;text-align:center;vertical-align:middle">
        <img src="${LOGO_WSS}" alt="WSS" width="160" height="${Math.round(160 / LOGO_WSS_PROP)}"
          style="width:160px;height:${Math.round(160 / LOGO_WSS_PROP)}px;max-width:none;max-height:none;object-fit:contain;display:block;margin:0 auto" />
      </td>
      <td style="border:1px solid #9CA3AF;padding:8px 10px;vertical-align:middle">
        <div style="font-size:17px;font-weight:900;color:#1A3A5C">ACTA DE TERRENO</div>
        <div style="font-size:10px;color:#475569">World Survey Services S.A. · División Inspección Industrial</div>
      </td>
      <td style="border:1px solid #9CA3AF;padding:6px 10px;font-size:10px;line-height:1.6;text-align:right;width:24%;vertical-align:middle">
        <b>REG-DII-001</b><br/>Revisión: ${REVISION_ACTA.numero} · ${REVISION_ACTA.fecha}<br/>
        <span style="font-size:14px;font-weight:900;color:#B91C1C">N° ${esc(codigoActa(a))}</span>
      </td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;table-layout:fixed">
    ${titulo('Solicitante / Cliente')}
    <tr>${celda('Solicitante', a.solicitante, 2)}${celda('Orden de trabajo', a.ot_numero || ot?.ot_numero, 2)}</tr>
    <tr>${celda('Atención', a.atencion, 2)}${celda('Fecha(s) de inspección',
        a.fecha_inspeccion_fin && a.fecha_inspeccion_fin !== a.fecha_inspeccion
          ? `${fechaCL(a.fecha_inspeccion)} al ${fechaCL(a.fecha_inspeccion_fin)}` : fechaCL(a.fecha_inspeccion), 2)}</tr>
    <tr>${celda('Dirección', a.direccion, 4)}</tr>

    ${titulo('Datos técnicos del trabajo')}
    <tr>${celda('Proyecto', a.proyecto, 2)}${celda('Procedimiento(s) WSS', a.procedimientos_wss, 2)}</tr>
    <tr>${celda('Norma de evaluación', a.norma_evaluacion, 2)}${celda('Norma de ejecución', a.norma_ejecucion, 2)}</tr>
    <tr>${celda('Material', a.material)}${celda('Tipo junta', a.tipo_junta)}${celda('Espesor', a.espesor_material)}${celda('Proceso soldadura', a.proceso_soldadura)}</tr>
    <tr>${celda('N° requerimiento calidad', a.n_req_calidad, 4)}</tr>

    ${titulo('Inspector(es)')}
    <tr>${celda('Nombre(s) inspector(es)', a.inspectores_nombres, 4)}</tr>
    <tr>${celda('Nivel SNT-TC-1A', a.nivel_snt_tc1a)}${celda('Cond. superficial', a.condicion_superficial)}${celda('Iluminación', a.iluminacion)}${celda('T° material', a.temp_material)}</tr>

    ${titulo('Ensayos')}
    <tr><td colspan="4" style="border:1px solid #9CA3AF;padding:7px 8px;font-size:10.5px">
      ${listaEns.map(e => {
        // Casilla dibujada con CSS: los símbolos ☐/☒ no existen en todas las fuentes
        const on = ensayos.includes(e)
        const caja = `<span style="display:inline-block;width:10px;height:10px;border:1.3px solid #1A3A5C;vertical-align:-1px;margin-right:4px;text-align:center;line-height:9px;font-size:9px;font-weight:900;color:#fff;background:${on ? '#1A3A5C' : '#fff'}">${on ? 'X' : ''}</span>`
        return `<span style="display:inline-block;margin:2px 12px 2px 0">${caja}${esc(e)}</span>`
      }).join('')}
    </td></tr>

    ${titulo('Alcances y resultados')}
    <tr><td data-lineas="1" colspan="4" style="border:1px solid #9CA3AF;padding:8px;font-size:11px;line-height:1.55;white-space:pre-wrap;min-height:120px">${esc(a.alcances_resultados) || '&nbsp;'}</td></tr>

    ${titulo('Equipos e instrumentos utilizados')}
    ${equipos.length
      ? equipos.map(e => `<tr>${celda('Equipo / instrumento', e.nombre, 3)}${celda('Código', e.codigo)}</tr>`).join('')
      : `<tr>${celda('Equipo / instrumento', '—', 3)}${celda('Código', '—')}</tr>`}

    ${titulo('Horarios')}
    <tr>${celda('Terreno inicio', hhmm(a.horario_terreno_inicio))}${celda('Terreno término', hhmm(a.horario_terreno_fin))}${celda('Viaje inicio', hhmm(a.horario_viaje_inicio))}${celda('Viaje término', hhmm(a.horario_viaje_fin))}</tr>

    ${titulo('Firmas')}
    <tr>
      ${firma('Cliente', a.firma_cliente_b64, a.nombre_cliente,
          [a.cargo_cliente, a.rut_cliente ? `RUT ${a.rut_cliente}` : ''], a.firma_cliente_en)}
      ${firma('Inspector WSS', a.firma_inspector_b64, a.nombre_inspector_firma,
          [`Inspector${a.nivel_snt_tc1a ? ` Nivel ${a.nivel_snt_tc1a} SNT-TC-1A` : ''}`, a.sede_wss ? `Sede ${a.sede_wss}` : ''], a.firma_inspector_en)}
    </tr>
  </table>
  <div style="font-size:8.5px;color:#6B7280;margin-top:6px;display:flex;justify-content:space-between">
    <span>Documento generado por el Sistema de Calidad WSS${a.created_by ? ` · Emitido por ${esc(a.created_by)}` : ''}</span>
    <span>${a.created_at ? new Date(a.created_at).toLocaleString('es-CL') : new Date().toLocaleString('es-CL')}</span>
  </div>`
}

// ── HTML → PDF A4 (cortando por páginas con margen) ──────────────────────────
export async function generarPdfActa(acta, ot) {
  const ANCHO = 794
  const cont = document.createElement('div')
  Object.assign(cont.style, {
    position: 'fixed', left: '-10000px', top: '0', width: ANCHO + 'px', background: '#fff',
    fontFamily: 'Arial, Helvetica, sans-serif', color: '#111', padding: '0', boxSizing: 'border-box',
  })
  cont.innerHTML = htmlActa(acta, ot)
  document.body.appendChild(cont)
  try {
    // esperar a que carguen las imágenes de las firmas
    await Promise.all([...cont.querySelectorAll('img')].map(img =>
      img.complete ? null : new Promise(r => { img.onload = img.onerror = r })))
    await new Promise(r => setTimeout(r, 150))

    // Bordes de cada fila: el salto de página se hace entre filas, no en medio
    // de una línea de texto. Las líneas de "Alcances" se marcan aparte para
    // poder cortar ese bloque (que puede ser largo) entre renglones.
    const ESCALA = 2
    const base = cont.getBoundingClientRect().top
    const cortes = new Set()
    cont.querySelectorAll('tr').forEach(tr => cortes.add(Math.round((tr.getBoundingClientRect().bottom - base) * ESCALA)))
    cont.querySelectorAll('[data-lineas]').forEach(td => {
      const rango = document.createRange(); rango.selectNodeContents(td)
      ;[...rango.getClientRects()].forEach(r => cortes.add(Math.round((r.bottom - base) * ESCALA) + 1))
    })
    const listaCortes = [...cortes].sort((a, b) => a - b)

    const canvas = await html2canvas(cont, { scale: ESCALA, backgroundColor: '#ffffff', logging: false, width: ANCHO, windowWidth: ANCHO })

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const M = 10, anchoMM = 210 - 2 * M, altoMM = 297 - 2 * M
    const pxPorMM = canvas.width / anchoMM
    const altoPagPx = Math.floor(altoMM * pxPorMM)

    for (let y = 0, pag = 0; y < canvas.height; pag++) {
      let h = Math.min(altoPagPx, canvas.height - y)
      if (y + h < canvas.height) {
        // último borde de fila/renglón que cabe en la página (si no hay, corte duro)
        const fin = listaCortes.filter(c => c > y + altoPagPx * 0.5 && c <= y + altoPagPx).pop()
        if (fin) h = fin - y
      }
      const trozo = document.createElement('canvas')
      trozo.width = canvas.width; trozo.height = h
      const ctx = trozo.getContext('2d')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, trozo.width, h)
      ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
      if (pag > 0) pdf.addPage()
      pdf.addImage(trozo.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, anchoMM, h / pxPorMM)
      pdf.setFontSize(7); pdf.setTextColor(120)
      pdf.text(`${codigoActa(acta)} · OT ${acta.ot_numero || ot?.ot_numero || ''}`, M, 297 - 4)
      y += h
    }
    const total = pdf.getNumberOfPages()
    for (let i = 1; i <= total; i++) { pdf.setPage(i); pdf.setFontSize(7); pdf.text(`Página ${i} de ${total}`, 210 - M, 297 - 4, { align: 'right' }) }

    return pdf.output('blob')
  } finally {
    document.body.removeChild(cont)
  }
}

// ── Carpeta Drive de la etapa 08 (Acta) ──────────────────────────────────────
function carpetaActa(ot) {
  let c = {}
  try { c = typeof ot?.carpetas_drive === 'string' ? JSON.parse(ot.carpetas_drive) : (ot?.carpetas_drive || {}) } catch { c = {} }
  const url = c['08']?.url || c['08'] || ''
  return String(url).match(/folders\/([a-zA-Z0-9_-]+)/)?.[1] || null
}

async function aBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(bin)
}

export async function guardarArchivoActa(blob, nombre, ot, usuario) {
  const tipoMime = blob.type || 'application/pdf'
  const folderId = carpetaActa(ot)
  let url = null, fileId = null, enDrive = false

  if (folderId) {
    let cuerpo, temporal = null
    if (blob.size > 3 * 1024 * 1024) {
      temporal = `temp/${ot.ot_numero}/${Date.now()}_${nombre}`
      const { error } = await supabase.storage.from('documentos-ot').upload(temporal, blob, { upsert: true, contentType: tipoMime })
      if (error) throw new Error(`No se pudo preparar el archivo: ${error.message}`)
      const { data: pub } = supabase.storage.from('documentos-ot').getPublicUrl(temporal)
      cuerpo = { folder_id: folderId, file_name: nombre, source_url: pub.publicUrl, mime_type: tipoMime }
    } else {
      cuerpo = { folder_id: folderId, file_name: nombre, file_content_base64: await aBase64(blob), mime_type: tipoMime }
    }
    const resp = await fetch('/api/drive/subir-archivo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
    })
    let data = {}
    try { data = await resp.json() } catch { /* respuesta no JSON */ }
    if (temporal) await supabase.storage.from('documentos-ot').remove([temporal])
    if (!resp.ok || !data.ok) throw new Error(data.error || `Drive respondió ${resp.status}`)
    url = data.file_url; fileId = data.file_id; enDrive = true
  } else {
    // OT sin carpeta Drive: queda en Storage para no perderlo
    const ruta = `actas/${ot.ot_numero}/${nombre}`
    const { error } = await supabase.storage.from('documentos-ot').upload(ruta, blob, { upsert: true, contentType: tipoMime })
    if (error) throw new Error(error.message)
    url = supabase.storage.from('documentos-ot').getPublicUrl(ruta).data?.publicUrl || null
  }

  const { error: eDoc } = await supabase.from('documentos_ot').insert({
    ot_numero:      ot.ot_numero,
    tipo:           'acta',
    nombre_archivo: nombre,
    drive_url:      url,
    drive_file_id:  fileId,
    subido_por:     ((usuario?.nombre || '') + ' ' + (usuario?.apellido || '')).trim() || usuario?.email || 'Portal',
  })
  if (eDoc) console.warn('[acta] No se registró en documentos_ot:', eDoc.message)

  return { url, enDrive }
}
