export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'core'
  | 'glutes'
  | 'quads'
  | 'hamstrings'
  | 'calves'

export type GoalMode = 'cut' | 'bulk' | 'maintain'

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export type ExerciseKind = 'cardio' | 'strength' | 'sport'

export type Intensity = 'low' | 'mid' | 'high'

export type FoodSource = 'cfct' | 'estimate' | 'official' | 'custom'

export interface Syncable {
  id: string
  updatedAt: number
  deleted?: boolean
}

export type GirthMap = Partial<Record<'waist' | 'chest' | 'arm' | 'thigh' | 'hip', number>>

export interface Profile extends Syncable {
  sex: 'male' | 'female'
  birthYear: number
  heightCm: number
  neatLevel: 1.2 | 1.375 | 1.55
  kcalOverride?: number
  proteinOverride?: number
}

export interface BodyLog extends Syncable {
  date: string
  weightKg?: number
  bodyFatPct?: number
  girth?: GirthMap
  note?: string
}

export interface FoodLog extends Syncable {
  date: string
  meal: MealType
  foodId: string
  foodName: string
  qty: number
  unit: string
  grams: number
  kcal: number
  protein: number
  carb: number
  fat: number
}

export interface StrengthSet {
  reps: number
  weightKg: number
}

export interface ExerciseLog extends Syncable {
  date: string
  exerciseId: string
  exerciseName: string
  kind: ExerciseKind
  durationMin: number
  intensity?: Intensity
  sets?: StrengthSet[]
  primaryMuscles: MuscleGroup[]
  secondaryMuscles: MuscleGroup[]
  kcalGross: number
  kcalNet: number
  note?: string
}

export interface GoalConfig extends Syncable {
  mode: GoalMode
  focus: MuscleGroup[]
  targetBodyFatPct?: number
  targetGirth?: GirthMap
}

export interface Preferences extends Syncable {
  weeklyDays: number
  sessionMin: number
  equipment: string[]
  avoidFoods: string[]
  allergens: string[]
  likedTags: string[]
}

export interface FoodUnit {
  name: string
  grams: number
}

export interface MacroPer100g {
  kcal: number
  protein: number
  carb: number
  fat: number
}

export interface Food {
  id: string
  name: string
  alias: string[]
  py: string
  category: string
  brand?: string
  source: FoodSource
  sourceNote?: string
  per100g: MacroPer100g
  units: FoodUnit[]
  tags: string[]
  allergens: string[]
  updatedAt?: number
  deleted?: boolean
}

export interface Exercise {
  id: string
  name: string
  kind: ExerciseKind
  equipment: string[]
  primary: MuscleGroup[]
  secondary: MuscleGroup[]
  met: Record<Intensity, number>
  compound: boolean
  defaultReps: [number, number]
}

export interface DirtyShard {
  shard: string
  updatedAt: number
}

export interface DailyBudget {
  bmr: number
  baseTdee: number
  exerciseNetKcal: number
  exerciseGrossKcal: number
  targetKcal: number
  proteinG: number
  carbG: number
  fatG: number
  consumedKcal: number
  consumedProteinG: number
  consumedCarbG: number
  consumedFatG: number
  remainingKcal: number
}

export interface Phase extends Syncable {
  order: number
  name?: string
  mode: GoalMode
  focus: MuscleGroup[]
  startDate: string
  weeks: number
  targetBodyFatPct?: number
  targetGirth?: GirthMap
}

export interface PhaseStatus {
  activePhase: Phase | null
  currentWeek: number
  totalWeeks: number
  daysRemaining: number
  isExpired: boolean
  nextPhase: Phase | null
}

export interface WorkoutRecExercise {
  exercise: Exercise
  sets: number
  repsRange: [number, number]
  suggestedWeightKg?: number
  weightHint: string
  reason: string
  estimatedMin: number
  estimatedNetKcal: number
}

export interface WorkoutRecommendation {
  date: string
  isRestDay: boolean
  restReason?: string
  targetMuscles: MuscleGroup[]
  strengthItems: WorkoutRecExercise[]
  cardioItem?: {
    exercise: Exercise
    durationMin: number
    intensity: Intensity
    estimatedNetKcal: number
    reason: string
  }
  totalEstimatedMin: number
  totalEstimatedNetKcal: number
  summaryReasons: string[]
}

export type DietScene = 'cook' | 'takeout'

export interface DietMealItem {
  food: Food
  qty: number
  unit: string
  grams: number
  kcal: number
  protein: number
  carb: number
  fat: number
}

export interface DietMealPlan {
  id: string
  meal: MealType
  scene: DietScene
  title: string
  items: DietMealItem[]
  totalKcal: number
  totalProtein: number
  totalCarb: number
  totalFat: number
  reason: string
}

export interface DietRecommendation {
  date: string
  remainingKcal: number
  remainingProteinG: number
  remainingMeals: MealType[]
  meals: Partial<Record<MealType, DietMealPlan[]>>
}

export interface GitHubSyncConfig {
  owner: string
  repo: string
  branch: string
  token: string
  enabled: boolean
}

export interface SyncState {
  status: 'idle' | 'syncing' | 'success' | 'error'
  lastSyncAt?: number
  lastError?: string
  pendingShards: number
  remoteFoodCount?: number
}

export interface AiConfig {
  enabled: boolean
  baseUrl: string
  apiKey: string
  model: string
}

export interface AiWorkoutExercise {
  name: string
  exerciseId?: string
  sets: number
  repsRange: [number, number]
  weightHint: string
  reason: string
}

export interface AiWorkoutPlan {
  summary: string
  isRestDay: boolean
  restReason?: string
  targetMuscles: MuscleGroup[]
  exercises: AiWorkoutExercise[]
  cardio?: {
    name: string
    durationMin: number
    intensity: Intensity
    reason: string
  }
}

export interface AiWorkoutResponse {
  parsed: AiWorkoutPlan | null
  rawText: string
  model: string
  generatedAt: number
}

export interface AiDietItem {
  name: string
  grams: number
  unit: string
  qty: number
  kcal: number
  protein: number
  carb: number
  fat: number
}

export interface AiDietMeal {
  meal: MealType
  scene: DietScene
  title: string
  items: AiDietItem[]
  totalKcal: number
  totalProtein: number
  totalCarb: number
  totalFat: number
  reason: string
}

export interface AiDietPlan {
  summary: string
  meals: AiDietMeal[]
}

export interface AiDietResponse {
  parsed: AiDietPlan | null
  rawText: string
  model: string
  generatedAt: number
}

export interface FoodImportRow {
  index: number
  rawName: string
  valid: boolean
  errors: string[]
  warnings: string[]
  food?: Food
}

export interface FoodImportPreview {
  format: 'csv' | 'json'
  rows: FoodImportRow[]
  validFoods: Food[]
  errorCount: number
  warningCount: number
}

export interface ExerciseTutorial {
  exerciseId: string
  steps: string[]
  cues: string
  breathing: string
  commonMistakes: string[]
  safetyTips: string
  videoKeyword?: string
  image?: string
}
