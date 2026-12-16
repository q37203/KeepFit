import Dexie, { type EntityTable } from 'dexie'
import type {
  BodyLog,
  DirtyShard,
  ExerciseLog,
  Food,
  FoodLog,
  GoalConfig,
  Phase,
  Preferences,
  Profile,
} from '@/types/models'

export class KeepFitDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>
  bodyLogs!: EntityTable<BodyLog, 'id'>
  foodLogs!: EntityTable<FoodLog, 'id'>
  exerciseLogs!: EntityTable<ExerciseLog, 'id'>
  goalConfig!: EntityTable<GoalConfig, 'id'>
  preferences!: EntityTable<Preferences, 'id'>
  phases!: EntityTable<Phase, 'id'>
  customFoods!: EntityTable<Food, 'id'>
  importedFoods!: EntityTable<Food, 'id'>
  dirtyShards!: EntityTable<DirtyShard, 'shard'>

  constructor(name = 'keepfit-db') {
    super(name)
    this.version(1).stores({
      profile: 'id, updatedAt',
      bodyLogs: 'id, date, updatedAt',
      foodLogs: 'id, date, meal, foodId, updatedAt',
      exerciseLogs: 'id, date, exerciseId, kind, updatedAt',
      goalConfig: 'id, updatedAt',
      preferences: 'id, updatedAt',
      customFoods: 'id, name, category, py, updatedAt',
      importedFoods: 'id, name, category, py, source',
      dirtyShards: 'shard, updatedAt',
    })

    this.version(2).stores({
      profile: 'id, updatedAt',
      bodyLogs: 'id, date, updatedAt',
      foodLogs: 'id, date, meal, foodId, updatedAt',
      exerciseLogs: 'id, date, exerciseId, kind, updatedAt',
      goalConfig: 'id, updatedAt',
      preferences: 'id, updatedAt',
      phases: 'id, order, startDate, updatedAt',
      customFoods: 'id, name, category, py, updatedAt',
      importedFoods: 'id, name, category, py, source',
      dirtyShards: 'shard, updatedAt',
    })
  }
}

export const db = new KeepFitDB()
