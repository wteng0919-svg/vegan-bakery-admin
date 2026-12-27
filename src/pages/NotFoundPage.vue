<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Back } from '@element-plus/icons-vue'

const router = useRouter()

function goOrders(): void {
  void router.push({ name: 'orders' })
}
</script>

<template>
  <div class="not-found panel">
    <p class="not-found__code" aria-hidden="true">404</p>
    <h1 class="not-found__title">页面不存在</h1>
    <p class="not-found__desc">
      你访问的地址没有对应的后台页面，可能是链接有误或功能已调整。侧栏只列出当前版本真实可用的功能。
    </p>
    <el-button type="primary" :icon="Back" @click="goOrders">返回订单工作台</el-button>
  </div>
</template>

<style scoped>
.not-found {
  max-width: 560px;
  margin: 36px auto;
  padding: 40px 28px;
  text-align: center;
}

.not-found__code {
  font-size: 52px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.06em;
  color: var(--brand-soft);
}

.not-found__title {
  margin-top: 8px;
  font-size: 21px;
  font-weight: 650;
  color: var(--text);
}

.not-found__desc {
  margin: 10px auto 22px;
  max-width: 420px;
  font-size: 14px;
  line-height: 1.75;
  color: var(--text-soft);
}

@media (max-width: 640px) {
  .not-found {
    margin: 12px auto;
    padding: 30px 18px;
  }
}
</style>
