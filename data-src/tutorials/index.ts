import type { ExerciseTutorial } from '../../src/types/models';
import { CHEST_BACK_TUTORIALS } from './chest-back';
import { SHOULDERS_ARMS_TUTORIALS } from './shoulders-arms';
import { CORE_LEGS_TUTORIALS } from './core-legs';
import { CARDIO_SPORT_TUTORIALS } from './cardio-sport';

export const ALL_EXERCISE_TUTORIALS: ExerciseTutorial[] = [
  ...CHEST_BACK_TUTORIALS,
  ...SHOULDERS_ARMS_TUTORIALS,
  ...CORE_LEGS_TUTORIALS,
  ...CARDIO_SPORT_TUTORIALS,
];
