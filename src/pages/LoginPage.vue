<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Calendar, Goods, Lock, Tickets, User } from '@element-plus/icons-vue'
import logoMark from '@/assets/brand/logo-mark.png'
import { getAdminErrorMessage } from '@/services/http'
import { isSessionExpired, readStoredSession } from '@/services/session'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const formRef = ref<FormInstance>()
const formModel = reactive({
  username: '',
  password: '',
})
const loading = ref(false)
const errorMessage = ref('')

const rules: FormRules = {
  username: [{ required: true, message: '请输入管理员用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

const sessionExpiredHint = computed(() => {
  if (route.query.reason === 'expired') return true
  const stored = readStoredSession()
  return Boolean(stored && isSessionExpired(stored))
})

function resolveSafeRedirect(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return null
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/login')) return null
  return value
}

async function handleSubmit(): Promise<void> {
  if (loading.value) return
  const form = formRef.value
  if (!form) return
  let valid = false
  try {
    valid = await form.validate()
  } catch {
    valid = false
  }
  if (!valid) return

  const username = formModel.username.trim()
  const password = formModel.password
  if (!username || !password) return

  loading.value = true
  errorMessage.value = ''
  try {
    const session = await auth.login(username, password)
    formModel.password = ''
    ElMessage.success(`欢迎回来，${session.admin.displayName || session.admin.username}`)
    const redirect = resolveSafeRedirect(route.query.redirect)
    await router.replace(redirect ?? { name: 'orders' })
  } catch (error) {
    // 只展示后端可读 message（如「管理员账号或密码错误」），不输出凭据、令牌或请求细节
    errorMessage.value = getAdminErrorMessage(error, '登录没有成功，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <section class="login-brand" aria-label="素屿·暖焙运营后台">
      <div class="login-brand__inner">
        <div class="login-brand__logo">
          <img :src="logoMark" alt="素屿·暖焙品牌插画" width="322" height="178" />
        </div>
        <p class="login-brand__eyebrow">素屿·暖焙 · 运营后台</p>
        <h1 class="login-brand__headline">把每天的订单、产能与库存，安排得明明白白。</h1>
        <ul class="login-brand__points">
          <li>
            <span class="login-brand__icon" aria-hidden="true">
              <el-icon :size="16"><Tickets /></el-icon>
            </span>
            <span>订单按真实状态逐步流转，每一步都有记录</span>
          </li>
          <li>
            <span class="login-brand__icon" aria-hidden="true">
              <el-icon :size="16"><Goods /></el-icon>
            </span>
            <span>商品与 SKU 价格、限购、上下架集中维护</span>
          </li>
          <li>
            <span class="login-brand__icon" aria-hidden="true">
              <el-icon :size="16"><Calendar /></el-icon>
            </span>
            <span>时段容量、鲜作日产能与常温库存实时核对</span>
          </li>
        </ul>
      </div>
    </section>

    <section class="login-panel">
      <div class="login-card">
        <div class="login-card__mobile-brand">
          <span class="login-card__mark" aria-hidden="true">素</span>
          <span>素屿·暖焙 · 运营后台</span>
        </div>

        <h2 class="login-card__title">管理员登录</h2>
        <p class="login-card__subtitle">使用门店管理员账号登录，仅限店主与店员使用。</p>

        <el-alert
          v-if="sessionExpiredHint && !errorMessage"
          class="login-card__alert"
          type="warning"
          :closable="false"
          show-icon
          title="登录状态已失效或已过期，请重新登录。"
        />

        <el-alert
          v-if="errorMessage"
          class="login-card__alert"
          type="error"
          :closable="!loading"
          show-icon
          :title="errorMessage"
          @close="errorMessage = ''"
        />

        <el-form
          ref="formRef"
          :model="formModel"
          :rules="rules"
          label-position="top"
          size="large"
          :disabled="loading"
          class="login-form"
          @submit.prevent="handleSubmit"
        >
          <el-form-item label="用户名" prop="username">
            <el-input
              v-model="formModel.username"
              name="username"
              autocomplete="username"
              placeholder="请输入管理员用户名"
              maxlength="64"
              :prefix-icon="User"
              autofocus
              aria-label="管理员用户名"
            />
          </el-form-item>

          <el-form-item label="密码" prop="password">
            <el-input
              v-model="formModel.password"
              name="password"
              type="password"
              autocomplete="current-password"
              placeholder="请输入密码"
              maxlength="128"
              show-password
              :prefix-icon="Lock"
              aria-label="管理员密码"
            />
          </el-form-item>

          <el-button
            class="login-submit"
            type="primary"
            size="large"
            native-type="submit"
            :loading="loading"
            :disabled="loading"
          >
            {{ loading ? '正在登录…' : '登录后台' }}
          </el-button>
        </el-form>

        <p class="login-card__note">
          管理员凭据由后端初始化配置提供，请联系项目管理员获取。登录状态仅保留在当前标签页，关闭标签页后自动清除。
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(380px, 0.92fr) minmax(420px, 1.08fr);
  background: var(--bg);
}

.login-brand {
  position: relative;
  display: flex;
  align-items: center;
  padding: 48px 52px;
  color: #f7ebdd;
  background:
    radial-gradient(circle at 16% 14%, rgba(222, 153, 84, 0.22), transparent 42%),
    radial-gradient(circle at 88% 86%, rgba(125, 127, 78, 0.24), transparent 46%),
    linear-gradient(158deg, #3c2a1d 0%, #2b1c12 100%);
  overflow: hidden;
}

.login-brand::after {
  content: '';
  position: absolute;
  inset: 22px;
  border: 1px solid rgba(240, 219, 192, 0.14);
  border-radius: 18px;
  pointer-events: none;
}

.login-brand__inner {
  position: relative;
  z-index: 1;
  max-width: 460px;
}

.login-brand__logo {
  width: min(300px, 82%);
  padding: 10px 14px;
  border-radius: 16px;
  background: #fdf2e3;
  box-shadow: 0 20px 44px -24px rgba(0, 0, 0, 0.6);
}

.login-brand__logo img {
  width: 100%;
  height: auto;
}

.login-brand__eyebrow {
  margin-top: 28px;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.18em;
  color: #e3bd91;
}

.login-brand__headline {
  margin-top: 10px;
  font-size: clamp(24px, 2.5vw, 32px);
  font-weight: 650;
  line-height: 1.42;
  letter-spacing: 0.01em;
  color: #fff7ec;
  text-wrap: balance;
}

.login-brand__points {
  margin-top: 28px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.login-brand__points li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 14px;
  line-height: 1.6;
  color: #e7d6c3;
}

.login-brand__icon {
  width: 28px;
  height: 28px;
  flex: none;
  display: grid;
  place-items: center;
  margin-top: -1px;
  border-radius: 8px;
  background: rgba(240, 217, 189, 0.13);
  color: #edc492;
}

.login-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 36px 24px;
}

.login-card {
  width: min(100%, 410px);
  padding: 34px 32px 28px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: var(--shadow-md);
}

.login-card__mobile-brand {
  display: none;
  align-items: center;
  gap: 8px;
  margin-bottom: 18px;
  font-size: 14px;
  font-weight: 600;
  color: var(--brand-deep);
}

.login-card__mark {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: linear-gradient(150deg, #f7e3c9 0%, #e7be90 100%);
  color: var(--brand-deep);
  font-size: 15px;
  font-weight: 700;
}

.login-card__title {
  font-size: 22px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.35;
}

.login-card__subtitle {
  margin-top: 6px;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.login-card__alert {
  margin-top: 16px;
}

.login-form {
  margin-top: 20px;
}

.login-form :deep(.el-form-item) {
  margin-bottom: 20px;
}

.login-form :deep(.el-form-item__label) {
  font-size: 13.5px;
  padding-bottom: 6px;
}

.login-submit {
  width: 100%;
  margin-top: 4px;
  font-weight: 600;
}

.login-card__note {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--line-soft);
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-soft);
}

@media (max-width: 900px) {
  .login-page {
    grid-template-columns: 1fr;
    align-content: center;
  }
  .login-brand {
    display: none;
  }
  .login-panel {
    padding: 24px 16px;
  }
  .login-card {
    padding: 26px 20px 22px;
  }
  .login-card__mobile-brand {
    display: flex;
  }
}

@media (max-width: 380px) {
  .login-panel {
    padding: 16px 10px;
  }
  .login-card {
    padding: 22px 16px 18px;
  }
}
</style>
