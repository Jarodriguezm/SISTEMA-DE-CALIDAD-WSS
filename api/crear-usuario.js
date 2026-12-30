// ============================================================
// /api/crear-usuario — Alta de usuarios del portal
//
// CORRECCIÓN DE SEGURIDAD
//   La versión anterior no verificaba quién la llamaba: no pedía
//   sesión, aceptaba llamadas desde cualquier sitio (CORS *) y
//   cualquier rol, incluido ADMIN. Como usa la clave de servicio de la
//   base, cualquiera que conociera esta dirección —visible en el código
//   del portal— podía crearse una cuenta de administrador.
//
// AHORA
//   1. Exige el token de sesión del usuario que llama.
//   2. Valida ese token contra Supabase (no se confía en lo que diga el
//      navegador sobre quién es).
//   3. Verifica en la tabla usuarios que sea ADMIN o ADMINISTRADOR y
//      que esté activo.
//   4. Solo acepta roles de una lista conocida.
//   5. Sin CORS abierto: solo el propio portal puede llamarla.
// ============================================================
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = 'https://labxvesmcfbrdtftkwtg.supabase.co'

const ROLES_PERMITIDOS = new Set([
  'ADMIN', 'SUPERVISOR', 'COMERCIAL', 'INSPECTOR', 'FACTURACION',
  'AUDITOR', 'APR', 'SECRETARIA', 'RRHH',
])
const ROLES_QUE_CREAN = new Set(['ADMIN', 'ADMINISTRADOR'])

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return res.status(500).json({ error: 'Servicio no configurado' })

  const supabaseAdmin = createClient(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // ── 1 y 2: ¿quién llama? ───────────────────────────────────
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return res.status(401).json({ error: 'Sesión requerida' })

  const { data: quien, error: errQuien } = await supabaseAdmin.auth.getUser(token)
  if (errQuien || !quien?.user?.email) {
    return res.status(401).json({ error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.' })
  }

  // ── 3: ¿tiene permiso para crear usuarios? ─────────────────
  const { data: perfil } = await supabaseAdmin
    .from('usuarios')
    .select('rol, activo')
    .eq('email', quien.user.email.toLowerCase())
    .maybeSingle()

  const rolLlamante = String(perfil?.rol || '').toUpperCase()
  if (!perfil || perfil.activo === false || !ROLES_QUE_CREAN.has(rolLlamante)) {
    return res.status(403).json({ error: 'Solo administración puede crear usuarios' })
  }

  // ── Restablecer clave (cuenta que ya existe) ───────────────
  // Lo hace administración desde el portal, sin depender del correo.
  if (req.body?.accion === 'restablecer_clave') {
    const em = String(req.body.email || '').trim().toLowerCase()
    const nueva = String(req.body.password || '')
    if (!em) return res.status(400).json({ error: 'Falta el correo' })
    if (nueva.length < 8) return res.status(400).json({ error: 'La clave temporal debe tener al menos 8 caracteres' })
    // Busca la cuenta: primero por el id de la ficha; si no calza, por correo
    const { data: ficha } = await supabaseAdmin.from('usuarios').select('id').eq('email', em).maybeSingle()
    let cuentaId = null
    if (ficha?.id) {
      const { data: porId } = await supabaseAdmin.auth.admin.getUserById(ficha.id)
      if (porId?.user && String(porId.user.email || '').toLowerCase() === em) cuentaId = porId.user.id
    }
    if (!cuentaId) {
      for (let page = 1; page <= 10 && !cuentaId; page++) {
        const { data: lista } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 })
        const u = (lista?.users || []).find(x => String(x.email || '').toLowerCase() === em)
        if (u) cuentaId = u.id
        if (!lista?.users?.length || lista.users.length < 200) break
      }
    }
    if (!cuentaId) return res.status(404).json({ error: 'Esta persona no tiene cuenta de acceso. Usa "Crear acceso".' })
    // De paso, asegura el enlace que usan las reglas de acceso
    await supabaseAdmin.from('usuarios').update({ auth_user_id: cuentaId }).eq('email', em)
    const { error: eUpd } = await supabaseAdmin.auth.admin.updateUserById(cuentaId, { password: nueva, ban_duration: 'none' })
    if (eUpd) return res.status(400).json({ error: eUpd.message })
    return res.status(200).json({ ok: true, restablecida: true })
  }

  // ── 4: validar los datos ───────────────────────────────────
  const { email, password, nombre, apellido, rol, sede, telefono_whatsapp } = req.body || {}

  if (!email || !password || !nombre || !rol) {
    return res.status(400).json({ error: 'Faltan campos: email, contraseña, nombre y rol son requeridos' })
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' })
  }
  const rolNuevo = String(rol).toUpperCase()
  if (!ROLES_PERMITIDOS.has(rolNuevo)) {
    return res.status(400).json({ error: `Rol no válido: ${rol}` })
  }

  const emailNorm = String(email).trim().toLowerCase()
  let userId = null
  try {
    // ¿Ya tiene ficha en el portal? (personas cargadas a mano o importadas
    // que nunca recibieron cuenta de acceso). En ese caso se crea SOLO la
    // cuenta, con el MISMO id de la ficha, y no se toca nada más.
    const { data: fichaExistente } = await supabaseAdmin
      .from('usuarios').select('id, email').eq('email', emailNorm).maybeSingle()

    if (fichaExistente) {
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
        id: fichaExistente.id,          // queda enlazada a su ficha
        email: emailNorm,
        password,
        email_confirm: true,
      })
      if (authError) {
        const yaTiene = /already|registered|exists/i.test(authError.message || '')
        throw new Error(yaTiene
          ? 'Esta persona ya tiene acceso al portal. Si olvidó su clave, usa "Restablecer clave".'
          : authError.message)
      }
      // Las reglas de acceso (es_personal_wss) reconocen al personal por
      // usuarios.auth_user_id: sin esto la persona entra pero no ve nada.
      await supabaseAdmin.from('usuarios').update({ auth_user_id: authData.user.id }).eq('id', fichaExistente.id)
      return res.status(200).json({ ok: true, userId: authData.user.id, acceso_creado: true })
    }

    // Persona nueva: cuenta + ficha
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: emailNorm,
      password,
      email_confirm: true,
    })
    if (authError) throw new Error(authError.message)
    userId = authData.user.id

    // Insertar en tabla usuarios
    const { error: dbError } = await supabaseAdmin
      .from('usuarios')
      .insert({
        id: userId,
        auth_user_id: userId,   // lo usa es_personal_wss() para dar acceso
        email: String(email).trim().toLowerCase(),
        nombre: String(nombre).trim(),
        apellido: String(apellido || '').trim(),
        rol: rolNuevo,
        sede: sede || 'SCL',
        telefono_whatsapp: telefono_whatsapp ? String(telefono_whatsapp).trim() : null,
        activo: true,
      })

    if (dbError) {
      // Revertir: no dejar una cuenta de acceso sin ficha en el portal
      await supabaseAdmin.auth.admin.deleteUser(userId)
      throw new Error(dbError.message)
    }

    return res.status(200).json({ ok: true, userId })
  } catch (e) {
    return res.status(400).json({ error: e.message })
  }
}
