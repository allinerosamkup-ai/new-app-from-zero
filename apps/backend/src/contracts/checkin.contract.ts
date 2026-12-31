import { z } from 'zod';
import { RiskSafetySchema } from './risk-safety.contract';
import { CheckinSignalMetadataSchema, CheckinSourceSchema } from './checkin-draft.contract';

export const CheckinSlotSchema = z.string().regex(/^(morning|midday|evening)(-[a-zA-Z0-9:_-]+)?$/);

const SymptomLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const CheckinCreateSchema = z.object({
  userId: z.string().uuid(),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkinSlot: CheckinSlotSchema.optional(),
  checkinPurpose: z.enum(['window', 'extra']).optional(),
  moodScore: z.number().min(1).max(10),
  energyScore: z.number().min(1).max(10),
  clarityScore: z.number().min(1).max(10).nullable().optional(),
  irritabilityScore: z.number().min(1).max(10).nullable().optional(),
  physicalScore: z.number().min(1).max(10).nullable().optional(),
  socialScore: z.number().min(1).max(10).nullable().optional(),
  sleepScore: z.number().min(1).max(10).nullable().optional(),
  sleepHours: z.number().min(0).max(24).nullable().optional(),
  source: CheckinSourceSchema.optional().default('screen'),
  sourceMessageId: z.string().trim().min(1).max(200).nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(300).nullable().optional(),
  signalMetadata: CheckinSignalMetadataSchema.nullable().optional(),
  note: z.string().trim().max(5_000).optional(),
  // Módulo de Saúde Feminina
  isFlowing: z.boolean().optional(),
  flowDay: z.number().int().min(1).max(7).optional(),
  flowIntensity: z.enum(['leve', 'moderado', 'intenso']).optional(),
  symptomLevels: z.object({
    colica: SymptomLevelSchema.optional(),
    dorCabeca: SymptomLevelSchema.optional(),
  }).optional(),
  factors: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  // Múltipla seleção sem teto prático (ordem da Alinê): ela marca quantas
  // emoções quiser. O teto de 3 fazia o check-in com 5 emoções voltar 400
  // e a tela dizer "não foi possível salvar" (31/12/2026).
  emotions: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  // Diagnostic-aware optional signals.
  // Only persisted when the user has a relevant prior diagnosis (TDAH/bipolar);
  // backend tolerates them on any check-in for forward compatibility.
  medicationTakenToday: z.boolean().nullable().optional(),
  focusScore: z.number().int().min(1).max(10).nullable().optional(),
  hyperfocusOccurred: z.boolean().nullable().optional(),
  mixedEpisodeNote: z.string().trim().max(500).nullable().optional(),
  dayType: z.enum(['up', 'down', 'mixed', 'stable']).nullable().optional(),
});

export type CheckinCreateInput = z.infer<typeof CheckinCreateSchema>;

export const CheckinResponseSchema = z.object({
  analysisStatus: z.enum(['available', 'unavailable']).optional(),
  status: z.literal('persisted').optional(),
  checkinId: z.string().uuid().optional(),
  persistedAt: z.string().datetime().optional(),
  id: z.string().uuid(),
  stateLabel: z.string().nullable().optional(),
  stateLabelType: z.string().nullable().optional(),
  stateSummary: z.string().nullable().optional(),
  aiState: z.unknown().optional(),
  riskSafety: RiskSafetySchema.optional(),
}).catchall(z.unknown());

export type CheckinResponse = z.infer<typeof CheckinResponseSchema>;
