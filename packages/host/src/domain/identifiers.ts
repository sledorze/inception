/**
 * Branded domain identifier types for workflow facets and step addressing
 * (§2.13, AL.7, Miller attenuation — per-step capability narrowing).
 *
 * Phantom brands — zero runtime cost. Prevent accidental swaps between
 * tool names, brief paths, and step IDs at the type level.
 *
 * Usage pattern (same as ids.ts):
 *   Decode at Schema boundaries via the Schema exports.
 *   Construct programmatically via the maker exports.
 */
import { Brand, Schema } from 'effect'

export const ToolName = Schema.String.pipe(Schema.brand('ToolName'))
export type ToolName = typeof ToolName.Type

export const BriefRef = Schema.String.pipe(Schema.brand('BriefRef'))
export type BriefRef = typeof BriefRef.Type

export const StepId = Schema.String.pipe(Schema.brand('StepId'))
export type StepId = typeof StepId.Type

export const AttenuationRef = Schema.String.pipe(Schema.brand('AttenuationRef'))
export type AttenuationRef = typeof AttenuationRef.Type

export const makeToolName = Brand.nominal<ToolName>()
export const makeBriefRef = Brand.nominal<BriefRef>()
export const makeStepId = Brand.nominal<StepId>()
export const makeAttenuationRef = Brand.nominal<AttenuationRef>()
