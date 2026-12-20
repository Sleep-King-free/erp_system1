<script setup lang="ts">
import {ref} from 'vue'
import {useRouter} from 'vue-router'
import {User,Lock,Right} from '@element-plus/icons-vue'
import {useSession,message} from './api'
const session=useSession(),router=useRouter()
const username=ref(''),password=ref(''),busy=ref(false)
async function submit(){
  if(busy.value || !username.value.trim() || !password.value) return
  busy.value=true
  try{await session.login(username.value.trim(),password.value);await router.replace('/')}
  catch(e){session.notice=message(e)}
  finally{password.value='';busy.value=false}
}
</script>
<template>
<main class="login">
<section class="art">
  <div class="brand"><b class="symbol">◒</b>智企盈辉</div>
  <svg viewBox="0 0 640 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="beam" x2="0" y2="1"><stop stop-color="#ffeeb2" stop-opacity=".62"/><stop offset="1" stop-color="#95e6c9" stop-opacity="0"/></linearGradient>
      <linearGradient id="shade"><stop stop-color="#143e39"/><stop offset=".58" stop-color="#4d9f88"/><stop offset="1" stop-color="#143833"/></linearGradient>
    </defs>
    <g fill="none" stroke="#87d3b7" opacity=".23"><circle cx="383" cy="297" r="195"/><circle cx="383" cy="297" r="242"/><path d="M0 297H640M383 0V700"/></g>
    <path d="M383 0V154" stroke="#efd198" stroke-width="3"/>
    <path d="M251 291L80 608H660L515 291Z" fill="url(#beam)"/>
    <rect x="359" y="149" width="48" height="42" rx="9" fill="#c6a96e"/>
    <path d="M247 291C249 134 517 134 519 291Z" fill="url(#shade)" stroke="#9ad3b4"/>
    <ellipse cx="383" cy="291" rx="136" ry="19" fill="#fff0bd"/>
    <ellipse cx="383" cy="291" rx="70" ry="14" fill="#fffbea"/>
    <path d="M0 439Q210 339 397 435T680 366" fill="none" stroke="#bce4c4" opacity=".45"/>
  </svg>
  <div class="tagline"><small>ZHIQI · CRM</small><h1>客户管理中心</h1><p>从客户档案到每一次沟通与订单</p></div>
</section>
<section class="gate">
<form @submit.prevent="submit">
  <small>智企盈辉　/　管理后台</small><h2>管理员登录</h2>
  <label for="account">账号</label>
  <el-input id="account" v-model="username" :prefix-icon="User" autocomplete="username" placeholder="请输入管理员账号" />
  <label for="password">密码</label>
  <el-input id="password" type="password" v-model="password" :prefix-icon="Lock" show-password autocomplete="current-password" placeholder="请输入密码" />
  <p v-if="session.notice" class="err" role="alert">{{session.notice}}</p>
  <el-button native-type="submit" type="primary" :loading="busy" :disabled="!username.trim()||!password">登录后台　<Right class="icon"/></el-button>
  <p class="note">仅限管理员使用，业务员请从微信小程序登录。</p>
</form>
</section>
</main>
</template>
