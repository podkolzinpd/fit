// Legacy stored measurements remain supported; InBody OCR was retired on 2026-11-29.
export type InBodySegment = 'rightArm' | 'leftArm' | 'trunk' | 'rightLeg' | 'leftLeg'

export interface InBodySegmentMeasurement {
  segment: InBodySegment
  leanMassKg?: number
  leanPercent?: number
  fatMassKg?: number
  fatPercent?: number
  intracellularWaterL?: number
  extracellularWaterL?: number
  ecwTbwRatio?: number
  phaseAngleDeg?: number
}

export interface InBodyMeasurement {
  schemaVersion: 1
  deviceModel?: string
  measuredAt?: string
  totalBodyWaterL?: number
  intracellularWaterL?: number
  extracellularWaterL?: number
  proteinKg?: number
  mineralsKg?: number
  bodyFatMassKg?: number
  softLeanMassKg?: number
  fatFreeMassKg?: number
  skeletalMuscleMassKg?: number
  bodyCellMassKg?: number
  boneMineralContentKg?: number
  bodyMassIndex?: number
  bodyFatPercent?: number
  ecwTbwRatio?: number
  visceralFatAreaCm2?: number
  visceralFatLevel?: number
  waistHipRatio?: number
  phaseAngleDeg?: number
  basalMetabolicRateKcal?: number
  recommendedCalorieIntakeKcal?: number
  inBodyScore?: number
  targetWeightKg?: number
  weightControlKg?: number
  fatControlKg?: number
  muscleControlKg?: number
  obesityDegreePercent?: number
  skeletalMuscleIndexKgM2?: number
  fatMassIndexKgM2?: number
  fatFreeMassIndexKgM2?: number
  segmental?: InBodySegmentMeasurement[]
}
