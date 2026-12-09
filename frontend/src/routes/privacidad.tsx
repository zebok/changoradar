import { Link, createFileRoute } from '@tanstack/react-router'
import { Card } from '@/components/tremor/Card'

export const Route = createFileRoute('/privacidad')({
  component: PrivacidadPage,
})

function PrivacidadPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Política de Privacidad — ChangoRadar
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Última actualización: diciembre 2026 · Cumplimiento Ley 25.326 de Protección de Datos Personales (República Argentina)
          </p>
        </div>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">1. Qué datos guardamos</h2>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>
              <strong>Sin cuenta (acceso anónimo):</strong> un identificador aleatorio de sesión para sincronizar tu lista, favoritos y hogares compartidos sin pedirte correo ni contraseña.
            </li>
            <li>
              <strong>Si vinculás tu cuenta:</strong> tu email (y nombre/avatar si elegís configurarlo) exclusivamente para autenticar tu sesión y mantener tus listas entre dispositivos.
            </li>
            <li>
              <strong>Datos de uso dentro de la app:</strong> tus listas de compras, favoritos, preferencias de supermercados, exclusiones y pertenencia a Hogares.
            </li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">2. Qué NO hacemos</h2>
          <p className="text-xs">
            No vendemos, alquilamos ni cedemos tus datos a terceros ni a cadenas de supermercados. No rastreamos tu ubicación GPS precisa. Cuando usás funciones de IA, solo se consultan productos y precios, nunca tu email ni datos identificatorios.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">3. Seguridad y aislamiento</h2>
          <p className="text-xs">
            Todas las tablas de usuario y Hogares cuentan con <strong>Row Level Security (RLS)</strong> en PostgreSQL (Supabase): únicamente vos y los miembros explícitamente invitados a un Hogar pueden leer o editar esa lista. Los links de invitación se almacenan hasheados con SHA-256 y vencen automáticamente.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">4. Tus derechos (Ley 25.326)</h2>
          <p className="text-xs">
            Podés acceder, rectificar o eliminar definitivamente tu cuenta y el 100% de tus datos personales en cualquier momento con un botón desde{' '}
            <Link to="/perfil" className="font-semibold text-teal-700 underline dark:text-teal-400">
              Mi Perfil → Borrar mi cuenta
            </Link>
            .
          </p>
        </section>
      </Card>
    </div>
  )
}
