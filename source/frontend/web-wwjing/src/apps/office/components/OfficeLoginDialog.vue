<script setup>
import { reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { createSession, login, register } from '../api/identity.js'

defineProps({ modelValue: Boolean })
const emit = defineEmits(['update:modelValue', 'logged-in'])
const loading = ref(false)
const isRegister = ref(false)
const form = reactive({ username: '', password: '' })

async function submit() {
  if (loading.value) return
  loading.value = true
  try {
    const username = form.username.trim()
    const password = form.password

    if (isRegister.value) {
      const registerResponse = await register(username, password)
      const registerResult = await registerResponse.json().catch(() => ({}))
      if (!registerResponse.ok || registerResult.code !== 0) {
        throw new Error(registerResult.msg || '注册失败')
      }
    }

    const authResponse = await login(username, password)
    const auth = await authResponse.json().catch(() => ({}))
    if (!authResponse.ok || auth.code !== 0) throw new Error(auth.msg || '用户名或密码错误')
    const data = auth.data || auth
    if (!data.accessToken || !data.user?.id) throw new Error(auth.msg || 'Auth 登录响应无效')
    const sessionResponse = await createSession(data.accessToken, {})
    const sessionResult = await sessionResponse.json().catch(() => ({}))
    if (!sessionResponse.ok || sessionResult.code === 1) {
      throw new Error(sessionResult.msg || 'Office 会话创建失败')
    }
    const session = sessionResult.data || sessionResult
    if (!session.user?.id || !session.token) throw new Error(sessionResult.msg || 'Office 会话响应无效')
    localStorage.setItem('wwjing_token', data.accessToken)
    localStorage.setItem('wwjing_user', JSON.stringify(data.user))
    form.password = ''
    emit('update:modelValue', false)
    emit('logged-in', {
      user: data.user,
      accessToken: data.accessToken,
      sessionToken: session.token
    })
    ElMessage.success(isRegister.value ? '注册并登录成功' : '登录成功')
  } catch (error) {
    ElMessage.error(error.message || '登录失败，请检查网络后重试')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="modelValue" :title="isRegister ? '注册 Office' : '登录 Office'" width="min(92vw, 380px)" @update:model-value="emit('update:modelValue', $event)">
    <el-form label-position="top" @submit.prevent="submit">
      <el-form-item label="用户名"><el-input v-model="form.username" :disabled="loading" /></el-form-item>
      <el-form-item label="密码"><el-input v-model="form.password" type="password" show-password :disabled="loading" @keyup.enter="submit" /></el-form-item>
      <div class="office-login-actions"><el-button @click="emit('update:modelValue', false)">取消</el-button><el-button type="primary" :loading="loading" @click="submit">{{ isRegister ? '注册并登录' : '登录' }}</el-button></div>
      <el-button text :disabled="loading" @click="isRegister = !isRegister">
        {{ isRegister ? '已有账号？返回登录' : '没有账号？注册' }}
      </el-button>
    </el-form>
  </el-dialog>
</template>
