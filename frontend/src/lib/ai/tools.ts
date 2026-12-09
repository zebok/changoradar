import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'

/**
 * Definiciones compartidas de herramientas del Agente ChangoRadar ("Changui").
 * En Fase 3 este mismo contrato se comparte con la Supabase Edge Function (`agent`)
 * y con el servidor MCP remoto.
 */

export const buscarProductosToolDef = toolDefinition({
  name: 'buscar_productos',
  description: 'Busca productos reales en el catálogo de los 6 supermercados argentinos y ordena por mejor precio.',
  inputSchema: z.object({
    query: z.string().min(1).describe('Producto o marca a buscar, ej. "yerba playadito 1kg" o "pañales pampers"'),
    categoria: z.string().optional().describe('Slug de macro-categoría opcional'),
    limit: z.number().int().min(1).max(20).optional(),
  }),
})

export const optimizarListaToolDef = toolDefinition({
  name: 'optimizar_lista',
  description: 'Calcula el costo exacto de una lista de compras en 1 súper, 2 súpers y compra partida óptima.',
  inputSchema: z.object({
    items: z
      .array(
        z.object({
          query: z.string().min(1),
          qty: z.number().min(1).default(1),
        }),
      )
      .min(1),
  }),
})

export const agregarAListaToolDef = toolDefinition({
  name: 'agregar_a_lista',
  description: 'Propone agregar productos a Mi Changuito. Siempre requiere confirmación explícita del usuario.',
  needsApproval: true,
  inputSchema: z.object({
    items: z.array(
      z.object({
        id: z.string().nullable().optional(),
        query: z.string().min(1),
        qty: z.number().min(1).default(1),
        cat: z.string().optional(),
      }),
    ),
  }),
  outputSchema: z.object({
    added: z.number(),
  }),
})

export type AiEngineMode = 'deterministic' | 'local_mlx' | 'cloud_gemini'
