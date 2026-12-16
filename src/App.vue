<script setup lang="ts">
import { onMounted } from 'vue'
import { useAppStore } from '@/stores/app'

const appStore = useAppStore()

onMounted(() => {
  void appStore.init()
})
</script>

<template>
  <div class="kf-app-shell">
    <main class="kf-app-main">
      <router-view />
    </main>

    <van-tabbar route fixed safe-area-inset-bottom class="kf-tabbar">
      <van-tabbar-item replace to="/" icon="fire-o">今日</van-tabbar-item>
      <van-tabbar-item replace to="/records" icon="notes-o">记录</van-tabbar-item>
      <van-tabbar-item replace to="/plan" icon="calendar-o">计划</van-tabbar-item>
      <van-tabbar-item replace to="/stats" icon="chart-trending-o">统计</van-tabbar-item>
      <van-tabbar-item replace to="/me" icon="user-o">我的</van-tabbar-item>
    </van-tabbar>
  </div>
</template>

<style scoped>
.kf-app-shell {
  width: 100%;
  max-width: 480px;
  min-height: 100dvh;
  margin: 0 auto;
  background-color: var(--kf-bg);
  position: relative;
  box-shadow: var(--kf-shell-shadow);
}

.kf-app-main {
  min-height: 100dvh;
  padding-bottom: calc(64px + env(safe-area-inset-bottom));
}

.kf-tabbar {
  max-width: 480px;
  left: 50%;
  transform: translateX(-50%);
  border-top: 1px solid var(--kf-border);
  background-color: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(10px);
}
</style>
