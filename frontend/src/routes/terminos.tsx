import { createFileRoute } from '@tanstack/react-router'
import { Card } from '@/components/tremor/Card'

export const Route = createFileRoute('/terminos')({
  component: TerminosPage,
})

function TerminosPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Términos de Uso y Aviso de Precios — ChangoRadar
          </h1>
          <p className="mt-1 text-xs text-slate-500">Última actualización: diciembre 2026</p>
        </div>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            1. Precios online de referencia (aviso importante)
          </h2>
          <p className="text-xs">
            Los precios mostrados en ChangoRadar se relevan automáticamente una vez por día desde las tiendas online públicas de Carrefour, Coto, Dia, Disco, Jumbo y Vea en Argentina. Son estrictamente <strong>precios online de referencia</strong> y pueden variar respecto de una sucursal física puntual, tu localidad/provincia, el stock del momento o las condiciones vigentes de promociones bancarias.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">2. Independencia</h2>
          <p className="text-xs">
            ChangoRadar es un proyecto independiente de código abierto sin afiliación comercial con ninguno de los supermercados mencionados. Las marcas, nombres y fotos pertenecen a sus respectivos titulares y cada producto enlaza a la tienda oficial correspondiente.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">3. Uso gratuito y responsable</h2>
          <p className="text-xs">
            El servicio se ofrece gratuitamente «tal cual es» para ayudar a personas y familias a comparar mejor sus compras cotidianas. El dataset público de precios históricos está disponible en Hugging Face bajo fines informativos y de análisis abierto.
          </p>
        </section>
      </Card>
    </div>
  )
}
