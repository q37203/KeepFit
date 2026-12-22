import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Exercise, ExerciseTutorial } from '../src/types/models';
import { ALL_EXERCISE_TUTORIALS } from '../data-src/tutorials/index';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

function scanTutorialImages(): Map<string, string> {
  const dir = resolve(ROOT, 'public/data/tutorial-images');
  const found = new Map<string, string>();
  if (!existsSync(dir)) {
    return found;
  }

  const files = readdirSync(dir);
  const fileSet = new Set(files);

  // 先扫描 .jpg，再由 .webp 覆盖，确保 .webp 优先
  for (const file of files) {
    if (file.endsWith('.jpg')) {
      const id = file.slice(0, -4);
      found.set(id, `data/tutorial-images/${file}`);
    }
  }
  for (const file of files) {
    if (file.endsWith('.webp')) {
      const id = file.slice(0, -5);
      if (fileSet.has(file)) {
        found.set(id, `data/tutorial-images/${file}`);
      }
    }
  }

  return found;
}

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

  const imageMap = scanTutorialImages();

  // 按 exercises.json 顺序输出，确保 diff 稳定整洁；存在对应图解时自动写入 image 字段
  const ordered: Record<string, ExerciseTutorial> = {};
  let withImageCount = 0;

  for (const ex of exercises) {
    const base = { ...map[ex.id] };
    const imageRel = imageMap.get(ex.id);
    if (imageRel) {
      base.image = imageRel;
      withImageCount += 1;
    } else {
      delete base.image;
    }
    ordered[ex.id] = base;
  }

  const outPath = resolve(ROOT, 'public/data/exercise-tutorials.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(ordered, null, 2) + '\n', 'utf-8');

  const withCustomKeyword = Object.values(ordered).filter((t) => Boolean(t.videoKeyword)).length;
  console.log('=== KeepFit 动作教程构建完成 ===');
  console.log(
    `输出文件 public/data/exercise-tutorials.json: 共 ${Object.keys(ordered).length}/${exercises.length} 条（100% 精确一一对应，含动作图解: ${withImageCount}/${exercises.length} 条，定制 B 站搜索词: ${withCustomKeyword} 条）`
  );
}

main();
