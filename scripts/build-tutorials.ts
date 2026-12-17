import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Exercise, ExerciseTutorial } from '../src/types/models';
import { ALL_EXERCISE_TUTORIALS } from '../data-src/tutorials/index';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

function main() {
  const exercisesPath = resolve(ROOT, 'public/data/exercises.json');
  const exercises: Exercise[] = JSON.parse(readFileSync(exercisesPath, 'utf-8'));
  const exerciseIdSet = new Set(exercises.map((e) => e.id));

  const map: Record<string, ExerciseTutorial> = {};
  const duplicates: string[] = [];
  const orphans: string[] = [];

  for (const item of ALL_EXERCISE_TUTORIALS) {
    if (map[item.exerciseId]) {
      duplicates.push(item.exerciseId);
    }
    if (!exerciseIdSet.has(item.exerciseId)) {
      orphans.push(item.exerciseId);
    }
    map[item.exerciseId] = item;
  }

  const missing: string[] = [];
  for (const ex of exercises) {
    if (!map[ex.id]) {
      missing.push(ex.id);
    }
  }

  if (duplicates.length > 0 || orphans.length > 0 || missing.length > 0) {
    console.error('[FAIL] 动作教程构建校验失败：');
    if (duplicates.length > 0) {
      console.error(`  - 重复 exerciseId (${duplicates.length}): ${duplicates.join(', ')}`);
    }
    if (orphans.length > 0) {
      console.error(`  - 孤儿 exerciseId (${orphans.length}): ${orphans.join(', ')}`);
    }
    if (missing.length > 0) {
      console.error(`  - 遗漏 exerciseId (${missing.length}): ${missing.join(', ')}`);
    }
    process.exit(1);
  }

  // 按 exercises.json 顺序输出，确保 diff 稳定整洁
  const ordered: Record<string, ExerciseTutorial> = {};
  for (const ex of exercises) {
    ordered[ex.id] = map[ex.id];
  }

  const outPath = resolve(ROOT, 'public/data/exercise-tutorials.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(ordered, null, 2) + '\n', 'utf-8');

  const withCustomKeyword = Object.values(ordered).filter((t) => Boolean(t.videoKeyword)).length;
  console.log('=== KeepFit 动作教程构建完成 ===');
  console.log(
    `输出文件 public/data/exercise-tutorials.json: 共 ${Object.keys(ordered).length}/${exercises.length} 条（100% 精确一一对应，其中 ${withCustomKeyword} 条带定制 B 站搜索词）`
  );
}

main();
