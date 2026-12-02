<script setup>
import { useRouter } from "vue-router";

const router = useRouter();

function goHome() {
  router.push({ name: "transfer" });
}

function goLogin() {
  router.push({ name: "login" });
}
</script>

<template>
  <main class="not-found-page">
    <section class="not-found-card" aria-labelledby="not-found-title">
      <p class="not-found-code">404</p>
      <p class="eyebrow">Whaleland</p>
      <h1 id="not-found-title">页面不存在</h1>
      <p class="not-found-message">你访问的地址没有对应页面，请检查链接是否正确。</p>
      <div class="not-found-actions">
        <el-button type="primary" @click="goHome">返回首页</el-button>
        <el-button @click="goLogin">登录</el-button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.not-found-page {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  padding: 24px;
  background: #f5f7f4;
}

.not-found-card {
  width: min(100%, 560px);
  padding: clamp(32px, 7vw, 72px);
  border: 1px solid #e3e9e4;
  border-radius: 24px;
  background: #fff;
  box-shadow: 0 18px 50px rgba(37, 52, 58, 0.08);
  text-align: center;
}

.not-found-code {
  margin: 0 0 8px;
  color: #155e56;
  font-size: clamp(72px, 18vw, 132px);
  font-weight: 800;
  letter-spacing: -0.08em;
  line-height: 0.9;
}

.eyebrow {
  margin: 22px 0 10px;
  color: #278477;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

h1 {
  margin: 0 0 12px;
  color: #18343a;
  font-size: clamp(28px, 5vw, 42px);
}

.not-found-message {
  margin: 0 auto 28px;
  color: #71817e;
  line-height: 1.7;
}

.not-found-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
}

@media (max-width: 480px) {
  .not-found-actions {
    flex-direction: column;
  }

  .not-found-actions .el-button {
    width: 100%;
    margin-left: 0;
  }
}
</style>
